// 特效 → Spine 工程 (aifx-spine-project.js): an old game's effect project is the spec (slot, frame count, key times,
// loop, blend, names), the generated effect around the new picture is the content; 扫光 comes from the 特效扫光 core.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const renderer = join(dirname(fileURLToPath(import.meta.url)), '../../renderer')
for (const name of ['spine-sequence-atlas.js', 'sweep-light.core.js', 'aifx-spine-project.js']) vm.runInThisContext(readFileSync(join(renderer, name), 'utf8'), { filename: name })
const P = globalThis.NovaFlowAifxSpineProject
const runtime = readFileSync(join(renderer, 'aifx-repaint-runtime.js'), 'utf8')
const brand = readFileSync(join(renderer, 'novaflow-brand-runtime.js'), 'utf8')
const index = readFileSync(join(renderer, 'index.html'), 'utf8')

// a tiny old project like the reference btn: one additive slot, 4 pictures 40x30 stored (shown 50x38), a 0.4 s loop
function oldProject() {
  const names = ['btn_00', 'btn_01', 'btn_02', 'btn_03']
  const atlas = ['btn.jpg', 'size: 168,32', 'format: RGBA8888', 'filter: Linear,Linear', 'repeat: none', 'pma: true',
    ...names.flatMap((n, i) => ['images/JPG/' + n, '  rotate: false', `  xy: ${1 + i * 42}, 1`, '  size: 30, 20', '  orig: 40, 30', '  offset: 5, 5', '  index: -1']), ''].join('\n')
  const json = {
    skeleton: { hash: 'x', spine: '4.2.19', x: -25, y: -19, width: 50, height: 38, images: './images/', audio: '' },
    bones: [{ name: 'root' }],
    slots: [{ name: 'btn', bone: 'root', attachment: 'btn_00', blend: 'additive' }],
    skins: [{ name: 'default', attachments: { btn: Object.fromEntries(names.map((n) => [n, { path: 'images/JPG/' + n, width: 50, height: 38 }])) } }],
    animations: { btn: { slots: { btn: { attachment: [{ name: 'btn_00' }, { time: 0.1, name: 'btn_01' }, { time: 0.2, name: 'btn_02' }, { time: 0.3, name: 'btn_03' }, { time: 0.4, name: 'btn_00' }] } } } },
  }
  const page = new Uint8Array(168 * 32 * 4)
  for (let i = 0; i < page.length; i += 4) { page[i] = 40; page[i + 1] = 200; page[i + 2] = 220; page[i + 3] = 255 }
  return [
    { name: 'btn.json', blob: new TextEncoder().encode(JSON.stringify(json)) },
    { name: 'btn.atlas', blob: new TextEncoder().encode(atlas) },
    { name: 'btn.jpg', rgba: page, width: 168, height: 32 },
  ]
}
// a generated clip: 24 frames 200x200 on black, the picture 60x40 in the middle, a ring of light around it
function clip() {
  const W = 200, H = 200, frames = []
  for (let f = 0; f < 24; f++) {
    const rgba = new Uint8Array(W * H * 4)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = Math.max(0, Math.abs(x - 100) - 30), dy = Math.max(0, Math.abs(y - 100) - 20), d = Math.hypot(dx, dy)
      const v = d > 0 && d < 20 ? Math.round(240 * (1 - d / 20)) : 0
      const p = (y * W + x) * 4; rgba[p] = v; rgba[p + 1] = v >> 1; rgba[p + 2] = v >> 2; rgba[p + 3] = 255
    }
    frames.push({ width: W, height: H, rgba })
  }
  return { frames, place: { x: 70 / 200, y: 80 / 200, w: 60 / 200, h: 40 / 200 } }
}
const memory = () => { const files = {}; return { files, write: async (name, data) => { files[name] = typeof data === 'string' ? data : new Uint8Array(data) } } }

test('the files of a Spine project are told apart from other material', () => {
  assert.equal(P.isProjectFiles([{ name: 'a.json' }, { name: 'a.atlas' }, { name: 'a.png' }]), true)
  assert.equal(P.isProjectFiles([{ name: 'a.png' }, { name: 'b.png' }]), false)
  assert.equal(P.isProjectFiles([{ name: 'a.json' }]), false)
})

test('the old project gives the spec: slot, pictures in key order, key times, display and stored size, loop, blend', async () => {
  const project = await P.readProject(oldProject())
  const [slot] = P.sequenceSlots(project)
  assert.equal(slot.slot, 'btn'); assert.equal(slot.blend, 'additive'); assert.equal(slot.loop, true)
  assert.deepEqual(slot.names, ['btn_00', 'btn_01', 'btn_02', 'btn_03'])
  assert.deepEqual(slot.display, { width: 50, height: 38 }); assert.deepEqual(slot.stored, { width: 40, height: 30 })
  assert.equal(slot.duration, 0.4)
  const pic = await P.regionRgba(project, 'images/JPG/btn_01')
  assert.equal(pic.width, 40); assert.equal(pic.height, 30)
  assert.equal(pic.rgba[3], 0, 'the packed whitespace comes back empty')
  assert.equal(pic.rgba[((5 + 2) * 40 + 7) * 4 + 3], 255, 'the packed pixels sit at their offset (from the bottom)')
})

test('the new pictures keep the old names and the old stored-to-shown ratio, sized around the new picture', async () => {
  const project = await P.readProject(oldProject())
  const { frames, place } = clip()
  const built = P.buildSlotFrames(project, 'btn', { frames, place, picture: { width: 30, height: 20 } })
  assert.deepEqual(built.frames.map((f) => f.path), ['images/JPG/btn_00', 'images/JPG/btn_01', 'images/JPG/btn_02', 'images/JPG/btn_03'])
  // picture 60 px on the stage = 30 px for real: the ring (20 px out on the stage) is 10 px out on each side
  assert.ok(built.display.width >= 48 && built.display.width <= 56, 'display width ' + built.display.width)
  assert.ok(built.display.height >= 38 && built.display.height <= 46, 'display height ' + built.display.height)
  assert.equal(built.stored.width, Math.round(built.display.width * 40 / 50))
  // additive light on black is stored as straight alpha (black → transparent)
  const f = built.frames[0]
  assert.equal(f.rgba[3], 0, 'the empty corner is transparent')
})

test('the written project has every picture, the old names and timing, the new size, and Spine reads it', async () => {
  const project = await P.readProject(oldProject())
  const { frames, place } = clip()
  const built = P.buildSlotFrames(project, 'btn', { frames, place, picture: { width: 30, height: 20 } })
  const out = memory()
  const result = await P.writeProject(project, [built], { write: out.write })
  assert.deepEqual(Object.keys(out.files).sort(), ['btn.atlas', 'btn.json', 'btn.png'])
  const json = JSON.parse(out.files['btn.json'])
  assert.deepEqual(json.animations, JSON.parse(JSON.stringify(project.json.animations)), 'timing untouched')
  assert.deepEqual(json.skins[0].attachments.btn.btn_02, { path: 'images/JPG/btn_02', width: built.display.width, height: built.display.height })
  const regions = P.parseAtlas(out.files['btn.atlas'])[0].regions
  assert.deepEqual(regions.map((r) => r.name), built.frames.map((f) => f.path))
  assert.deepEqual([regions[0].origW, regions[0].origH], [built.stored.width, built.stored.height])
  assert.equal(P.parseAtlas(out.files['btn.atlas'])[0].pma, true, 'the old page setting is kept')
  assert.match(P.sizeReport(result.sizes), /btn：50×38 → \d+×\d+/)
})

test('扫光 on the picture comes from the 特效扫光 core as its own additive slot keyed at the same times', async () => {
  const project = await P.readProject(oldProject())
  const { frames, place } = clip()
  const built = P.buildSlotFrames(project, 'btn', { frames, place, picture: { width: 30, height: 20 } })
  const rgba = new Uint8Array(30 * 20 * 4).fill(255)
  const sweep = P.sweepSlotFrames(project, built, { width: 30, height: 20, rgba })
  assert.equal(sweep.slot, 'btn_sweep'); assert.equal(sweep.frames.length, 4)
  const out = memory()
  await P.writeProject(project, [built, sweep], { write: out.write })
  const json = JSON.parse(out.files['btn.json'])
  assert.deepEqual(json.slots.map((s) => [s.name, s.blend]), [['btn', 'additive'], ['btn_sweep', 'additive']])
  assert.deepEqual(json.animations.btn.slots.btn_sweep.attachment.map((k) => [k.time || 0, k.name]), [[0, 'btn_sweep_00'], [0.1, 'btn_sweep_01'], [0.2, 'btn_sweep_02'], [0.3, 'btn_sweep_03'], [0.4, 'btn_sweep_00']])
  assert.equal(P.wantsSweep('按钮四周发光，加一道扫光'), true)
  assert.equal(P.wantsSweep('按钮四周发光'), false)
})

test('without an old project the description decides loop and length; names come from the picture', async () => {
  const loop = P.defaultProject({ name: '购买 buy_btn.png', description: '边缘一圈光，循环', clipSeconds: 1.6 })
  assert.equal(loop.loop, true); assert.equal(loop.seconds, 0.9); assert.equal(loop.name, 'buy_btn')
  const once = P.defaultProject({ name: 'win.png', description: '金币爆开 1.2 秒', clipSeconds: 1.6 })
  assert.equal(once.loop, false); assert.equal(once.seconds, 1.2)
  const { frames, place } = clip()
  const built = P.buildSlotFrames(loop, 'buy_btn', { frames, place, picture: { width: 30, height: 20 } })
  assert.equal(built.frames.length, Math.round(0.9 * 15))
  assert.equal(built.stored.width, built.display.width)
  const out = memory()
  await P.writeProject(loop, [built], { write: out.write })
  const json = JSON.parse(out.files['buy_btn.json'])
  assert.equal(json.slots[0].blend, 'additive')
  assert.equal(json.skins[0].attachments.buy_btn.buy_btn_00.width, built.display.width)
})

test('the 特效 panel takes a project through its own material entry and exports it from the export dialog', () => {
  assert.match(runtime, /if \(window\.NovaFlowAifxSpineProject && window\.NovaFlowAifxSpineProject\.isProjectFiles\(files\)\) return adoptSpineProject\(files\)/)
  assert.match(runtime, /if \(kind === 'spine'\) return exportSpineProject\(options\)/)
  assert.match(runtime, /if \(entry\.kind === 'project'\) return useSpineProject\(entry\)/)
  assert.match(runtime, /accept="[^"]*,\.json,\.atlas"/)
  // the Spine tab of the export dialog stays for 特效; only 音视 drops it
  assert.match(brand, /setNovaflowAifxExportControlUnavailable\(button, context === "ai-sequence"\);/)
  assert.match(index, /<script src="\.\/aifx-spine-project\.js\?v=[^"]+"><\/script>/)
})

// Dylan 2026-11-29: the input row (底图 | 视频 | 风格) gets a 工程 slot of its own, optional, same look and drag-in
test('the input row has an optional 工程 slot that takes a project (files, a folder, or its resource row) and can be cleared', () => {
  assert.match(runtime, /slot\.innerHTML = '<span class="aifx-slot-plus"><\/span><span class="aifx-slot-name">工程<\/span>'/)
  assert.match(runtime, /el\.hasAttribute\('data-project-slot'\) \? 'project'/)
  assert.match(runtime, /if \(kind === 'project'\) \{\s*if \(!\(window\.NovaFlowAifxSpineProject && window\.NovaFlowAifxSpineProject\.isProjectFiles\(files\)\)\)/)
  assert.match(runtime, /if \(layer \|\| entry\.kind !== 'project'\) throw new Error/)
  assert.match(runtime, /const droppedFolder = \(transfer\) =>/)
  assert.match(runtime, /off\.addEventListener\('click', guard\(async \(event\) => \{ if \(event\) event\.stopPropagation\(\); if \(!state\.isGenerating\) await clearSpineProject\(\) \}\)\)/)
  // what the board plays with a project chosen is what 导出动画工程 writes
  assert.match(runtime, /state\.resultFrames = candidate\.spinePreview/)
})

test('a result the panel already closed into a loop (candidate.looped) is one round: pictures are taken across it by key time', async () => {
  const project = await P.readProject(oldProject())
  const { frames, place } = clip()
  // mark every frame with its own brightness in one corner pixel so the picked frame can be read back
  frames.forEach((f, i) => { f.rgba[0] = 10 + i * 10 })
  const built = P.buildSlotFrames(project, 'btn', { frames, place, picture: { width: 30, height: 20 }, looped: { start: 0, count: frames.length } })
  assert.equal(built.notLoop, false)
  // keys at 0, 0.1, 0.2, 0.3 of a 0.4 s round over 24 frames -> frames 0, 6, 12, 18
  assert.deepEqual([0, 1, 2, 3].map((i) => built.stageAt(i)[0]), [10, 70, 130, 190])
})

test('the panel export never adds a software sweep slot: in 特效 a sweep is generated, not made by 特效扫光', () => {
  const source = readFileSync(join(renderer, 'aifx-spine-project.js'), 'utf8')
  const plan = source.slice(source.indexOf('async function planFromPanel'), source.indexOf('async function previewFromPanel'))
  assert.ok(!plan.includes('sweepSlotFrames(') && !plan.includes('loadSweepCore('))
  assert.match(plan, /const sweep = null/)
})

test('the slot takes the result own blend: a solid thing is written normal with real coverage, not brightness as alpha', async () => {
  const project = await P.readProject(oldProject())
  const { frames, place } = clip()
  // a dark solid block (chocolate) inside the picture area of every frame
  for (const f of frames) for (let y = 90; y < 110; y++) for (let x = 80; x < 120; x++) { const p = (y * 200 + x) * 4; f.rgba[p] = 70; f.rgba[p + 1] = 40; f.rgba[p + 2] = 20 }
  const built = P.buildSlotFrames(project, 'btn', { frames, place, picture: { width: 30, height: 20 }, blend: 'normal' })
  assert.equal(built.blend, 'normal')
  const f = built.frames[0], mid = (Math.floor(f.height / 2) * f.width + Math.floor(f.width / 2)) * 4
  assert.ok(f.rgba[mid + 3] > 240, 'the dark block is opaque, alpha ' + f.rgba[mid + 3])
  assert.ok(Math.abs(f.rgba[mid] - 70) <= 6 && Math.abs(f.rgba[mid + 2] - 20) <= 6, 'and keeps its own dark colour')
  assert.equal(f.rgba[3], 0, 'black stays empty')
  const out = memory()
  const result = await P.writeProject(project, [built], { write: out.write })
  const json = JSON.parse(out.files['btn.json'])
  assert.equal(json.slots[0].blend, undefined, 'normal = no blend key')
  assert.match(P.sizeReport(result.sizes), /混合由叠加改为正常/)
  // light stays additive, keyed by its brightness
  const light = P.buildSlotFrames(project, 'btn', { frames, place, picture: { width: 30, height: 20 }, blend: 'additive' })
  assert.equal(light.blend, 'additive')
  assert.ok(light.frames[0].rgba[mid + 3] < 90)
})

// Dylan 2026-12-02: one finished project + a sentence -> 桃子 redraws that project in 特效 (特效换风格) and writes it back
test('a project changed by a sentence: its own slot is the material and the redraw goes back at the old sizes and times', async () => {
  const project = await P.readProject(oldProject())
  const seq = await P.sourceSequence(project, 24)
  assert.equal(seq.slot, 'btn'); assert.equal(seq.width, 40); assert.equal(seq.height, 30)
  assert.equal(seq.frames.length, Math.round(0.4 * 24), 'one picture per tick along the old loop')
  const mid = seq.frames[0], p = ((5 + 2) * 40 + 7) * 4
  assert.equal(mid[p + 3], 255, 'opaque frame on black'); assert.ok(mid[p + 1] > 100, 'the light of the old picture')
  assert.equal(mid[3], 255); assert.equal(mid[0], 0, 'black where the old picture is empty')
  // the redrawn clip comes back at another size (the model's), 10 frames
  const frames = Array.from({ length: 10 }, (_, f) => { const rgba = new Uint8Array(80 * 60 * 4); for (let i = 0; i < rgba.length; i += 4) { rgba[i + 2] = 20 * f + 10; rgba[i + 3] = 255 } return { width: 80, height: 60, rgba } })
  const built = P.buildSlotFrames(project, 'btn', { frames, same: true })
  assert.deepEqual(built.display, { width: 50, height: 38 }); assert.deepEqual(built.stored, { width: 40, height: 30 })
  assert.deepEqual(built.crop, { x: 0, y: 0, w: 80, h: 60 })
  assert.equal(built.notLoop, false)
  // picture k (key time 0.1 k) takes the frame at the same share of the new clip (additive light keyed: alpha = brightness)
  assert.deepEqual(built.frames.map((f) => f.rgba[3]), [10, 70, 110, 150], "frames 0, 3, 5, 7 of 10")
  const out = memory()
  await P.writeProject(project, [built], out)
  const json = JSON.parse(out.files['btn.json'])
  assert.deepEqual(json.skins[0].attachments.btn.btn_02, { path: 'images/JPG/btn_02', width: 50, height: 38 })
  assert.equal(json.slots[0].blend, 'additive')
})

test('桃子 takes a project and a sentence to the 特效 panel, not to a slot tint in 动画', () => {
  const agent = readFileSync(join(renderer, 'xiaotao-art-agent.js'), 'utf8')
  assert.match(runtime, /loadProjectSequence: \(options = \{\}\) => adoptProjectSequence\(state\.spineProject, options\)/)
  // a motion change starts from a black plate of the same size and length, not from the old motion
  assert.match(runtime, /if \(options\.blank\)/)
  assert.match(runtime, /same: Boolean\(project && state\.source && state\.source\.fromProject === state\.spineProject\.id\)/)
  assert.match(agent, /async function projectTurn\(message\)/)
  assert.match(agent, /const changed=await projectTurn\(message\)/)
  assert.match(agent, /M\.loadProjectSequence\(\{blank:moves\}\)/)
  assert.match(agent, /action:'effect_generate',mode:'restyle'/)
  assert.match(agent, /action:'effect_export',format:'spine'/)
})
