import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {webcrypto as crypto,createHash} from 'node:crypto'
import vm from 'node:vm'
import {prepareRetake} from '../../worker/src/h3-retake.mjs'

// Exercise the real submission adapter without creating a paid task.
const runtime=readFileSync(new URL('../../renderer/novaflow-web-runtime.js',import.meta.url),'utf8')
const block=(a,b)=>runtime.slice(runtime.indexOf(a),runtime.indexOf(b,runtime.indexOf(a)))
const plan={phrase:2,previous:{displayPrompt:'原稿',modelPrompt:'before'},revision:{displayPrompt:'改稿',modelPrompt:'after'}}
const original={width:384,height:384,steps:6,profile:'h3_original',fps:24,durationSeconds:4,mode:'fl2v',prompt:'before',seed:42,images:['a.png','b.png']}
function adapter(revision=plan){
  const calls=[],uploads=new Map(),pendingUploads=[],identity={},source=new Blob(['original'])
  const root={crypto,location:{hostname:'localhost'},NovaFlowWebRuntime:{},
    NovaFlowAiSequenceGeneration:{resources:()=>[{id:'old',promptId:'t1'}]},
    NovaFlowAiSequenceAssetBridge:{videoResourceIdentity:()=>identity,
      resolveVideoResource:async id=>({resourceId:id,blob:source})}}
  const context={root,Blob,uploads,pendingUploads,computeNodeEpoch:1,foartSessionObservers:new Set(),foartSessionEpoch:1,
    H3_IDEMPOTENT_TASK_RELEASE_ENABLED:false,originOf:()=>'',intentFrom:i=>i,tasks:new Map(),taskOrigins:new Map(),
    control:async(method,url,body)=>{assert.equal(url,'/api/web/tasks');calls.push(body);return {task:{id:'t'+calls.length}}},
    putReferences:async(id,refs)=>assert.equal(uploads.get(refs[0].name).bytes.byteLength,source.size)}
  const session=vm.runInNewContext([
    block('const retakeDevelopment=','// Contains only this page session'),
    block('async function submitPrompt(body','// The renderer calls these with'),
    '({armH3Retake,retakeDrafts,submitPrompt})'].join('\n'),context)
  session.retakeDrafts.set('改稿',revision)
  const send=options=>session.submitPrompt({prompt:{module:'NovaFlowAiSequenceMiniMaxH3Workflow',method:'buildWorkflow',options}})
  const arm=()=>session.armH3Retake({before:'原稿',after:'改稿',id:'old',current:()=>true})
  return {send,calls,arm,context}
}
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
