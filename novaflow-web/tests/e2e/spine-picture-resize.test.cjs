// node novaflow-web/tests/e2e/spine-picture-resize.test.cjs
// 架设工具 → 素材缩放 (Dylan 2026-12-01): a picture is stored at another pixel size and nothing on
// the stage moves. Regions take the new size with their own scale making up the rest; meshes keep
// vertices and UVs. The resampler averages areas with alpha-weighted colour (no dark rims).
'use strict'
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const assert = require('assert')

const ROOT = path.resolve(__dirname, '..', '..', '..')
const R = (f) => path.join(ROOT, 'novaflow-web/renderer', f)
require(R('spine-structure.ops.js'))
const Ops = globalThis.NovaFlowSpineStructureOps
const ctx = {}
vm.createContext(ctx)
vm.runInContext(fs.readFileSync(R('spine-auto-mesh-attach.js'), 'utf8'), ctx)
const Attach = ctx.NovaFlowAutoMeshAttach

// --- attachments
const json = {
  skeleton: { spine: '3.8.99' },
  bones: [{ name: 'root' }],
  slots: [{ name: 'a', bone: 'root', attachment: 'hand' }, { name: 'b', bone: 'root', attachment: 'arm' }, { name: 'c', bone: 'root', attachment: 'other' }],
  skins: [
    { name: 'default', attachments: {
      a: { hand: { x: 3, y: 4, rotation: 30, width: 400, height: 200 }, hand2: { path: 'hand', width: 200, height: 100, scaleX: 1.5, scaleY: -1 } },
      b: { arm: { type: 'mesh', path: 'hand', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], vertices: [0, 0, 10, 0, 10, 10], hull: 3, width: 400, height: 200 } },
      c: { other: { width: 50, height: 50 } },
    } },
    { name: 'red', attachments: { a: { hand: { width: 400, height: 200, scaleX: 0.5 } }, b: { arm: { type: 'linkedmesh', parent: 'arm', skin: 'default', path: 'hand', width: 400, height: 200 } } } },
  ],
  animations: {},
}
const sizes = new Map([['hand', { ow: 400, oh: 200, nw: 133, nh: 67 }]])
const out = Ops.resizeAttachmentPictures(json, sizes)
const att = (skin, slot, key) => out.json.skins.find((s) => s.name === skin).attachments[slot][key]
const shown = (a) => [(a.width) * (a.scaleX == null ? 1 : a.scaleX), (a.height) * (a.scaleY == null ? 1 : a.scaleY)]
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-3, `${msg}: ${a} vs ${b}`)

// every region that shows the picture: new pixel size, same size on the stage
for (const [skin, key, was] of [['default', 'hand', [400, 200]], ['default', 'hand2', [300, -100]], ['red', 'hand', [200, 200]]]) {
  const a = att(skin, 'a', key)
  assert.strictEqual(a.width, 133); assert.strictEqual(a.height, 67)
  const [w, h] = shown(a)
  close(w, was[0], `${skin}/${key} width × scale`); close(h, was[1], `${skin}/${key} height × scale`)
}
assert.strictEqual(att('default', 'a', 'hand').x, 3)
assert.strictEqual(att('default', 'a', 'hand').rotation, 30)
// meshes: vertices and UVs untouched, the recorded picture size follows
const mesh = att('default', 'b', 'arm')
assert.deepStrictEqual(mesh.vertices, [0, 0, 10, 0, 10, 10])
assert.deepStrictEqual(mesh.uvs, [0, 0, 1, 0, 1, 1])
assert.strictEqual(mesh.scaleX, undefined)
close(mesh.width, 133, 'mesh width'); close(mesh.height, 67, 'mesh height')
close(att('red', 'b', 'arm').width, 133, 'linked mesh width')
// another picture is left alone; counts
assert.deepStrictEqual(att('default', 'c', 'other'), { width: 50, height: 50 })
assert.strictEqual(out.regions, 3); assert.strictEqual(out.meshes, 2)
// the input is not touched
assert.strictEqual(json.skins[0].attachments.a.hand.width, 400)

// --- resampler
{
  // half-transparent edge: colour stays the opaque colour, alpha averages (no dark rim)
  const w = 4, h = 2, src = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) { src[i * 4] = 255; src[i * 4 + 1] = 40; src[i * 4 + 3] = i % 2 ? 255 : 0 }
  const px = Attach.resampleArea(src, w, h, 2, 1)
  assert.deepStrictEqual(Array.from(px), [255, 40, 0, 128, 255, 40, 0, 128])
  // a flat picture stays flat at a ratio that does not divide (3 → 2)
  const flat = new Uint8ClampedArray(3 * 3 * 4).fill(200)
  assert.ok(Array.from(Attach.resampleArea(flat, 3, 3, 2, 2)).every((v) => v === 200))
  // area mean: a 2 × 2 checker of 0 / 255 alpha-255 grey goes to the mean
  const ck = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255])
  assert.deepStrictEqual(Array.from(Attach.resampleArea(ck, 2, 2, 1, 1)), [128, 128, 128, 255])
}

// --- wiring: the 架设工具 row and the editor's card
const panel = fs.readFileSync(R('spine-auto-mesh.panel.js'), 'utf8')
assert.match(panel, /\['resize', RTITLE\]/)
assert.match(panel, /const RTITLE = '素材缩放'/)
const editor = fs.readFileSync(R('spine-skeleton-editor.js'), 'utf8')
assert.match(editor, /kind === 'resize'/)
assert.match(editor, /Ops\.resizeAttachmentPictures\(state\.json, sizes\)/)
// the folder watch leaves a picture waiting for the save alone (it would refit it from the old file)
assert.match(editor, /loaded\.sessionGenerated \|\| loaded\.pendingWrite/)

console.log('spine-picture-resize: ok')

// --- 桃子: the plan contract knows resize_pictures (percent 1-99, optional attachments that exist)
;(async () => {
  const C = await import(require('url').pathToFileURL(path.join(ROOT, 'novaflow-web/packages/shared/src/foart-tool-plan.mjs')).href)
  assert.ok(C.FOART_TOOL_SYSTEM.includes('resize_pictures'))
  const page = C.foartToolSystemFor({ schema: C.FOART_TOOL_SCHEMA, controls: [], animation: {} }, '')
  assert.ok(page.includes('resize_pictures') && page.length < 24000, 'animation page budget ' + page.length)
  const tools = fs.readFileSync(R('xiaotao-foart-tools.js'), 'utf8')
  assert.match(tools, /op\.operation==='resize_pictures'/)
  assert.match(editor, /op\.operation === 'resize_pictures'\) return agentResizePictures\(op\)/)
  console.log('spine-picture-resize (桃子 contract): ok')
})().catch((e) => { console.error(e); process.exit(1) })
