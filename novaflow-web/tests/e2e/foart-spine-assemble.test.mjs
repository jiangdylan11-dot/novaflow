// 多层 Spine 工程组装 (foart-spine-assemble.js): bones + single-picture and sequence slots + keys, packed by the shared
// atlas writer. A whole slot-game item (several layers with bone motion) is one project, not one sequence in one slot.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const renderer = join(dirname(fileURLToPath(import.meta.url)), '../../renderer')
for (const name of ['spine-sequence-atlas.js', 'foart-spine-assemble.js']) vm.runInThisContext(readFileSync(join(renderer, name), 'utf8'), { filename: name })
const S = globalThis.FoartSpineAssemble
const index = readFileSync(join(renderer, 'index.html'), 'utf8')

const picture = (w, h, [r, g, b, a] = [255, 120, 40, 255]) => {
  const rgba = new Uint8Array(w * h * 4)
  for (let i = 0; i < rgba.length; i += 4) { rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = a }
  return { rgba, width: w, height: h }
}
// a bomb like the candy game's: body on a squash bone, an additive blast sequence, a multiplier that pops in
function bomb() {
  const p = S.create('bomb')
  p.bone('base', { y: -55 }); p.bone('mid', { parent: 'base', y: 55 }); p.bone('num', { y: -4 })
  p.slot('bomb', 'mid', picture(64, 77))
  const blast = p.sequenceSlot('explode', 'root', [0, 1, 2, 3].map((i) => picture(40 + i * 4, 40 + i * 4, [255, 200, 60, 200])), { blend: 'additive', fps: 15, scale: 2 })
  p.slot('multiplier', 'num', picture(70, 36), { visible: false })
  p.still('idle')
  p.keys('trigger', 'mid', 'scale', S.ease(0, 0.3, [1, 1], [1.38, 1.38], 'in'))
  p.keys('trigger', 'mid', 'rotate', [[0, 0], [0.1, 7], [0.2, -7], [0.3, 0]])
  p.color('trigger', 'bomb', [[0, 'ffffffff'], [0.3, 'ffffff00']])
  p.attach('trigger', 'explode', [[0, null], ...blast.map(([t, n]) => [t + 0.3, n]), [0.3 + 4 / 15, null]])
  p.attach('trigger', 'multiplier', [[0, null], [0.5, 'multiplier']])
  p.keys('trigger', 'num', 'scale', [[0, 0, 0], [0.5, 0, 0], ...S.ease(0.5, 0.72, [0, 0], [1.35, 1.35]).slice(1)])
  return { p, blast }
}
async function written(p, options = {}) {
  const files = new Map()
  const result = await p.write({ write: async (name, data) => { files.set(name, data) }, ...options })
  return { files, result, json: JSON.parse(files.get(p.name + '.json')), atlas: String(files.get(p.name + '.atlas')) }
}

test('a project carries bones, single and sequence slots, blends and every kind of key', async () => {
  const { p, blast } = bomb()
  assert.deepEqual(blast.map(([t]) => Math.round(t * 15)), [0, 1, 2, 3])
  const { json, atlas, files, result } = await written(p)
  assert.deepEqual([...files.keys()].sort(), ['bomb.atlas', 'bomb.json', 'bomb.png'])
  assert.equal(json.skeleton.spine, '4.2.19')
  assert.deepEqual(json.bones.map((b) => b.name), ['root', 'base', 'mid', 'num'])
  assert.deepEqual(json.slots.map((s) => [s.name, s.blend || 'normal', s.attachment || null]), [['bomb', 'normal', 'bomb'], ['explode', 'additive', null], ['multiplier', 'normal', null]])
  const t = json.animations.trigger
  assert.ok(t.bones.mid.scale.length > 3 && t.bones.mid.rotate.length === 4 && t.slots.bomb.rgba.length === 2)
  assert.deepEqual(t.slots.explode.attachment.map((k) => k.name), [null, 'explode_00', 'explode_01', 'explode_02', 'explode_03', null])
  assert.equal(t.slots.multiplier.attachment[1].name, 'multiplier')
  assert.deepEqual(json.animations.idle, {})
  // every picture is a region; the sequence shows at twice its stored size (scale 2), the json keeps that
  for (const region of ['bomb', 'multiplier', 'explode_00', 'explode_03']) assert.match(atlas, new RegExp('^' + region + '$', 'm'))
  assert.deepEqual(json.skins[0].attachments.explode.explode_01, { width: 88, height: 88 })
  assert.equal(result.pictures, 6)
  // premultiplied by default (additive layers need it in the game), and it can be turned off
  assert.match(atlas, /^pma: true$/m); assert.equal(result.premultiplied, true)
  assert.match((await written(bomb().p, { premultiply: false })).atlas, /^pma: false$/m)
  assert.equal(p.duration('trigger'), 0.72)
})

test('a picture can be stored smaller and still shown at its own size', async () => {
  const p = S.create('popup')
  p.slot('glow', 'root', picture(400, 300), { blend: 'screen' })
  p.slot('title', 'root', picture(200, 60))
  const { json, atlas, result } = await written(p, { store: { glow: 0.5 } })
  assert.equal(result.storedSmaller, 1)
  assert.deepEqual(json.skins[0].attachments.glow.glow, { width: 400, height: 300 })
  assert.match(atlas, /glow\n  rotate: false\n  xy: \d+, \d+\n  size: 200, 150/)
  assert.match(atlas, /title\n  rotate: false\n  xy: \d+, \d+\n  size: 200, 60/)
})

test('mistakes are refused by name instead of writing a broken project', async () => {
  const p = S.create('x')
  assert.throws(() => p.slot('a', 'nobody', picture(4, 4)), /没有这根骨骼/)
  p.slot('a', 'root', picture(4, 4))
  assert.throws(() => p.slot('a', 'root', picture(4, 4)), /插槽名重复/)
  assert.throws(() => p.attach('go', 'a', [[0, 'missing']]), /没有这张图/)
  assert.throws(() => p.color('go', 'a', [[0, 'red']]), /8 位十六进制/)
  assert.throws(() => p.slot('b', 'root', picture(4, 4), { blend: 'glow' }), /混合模式/)
  assert.throws(() => S.create('糖果'), /工程名只能用英文/)
  p.slot('empty', 'root', null)
  await assert.rejects(() => written(p), /插槽「empty」没有图片/)
})

test('the page loads the assembler after the atlas writer', () => {
  const at = index.indexOf('spine-sequence-atlas.js'), mine = index.indexOf('foart-spine-assemble.js')
  assert.ok(at > 0 && mine > at)
})
