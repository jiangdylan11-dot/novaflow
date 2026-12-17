import {createWorkflowHost} from '../../worker/src/comfy/workflow-host.mjs'
import {prepareComputeRenderer} from '../../tools/prepare-compute-renderer.mjs'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {createComfyClient} from '../../worker/src/comfy/comfy-client.mjs'

const load = (dir, context = {}) => {
  runInNewContext(readFileSync(new URL('../../'+dir+'/ai-sequence-minimax-h3.workflow.js',import.meta.url),'utf8'),context)
  return context.NovaFlowAiSequenceMiniMaxH3Workflow
}
const api = load('renderer')
const base = {mode:'i2v',images:['first.png'],prompt:'A rooster dances.',width:512,height:512,durationSeconds:3,fps:24,steps:8,seed:123}
const raw = {...base,h3Variant:'s3_raw',s3Correction:{strength:0.75,start:1,end:6}}
const find = (g,type) => Object.values(g).find(n=>n.class_type===type)

test('S3 correction is optional, follows acceleration and only feeds the guider',()=>{
  assert(!find(api.buildWorkflow(base),'ApplyH3Corrector'))
  for(const acceleration of ['off','sage']) for(const h3Variant of ['eros','s3_raw']){
    const opts={...raw,acceleration,h3Variant}
    const g=api.buildWorkflow(opts)
    assert(api.validateWorkflow(g,opts))
    const apply=g[find(g,'BasicGuider').inputs.model[0]]
    assert.equal(apply.class_type,'ApplyH3Corrector')
    assert.equal(g[apply.inputs.model[0]].class_type,acceleration==='sage'?'NovaFlowH3SageAttention':'UNETLoader')
    assert.equal(g[apply.inputs.corrector[0]].inputs.corrector,'s3_corrector.safetensors')
    assert.equal(apply.inputs.strength,0.75)
    assert.equal(apply.inputs.start_step,1)
    assert.equal(apply.inputs.end_step,6)
    assert.match(find(g,'UNETLoader').inputs.unet_name,/10Eros_.*hybrid-int8_HQ/)
    apply.inputs.strength=2
    assert.throws(()=>api.validateWorkflow(g,opts))
  }
})
test('reject invalid corrections and map legacy Raw reference jobs to Ref2VA',()=>{
  for(const s3Correction of [{strength:3},{start:4,end:2},{end:8},{start:-1}])
    assert.throws(()=>api.buildWorkflow({...raw,s3Correction}),/S3/)
  const g=api.buildWorkflow({...raw,images:[],mode:'r2v',referenceImages:['a.png'],s3Correction:{}})
  assert.match(find(g,'UNETLoader').inputs.unet_name,/ref2va/)
  assert.equal(find(g,'ApplyH3Corrector').inputs.end_step,-1)
})
test('missing optional runtime dependencies fail before queue submission',async()=>{
  const types={}
  const client=createComfyClient({baseUrl:'http://localhost:8188',fetchImpl:async url=>{
    const type=url.split('/').at(-1)
    return Response.json(type==='prompt'?{prompt_id:'ok'}:types[type]?{[type]:types[type]}:{})
  }})
  assert.equal(await client.queuePrompt(api.buildWorkflow(base)),'ok')
  const g=api.buildWorkflow(raw)
  await assert.rejects(client.queuePrompt(g),/ComfyUI-H3-Corrector/)
  types.ApplyH3Corrector={}
  types.LoadH3Corrector={input:{required:{corrector:[['s3_corrector.safetensors']]}}}
  assert.equal(await client.queuePrompt(g),'ok')
})

test('legacy S3 selections no longer change the checkpoint or enable correction',()=>{
  const legacy=api.buildWorkflow({...base,params:{h3Variant:'s3_raw'}})
  assert.match(find(legacy,'UNETLoader').inputs.unet_name,/10Eros_.*hybrid-int8_HQ/)
  assert(!find(legacy,'ApplyH3Corrector'))
  const settings=api.saveProfileSettings('beta5_int8',{s3Settings:{raw:true,enabled:false}})
  assert.equal(settings.s3Settings?.raw,undefined)
})
test('H3 generation uses final motion direction and local corrector availability',async t=>{
  const rendererDir=await mkdtemp(join(tmpdir(),'foart-h3-test-'))
  t.after(()=>rm(rendererDir,{recursive:true,force:true}))
  await prepareComputeRenderer({outputDir:rendererDir})
  const info={ApplyH3Corrector:{},LoadH3Corrector:{input:{required:{corrector:[['s3_corrector.safetensors']]}}}}
  const host=await createWorkflowHost({rendererDir,objectInfo:info})
  const build=options=>host.buildGraph({module:'NovaFlowAiSequenceMiniMaxH3Workflow',method:'buildWorkflow',options})
  for (const prompt of ['街舞鸡，听音乐点点头','普通待机，呼吸眨眼','原地走两步','不要跳舞，就点头','The dancer nods to hip-hop music.','静止。overall_soundscape: dance battle']){
    assert(!find(await build({...base,prompt}),'ApplyH3Corrector'),prompt)
  }
  for (const prompt of ['12拍街舞','侧踢后转身腾空','A fast hip-hop dance battle.','The rooster spins, then jumps forward.']){
    const graph=await build({...base,prompt})
    const corrector=find(graph,'ApplyH3Corrector')
    assert.equal(corrector?.inputs.strength,1,prompt)
    assert.equal(graph[find(graph,'BasicGuider').inputs.model[0]],corrector)
  }
  assert.equal(find(await build(raw),'ApplyH3Corrector').inputs.strength,0.75)
  delete info.ApplyH3Corrector
  assert(!find(await build({...base,prompt:'街舞'}),'ApplyH3Corrector'))
  info.ApplyH3Corrector={}
  info.LoadH3Corrector.input.required.corrector=[[]]
  assert(!find(await build({...base,prompt:'街舞'}),'ApplyH3Corrector'))
})
