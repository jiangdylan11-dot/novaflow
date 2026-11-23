// Exercise the actual canvas hit testing and pointer handlers, including the empty area
// below the tracks where the selection edges used to be unreachable.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const renderer = path.resolve(__dirname, '../../renderer')
require(path.join(renderer, 'spine-structure.ops.js'))
const Ops = globalThis.NovaFlowSpineStructureOps
const source = fs.readFileSync(path.join(renderer, 'spine-skeleton-editor.js'), 'utf8')
const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)))

function fixture({ full = false, first = 0 } = {}) {
  const track = ['bones', 'root', 'rotate']
  const other = ['bones', 'root', 'translate']
  const times = [first, first + 10, first + 20].map(f => f / 30)
  const keys = times.map(time => ({ path: track, time }))
  const state = { anim: 'idle', dope: { pxf: 10, f0: 0, scrollY: 0, keySel: keys,
    rows: Array.from({ length: full ? 8 : 2 }, () => ({ keys })), shift: false, offset: false },
    json: { bones: [{ name: 'root' }], animations: { idle: { bones: { root: {
      rotate: [...times.map((time, i) => ({ time, angle: i * 20, curve: i === 0 ? 'stepped' : undefined })), { time: 3, angle: 99 }],
      translate: [{ time: 0, x: 3 }, { time: 1, x: 8 }]
    } } } } } }
  const events = new Map()
  const canvas = { clientHeight: 210, style: {}, setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }), addEventListener: (name, fn) => events.set(name, fn) }
  let edits = 0
  const ctx = vm.createContext({ state, Ops, FPS: 30,
    $: () => canvas, document: { addEventListener() {} }, setTimeout() {},
    animOn: () => true, rowKeys: row => row.keys.map(key => ({ keys: [key], frame: key.time * 30 })),
    isKeySel: k => state.dope.keySel.some(s => JSON.stringify(s.path) === JSON.stringify(k.path) && Math.abs(s.time - k.time) < 1e-4),
    pathId: JSON.stringify, renderCurvePanel() {}, status() {},
    edit: (_label, op, after) => { const result = op(state.json); state.json = result.json; after(result); edits++ }
  })
  vm.runInContext(section('  const DOPE =', '  const KEY_COLOR =') +
    section('  function dopeEndFrame(', '  function rowKeys(') +
    section('  function dopeHit(', '  function setFrame(') +
    section('  function bindDope(', '  const TRACK_LABEL =') + '\nbindDope()', ctx)
  const pointer = (type, x, y, mods = {}) => events.get(type)({ clientX: x, clientY: y, pointerId: 1, button: 0, ...mods })
  const drag = (from, to, y) => { pointer('pointerdown', from, y); pointer('pointermove', to, y); pointer('pointerup', to, y) }
  return { state, canvas, ctx, pointer, drag, track, other, edits: () => edits,
    frames: () => Ops.keyTracks(state.json, 'idle').find(t => JSON.stringify(t.path) === JSON.stringify(track)).times.map(t => Math.round(t * 30)) }
}

test('both selection edges can be grabbed below the last row, including frame 0', () => {
  const f = fixture()
  assert.equal(vm.runInContext('dopeHit(dopeX(0), 130).edge', f.ctx), 'start')
  assert.equal(vm.runInContext('dopeHit(dopeX(20), 130).edge', f.ctx), 'end')
  f.pointer('pointermove', 400, 130)
  assert.equal(f.canvas.style.cursor, 'ew-resize')
})

test('right edge stretches all picked keys about the first frame and preserves other keys / curves', () => {
  const f = fixture()
  const untouched = JSON.stringify(f.state.json.animations.idle.bones.root.translate)
  f.drag(400, 600, 130)
  assert.deepEqual(f.frames(), [0, 20, 40, 90])
  assert.equal(f.state.json.animations.idle.bones.root.rotate[0].curve, 'stepped')
  assert.equal(JSON.stringify(f.state.json.animations.idle.bones.root.translate), untouched)
  assert.equal(f.state.dope.keySel.length, 3)
  assert.equal(f.edits(), 1)
})

test('left edge compresses about the last frame', () => {
  const f = fixture()
  f.drag(200, 300, 130)
  assert.deepEqual(f.frames(), [10, 15, 20, 90])
})

test('bottom grip remains usable with rows filling the whole sheet', () => {
  const f = fixture({ full: true })
  // scrolled to the end, the grips sit in the footer below the final row
  f.state.dope.scrollY = vm.runInContext('Math.max(0, state.dope.rows.length * DOPE.rowH - (210 - DOPE.rulerH) + DOPE.footer)', f.ctx)
  assert.equal(vm.runInContext('dopeHit(dopeX(20), 199).kind', f.ctx), 'scale')
  f.drag(400, 500, 199)
  assert.deepEqual(f.frames(), [0, 15, 30, 90])
})

test('the ruler grips stretch the picked keys even with a key on every row at both ends', () => {
  // 2026-11-23: with keys on every row at the span's ends the grips were only reachable below the rows
  const f = fixture({ full: true })
  assert.equal(vm.runInContext('dopeHit(dopeX(0), 28).edge', f.ctx), 'start')
  assert.equal(vm.runInContext('dopeHit(dopeX(20), 28).edge', f.ctx), 'end')
  // the ruler above the grips, and between them, still scrubs
  assert.equal(vm.runInContext('dopeHit(dopeX(20), 8).kind', f.ctx), 'ruler')
  assert.equal(vm.runInContext('dopeHit(dopeX(10), 28).kind', f.ctx), 'ruler')
  f.pointer('pointermove', 400, 28)
  assert.equal(f.canvas.style.cursor, 'ew-resize')
  f.drag(400, 600, 28)
  assert.deepEqual(f.frames(), [0, 20, 40, 90])
})

test('a picked key in the bottom row drags the picked keys, 移位 included, never the grip', () => {
  // 2026-11-23: the span's end sits on the picked keys, so a 移位 drag of the last visible row
  // became a stretch that moved one end only
  const f = fixture({ full: true })
  f.state.dope.shift = true
  f.drag(400, 450, 199)
  assert.deepEqual(f.frames(), [5, 15, 25, 95])
  assert.equal(f.state.dope.keySel.length, 3)
})

test('Shift, Ctrl+Shift and Alt+Shift presses add keys; the drag moves every picked key', () => {
  for (const mods of [{ shiftKey: true }, { ctrlKey: true, shiftKey: true }, { altKey: true, shiftKey: true }]) {
    const f = fixture()
    f.state.dope.keySel = [f.state.dope.keySel[0]]
    // a press with the modifier on the key at frame 20 (x = 400) adds it, nothing else is dropped
    f.pointer('pointerdown', 400, 45, mods); f.pointer('pointerup', 400, 45, mods)
    assert.equal(f.state.dope.keySel.length, 2, JSON.stringify(mods))
    // a plain drag of a picked key moves both, in 移位 the later key follows
    f.state.dope.shift = true
    f.drag(400, 450, 45)
    assert.deepEqual(f.frames(), [5, 10, 25, 95], JSON.stringify(mods))
  }
})

test('a Shift box adds to the picked keys', () => {
  const f = fixture()
  f.state.dope.keySel = [f.state.dope.keySel[0]]
  f.pointer('pointerdown', 290, 40, { shiftKey: true }); f.pointer('pointermove', 410, 50, { shiftKey: true }); f.pointer('pointerup', 410, 50, { shiftKey: true })
  assert.equal(f.state.dope.keySel.length, 3)
})

test('dragging a diamond still translates the selected keys', () => {
  const f = fixture()
  f.drag(400, 450, 45)
  assert.deepEqual(f.frames(), [5, 15, 25, 90])
})

test('scale cannot flip, cross frame zero, or create an edit on click', () => {
  const f = fixture({ first: 10 })
  f.drag(500, 500, 130)
  assert.equal(f.edits(), 0)
  f.drag(300, 100, 130)
  assert.deepEqual(f.frames(), [0, 15, 30, 90])
  const g = fixture()
  g.drag(400, 100, 130)
  assert.deepEqual(g.frames(), [0, 1, 90])
})

test('one selected time has no scale handles', () => {
  const f = fixture()
  f.state.dope.keySel = [f.state.dope.keySel[0]]
  assert.equal(vm.runInContext('dopeHit(dopeX(0), 130).kind', f.ctx), 'empty')
})

test('copied keys paste onto the picked track of the same kind, or onto the picked bone', () => {
  const rot = ['bones', 'root', 'rotate'], armRot = ['bones', 'arm', 'rotate'], armMove = ['bones', 'arm', 'translate']
  const state = { anim: 'idle', frame: 30, owners: null, dope: { pxf: 10, f0: 0, scrollY: 0, keySel: [{ path: rot, time: 0 }, { path: rot, time: 1 / 3 }], clip: null, owners: [],
    rows: [{ label: '旋转', paths: [armRot], indent: 1 }, { label: '平移', paths: [armMove], indent: 1 }] },
    json: { bones: [{ name: 'root' }, { name: 'arm', parent: 'root' }], animations: { idle: { bones: { root: { rotate: [{ angle: 5 }, { time: 1 / 3, angle: 40 }] } } } } } }
  const notes = []
  const ctx = vm.createContext({ state, Ops, FPS: 30, animOn: () => true, pathId: JSON.stringify, timeSec: () => state.frame / 30,
    status: (m) => notes.push(m), edit: (label, op, after) => { const r = op(state.json); state.json = r.json; after(r); notes.push(label) } })
  vm.runInContext(section('  function copySelectedKeys(', '  function cutSelectedKeys('), ctx)
  vm.runInContext('copySelectedKeys()', ctx)
  // a rotate track picked: the keys land there from the playhead
  state.dope.pasteTo = JSON.stringify(armRot)
  vm.runInContext('pasteKeysHere()', ctx)
  assert.deepEqual(state.json.animations.idle.bones.arm.rotate.map(k => [Math.round((k.time || 0) * 30), k.angle]), [[30, 5], [40, 40]])
  // a translate track is another kind: nothing pastes
  delete state.json.animations.idle.bones.arm
  state.dope.pasteTo = JSON.stringify(armMove)
  vm.runInContext('pasteKeysHere()', ctx)
  assert.equal(state.json.animations.idle.bones.arm, undefined)
  // no track picked, the arm bone picked: same result
  state.dope.pasteTo = null; state.dope.owners = [['bones', 'arm']]
  vm.runInContext('pasteKeysHere()', ctx)
  assert.equal(state.json.animations.idle.bones.arm.rotate.length, 2)
  assert.equal(state.json.animations.idle.bones.root.rotate.length, 2)
})
