'use strict'
// 复制网格 → 粘贴 (锁定顶点 / 不锁定): one mesh's vertices + weights onto other images / meshes
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path')
require(path.resolve(__dirname, '../../renderer/spine-structure.ops.js'))
const Ops = globalThis.NovaFlowSpineStructureOps

const mesh = (vertices, extra) => ({ type: 'mesh', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3], vertices, hull: 4, width: 10, height: 10, ...extra })
function fixture() {
  return {
    skeleton: { spine: '3.8.99' },
    bones: [{ name: 'root' }, { name: 'b', parent: 'root', x: 100 }],
    slots: [{ name: 'A', bone: 'root', attachment: 'src' }, { name: 'B', bone: 'b', attachment: 'pic' }, { name: 'C', bone: 'root', attachment: 'm2' }],
    skins: [{ name: 'default', attachments: {
      A: { src: mesh([0, 0, 10, 0, 10, 10, 0, 10]) },
      B: { pic: { path: 'pic', width: 20, height: 20, x: 3 } },
      C: { m2: mesh([1, 1, 2, 1, 2, 2, 1, 2], { path: 'm2pic' }) },
    } }],
    animations: { idle: { deform: { default: { C: { m2: [{ time: 0, vertices: [1, 1] }] } } } } },
  }
}
const att = (j, slot, name) => j.skins[0].attachments[slot][name]
const SRC = ['default', 'A', 'src']

test('不锁定: independent copies keep their picture, read the same local vertices, drop stale deform keys', () => {
  const out = Ops.pasteMesh(fixture(), SRC, [['default', 'B', 'pic'], ['default', 'C', 'm2']], false)
  assert.equal(out.count, 2)
  const pic = att(out.json, 'B', 'pic'), m2 = att(out.json, 'C', 'm2')
  assert.equal(pic.type, 'mesh'); assert.equal(pic.path, 'pic'); assert.equal(pic.x, undefined)
  // like Spine's linked mesh: slot B's copy reads the same local vertices on its own bone b
  assert.deepEqual(pic.vertices, [0, 0, 10, 0, 10, 10, 0, 10])
  assert.deepEqual(m2.vertices, att(out.json, 'A', 'src').vertices); assert.equal(m2.path, 'm2pic')
  assert.equal(out.json.nfMeshLinks, undefined)
  assert.ok(out.json.animations.idle.deform.default.C.m2, 'same vertex layout: m2 keeps its deform keys')
  // another layout: they go
  const f = fixture(); f.skins[0].attachments.A.src = mesh([0, 0, 10, 0, 10, 10], { uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], hull: 3 })
  const out2 = Ops.pasteMesh(f, SRC, [['default', 'C', 'm2']], false)
  assert.equal(out2.json.animations.idle.deform, undefined)
})

test('锁定顶点: editing the source mesh updates every locked copy; export strips the links', () => {
  let j = Ops.pasteMesh(fixture(), SRC, [['default', 'B', 'pic'], ['default', 'C', 'm2']], true).json
  assert.equal(j.nfMeshLinks.length, 2)
  assert.deepEqual(Ops.meshLinkSource(j, 'default', 'C', 'm2'), SRC)
  const five = { uvs: [0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0.5], triangles: [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4], vertices: [0, 0, 20, 0, 20, 20, 0, 20, 10, 10], hull: 4 }
  j = Ops.setMesh(j, 'default', 'A', 'src', five).json
  assert.deepEqual(att(j, 'C', 'm2').vertices, five.vertices)
  assert.deepEqual(att(j, 'C', 'm2').triangles, five.triangles)
  assert.deepEqual(att(j, 'B', 'pic').vertices, five.vertices)
  assert.equal(Ops.exportable(j).nfMeshLinks, undefined)
  assert.equal(Ops.editorData(j).nfMeshLinks, undefined)
  // 网格 unticked on a copy: its link goes
  j = Ops.meshToRegion(j, 'default', 'C', 'm2').json
  assert.equal(j.nfMeshLinks.length, 1)
  // 不锁定 over a locked copy unlocks it
  j = Ops.pasteMesh(j, SRC, [['default', 'B', 'pic']], false).json
  assert.equal(j.nfMeshLinks, undefined)
})

test('weights copy along; a locked copy used as the source links to the original', () => {
  const f = fixture()
  // weighted source: 1 bone per vertex (bone index 1 = b)
  f.skins[0].attachments.A.src.vertices = [1, 1, 0, 0, 1, 1, 1, 10, 0, 1, 1, 1, 10, 10, 1, 1, 1, 0, 10, 1]
  let j = Ops.pasteMesh(f, SRC, [['default', 'C', 'm2']], true).json
  assert.deepEqual(att(j, 'C', 'm2').vertices, f.skins[0].attachments.A.src.vertices)
  j = Ops.pasteMesh(j, ['default', 'C', 'm2'], [['default', 'B', 'pic']], true).json
  assert.deepEqual(Ops.meshLinkSource(j, 'default', 'B', 'pic'), SRC)
  assert.deepEqual(att(j, 'B', 'pic').vertices, f.skins[0].attachments.A.src.vertices)
  // renaming the source keeps the links
  j = Ops.renameAttachment(j, 'A', 'src', 'src2').json
  assert.deepEqual(Ops.meshLinkSource(j, 'default', 'B', 'pic'), ['default', 'A', 'src2'])
  assert.throws(() => Ops.pasteMesh(j, ['default', 'A', 'src2'], [['default', 'A', 'src2']], true), /没有别的/)
})

test('桃子: paste_mesh is in the plan contract, the tools and the editor', async () => {
  const fs = require('node:fs'), { pathToFileURL } = require('node:url')
  const C = await import(pathToFileURL(path.resolve(__dirname, '../../packages/shared/src/foart-tool-plan.mjs')).href)
  assert.ok(C.FOART_TOOL_SYSTEM.includes('paste_mesh'))
  const page = C.foartToolSystemFor({ schema: C.FOART_TOOL_SCHEMA, controls: [], animation: {} }, '')
  assert.ok(page.includes('paste_mesh') && page.length < 24000, 'animation page budget ' + page.length)
  const attachments = [{ skinName: 'default', slotName: 'A', name: 'src', type: 'mesh' }, { skinName: 'default', slotName: 'B', name: 'pic', type: 'region' }, { skinName: 'default', slotName: 'C', name: 'clip', type: 'clipping' }]
  const context = { schema: C.FOART_TOOL_SCHEMA, controls: [], animation: { active: true, loaded: true, attachments } }
  const plan = (o) => ({ schema: C.FOART_TOOL_SCHEMA, status: 'act', reply: '粘贴网格', operations: [{ action: 'animation', operation: 'paste_mesh', skinName: 'default', slotName: 'A', attachmentName: 'src', lock: true, attachments: [{ skinName: 'default', slotName: 'B', attachmentName: 'pic' }], ...o }] })
  assert.doesNotThrow(() => C.validateFoartPlan(plan({}), context))
  assert.throws(() => C.validateFoartPlan(plan({ attachmentName: 'nope' }), context))
  assert.throws(() => C.validateFoartPlan(plan({ attachments: [{ skinName: 'default', slotName: 'C', attachmentName: 'clip' }] }), context))
  assert.throws(() => C.validateFoartPlan(plan({ lock: 'yes' }), context))
  const R = (f) => fs.readFileSync(path.resolve(__dirname, '../../renderer', f), 'utf8')
  assert.match(R('xiaotao-foart-tools.js'), /op\.operation==='paste_mesh'/)
  assert.match(R('spine-skeleton-editor.js'), /op\.operation === 'paste_mesh'\) return agentPasteMesh\(op\)/)
  assert.ok(R('foart-tool-contract.js').includes('paste_mesh'))
})
