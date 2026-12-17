import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { createWorkflowHost } from '../../worker/src/comfy/workflow-host.mjs'
import { prepareComputeRenderer } from '../../tools/prepare-compute-renderer.mjs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const moduleName = 'NovaFlowAiSequenceMiniMaxH3Workflow'
const context = {}
runInNewContext(readFileSync(new URL('../../renderer/ai-sequence-minimax-h3.workflow.js', import.meta.url), 'utf8'), context)
const api = context[moduleName]
const base = { mode:'fl2v', images:['first.png','last.png'], h3Variant:'original',
  prompt:'A dancer crosses his feet.', width:1024, height:1024, durationSeconds:4, fps:24, seed:123 }
const find = (graph, type) => Object.values(graph).find(n => n.class_type === type)

test('original H3 keeps the 24 fps timeline and applies the shift to sampling and scheduling', async t => {
  const rendererDir = await mkdtemp(join(tmpdir(),'foart-original-h3-'))
  t.after(() => rm(rendererDir, {recursive:true,force:true}))
  await prepareComputeRenderer({outputDir:rendererDir})
  const host = await createWorkflowHost({ rendererDir, objectInfo:{} })
  const catalogue = {
    UNETLoader:{input:{required:{unet_name:[['minimax_h3_fl2va_int8_convrot.safetensors']]}}},
    MiniMaxH3TurboLoRA:{input:{required:{lora_name:[['minimax_h3_turbo_4step.safetensors']],low_vram:['BOOLEAN']}}},
    MiniMaxH3SigmaShift:{input:{required:{shift_video:['FLOAT'],shift_audio:['FLOAT']}}},
    NovaFlowH3SageAttention:{input:{required:{model:['MODEL']}}},
  }
  const ready = await createWorkflowHost({rendererDir,objectInfo:catalogue})
  const build = options => ready.buildGraph({module:moduleName,method:'buildWorkflow',options})
  const auto = {...base,h3Variant:undefined}
  const graph = await build(auto)
  assert.ok(find(graph,'MiniMaxH3TurboLoRA'))
  assert.equal(find(graph,'BasicScheduler').inputs.steps,6)
  assert.equal(find(await build({...auto,steps:8}),'BasicScheduler').inputs.steps,8)
  assert.match(find(await build({...auto,h3Variant:'eros'}),'UNETLoader').inputs.unet_name,/10Eros/)
  assert.match(find(await build({...auto,mode:'r2v',images:[],referenceImages:['ref.png']}),'UNETLoader').inputs.unet_name,/ref2va/)
  delete catalogue.MiniMaxH3TurboLoRA
  assert.match(find(await build(auto),'UNETLoader').inputs.unet_name,/10Eros/)
  for (const acceleration of ['off','sage']) {
    const options = {...base, acceleration}
    const graph = await host.buildGraph({module:moduleName,method:'buildWorkflow',options})
    api.validateWorkflow(graph,options)
    const parent = node => graph[node.inputs.model[0]]
    const scheduler = find(graph,'BasicScheduler')
    const shift = parent(scheduler)
    const turbo = parent(shift)
    assert.equal(find(graph,'MiniMaxH3ImageToVideo').inputs.length,107)
    assert.equal(find(graph,'CreateVideo').inputs.fps,24)
    assert.equal(scheduler.inputs.steps,6)
    assert.equal(scheduler.inputs.scheduler,'beta')
    assert.equal(find(graph,'KSamplerSelect').inputs.sampler_name,'euler')
    assert.equal(shift.inputs.shift_video,34)
    assert.equal(turbo.class_type,'MiniMaxH3TurboLoRA')
    assert.equal(turbo.inputs.strength,2)
    assert.equal(parent(turbo).inputs.unet_name,'minimax_h3_fl2va_int8_convrot.safetensors')
    let upstream = parent(find(graph,'BasicGuider'))
    if (acceleration !== 'off') {
      assert.equal(upstream.class_type,'NovaFlowH3SageAttention')
      upstream = parent(upstream)
    }
    assert.equal(upstream,shift)
  }
})

test('original profile validates the acceleration chain and keeps 10Eros separate', () => {
  const options = {...base,acceleration:'sage',steps:8}
  const graph = api.buildWorkflow(options)
  assert.equal(find(graph,'BasicScheduler').inputs.steps,8)
  for (const [type,key,value] of [
    ['MiniMaxH3TurboLoRA','lora_name','other.safetensors'],
    ['MiniMaxH3TurboLoRA','strength',0],
    ['MiniMaxH3TurboLoRA','low_vram',false],
    ['NovaFlowH3SageAttention','model',['1',0]],
    ['MiniMaxH3SigmaShift','shift_video',12],
    ['BasicScheduler','model',['1',0]],
    ['BasicGuider','model',['1',0]],
  ]) {
    const copy = structuredClone(graph)
    find(copy,type).inputs[key] = value
    assert.throws(()=>api.validateWorkflow(copy,options))
  }
  assert.throws(()=>api.buildWorkflow({...base,mode:'r2v',images:[],referenceImages:['r.png']}),/FL2VA/)
  assert.throws(()=>api.buildWorkflow({...options,acceleration:'sol'}),/acceleration/)
  const legacy = api.buildWorkflow({...base,h3Variant:'eros'})
  assert.match(find(legacy,'UNETLoader').inputs.unet_name,/10Eros/)
  assert.equal(find(legacy,'MiniMaxH3TurboLoRA'),undefined)
  assert.equal(find(legacy,'BasicScheduler').inputs.steps,8)
})
