import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {probe} from '../helpers/xiaotao-route-probe.mjs'
const media=readFileSync(new URL('../../renderer/xiaotao-media-agent.js',import.meta.url),'utf8')
function fixture({abortAt=Infinity,remote=false,oversize=false,pixels}={}){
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
    document:{createElement:name=>name==='video'?video:!pixels?canvas:{
      ...canvas,getContext:()=>({...canvas.getContext(),getImageData:()=>({data:pixels(video.t||0)})})
    }},
    URL:{createObjectURL:()=>'blob:local',revokeObjectURL:url=>released.push(url)},
    NovaFlowAiSequenceAssetBridge:{resolveVideoResource:async()=>({resourceId:'exact',...(
      remote?{objectUrl:'https://example.invalid/clip.mp4'}:{blob:new Blob(['source'])})})}
  }
  vm.runInNewContext(media,root)
  return {video,times,labels,released,qualities,describe:root.NovaFlowMediaAgent.motionText,run:(id='exact')=>root.NovaFlowMediaAgent.captureFeedbackPreview(id,()=>times.length<abortAt,{timeline:true,dense:!!pixels})}
}

test('review separates key colour drift from changes in foreground at matching times',async()=>{
  let blue=0,shift=0,complex=false
  const f=fixture({pixels:t=>{
    const rgba=new Uint8ClampedArray(48*48*4)
    const middle=t>.8&&t<1.2
    for(let y=0;y<48;y++)for(let x=0;x<48;x++){
      const left=12+(middle?shift:0)
      rgba.set(y>=8&&y<40&&x>=left&&x<left+12?[200,0,0,255]:[0,255,middle?blue:0,255],4*(y*48+x))
    }
    if(complex)rgba[8]=100
    return rgba
  }})
  const initial=await f.run()
  blue=185
  const tint=await f.run()
  assert.match(f.describe(tint.motion,initial.motion),/RGB\(0,255,0\).*RGB\(0,255,185\)/)
  assert.doesNotMatch(f.describe(tint.motion,initial.motion),/轮廓重合/)
  shift=10
  const moved=await f.run()
  const compared=f.describe(moved.motion,initial.motion)
  assert.match(compared,/轮廓重合.*#6\(.*秒\)、#7\(/)
  assert.doesNotMatch(compared,/#5\(|#8\(/)
  assert.doesNotMatch(JSON.stringify(moved.motion),/mask/)
  f.video.duration=2.5
  assert.doesNotMatch(f.describe((await f.run()).motion,initial.motion),/轮廓重合/)
  f.video.duration=2
  f.video.videoWidth=800
  assert.doesNotMatch(f.describe((await f.run()).motion,initial.motion),/轮廓重合/)
  f.video.videoWidth=1024
  complex=true
  assert.doesNotMatch(f.describe((await f.run()).motion,initial.motion),/轮廓重合|RGB/)
})

test('dense feedback measures intervals without claiming to detect real dance beats from frame differences',async()=>{
  const f=fixture({pixels:t=>new Uint8ClampedArray(48*48*4).fill(t<1?40:Math.round(40+200*(t-1)))})
  const sheet=await f.run()
  assert.equal(sheet.count,12)
  assert.equal(sheet.motion.count,23)
  const text=f.describe(sheet.motion)
  assert.match(text,/前中后三段相邻取样平均色差分别为 0.00%/)
  assert.match(text,/连续变化较小的最长取样段约 0–1 秒/)
  assert.match(text,/色差不能判断节拍/)
  assert.doesNotMatch(text,/前景外框/)
})

test('an interior pose stays visible to review despite a quiet tail and changing internal colours',async()=>{
  const pose=(t,shift,edge=false)=>{
    const pixels=new Uint8ClampedArray(48*48*4)
    for(let y=10;y<37;y++)for(let x=6+shift;x<24+shift;x++){
      pixels[(48*y+x)*4]=shift?90+Math.round(150*t%125):255
    }
    if(edge)pixels[4]=255
    return pixels
  }
  const middle=t=>t>.44&&t<1.02
  const f=fixture({pixels:t=>pose(t,middle(t)?10:0)})
  const sheet=await f.run()
  const text=f.describe(sheet.motion)
  assert.match(text,/连续变化较小的最长取样段约 1\.09–1\.999 秒/)
  assert.match(text,/0\.454–1 秒的 7 次取样中，前景轮廓两两重合至少 85%/)
  assert.match(text,/图中#4、#5、#6核对是否有意定格.*不能证明/)
  assert.doesNotMatch(JSON.stringify(sheet.motion),/mask/)
  // Each neighbouring pair of translating boxes overlaps by 17/19.
  // Long travel, a pose that becomes the ending, or a broken background
  // between visible labels must not be reported as a held interior outline.
  for(const pixels of [
    t=>pose(t,Math.round(t*11)),
    t=>pose(t,t>.44?10:0),
    t=>pose(t,middle(t)?10:0,t>.63&&t<.65),
    t=>pose(t,t>.44&&t<.65?10:0),
  ]){
    const other=await fixture({pixels}).run()
    assert.doesNotMatch(f.describe(other.motion),/两两重合/)
  }
})

test('moving opposite side does not hide a sustained screen region or imply a limb identity',async()=>{
  for(const flip of [false,true]){
    const f=fixture({pixels:t=>{
      const pixels=new Uint8ClampedArray(48*48*4)
      const middle=t>.5&&t<1.45
      const left=middle?8:16,right=middle&&Math.round(t*11)%2?44:32
      for(let y=12;y<36;y++)for(let x=left;x<right;x++)pixels[4*(48*y+(flip?47-x:x))]=255
      return pixels
    }})
    const text=f.describe((await f.run()).motion)
    assert.ok(text.includes('画面'+(flip?'右':'左')+'侧的前景轮廓两两重合'),text)
    assert.doesNotMatch(text,/右手|左手|翅膀|动作错误/)
  }
})

test('local silhouette comparisons use labelled samples only on a clean backdrop',async()=>{
  const pixels=t=>{
    const rgba=new Uint8ClampedArray(48*48*4)
    for(let y=8;y<40;y++)for(let x=16;x<26+Math.floor(t*6);x++)rgba[4*(48*y+x)]=255
    return rgba
  }
  const clean=await fixture({pixels}).run()
  assert.match(clean.motion.silhouette,/宽度占比最小在#1 .*最大在#12 /)
  assert.doesNotMatch(clean.motion.silhouette,/高度占比/)
  const busy=await fixture({pixels:t=>{const row=pixels(t);row[4]=255;return row}}).run()
  assert.equal(busy.motion.silhouette,'')
})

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
test('an approved review uses the submitted shot even if the page prompt has since been edited',async()=>{
  const prompt='【画面与动作】\n【镜头 1】从 @首帧 开始跳舞。0–1秒：交叉步。1–3秒：撑地扫腿。3–4秒：回到 @尾帧。'
  const next='只改第二段，扫腿后立即弹起。'
  const job={action:'media',operation:{action:'generate_video',target:'video',prompt:'规划转述',seconds:4}}
  const p=await probe({page:'video',genType:'first_last',frame:{width:384,height:384},visionVideo:true,prompt,plans:[job,job],
    chatHandler:async()=>({ok:true,data:{reply:JSON.stringify({works:[{next,canEdit:true,ratings:[3,3,4,4].map(level=>[level,'扫腿过后保持低位。'])}]})}})})
  p.video.referenceSlots.push({key:'last_frame',sourceId:'f2',occupied:true,name:'last.png'})
  p.video.h3.seconds=4
  const media=p.root.NovaFlowMediaAgent,capture=media.captureH3TextDraft,requests=[]
  media.captureH3TextDraft=req=>{requests.push(req);return capture(req)}
  media.captureFeedbackPreview=async()=>({count:12,dataUrl:'data:image/jpeg;base64,AAAA',sameSource:async()=>true})
  const generated=await p.say('按当前提示词直接生成视频')
  assert.ok(generated.ops.includes('generate_video'),JSON.stringify(generated))
  assert.ok(generated.prompts.includes(prompt),JSON.stringify(generated.prompts))
  p.video.prompt='后来编辑的无关草稿'
  p.api().promptAssistantVideoDraft=async()=>({ok:true,draft:{displayPrompt:prompt.replace('撑地扫腿。','扫腿后立即弹起。'),
    modelPrompt:'updated shot',h3Mode:'first_last',durationSeconds:4,textOnly:false,status:'preview-only',applyAvailable:false}})
  let armed,released=false
  p.root.NovaFlowAiSequenceMiniMaxH3PromptWorkflow.phraseRevision=message=>message===next?1:-1
  p.root.NovaFlowWebRuntime={...p.root.NovaFlowWebRuntime,armH3Retake:req=>{
    armed={id:req.id,before:req.before,current:req.current()}
    return ()=>{released=true}
  }}
  const rated=await p.say('给刚才的舞蹈视频打分')
  assert.match(rated.reply,/扫腿后立即弹起/)
  const revised=await p.say('按建议改一下')
  assert.equal(requests.at(-1)?.sourcePrompt,prompt,revised.error+revised.reply)
  assert.match(requests.at(-1)?.requirements,/扫腿后立即弹起/)
  assert.deepEqual(armed,{id:'r1',before:prompt,current:true},JSON.stringify(revised))
  assert.equal(released,true)
})
test('a video feedback turn uses one identified timeline and keeps generation behind confirmation',async()=>{
  let submitted,options
  const task={surface:'video',mode:'first_last',baseRequest:'两秒听音乐待机',outputs:[{id:'exact',name:'idle.mp4'}]}
  const p=await probe({page:'video',task,chatHandler:async payload=>{
    submitted=payload
    return {ok:true,data:{reply:JSON.stringify({answer:'change',observed:'第4格低头，第6格抬头。',plan:'只在#4到#6放松眼皮，保留身体律动。'})}}
  }})
  p.root.NovaFlowMediaAgent.motionText=fixture().describe
  p.root.NovaFlowMediaAgent.captureFeedbackPreview=async(id,current,opts)=>{
    assert.equal(id,'exact')
    assert.equal(current(),true)
    options=opts
    return {count:12,times:Array.from({length:12},(_,i)=>2*i/11),dataUrl:'data:image/jpeg;base64,AAAA',
      motion:{count:23,peak:2,tail:.1,end:.3,cadence:'连续变化较小的最长取样段约 0–1 秒。',silhouette:'前景轮廓两两重合至少 85%（交集占并集）。'}}
  }
  const answer=await p.say('表情还是不自然，身体别动，你看看具体错在哪，怎么改？')
  assert.equal(options?.timeline,true)
  assert.equal(options?.dense,true)
  assert.match(submitted.message,/连续变化较小/)
  assert.match(submitted.message,/【成片取样，仅用于核对画面】.*前景轮廓两两重合至少 85%/)
  assert.doesNotMatch(submitted.message,/【已确认保留的要求.*轮廓两两重合/)
  assert.match(submitted.message,/支撑和重心/)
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
