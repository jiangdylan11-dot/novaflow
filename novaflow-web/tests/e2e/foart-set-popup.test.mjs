// 弹窗里会动的东西 (foart-set-runner.js popup + foart-set-plan.js): an action names the layer that moves (@path) and is made
// from that layer's picture; a looping action sets the length of `loop`; S layers sweep their own layer, G layers ride the popup.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const renderer = join(dirname(fileURLToPath(import.meta.url)), '../../renderer')
for (const name of ['spine-sequence-atlas.js', 'foart-spine-assemble.js', 'foart-spine-check.js', 'foart-set-plan.js', 'foart-set-runner.js']) vm.runInThisContext(readFileSync(join(renderer, name), 'utf8'), { filename: name })
const R = globalThis.FoartSetRunner, P = globalThis.FoartSetPlan

const flat = (w, h, [r, g, b, a], at = {}) => { const rgba = new Uint8Array(w * h * 4); for (let i = 0; i < rgba.length; i += 4) { rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = a } return { rgba, width: w, height: h, cx: 100, cy: 100, ...at } }
const disc = (size) => { const p = flat(size, size, [255, 200, 90, 0]); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) p.rgba[(y * size + x) * 4 + 3] = Math.round(255 * Math.max(0, 1 - Math.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) / (size * 0.4))); return p }
const LINE = 'popup | bigwin_popup | 大奖 | win.psd | big/bgfx; big/char; big/title | A cheer 3 loop: the penguin claps its flippers @big/char ; A bow 2 once: the penguin bows @big/char ; G coins loop 2: gold coins spin and tumble, a steady loop ; G flash once 1: a burst of warm light, once, then fades @big/title ; S shine @big/title'

function fakeEnv() {
  const files = new Map(), calls = { effect: [], clip: [], sweep: [] }
  const sizes = { 'big/bgfx': [300, 300], 'big/char': [120, 140], 'big/title': [200, 60] }
  return { files, calls, env: {
    picture: async (psd, path) => flat(...sizes[path], [200, 80, 120, 255], { path }),
    effect: async (request) => { calls.effect.push(request); return { frames: Array.from({ length: 30 }, () => disc(64)), blend: 'additive', dx: 0, dy: 0 } },
    sweep: async (picture) => { calls.sweep.push(picture.path); return { frames: Array.from({ length: 12 }, () => disc(60)) } },
    clip: async (request) => { calls.clip.push(request); return { frames: Array.from({ length: request.seconds * 15 }, () => flat(130, 150, [150, 220, 150, 255])), dx: 4, dy: -6, fps: 15 } },
    screen: async () => null, write: async (project, name, data) => { files.set(project + '/' + name, data) },
  } }
}

test('the compact line carries which layer an action moves, and a popup action without one is refused', () => {
  const parsed = P.parsePlanText(LINE).items[0]
  assert.deepEqual(parsed.actions.map((a) => [a.name, a.on, a.description]), [['cheer', 'big/char', 'the penguin claps its flippers'], ['bow', 'big/char', 'the penguin bows']])
  assert.equal(P.checkPlan({ items: [parsed] }).ok, true)
  const bad = P.checkPlan(P.parsePlanText(LINE.replace('flippers @big/char', 'flippers')))
  assert.match(bad.problems.join('\n'), /第 1 个动作没有说是弹窗里的哪一层在动/)
  // a character item needs no layer on its actions
  assert.equal(P.checkPlan(P.parsePlanText('character | main_scene | 角色 | main.psd | BG/char | A idle 3 loop: the penguin sips its drink')).ok, true)
})

test('a popup with a moving character, coins, a flash and a title sweep: all in the one project', async () => {
  const { env, files, calls } = fakeEnv()
  const result = await R.run(P.checkPlan(P.parsePlanText(LINE)).items, env)
  assert.deepEqual(result.failed, [])
  const json = JSON.parse(files.get('bigwin_popup/bigwin_popup.json'))
  assert.deepEqual(json.slots.map((s) => s.name), ['bgfx', 'coins', 'char', 'flash', 'title', 'shine'])   // coin rain over the back light and under character and title; the flash under the title; the sweep on top of it
  assert.deepEqual(Object.keys(json.animations).sort(), ['bow', 'in', 'loop', 'out'])
  // both clips are made from the character layer's own picture
  assert.deepEqual(calls.clip.map((c) => [c.source.path, c.seconds, c.loop]), [['big/char', 3, true], ['big/char', 2, false]])
  // the looping action runs inside `loop`, sets its length (3 s) and hands the slot back to the still picture
  const cheer = json.animations.loop.slots.char.attachment
  assert.equal(cheer.length, 46); assert.equal(cheer[0].name, 'char_cheer_00'); assert.deepEqual(cheer.at(-1), { time: 3, name: 'char' })
  assert.deepEqual(json.skins[0].attachments.char.char_cheer_00, { width: 130, height: 150, x: 4, y: 6 })
  assert.equal(json.animations.bow.slots.char.attachment.at(-1).time, 2)
  // the coin loop is stretched to the same 3 s and closes on its first picture; generic, sized by the popup
  const coins = json.animations.loop.slots.coins.attachment
  assert.equal(coins.at(-1).time, 3); assert.equal(coins.at(-1).name, coins[0].name)
  assert.deepEqual([calls.effect[0].around, calls.effect[0].size, calls.effect[0].seconds], [null, 180, 3])
  assert.equal(json.slots.find((s) => s.name === 'coins').bone, 'all')
  // the one-shot flash plays in `in` around the title, and ends empty
  assert.equal(calls.effect[1].around.path, 'big/title')
  assert.equal(json.animations.in.slots.flash.attachment.at(-1).name, null)
  assert.equal(json.slots.find((s) => s.name === 'flash').bone, 'title')
  // the sweep sits on the title's bone and is additive
  assert.deepEqual(calls.sweep, ['big/title'])
  assert.deepEqual([json.slots.at(-1).bone, json.slots.at(-1).blend], ['title', 'additive'])
  assert.equal(json.animations.loop.slots.shine.attachment.at(-1).name, null)
})
