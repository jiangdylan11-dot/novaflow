// 照清单逐项做 (foart-set-runner.js): each checklist item becomes one multi-layer Spine project; the result is checked
// in the game screen, what can be fixed is fixed (edge fade, normal blend, one reseed), a failed item does not stop the rest.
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
const disc = (size, reach, colour = [255, 200, 90]) => { const p = flat(size, size, [...colour, 0]); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) p.rgba[(y * size + x) * 4 + 3] = Math.round(255 * Math.max(0, 1 - Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2 * reach))); return p }

function fakeEnv(overrides = {}) {
  const files = new Map(), calls = { effect: [], clip: [], sweep: 0 }
  return { files, calls, env: {
    picture: async (psd, path) => flat(40, 44, [200, 80, 120, 255], { cx: path.includes('H2') ? 160 : 100 }),
    effect: async (request) => { calls.effect.push(request); return { frames: Array.from({ length: 39 }, () => disc(64, 0.8)), blend: 'additive', dx: 0, dy: 0 } },
    sweep: async () => { calls.sweep += 1; return { frames: Array.from({ length: 6 }, () => disc(60, 0.7, [255, 255, 255])) } },
    clip: async (request) => { calls.clip.push(request); return { frames: Array.from({ length: 30 }, () => flat(50, 40, [150, 220, 150, 255])), dx: 2, dy: -3, fps: 15 } },
    screen: async () => null,
    write: async (project, name, data) => { files.set(project + '/' + name, data) },
    ...overrides,
  } }
}
const items = () => P.checkPlan(P.parsePlanText([
  'effect | symbol_remove | 图标消除 | - | - | G burst once 1.3: a frame of pink sugar glass lights up, then dissolves into sugar dust',
  'symbol | symbol | 图标动作 | main.psd | icon/H1/H1; icon/H2/H2 | -',
  'effect | reel_ready | 重点轴 | main.psd | - | G light loop 1: a tall column of warm pink light, a steady loop @icon/H1/H1 ; G pattern loop 1: a column of candy stripe ornaments, a steady loop',
  'sweep | buy_sweep | 购买按钮扫光 | main.psd | btn/buy | -',
  'character | main_scene | 主界面角色 | main.psd | BG/char | A idle 2 loop: the penguin sips its drink ; A win 2 once: the dinosaur hops',
  'popup | bigwin_popup | 大奖 | win.psd | big/bgfx; big/char; big/title | -',
].join('\n'))).items

// 2.0.526 live run: the checklist left out @ on the icon win glow and the result was a white ring over the heart
test('a steady icon effect written without a picture is made around the first symbol; a button effect is not', async () => {
  const { env, calls } = fakeEnv()
  const list = items().filter((i) => i.kind === 'symbol')
  const glow = (project, name) => ({ kind: 'effect', project, name, psd: list[0].psd, source: [], layers: [{ name: 'glow', make: 'effect', loop: true, seconds: 2, description: 'a soft glow' }] })
  const result = await R.run([...list, glow('icon_win_glow', '图标中奖常亮'), glow('spin_idle', '旋转按钮待机')], env, { pages: 'png' })
  assert.deepEqual(result.failed, [])
  assert.ok(calls.effect[0].around && calls.effect[0].size === 0)
  assert.ok(!calls.effect[1].around && calls.effect[1].size === 44)
})

test('every kind on the checklist becomes its own project with the right layers and animations', async () => {
  const { env, files, calls } = fakeEnv()
  const result = await R.run(items(), env, { pages: 'png' })
  assert.deepEqual(result.failed, [])
  const by = Object.fromEntries(result.done.map((d) => [d.item.project, d]))
  const json = (name) => JSON.parse(files.get(name + '/' + name + '.json'))
  // one-shot effect: 1.3 s at 15 pictures a second, ends empty
  const remove = json('symbol_remove').animations.symbol_remove.slots.burst.attachment
  assert.equal(remove.length, 21); assert.equal(remove.at(-1).name, null); assert.equal(remove.at(-1).time, 1.3)
  assert.deepEqual(calls.effect[0], { description: 'a frame of pink sugar glass lights up, then dissolves into sugar dust', loop: false, seconds: 1.3, around: null, size: 44, retry: 0, range: 'tight' })   // generic: sized by the symbols' cell (40x44 pictures)
  // two-layer loop: both slots in one animation, each returning to its first picture
  const ready = json('reel_ready')
  assert.deepEqual(ready.slots.map((s) => s.name), ['light', 'pattern'])
  for (const slot of ['light', 'pattern']) { const keys = ready.animations.reel_ready.slots[slot].attachment; assert.equal(keys.at(-1).name, keys[0].name); assert.equal(keys.at(-1).time, 1) }
  assert.ok(calls.effect[1].around && !calls.effect[2].around)
  assert.deepEqual([calls.effect[1].size, calls.effect[2].size], [0, 44])
  // symbol: one slot, a picture per symbol, land / win / remove
  const symbol = json('symbol')
  assert.deepEqual(Object.keys(symbol.skins[0].attachments.sym), ['H1', 'H2'])
  assert.deepEqual(Object.keys(symbol.animations).sort(), ['idle', 'land', 'remove', 'win'])
  // sweep, character clips (each action its own animation, closed on its first picture), popup in / loop / out
  assert.equal(calls.sweep, 1)
  assert.deepEqual(Object.keys(json('main_scene').animations), ['idle', 'win'])
  assert.equal(json('main_scene').animations.idle.slots.chars.attachment.at(-1).name, 'idle_00')
  assert.deepEqual(json('main_scene').skins[0].attachments.chars.idle_00, { width: 50, height: 40, x: 2, y: 3 })
  assert.deepEqual(Object.keys(json('bigwin_popup').animations).sort(), ['in', 'loop', 'out'])
  assert.equal(json('bigwin_popup').slots.length, 3)
  assert.ok([...files.keys()].some((k) => k.startsWith('bigwin_popup/') && k.endsWith('.atlas')))
  assert.match(R.report(result), /✓ 重点轴 → reel_ready（2 层，reel_ready 1 秒）/)
  assert.equal(by.symbol.fixes.length, 0)
})

test('what the check finds is fixed on its own: cut edge faded, pumping loop redone once, blow-out to normal blend', async () => {
  const bright = flat(200, 200, [190, 160, 250, 255])
  let n = 0
  const { env, files, calls } = fakeEnv({
    screen: async () => bright,
    effect: async (request) => {
      calls.effect.push(request)
      if (/cut/.test(request.description)) return { frames: Array.from({ length: 20 }, () => disc(64, 1.7)), blend: 'additive' }
      if (/pump/.test(request.description)) return { frames: Array.from({ length: 15 }, (_, i) => disc(64, request.retry ? 0.8 : i % 2 ? 0.9 : 0.4)), blend: 'additive' }
      return { frames: Array.from({ length: 15 }, () => disc(160, 3, [255, 240, 250])), blend: 'additive' }
    },
  })
  const list = P.checkPlan(P.parsePlanText([
    'effect | a_cut | 切边 | - | - | G rays once 1: cut rays burst',
    'effect | b_pump | 忽大忽小 | - | - | G ring loop 1: pump ring, a steady loop',
    'effect | c_white | 发白 | main.psd | - | G sheet loop 1: a sheet of pale light, a steady loop @icon/H1/H1',
  ].join('\n'))).items
  const result = await R.run(list, env, { pages: 'png' })
  const by = Object.fromEntries(result.done.map((d) => [d.item.project, d]))
  assert.match(by.a_cut.fixes.join(), /rays 边缘被切，已往边上淡出/)
  assert.match(by.b_pump.fixes.join(), /ring 循环忽大忽小，已换一个种子重做/)
  assert.equal(calls.effect.filter((c) => /pump/.test(c.description)).map((c) => c.retry).join(), '0,1')
  assert.match(by.c_white.fixes.join(), /sheet 在亮底上发白，已改成正常混合/)
  assert.equal(JSON.parse(files.get('c_white/c_white.json')).slots[0].blend, undefined)
  assert.deepEqual(by.b_pump.issues, [])
  // a fix that only re-assembles (edge fade, blend) generates nothing again: generation costs compute and credits
  assert.equal(calls.effect.filter((c) => /cut/.test(c.description)).length, 1)
  assert.equal(calls.effect.filter((c) => /sheet/.test(c.description)).length, 1)
})

test('one item that cannot be made is reported and the rest still come out', async () => {
  const { env } = fakeEnv({ clip: async () => { throw new Error('没有在线的算力节点') } })
  const seen = []
  const result = await R.run(items(), env, { pages: 'png', onItem: (e) => seen.push(e.stage) })
  assert.equal(result.done.length, 5)
  assert.deepEqual(result.failed.map((f) => [f.item.project, f.reason]), [['main_scene', '没有在线的算力节点']])
  assert.match(R.report(result), /✗ 主界面角色 没做出来：没有在线的算力节点/)
  assert.equal(seen.filter((s) => s === 'failed').length, 1)
})

// Live run 2026-11-30: every breathing glow was "redone with another seed" and still reported, and a one-shot layer that
// simply fades was called a pumping loop. A smooth pulse that closes is a loop; a layer that plays once is not checked.
test('a breathing loop and a one-shot layer are left alone; nothing is generated twice', async () => {
  const { env, calls } = fakeEnv({ effect: async (request) => {
    calls.effect.push(request)
    const n = 16, frames = Array.from({ length: n }, (_, i) => disc(64, request.loop ? 0.6 + 0.3 * Math.sin(i / n * Math.PI * 2) : 0.9 * (1 - i / n) + 0.05))
    return { frames, blend: 'additive' }
  } })
  const list = P.checkPlan(P.parsePlanText('effect | spin_fx | 按钮特效 | - | - | G idle loop 2: a soft pink glow breathes, a steady loop ; G click once 0.5: a quick flash, once, then fades')).items
  const result = await R.run(list, env)
  assert.deepEqual([result.done[0].fixes, result.done[0].issues], [[], []])
  assert.equal(calls.effect.length, 2)
})

// Local run 2026-11-30: two of three layers were made, the third timed out on the compute service, and the whole item was lost.
test('a layer that cannot be generated is tried once more, then left out; the other layers still make the project', async () => {
  let calls = 0
  const { env, files } = fakeEnv({ pause: 0, effect: async (request) => {
    calls += 1
    if (/second/.test(request.description)) throw new Error('AI 特效生成失败：生成失败，请重试')
    return { frames: Array.from({ length: 15 }, () => disc(64, 0.8)), blend: 'additive' }
  } })
  const list = P.checkPlan(P.parsePlanText('effect | three | 三层 | - | - | G first once 1: first layer of light ; G second once 1: second layer of grains ; G third once 1: third layer of shards')).items
  const result = await R.run(list, env)
  assert.deepEqual(result.failed, [])
  assert.deepEqual(JSON.parse(files.get('three/three.json')).slots.map((s) => s.name), ['first', 'third'])
  assert.match(result.done[0].issues.join(), /有 1 层没做出来：second（AI 特效生成失败/)
  assert.equal(calls, 4)                                             // first, second twice, third
  // every layer failing is still a failed item
  const none = fakeEnv({ pause: 0, effect: async () => { throw new Error('生成失败') } })
  assert.match((await R.run(list, none.env)).failed[0].reason, /每一层都没生成出来/)
})

// 2026-11-30 Dylan: "不是简单能出一个东西，但是毫无美感". Layers all starting together read as a mess; the reference
// staggers them, pops each in, fades it out, shares one loop period and turns the ray layer.
test('layers are staged: one-shots enter one after another with a pop and a fade, loops share one period, rays turn', async () => {
  const { env, files } = fakeEnv({ effect: async (request) => ({ frames: Array.from({ length: 16 }, (_, i) => disc(64, request.loop ? 0.6 + 0.2 * Math.sin(i / 16 * Math.PI * 2) : 0.8)), blend: 'additive' }) })
  const list = P.checkPlan(P.parsePlanText([
    'effect | clear | 消除 | - | - | G base once 0.8: a swirl patterned tile lights up ; G dust once 1: sugar grains burst outward ; G shards once 1: jelly shards scatter',
    'effect | win | 中奖 | - | - | G flow loop 1.5: light flows along the outline ; G radiate loop 2.5: slow radial rays behind ; G spark loop 1: tiny sparks twinkle',
  ].join('\n'))).items
  const result = await R.run(list, env)
  assert.deepEqual(result.failed, [])
  const clear = JSON.parse(files.get('clear/clear.json')), a = clear.animations.clear
  assert.deepEqual(clear.slots.map((s) => [s.name, s.bone]), [['base', 'base'], ['dust', 'dust'], ['shards', 'shards']])
  assert.deepEqual(['base', 'dust', 'shards'].map((n) => a.slots[n].attachment[0].time || 0), [0, 0.12, 0.24])       // one after another
  assert.deepEqual([a.bones.dust.scale[0], a.bones.dust.scale.at(-1)], [{ time: 0.12, x: 0.72, y: 0.72 }, { time: 0.3, x: 1, y: 1 }])
  assert.deepEqual(a.slots.dust.rgba.map((k) => [k.time, k.color]), [[0.12, 'ffffffff'], [0.82, 'ffffffff'], [1.12, 'ffffff00']])
  const win = JSON.parse(files.get('win/win.json')).animations.win
  for (const n of ['flow', 'radiate', 'spark']) { const keys = win.slots[n].attachment; assert.equal(keys.at(-1).time, 2.5); assert.equal(keys.at(-1).name, keys[0].name) }
  assert.deepEqual(win.bones.radiate.rotate.map((k) => [k.time || 0, k.value || 0]), [[0, 0], [1.25, -180], [2.5, -360]])
  assert.ok(!win.bones.flow && !win.bones.spark)
  assert.deepEqual(win.slots.radiate.rgba, [{ color: 'ffffff8c' }])                                       // the rays sit back at 55 %, the icon is not washed white
})

// Generated "loops" often do not close (the last picture jumps back to the first); another seed does not cure that.
test('a loop that does not close gets its tail folded over its head, without generating again', async () => {
  const ramp = Array.from({ length: 18 }, (_, i) => disc(64, 0.3 + 0.03 * i))            // grows steadily: last and first differ
  const folded = R.closeLoop(ramp)
  assert.equal(folded.length, 12)
  const light = (f) => { let s = 0; for (let o = 3; o < f.rgba.length; o += 4) s += f.rgba[o]; return s }
  assert.ok(Math.abs(light(folded[0]) - light(ramp[12])) < Math.abs(light(ramp[0]) - light(ramp[17])) * 0.3)   // the new first picture sits next to the old tail
  assert.ok(Math.abs(light(folded[5]) - light(ramp[5])) < light(ramp[5]) * 0.4)                                 // and has turned into the head by the end of the fold
  const { env, calls } = fakeEnv({ effect: async (request) => { calls.effect.push(request); return { frames: ramp, blend: 'additive' } } })
  const result = await R.run(P.checkPlan(P.parsePlanText('effect | glow | 常亮 | - | - | G halo loop 1.2: a soft halo, a steady loop')).items, env)
  assert.match(result.done[0].fixes.join(), /halo 循环首尾接不上，已把结尾叠回开头/)
  assert.equal(calls.effect.length, 1); assert.deepEqual(result.done[0].issues, [])
})

// 2026-12-01 Dylan on the all-glow version: "也不能全是这样的曝光叠加处理". Three additive layers on one spot are a white disc.
test('only the first additive layer of an effect is at full strength; the blend itself is decided by the panel', async () => {
  const { env, files } = fakeEnv({ effect: async (request) => ({ frames: Array.from({ length: 16 }, (_, i) => disc(64, 0.6 + 0.2 * Math.sin(i / 16 * Math.PI * 2))), blend: 'additive' }) })
  const list = P.checkPlan(P.parsePlanText('effect | win | 中奖 | - | - | G flow loop 2: a ribbon of pink light flows around the outline ; G beads loop 2: small glossy candy beads drift in a loose ring ; G spark loop 2: tiny coloured sparkles twinkle')).items
  await R.run(list, env)
  const json = JSON.parse(files.get('win/win.json'))
  assert.deepEqual(json.slots.map((s) => [s.name, s.blend || 'normal']), [['flow', 'additive'], ['beads', 'additive'], ['spark', 'additive']])
  assert.equal(json.animations.win.slots.flow.rgba, undefined)
  assert.deepEqual([json.animations.win.slots.beads.rgba, json.animations.win.slots.spark.rgba], [[{ color: 'ffffff99' }], [{ color: 'ffffff99' }]])       // the later additive layers sit at 60 %
})
