import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {probe} from '../helpers/xiaotao-route-probe.mjs'
const media=readFileSync(new URL('../../renderer/xiaotao-media-agent.js',import.meta.url),'utf8')
function fixture({abortAt=Infinity,remote=false,oversize=false}={}){
  const times=[],labels=[],released=[],qualities=[]
  const video={
    set src(url){this.onloadeddata()},set currentTime(value){this.t=value;this.onseeked()},
    readyState:2,duration:2,videoWidth:1024,videoHeight:1024,removeAttribute(){},load(){}
  }
  const canvas={
    getContext:()=>({drawImage(v){times.push(v.t??0)},fillText(s){labels.push(s)},fillRect(){}}),
    toDataURL(type,quality){
      qualities.push(quality)
      return 'data:image/jpeg;base64,'+(oversize&&quality>.68?'A'.repeat(500000):'AAAA')
    }
  }
  const root={
    Blob,setTimeout,clearTimeout,
    document:{createElement:name=>name==='video'?video:canvas},
    URL:{createObjectURL:()=>'blob:local',revokeObjectURL:url=>released.push(url)},
    NovaFlowAiSequenceAssetBridge:{resolveVideoResource:async()=>({resourceId:'exact',...(
      remote?{objectUrl:'https://example.invalid/clip.mp4'}:{blob:new Blob(['source'])})})}
  }
  vm.runInNewContext(media,root)
  return {times,labels,released,qualities,run:(id='exact')=>root.NovaFlowMediaAgent.captureFeedbackPreview(id,()=>times.length<abortAt,{timeline:true})}
}

test('feedback sheet shows the opening, ordered interior samples and near-end within the upload budget',async()=>{
  const f=fixture({oversize:true}),sheet=await f.run()
  assert.equal(sheet.count,12)
  assert.equal(sheet.times[6],1.09)
  assert.equal(f.times.length,12)
  assert.equal(f.times[0],0)
  assert.ok(f.times.every((t,i)=>!i||t>f.times[i-1]))
  assert.ok(f.times.at(-1)>1.95&&f.times.at(-1)<2)
  assert.match(f.labels[0],/^#1 .*0.00s/)
  assert.match(f.labels.at(-1),/^#12 /)
  assert.deepEqual(f.qualities,[.82,.68])
  assert.deepEqual(f.released,['blob:local'])
})
test('a cancelled, different or remote result cannot supply evidence',async()=>{
  const f=fixture({abortAt:3})
  assert.equal(await f.run(),'')
  assert.deepEqual(f.released,['blob:local'])
  assert.equal(await fixture().run('different'),'')
  assert.equal(await fixture({remote:true}).run(),'')
})
test('a video feedback turn uses one identified timeline and keeps generation behind confirmation',async()=>{
  let submitted,options
  const task={surface:'video',mode:'first_last',baseRequest:'两秒听音乐待机',outputs:[{id:'exact',name:'idle.mp4'}]}
  const p=await probe({page:'video',task,chatHandler:async payload=>{
    submitted=payload
    return {ok:true,data:{reply:JSON.stringify({answer:'change',observed:'第4格低头，第6格抬头。',plan:'只在#4到#6放松眼皮，保留身体律动。'})}}
  }})
  p.root.NovaFlowMediaAgent.captureFeedbackPreview=async(id,current,opts)=>{
    assert.equal(id,'exact')
    assert.equal(current(),true)
    options=opts
    return {count:12,times:Array.from({length:12},(_,i)=>2*i/11),dataUrl:'data:image/jpeg;base64,AAAA'}
  }
  const answer=await p.say('表情还是不自然，身体别动，你看看具体错在哪，怎么改？')
  assert.equal(options?.timeline,true)
  assert.equal(submitted.images.length,1)
  assert.match(submitted.message,/12个时间点/)
  assert.match(submitted.message,/不能凭静帧/)
  assert.doesNotMatch(submitted.message,/10%、50%、90%/)
  assert.match(answer.reply,/12 个取样画面/)
  assert.match(answer.reply,/第4格低头/)
  assert.match(answer.reply,/0.55秒到0.91秒/)
  assert.match(answer.reply,/保留身体律动/)
  assert.equal(p.starts.length,0)
})
