// 工程画面自检 (foart-spine-check.js): plays a Spine project the way a runtime does and measures what the user caught
// by eye on the candy slot set - cut edges, additive light whiting out on a bright screen, dark / screen-coloured rims.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const renderer = join(dirname(fileURLToPath(import.meta.url)), '../../renderer')
for (const name of ['spine-sequence-atlas.js', 'foart-spine-assemble.js', 'foart-spine-check.js']) vm.runInThisContext(readFileSync(join(renderer, name), 'utf8'), { filename: name })
const S = globalThis.FoartSpineAssemble, C = globalThis.FoartSpineCheck

const flat = (w, h, [r, g, b, a]) => { const rgba = new Uint8Array(w * h * 4); for (let i = 0; i < rgba.length; i += 4) { rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = a } return { rgba, width: w, height: h } }
// a soft disc of light: alpha falls off from the centre; reach = radius as a share of the half size
const disc = (size, reach, colour = [255, 220, 120]) => {
  const p = flat(size, size, [...colour, 0])
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2 * reach); p.rgba[(y * size + x) * 4 + 3] = Math.round(255 * Math.max(0, 1 - d)) }
  return p
}
// a cut-out blob with a rim of the given colour around a pale body
const blob = (rimColour) => {
  const size = 60, p = flat(size, size, [200, 230, 200, 0])
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot(x - 30, y - 30), o = (y * size + x) * 4
    if (d < 24) { p.rgba[o + 3] = 255; if (d > 21) { p.rgba[o] = rimColour[0]; p.rgba[o + 1] = rimColour[1]; p.rgba[o + 2] = rimColour[2] } }
  }
  return p
}

test('the player poses bones and blends slots like a runtime', () => {
  const p = S.create('t')
  p.bone('b', { x: 10 })
  p.slot('red', 'b', flat(4, 4, [255, 0, 0, 255]))
  p.slot('glow', 'root', flat(4, 4, [0, 0, 200, 255]), { blend: 'additive' })
  p.keys('move', 'b', 'translate', [[0, 0, 0], [1, 20, 0]])
  p.color('move', 'red', [[0, 'ffffffff'], [1, 'ffffff00']])
  const pictures = p.pictures(), play = C.player(p.json(), pictures), target = { width: 60, height: 20, originX: 10, originY: 10 }
  const at = (frame, x, y) => [...frame.slice((y * 60 + x) * 4, (y * 60 + x) * 4 + 4)]
  const start = play.render('move', 0, target)
  assert.deepEqual(at(start, 20, 10), [255, 0, 0, 255])            // red sits on its bone, 10 px right of the origin
  assert.deepEqual(at(start, 10, 10), [0, 0, 200, 255])            // the additive slot at the origin
  const mid = play.render('move', 0.5, target)
  assert.equal(at(mid, 20, 10)[3], 0)                              // moved on …
  assert.deepEqual(at(mid, 30, 10), [128, 0, 0, 128])              // … 10 px further, half faded by the slot colour
  assert.equal(play.duration('move'), 1)
  // additive over a bright background clips to white, normal does not
  const bg = flat(60, 20, [200, 190, 255, 255])
  const over = play.render('move', 0, target, bg)
  assert.deepEqual(at(over, 10, 10).slice(0, 3), [200, 190, 255])  // blue added to an already full blue: clipped
})

test('light that reaches its canvas edge is found and can be faded', () => {
  const cut = disc(64, 1.6), whole = disc(64, 0.8)
  assert.ok(C.edgeAlpha(cut) > 60)
  assert.equal(C.edgeAlpha(whole), 0)
  assert.ok(C.edgeAlpha(C.fadeEdge(cut)) < C.LIMITS.edgeAlpha / 2)
})

test('a loop that pumps is told from a steady one', () => {
  const steady = C.loopSteadiness([disc(64, 0.8), disc(64, 0.82), disc(64, 0.8)])
  const pumping = C.loopSteadiness([disc(64, 0.5), disc(64, 0.9), disc(64, 0.5)])
  assert.ok(steady.lightSwing < 0.1 && steady.reachSwing < 0.1)
  assert.ok(pumping.lightSwing > 0.3 && pumping.reachSwing > 0.15)
})

test('a project is inspected in the game screen: blow-out, cut edge, rims', () => {
  const p = S.create('fx')
  p.slot('curtain', 'root', disc(80, 3, [255, 235, 245]), { blend: 'additive' })     // a full sheet of pale light
  p.slot('hero', 'root', blob([20, 30, 20]))                                          // a cut-out with a near-black rim
  p.still('show')
  const bright = flat(120, 120, [180, 150, 250, 255]), target = { width: 120, height: 120, originX: 60, originY: 60 }
  const found = C.inspect(p.json(), p.pictures(), { background: bright, target, cutouts: ['hero'] })
  const kinds = found.issues.map((i) => i.kind + ':' + i.where + ':' + i.fix).sort()
  assert.deepEqual(kinds, ['blow-out:show:normal-blend', 'dark-rim:hero:rematte', 'edge-cut:curtain:fade-edge'])
  // the same sheet in normal blend, faded at its edge, and a clean cut-out: nothing to report
  const q = S.create('fx')
  q.slot('curtain', 'root', C.fadeEdge(disc(80, 3, [255, 235, 245]), 0.3), { blend: 'normal', color: 'ffffff99' })
  q.slot('hero', 'root', blob([190, 220, 190]))
  q.still('show')
  assert.deepEqual(C.inspect(q.json(), q.pictures(), { background: bright, target, cutouts: ['hero'] }), { ok: true, issues: [] })
  // screen colour left on the rim (green screen or magenta) is its own finding
  assert.ok(C.rim(blob([40, 255, 30])).green > 0.9)
  assert.ok(C.rim(blob([240, 20, 230])).magenta > 0.9)
})
