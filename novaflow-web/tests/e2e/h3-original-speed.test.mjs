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

test('all local H3 modes and the worker image-to-video template default to six steps', () => {
  for (const profile of ['h3_original','beta5_int8']) {
    for (const mode of ['t2v','i2v','fl2v','r2v']) {
      assert.equal(api.stepsFor(profile,mode),6)
      const graph = JSON.parse(api.getWorkflowJson({profile,mode}))
      assert.equal(find(graph,'BasicScheduler').inputs.steps,6)
    }
  }
  const template = JSON.parse(readFileSync(new URL('../../worker/workflows/h3_i2v.json',import.meta.url),'utf8'))
  assert.equal(find(template.graph,'BasicScheduler').inputs.steps,6)
})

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
  assert.match(find(await build({...auto,profile:'beta5_int8'}),'UNETLoader').inputs.unet_name,/10Eros/)
  assert.match(find(await build({...auto,profile:'h3_original',steps:12}),'UNETLoader').inputs.unet_name,/minimax_h3_fl2va/)
  assert.ok(find(graph,'MiniMaxH3TurboLoRA'))
  assert.equal(find(graph,'BasicScheduler').inputs.steps,6)
  assert.equal(find(await build({...auto,steps:8}),'BasicScheduler').inputs.steps,8)
  assert.match(find(await build({...auto,h3Variant:'eros'}),'UNETLoader').inputs.unet_name,/10Eros/)
  assert.match(find(await build({...auto,mode:'r2v',images:[],referenceImages:['ref.png']}),'UNETLoader').inputs.unet_name,/ref2va/)
  const online = await createWorkflowHost({rendererDir,comfy:{requestJson:async()=>catalogue}})
  const submit = options => online.buildGraph({module:moduleName,method:'buildWorkflow',options})
  const ref = {...auto,profile:'h3_original',mode:'r2v',images:[],referenceImages:['ref.png']}
  await assert.rejects(submit(ref),/minimax_h3_ref2va.*LoraLoaderModelOnly/)
  catalogue.UNETLoader.input.required.unet_name[0].push('minimax_h3_ref2va_int8_convrot.safetensors')
  catalogue.LoraLoaderModelOnly={input:{required:{lora_name:[['minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors']]}}}
  assert.equal(find(await submit(ref),'BasicScheduler').inputs.steps,6)
  assert.equal(find(await submit({...auto,profile:'h3_original'}),'BasicScheduler').inputs.steps,6)
  const files = catalogue.UNETLoader.input.required.unet_name[0]
  const [fl, multi] = files
  const checkpoint = graph => find(graph,'UNETLoader').inputs.unet_name
  assert.equal(checkpoint(await submit(ref)),multi)
  assert.equal(checkpoint(await submit(base)),fl)
  files.push('Minimax_H3\\'+fl,'Minimax_H3/'+multi)
  assert.equal(checkpoint(await submit(base)),'Minimax_H3\\'+fl)
  assert.equal(checkpoint(await submit(ref)),'Minimax_H3/'+multi)
  files.splice(0,2)
  assert.equal(checkpoint(await submit(auto)),'Minimax_H3\\'+fl)
  assert.equal(checkpoint(await submit({...auto,profile:'h3_original'})),'Minimax_H3\\'+fl)
  const nestedRef = await submit(ref)
  api.validateWorkflow(nestedRef,ref)
  files[1]='other/'+multi
  await assert.rejects(submit(ref),/minimax_h3_ref2va/)
  files[1]='Minimax_H3/'+multi
  delete catalogue.MiniMaxH3TurboLoRA
  await assert.rejects(submit({...auto,profile:'h3_original'}),/MiniMaxH3TurboLoRA/)
  assert.match(find(await submit({...auto,profile:'beta5_int8'}),'UNETLoader').inputs.unet_name,/10Eros/)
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
    assert.equal(parent(turbo).inputs.unet_name,'Minimax_H3\\minimax_h3_fl2va_int8_convrot.safetensors')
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
  assert.equal(find(api.buildWorkflow({...base,mode:'r2v',images:[],referenceImages:['r.png']}),'MiniMaxH3TurboLoRA'),undefined)
  assert.throws(()=>api.buildWorkflow({...options,acceleration:'sol'}),/acceleration/)
  const legacy = api.buildWorkflow({...base,h3Variant:'eros'})
  assert.match(find(legacy,'UNETLoader').inputs.unet_name,/10Eros/)
  assert.equal(find(legacy,'MiniMaxH3TurboLoRA'),undefined)
  assert.equal(find(legacy,'BasicScheduler').inputs.steps,6)
})

test('reference Turbo is the first adapter, cannot be bypassed or stacked twice', () => {
  const descriptor = {name:'minimax_h3/motion.safetensors',modelFamily:'ref2va',kind:'standard',
    fingerprint:'v1:1:1:'+'a'.repeat(64),strength:0.65}
  const options = {mode:'multi_reference', profile:'h3_original', referenceImages:['a.png'],prompt:'Dance.',loras:[descriptor]}
  for (const acceleration of ['off','sage']) {
    const request = {...options, acceleration}
    const graph = api.buildWorkflow(request)
    const scheduler = find(graph,'BasicScheduler')
    assert.equal(scheduler.inputs.steps,6)
    assert.equal(scheduler.inputs.scheduler,'simple')
    assert.equal(find(graph,'KSamplerSelect').inputs.sampler_name,'res_multistep')
    assert.equal(find(graph,'MiniMaxH3SigmaShift'),undefined)
    const parent = node => graph[node.inputs.model[0]]
    const user = parent(find(graph,'NovaFlowH3SageAttention') || find(graph,'BasicGuider'))
    const turbo = parent(user)
    assert.equal(user.inputs.lora_name,descriptor.name)
    assert.equal(turbo.inputs.lora_name,'minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors')
    assert.equal(turbo.inputs.strength_model,1)
    assert.equal(parent(turbo).inputs.unet_name,'Minimax_H3\\minimax_h3_ref2va_int8_convrot.safetensors')
    assert.throws(()=>api.buildWorkflow({...request,loras:[{...descriptor,name:turbo.inputs.lora_name}]}),/internal Turbo/)
    assert.throws(()=>api.validateWorkflow(graph,{...request,loras:[]}),/LoRA/)
    turbo.inputs.strength_model = 0
    assert.throws(()=>api.validateWorkflow(graph,request),/strength/)
  }
})

test('web picker migrates the single-option panel once and submits the selected mode and steps', () => {
  const key = 'novaflow-h3-beta5-profiles-v1'
  const storage = new Map([[key,JSON.stringify({selected:'beta5_int8',uiVersion:4,defaultsVersion:3,
    settings:{beta5_int8:{steps:8,resolutionMode:'custom',width:1024,height:1024,durationSeconds:4}}})]])
  const load = () => {
    const page = {localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
      NovaFlowWebRuntime:{serverOnly(module,method,args){
        assert.equal(module,moduleName)
        assert.equal(method,'buildWorkflow')
        return args[0]
      }}}
    runInNewContext(readFileSync(new URL('../../web-dist/ai-sequence-minimax-h3.workflow.js',import.meta.url),'utf8'),page)
    return page[moduleName]
  }
  let web=load()
  assert.equal(web.getSelectedProfile(),'h3_original')
  assert.equal(web.getProfileSettings().width,1024)
  assert.equal(web.getProfileSettings().durationSeconds,4)
  assert.equal(web.stepsFor(undefined,'first_last'),6)
  assert.equal(web.stepsFor(undefined,'multi_reference'),6)
  web.saveProfileSettings('h3_original',{steps:7,referenceSteps:5})
  web.setSelectedProfile('beta5_int8')
  web=load()
  assert.equal(web.getSelectedProfile(),'beta5_int8')
  assert.equal(web.stepsFor(undefined,'multi_reference'),6)
  for (const profile of ['beta5_int8','h3_original']) {
    web.setSelectedProfile(profile)
    const options=web.buildWorkflow({mode:'r2v',referenceImages:['rooster.png'],prompt:'Dance.'})
    assert.equal(options.profile,profile)
    assert.equal(options.steps,profile==='h3_original'?5:6)
    const graph=api.buildWorkflow(options)
    assert.equal(find(graph,'BasicScheduler').inputs.steps,options.steps)
    assert.equal(find(graph,'UNETLoader').inputs.unet_name.includes('10Eros'),profile==='beta5_int8')
  }
  assert.equal(load().stepsFor(undefined,'image_video'),7)
  storage.set(key,JSON.stringify({selected:'beta5_int8',uiVersion:5,defaultsVersion:3,
    settings:{h3_original:{steps:9,referenceSteps:4},beta5_int8:{steps:8}}}))
  web=load()
  assert.equal(web.getSelectedProfile(),'beta5_int8')
  assert.equal(web.stepsFor(undefined,'image_video'),6)
  assert.equal(web.stepsFor('h3_original','multi_reference'),6)
  assert.equal(web.stepsFor('h3_original','image_video'),9)
  web.saveProfileSettings('beta5_int8',{steps:8})
  web.saveProfileSettings('h3_original',{referenceSteps:4})
  assert.equal(load().stepsFor('beta5_int8','image_video'),8)
  assert.equal(load().stepsFor('h3_original','multi_reference'),4)
})
