const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const renderer = path.resolve(__dirname, '../../renderer')
require(path.join(renderer, 'spine-mesh-edit.js'))
const ME = globalThis.NovaFlowMeshEdit
const source = fs.readFileSync(path.join(renderer, 'spine-skeleton-editor.js'), 'utf8')
const fn = name => source.match(new RegExp('^  function ' + name + '\\([^]*?^  \\}', 'm'))[0]
const plain = value => JSON.parse(JSON.stringify(value))

function fixture(weighted = false) {
  const model = { weighted, width: 20, height: 20, hull: 3, tris: [0, 1, 2], edges: [], points: [[0, 0], [20, 0], [0, 20]].map(([x,y],src) => ({x,y,u:0,v:0,src,w:weighted ? [[1,1]] : null})) }
  const state = { json: {}, skin: 'default', weightEdit: { skin: 'default', slot: 'image', name: 'image', extra: [], order: null, bone: null, binding: null } }
  const writes = [], batches = [], statuses = [], edits = []
  const ctx = vm.createContext({ state, rt: { data: {} }, ME: () => ME, weCache: null,
    meshModelOf: () => ({model,slotBone:1,mats:[{a:1,b:0,c:0,d:1,worldX:0,worldY:0},{a:1,b:0,c:0,d:1,worldX:5,worldY:7}]}), renderWeightPanel() {}, status: msg => statuses.push(msg),
    Ops: { setMesh: (j,skin,slot,name,mesh) => ({skin,slot,name,mesh}) }, edit: (label,op) => edits.push({label,result:op(state.json)}),
    commitWeights: (m,label) => writes.push({model:m,label}), weighOneLayer() {}, batchEdit: (layers,label,op) => batches.push({layers,label,op}) })
  vm.runInContext(['weightContext','weightBones','finishBind','unbindAll','weightAction'].map(fn).join('\n'),ctx)
  return {model,state,writes,batches,statuses,edits,run:code=>vm.runInContext(code,ctx)}
}

test('opening unweighted mesh does not invent a parent binding or weight data', () => {
  const f = fixture(), before = JSON.stringify(f.model)
  assert.deepEqual(plain(f.run('weightBones(weightContext())')), [])
  assert.equal(f.run('weightContext().model.weighted'), false)
  assert.equal(JSON.stringify(f.model), before)
  f.run("weightAction('bind')")
  assert.deepEqual(plain(f.state.weightEdit.binding), [])
  assert.equal(f.writes.length, 0)
})

test('first explicit single-bone binding uses the selected bone, without adding the slot parent', () => {
  const f = fixture()
  f.state.weightEdit.binding = [2]
  f.run('finishBind()')
  assert.equal(f.writes.length, 1)
  assert.equal(f.writes[0].model.weighted, true)
  assert.deepEqual(f.writes[0].model.points.map(p=>plain(p.w)), [[[2,1]],[[2,1]],[[2,1]]])
  assert.equal(f.model.weighted, false, 'the original model stays unchanged until the edit commits')
})

test('first explicit multi-bone binding passes only selected bones to automatic weights', () => {
  const f = fixture()
  f.state.weightEdit.binding = [2,3]
  f.run('finishBind()')
  assert.equal(f.batches.length, 1)
  assert.deepEqual(plain(f.state.weightEdit.order), [2,3])
  assert.equal(f.writes.length, 0)
  // a bone the solver gives nothing (a point bone, one off the picture) stays bound, like Spine
  f.model.weighted = true
  f.model.points.forEach(p => { p.w = [[2,1]] })
  assert.deepEqual(plain(f.run('weightBones(weightContext())')), [2,3])
})

test('existing imported weights keep their binding; an empty binding unbinds the mesh where it is (Spine)', () => {
  const f = fixture(true)
  assert.deepEqual(plain(f.run('weightBones(weightContext())')), [1])
  f.state.weightEdit.binding = []
  f.run('finishBind()')
  assert.equal(f.writes.length, 0)
  assert.equal(f.batches.length, 0)
  assert.equal(f.edits.length, 1)
  // plain vertices in the slot bone's space (bone 1 sits at 5,7): the points do not move
  assert.deepEqual(f.edits[0].result.mesh.vertices, [-5,-7, 15,-7, -5,13])
  assert.equal(f.state.weightEdit.binding, null)
  assert.equal(f.model.weighted, true, 'the original model stays unchanged until the edit commits')
})

test('删除 on the last bound bone unbinds the mesh instead of refusing', () => {
  const f = fixture(true)
  f.state.weightEdit.bone = 1
  f.run("weightAction('delete')")
  assert.equal(f.edits.length, 1)
  assert.equal(f.edits[0].result.mesh.vertices.length, 6, 'two numbers per vertex: no weights')
  assert.equal(f.state.weightEdit.bone, null)
})

test('an empty binding on an unweighted mesh changes nothing', () => {
  const f = fixture()
  f.run("weightAction('bind')")
  f.run('finishBind()')
  assert.equal(f.edits.length + f.writes.length + f.batches.length, 0)
  assert.equal(f.state.weightEdit.binding, null)
})

test('weight operations cannot silently bind an unweighted mesh', () => {
  const f = fixture()
  for (const action of ['auto','smooth','prune']) f.run(`weightAction('${action}')`)
  assert.equal(f.batches.length, 0)
  assert.equal(f.writes.length, 0)
  assert.equal(f.model.weighted, false)
})
