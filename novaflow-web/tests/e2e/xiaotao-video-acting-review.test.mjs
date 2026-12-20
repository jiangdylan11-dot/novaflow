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
      ...canvas,getContext:()=>({...canvas.getContext(),canvas,getImageData:()=>({data:pixels(video.t||0)})})
    }},
    URL:{createObjectURL:()=>'blob:local',revokeObjectURL:url=>released.push(url)},
    NovaFlowAiSequenceAssetBridge:{resolveVideoResource:async()=>({resourceId:'exact',...(
      remote?{objectUrl:'https://example.invalid/clip.mp4'}:{blob:new Blob(['source'])})})}
  }
  vm.runInNewContext(media,root)
  return {api:root.NovaFlowMediaAgent,video,times,labels,released,qualities,describe:root.NovaFlowMediaAgent.motionText,gesture:root.NovaFlowMediaAgent.gestureReview,run:(id='exact',acting=false)=>root.NovaFlowMediaAgent.captureFeedbackPreview(id,()=>times.length<abortAt,{timeline:true,dense:!!pixels,acting})}
}

test('plate evidence survives foreground segmentation loss and separates touching an edge from changing the backdrop',async()=>{
  for(const mode of ['flash','crop','tail','clean']){
    const t=fixture({pixels:time=>{
      const pixels=new Uint8ClampedArray(48*48*4)
      const changed=time>.95&&time<1.25
      for(let y=0;y<48;y++)for(let x=0;x<48;x++){
        const body=x>16&&x<31&&y<40&&(y>12||changed&&mode==='crop')
        const tail=changed&&mode==='tail'&&x<17&&y===27
        const flash=mode==='flash'&&changed&&x+y<75
        pixels.set(body||tail?[20,20,20,255]:flash?[255,0,0,255]:[0,255,0,255],4*(x+y*48))
      }
      return pixels
    }})
    const {motion}=await t.run()
    if(mode==='flash')assert.match(t.describe(motion),/三个角.*复核背景/)
    else if(mode==='crop'){
      assert.match(motion.framing,/上边.*复核是否裁切/)
      assert.doesNotMatch(motion.framing,/复核背景/)
    }else assert.equal(motion.framing,undefined)
  }
})

test('a performance review keeps the planning samples and an expression check spans the next cue',async()=>{
  const root={};vm.runInNewContext(readFileSync(new URL('../../renderer/xiaotao-intent-reader.js',import.meta.url),'utf8'),root)
  const r=root.FoartXiaotaoIntent
  const times=Array.from({length:12},(_,i)=>+((56/24-.001)*i/11).toFixed(2))
  const windows=r.performanceWindows('0–1.1秒：下蹲。1.1–2秒：起身。',2,times)
  const scope=r.parseChange(JSON.stringify({answer:'change',scope:'enrich',component:'acting',plan:'回升时看向一边。',
    samples:[{index:10,detail:'站稳'},{index:8,detail:'正在回升'}]}),times,null,windows).scope
  assert.deepEqual(Array.from(scope.reviewAt),[35,45])
  const pixels=new Uint8ClampedArray(128*128*4)
  for(let i=20;i<110;i++)for(let j=24;j<96;j++)pixels[4*(i*128+j)]=212
  const f=fixture({pixels:()=>pixels})
  Object.assign(f.video,{duration:56/24,videoWidth:128,videoHeight:128})
  const grab=phrase=>f.api.captureFeedbackPreview('exact',()=>true,{timeline:true,phrase})
  const reaction=await grab(scope)
  assert.deepEqual(Array.from(reaction.observation.ids),[29,33,40,44])
  assert.equal(reaction.observation.actingOnly,true)
  const carry=await grab({kind:'local',...windows[0],actingOnly:true,carryActing:true,continuationEnd:55})
  assert.deepEqual(Array.from(carry.observation.ids).slice(-6),[31,32,33,34,35,36])
  assert.equal(carry.observation.ids.length,8)
  assert.ok(carry.frames.length<=16)
  const single=await grab({kind:'local',lo:0,hi:28,actingOnly:true})
  assert.deepEqual(Array.from(single.observation.ids),[4,12,16,24])
  assert.ok(single.observation.ids.every(f=>single.focus.includes(f)))
  assert.equal(single.transition.length,0)
  assert.equal((await grab({kind:'local',...windows[0]})).observation,undefined)
})

test('compare amplitude against the original excursion and direction at matching times',async()=>{
  let dx=6,dy=2
  const f=fixture({pixels:t=>{
    const buf=new Uint8ClampedArray(48*48*4)
    const left=16-Math.round(dx*Math.sin(Math.PI*t)),top=9+Math.round(dy*Math.sin(2*Math.PI*t))
    for(let y=top;y<top+26;y++)for(let x=left;x<left+16;x++)buf[4*(y*48+x)]=220
    return buf
  }})
  const sample=async()=>{f.video.t=0;return (await f.run()).motion}
  const source=await sample(),check=f.api.reviewAmplitude
  assert.match(f.api.motionLandmarks(source),/偏左.*偏右/)
  assert.equal(check(source,source,'smaller').verdict,'uncertain')
  dx=3;dy=1
  const compact=await sample()
  assert.equal(check(source,compact,'smaller').verdict,'consistent')
  assert.equal(check(compact,source,'larger').verdict,'consistent')
  dx=-3
  assert.equal(check(source,await sample(),'smaller').verdict,'revise')
  dx=3;dy=4
  assert.match(check(source,await sample(),'smaller').reason,/起伏变大/)
  dx=0;dy=0
  const subtle=await sample()
  dx=0;dy=1
  const comparison=check(subtle,await sample(),'smaller')
  assert.equal(comparison.verdict,'uncertain')
  assert.match(comparison.reason,/单看轮廓难以判断/)
  f.video.duration=3
  assert.equal(check(source,await sample(),'smaller').verdict,'uncertain')
})

test('performance retries require matching motion evidence in the overview and detail',async()=>{
  const {api}=fixture()
  const sheet={frames:[0,4,8,12,16,20,24],focus:[4,8,12,16,20],count:25,enrich:true,
    sameSource:async()=>true,detailSheet:ids=>ids,dataUrl:'overview'}
  async function review(issue,frames){
    const votes=[{issue:'reaction',frames:[8,12,16,20],reason:'全景'},{issue,frames,reason:'细节'}]
    const candidate={...sheet,detailSheet:ids=>{
      assert.deepEqual(Array.from(ids),[4,8,16,20])
      return ids
    }}
    return api.assessPhrase(sheet,candidate,{plan:'保持原来的动作和节奏，增加一个小反应。'},
      async()=>JSON.stringify({verdict:'fail',...votes.shift()}),()=>true)
  }
  assert.equal((await review('support',[8,16])).verdict,'unsure')
  assert.equal((await review(undefined,[8,16])).verdict,'unsure')
  assert.equal((await review('costume',[8,16])).verdict,'unsure')
  assert.equal((await review('reaction',[4,8])).verdict,'unsure')
  const retry=await review('reaction',[8,16])
  assert.equal(retry.verdict,'fail')
  assert.equal(retry.reason,'细节')
})

test('a narrower shape alone cannot certify a smaller vertical bounce',async()=>{
  let height=6,spread=4
  const f=fixture({pixels:t=>{
    const buf=new Uint8ClampedArray(48*48*4)
    const top=10+Math.round(height*Math.sin(Math.PI*t))
    const width=7+Math.round(spread*Math.abs(Math.sin(Math.PI*t)))
    for(let y=top;y<top+20;y++)for(let x=24-width;x<24+width;x++)buf[4*(y*48+x)]=220
    return buf
  }})
  const sample=async()=>{f.video.t=0;return (await f.run()).motion}
  const before=await sample()
  spread=1
  const widthOnly=f.api.reviewAmplitude(before,await sample(),'smaller')
  assert.equal(widthOnly.verdict,'uncertain')
  assert.match(widthOnly.reason,/主要方向/)
  height=3
  const scaled=f.api.reviewAmplitude(before,await sample(),'smaller')
  assert.equal(scaled.verdict,'consistent')
  assert.match(scaled.reason,/约为原片的50%/)
})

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
  assert.match(compared,/轮廓中心横移从0格到10格/)
  assert.match(f.describe(initial.motion,moved.motion),/轮廓中心横移从10格到0格/)
  assert.doesNotMatch(compared,/上沿起伏从/)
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
  assert.equal(sheet.motion.hold.from,.454)
  assert.equal(sheet.motion.hold.to,1)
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
  assert.match(clean.motion.silhouette,/对照取样 #1.*前景轮廓差别最大/)
  assert.match(clean.motion.silhouette,/宽度占比最小在#1 .*最大在#12 /)
  assert.doesNotMatch(clean.motion.silhouette,/高度占比/)
  const busy=await fixture({pixels:t=>{const row=pixels(t);row[4]=255;return row}}).run()
  assert.equal(busy.motion.silhouette,'')
})

test('a height change between labelled poses remains visible to the character reviewer',async()=>{
  const sheet=await fixture({pixels:t=>{
    const rgba=new Uint8ClampedArray(48*48*4)
    const top=t>.08&&t<.1?16:8
    for(let y=top;y<40;y++)for(let x=16;x<26;x++)rgba[4*(48*y+x)]=255
    return rgba
  }}).run()
  assert.equal(sheet.count,12)
  assert.match(sheet.motion.silhouette,/0\.091秒处外框高24格，超出附图高度范围/)
  assert.doesNotMatch(sheet.motion.silhouette,/对照取样/)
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
const timedGesture='【画面与动作】\n【镜头 1】0–1秒：压低视线。1–2秒：右臂挥出短弧，另一侧留在腰间。2–3秒：回到起始姿势。'
const held={from:1.15,to:1.9},times=Array.from({length:12},(_,i)=>+(3*i/11).toFixed(2))
const repair={cause:'hold',view:'front',anchor:'衣襟',load:'后脚承重',drive:'转肩送出主动侧',catch:'屈膝缓冲接回'}
const evidence=[{index:6,detail:'衣襟朝前。'},{index:7,detail:'手臂仍举起。'}]

test('only a single identified interior gesture can use a camera-relative repair',()=>{
  const inspect=fixture().gesture
  const turn=(text=timedGesture,msg='动作呆板',interval=held)=>inspect(text,msg,times,interval)
  const cue=turn()
  assert.equal(cue.phrase,2)
  assert.match(cue.parse(repair,evidence),/^只改第2段，.*右臂在画面左侧.*后脚承重.*转肩.*屈膝/)
  assert.match(cue.parse({...repair,view:'back'},evidence),/右臂在画面右侧/)
  assert.match(turn(timedGesture.replace('右臂','左腿').replace('挥出','踢出')).parse(repair,evidence),/左腿在画面右侧/)
  assert.equal(cue.parse({...repair,view:'unknown'},evidence),undefined)
  assert.equal(cue.parse({...repair,drive:'左臂挥出'},evidence),undefined)
  assert.equal(cue.parse(repair,[evidence[0],{index:11}]),undefined)
  assert.equal(turn(timedGesture,'画面右侧僵硬').parse(repair,evidence),undefined)
  for(const msg of ['只改眼神，动作别动','整个表情僵住','重做整段','背景错了','第2段僵住'])assert.equal(turn(timedGesture,msg),undefined)
  for(const text of ['转身','两臂交叉','挥完定格','左臂挥出'])assert.equal(turn(timedGesture.replace('短弧','短弧，'+text)),undefined)
  assert.equal(turn(timedGesture,'动作呆板',null),undefined)
  assert.equal(turn(timedGesture.replace('右臂','画面右侧手臂')),undefined)
  const side=turn(timedGesture,'用错边了',null)
  assert.equal(side.parse(repair,evidence),undefined)
  assert.match(side.parse({...repair,cause:'side'},evidence),/右臂在画面左侧/)
})

test('a rebound cannot replace the original outbound motion or move it into a different phrase',()=>{
  const action='左臂向外挥出后猛地勾回身体'
  const original=timedGesture.replace('右臂挥出短弧',action)
  const cue=fixture().gesture(original,'动作呆板',times,held)
  const plan=cue.parse(repair,evidence)
  assert.ok(plan.includes(action))
  const ambiguous=cue.parse({...repair,anchor:'吊坠',catch:'另一侧保持后反向接回结束姿势'},evidence)
  assert.match(ambiguous,/胸口中线.*收势时左臂顺势接回结束姿势，另一侧保持原位/)
  const displayPrompt=original.replace(action,'以画面右侧为主动侧，'+action)
  const modelPrompt='0–1s: Compress. 1–2s: The left arm on screen right whips outward then hooks back. 2–3s: Relax.'
  assert.ok(cue.matches({displayPrompt,modelPrompt},plan))
  assert.ok(cue.matches({displayPrompt:original,modelPrompt},plan))
  assert.ok(!cue.matches({displayPrompt:displayPrompt.replace('画面右','画面左'),modelPrompt},plan))
  assert.ok(!cue.matches({displayPrompt,modelPrompt:modelPrompt.replace('left arm','right arm')},plan))
  assert.ok(!cue.matches({displayPrompt,modelPrompt:modelPrompt.replace('then hooks back',', then the opposite arm stays back and reverses')},plan))
  assert.ok(!cue.matches({displayPrompt:displayPrompt.replace('向外挥出后',''),modelPrompt},plan))
  assert.ok(!cue.matches({displayPrompt,modelPrompt:modelPrompt.replace('whips outward then ','').replace('Relax','Reach out')},plan))
  assert.ok(!cue.matches({displayPrompt,modelPrompt:modelPrompt.replace('screen right','screen left')},plan))
})

test('the approved coordinate survives an omitted translation in the actual retake plan',()=>{
  const ctx={}
  vm.runInNewContext(readFileSync(new URL('../../renderer/ai-sequence-minimax-h3-prompt.workflow.js',import.meta.url),'utf8'),ctx)
  const h3=ctx.NovaFlowAiSequenceMiniMaxH3PromptWorkflow
  const intent={h3Mode:'first_last',durationSeconds:3,references:[{key:'first_frame',sourceId:'opening'}]}
  const original={displayPrompt:timedGesture,modelPrompt:'0–1s: Lower gaze. 1–2s: Right arm swings in a short arc. 2–3s: Rest.',
    actingCues:['0–1','1–2','2–3'].map(range=>({range,en:'Eyes open.',zh:'睁眼。'}))}
  h3.reconcilePerformance({...intent,prompt:'Start'},original,'session')
  const cue=fixture().gesture(timedGesture,'动作僵硬',times,held)
  const requirements=cue.parse(repair,evidence)
  const apply=action=>h3.reconcilePerformance({...intent,prompt:timedGesture,requirements},{
    ...original,modelPrompt:original.modelPrompt.replace('Right arm',action),
    displayPrompt:timedGesture.replace('右臂','转肩，右臂')
  },'session')
  const draft=apply('Turn, then the right arm')
  assert.equal(h3.retakePlan(draft).revision,draft)
  assert.match(draft.modelPrompt,/1–2s: Turn, then the right arm on screen left swings in a short arc\. 2–3s: Rest\./)
  assert.match(draft.displayPrompt,/画面左侧的右臂挥出短弧/)
  assert.ok(cue.matches(draft,requirements))
  const conflict=apply('Turn, then the right arm on screen right')
  assert.ok(!cue.matches(conflict,requirements))
  assert.doesNotMatch(conflict.modelPrompt,/screen left/)
})

for(const scenario of ['smaller','larger','local','retry','enrich','rejected draft'])test('video feedback binds the approved scope · '+scenario,async()=>{
  const rejected=scenario==='rejected draft',retry=rejected||scenario==='retry'||scenario==='enrich',scope=scenario==='retry'||rejected?'local':scenario
  const job={action:'media',operation:{action:'generate_video',target:'video',prompt:'开始',seconds:3}}
  let armed=0,drafts=0,question=''
  const p=await probe({page:'video',genType:'first_last',frame:{width:384,height:384},visionVideo:true,prompt:timedGesture,plans:[job,job,job],
    chatHandler:async payload=>{
      if(payload.message.includes('【用户的回复】'))return {ok:true,data:{reply:'{"answer":"agree"}'}}
      question=payload.message
      return {ok:true,data:{reply:JSON.stringify({answer:'change',scope,phrase:3,settleEarlier:scope==='local'&&!retry,plan:'让重心更稳，保持动作顺序。',
        samples:[{index:10,detail:'身体侧倾'},{index:11,detail:'双脚站稳'}]})}}
    }})
  p.video.referenceSlots.push({key:'last_frame',sourceId:'f2',occupied:true,name:'last.png'})
  Object.assign(p.video.h3,{seconds:3,steps:6,fps:24,profile:'h3_original'})
  p.root.NovaFlowAiSequenceGeneration.setRequest=()=>{}
  const execute=p.root.NovaFlowFoartTools.execute
  p.root.NovaFlowFoartTools.execute=async(...args)=>{
    const receipt=await execute(...args)
    if(drafts&&receipt.results?.[0]?.resources?.length)receipt.results[0].resources[0].id='r'+(drafts+1)
    return receipt
  }
  const media=p.root.NovaFlowMediaAgent
  media.motionLandmarks=()=> '27%偏左、55%偏右'
  media.reviewAmplitude=(a,b,kind)=>({verdict:'consistent',reason:[a.id,b.id,kind].join('→')})
  media.captureFeedbackPreview=async id=>({motion:{id},count:12,times:Array.from({length:12},(_,i)=>+(i*73/24/11).toFixed(2)),
    dataUrl:'data:image/jpeg;base64,AAAA',sameSource:async()=>true})
  p.root.NovaFlowAiSequenceMiniMaxH3PromptWorkflow.phraseRevision=msg=>msg.startsWith('只改第3段，')?2:-1
  p.root.NovaFlowWebRuntime={...p.root.NovaFlowWebRuntime,armH3Retake:r=>{
    if(retry){
      assert.equal(r.before,armed?timedGesture.replace('回到','轻轻回到'):timedGesture)
      assert.equal(r.after,timedGesture.replace('回到',armed?'从容回到':'轻轻回到'))
      assert.equal(r.phraseCorrection,undefined)
    }else if(scope==='local')assert.equal(r.settleEarlier,true)
    else assert.equal(r.amplitude,scope)
    armed++;return ()=>{}
  }}
  await p.say('按当前提示词直接生成视频')
  if(scope==='smaller'){
    const capture=media.captureFeedbackPreview
    media.captureFeedbackPreview=async()=>''
    const blocked=await p.say('待机整体幅度收小一半，节奏不变。')
    assert.match(blocked.reply,/无法读取原片/)
    assert.equal(armed,0)
    media.captureFeedbackPreview=capture
  }
  const offer=await p.say(scope==='enrich'?'更生动些，不要加大幅度。':scope==='local'?'收尾那一下太生硬，你看看怎么改？':scope==='smaller'?'整体幅度有点大，你看看怎么改？':'整体幅度有点小，你看看怎么改？')
  assert.match(question,/local\|smaller\|larger\|whole/)
  assert.match(offer.reply,scope==='local'?/原提示词里修改第 3 段的动作，再重新生成整段视频/:/重新生成整段视频/)
  assert.equal(armed,0)
  const sources=[]
  if(retry){
    p.root.NovaFlowXiaotaoResultCheck={}
    media.captureH3TextDraft=async x=>{sources.push(x);return {request:x}}
    media.reviewedRetake=async({submit})=>{
      return {receipt:await submit(),review:{verdict:'fail',reason:'收尾时头部仍然急停。'}}
    }
  }
  p.api().promptAssistantVideoDraft=async()=>{
    drafts++
    return {ok:true,draft:{displayPrompt:timedGesture.replace('回到',drafts===2?'从容回到':'轻轻回到'),modelPrompt:drafts===2?'2–3s: Ease back.':'2–3s: Return softly.',h3Mode:'first_last',durationSeconds:3,textOnly:false,status:'preview-only',applyAvailable:false}}
  }
  if(rejected){
    const accept=p.api().promptAssistantVideoDraft
    p.api().promptAssistantVideoDraft=async()=>({ok:false,errorCode:'video-edit-scope',error:'改稿没有保留原片的分段或拍号，原稿已保留。'})
    const blocked=await p.say('按建议改一下')
    assert.equal(armed,0)
    assert.match(blocked.error+blocked.reply,/改稿范围未通过.*原动作和时间段/)
    p.api().promptAssistantVideoDraft=accept
    sources.length=0
    const again=await p.say('收尾那一下太生硬，你看看怎么改？')
    assert.match(again.reply,/原提示词里修改第 3 段的动作/)
    assert.match(again.reply,/生成后会核对成片/)
  }
  const result=await p.say('按建议改一下')
  assert.equal(drafts,1,result.error+result.reply)
  assert.equal(armed,1,result.error+result.reply)
  if(retry){
    assert.deepEqual(sources.map(s=>s.sourcePrompt),[timedGesture])
    assert.match(result.reply,/收尾时头部仍然急停/,result.error+result.reply)
  }
  assert.ok(result.ops.includes('generate_video'),result.error+result.reply)
  if(scope==='enrich')assert.match(sources[0].requirements,/保留原片节奏，丰富表演/)
  if(scope==='smaller'||scope==='larger')assert.ok(result.reply.includes('r1→r2→'+scope),result.reply)
  if(scenario==='smaller'||scenario==='retry'||scenario==='enrich'){
    const reply=p.c.state.messages.findLast(m=>m.role==='assistant')
    assert.equal(reply.suggestions?.length,3,result.reply)
    assert.match(reply.content,/点击后直接生成一版/)
    const prompt=p.video.prompt
    p.video.prompt='更换了原稿'
    assert.equal(await p.c.runVideoChoice(reply,reply.suggestions[0]),false)
    assert.equal(drafts,1)
    p.video.prompt=prompt
    const chosen=p.c.runVideoChoice(reply,reply.suggestions[0])
    assert.equal(await p.c.runVideoChoice(reply,reply.suggestions[1]),false)
    await chosen
    assert.equal(drafts,2,p.c.state.error+' / '+p.c.state.status+' / '+p.c.state.messages.at(-1).content)
    assert.equal(armed,2,p.c.state.error)
    assert.equal(await p.c.runVideoChoice(reply,reply.suggestions[0]),false)
    assert.equal(drafts,2)
  }
})

for(const scenario of ['accepted','missing path','changed source'])test('one bound gesture retake after approval · '+scenario,async()=>{
  const job={action:'media',operation:{action:'generate_video',target:'video',prompt:'开始',seconds:3}}
  let submitted,armed=0,sameSource=true,drafts=0
  const p=await probe({page:'video',genType:'first_last',frame:{width:384,height:384},visionVideo:true,prompt:timedGesture,plans:[job,job],
    chatHandler:async payload=>{
      if(payload.message.includes('【用户的回复】')){
        assert.match(payload.message,/只改第2段.*右臂在画面左侧/)
        assert.match(payload.message,/【用户的回复】按建议改一下/)
        return {ok:true,data:{reply:JSON.stringify({answer:'agree'})}}
      }
      submitted=payload.message
      return {ok:true,data:{reply:JSON.stringify({answer:'change',gesture:repair,samples:evidence})}}
    }})
  p.video.referenceSlots.push({key:'last_frame',sourceId:'f2',occupied:true,name:'last.png'})
  Object.assign(p.video.h3,{seconds:3,steps:6,fps:24,profile:'h3_original'})
  p.root.NovaFlowAiSequenceGeneration.setRequest=()=>{}
  const media=p.root.NovaFlowMediaAgent,api=p.root.NovaFlowAiSequenceMiniMaxH3PromptWorkflow
  media.gestureReview=fixture().gesture
  media.captureFeedbackPreview=async()=>({count:12,times,dataUrl:'data:image/jpeg;base64,AAAA',motion:{hold:held},sameSource:async()=>sameSource})
  api.phraseRevision=msg=>msg.startsWith('只改第2段，')?1:-1
  p.root.NovaFlowWebRuntime={...p.root.NovaFlowWebRuntime,armH3Retake:r=>{
    assert.equal(r.before,timedGesture)
    assert.equal(r.id,'r1')
    armed++
    return ()=>{}
  }}
  await p.say('按当前提示词直接生成视频')
  const preview=await p.say('动作感觉还是很呆板，你看看具体错在哪，怎么改？')
  assert.match(submitted,/右臂挥出短弧/)
  assert.match(preview.reply,/只改第2段.*右臂在画面左侧/)
  assert.equal(armed,0)
  sameSource=scenario!=='changed source'
  const revised=timedGesture.replace('右臂挥出短弧','在画面左侧转肩推进，右臂挥出短弧')
  p.api().promptAssistantVideoDraft=async()=>{
    drafts++
    const modelPrompt=drafts===1||scenario==='missing path'?'1–2s: Turn.':'1–2s: The right arm on screen left swings in a short arc. 2–3s: Recover.'
    return {ok:true,draft:{displayPrompt:revised,modelPrompt,h3Mode:'first_last',durationSeconds:3,textOnly:false,status:'preview-only',applyAvailable:false}}
  }
  const result=await p.say('按建议改一下')
  assert.equal(armed,scenario==='accepted'?1:0,result.error+result.reply)
  assert.equal(drafts,scenario==='changed source'?0:2)
  if(!armed)assert.ok(!result.ops.includes('generate_video'))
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

test('single character diagnosis checks enlarged poses without inventing ratings',async()=>{
  const task={surface:'video',mode:'first_last',baseRequest:'两秒听音乐待机',outputs:[{id:'exact',name:'idle.mp4'}]}
  let options,submitted
  const p=await probe({page:'video',task,chatHandler:async payload=>{
    submitted=payload
    return {ok:true,data:{reply:JSON.stringify({works:[{seen:[[4,'双手下垂'],[8,'双手举起']],diagnosis:'反复举手过于抢眼。',verdict:'revise',canEdit:true,next:'保留轻晃，收小双手的抬起幅度。',check:'看抬手的最高点。'}]})}}
  }})
  p.root.NovaFlowMediaAgent.captureFeedbackPreview=async(id,valid,opts)=>{
    options=opts
    return {count:12,dataUrl:'data:image/jpeg;base64,AAAA',detailSamples:{indices:[4,8],repeatSeconds:.72,similar:[['#3'],[]]},times:Array.from({length:12},(_,i)=>2*i/11)}
  }
  const answer=await p.say('请点评这段角色动画的表演是否符合原需求。')
  assert.ok(options?.acting,answer.reply)
  assert.match(submitted.message,/第 #4、#8 格的等比例局部放大/)
  assert.match(submitted.message,/#4 与 #3 轮廓相近/)
  assert.doesNotMatch(submitted.message,/ratings/)
  assert.match(answer.reply,/反复举手过于抢眼/)
  assert.match(answer.reply,/约隔 0\.72 秒重现/)
  assert.doesNotMatch(answer.reply,/100|打分/)
})

test('a moving repeated silhouette has a review interval while a hold or a translation does not',async()=>{
  const sample=shift=>fixture({pixels:t=>{
    const rgba=new Uint8ClampedArray(48*48*4)
    const x0=6+shift(Math.round(t*11))
    for(let y=7;y<38;y++)for(let x=x0;x<x0+12;x++)rgba[4*(48*y+x)]=255
    return rgba
  }})
  const oscillate=i=>[0,3,7,11,15,11,7,3][i%8]
  const sheet=await sample(oscillate).run('exact',true)
  assert.equal(sheet.count,12)
  assert.equal(sheet.times.length,12)
  assert.equal(sheet.detailSamples.indices.length,2)
  assert.equal(sheet.detailSamples.repeatSeconds,.73)
  assert.doesNotMatch(JSON.stringify(sheet.detailSamples),/mask|rgb/)
  assert.equal((await sample(oscillate).run()).detailSamples,undefined)
  assert.equal((await sample(()=>0).run('exact',true)).detailSamples,undefined)
  assert.equal((await sample(i=>i).run('exact',true)).detailSamples.repeatSeconds,null)
})

test('only a complete bare single review can recover a missing works wrapper',()=>{
  const root={}
  vm.runInNewContext(readFileSync(new URL('../../renderer/xiaotao-intent-reader.js',import.meta.url),'utf8'),root)
  const report={surface:'video',diagnostic:true,names:['首稿'],message:'请点评这段角色动画的表演是否符合原需求。',videoSamples:12,
    last:{request:'两秒听音乐待机',detailSamples:{indices:[3,6]}}}
  const read=(value,params=report)=>root.FoartXiaotaoIntent.readRating(JSON.stringify(value),params)
  const review={seen:[[3,'画面左脚抬高'],[6,'画面右脚抬高']],diagnosis:'双脚交替抬高使待机变成走步。',verdict:'revise',canEdit:true,
    next:'减小脚下的移动，保留上身的轻晃。',check:'回放时核对脚底位置。'}
  const valid=read(review)
  const advisory=read({...review,verdict:'keep',canEdit:false},{...report,last:{...report.last,framing:'约1秒 上边触及画面，请复核是否裁切。'}})
  assert.match(advisory.reply,/画面提醒.*复核是否裁切/)
  assert.equal(advisory.items[0].canEdit,false)
  assert.equal(valid.items[0].performance.verdict,'revise')
  assert.equal(valid.reply,read({works:[review]}).reply)
  assert.equal(read({...review,seen:[[3,'画面左脚抬高'],[7,'画面右脚抬高']]}).items[0].canEdit,false)
  assert.equal(read({...review,verdict:'keep'}).items[0].canEdit,false)
  for(const v of [[review],{...review,check:''},{...review,canEdit:'true'},{...review,works:null},
    {...review,edit:{mode:'replace'}},{...review,ratings:[]},{...review,seen:undefined}])assert.equal(read(v),'')
  assert.equal(read(review,{...report,names:['A','B'],versions:true}),'')
  assert.equal(read(review,{...report,diagnostic:false}),'')
})

test('a dance overview cannot establish an exact transition or authorize a frame shift',()=>{
  const root={}
  vm.runInNewContext(readFileSync(new URL('../../renderer/xiaotao-intent-reader.js',import.meta.url),'utf8'),root)
  const report={surface:'video',diagnostic:true,names:['首稿'],message:'请点评这段角色动画的表演是否符合原需求。',videoSamples:12,
    last:{request:'4秒12拍的Hip-hop舞蹈，循环',detailSamples:{indices:[3,6]}}}
  const reader=root.FoartXiaotaoIntent
  const sample={seen:[[3,'双脚分开站立'],[6,'双臂向前伸出']],diagnosis:'上身反复前倾。',verdict:'revise',canEdit:true,
    next:'减小前倾幅度。',check:'核对上身朝向。'}
  const read=(works,options={})=>reader.readRating(JSON.stringify({works}),{...report,...options})
  assert.equal(read([sample]).items[0].canEdit,true)
  for(const claim of [{diagnosis:'F47→F48 由直立转入低伏。'},{next:'下沉提前1帧完成。'},
    {development:'第48帧已进入低位。'},{seen:[[3,'双脚分开站立'],[6,'在这里停留约12帧']]}]){
    const result=read([{...sample,...claim}])
    assert.equal(result.items[0].performance.verdict,'uncertain')
    assert.equal(result.items[0].canEdit,false)
    assert.doesNotMatch(result.reply,/F47|第48帧|提前1帧|停留约12帧/)
  }
  const legacy={ratings:Array.from({length:4},()=>[4,'可见动作变化']),canEdit:true,diagnosis:'F48 转身。',next:'提前1帧。',check:'看转身。'}
  const pair=read([legacy,{...legacy,diagnosis:'重心有起伏。',next:'保留起伏。'}],{names:['甲','乙'],versions:true,diagnostic:false})
  assert.equal(pair.items[0].canEdit,false)
  assert.equal(pair.items[0].score,null)
  assert.doesNotMatch(pair.reply,/提前1帧|F48/)
})

test('judge the requested form of dance, distinguish a grid label from a measured change',()=>{
  const root={}
  vm.runInNewContext(readFileSync(new URL('../../renderer/xiaotao-intent-reader.js',import.meta.url),'utf8'),root)
  const report={surface:'video',diagnostic:true,names:['首稿'],message:'请点评这段角色动画的表演是否符合原需求。',videoSamples:12,
    last:{request:'4秒12拍的Hip-hop舞蹈，循环',detailSamples:{indices:[3,6]}}}
  const reader=root.FoartXiaotaoIntent
  const question=request=>reader.buildRatingQuestion({...report,last:{...report.last,request}})
  assert.match(question('4秒Breaking舞蹈'),/站立和地板段落都能独立成立/)
  assert.doesNotMatch(question('4秒Breaking舞蹈'),/Toprock/)
  assert.match(question('4秒Toprock舞蹈'),/用户指定站立步/)
  assert.doesNotMatch(question(report.last.request),/Toprock|Breaking/)
  assert.match(question('4秒Popping舞蹈'),/development/)
  assert.doesNotMatch(question('2秒听音乐待机'),/vocabulary/)
  const review={seen:[['3','身体前倾'],['6','身体回正']],diagnosis:'重心偏移与翅膀松弛起伏，下排12格重复。',
    vocabulary:'前后摇摆配合摆臂',development:'后段重复相同姿态',verdict:'revise',canEdit:true,
    next:'让肩膀晚一些跟上重心。',check:'看肩膀的转向。'}
  const read=changes=>reader.readRating(JSON.stringify({works:[{...review,...changes}]}),report)
  assert.match(read({}).reply,/前后摇摆配合摆臂/)
  assert.equal(read({}).items[0].performance.verdict,'revise')
  const unsupported=read({diagnosis:'第32帧右脚落地，肩部接得慢。'})
  assert.equal(unsupported.items[0].performance.verdict,'uncertain')
  assert.equal(unsupported.items[0].canEdit,false)
  assert.doesNotMatch(unsupported.reply,/第32帧右脚落地/)
  assert.match(unsupported.reply,/间隔取样/)
  assert.equal(read({development:'F32 左脚落地，随即起跳。'}).items[0].performance.verdict,'uncertain')
  const neighbors={...report,last:{...report.last,detailSamples:{indices:[3,6],neighbors:true,
    lower:[[[10,20],[10,14],[10,21]],[[16,18],[19,26],[20,24]]]}}}
  assert.match(reader.buildRatingQuestion(neighbors),/10–20 → 10–14 → 10–21/)
  assert.doesNotMatch(question(report.last.request),/before → 大图/)
  neighbors.last.detailSamples.lower[1][0]=[90,91]
  assert.doesNotMatch(reader.buildRatingQuestion(neighbors),/90–91/)

  assert.equal(read({diagnosis:'重心偏移12格，下排12格重复。'}).items[0].performance.verdict,'uncertain')
  assert.doesNotMatch(read({development:'第3到9秒变化不明显'}).reply,/第3到9秒/)
  for(const key of ['6.0','06','第6格','6秒',true,7])assert.equal(read({seen:[[3,'身体前倾'],[key,'身体回正']]}).items[0].canEdit,false)
})

test('a changing solid backdrop keeps the visual pair and a separate factual warning',async()=>{
  const f=fixture({pixels:time=>{
    const data=new Uint8ClampedArray(48*48*4)
    const middle=time>.6&&time<1.4
    for(let y=0;y<48;y++)for(let x=0;x<48;x++){
      const left=middle?20:9
      data.set(y>8&&y<40&&x>=left&&x<left+12?[210,0,0,255]:middle?[0,0,220,255]:[0,255,30,255],4*(48*y+x))
    }
    return data
  }})
  const shot=await f.run('exact',true)
  assert.equal(shot.detailSamples.indices.length,2)
  assert.equal(shot.detailSamples.repeatSeconds,undefined)
  const root={}
  vm.runInNewContext(readFileSync(new URL('../../renderer/xiaotao-intent-reader.js',import.meta.url),'utf8'),root)
  const report={surface:'video',diagnostic:true,names:['首稿'],message:'请点评这段角色动画的表演是否符合原需求。',videoSamples:12,
    last:{request:'4秒舞蹈',detailSamples:shot.detailSamples}}
  const reader=root.FoartXiaotaoIntent
  assert.match(reader.buildRatingQuestion(report),/勿把背景变色计作表演变化/)
  const review={seen:shot.detailSamples.indices.map(i=>['#'+i,'头部略低']),diagnosis:'双脚保持原位',verdict:'keep',canEdit:false,
    next:'保留重心变化',check:'看身体朝向'}
  const result=reader.readRating(JSON.stringify({works:[review]}),report)
  assert.match(result.reply,/RGB\(0,255,30\).*RGB\(0,0,220\)/)
  assert.match(result.reply,/以下仅评角色表演/)
  assert.equal(result.items[0].performance.verdict,'keep')
  assert.equal(result.items[0].canEdit,false)
})

test('the critic follows listening intent over the music genre and judges the movement first',()=>{
  const root={}
  vm.runInNewContext(readFileSync(new URL('../../renderer/xiaotao-intent-reader.js',import.meta.url),'utf8'),root)
  const ask=request=>root.FoartXiaotaoIntent.buildRatingQuestion({surface:'video',diagnostic:true,names:['首稿'],
    message:'请点评这段角色动画的表演是否符合原需求。',videoSamples:12,last:{request,detailSamples:{indices:[3,6]}}})
  const rest=ask('做个听 Hip-hop 的两秒游戏待机')
  assert.doesNotMatch(ask('斗舞现场，刚输掉斗舞，流露出失落'),/vocabulary|development/)
  assert.match(ask('斗舞现场，跳一段Breaking，来个风车'),/最易混淆的动作/)
  assert.match(rest,/松弛跟拍/)
  assert.doesNotMatch(rest,/vocabulary|development|Toprock/)
  const dance=ask('4秒舞蹈，十二拍Breaking')
  assert.match(dance,/开头、发展、收尾.*节奏怎样延续/)
  assert.match(dance,/偶发小瑕疵/)
  assert.doesNotMatch(dance,/下压|挥翅/)
})

test('a style label alone cannot turn a missing discipline into permission to rework a dance',()=>{
  const root={}
  vm.runInNewContext(readFileSync(new URL('../../renderer/xiaotao-intent-reader.js',import.meta.url),'utf8'),root)
  const review={seen:[[3,'双臂外展'],[6,'右脚斜伸']],verdict:'revise',canEdit:true,
    diagnosis:'无Breaking地板动作与重心低移，12格多为上身变化',next:'加入一次地板支撑动作',check:'查看身体降低过程'}
  const read=(request,diagnosis=review.diagnosis)=>root.FoartXiaotaoIntent.readRating(JSON.stringify({works:[{...review,diagnosis}]}),
    {surface:'video',diagnostic:true,names:['首稿'],message:'点评这段动画是否符合原需求',videoSamples:12,last:{request,detailSamples:{indices:[3,6]}}})
  const generic=read('4秒Breaking舞蹈')
  assert.match(generic.reply,/站立步可以独立成舞/)
  assert.equal(read('四秒Breaking，只跳站立步，不要地板舞').items[0].canEdit,false)
  assert.doesNotMatch(generic.reply,/加入一次|角度/)
  assert.equal(generic.items[0].canEdit,false)
  assert.equal(read('4秒Breaking舞蹈','有姿势但缺地面支撑').items[0].canEdit,false)
  assert.equal(generic.items[0].performance.verdict,'uncertain')
  assert.equal(read('4秒Breaking地板舞蹈').items[0].performance.verdict,'revise')
  review.next='把横置低姿改为站立交叉步'
  const disputed=read('4秒Breaking舞蹈','中段是地面动作而非站立交叉步')
  assert.equal(disputed.items[0].canEdit,false)
  assert.doesNotMatch(disputed.reply,/改为站立交叉步/)
  assert.equal(read('4秒Breaking Toprock','中段是地面动作').items[0].performance.verdict,'revise')
  review.next='保留地板动作，让肩部迟一点跟上重拍'
  assert.equal(read('4秒Breaking舞蹈','两段重心没有随脚步变化。').items[0].performance.verdict,'revise')
})

test('ground contact is an explicit brief and silhouette travel is limited to image evidence',async()=>{
  const f=fixture({pixels:t=>{
    const data=new Uint8ClampedArray(48*48*4)
    for(let y=t>.5&&t<1.5?18:8;y<40;y++)for(let x=12;x<26;x++)data[(y*48+x)*4]=255
    return data
  }})
  f.video.videoWidth=f.video.videoHeight=48
  const shot=await f.run('exact',true)
  const {travel}=shot.detailSamples
  assert.ok(travel.vertical>0)
  assert.equal(travel.side,0)
  assert.equal(travel.levels.length,12)
  assert.equal(travel.edge.length,12)
  assert.deepEqual([...travel.edge[0]],[255,0,0])
  assert.ok(travel.levels[5]>0&&travel.levels.at(-1)===0)
  const root={}
  vm.runInNewContext(readFileSync(new URL('../../renderer/xiaotao-intent-reader.js',import.meta.url),'utf8'),root)
  const ask=request=>root.FoartXiaotaoIntent.buildRatingQuestion({surface:'video',diagnostic:true,names:['首稿'],
    message:'请点评这段角色动画的表演是否符合原需求。',videoSamples:12,last:{request,detailSamples:shot.detailSamples}})
  assert.match(ask('4秒Breaking地板舞'),/用户明确要求地板舞/)
  assert.match(ask('4秒Breaking地板舞'),/开头、发展、收尾.*胸肩/)
  assert.match(ask('4秒Breaking地板舞'),/评整套舞.*招式和顺序可以自由变化.*放在 check 里复核/)
  assert.doesNotMatch(ask('听音乐待机'),/评整套舞/)
  assert.match(ask('4秒Breaking舞蹈'),/沿角色最下缘/)
  assert.match(ask('4秒Breaking舞蹈'),/窄带的实测中位色/)
  assert.doesNotMatch(ask('4秒Popping舞蹈'),/窄带的实测中位色/)
  assert.doesNotMatch(ask('4秒Popping舞蹈'),/沿角色最下缘/)
  assert.match(ask('4秒Breaking地板舞'),/前景轮廓中心.*下移量/)
  assert.doesNotMatch(ask('4秒Breaking，不要地板舞'),/用户明确要求地板舞/)
  assert.doesNotMatch(ask('听音乐待机'),/用户明确要求地板舞|前景轮廓中心/)
})

test('a categorical denial of contact cannot trigger edits across conflicting lower-edge samples',()=>{
  const root={}
  vm.runInNewContext(readFileSync(new URL('../../renderer/xiaotao-intent-reader.js',import.meta.url),'utf8'),root)
  const review={seen:[[3,'前倾抬腿'],[6,'后脚站立']],vocabulary:'扭身，无地面支撑动作',development:'全程站立',
    verdict:'revise',canEdit:true,diagnosis:'只有站立步',next:'改成单手支撑',check:'看支撑变化'}
  const edge=Array.from({length:12},()=>[140,85,42])
  const read=()=>root.FoartXiaotaoIntent.readRating(JSON.stringify({works:[review]}),
    {surface:'video',diagnostic:true,names:['首稿'],message:'点评这段动画是否符合原需求',videoSamples:12,
     last:{request:'四秒Breaking地板舞',detailSamples:{indices:[3,6],travel:{edge}}}})
  assert.equal(read().items[0].performance.verdict,'revise')
  edge[2]=edge[5]=[180,200,145]
  assert.equal(read().items[0].performance.verdict,'uncertain')
  assert.equal(read().items[0].canEdit,false)
  assert.match(read().reply,/取样 #3、#6/)
  assert.doesNotMatch(read().reply,/改成单手支撑|全程站立/)
  Object.assign(review,{diagnosis:'翼尖近地却未见明确撑地',vocabulary:'低姿',development:'手脚靠近地面'})
  assert.equal(read().items[0].canEdit,false)
  assert.equal(read().items[0].performance.verdict,'uncertain')
  review.diagnosis='落地后反复下探，缺乏重音'
  assert.equal(read().items[0].performance.verdict,'revise')
})

test('acting enlargement uses the intervening samples in temporal order at a common scale',async()=>{
  const f=fixture({pixels:t=>{
    const a=new Uint8ClampedArray(48*48*4)
    const n=Math.round(t*11)
    const x=n===6?10:n===12?22:16
    for(let y=8;y<39;y++)for(let j=x;j<x+10;j++)a[4*(48*y+j)]=255
    return a
  }})
  const shot=await f.run('exact',true)
  assert.equal(shot.times.length,12)
  assert.equal(shot.detailSamples.neighbors,true)
  assert.deepEqual([...shot.detailSamples.indices],[4,7])
  assert.deepEqual(f.labels.filter(t=>/^(?:before|after) #/.test(t)),['before #4','after #4','before #7','after #7'])
  assert.equal(JSON.stringify(shot.detailSamples.lower),JSON.stringify([[[16,25],[10,19],[16,25]],[[16,25],[22,31],[16,25]]]))
})
