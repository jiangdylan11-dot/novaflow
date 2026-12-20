import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import '../../renderer/ai-sequence-minimax-h3.workflow.js'

const api=globalThis.NovaFlowAiSequenceMiniMaxH3Workflow
const runtime=readFileSync(new URL('../../renderer/novaflow-web-runtime.js',import.meta.url),'utf8')
const source=runtime.slice(runtime.indexOf('const retakeDevelopment='),runtime.indexOf('// Contains only this page session'))
function prepare(options,hostname='localhost',release=false) {
  const stage=vm.runInNewContext(source+'\n;stagePoseFrames',{
    root:{location:{hostname},NovaFlowAiSequenceMiniMaxH3Workflow:api},H3_IDEMPOTENT_TASK_RELEASE_ENABLED:release,
    foartSessionObservers:new Set()
  })
  const intent={options:{...options}}
  stage(intent)
  return JSON.parse(JSON.stringify(intent.options))
}
const base={
  profile:'h3_original',mode:'r2v',steps:6,seed:124,durationSeconds:1,fps:24,width:384,height:384,
  referenceImages:['begin.png','end.png','load.png','release.png'],
  prompt:'Move from <Picture 1> to <Picture 2> through <Picture 3> and <Picture 4>.'
}
const request={...base,prompt:base.prompt+' [pose-frames 0,-1,9,26]'}
const guides=g=>Object.values(g).filter(n=>n.class_type==='MiniMaxH3AddGuide')

test('only an explicit development request can pin the ordered start, end and interior pictures',()=>{
  assert.deepEqual(prepare(request,'studio.example'),request)
  assert.deepEqual(prepare(request,'127.0.0.1',true),request)
  assert.deepEqual(prepare(base),base)
  assert.equal(guides(api.buildWorkflow(base)).length,0)
  const opts=prepare(request),g=api.buildWorkflow(opts)
  assert.equal(g[5].inputs.prompt,base.prompt)
  assert.equal(g[5].inputs.length,39)
  assert.deepEqual(guides(g).map(n=>n.inputs.frame_idx),[0,-1,9,26])
  for(const [i,guide] of guides(g).entries()){
    const ref=g[5].inputs['ref_images.ref_image_'+i]
    assert.deepEqual(guide.inputs.image,ref)
    const image=g[ref[0]]
    assert.equal((image.class_type==='LoadImage'?image:g[image.inputs.image[0]]).inputs.image,base.referenceImages[i])
  }
  assert.ok(api.validateWorkflow(g,opts))
  assert.throws(()=>api.validateWorkflow(g,base))
  const swap=structuredClone(g)
  guides(swap)[2].inputs.image=guides(swap)[3].inputs.image
  assert.throws(()=>api.validateWorkflow(swap,opts))
  guides(g)[2].inputs.frame_idx++
  assert.throws(()=>api.validateWorkflow(g,opts))
})

test('invalid pose requests never silently become ordinary multi-reference generations',()=>{
  for(const x of ['0,-1,4','0,1,4,9','0,-1,3,3','0,-1,9,2','0,-1,0,11','0,-1,2.5,10','0,-1,4,38']){
    assert.throws(()=>prepare({...request,prompt:base.prompt+' [pose-frames '+x+']'}))
  }
  for(const x of [{referenceVideos:['a.mp4']},{referenceAudios:['b.wav']},{profile:'beta5_int8'},{fps:16},{mode:'fl2v'}]){
    assert.throws(()=>prepare({...request,...x}))
  }
  for(const x of [{poseFrames:[0,-1,8,38]},{poseFrames:[0,-1,34,30]},{poseFrames:[0,-1,8]},{profile:'beta5_int8'},{referenceVideos:['a.mp4']}]){
    assert.throws(()=>api.buildWorkflow({...prepare(request),...x}))
  }
})
test('feedback refreshes a still-valid playback grant after a helper restart',async()=>{
  const id='t:output::a.mp4',identity={id,promptId:'t',filename:'a.mp4',sourceKind:'minimax_h3_output'}
  const task={id:'t',status:'completed',output_manifest:{files:[{kind:'video',name:'a.mp4',bytes:3}]}}
  const bridge={videoResourceIdentity:()=>identity},grants=new Map()
  let endpoint='https://old.invalid',requests=0
  const ctx={root:{location:{hostname:'foart.net'},NovaFlowAiSequenceAssetBridge:bridge},
    H3_IDEMPOTENT_TASK_RELEASE_ENABLED:false,foartSessionObservers:new Set(),foartSessionEpoch:0,
    tasks:new Map([['t',task]]),Blob,grants,QWEN_ROTATION_CANDIDATE_ID:/^candidate$/,
    control:async(method,path,{op})=>{
      assert.deepEqual([method,path,op],['POST','/api/web/tasks/t/grant','download'])
      requests++
      return {grant:{endpoint,token:'test',expiresAt:new Date(Date.now()+3600000).toISOString()}}
    },
    fetch:async url=>{
      assert.equal(new URL(url).origin,endpoint)
      return {ok:true,arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer}
    }}
  const part=(from,to)=>runtime.slice(runtime.indexOf(from),runtime.indexOf(to,runtime.indexOf(from)))
  const {read,play}=vm.runInNewContext([source,
    part('async function grantFor(', '// --------------------------------------------------- ComfyUI shape'),
    part('async function fetchTaskOutput(', '// ------------------------------------------------------------- submission'),
    '({read:resolveH3Take,play:fetchTaskOutput})'].join('\n'),ctx)
  await play(task,'a.mp4')
  endpoint='https://new.invalid'
  assert.equal((await read(bridge,id)).blob.size,3)
  await play(task,'a.mp4')
  assert.equal(requests,2)
})
test('review and retake only use an intact, current gallery output for the exact submitted task',async()=>{
  const id='t:output::a.mp4',identity={id,promptId:'t',filename:'a.mp4',sourceKind:'minimax_h3_output'}
  const bridge={videoResourceIdentity:()=>identity,resolveVideoResource:async()=>({file:'import'})}
  const file={kind:'video',name:identity.filename,bytes:3}
  const task={id:'t',status:'completed',output_manifest:{files:[file]}}
  const ctx={root:{location:{hostname:'localhost'},NovaFlowAiSequenceAssetBridge:bridge},
    H3_IDEMPOTENT_TASK_RELEASE_ENABLED:false,foartSessionObservers:new Set(),foartSessionEpoch:0,
    mimeFor:()=> 'video/mp4',tasks:new Map([['t',task]]),Blob,
    fetchTaskOutput:async(t,name)=>{assert.equal(t,task);assert.equal(name,file.name);return new Uint8Array([1,2,3])}}
  const read=vm.runInNewContext(source+'\n;resolveH3Take',ctx)
  assert.equal((await read(bridge,'import')).file,'import')
  const video=await read(bridge,id)
  assert.equal(video.resourceId,id)
  assert.equal(video.blob.size,3)
  assert.equal(video.blob.type,'video/mp4')
  const preview={...identity,sourceKind:undefined}
  bridge.videoResourceIdentity=()=>preview
  ctx.root.setTimeout=done=>{bridge.videoResourceIdentity=()=>identity;done()}
  assert.equal((await read(bridge,id)).resourceIdentity,identity)
  const published={...identity,localPath:'web-output://t/a.mp4'}
  ctx.videoOutputs=new Map([[id,published]])
  bridge.videoResourceIdentity=()=>preview
  ctx.root.setTimeout=done=>{ctx.root.NovaFlowAiSequenceAssetBridge={videoResourceIdentity:()=>published};done()}
  assert.equal((await read(bridge,id)).resourceIdentity,published)
  ctx.videoOutputs.clear()
  await assert.rejects(read(bridge,id),/来源无法核对/)
  ctx.root.NovaFlowAiSequenceAssetBridge=bridge
  bridge.videoResourceIdentity=()=>preview
  ctx.root.setTimeout=done=>{bridge.videoResourceIdentity=()=>({...identity,filename:'other.mp4'});done()}
  await assert.rejects(read(bridge,id),/已变化/)
  bridge.videoResourceIdentity=()=>identity
  file.bytes=5
  await assert.rejects(read(bridge,id),/不完整/)
  file.bytes=3
  task.id='other'
  await assert.rejects(read(bridge,id),/不可用/)
  task.id='t'
  ctx.fetchTaskOutput=async()=>{ctx.foartSessionEpoch++;return new Uint8Array(3)}
  await assert.rejects(read(bridge,id),/已变化/)
  ctx.fetchTaskOutput=async()=>{bridge.videoResourceIdentity=()=>({});return new Uint8Array(3)}
  await assert.rejects(read(bridge,id),/已变化/)
})
