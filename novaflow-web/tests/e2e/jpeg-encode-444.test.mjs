// 叠加 atlas pages are written as JPG with full-resolution colour (renderer/jpeg-encode-444.js)
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
vm.runInThisContext(readFileSync(new URL('../../renderer/jpeg-encode-444.js', import.meta.url), 'utf8'))
const J = globalThis.NovaFlowJpeg444

test('writes a baseline 4:4:4 JPEG of the given size, RGB or RGBA input, and yields between bands', async () => {
  const w = 37, h = 21, rgb = new Uint8Array(w * h * 3).map((_, i) => (i * 7) & 255)
  let yields = 0
  const a = await J.encode(rgb, w, h, 95, async () => { yields++ })
  const rgba = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) rgba.set(rgb.subarray(i * 3, i * 3 + 3), i * 4)
  const b = await J.encode(rgba, w, h, 95)
  assert.deepEqual([...a], [...b])
  assert.equal(yields, Math.ceil(h / 8))
  const buf = Buffer.from(a), sof = buf.indexOf(Buffer.from([0xff, 0xc0]))
  assert.equal(buf.readUInt16BE(0), 0xffd8); assert.equal(buf.readUInt16BE(buf.length - 2), 0xffd9)
  assert.equal(buf.readUInt16BE(sof + 5), h); assert.equal(buf.readUInt16BE(sof + 7), w)
  assert.deepEqual([buf[sof + 11], buf[sof + 14], buf[sof + 17]], [0x11, 0x11, 0x11])
  // higher quality, more bytes
  assert.ok((await J.encode(rgb, w, h, 70)).length < a.length)
})
