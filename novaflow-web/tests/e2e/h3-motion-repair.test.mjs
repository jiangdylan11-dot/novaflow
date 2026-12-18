import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {webcrypto as crypto,createHash} from 'node:crypto'
import vm from 'node:vm'
import {prepareRetake} from '../../worker/src/h3-retake.mjs'
import '../../renderer/xiaotao-media-agent.js'
import '../../renderer/ai-sequence-minimax-h3.workflow.js'

const media=globalThis.NovaFlowMediaAgent
const text='[motion-repair F30-45 画面左侧单翅发力，另一侧收住 允许换参考一次]'
const o={width:384,height:384,steps:6,profile:'h3_original',fps:24,durationSeconds:3,mode:'r2v',prompt:text,
  seed:42,referenceVideos:['a.mp4','b.mp4','c.mp4']}
const runtime=readFileSync(new URL('../../renderer/novaflow-web-runtime.js',import.meta.url),'utf8')
const src=runtime.slice(runtime.indexOf('const retakeDevelopment='),runtime.indexOf('// Contains only this page session'))
function create(hostname='localhost'){
  const uploads=new Map(o.referenceVideos.map(name=>[name,{kind:'video',bytes:new TextEncoder().encode(name)}]))
  const context={root:{crypto,location:{hostname},NovaFlowMediaAgent:media},Blob,uploads,
    foartSessionEpoch:1,computeNodeEpoch:1,foartSessionObservers:new Set(),H3_IDEMPOTENT_TASK_RELEASE_ENABLED:false}
  const stage=vm.runInNewContext(src+'\n;stageMotionRepair',context)
  return {stage,context}
}

test('only an unambiguous side, frame range and one explicit retry can arm the local repair',()=>{
  assert.equal(media.motionRepairPlan(text).side,'left')
  assert.equal(media.motionRepairPlan(text.replace('单翅发力','收势')).action,'settle')
  for(const invalid of [text.replace('允许换参考一次',''),text.replace('45','78'),text.replace('左侧','左侧和画面右侧'),
      text.replace('单翅发力','单翅发力收势')])assert.throws(()=>media.motionRepairPlan(invalid))
})
test('repair binds source, candidates and their hashes to the same owner session',async()=>{
  const {stage,context}=create()
  const intent={options:o}
  await stage(intent)
  const p=intent.options
  assert.equal(p.mode,'phrase_retake')
  assert.equal(p.source,'a.mp4')
  assert.equal(p.motionRepair.retries,1)
  assert.deepEqual(Array.from(p.motionRepair.hashes),o.referenceVideos.map(v=>createHash('sha256').update(v).digest('hex')))
  assert.ok(p.prompt.includes('screen-left wing')&&!p.prompt.includes('[motion-repair'))
  await assert.rejects(prepareRetake({parameters:p,refs:[]}),/开发环境/)
  const pending=stage({options:o})
  context.computeNodeEpoch++
  await assert.rejects(pending,/变化/)
  for(const patch of [{steps:8},{fps:16},{referenceVideos:['a.mp4','a.mp4','b.mp4']},{profile:'beta5_int8'}])
    await assert.rejects(stage({options:{...o,...patch}}))
  const remote={options:o}
  await create('example.org').stage(remote)
  assert.equal(remote.options,o)
})
test('native 22-frame repair loads only the two endpoints and two video excerpts',()=>{
  const options={...o,length:22,referenceImages:['start.png','end.png'],referenceVideos:o.referenceVideos.slice(1),
    motionWindows:[{at:3,start:10},{at:13,start:90}]}
  const api=globalThis.NovaFlowAiSequenceMiniMaxH3Workflow
  const g=api.buildWorkflow(options)
  assert.equal(g[5].inputs.length,22)
  assert.deepEqual(Object.values(g).filter(n=>n.class_type==='MiniMaxH3AddGuide').map(n=>n.inputs.frame_idx),[0,-1,3,13])
  assert.equal(g[8].inputs.noise_seed,42)
})
