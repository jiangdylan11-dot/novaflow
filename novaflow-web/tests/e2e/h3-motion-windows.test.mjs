import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import '../../renderer/ai-sequence-minimax-h3.workflow.js'
import '../../renderer/xiaotao-media-agent.js'

const workflow=globalThis.NovaFlowAiSequenceMiniMaxH3Workflow
const media=globalThis.NovaFlowMediaAgent
const opts={profile:'h3_original',steps:6,mode:'r2v',fps:24,durationSeconds:1,width:384,height:384,
  seed:123,prompt:'One motion between <Picture 1> and <Picture 2>.',
  referenceImages:['a.png','b.png'],referenceVideos:['c.mp4','d.mp4','e.mp4']}
const motionWindows=[{start:11,at:5},{start:22,at:16},{start:35,at:30}]
const controlled={...opts,motionWindows}
const nodes=(g,type)=>Object.values(g).filter(n=>n.class_type===type)

test('each five-frame excerpt drives both the VA reference and the ordered positive guide',()=>{
  const base=workflow.buildWorkflow(opts)
  assert.equal(nodes(base,'ImageFromBatch').length,0)
  assert.equal(nodes(base,'MiniMaxH3AddGuide').length,0)
  for(const n of [2,3]){
    const o={...opts,referenceVideos:opts.referenceVideos.slice(0,n),motionWindows:motionWindows.slice(0,n)}
    const g=workflow.buildWorkflow(o)
    assert.ok(workflow.validateWorkflow(g,o))
    const links=nodes(g,'MiniMaxH3AddGuide')
    assert.deepEqual(links.map(s=>s.inputs.frame_idx),[0,-1,...o.motionWindows.map(w=>w.at)])
    for(const [i,w] of o.motionWindows.entries()){
      const video=g[5].inputs['ref_videos.ref_video_'+i]
      assert.deepEqual(video,links[i+2].inputs.image)
      const batch=g[video[0]].inputs
      assert.equal(batch.length,5)
      assert.equal(batch.batch_index,w.start)
      const frames=g[batch.image[0]].inputs
      assert.equal(g[g[frames.images[0]].inputs.video[0]].inputs.file,o.referenceVideos[i])
    }
    assert.throws(()=>workflow.validateWorkflow(g,opts))
    nodes(g,'ImageFromBatch')[0].inputs.length=4
    assert.throws(()=>workflow.validateWorkflow(g,o))
  }
})
test('no damaged, overlapping or mixed still/clip requests can fall back silently',()=>{
  for(const change of [{start:-1},{start:1.5},{at:0},{at:12},{at:34}]){
    assert.throws(()=>workflow.buildWorkflow({...controlled,motionWindows:[{...motionWindows[0],...change},...motionWindows.slice(1)]}))
  }
  for(const patch of [{poseFrames:[0,-1]},{referenceAudios:['a.wav']},{referenceImages:['a.png']},
      {motionWindows:motionWindows.slice(0,2)},{profile:'beta5_int8'}]){
    assert.throws(()=>workflow.buildWorkflow({...controlled,...patch}))
  }
})
const runtime=readFileSync(new URL('../../renderer/novaflow-web-runtime.js',import.meta.url),'utf8')
const source=runtime.slice(runtime.indexOf('const retakeDevelopment='),runtime.indexOf('// Contains only this page session'))
test('development feedback uses only the current upload set and leaves the model text intact',async()=>{
  const uploads=new Map([...opts.referenceImages,...opts.referenceVideos].map(name=>[name,
    {bytes:new Uint8Array([1]),kind:name.endsWith('png')?'image':'video'}]))
  const root={location:{hostname:'localhost'},NovaFlowAiSequenceMiniMaxH3Workflow:workflow,
    NovaFlowMediaAgent:{motionReferenceWindows:async({frames,feedback,images,videos})=>{
      assert.equal(frames,39);assert.equal(feedback,'画面右侧勾回');assert.equal(images.length,2);assert.equal(videos.length,3)
      return motionWindows
    }}}
  const ctx={root,Blob,uploads,foartSessionObservers:new Set(),foartSessionEpoch:1,computeNodeEpoch:1,H3_IDEMPOTENT_TASK_RELEASE_ENABLED:false}
  const stage=vm.runInNewContext(source+'\n;stageMotionFeedback',ctx)
  const initial={...opts,prompt:opts.prompt+' [motion-feedback 画面右侧勾回]'}
  const intent={options:initial}
  await stage(intent)
  assert.deepEqual(JSON.parse(JSON.stringify(intent.options)),controlled)
  root.NovaFlowMediaAgent.motionReferenceWindows=async()=>{uploads.delete('c.mp4');return motionWindows}
  await assert.rejects(stage({options:initial}),/已变化/)
  await assert.rejects(stage({options:initial}),/类型不符/)
  const released=vm.runInNewContext(source+'\n;stageMotionFeedback',{...ctx,H3_IDEMPOTENT_TASK_RELEASE_ENABLED:true})
  const untouched={options:initial}
  await released(untouched)
  assert.equal(untouched.options,initial)
})

test('a release must rise after a low catch without a second outstroke',()=>{
  const frame=(right,top,left=10)=>({left,right,head:45,body:45,bottom:82,top,bg:[0,255,0],area:550})
  const anchors=[frame(10,38),frame(10,29)]
  const load=[10,11,13,15,17].map((r,index)=>frame(r,34+index))
  const hit=[18,20,18,14,10].map(r=>frame(r,38))
  const repeat=[23,20,18,15,10].map((r,i)=>frame(r,38-2*i))
  const drop=[12,12,11,11,10].map((r,i)=>frame(r,38-2*i))
  const plan=(takes,feedback='画面右侧勾回，不要反跳，先压后弹起身')=>media.selectMotionWindows(takes,anchors,feedback,39)
  assert.throws(()=>plan([load,hit,repeat]))
  assert.throws(()=>plan([load,hit,Array(5).fill(frame(10,30))]))
  assert.throws(()=>plan([load,hit,drop],'画面左侧或画面右侧'))
  assert.deepEqual(plan([load,hit,[...repeat,null,...drop]]),[{start:0,at:12},{start:0,at:17},{start:6,at:22}])
  assert.deepEqual(plan([hit,drop]),[{start:0,at:14},{start:0,at:19}])
  assert.deepEqual(plan([load,hit,drop],'画面右侧勾回，压低后起身').map(w=>w.at),[5,16,30])
  const cue='画面右侧单翅发力，连续保持眼线'
  assert.throws(()=>plan([load,hit,drop],cue),/连续/)
  const reach=[11,13,14,16,17].map(r=>frame(r,38))
  const wrong=load.map(f=>({...f,left:17}))
  assert.deepEqual(plan([[...wrong,null,...load],reach,drop],cue).map(w=>w.start),[6,0,0])
  assert.throws(()=>plan([load,hit,drop.map(f=>({...f,bg:[0,0,0]}))]))
  // Same bounding measurements, but the extreme cut changes the silhouette.
  const withMask=(f,i,offset=0)=>{
    const mask=new Uint8Array(1200)
    mask.fill(1,offset+i*16,offset+i*16+f.area)
    return {...f,mask}
  }
  const marked=(seq,offset)=>seq.map((f,i)=>withMask(f,i,offset))
  const select=takes=>media.selectMotionWindows(takes,marked(anchors),'画面右侧勾回，不要反跳，先压后弹起身',39)
  assert.throws(()=>select([marked(load),marked(hit,560),marked(drop)]),/连续/)
  // The middle and final excerpts need a free transition frame, while
  // retaining both original endpoints.
  const bridged=select([marked(load),marked(hit,28),marked(drop)])
  assert.deepEqual(bridged.map(w=>w.at),[12,17,23])
  assert.throws(()=>select([marked(load,560),marked(hit),marked(drop)]),/连续/)
  assert.throws(()=>select([marked(load),marked(hit),marked(drop,560)]),/连续/)
  assert.deepEqual(select([[...marked(load,560),null,...marked(load)],marked(hit),marked(drop)]),
    [{start:6,at:12},{start:0,at:17},{start:0,at:22}])
})
