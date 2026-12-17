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

test('retired options have no effect on the model chain or queue dependencies',async()=>{
  const posted=[]
  const client=createComfyClient({baseUrl:'http://localhost:8188',fetchImpl:async url=>{
    posted.push(new URL(url).pathname)
    return Response.json({prompt_id:'ok'})
  }})
  for(const acceleration of ['off','sage']){
    const graph=api.buildWorkflow({...raw,acceleration})
    assert.deepEqual(graph,api.buildWorkflow({...base,profile:'beta5_int8',acceleration}))
    assert.equal(graph[find(graph,'BasicGuider').inputs.model[0]].class_type,acceleration==='off'?'UNETLoader':'NovaFlowH3SageAttention')
    assert.equal(await client.queuePrompt(graph),'ok')
  }
  assert.deepEqual(posted,['/prompt','/prompt'])
  const refs=api.buildWorkflow({...raw,images:[],mode:'r2v',referenceImages:['a.png']})
  assert.match(find(refs,'UNETLoader').inputs.unet_name,/ref2va/)
  assert(!find(refs,'ApplyH3Corrector'))
})

test('legacy S3 selections no longer change the checkpoint or enable correction',()=>{
  const legacy=api.buildWorkflow({...base,params:{h3Variant:'s3_raw'}})
  assert.match(find(legacy,'UNETLoader').inputs.unet_name,/10Eros_.*hybrid-int8_HQ/)
  assert(!find(legacy,'ApplyH3Corrector'))
  const settings=api.saveProfileSettings('beta5_int8',{s3Settings:{raw:true,enabled:false}})
  assert.equal(settings.s3Settings?.raw,undefined)
})
test('new H3 jobs skip correction even when installed, legacy settings are ignored',async t=>{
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
    assert(!find(graph,'LoadH3Corrector'),prompt)
    assert(!find(graph,'ApplyH3Corrector'),prompt)
    assert.equal(graph[find(graph,'BasicGuider').inputs.model[0]],find(graph,'NovaFlowH3SageAttention'))
  }
  assert.deepEqual(await build(raw),await build(base))
  delete info.ApplyH3Corrector
  assert(!find(await build({...base,prompt:'街舞'}),'ApplyH3Corrector'))
  info.ApplyH3Corrector={}
  info.LoadH3Corrector.input.required.corrector=[[]]
  assert(!find(await build({...base,prompt:'街舞'}),'ApplyH3Corrector'))
})
