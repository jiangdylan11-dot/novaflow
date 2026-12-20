import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {webcrypto as crypto,createHash} from 'node:crypto'
import vm from 'node:vm'
import {prepareRetake} from '../../worker/src/h3-retake.mjs'
import '../../renderer/ai-sequence-minimax-h3-prompt.workflow.js'

// Exercise the real submission adapter without creating a paid task.
const runtime=readFileSync(new URL('../../renderer/novaflow-web-runtime.js',import.meta.url),'utf8')
const block=(a,b)=>runtime.slice(runtime.indexOf(a),runtime.indexOf(b,runtime.indexOf(a)))
const plan={phrase:2,previous:{displayPrompt:'原稿',modelPrompt:'before'},revision:{displayPrompt:'改稿',modelPrompt:'after'}}
const original={width:384,height:384,steps:6,profile:'h3_original',fps:24,durationSeconds:4,mode:'fl2v',prompt:'before',seed:42,images:['a.png','b.png']}
function adapter(revision=plan,workerVersion){
  const calls=[],uploads=new Map(),pendingUploads=[],identity={},source=new Blob(['original'])
  const root={crypto,location:{hostname:'localhost'},NovaFlowWebRuntime:{},
    NovaFlowAiSequenceGeneration:{resources:()=>[{id:'old',promptId:'t1'}]},
    NovaFlowAiSequenceAssetBridge:{videoResourceIdentity:()=>identity,
      resolveVideoResource:async id=>({resourceId:id,blob:source})}}
  const context={root,Blob,uploads,pendingUploads,computeNodeEpoch:1,foartSessionObservers:new Set(),foartSessionEpoch:1,
    H3_IDEMPOTENT_TASK_RELEASE_ENABLED:false,originOf:()=>'',intentFrom:i=>i,tasks:new Map(),taskOrigins:new Map(),
    control:async(method,url,body)=>{assert.equal(url,'/api/web/tasks');calls.push(body);return {task:{id:'t'+calls.length}}},
    putReferences:async(id,refs)=>assert.equal(uploads.get(refs.find(r=>r.kind==='video').name).bytes.byteLength,source.size)}
  if(workerVersion){
    root.location.hostname='foart.net'
    context.computeNode={id:'owned'}
    const create=context.control
    context.control=async(method,url,body)=>url==='/api/web/workers'?
      {workers:[{id:'owned',worker_version:workerVersion}]}:create(method,url,body)
  }
  const session=vm.runInNewContext([
    block('const retakeDevelopment=','// Contains only this page session'),
    block('async function submitPrompt(body','// The renderer calls these with'),
    '({armH3Retake,retakeDrafts,submitPrompt})'].join('\n'),context)
  session.retakeDrafts.set('改稿',revision)
  const send=options=>session.submitPrompt({prompt:{module:'NovaFlowAiSequenceMiniMaxH3Workflow',method:'buildWorkflow',options}})
  const arm=(amplitude,phraseCorrection,visualRange)=>session.armH3Retake({visualRange,before:'原稿',after:'改稿',id:'old',current:()=>true,amplitude,phraseCorrection})
  return {send,calls,arm,context}
}
test('released feedback binds the corrected phrase and refuses old nodes before submitting',async()=>{
  for(const version of ['2.0.621','2.0.622']){
    const {send,arm,calls}=adapter(plan,version)
    await send(original)
    const fix={kind:'redraw',lo:24,hi:48,action:'Raise one hand and keep the other still.'}
    const release=arm(undefined,fix)
    try{
      const job=send({...original,prompt:'after'})
      if(version==='2.0.621'){
        await assert.rejects(job,/2\.0\.622/)
        assert.equal(calls.length,1)
      }else{
        await job
        assert.equal(calls[1].parameters.phraseCorrection,fix)
        assert.equal(calls[1].parameters.seed,42)
      }
    }finally{release()}
  }
})
test('site redraw may recreate the gallery bridge while the node is checked, but must preserve the actual take',async()=>{
  for(const changed of [false,true]){
    const {send,arm,calls,context}=adapter(plan,'2.0.622')
    await send(original)
    const release=arm()
    const control=context.control
    context.control=async(...args)=>{
      if(args[1]==='/api/web/workers'){
        const bridge=context.root.NovaFlowAiSequenceAssetBridge
        context.root.NovaFlowAiSequenceAssetBridge={...bridge,
          ...(changed?{videoResourceIdentity:()=>({})}:{})}
      }
      return control(...args)
    }
    try{
      const result=send({...original,prompt:'after'})
      if(changed){
        await assert.rejects(result,/原片/)
        assert.equal(calls.length,1)
      }else{
        await result
        assert.equal(calls[1].parameters.mode,'phrase_retake')
        assert.equal(calls[1].parameters.sha256,createHash('sha256').update('original').digest('hex'))
      }
    }finally{release()}
  }
})
test('only a bound retake sends the exact prior video, original seed and both approved timelines',async()=>{
  const {send,calls,arm}=adapter()
  assert.throws(arm,/无法绑定/)
  await send({...original,acceleration:'off'})
  const release=arm()
  await send({...original,seed:999,prompt:'after'})
  const {parameters:p,references:refs}=calls[1]
  assert.equal(p.mode,'phrase_retake')
  assert.equal(p.seed,42)
  assert.equal(p.acceleration,'off')
  assert.equal(p.phrase,2)
  assert.equal(p.previous,plan.previous)
  assert.equal(p.revision,plan.revision)
  assert.equal(p.sha256,createHash('sha256').update('original').digest('hex'))
  assert.equal(refs.length,1)
  assert.equal(refs[0].name,p.source)
  assert.equal(refs[0].kind,'video')
  await assert.rejects(send({...original,prompt:'after'}),/未生成/)
  release()
  await send(original)
  assert.equal(calls[2].parameters.mode,'fl2v')
})
test('amplitude correction binds the approved direction, endpoints and original video',async()=>{
  const {send,calls,arm,context}=adapter({previous:plan.previous,revision:plan.revision,amplitude:'smaller'})
  await send(original)
  assert.throws(()=>arm('larger'),/无法绑定/)
  const release=arm('smaller')
  for(const name of original.images){
    context.uploads.set(name,{bytes:new Uint8Array(1),kind:'image'})
    context.pendingUploads.push({name,kind:'image',bytes:1})
  }
  await send({...original,seed:999,prompt:'after'})
  release()
  const {parameters:p,references:refs}=calls[1]
  assert.equal(p.seed,42)
  assert.equal(p.amplitude,'smaller')
  assert.deepEqual(Array.from(refs,r=>r.name),[...original.images,p.source])
  assert.equal(p.images,original.images)
  await assert.rejects(prepareRetake({parameters:p,refs}),/仅支持本机开发环境/)
  await assert.rejects(prepareRetake({parameters:{...p,phrase:1},refs,allowMotionRepair:true}),/仅支持本机开发环境/)
})
test('an explicit beat stays attached to its original phrase on submission',async()=>{
  const {send,calls,arm}=adapter({...plan,phrase:3,beat:11})
  await send(original)
  const release=arm()
  await send({...original,prompt:'after'})
  const {parameters}=calls[1]
  assert.equal(parameters.mode,'phrase_retake')
  assert.equal(parameters.phrase,3)
  assert.equal(parameters.beat,11)
  release()
})
test('changed dimensions, draft, source or node cannot silently trigger full rerender',async()=>{
  const {send,calls,arm,context}=adapter()
  await send(original)
  const release=arm()
  for (const change of [{width:640},{prompt:'other'},{steps:8},{fps:16},{loras:[{}]}])
    await assert.rejects(send({...original,prompt:'after',...change}),/未生成/)
  context.computeNodeEpoch++
  await assert.rejects(send({...original,prompt:'after'}),/未生成/)
  context.computeNodeEpoch--
  context.root.NovaFlowAiSequenceAssetBridge.videoResourceIdentity=()=>({})
  await assert.rejects(send({...original,prompt:'after'}),/未生成/)
  release()
  assert.equal(calls.length,1)
})
test('retake worker rejects extra files and a non-task source before reading any bytes',async()=>{
  const p={...original,mode:'phrase_retake',phrase:2,source:'../other.mp4',previous:{durationSeconds:4}}
  const ref={kind:'video',name:p.source}
  for(const refs of [[],[ref],[ref,ref]])await assert.rejects(prepareRetake({parameters:p,refs}),/当前任务的原片/)
})
test('a spin repair is tied to the actual take, with no caller supplied frame interval',async()=>{
  const h=globalThis.NovaFlowAiSequenceMiniMaxH3PromptWorkflow
  const intent={prompt:'Breaking 头转',durationSeconds:4,h3Mode:'first_last',
    references:[{key:'first_frame',sourceId:'abc'}]}
  const first={...intent,displayPrompt:'【画面与动作】0–1秒：入招。1–3秒：头转数圈。3–4秒：落地。',
    modelPrompt:'0–1s: Dip. 1–3s: Headspin. 3–4s: Land.',
    actingCues:['0–1','1–3','3–4'].map(range=>({range,zh:'',en:''}))}
  h.reconcilePerformance(intent,first,'test')
  assert.equal(h.spinRevision(first.displayPrompt,'优化起手式'),'entry')
  assert.equal(h.spinRevision(first.displayPrompt,'出招接不上'),'exit')
  assert.equal(h.spinRevision(first.displayPrompt,'出招改成风车'),'')
  assert.equal(h.spinRevision('待机','入招出招'),'')
  const revision={...first,actingCues:undefined,displayPrompt:first.displayPrompt.replace('入招','起势'),
    modelPrompt:'From 0–1 seconds, wind. From 1–3 seconds, several revolutions. From 3–4 seconds, land.'}
  const edit={...intent,prompt:first.displayPrompt,requirements:'入招出招要有起手式'}
  const accepted=h.reconcilePerformance(edit,revision,'test')
  assert.equal(h.retakePlan(accepted).spinTransition,'both')
  assert.equal(h.retakePlan(accepted).previous,first)
  assert.equal(h.retakePlan(h.reconcilePerformance(edit,revision,'someone else')),undefined)
  const {send,calls,arm}=adapter({spinTransition:'both',previous:plan.previous,revision:plan.revision})
  await send({...original})
  const release=arm()
  await send({...original,prompt:'after'})
  const p=calls[1].parameters
  assert.equal(p.spinTransition,'both')
  assert.equal(p.phrase,undefined)
  await assert.rejects(prepareRetake({parameters:p}),/本机开发/)
  await assert.rejects(prepareRetake({parameters:{...p,phrase:1},allowMotionRepair:true}),/拍号/)
  release()
})

test('confirmed visual range cannot be silently ignored by a pre-625 worker',async()=>{
  for(const version of ['2.0.622','2.0.624','2.0.625']){
    const {send,arm,calls}=adapter(plan,version)
    await send(original)
    const release=arm(undefined,undefined,[28,40])
    try{
      const job=send({...original,prompt:'after'})
      if(version!=='2.0.625')await assert.rejects(job,/2\.0\.625/)
      else {await job;assert.deepEqual(calls[1].parameters.visualRange,[28,40])}
    }finally{release()}
  }
})

test('local correction reports a stable task-specific completion key even without a graph',async()=>{
  const src=readFileSync(new URL('../../worker/src/worker-core.mjs',import.meta.url),'utf8')
  const code=src.slice(src.indexOf('    let promptId=localCopy'),src.indexOf('    state.stats.completed',src.indexOf('    let promptId=localCopy')))
  const calls=[]
  for(const id of ['job-a','job-a','job-b']){
    const sandbox={task:{id},localCopy:{bytes:new Uint8Array(45)},retake:{},checkCancelled(){},intent:null,
      comfy:{systemStats:async()=>({})},join:(...xs)=>xs.join('/'),writeFile:async()=>{},stat:async()=>({size:45}),
      outDir:'output',parameters:{durationSeconds:2},startedAt:0,state:{},seed:null,
      callControl:async(method,path,{body})=>{calls.push(body)}}
    await vm.runInNewContext('(async()=>{'+code+'})()',sandbox)
  }
  assert.deepEqual(calls.map(c=>c.prompt_id),['h3-local-edit-job-a','h3-local-edit-job-a','h3-local-edit-job-b'])
  assert.ok(calls.every(c=>c.outputs[0].kind==='video'))
})
