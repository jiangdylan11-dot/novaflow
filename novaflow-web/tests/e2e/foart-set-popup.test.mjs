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

test('the compact line carries which layer an action moves; a popup action on no layer is left out', () => {
  const parsed = P.parsePlanText(LINE).items[0]
  assert.deepEqual(parsed.actions.map((a) => [a.name, a.on, a.description]), [['cheer', 'big/char', 'the penguin claps its flippers'], ['bow', 'big/char', 'the penguin bows']])
  assert.equal(P.checkPlan({ items: [parsed] }).ok, true)
  // an action that lands on no layer of the popup (models write the automatic in / loop / out as actions) is left out
  const loose = P.checkPlan(P.parsePlanText(LINE.replace('flippers @big/char', 'flippers')))
  assert.equal(loose.ok, true); assert.deepEqual(loose.items[0].actions.map((a) => a.name), ['bow'])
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
  assert.deepEqual([calls.effect[0].range, calls.effect[1].range], ['wide', 'standard'])       // full-popup layer wide, the one around the title standard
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

// What the online model really wrote on 2026-11-30 (live, 2.0.508): seconds and loop/once swapped, an `s` on the seconds,
// no seconds at all, `@通用`, a group path with a trailing slash and stray spaces, in / loop / out written as actions.
test('the lines the live model wrote are read as they were meant', () => {
  const known = { psds: { 'win.psd': ['op 1', 'op 1/big', 'op 1/big/big_wz', 'op 1/big/big_character', 'op 1/big/big_coins', 'op 1/big/big_bgfx2', 'op 1/char 1 ', 'op 1/char 1 /coin'] } }
  const plan = P.parsePlanText([
    'effect | icon_explode | 图标消除特效 | - | - | G candy_pop loop 0.5s: pink sugar shards burst outward then fade @通用',
    'effect | multiplier_explode | 乘数点燃爆炸 | win.psd | op 1/big/big_coins | G fuse 1s once: orange flame trail ignites then bomb bursts @op 1/big/big_coins',
    'effect | big_win_coins | BIG WIN金币 | win.psd | - | G coin_burst loop: golden candy coins spray upward and scatter down',
    'popup | big_win_popup | BIG WIN弹窗 | win.psd | op 1/big/ | A popup_enter 0.6 once: panel rises from below @op 1/big; A cheer 1.2s loop: the girl drinks juice; the boy waves joyfully @op 1/big/big_character; S title glint loop: glossy highlight sweeps across the title @op 1/big/big_wz',
    'character | total_char | 角色 | win.psd | op 1/char 1 / | A Char1 Cheer 9 loop: green character sips drink @op 1/char 1 /',
  ].join('\n'))
  const checked = P.checkPlan(plan, known)
  assert.deepEqual(checked.problems, [])
  const [pop, fuse, coins, popup, char] = checked.items
  assert.deepEqual(pop.layers[0], { name: 'candy_pop', make: 'generate', description: 'pink sugar shards burst outward then fade', loop: true, seconds: 0.5, blend: '', around: '' })
  assert.deepEqual([fuse.layers[0].loop, fuse.layers[0].seconds, fuse.layers[0].around], [false, 1, 'op 1/big/big_coins'])
  assert.deepEqual([coins.layers[0].loop, coins.layers[0].seconds], [true, 0])
  // the popup's one group becomes its layers, bottom first; only the action on a layer stays, clamped to 1 s
  assert.deepEqual(popup.source, ['op 1/big/big_bgfx2', 'op 1/big/big_coins', 'op 1/big/big_character', 'op 1/big/big_wz'])
  assert.deepEqual(popup.actions.map((a) => [a.name, a.seconds, a.loop, a.on]), [['cheer', 1.2, true, 'op 1/big/big_character']])
  assert.equal(popup.actions[0].description, 'the girl drinks juice; the boy waves joyfully')     // a semicolon inside a description is not a new part
  assert.deepEqual(popup.layers, [{ name: 'title_glint', make: 'sweep', description: '', loop: false, seconds: 0, blend: '', around: 'op 1/big/big_wz' }])
  // the group really named "char 1 " (trailing space) is found from "op 1/char 1 /"; names are made usable; 9 s becomes 6
  assert.deepEqual([char.source, char.actions[0].name, char.actions[0].seconds], [['op 1/char 1 '], 'char1_cheer', 6])
})

test('a scene of painted layers drifts on its own: one bone a layer, a 4 s closed loop, nothing generated', async () => {
  const files = new Map(), calls = []
  const env = { picture: async (psd, path) => flat(path.includes('wave') ? 300 : 60, 60, [120, 160, 250, 255], { cx: 200, cy: path.includes('wave') ? 300 : 120, path }), screen: async () => null,
    effect: async () => { calls.push('effect'); return { frames: [disc(32)] } }, clip: async () => { calls.push('clip'); return { frames: [flat(8, 8, [1, 1, 1, 255])] } },
    write: async (project, name, data) => { files.set(project + '/' + name, data) } }
  const checked = P.checkPlan(P.parsePlanText('scene | fs_bg | 免费背景 | free.psd | BG/wave/wave1; BG/BG_fruit/BG_fruit1 | G wave1 3 loop: translucent blue water wave undulates slowly @BG/wave/wave1'))
  assert.deepEqual(checked.items[0].layers, [])                                  // re-drawing a painted layer is not generation
  const result = await R.run(checked.items, env)
  assert.deepEqual(result.failed, []); assert.deepEqual(calls, [])
  const json = JSON.parse(files.get('fs_bg/fs_bg.json')), idle = json.animations.idle.bones
  assert.deepEqual(json.slots.map((s) => s.name), ['wave1', 'BG_fruit1'])
  const wave = idle.wave1.translate, fruit = idle.BG_fruit1.translate
  assert.deepEqual([wave[0].x, wave.at(-1).x, wave.at(-1).time, wave[0].y || 0], [-6, -6, 4, 0])      // the wide band sways sideways and closes
  assert.deepEqual([fruit[0].y, fruit.at(-1).y, fruit[0].x || 0], [7, 7, 0])                              // the small one floats up and down
  assert.ok(idle.BG_fruit1.rotate && !idle.wave1.rotate)
})

test('a character painted on several layers is animated as one picture', async () => {
  const asked = [], env = { picture: async (psd, path) => { asked.push(path); return flat(50, 40, [1, 2, 3, 255]) }, screen: async () => null, write: async () => {},
    clip: async (request) => ({ frames: Array.from({ length: 15 }, () => flat(50, 40, [150, 220, 150, 255])), fps: 15 }) }
  const result = await R.run(P.checkPlan(P.parsePlanText('character | green | 绿角色 | main.psd | BG/char/green; BG/char/green2 | A sip 2 loop: the green character sips its drink')).items, env)
  assert.deepEqual(result.failed, []); assert.deepEqual(asked, [['BG/char/green', 'BG/char/green2']])
})

// 2026-11-30: light that hugs an existing icon / button / title is computed from that picture's own outline by the
// 特效扫光 schemes (clean, on the shape) instead of being generated (a blob over the icon).
test('a line that names a sweep scheme is still carried out (outline light from the picture itself), though the rules do not ask for it', async () => {
  const sweeps = [], files = new Map()
  const env = { picture: async (psd, path) => flat(60, 60, [200, 80, 120, 255], { path }), screen: async () => null,
    sweep: async (picture, options = {}) => { sweeps.push([picture.path, options.scheme || 'base']); return { frames: Array.from({ length: options.frames || 12 }, () => disc(60)) } },
    effect: async () => ({ frames: Array.from({ length: 15 }, () => disc(64)), blend: 'additive' }), clip: async () => ({ frames: [flat(8, 8, [1, 1, 1, 255])] }),
    write: async (project, name, data) => { files.set(project + '/' + name, data) } }
  const plan = P.parsePlanText([
    'effect | icon_win | 图标中奖 | main.psd | - | S rim edge-stardust @icon/H1/H1 ; S ripple edge-ripple @icon/H1/H1 ; G dust once 1: sugar grain sparkles drift outward',
    'sweep | buy_light | 购买按钮常亮 | main.psd | btn/buy | S glow edge-aurora @btn/buy',
    'sweep | title_light | 标题扫光 | main.psd | title | S shine @title',
  ].join('\n'))
  assert.deepEqual(plan.items[0].layers.slice(0, 2).map((l) => [l.name, l.scheme, l.around]), [['rim', 'edge-stardust', 'icon/H1/H1'], ['ripple', 'edge-ripple', 'icon/H1/H1']])
  const checked = P.checkPlan(plan); assert.deepEqual(checked.problems, [])
  const result = await R.run(checked.items, env)
  assert.deepEqual(result.failed, [])
  assert.deepEqual(sweeps, [['icon/H1/H1', 'edge-stardust'], ['icon/H1/H1', 'edge-ripple'], ['btn/buy', 'edge-aurora'], ['title', 'base']])
  const win = JSON.parse(files.get('icon_win/icon_win.json')).animations.icon_win.slots
  assert.equal(win.rim.attachment.length, 41); assert.equal(win.rim.attachment.at(-1).time, 2); assert.equal(win.rim.attachment.at(-1).name, win.rim.attachment[0].name)   // 40 pictures, 2 s a turn, closed
  const buy = JSON.parse(files.get('buy_light/buy_light.json')).animations.sweep.slots.sweep.attachment
  assert.equal(buy.at(-1).name, buy[0].name)
  const title = JSON.parse(files.get('title_light/title_light.json')).animations.sweep.slots.sweep.attachment
  assert.equal(title.at(-1).name, null)                                   // no scheme named: one pass, as before
  // the checklist rules do not send the model that way: light on icons, buttons and titles stays generated unless the user says otherwise
  assert.ok(!P.planRequest({}).includes('edge-stardust') && !P.planRequest({}).includes('一律用 S'))
})

// 2.0.530 live run: coin rain written @ the popup's screen-wide coin layer came back as one big star medallion with a ring
test('a generated layer pointed at a scattered or screen-wide layer is laid over it, not made around it', async () => {
  const { env, calls } = fakeEnv()
  const scattered = { rgba: new Uint8Array(280 * 280 * 4), width: 280, height: 280, path: 'big/coins' }
  for (let i = 0; i < 280 * 280; i += 9) scattered.rgba[i * 4 + 3] = 255                    // a few coins dotted over a wide area
  const picture = env.picture; env.picture = async (psd, path) => path === 'big/coins' ? scattered : picture(psd, path)
  const line = 'popup | bigwin_popup | 大奖 | win.psd | big/bgfx; big/coins; big/char; big/title | G rain loop 2: golden coins fall across the screen @big/coins; G flash once 1: a burst of light behind the title @big/title'
  const result = await R.run(P.checkPlan(P.parsePlanText(line)).items, env)
  assert.deepEqual(result.failed, [])
  assert.deepEqual([calls.effect[0].around, calls.effect[0].range], [null, 'wide'])
  assert.ok(calls.effect[0].size > 0)
  assert.equal(calls.effect[1].around.path, 'big/title')
})
