import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {webcrypto as crypto} from 'node:crypto'
import vm from 'node:vm'
import {prepareRetake} from '../../worker/src/h3-retake.mjs'
import '../../renderer/ai-sequence-minimax-h3-prompt.workflow.js'
import '../../renderer/ai-sequence-minimax-h3.workflow.js'
import '../../renderer/xiaotao-intent-reader.js'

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
    putReferences:async(id,refs)=>{for(const ref of refs)assert.equal(uploads.get(ref.name).bytes.byteLength,ref.kind==='video'?source.size:1)}}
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
  session.retakeDrafts.set(revision.revision.displayPrompt,revision)
  const send=options=>session.submitPrompt({prompt:{module:'NovaFlowAiSequenceMiniMaxH3Workflow',method:'buildWorkflow',options}})
  const arm=(amplitude,phraseCorrection,visualRange)=>session.armH3Retake({visualRange,before:revision.previous.displayPrompt,after:revision.revision.displayPrompt,id:'old',current:()=>true,amplitude,phraseCorrection})
  return {send,calls,arm,context}
}
test('phrase edits render the complete revised prompt with both original images, on site and in development',async()=>{
  for(const version of [undefined,'2.0.622','2.0.625']){
    const {send,arm,calls,context}=adapter(plan,version)
    assert.throws(arm,/无法绑定/)
    await send({...original,acceleration:'off'})
    const release=arm()
    context.root.NovaFlowAiSequenceAssetBridge.resolveVideoResource=()=>assert.fail('no source video upload')
    for(const name of original.images){
      context.uploads.set(name,{bytes:new Uint8Array(1),kind:'image'})
      context.pendingUploads.push({name,kind:'image',bytes:1})
    }
    await send({...original,seed:999,prompt:'after'})
    assert.deepEqual({...calls[1].parameters},{...original,prompt:'after',acceleration:'off'})
    assert.deepEqual(Array.from(calls[1].references,r=>r.name),original.images)
    await assert.rejects(send({...original,prompt:'after'}),/未生成/)
    release()
    await send(original)
    assert.equal(calls[2].parameters.mode,'fl2v')
  }
})
test('gallery wrapper may be replaced but the original video identity must be stable',async()=>{
  for(const changed of [false,true]){
    const {send,arm,calls,context}=adapter(plan,'2.0.625')
    await send(original)
    const release=arm()
    context.root.NovaFlowAiSequenceAssetBridge={...context.root.NovaFlowAiSequenceAssetBridge,
      ...(changed?{videoResourceIdentity:()=>({})}:{})}
    const job=send({...original,prompt:'after'})
    if(changed)await assert.rejects(job,/原片/)
    else await job
    assert.equal(calls.length,changed?1:2)
    release()
  }
})
for(const version of ['2.0.622','2.0.630'])test('older assistants bypass auto-retake for amplitude · '+version,async()=>{
  const {send,calls,arm,context}=adapter({previous:plan.previous,revision:plan.revision,amplitude:'smaller'},version)
  await send(original)
  const release=arm('smaller')
  context.root.NovaFlowAiSequenceAssetBridge.resolveVideoResource=()=>assert.fail('legacy assistant must not receive a retake')
  await send({...original,seed:999,prompt:'after'})
  release()
  assert.equal(calls.length,2)
  assert.equal(calls[1].parameters.mode,'fl2v')
  assert.equal(calls[1].parameters.seed,42)
  assert.equal(calls[1].parameters.amplitude,undefined)
})
for(const version of [undefined,'2.0.631'])test('amplitude binds the endpoints and original audio · '+version,async()=>{
  const {send,calls,arm,context}=adapter({previous:plan.previous,revision:plan.revision,amplitude:'smaller'},version)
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
test('a beat targets prompt text and sends no frame replacement metadata',async()=>{
  const {send,calls,arm}=adapter({...plan,phrase:3,beat:11})
  await send(original)
  const release=arm()
  await send({...original,prompt:'after'})
  const {parameters}=calls[1]
  assert.equal(parameters.mode,'fl2v')
  assert.equal(parameters.prompt,'after')
  assert.equal(parameters.phrase,undefined)
  assert.equal(parameters.beat,undefined)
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
  assert.equal(p.mode,'fl2v')
  assert.equal(p.spinTransition,undefined)
  assert.equal(p.prompt,'after')
  release()
})

test('stale frame ranges and pixel correction payloads cannot be submitted',async()=>{
  const {send,arm,calls}=adapter(plan,'2.0.625')
  await send(original)
  assert.throws(()=>arm(undefined,undefined,[28,40]),/不能指定替换帧/)
  assert.throws(()=>arm(undefined,{kind:'restoreGaze'}),/不能指定替换帧/)
  assert.equal(calls.length,1)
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

test('a monkey gaze correction changes the requested wording and renders one original-length H3 graph',async()=>{
  const h=globalThis.NovaFlowAiSequenceMiniMaxH3PromptWorkflow
  const reader=globalThis.FoartXiaotaoIntent
  const intent={prompt:'猴子扶杖待机',durationSeconds:2,h3Mode:'first_last',references:[{key:'first_frame',sourceId:'a'},{key:'last_frame',sourceId:'b'}]}
  const take=(lead,first,transition,body,sound)=>({
    durationSeconds:2,h3Mode:'first_last',
    displayPrompt:'【画面与动作】\n【镜头 1】'+lead.zh+'0–1.1秒：扶杖轻蹲。'+first.zh+'1.1–2秒：'+body.zh+transition.zh+'\n【环境声音】'+sound,
    modelPrompt:'integrated_multimodal_description: [Shot 1] '+lead.en+' 0–1.1s: Dip gently holding the staff. '+first.en+' 1.1–2s: '+body.en+' '+transition.en+'\noverall_soundscape: '+sound,
    actingCues:[{range:'0–1.1',...first},{range:'1.1–2',...transition}]
  })
  const base=take({zh:'猴子闭眼笑。',en:'A monkey smiles with closed eyes.'},{zh:'闭眼。',en:'Eyes close.'},
    {zh:'睁开双眼。',en:'The eyes reopen.'},{zh:'扶杖起身。',en:'Rise holding the staff.'},'Rustle.')
  const candidate=take({zh:'猴子扶杖待机。',en:'The monkey idles with the staff.'},{zh:'睁眼看前面。',en:'Eyes stay open facing forward.'},
    {zh:'保持目视前方。',en:'Keep looking forward.'},{zh:'跳走。',en:'Jump away.'},'Thunder.')
  h.reconcilePerformance(intent,base,'monkey')
  const feedback=reader.performanceChange({kind:'local',phrase:1,carryActing:true},'睁眼，保留扶杖起身。')
  const revise=(draft,requirements)=>h.reconcilePerformance({...intent,prompt:base.displayPrompt,requirements},draft,'monkey')
  const unchanged=revise(candidate,reader.performanceChange({kind:'local',phrase:1},'仅改起始表情。'))
  assert.equal(unchanged.actingCues[1],base.actingCues[1])
  // The reviewer knows the next cue is a continuation. It need not emit
  // the optional carryActing flag used by older clients.
  const times=Array.from({length:12},(_,i)=>i*.2)
  const windows=[{phrase:1,lo:0,hi:30,samples:[2,3]},{phrase:2,lo:30,hi:55,samples:[9,10]}]
  const edit=nextCue=>reader.parseChange(JSON.stringify({
    answer:'change',scope:'local',component:'acting',phrase:1,nextCue,plan:'笑着看前面。',
    samples:[{index:2,detail:'笑。'},{index:3,detail:'闭眼。'}]
  }),times,null,windows).scope
  const altered={...candidate,displayPrompt:candidate.displayPrompt.replace('扶杖轻蹲。','挥手。'),
    modelPrompt:candidate.modelPrompt.replace('Dip gently holding the staff.','Wave.')}
  const change=state=>reader.performanceChange(edit(state),'笑着看前面。')
  assert.equal(revise(altered,change('keep')).actingCues[1],base.actingCues[1])
  const incomplete={...altered,actingCues:[altered.actingCues[0],{range:'1.1–2',en:'',zh:''}]}
  assert.ok(revise(incomplete,change('continue')).scopeError)
  assert.ok(revise({...altered,modelPrompt:altered.modelPrompt.replace('Eyes stay open facing forward.','')},change('continue')).scopeError)
  const edited=revise(altered,change('continue'))
  assert.deepEqual(edited,revise(candidate,feedback))
  assert.match(edited.modelPrompt,/Dip gently holding the staff\./)
  assert.match(edited.displayPrompt,/扶杖轻蹲。/)
  assert.doesNotMatch(edited.displayPrompt,/跳走|闭眼|睁开双眼|Thunder/)
  assert.match(edited.displayPrompt,/睁眼看前面。1.1–2秒：扶杖起身。保持目视前方。/)
  const {send,calls,arm}=adapter(h.retakePlan(edited),'2.0.625')
  const opts={...original,durationSeconds:2,height:512,seed:1837471703,prompt:base.modelPrompt}
  await send(opts)
  h.rememberDraft({mode:'first_last',durationSeconds:2,prompt:edited.displayPrompt,modelText:edited.modelPrompt})
  const {modelText}=await h.compileForGeneration({mode:'first_last',durationSeconds:2,prompt:edited.displayPrompt})
  const release=arm()
  try {await send({...opts,prompt:modelText,seed:234})} finally {release()}
  const p=calls[1].parameters
  assert.equal(p.mode,'fl2v')
  assert.equal(p.seed,1837471703)
  assert.doesNotMatch(p.prompt,/closed eyes|Eyes close|reopen|Jump away|Thunder/)
  assert.match(p.prompt,/Eyes stay open facing forward.*1.1–2s: Rise holding the staff. Keep looking forward./)
  assert.match(p.prompt,/Rustle/)
  const graph=globalThis.NovaFlowAiSequenceMiniMaxH3Workflow.buildWorkflow(p)
  const nodes=Object.values(graph)
  assert.equal(nodes.find(n=>n.class_type==='MiniMaxH3ImageToVideo').inputs.length,56)
  assert.equal(nodes.find(n=>n.class_type==='RandomNoise').inputs.noise_seed,opts.seed)
  assert.equal(nodes.find(n=>n.class_type==='BasicScheduler').inputs.steps,6)
  assert.ok(nodes.some(n=>Object.values(n.inputs).includes(p.prompt)))
})
