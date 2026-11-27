// 视频编辑 叠加模式: a video track's 正常 / 相加 / 正片叠底 / 滤色 (a 动画 slot's 混合) - the stage
// draws each with its canvas operation, the export blends it per plane, and plain tracks keep
// the old single overlay.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const renderer = path.resolve(__dirname, '../../renderer')
const previewSource = fs.readFileSync(path.join(renderer, 'video-editor.preview.js'), 'utf8')
const timelineSource = fs.readFileSync(path.join(renderer, 'video-editor.timeline.js'), 'utf8')
const capabilitiesSource = fs.readFileSync(path.join(renderer, 'novaflow-web-capabilities.js'), 'utf8')
const workspaceSource = fs.readFileSync(path.join(renderer, 'video-editor.workspace.js'), 'utf8')

function recordingContext(name, log) {
  const ctx = { name, globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '' }
  for (const fn of ['setTransform', 'fillRect', 'strokeRect', 'clearRect', 'save', 'restore', 'beginPath', 'rect', 'clip', 'setLineDash', 'fillText']) ctx[fn] = () => {}
  ctx.drawImage = (img) => log.push({ into: name, what: img && img.tag, op: ctx.globalCompositeOperation, alpha: ctx.globalAlpha })
  return ctx
}

function mountPreview(blends) {
  const log = []
  let n = 0
  const makeCanvas = () => { const name = 'canvas' + (n++); const c = { tag: name, style: {}, width: 0, height: 0, appendChild() {}, remove() {}, addEventListener() {}, focus() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) }; const g = recordingContext(name, log); c.getContext = () => g; return c }
  const document = { createElement: (tag) => (tag === 'canvas' ? makeCanvas() : tag === 'img' ? { tag: 'img' } : { tag, style: {}, hidden: false, appendChild() {}, addEventListener() {} }), addEventListener() {}, removeEventListener() {} }
  let timer = null
  const tracks = blends.map((blend, i) => ({ id: 't' + i, kind: 'video', visible: true, blend, clips: [] }))
  const entries = tracks.slice().reverse().map((track, i) => ({ clip: { id: 'c' + i, isImage: true, source: { url: 'x', width: 100, height: 100 }, transform: { centerX: 50, centerY: 50, scale: 1 } }, track, kind: 'video', gain: 1 }))
  const editor = { state: { canvas: { width: 100, height: 100 }, tracks }, activeClips: () => entries, allClips: () => entries.map((e) => e.clip), clipCount: () => entries.length, selectedClip: () => null, playhead: () => 0 }
  class FakeImage { constructor() { this.tag = 'img' } set src(v) { this._src = v; Promise.resolve().then(() => this.onload && this.onload()) } }
  const ctx = vm.createContext({ document, Image: FakeImage, setTimeout: (fn) => { timer = fn }, performance: { now: () => 1 }, getComputedStyle: () => ({ getPropertyValue: () => '', backgroundColor: '#242424' }), console })
  vm.runInContext(previewSource, ctx)
  const preview = ctx.NovaFlowVideoEditorPreview.mount({ host: { clientWidth: 132, clientHeight: 132, appendChild() {}, closest: () => null, ownerDocument: { defaultView: null, querySelector: () => null } }, editor })
  return { log, preview, flush: async () => { preview.tick(0); await Promise.resolve(); await Promise.resolve(); log.length = 0; preview.draw(); if (timer) timer() } }
}

test('plain tracks draw straight onto the stage, as before', async () => {
  const p = mountPreview(['normal', 'normal'])
  await p.flush()
  const layers = p.log.filter((e) => e.what === 'img')
  assert.equal(layers.length, 2)
  assert(layers.every((e) => e.into === 'canvas0' && e.op === 'source-over'))
})

test('相加 / 滤色 compose the frame on its own with lighter / screen, then onto the stage', async () => {
  for (const [blend, op] of [['additive', 'lighter'], ['screen', 'screen']]) {
    const p = mountPreview([blend, 'normal'])
    await p.flush()
    const layers = p.log.filter((e) => e.what === 'img')
    assert.equal(layers.length, 2)
    assert.deepEqual(layers.map((e) => e.op), ['source-over', op])
    assert(layers.every((e) => e.into !== 'canvas0'), 'layers go to the frame canvas')
    assert(p.log.some((e) => e.into === 'canvas0' && e.op === 'source-over' && e.what !== 'img'), 'the frame lands on the stage')
  }
})

test('正片叠底 keeps only the part over what the frame holds, then multiplies', async () => {
  const p = mountPreview(['multiply', 'normal'])
  await p.flush()
  const masked = p.log.find((e) => e.op === 'destination-in')
  assert(masked, 'the layer is cut to the frame first')
  assert(p.log.some((e) => e.op === 'multiply'))
})

test('the track header offers the same four choices as a 动画 slot, video tracks only, and undo sees them', () => {
  assert.match(timelineSource, /\['normal', '正常'\], \['additive', '相加'\], \['multiply', '正片叠底'\], \['screen', '滤色'\]/)
  assert.match(timelineSource, /if \(track\.kind === 'audio'\) btns\.append\(eye, mute, detach, del\);\s*else btns\.append\(eye, mute, detach, blendTrigger\(track\), del\);/)
  assert.match(timelineSource, /t\.visible, t\.mute, blendOf\(t\),/, 'the undo key includes the blend')
  assert.match(workspaceSource, /blend: isAudio \? 'normal' : editor\.blendOf\(track\)/)
})

test('the export blends a non-normal layer per plane in premultiplied space and keeps the plain overlay otherwise', () => {
  assert.match(capabilitiesSource, /const VIDEO_EDITOR_BLENDS = \{ additive: 'addition', screen: 'screen', multiply: 'multiply' \}/)
  assert.match(capabilitiesSource, /if \(!blend\) \{\s*filters\.push\('\[' \+ last \+ '\]\[l' \+ i \+ '\]overlay=/)
  assert.match(capabilitiesSource, /premultiply=inplace=1,format=gbrap\[bd/)
  assert.match(capabilitiesSource, /c3_mode=' \+ \(multiply \? 'normal' : blend\) \+ ',unpremultiply=inplace=1,format=rgba\[o/)
})
