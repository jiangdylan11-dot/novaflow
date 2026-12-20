import test from 'node:test'
import assert from 'node:assert/strict'
import {probe} from '../helpers/xiaotao-route-probe.mjs'
import {xiaotaoVideoResponseFormat} from '../../packages/shared/src/xiaotao-video-response-format.mjs'
import {canonicalizeXiaotaoV3VideoIntent,inspectXiaotaoV3VideoReply,holdFraming} from '../../packages/shared/src/xiaotao-video-framework-v3.mjs'
import '../../renderer/h3-prompt-format.js'
import '../../renderer/ai-sequence-minimax-h3-prompt.workflow.js'

const workflow=globalThis.NovaFlowAiSequenceMiniMaxH3PromptWorkflow
test('all characters receive the same contextual direction without preset gestures',()=>{
  const briefs=['外向的乐手在后台等候','拘谨的学生坐在图书馆里双手端茶','街舞风格的待机律动','礼服胸前别着徽章的老拳手庆祝','猫在窗前醒来']
  for(const prompt of briefs){
    const {systemText,userText}=plan(prompt,'',2)
    assert.ok(userText.includes(prompt))
    assert.match(systemText,/fit, material and weight/)
    assert.match(systemText,/physical and social setting/)
    assert.match(systemText,/attention, feeling and physical effort/)
    assert.match(systemText,/weight-bearing contact planted/)
    assert.match(systemText,/Let successive impulses differ/)
    assert.match(systemText,/attachment points, gravity, stiffness/)
    assert.match(systemText,/Keep rigid parts attached/)
    assert.match(systemText,/only within the requested scope/)
    assert.doesNotMatch(systemText+userText,/across the sternum|heel pivot|chin behind|supported freeze|single clear change of pose|one decisive accent/)
  }
})
function plan(prompt,requirements='',durationSeconds=4) {
  const request={mode:'video-rewrite',requestId:'animation-616',h3Mode:'text_video',durationSeconds,prompt,requirements,references:[]}
  return canonicalizeXiaotaoV3VideoIntent(request).compiled
}
test('reject concrete errors but never require movement keywords for an open brief',()=>{
  function inspect(prompt,motion,requirements='',costume=''){
    const raw={mode:'video-rewrite',requestId:'take-review',h3Mode:'text_video',durationSeconds:2,prompt,requirements,references:[]}
    const {intent,intentHash}=canonicalizeXiaotaoV3VideoIntent(raw)
    const fields=(action,sound,music)=>({integrated_multimodal_description:action,overall_soundscape:sound,non_diegetic_music:music})
    const reply=JSON.stringify({
      modelPrompt:fields('[Shot 1] 3D CG, a student sways the torso left and right. '+motion+' The camera holds a static shot.','Soft rustling.','Quick accents and sharp off-beat pauses.'),
      displayPrompt:fields('[Shot 1] 3D CG，学生'+costume+'躯干左右摆动，镜头固定。','轻柔摩擦声。','鼓点轻快，弱拍短暂停顿。')
    })
    return inspectXiaotaoV3VideoReply({intent,intentHash,reply})
  }
  const brief='学生听音乐待机，有点律动'
  const pin='胸前别一枚固定的金属徽章，'
  const badge='A metal badge is pinned to the jacket.'
  assert.ok(inspect(pin+brief,badge,'',pin))
  assert.ok(inspect('胸前别着金属徽章，'+brief,badge,'',pin))
  assert.throws(()=>inspect(brief,badge,'别再出现金属徽章',pin),/要去掉/)
  assert.ok(inspect(brief,''))
  assert.ok(inspect(brief,'','斗舞待机，等待跳舞的状态'))
  assert.throws(()=>inspect(brief,'','先等待跳舞，再跳舞'),/跳舞/)
  assert.throws(()=>inspect('学生庆祝，眼神有变化','The shoulders snap back.'),/指定的表情/)
  assert.throws(()=>inspect('克制地庆祝','The shoulders rise in a controlled nod.'),/发力部位/)
  assert.ok(inspect('克制地庆祝','The head nods once as the shoulders relax.'))
  assert.ok(inspect(brief,'The eyes narrow as one shoulder rises.'))
  assert.ok(inspect(brief,'The shoulders catch the beat, then release.'))
  const sway='The arms hang at the sides. The head tilts, eyes briefly narrowing.'
  assert.ok(inspect(brief,sway))
  assert.ok(inspect(brief,'Against a green screen, '+sway))
  for(const word of ['', ' toward the floor'])assert.ok(inspect(brief,'The left shoulder rolls forward and down'+word+'. '+sway))
  assert.ok(inspect('角色听歌时点头','The head nods.'))
  assert.ok(inspect(brief,'The hand sweeps across the chest as the eyes narrow.'))
  assert.ok(inspect(brief,'Seated, holding a mug in both hands. '+sway))
  assert.ok(inspect(brief+'，只是轻轻摇摆',sway))
  assert.ok(inspect(brief+'，只要轻微摇摆',''))
  assert.ok(inspect(brief+'\n上一稿被退回的原因：需要对比。',''))
  assert.ok(inspect('【画面与动作】学生听音乐待机，有点律动','','只改配乐'))
})
test('opening frame supplies identity while garment motion belongs in the performance',()=>{
  const request={mode:'video-rewrite',requestId:'frame-test',h3Mode:'image_video',durationSeconds:2,
    prompt:'让角色听音乐，有点律动',requirements:'',references:[{key:'first_frame',kind:'image',sourceId:'frame'}]}
  const {compiled}=canonicalizeXiaotaoV3VideoIntent(request)
  assert.match(compiled.systemText,/identify the subject by its reference/)
  assert.doesNotMatch(compiled.systemText,/with its look, pose, place/)
  assert.match(compiled.userText,/Skip lists of clothing/)
  assert.doesNotMatch(plan('乐手在台上').userText,/Use Picture 1/)
})
test('short briefs receive character acting and an explicit pulse without forcing an action on idle clips',()=>{
  const dance=plan('白鸡街舞，八拍，循环')
  assert.match(dance.userText,/8 counts into 4 seconds.*0.5 seconds/)
  assert.match(dance.systemText,/Keep the pulse readable/)
  assert.doesNotMatch(dance.systemText,/avoid .*uniform beat spacing/i)
  assert.match(plan('2秒8个节拍街舞','',2).userText,/8 counts into 2 seconds.*0.25 seconds/)
  assert.doesNotMatch(plan('安静待机').userText,/Fit \d+ counts/)
  assert.match(plan('安静待机').systemText,/keep only small timed changes/)
})
test('feedback about one beat preserves the rest of the sequence',()=>{
  const r=plan('【画面与动作】八拍街舞，结尾回到开头站姿','只改第3拍，动作再大一点')
  assert.match(r.userText,/8 counts into 4 seconds/)
  assert.match(r.userText,/only the targeted action/)
  assert.match(r.userText,/Preserve other beats/)
  assert.doesNotMatch(r.userText,/Fit 3 counts/)
  assert.doesNotMatch(plan('【画面与动作】角色跃起','只改第12拍').userText,/Fit \d+ counts/)
})
test('camera lock leaves room for travel and honours a position lock',()=>{
  const hold=prompt=>holdFraming({h3Mode:'first_last',images:[{},{}],prompt},'The camera holds a static shot.','镜头固定。')
  assert.match(hold('街舞，镜头固定').model,/within the frame/)
  assert.match(hold('街舞，位置固定').model,/size and place/)
})
test('changing duration retimes the draft without altering dialogue, counts or the cached original',async()=>{
  const mode='first_last',prompt='0.00–4.00 秒，8拍。说“等4秒”。'
  const modelText='At 0.00–4.00 seconds, 8 beats. At 2 seconds say <d>4 seconds</d>.'
  workflow.rememberDraft({mode,prompt,durationSeconds:4,modelText})
  assert.equal(workflow.hasDraft(mode,prompt,2),false)
  const out=await workflow.compileForGeneration({mode,prompt,durationSeconds:2})
  assert.equal(out.modelText,'At 0.00–2.00 seconds, 8 beats. At 1.00 seconds say <d>4 seconds</d>.')
  assert.equal(out.text,'0.00–2.00 秒，8拍。说“等4秒”。')
  assert.equal((await workflow.compileForGeneration({mode,prompt,durationSeconds:4})).modelText,modelText)
})

test('a dance revision uses the new total, preserves ordinal edits and directs overlapping motion',()=>{
  const source='【画面与动作】白鸡跳八拍街舞，循环回位'
  const {userText}=plan(source,'感觉8拍太少得12拍。，动画感觉有点生硬。不管是动作。细节。表情')
  assert.match(userText,/Fit 12 counts into 4 seconds. Each count spans 0.3333 seconds/)
  assert.match(userText,/group the counts into connected ranges/)
  assert.doesNotMatch(userText,/numbered dance accents/)
  assert.match(userText,/Redistribute the existing moves/)
  assert.match(userText,/gaze anticipate/)
  assert.match(userText,/overshoot and settle/)
  assert.doesNotMatch(userText,/Fit 8 counts|Preserve other beats and timings verbatim/)
  assert.match(plan(source,'改成十二拍，不要8拍').userText,/Fit 12 counts/)
  assert.match(plan(source,'只改第三至五拍').userText,/Fit 8 counts/)
  assert.match(plan(source,'第十二拍的表情').userText,/Fit 8 counts/)
  assert.doesNotMatch(plan('一只猫眨眼').userText,/dance accents|gaze anticipate/)
})

test('counts give a pulse, not a fixed number of tricks, and puppet feedback keeps the underlying task',()=>{
  const floor=plan('做一段12拍的breaking地板舞蹈，4秒。','',4).userText
  assert.match(floor,/Fit 12 counts into 4 seconds/)
  assert.match(floor,/group the counts into connected ranges/)
  assert.match(floor,/moving center of mass over planted supports/)
  assert.doesNotMatch(floor,/numbered dance accents|windmill|headspin|baby freeze/)
  const prior='【画面与动作】地板舞蹈。'+Array.from({length:12},(_,i)=>'第'+(i+1)+'拍，动作。').join('')
  const revise=plan(prior,'这动作太生硬了吧。像个木偶。。',4).userText
  assert.match(revise,/Fit 12 counts/)
  assert.match(revise,/For stiffness/)
  assert.match(plan(prior,'像个木偶',4).userText,/For stiffness/)
  assert.doesNotMatch(plan(prior,'只改第5拍眼神，保留动作',4).userText,/moving silhouette|For floorwork/)
  const grouped='【画面与动作】12拍breaking，1-3拍移步，4-6拍撑地，后半段起身。'
  assert.match(plan(grouped,'只改4–6拍眼神',4).userText,/Fit 12 counts/)
  assert.doesNotMatch(plan('【画面与动作】第2拍抬头，第8拍抬手','只改眼神',4).userText,/Fit \d+ counts/)
  assert.doesNotMatch(plan('地板舞海报上的木偶，缓慢推镜','',4).userText,/For stiffness/)
  assert.doesNotMatch(plan('像个木偶一样跳舞','',4).userText,/For stiffness/)
  assert.match(plan('街舞12拍，逐拍指定动作，保留顺序','',4).userText,/Keep the exact count and any specified cues/)
})

test('performance identity does not require beat numbers or a fixed vocabulary of tricks',()=>{
  for(const prompt of ['即兴斗舞','爵士独舞','武术表演']){
    const text=plan(prompt,'',4).userText
    assert.match(text,/moving silhouette/)
    assert.match(text,/weight transfer, opposing torso action/)
    assert.doesNotMatch(text,/Fit \d+ counts|For floorwork/)
  }
  assert.match(plan('地板舞','',4).userText,/which way the torso faces/)
  assert.doesNotMatch(plan('只点头','',2).userText,/moving silhouette/)
})

test('style and costume clues remain available to the model without dispatching a preset',()=>{
  const briefs=['街舞风格的待机律动','角色待机听音乐','穿着街舞服装的乐手站在后台','坐在图书馆两手端热茶的乐手']
  const directions=briefs.map(b=>plan(b,'',2).userText.replace(b,''))
  assert.equal(new Set(directions).size,1)
  assert.match(directions[0],/opposite temperament/)
  assert.match(directions[0],/expression changes with the action/)
  assert.match(directions[0],/delayed response on a reversal/)
  for(const source of ['待机，只眨眼','听歌待机，只点头','只呼吸，表情不变']){
    assert.doesNotMatch(plan(source).userText,/opposite temperament/)
  }
  assert.match(plan('待机听音乐，四拍','',2).userText,/Fit 4 counts into 2 seconds/)
  assert.match(plan('待机听音乐，90 BPM').userText,/90 BPM/)
  assert.match(plan('云缓缓飘过').systemText,/only to characters/)
})

test('feedback can restage rejected acting without imposing a replacement or changing unrelated details',()=>{
  const prior='【画面与动作】鸡站在原地连续点头，跟着律动。【背景音乐】嘻哈鼓点'
  assert.match(plan(prior,'动画不生动，动作莫名其妙',2).userText,/Replace the unmotivated gesture/)
  const change=plan(prior,'动作要丰富。一直上下蹲，一点街舞节奏都没，动作设计完全不合理。',2)
  assert.match(change.userText,/Replace the rejected movement/)
  assert.match(change.userText,/Preserve the core activity/)
  assert.doesNotMatch(change.userText,/opposite shoulder|sweep across|Preserve other beats/)
  const frozen=plan(prior,'表情不变，只改羽毛跟随细节',2)
  assert.match(frozen.userText,/Preserve attachment and material properties/)
  assert.match(frozen.userText,/facial expression fixed/)
  assert.doesNotMatch(frozen.userText,/eyes-only edit/)
  const eyes=plan(prior,'表情不生动，只改眼神，保持其他动作',2)
  assert.match(eyes.userText,/eyes-only edit/)
  assert.match(eyes.userText,/Use review observations only to locate the problem/)
  assert.match(eyes.userText,/Exclude review notes, sample numbers/)
  assert.doesNotMatch(eyes.userText,/Replace the unmotivated|opposite temperament/)
})

test('broad polish preserves the current performance across styles and respects scoped feedback',()=>{
  for(const action of ['靠在窗边喝茶','角色听音乐，肩随节拍转动','握紧剑柄准备拔剑']){
    const prior='【画面与动作】'+action
    assert.match(plan(prior,'那就继续优化',2).userText,/Keep the recognizable performance/)
    for(const request of ['只改眼神，其它保持','动作不变，优化音乐','继续优化背景细节']){
      assert.doesNotMatch(plan(prior,request,2).userText,/Keep the recognizable performance|Replace the rejected movement/)
    }
  }
})

const frameUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aS0AAAAASUVORK5CYII='
function animation(prompt='做一段机械舞',requirements='',durationSeconds=4){
  const references=['first_frame','last_frame'].map(key=>({key,kind:'image',sourceId:key}))
  return canonicalizeXiaotaoV3VideoIntent({mode:'video-rewrite',requestId:'animation-1218',h3Mode:'first_last',durationSeconds,prompt,requirements,references,
    images:references.map(({key})=>({key,dataUrl:frameUrl}))},{visionEnabled:true})
}
test('the battle can motivate a reaction or idle without prescribing dance steps',()=>{
  for(const activity of ['看完对手的招数后冷淡轻蔑','刚赢下斗舞，开心庆祝','刚输掉斗舞，流露出沮丧','向对手发出挑战']){
    const text='用这只角色做1秒循环动画，情景是街舞斗舞现场。'+activity+'，保留原图纯色背景。'
    const {compiled:c}=animation(text,text,1)
    if(activity.includes('对手')){
      assert.equal(c.characterStudy,'reaction')
      assert.match(c.userText,/two different physical interpretations/)
    }else{
      assert.equal(c.characterStudy,false)
      assert.match(c.userText,/closest wrong interpretation/)
    }
    assert.ok(c.userText.includes(text))
    assert.doesNotMatch(c.userText,/Follow the requested dance styles/)
    assert.match(c.systemText,/observed color/)
  }
  const idle='用这只角色做斗舞现场的候场待机，听着音乐'
  assert.equal(animation(idle,idle,1).compiled.characterStudy,'listen')
  assert.equal(animation(idle+'，只动耳朵','',1).compiled.characterStudy,false)
  const dance='在斗舞现场跳4秒12拍Breaking，主打风车'
  const c=animation(dance,dance).compiled
  assert.equal(c.characterStudy,'dance')
  assert.match(c.userText,/Windmill: a shoulder roll/)
  assert.match(c.userText,/actual contact and into the release/)
})
test('an open windmill can carry several counts over one roll without stealing the timeline from authored steps',async()=>{
  const {canonicalizeXiaotaoV3VideoIntent:edge}=await import('../../supabase/functions/_art-shared/xiaotao-video-framework-v3.mjs')
  const brief='4秒12拍Breaking斗舞，主打风车，起手和收招顺势衔接'
  const first=animation(brief,brief)
  const {compiled}=first
  assert.match(compiled.userText,/Fit 12 counts into 4 seconds/)
  assert.match(compiled.userText,/repeated rolls one uninterrupted phrase/)
  assert.doesNotMatch(compiled.userText,/write consecutive parenthesized counts/)
  assert.deepEqual(edge(first.intent,{visionEnabled:true}).compiled,compiled)
  for(const suffix of ['按每一拍编号','慢动作','只转一圈','接背转','结束接肘定格']){
    const text=brief+'，'+suffix
    const {compiled:other}=animation(text,text)
    assert.doesNotMatch(other.userText,/repeated rolls one uninterrupted phrase/,text)
    if(suffix.includes('编号'))assert.match(other.userText,/write consecutive parenthesized counts/)
  }
  for(const move of ['侧风车','头转','托马斯','背转','空中托马斯']){
    const text=brief.replace('风车',move)
    assert.doesNotMatch(animation(text,text).compiled.userText,/repeated rolls one uninterrupted phrase/,move)
  }
})
test('the Edge bundle input and development writer agree on idle, performance, replacement and amplitude',async()=>{
  const {canonicalizeXiaotaoV3VideoIntent:edge}=await import('../../supabase/functions/_art-shared/xiaotao-video-framework-v3.mjs')
  const source='【画面与动作】\n【镜头 1】镜头固定。0–1秒：扶杖下蹲。1–2秒：起身。'
  for(const requirements of ['','保留原片节奏，丰富表演。保持起伏节奏，表演再生动些。',
    '只改第1段，保持睁眼。上一次成片未达到要求。\n仅改表情和视线，沿用原肢体动作。\n同步理顺相邻表情的状态衔接。\n只改目标动作的描述，开头同步消除冲突，整段连续生成。','只改第1段，空手挥手。\n只改目标动作的描述，开头同步消除冲突，整段连续生成。','只改整体动作幅度，收小。保留原动作顺序和节奏。幅度减半。']){
    const prompt=requirements?source:'做个2秒循环待机动画。'
    const local=animation(prompt,requirements,2)
    const references=['first_frame','last_frame'].map(key=>({key,kind:'image',sourceId:key}))
    const remote=edge({mode:'video-rewrite',requestId:'animation-1218',h3Mode:'first_last',durationSeconds:2,prompt,requirements,references,
      images:references.map(({key})=>({key,dataUrl:frameUrl}))},{visionEnabled:true})
    assert.deepEqual(remote.compiled.input,local.compiled.input)
    assert.equal(remote.intentHash,local.intentHash)
    assert.equal(local.compiled.userText.includes('both sides of the reversal'),requirements.includes('上一次成片未达到要求'))
    assert.equal(local.compiled.userText.includes('Act out the approved new reaction'),requirements.includes('丰富表演'))
    assert.equal(local.compiled.userText.includes('Rescale the whole performance'),requirements.includes('减半'))
  }
})
test('local feedback holds a state across the existing gesture without changing first takes or amplitude edits',()=>{
  const source='【画面与动作】\n【镜头 1】镜头固定。0–1秒：扶杖下蹲。1–2秒：起身。'
  const edit=animation(source,'只改第1段，睁眼看前面。\n只改目标动作的描述，开头同步消除冲突，整段连续生成。',2)
  assert.match(edit.compiled.userText,/Render one continuous full take. Revise the action in row 1/)
  assert.match(edit.compiled.userText,/maintaining a state/)
  for(const other of [animation('做个2秒待机动画。','',2),animation(source,'只改整体动作幅度，收小。保留原动作顺序和节奏。',2)]){
    assert.doesNotMatch(other.compiled.userText,/Only row|maintaining a state/)
  }
})
test('pulling a prop closer keeps a timed correction in the locked shot',()=>{
  const source='【画面与动作】\n【镜头 1】镜头固定。0–1.15秒：持杖手把竖立的木杖稍稍拉近。1.15–2秒：松手回落。'
  for(const request of ['只改整体动作幅度，收小。保留原动作顺序和节奏。','只改第1段，睁眼看前面。\n只改目标动作的描述，开头同步消除冲突，整段连续生成。']){
    const result=animation(source,request,2)
    assert.equal(result.compiled.timedPerformance,true)
    assert.match(result.compiled.userText,/木杖稍稍拉近/)
    for(const changed of [source.replace('木杖','镜头'),source+'最后镜头拉远。']){
      assert.equal(animation(changed,request,2).compiled.timedPerformance,false)
    }
  }
})
test('first-take vision direction follows the user brief even when the routing plan invents moves',async()=>{
  for(const [brief,seconds,kind] of [
    ['做个2秒听音乐的循环待机动画，情景是嘻哈斗舞，等着轮到自己上场。',2,'listen'],
    ...['Breaking','Hip-hop','Popping'].map(style=>['用这只鸡做一段4秒12拍的'+style+'斗舞循环动画。',4,'dance'])
  ]){
    const operation={action:'generate_video',target:'video',prompt:'给图中角色编排Toprock、定格和地板动作',seconds}
    const p=await probe({page:'video',visionVideo:true,genType:'first_last',frame:{width:512,height:512},plans:[{action:'media',operation}]})
    p.video.referenceSlots.push({...p.video.referenceSlots[0],key:'last_frame',sourceId:'f2'})
    Object.assign(p.video.h3,{seconds,steps:6,fps:24,profile:'h3_original'})
    const capture=p.root.NovaFlowMediaAgent.captureH3TextDraft
    const seen=[]
    p.root.NovaFlowMediaAgent.captureH3TextDraft=async x=>{seen.push(x);return capture(x)}
    await p.say(brief)
    assert.ok(seen.length)
    for(const draft of seen){
      assert.equal(draft.includeReferenceImages,true)
      assert.equal(draft.sourcePrompt,brief)
      assert.equal(draft.requirements,brief)
      const actual=animation(draft.sourcePrompt,draft.requirements,seconds).compiled
      assert.equal(actual.characterStudy,kind)
      assert.deepEqual(actual.input,animation(brief,brief,seconds).compiled.input)
    }
  }
})
function danceReply(){
  const fields=(action,sound,music)=>({integrated_multimodal_description:action,overall_soundscape:sound,non_diegetic_music:music})
  const part=(en='',zh='')=>({en,zh})
  return {
    modelPrompt:fields('[Shot 1] 3D CG, the dancer in <Picture 1> performs a robot dance.','Fabric rustles.','A funk beat.'),
    displayPrompt:fields('[Shot 1] 3D CG，<Picture 1> 中的舞者跳机械舞。','布料摩擦声。','放克节拍。'),
    phrases:[
      {endSeconds:1.5,movement:part('The dancer pivots to the right on the left heel.','舞者以左脚跟为轴向右转。'),
        accent:part('The right elbow snaps up.','右肘猛地抬起。'),acting:part('The eyes narrow.','眼睛眯起。'),response:part('The sleeve settles.','袖口落下。')},
      {endSeconds:4,movement:part('The dancer steps back into the pose of <Picture 2>.','舞者退回 <Picture 2> 的姿态。'),
        accent:part(),acting:part('The eyes relax.','眼睛放松。'),response:part()}
    ]
  }
}
const readDance=({intent,intentHash},reply)=>inspectXiaotaoV3VideoReply({intent,intentHash,reply:JSON.stringify(reply)})
test('a short reaction keeps alternatives out of H3 and leaves subsequent edits on the original clock',()=>{
  const brief='做个1秒循环，角色看完对手表演后不以为意'
  const take=animation(brief,brief,1)
  assert.equal(take.compiled.characterStudy,'reaction')
  const schema=xiaotaoVideoResponseFormat('first_last',true,'reaction').schema
  assert.ok(schema.required.includes('performance') && schema.required.includes('study'))
  assert.deepEqual(schema.properties.phrases.items.required,['endSeconds','action','acting'])
  const line=(en,zh)=>({en,zh})
  const pair={
    study:{portrait:'帽檐遮眼',mechanics:'比较侧身和后退',silhouette:'放弃后退'},
    performance:line('The performer dismisses the challenge.','表演者不屑地回应挑战。'),
    style:line('3D CG','三维动画'),silhouette:line('A plain blue backdrop.','纯蓝背景。'),
    phrases:[{endSeconds:0.4,action:line('The performer turns away.','表演者侧身避开。'),acting:line('','')},
      {endSeconds:1,action:line('The performer turns back.','表演者转回原位。'),acting:line('','')}],
    overall_soundscape:line('Soft cloth rustle.','轻微布料摩擦声。'),non_diegetic_music:line('A dry drum beat.','干脆的鼓点。')
  }
  const result=readDance(take,pair)
  assert.doesNotMatch(result.displayPrompt+result.modelPrompt,/后退|study|portrait/)
  assert.match(result.displayPrompt,/0–0.4秒：表演者侧身避开。/)
  assert.equal(animation(result.displayPrompt,'只改第一段的表情',1).compiled.characterStudy,false)
  for(const text of ['待机，观察对手','对手面前只动眼睛','表情保持不动','角色反应，0–1秒回头','特效粒子爆开时的反应']){
    assert.notEqual(animation(text,text,1).compiled.characterStudy,'reaction',text)
  }
})
test('paired acting lines become one bilingual shot with the original contacts, outfit, audio and timing',()=>{
  const take=animation()
  const line=(en,zh)=>({en,zh})
  const takeFormat=xiaotaoVideoResponseFormat(take.intent.h3Mode,take.compiled.timedPerformance).schema
  const pair={
    style:line('3D CG','三维动画'),
    silhouette:line('The fitted cap follows the turn.','贴合的帽子随身体一起转动。'),
    performance:line('The dancer snaps into a robot dance and releases.','舞者突然进入机械舞动作再放松。'),
    phrases:danceReply().phrases,
    overall_soundscape:line('Light fabric rustles.','衣料轻响。'),
    non_diegetic_music:line('A syncopated bass line.','切分节奏的贝斯。')
  }
  assert.deepEqual(takeFormat.required,['performance','style','silhouette','phrases','overall_soundscape','non_diegetic_music'])
  const draft=readDance(take,pair)
  assert.match(draft.modelPrompt,/\[Shot 1\] From Picture 1, the dancer snaps.*3D CG\. .*fitted cap.*0–1.5s:/)
  assert.match(draft.displayPrompt,/@首帧 中，舞者.*三维动画。.*帽子.*1.5–4秒：/)
  const edit=animation('【画面与动作】\n【镜头 1】@首帧 中，舞者在斗舞现场等待上场。三维动画。0–1秒：轻轻起伏。1–2秒：回到起点。','减少静止停顿，保持两秒循环。',2)
  assert.equal(edit.compiled.characterStudy,false)
  assert.match(edit.compiled.userText,/Carry the original situation and purpose/)
  assert.doesNotMatch(edit.compiled.userText,/unmistakable action in the opening sentence/)
  const revised=readDance(edit,{...pair,
    performance:line('The dancer waits for a turn at the battle.','舞者在斗舞现场等待上场。'),
    phrases:pair.phrases.map((row,i)=>({...row,endSeconds:i+1}))})
  assert.match(revised.displayPrompt,/@首帧 中，舞者在斗舞现场等待上场。三维动画。.*0–1秒：舞者.*1–2秒：/)
  assert.match(revised.modelPrompt,/From Picture 1, the dancer waits for a turn at the battle\. 3D CG\. .*0–1s: The dancer.*1–2s:/)
  assert.ok(draft.displayPrompt.includes('衣料轻响。')&&draft.modelPrompt.includes('A syncopated bass line.'))
  assert.equal(draft.actingCues[0].en,'The eyes narrow.')
  assert.throws(()=>readDance(take,{...pair,style:line('3D CG','')}))
  assert.throws(()=>readDance(take,{...pair,performance:line('Cut to [Shot 2]','切换镜头')}))
  assert.throws(()=>readDance(take,{...pair,modelPrompt:danceReply().modelPrompt}))
  assert.throws(()=>readDance(take,{...pair,style:line('<Picture 2>','三维动画')}))
  assert.ok(!animation('角色说“你好”').compiled.timedPerformance)
  assert.ok(!animation('女孩缓慢转身，镜头拉近').compiled.timedPerformance)
  assert.ok(animation('听音乐待机\n上一稿被退回的原因：保留原台词和媒体标签。这次必须改正。').compiled.timedPerformance)
})

test('dance briefs keep the user’s style, sequence and support limits without prescribing moves',()=>{
  for(const brief of ['跳一段breaking','霹雳舞','breakdance','breaking toprock，保持站姿','hiphop','Hip-hop','嘻哈舞','poping','Popping','震感舞','先popping再hiphop最后breaking','机械舞']) {
    const text=animation(brief).compiled.userText
    assert.ok(text.includes(brief),brief)
    assert.match(text,/Choose its vocabulary and musical phrasing yourself|requested dance styles and order/,brief)
    assert.doesNotMatch(text,/sweeping downrock|muscular hits followed|Running Man|precisely isolated joint angles/)
  }
  assert.match(animation('双脚固定，跳hiphop').compiled.userText,/support constraints/)
})

test('music, costume, idle, exclusions and scoped feedback do not restage a dance',()=>{
  for (const prompt of ['听hiphop音乐轻轻点头','穿着hip-hop服装站着','poping风格待机','不要再跳breaking','breaking waves','popping bubbles']) {
    assert.doesNotMatch(animation(prompt).compiled.userText,/Make each recognizable|alternating support action|For actual dance/,prompt)
  }
  const prior='【画面与动作】breaking地板舞，0–2秒：扫腿。2–4秒：起身。【背景音乐】hiphop'
  const edit=animation(prior,'只改眼神，动作不变').compiled.userText
  assert.doesNotMatch(edit,/Make each recognizable|For floorwork|Replace the rejected movement/)
  assert.match(edit,/phrase ends in order: 2, 4/)
  const replace=animation(prior,'把breaking换成hiphop').compiled.userText
  assert.match(replace,/requested dance styles and order/)
  assert.ok(replace.includes('把breaking换成hiphop'))
  assert.doesNotMatch(replace,/Breaking:|For floorwork|phrase ends in order/)
  const soundtrack=animation(prior,'配乐换成hiphop').compiled.userText
  assert.doesNotMatch(soundtrack,/Hip-hop dance:|Replace the rejected movement/)
  assert.match(soundtrack,/phrase ends in order: 2, 4/)
  const local=animation(prior,'只改第二段，短暂停顿就放松。其他段落、表情、镜头和音乐都原样保留。').compiled
  assert.ok(local.timedPerformance)
  assert.match(local.userText,/phrase ends in order: 2, 4/)
  assert.doesNotMatch(local.userText,/eyes-only edit/)
  assert.ok(!animation(prior,'表情不变，镜头拉远').compiled.timedPerformance)
  const withBass=prior.replace('【背景音乐】hiphop','【环境声音】擦地声。【背景音乐】低音滚动推进。')
  const freeze=animation(withBass,'前面的舞步和后面回旋保留，中间下地定格更清楚。').compiled
  assert.ok(freeze.timedPerformance)
  assert.match(freeze.userText,/phrase ends in order: 2, 4/)
  assert.match(freeze.userText,/低音滚动推进/)
  assert.ok(!animation(withBass,'改成镜头推进').compiled.timedPerformance)
  assert.ok(!animation(withBass.replace('扫腿','镜头推进，扫腿'),'只改表情').compiled.timedPerformance)
})

test('naming a style leaves the pulse open unless the dancer is given a count',()=>{
  for (const style of ['breaking','hiphop','poping']) {
    const free=animation('做一段4秒的'+style+'舞蹈，循环。').compiled
    assert.equal(free.characterStudy,'freestyle')
    assert.doesNotMatch(free.userText,/Fit 12 counts|endBeat/)
    assert.match(free.userText,/endSeconds ending at 4/)
    const {userText}=animation('做一段4秒12拍的'+style+'舞蹈，循环。').compiled
    assert.match(userText,/Fit 12 counts into 4 seconds/)
    assert.doesNotMatch(userText,/exactly 6 rows/)
    assert.match(userText,/Choose phrase lengths from the movement and music/)
    assert.match(userText,/Arrive at the intended end pose through that action/)
    assert.doesNotMatch(userText,/fewest connected phrases/)
  }
  const action='【画面与动作】Breaking，0–1.2秒：交叉步。1.2–2.6秒：低位支撑。2.6–4秒：回位。'
  const edit=animation(action,'舞蹈表现太少了，4秒可以完成12拍动作，动作要有变化。').compiled.userText
  assert.match(edit,/Rebuild the phrasing for the new count/)
  assert.match(edit,/exactly 6 rows/)
  assert.doesNotMatch(edit,/Preserve other beats and timings verbatim|phrase ends in order/)
  assert.match(animation(action,'只改眼神').compiled.userText,/phrase ends in order: 1.2, 2.6, 4/)
})

test('the whole dance leads the shot and two rounds of variation keep the performer and clock editable',()=>{
  const line=(en='',zh='')=>({en,zh})
  const take=animation('做一段HIPHOP街舞动画','做一段HIPHOP街舞动画')
  const fields=xiaotaoVideoResponseFormat('first_last',true,take.compiled.characterStudy).schema.required
  assert.equal(fields[0],'performance')
  assert.match(take.compiled.userText,/head-nodding bounce.*pelvis catch the downbeat.*shoulders swing a fraction late/)
  const reply={
    study:{portrait:'表演意图',silhouette:'上下身对比'},
    performance:line('The dancer in denim performs a buoyant Hip-hop combination.','穿牛仔衣的舞者表演一段有弹性的Hip-hop组合。'),
    style:line('3D CG','三维动画'),silhouette:line('An empty studio.','空旷舞室。'),
    phrases:danceReply().phrases.map(({movement,acting},i)=>({endSeconds:i?4:1.25,action:movement,acting})),
    overall_soundscape:line('Footfalls.','脚步声。'),non_diegetic_music:line('Funk.','放克。')
  }
  const first=readDance(take,reply)
  assert.match(first.modelPrompt,/the dancer in denim performs a buoyant Hip-hop combination\. 3D CG\. An empty studio\. 0–1\.25s:/)
  assert.match(first.displayPrompt,/舞者表演.*Hip-hop组合。三维动画。空旷舞室。0–1\.25秒：/)
  assert.doesNotMatch(first.displayPrompt,/表演意图|12拍/)
  for(const feedback of ['这个不太像跳舞','不怎么像在跳街舞','不像跳舞']){
    const fresh=animation(first.displayPrompt,feedback)
    assert.equal(fresh.compiled.characterStudy,'rework')
    const schema=xiaotaoVideoResponseFormat('first_last',true,fresh.compiled.characterStudy).schema
    assert.ok(schema.properties.study.required.includes('mechanics'))
    assert.ok(schema.properties.phrases.items.required.includes('endSeconds'))
    assert.match(fresh.compiled.userText,/Rebuild the movement from the music/)
    assert.doesNotMatch(fresh.compiled.userText,/Fit 12 counts|phrase ends in order|以左脚跟为轴/)
    assert.match(fresh.compiled.userText,/放克/)
    const recast=readDance(fresh,{...reply,study:{...reply.study,mechanics:'重心和回应'}})
    assert.doesNotMatch(recast.modelPrompt,/重心和回应/)
  }
  for(const scoped of ['不太像跳舞，保留开头','这个不太像跳舞，只改第二段','不太像跳舞，前半段不变']){
    assert.match(animation(first.displayPrompt,scoped).compiled.userText,/phrase ends in order: 1.25, 4/)
  }
  const vary=animation(first.displayPrompt,'动作太单调了。')
  assert.equal(vary.compiled.characterStudy,'freestyle')
  assert.match(vary.compiled.userText,/locate the repetition/)
  assert.doesNotMatch(vary.compiled.userText,/number consecutive counts/)
  assert.doesNotMatch(vary.compiled.userText,/phrase ends in order|Fit 12 counts/)
  const revised=readDance(vary,reply)
  const counted=animation(revised.displayPrompt,'12个拍的动作。丰富点')
  assert.equal(counted.compiled.characterStudy,'dance')
  assert.match(counted.compiled.userText,/Fit 12 counts into 4 seconds/)
  assert.match(counted.compiled.userText,/richer combination from the original overview/)
  assert.match(counted.compiled.userText,/number consecutive counts/)
  assert.match(counted.compiled.userText,/牛仔衣/)
  assert.match(counted.compiled.userText,/放克/)
  assert.doesNotMatch(counted.compiled.userText,/以左脚跟为轴/)
  const retained=animation(revised.displayPrompt,'12个拍的动作。丰富点，保留原步法').compiled.userText
  assert.match(retained,/以左脚跟为轴/)
  assert.doesNotMatch(retained,/number consecutive counts/)
  assert.doesNotMatch(retained,/Previous choreography rejected/)
  const draft=readDance(counted,{...reply,study:{...reply.study,mechanics:'移动方向'},
    phrases:reply.phrases.map(({action,acting},i)=>({endBeat:i?12:4,action,acting}))})
  assert.match(draft.modelPrompt,/over 12 counts, the dancer.*0–1\.333s:.*1\.333–4s:/)
  for(const edit of ['这个不太像跳舞','多点动作啊。12拍起码。','动作多一点，至少12拍','十二拍，后面怎么还跟前面一个味儿啊','这个不太像跳舞，多点动作啊。12拍起码。']){
    const next=animation(draft.displayPrompt,edit)
    assert.equal(next.compiled.characterStudy,'dance')
    assert.match(next.compiled.userText,/Fit 12 counts into 4 seconds/)
    assert.match(next.compiled.userText,/牛仔衣/)
    assert.match(next.compiled.userText,/放克/)
    if(edit.includes('不像') || edit.includes('不太像'))assert.doesNotMatch(next.compiled.userText,/以左脚跟为轴/)
    else {
      assert.match(next.compiled.userText,/以左脚跟为轴/)
      assert.match(next.compiled.userText,/Read the full revision in context/)
    }
  }
  const richer=animation(draft.displayPrompt,'多点动作啊。12拍起码。')
  const numbered={...reply,study:{...reply.study,mechanics:'落脚与反弹'},phrases:[0,6].map(start=>{
    const labels=Array.from({length:6},(_,j)=>start+j+1)
    return {endBeat:start+6,action:line(labels.map(k=>'('+k+') Shift weight.').join(' '),labels.map(k=>'（'+k+'）转移重心。').join('')),acting:line()}
  })}
  const fresh=animation('做个4秒循环动画。breadking街舞斗舞，要求舞蹈多变，完成12拍动作。')
  assert.match(readDance(fresh,numbered).modelPrompt,/\(12\) Shift weight/)
  for(const performance of [
    line('A battle round with quick steps into a freeze and back up.','一场紧凑的斗舞。'),
    line('A punchy battle round.','一场斗舞，低位定格，再起身。')
  ])assert.throws(()=>readDance(fresh,{...numbered,performance}),/开场 performance/)
  assert.throws(()=>readDance(fresh,{...numbered,phrases:numbered.phrases.slice(0,1)}),/写到第12拍/)
  assert.doesNotMatch(animation('嘻哈舞蹈12拍，不要求动作多变').compiled.userText,/parenthesized counts/)
  assert.match(readDance(richer,numbered).modelPrompt,/\(12\) Shift weight/)
  for(const [lang,marker,sub] of [['en','(4)','(5)'],['zh','（3）',''],['en','(2) Shift weight.','(2)']]){
    const bad=structuredClone(numbered)
    bad.phrases[0].action[lang]=bad.phrases[0].action[lang].replace(marker,sub)
    assert.throws(()=>readDance(fresh,bad),/必须逐拍对应/)
    assert.throws(()=>readDance(richer,bad),/必须逐拍对应/)
  }
  assert.match(animation(draft.displayPrompt,'这个不太像跳舞，改成8拍').compiled.userText,/Fit 8 counts into 4 seconds/)
  for(const edit of ['多点动作啊。12拍起码，保留原步法','这个不太像跳舞，只改第二段','12拍，不用多点动作']){
    assert.match(animation(draft.displayPrompt,edit).compiled.userText,/以左脚跟为轴/)
  }
  for(const edit of ['动作太单调了，只改第二段','动作太单调了，保留动作，只改眼神','结尾动作太单调了']){
    const text=animation(first.displayPrompt,edit).compiled.userText
    assert.match(text,/phrase ends in order: 1.25, 4/)
    assert.doesNotMatch(text,/locate the repetition/)
  }
})

test('an open street dance is phrased in real time without inventing a count',()=>{
  const free=animation('让它跳一段4秒的街舞，律动自然，生动有个性，循环。')
  assert.equal(free.compiled.characterStudy,'freestyle')
  assert.doesNotMatch(free.compiled.userText,/12 counts|endBeat|floorwork/)
  assert.match(free.compiled.userText,/endSeconds ending at 4/)
  const schema=xiaotaoVideoResponseFormat('first_last',true,free.compiled.characterStudy).schema
  assert.deepEqual(schema.properties.phrases.items.required,['endSeconds','action','acting'])
  const line=(en,zh)=>({en,zh})
  const draft={
    study:{portrait:'角色观察',silhouette:'姿态'},
    style:line('3D CG','三维动画'),silhouette:line('',''),
    performance:line('A loose street dance. The torso traces a figure eight above quick shuffling steps.','一段轻快的街舞。脚下快速滑步，上身画八字。'),
    phrases:danceReply().phrases.map(({movement,acting},i)=>({endSeconds:i?4:1.2,action:movement,acting})),
    overall_soundscape:line('Foot taps.','脚步声。'),non_diegetic_music:line('Funk.','放克节拍。')
  }
  assert.deepEqual(schema.properties.study.required,['portrait','silhouette'])
  const out=readDance(free,draft)
  assert.ok(out.modelPrompt.includes('The torso traces a figure eight above quick shuffling steps.'))
  assert.ok(out.displayPrompt.includes('脚下快速滑步，上身画八字。'))
  assert.match(out.modelPrompt,/0–1\.2s:.*1\.2–4s:/)
  assert.doesNotMatch(out.modelPrompt,/12 counts|角色观察/)
  assert.doesNotMatch(out.displayPrompt,/12拍/)
  assert.match(animation(out.displayPrompt,'只改眼神').compiled.userText,/phrase ends in order: 1.2, 4/)
  assert.equal(animation('做一段4秒12拍的街舞').compiled.characterStudy,'dance')
  assert.equal(animation('做一段4秒Breaking街舞').compiled.characterStudy,'freestyle')
  assert.notEqual(animation('街舞风格听音乐待机').compiled.characterStudy,'freestyle')
})

test('pairing respects user timing, count, restraint and action scope',()=>{
  for (const brief of ['听hiphop音乐的待机','4秒极慢breaking','双脚固定的hip-hop','4秒hiphop按120 BPM跳','轻微点头，街舞风格待机','4秒9拍街舞','4秒街舞，0–2秒滑步，2–4秒定格','12拍舞蹈，第4拍落地','12拍街舞，逐拍指定动作','街舞，不要12拍']) {
    assert.doesNotMatch(animation(brief).compiled.userText,/rows of two successive counts/,brief)
  }
  assert.doesNotMatch(animation('跳hiphop','',2).compiled.userText,/Fit 12 counts/)
  assert.match(animation('四秒跳八拍街舞').compiled.userText,/Fit 8 counts/)
  assert.match(animation('十二拍breaking地板舞').compiled.userText,/Fit 12 counts/)
  assert.doesNotMatch(animation('breaking toprock，保持站姿').compiled.userText,/low travelling footwork/)
})

test('both H3 tracks preserve the writer’s unequal phrasing and the requested pulse',()=>{
  const take=animation('四秒12拍街舞，循环')
  const part=(en='',zh='')=>({en,zh})
  const reply={
    style:part('3D CG','三维动画'),silhouette:part(),
    performance:part('The dancer crosses into a hip-hop slide.','舞者从交叉步转入嘻哈滑步。'),
    overall_soundscape:part('Fabric rustles.','布料摩擦声。'),
    non_diegetic_music:part('A funk beat.','放克节拍。'),
    phrases:danceReply().phrases,
  }
  reply.phrases[1].accent=part()
  const draft=readDance(take,reply)
  assert.match(draft.modelPrompt,/over 12 counts/)
  assert.match(draft.displayPrompt,/12拍/)
  assert.match(draft.modelPrompt,/0–1\.5s:.*1\.5–4s:/)
  assert.match(draft.displayPrompt,/0–1\.5秒：.*1\.5–4秒：/)
  reply.phrases[1].endSeconds=1
  assert.throws(()=>readDance(take,reply),/结束秒数/)
})

test('reducing a final gesture retains the whole trip back to the supplied image',()=>{
  const source=readDance(animation(),danceReply()).displayPrompt
  const note=animation(source,'只改第二段，把律动幅度收小一半，节奏、表情和其他部分不变。')
  assert.match(note.compiled.userText,/complete return/)
  const reply=danceReply()
  reply.phrases[1].movement={en:'Body rises smoothly halfway back to the initial stance.',zh:'身体回到一半初始姿势。'}
  assert.throws(()=>readDance(note,reply),/精确落在原尾帧/)
  reply.phrases[1].movement={en:'The body rises halfway back toward initial stance before completing the full return.',zh:'身体回到一半位置后再完整归位。'}
  assert.ok(readDance(note,reply))
  reply.phrases[1].movement={en:'The shoulders rise half as far then relax into the original pose.',zh:'肩膀抬高幅度减半后放松回到原位。'}
  assert.match(readDance(note,reply).displayPrompt,/幅度减半后放松回到原位/)
  assert.doesNotMatch(animation(source,'只改第一段，把动作幅度减半。').compiled.userText,/complete return/)
  assert.doesNotMatch(animation(source,'只改第二段，改为停在一半的位置。').compiled.userText,/complete return/)
})

test('an echoed first request with chat picture facts keeps the original assignment and timing',()=>{
  const facts='图1：红帽角色，双脚固定在地面，双臂放松。\n图2：与图1相同。'
  for(const [source,duration] of [['做一段4秒12拍的Hip-hop舞蹈，循环。',4],['做一个2秒循环待机动画，听音乐，身体有点律动。',2]]){
    const direct=animation(source,'',duration)
    const echoed=animation(source,source,duration)
    const chat=animation(source,source+'\n'+facts,duration)
    assert.equal(echoed.compiled.userText,direct.compiled.userText)
    assert.equal(chat.compiled.userText.replace('\n\nReference observations (appearance and starting pose only):\n'+facts,''),direct.compiled.userText)
    assert.equal(chat.intent.requirements,source+'\n'+facts)
    assert.notEqual(chat.intentHash,direct.intentHash)
    const more=animation(source,source+'\n只做上半身动作',duration)
    assert.match(more.compiled.userText,/User requirements.*\n.*\n只做上半身动作/)
    assert.doesNotMatch(more.compiled.userText,/Reference observations/)
  }
  const draft=readDance(animation(),danceReply()).displayPrompt
  assert.match(animation(draft,draft).compiled.userText,/User requirements/)
})

test('an open dance checks the hand carrying a floor rebound, without rewriting user choreography',()=>{
  const reply=danceReply()
  reply.phrases=Array.from({length:6},()=>structuredClone(reply.phrases[0]))
  reply.phrases.forEach((row,i)=>row.endSeconds=(i+1)*4/6)
  const down=reply.phrases[4],up=reply.phrases[5]
  down.movement={en:'Left hand reaches down as weight drops low.',zh:'左手下探身体重心降低。'}
  down.accent={en:'Right leg extends straight into a freeze.',zh:'右腿伸直定格。'}
  up.movement={en:'Pushes off right hand to spring back upright.',zh:'右掌推地弹身重新站直。'}
  const prompt='做一段4秒12拍的Breaking舞蹈，循环。'
  assert.throws(()=>readDance(animation(prompt),reply),/第6段.*缺少换撑/)
  assert.ok(readDance(animation(prompt+'\n上一稿被退回的原因：缺少换撑。这次必须改正。'),reply))
  assert.ok(readDance(animation(prompt+'右手推起'),reply))
  assert.ok(readDance(animation(prompt,'保留双手支撑'),reply))
  down.accent={en:'Weight transfers to the right palm.',zh:'重心移到右掌。'}
  assert.ok(readDance(animation(prompt),reply))
  down.accent={en:'The hip twists.',zh:'髋部转动。'}
  up.movement={en:'Springs off the left palm.',zh:'左掌推起。'}
  assert.ok(readDance(animation(prompt),reply))
  down.movement={en:'Plants the right palm on the floor.',zh:'右手撑地。'}
  assert.throws(()=>readDance(animation(prompt),reply),/缺少换撑/)
  down.movement={en:'Both palms plant on the floor.',zh:'双手撑地。'}
  assert.ok(readDance(animation(prompt),reply))
})

test('a repeated step can be a motif and is not a structural error',()=>{
  const reply=danceReply()
  reply.phrases=Array.from({length:6},(_,i)=>{
    const row=structuredClone(reply.phrases[0])
    row.endSeconds=(i+1)*4/6
    row.movement=i%2?{en:'Steps right foot across left.',zh:'右脚交叉到左脚前。'}:{en:'Crosses left foot diagonally.',zh:'左脚斜向交叉。'}
    return row
  })
  assert.ok(readDance(animation('4秒breaking'),reply))
  assert.ok(readDance(animation('4秒breaking\n上一稿被退回的原因：动作重复。这次必须改正。'),reply))
  assert.ok(readDance(animation('4秒12拍breaking，重复交叉步练习'),reply))
  reply.phrases[2].movement={en:'Pivots and ducks down.',zh:'拧胯压低身体。'}
  reply.phrases[3].movement={en:'Slides out sideways.',zh:'侧滑打开。'}
  assert.ok(readDance(animation('4秒breaking'),reply))
})

test('a copied accent on a retained row is emitted once in each language',()=>{
  const prior=readDance(animation(),danceReply()).displayPrompt
  const reply=danceReply()
  const first=reply.phrases[0]
  first.movement.zh+=first.accent.zh
  first.movement.en+=' '+first.accent.en
  const result=readDance(animation(prior,'只改第二段，其他段落、表情、镜头和音乐都原样保留。'),reply)
  assert.equal(result.displayPrompt.split(first.accent.zh).length,2)
  assert.equal(result.modelPrompt.split(first.accent.en).length,2)
})

test('a rejected dance is recomposed without copying the rejected moves, while scoped edits keep them',()=>{
  const reply=danceReply()
  reply.displayPrompt.integrated_multimodal_description='[Shot 1] 3D CG，<Picture 1> 中的舞者表演12拍Breaking。'
  reply.modelPrompt.integrated_multimodal_description='[Shot 1] 3D CG, the dancer in <Picture 1> performs a 12-count breaking combination.'
  reply.phrases=Array.from({length:6},()=>structuredClone(reply.phrases[0]))
  reply.phrases.forEach((row,i)=>row.endSeconds=Number(((i+1)*4/6).toFixed(3)))
  const prior=readDance(animation('12拍Breaking'),reply).displayPrompt
  const rejected=animation(prior,'反馈修改反而更呆板了吧。都不像跳舞了')
  assert.match(rejected.compiled.userText,/Restore a continuous rhythmic weight transfer/)
  assert.match(rejected.compiled.userText,/12拍Breaking/)
  assert.match(rejected.compiled.userText,/放克节拍/)
  assert.doesNotMatch(rejected.compiled.userText,/以左脚跟为轴|spend consecutive pairs|phrase ends in order/)
  assert.throws(()=>readDance(rejected,reply),/原稿的主要动作几乎原样重复/)
  for (const row of reply.phrases.slice(0,4)) {
    row.movement={zh:'舞者交叉步落地回弹。',en:'The dancer rebounds from a cross step.'}
  }
  assert.match(readDance(rejected,reply).displayPrompt,/交叉步落地回弹/)
  for (const edit of ['不像跳舞，只改第3拍','有点呆板，保留原动作，只改眼神','只改第二段，没律动']) {
    const scoped=animation(prior,edit).compiled.userText
    assert.match(scoped,/以左脚跟为轴/)
    assert.match(scoped,/phrase ends in order/)
    assert.doesNotMatch(scoped,/Previous choreography rejected/)
  }
})

test('listening idles use visible acting channels and distinguish costume from markings',()=>{
  const {systemText,userText}=animation('听着音乐有点律动，做个2秒待机','',2).compiled
  assert.match(userText,/actual proportions, balance, clothing, mood/)
  assert.match(systemText,/intentional occlusion/)
  assert.match(userText,/repeating pulse/)
  assert.doesNotMatch(userText,/smallest effortless change/)
  assert.doesNotMatch(userText,/For actual dance/)
  const fields=xiaotaoVideoResponseFormat('first_last',true).schema.properties
  assert.match(fields.silhouette.properties.en.description,/markings/)
  assert.match(fields.phrases.items.properties.acting.properties.en.description,/pupil is clearly visible/)
})

test('battle idle is waiting for a turn, with the character still involved in the music',()=>{
  const draft='【画面与动作】戴帽子的角色听音乐。0–1秒：抬头。1–2秒：回到原位。'
  const battle='斗舞状态的待机，等待跳舞，嘻哈一点的待机'
  for(const take of [animation(battle,'',2),animation(draft,battle,2)]){
    assert.equal(take.compiled.characterStudy,'listen')
    assert.match(take.compiled.userText,/watching a rival out of frame/)
    const fields=xiaotaoVideoResponseFormat('first_last',true,take.compiled.characterStudy).schema.properties
    assert.match(fields.performance.properties.en.description,/Reserve gestures and the ending/)
    assert.doesNotMatch(take.compiled.userText,/phrase ends in order|Fit 12 counts|ambient game idle/)
  }
  const feel='这个听音乐待机就很不对，没有喜欢听音乐享受节奏的感觉。'
  assert.match(animation(draft,feel,2).compiled.userText,/Rethink how the character physically enjoys/)
  for(const note of [feel+'只改眼神',battle+'，保持动作不变','听音乐待机没感觉，只改配乐']){
    const prompt=animation(draft,note,2).compiled.userText
    assert.match(prompt,/phrase ends in order: 1, 2/)
    assert.doesNotMatch(prompt,/watching a rival|Rethink how the character/)
  }
  for(const prompt of ['嘻哈音乐的待机','不要斗舞，做听音乐待机','斗舞待机，只点头','街舞风格的待机律动']){
    assert.doesNotMatch(animation(prompt,'',2).compiled.userText,/watching a rival/)
  }
})

test('monotony revises the dance phrase in each style without erasing scoped timing',()=>{
  const complaint='舞蹈的动作略为单调。动作变化太少。'
  for(const style of ['Hip-hop','Popping','Breaking地板舞']){
    const source='【画面与动作】4秒12拍'+style+'。0–2秒：屈膝。2–4秒：回弹。'
    const {compiled}=animation(source,complaint)
    assert.equal(compiled.characterStudy,style.startsWith('Breaking')?'floor':'dance')
    assert.match(compiled.userText,/locate the repetition/)
    assert.match(compiled.userText,/12 counts/)
    const scoped=animation(source,complaint+'只改第二段').compiled.userText
    assert.match(scoped,/phrase ends in order: 2, 4/)
    assert.doesNotMatch(scoped,/locate the repetition/)
  }
})

test('the dance brief corrects genre spelling in context and keeps original text and lettering',()=>{
  const brief='做个4秒循环动画。breadking街舞斗舞，要求舞蹈多变，完成12拍动作。'
  const {intent,compiled}=animation(brief,brief)
  assert.equal(intent.prompt,brief)
  assert.equal(compiled.characterStudy,'dance')
  assert.match(compiled.userText,/Breaking街舞斗舞/)
  assert.match(compiled.userText,/Breaking: design/)
  assert.match(compiled.userText,/Fit 12 counts/)
  assert.match(compiled.userText,/consecutive parenthesized counts/)
  assert.doesNotMatch(compiled.userText,/breadking/i)
  assert.match(animation('跳一段街舞，衣服写着“breadking”').compiled.userText,/breadking/)
  assert.match(animation('breadking 在厨房待机').compiled.userText,/breadking/)
})

test('counted battle first drafts rehearse the weak phrase without prescribing choreography',()=>{
  for(const [brief,count] of [
    ['做一段4秒的HIPHOP街舞斗舞动画，至少12拍。',12],
    ['做个4秒循环动画。Breaking街舞斗舞，要求舞蹈多变，完成12拍动作。',12],
    ['8-count Popping dance battle',8]
  ]){
    const {userText}=animation(brief,brief).compiled
    assert.match(userText,/Rehearse and edit your own combination/)
    assert.match(userText,/only the revised choreography/)
    assert.ok(userText.includes('consecutive parenthesized counts (1) through ('+count+')'))
    assert.doesNotMatch(userText,/rooster|wing-hand|cross-step|replay the same/i)
  }
  for(const brief of [
    '4秒自由斗舞','4秒12拍街舞，不要斗舞','12拍斗舞，不需要编号',
    '斗舞前等待上场的待机','4秒12拍街舞斗舞，双脚固定','4秒12拍街舞斗舞，第3拍抬脚',
    '4秒12拍斗舞，重复同一段动作','8-count hip-hop dance battle without numbering','4秒12拍Breaking斗舞，全程地板舞'
  ]) assert.doesNotMatch(animation(brief,brief).compiled.userText,/Rehearse and edit/,brief)
})

test('a camera lock allows dance weight transfers while an idle or an explicit support constraint wins',()=>{
  const cue=/Choose the supports and transitions/
  assert.match(animation('镜头固定，跳机械舞').compiled.userText,cue)
  for(const brief of ['双脚固定，跳机械舞','做个街舞风格的待机','小鸡坐着跳舞','镜头固定，双脚不要动，只跳上半身机械舞','robot dance with feet still']){
    assert.doesNotMatch(animation(brief).compiled.userText,cue,brief)
  }
  const draft=readDance(animation(),danceReply())
  assert.doesNotMatch(animation(draft.displayPrompt,'只改眼神，抬肘时眼睛看右边').compiled.userText,cue)
})
test('short image performances share one validated clock without pinning a dancer to the frame',()=>{
  const take=animation()
  assert.ok(take.compiled.timedPerformance)
  const image={...take.intent,h3Mode:'image_video',images:take.intent.images.slice(0,1),references:take.intent.references.slice(0,1),durationSeconds:2,prompt:'听音乐，轻轻点头待机'}
  const idle=canonicalizeXiaotaoV3VideoIntent(image,{visionEnabled:true}).compiled
  assert.ok(idle.timedPerformance)
  assert.match(idle.systemText,/limit how far the character travels/)
  const format=xiaotaoVideoResponseFormat(image.h3Mode,idle.timedPerformance).schema
  assert.ok(format.required.includes('phrases'))
  assert.deepEqual(format.properties.phrases.items.required,['endSeconds','movement','accent','acting','response'])
  assert.ok(!xiaotaoVideoResponseFormat('multi_reference',true).schema.required.includes('phrases'))
  assert.ok(!plan('做一段机械舞').timedPerformance)
  assert.ok(!animation('两人对白').compiled.timedPerformance)
  assert.ok(!animation('做一段机械舞','',10).compiled.timedPerformance)
  const draft=readDance(take,danceReply())
  assert.match(draft.displayPrompt,/0–1.5秒：舞者.*1.5–4秒：舞者/)
  assert.match(draft.modelPrompt,/0–1.5s: The dancer.*1.5–4s: The dancer/)
  assert.doesNotMatch(draft.displayPrompt,/保持参考图中的大小和位置/)
  assert.match(readDance(animation('位置固定，做一段机械舞'),danceReply()).displayPrompt,/保持参考图中的大小和位置/)
  for(const ends of [[0,4],[3,2],[1,3],[1,5]]){
    const bad=danceReply()
    bad.phrases.forEach((row,i)=>row.endSeconds=ends[i])
    assert.throws(()=>readDance(take,bad),/结束秒数/)
  }
  const incomplete=danceReply()
  incomplete.phrases[0].acting.en=''
  assert.throws(()=>readDance(take,incomplete))
})

test('a reaction carries motion across its accent unless a hold is requested',()=>{
  assert.match(animation('先打量对手再挑衅','',3).compiled.userText,/Play through the accent/)
  for(const text of ['挑衅后定格','做个待机动作','角色依次摆三个姿势，每次停顿半秒','跳机械舞']){
    assert.doesNotMatch(animation(text,'',3).compiled.userText,/Play through the accent/)
  }
})
test('idle first drafts separate emotional energy from travel without shrinking actual dance',()=>{
  const quiet=/quiet resting loop/,waiting=/compact waiting groove/
  for(const text of ['做个2秒的普通待机动画，生动一点','听音乐待机','扶木杖轻轻起伏，开头下蹲闭眼笑的2秒待机']){
    const prompt=animation(text,'',2).compiled.userText
    assert.match(prompt,quiet)
      assert.match(prompt,/barely any height change/)
      assert.match(prompt,/expression, attention and overlapping detail/)
    assert.doesNotMatch(prompt,waiting)
    assert.match(prompt,/Explicit requests for a different amplitude/)
  }
  for(const text of ['2秒街舞斗舞等待上场的待机','做个斗舞待机，听着节拍']){
    const prompt=animation(text,'',2).compiled.userText
    assert.match(prompt,waiting)
    assert.doesNotMatch(prompt,quiet)
  }
  for(const text of ['来一套4秒12拍的Hip-hop斗舞','做个4秒Breaking地板舞','举手打招呼','做个斗舞待机，只点头']){
    const prompt=animation(text,'',4).compiled.userText
    assert.doesNotMatch(prompt,quiet)
    assert.doesNotMatch(prompt,waiting)
  }
})
test('a relaxed listening idle can change balance without forcing steps on constrained poses',()=>{
  const cue=/ambient game idle/
  const {compiled}=animation('让角色听着音乐有点律动，做个2秒待机','',2)
  assert.match(compiled.userText,cue)
  assert.match(compiled.userText,/Let the rhythm breathe/)
  assert.doesNotMatch(compiled.userText,/pelvis remains centered|two distinct small pulses|feet flat in the same places/)
  assert.match(compiled.userText,/Protect the relaxed support/)
  assert.doesNotMatch(animation('听音乐待机，只点一次头','',2).compiled.userText,/two distinct small pulses/)
  assert.doesNotMatch(animation('听着音乐，待机时用脚尖点地').compiled.userText,cue)
  assert.doesNotMatch(compiled.systemText+compiled.userText,/anchor the original support points throughout|Omit foot-to-foot weight shifts|alternating support action/)
  assert.doesNotMatch(animation('镜头固定，街舞风格的待机律动').compiled.userText,cue)
  for(const brief of ['听音乐待机，双脚固定','坐着听歌，轻轻点头','待机，只眨眼','只呼吸，表情不变','做一段机械舞','seated idle listening to music']){
    assert.doesNotMatch(animation(brief).compiled.userText,cue,brief)
  }
})

test('a phrasing correction changes effort within existing beats without rewriting a scoped edit',()=>{
  const prior=readDance(animation(),danceReply()).displayPrompt
  const edited=animation(prior,'节奏太平均了，随性一点').compiled.userText
  assert.match(edited,/Vary how the effort lands/)
  assert.match(edited,/Preserve the underlying tempo/)
  assert.match(edited,/phrase ends in order: 1.5, 4/)
  const rhythmOnly=animation(prior,'节奏太均匀了，只改节奏，动作保持原样').compiled.userText
  assert.match(rhythmOnly,/Adjust only the timing of the existing motion/)
  assert.doesNotMatch(rhythmOnly,/one continuous change of balance/)
  for (const text of ['眼神太刻意了，只改眼神','只改配乐，更随性一点','像节拍器一样准确']){
    assert.doesNotMatch(animation(prior,text).compiled.userText,/Vary how the effort lands/)
  }
})
test('gaze-only feedback retains the accepted contacts, timing and sound within the same draft and owner',async()=>{
  const first=animation(),original=readDance(first,danceReply())
  workflow.reconcilePerformance(first.intent,original,'owner')
  const note=animation(original.displayPrompt,'只改眼神，重拍时朝右斜瞟。')
  const reply=danceReply()
  reply.phrases[0].endSeconds=2
  reply.phrases[0].acting={en:'The eyes glance right.',zh:'眼睛朝右斜瞟。'}
  reply.phrases[0].accent={en:'Both arms lift.',zh:'双臂抬起。'}
  reply.displayPrompt.non_diegetic_music='钢琴声。'
  reply.modelPrompt.non_diegetic_music='Piano music.'
  const changed=readDance(note,reply)
  assert.match(changed.modelPrompt,/0–1.5s:/)
  assert.match(readDance(animation(original.displayPrompt,'重新设计节奏'),reply).modelPrompt,/0–2s:/)
  assert.match(readDance(animation(original.displayPrompt,'动作太单一，重新编舞'),reply).modelPrompt,/0–2s:/)
  const reconcile=(intent,owner='owner')=>workflow.reconcilePerformance(intent,changed,owner)
  assert.equal(reconcile(note.intent,'other'),changed)
  assert.equal(reconcile({...note.intent,references:[{key:'first_frame',sourceId:'different'}]}),changed)
  assert.equal(reconcile({...note.intent,requirements:'只改眼神和双臂'}),changed)
  const locked=reconcile(note.intent)
  assert.equal(locked.modelPrompt,original.modelPrompt.replace('The eyes narrow.','The eyes glance right.'))
  assert.equal(locked.displayPrompt,original.displayPrompt.replace('眼睛眯起。','眼睛朝右斜瞟。'))
  const options={mode:'first_last',durationSeconds:4,prompt:locked.displayPrompt}
  workflow.rememberDraft({...options,modelText:locked.modelPrompt})
  const generated=await workflow.compileForGeneration(options)
  assert.equal(generated.modelText,locked.modelPrompt)
})

test('a numbered eye note changes one cue even if the writer rearranges the whole shot',()=>{
  const first=animation(), original=readDance(first,danceReply())
  workflow.reconcilePerformance(first.intent,original,'eye-phrase')
  const note=animation(original.displayPrompt,'只改第二段的眼神，朝画面右侧瞟一眼。')
  const reply=danceReply()
  reply.phrases[0].acting={en:'The eyes close.',zh:'双眼闭上。'}
  reply.phrases[1].acting={en:'Eyes glance right.',zh:'眼睛向右瞟。'}
  reply.phrases[1].accent={en:'The shoulders drop.',zh:'双肩下沉。'}
  reply.modelPrompt.non_diegetic_music='A quiet piano.'
  reply.displayPrompt.non_diegetic_music='轻柔钢琴声。'
  const changed=readDance(note,reply)
  const patch=(intent=note.intent,draft=changed)=>workflow.reconcilePerformance(intent,draft,'eye-phrase')
  assert.ok(workflow.facialRevision(note.intent.requirements))
  assert.ok(!workflow.facialRevision('只改第二段的眼神和肩膀'))
  assert.ok(!workflow.facialRevision('只改第二拍的眼神'))
  const locked=patch()
  assert.equal(locked.modelPrompt,original.modelPrompt.replace('The eyes relax.','Eyes glance right.'))
  assert.equal(locked.displayPrompt,original.displayPrompt.replace('眼睛放松。','眼睛向右瞟。'))
  assert.equal(locked.actingCues[0].zh,original.actingCues[0].zh)
  assert.equal(workflow.retakePlan(locked),undefined)
  assert.ok(patch({...note.intent,references:[]}).scopeError)
  assert.ok(patch({...note.intent,requirements:'只改第3段的表情'}).scopeError)
  assert.ok(patch({...note.intent,durationSeconds:5}).scopeError)
  assert.ok(patch(note.intent,{...changed,actingCues:[]}).scopeError)
})

test('a local gaze edit preserves an old head tilt and works again on the inserted cue',()=>{
  const first=animation(), reply=danceReply()
  reply.phrases[1].acting={en:'The head tilts slightly.',zh:'头微微侧倾。'}
  const original=readDance(first,reply)
  workflow.reconcilePerformance(first.intent,original,'head-tilt')
  const apply=(draft,en,zh)=>{
    const note=animation(draft.displayPrompt,'只改第2段的眼神，让视线看向右方。')
    reply.phrases[1].acting={en,zh}
    return workflow.reconcilePerformance(note.intent,readDance(note,reply),'head-tilt')
  }
  const one=apply(original,'Eyes glance right.','眼睛向右瞟。')
  assert.ok(one.modelPrompt.includes('The head tilts slightly.'))
  assert.ok(one.displayPrompt.includes('头微微侧倾。'))
  const two=apply(one,'The eyes narrow.','双眼眯起。')
  assert.equal(two.modelPrompt,one.modelPrompt.replace('Eyes glance right.','The eyes narrow.'))
  assert.equal(two.displayPrompt,one.displayPrompt.replace('眼睛向右瞟。','双眼眯起。'))
})

test('a single numbered accent preserves the other beats, expressions, timing and music',()=>{
  const first=animation('4秒12拍街舞斗舞')
  const ranges=['0–1.333','1.333–2.667','2.667–4']
  function take(change){
    return {durationSeconds:4,h3Mode:'first_last',actingCues:ranges.map(range=>({range,en:'Smile.',zh:'笑。'})),
      ...Object.fromEntries([['displayPrompt',false],['modelPrompt',true]].map(([field,en])=>{
        const body=ranges.map((time,i)=>time+(en?'s: ':'秒：')+Array.from({length:4},(_,j)=>{
          const n=4*i+j+1
          const label=en?'('+n+') ':'（'+n+'）'
          return label+(change && (n===11 || n===6)?(en?'Roll the shoulder.':'滚肩。'):(en?'Bounce.':'回弹。'))
        }).join(' ')+(en?' Smile.':'笑。')).join(' ')
        return [field,(en?'12-count Hip-hop. ':'【画面与动作】12拍街舞。')+body+'\n'+(change?'rock':'funk')]
      }))}
  }
  const previous=workflow.reconcilePerformance(first.intent,take(false),'count')
  const order='只改第11拍，加重这一拍的滚肩，其他动作和表情不变。'
  const edit=animation(previous.displayPrompt,order)
  assert.match(edit.compiled.userText,/numbered beat edit/)
  assert.match(edit.compiled.userText,/phrase ends in order: 1.333, 2.667, 4/)
  assert.doesNotMatch(edit.compiled.userText,/Fit 1 counts/)
  assert.equal(workflow.beatRevision('仅调整第十一拍，滚肩'),11)
  assert.equal(workflow.beatRevision('只改第3拍和第5拍'),0)
  assert.equal(workflow.beatRevision('只改第2段'),0)
  const patch=(draft,owner='count')=>workflow.reconcilePerformance(edit.intent,draft,owner)
  const result=patch(take(true))
  assert.equal(result.modelPrompt,previous.modelPrompt.replace('(11) Bounce.','(11) Roll the shoulder.'))
  assert.equal(result.displayPrompt,previous.displayPrompt.replace('（11）回弹。','（11）滚肩。'))
  assert.equal(workflow.retakePlan(result).beat,11)
  assert.equal(workflow.retakePlan(result).phrase,3)
  const local={...edit.intent,requirements:'只改第3段，滚肩更有力。\n只改目标动作的描述，开头同步消除冲突，整段连续生成。'}
  const close=animation(previous.displayPrompt,'只改第3段，最后一拍更早收住，之前的节奏不变。\n只改目标动作的描述，开头同步消除冲突，整段连续生成。')
  assert.match(close.compiled.userText,/phrase ends in order: 1.333, 2.667, 4/)
  assert.match(close.compiled.userText,/count number in its original phrase/)
  assert.doesNotMatch(close.compiled.userText,/Fit 1 counts/)
  const last=workflow.reconcilePerformance(local,take(true),'count')
  assert.equal(workflow.retakePlan(last)?.beat,11)
  assert.equal(last.modelPrompt,result.modelPrompt)
  const old=take(false),newer=take(true)
  old.modelPrompt=old.modelPrompt.replace('funk','overall_soundscape: funk')
  newer.modelPrompt=newer.modelPrompt.replace('rock','overall_soundscape: rock')
  workflow.reconcilePerformance(first.intent,old,'scale')
  for(const size of ['收小','放大']){
    const scaled=animation(old.displayPrompt,'只改整体动作幅度，'+size+'。保留原动作顺序和节奏。保留原有节奏、先后顺序和镜头，表情不变。\n原片轮廓中心相对开场的主要偏移（全片进度，画面方位）：27%偏左、55%偏右。')
    assert.match(scaled.compiled.userText,/Rescale the whole performance/)
    assert.match(scaled.compiled.userText,/row 1 near 1.08s: screen left then row 2 near 2.2s: screen right/)
    assert.doesNotMatch(scaled.compiled.userText,/For an eyes-only edit/)
    const apply=draft=>workflow.reconcilePerformance(scaled.intent,draft,'scale')
    const full=apply(newer)
    assert.match(full.modelPrompt,/overall_soundscape: funk/)
    assert.equal(workflow.retakePlan(full).amplitude,size==='收小'?'smaller':'larger')
    assert.ok(apply({...newer,modelPrompt:newer.modelPrompt.replace('(11)','')}).scopeError)
    assert.ok(apply({...newer,actingCues:newer.actingCues.slice(1)}).scopeError)
  }
  assert.ok(patch(take(true),'other').scopeError)
  for(const bad of ['(12)','', '(8)']) {
    const draft=take(true)
    draft.modelPrompt=draft.modelPrompt.replace('(11)',bad)
    assert.ok(patch(draft).scopeError)
  }
  assert.ok(patch(take(false)).scopeError)
})

test('local dance changes keep both languages, adjacent phrases, cues and soundtrack tied to the same source',()=>{
  const first=animation(), reply=danceReply()
  const middle=structuredClone(reply.phrases[0])
  middle.endSeconds=2.5
  reply.phrases.splice(1,0,middle)
  const original=readDance(first,reply)
  workflow.reconcilePerformance(first.intent,original,'director')
  const note=animation(original.displayPrompt,'只改第二段，右肘变成左肘，其他段落不动。')
  const replacement=structuredClone(reply)
  for(const row of replacement.phrases){
    row.accent={en:'The left elbow snaps up.',zh:'左肘猛地抬起。'}
    row.acting={en:'The head tips back.',zh:'头部后仰。'}
  }
  replacement.displayPrompt.non_diegetic_music='钢琴声。'
  replacement.modelPrompt.non_diegetic_music='Piano music.'
  const changed=readDance(note,replacement)
  const patch=(extra={},owner='director')=>workflow.reconcilePerformance({...note.intent,...extra},changed,owner)
  assert.equal(patch({},'other'),changed)
  assert.equal(patch({durationSeconds:3}),changed)
  assert.equal(patch({references:[{key:'first_frame',sourceId:'different'}]}),changed)
  for(const text of ['只改第二拍','只改第二段和第三段','只改第二段，缩短时长','只改第二段，音乐换一下','第2段之后全部重编']){
    assert.equal(workflow.phraseRevision(text),-1,text)
  }
  const result=patch({prompt:original.displayPrompt+'\n上一稿被退回的原因：翻译错误。这次必须改正。'})
  assert.equal(workflow.retakePlan(changed),undefined)
  assert.equal(workflow.retakePlan(result)?.previous,original)
  assert.equal(workflow.retakePlan(result)?.revision,result)
  assert.equal(workflow.retakePlan(result)?.phrase,2)
  for(const k of ['modelPrompt','displayPrompt']){
    const head=t=>t.slice(0,t.indexOf('1.5–2.5')),tail=t=>t.slice(t.indexOf('2.5–4'))
    assert.equal(head(result[k]),head(original[k]))
    assert.equal(tail(result[k]),tail(original[k]))
    assert.equal(result[k].slice(head(result[k]).length,-tail(result[k]).length),changed[k].slice(head(changed[k]).length,-tail(changed[k]).length))
  }
  assert.deepEqual(result.actingCues,[original.actingCues[0],changed.actingCues[1],original.actingCues[2]])
  assert.equal(original.actingCues[1].zh,'眼睛眯起。')
})

test('dance staging keeps the movement distinct from idle and from a scoped edit',()=>{
  const directions=prompt=>animation(prompt).compiled.userText
  for(const style of ['breaking','hiphop','poping']) {
    const dance=directions('做一段4秒12拍的'+style+'舞蹈，循环。')
    assert.ok(dance.includes(style==='poping'?'Popping':style))
    assert.match(dance,/Could a practitioner identify the style/)
    assert.match(dance,/A phrase can span multiple counts/)
    assert.doesNotMatch(dance,/low crossing steps|TWO acting entries|one visible ripple|two complementary social dance steps|ambient game idle/)
  }
  assert.doesNotMatch(directions('听hiphop的待机动画'),/Design an authentic phrase/)
  for(const prompt of ['4秒Popping配合滑步移动','4秒popping和breaking组合','4秒Popping加抬膝','Popping with travelling footwork']){
    assert.doesNotMatch(directions(prompt),/stationary Popping solo|keep all actions above the waist/,prompt)
  }
  assert.doesNotMatch(directions('街舞造型的角色听着音乐待机'),/low crossing steps|TWO acting entries/)
  assert.doesNotMatch(animation(readDance(animation(),danceReply()).displayPrompt,'只改第一段，抬手').compiled.userText,/TWO acting entries/)
})

for(const feedback of ['只改眼神，在最强的停顿时朝右侧斜瞟，显得更拽，其他动作和节奏都保留。直接生成。','只改第一段，头朝右侧斜瞟，手臂打开，其他段落不变。直接生成。']){
test('a direct generation sends the timed page draft even if the planner paraphrases '+feedback,async()=>{
  const {probe}=await import('../helpers/xiaotao-route-probe.mjs')
  const {displayPrompt:prompt,modelPrompt}=readDance(animation(),danceReply())
  const task={surface:'video',mode:'first_last',baseRequest:'做一段机械舞',outputs:[{id:'video',name:'dance.mp4'}]}
  const p=await probe({page:'video',task,prompt,genType:'first_last',frame:{width:384,height:384},visionVideo:true,
    plans:[{action:'media',operation:{action:'generate_video',target:'video',prompt:'改成眼睛斜瞟的机械舞'}}]})
  p.root.NovaFlowAiSequenceMiniMaxH3PromptWorkflow=workflow
  workflow.rememberDraft({mode:'first_last',prompt,modelText:modelPrompt,durationSeconds:4})
  let captured
  const capture=p.root.NovaFlowMediaAgent.captureH3TextDraft
  p.root.NovaFlowMediaAgent.captureH3TextDraft=req=>{captured=req;return capture(req)}
  await p.say(feedback)
  assert.equal(captured?.sourcePrompt,prompt)
  assert.equal(captured.includeReferenceImages,true)
  assert.match(captured.requirements,/朝右侧斜瞟/)
})
}

test('a short listening brief leaves the choice of lead and phrasing to the visible character',()=>{
  const brief='做一个2秒循环待机动画，听音乐，身体有点律动。'
  const direction=animation(brief,'',2).compiled.userText
  assert.match(direction,/ambient game idle/)
  assert.match(direction,/visible expression or bearing/)
  for (const cue of ['只点一次头','脚尖点地','四拍','慢慢听歌','闭眼']) {
    assert.doesNotMatch(animation(brief+cue,'',2).compiled.userText,/ambient game idle/)
  }
})

test('halving one phrase retains the approved acting, removes a repeated suffix and preserves neighbouring text',()=>{
  const first=animation(),original=readDance(first,danceReply())
  workflow.reconcilePerformance(first.intent,original,'idle')
  const note=animation(original.displayPrompt,'只改第一段，把律动幅度收小一半，节奏、表情和其他部分不变。')
  assert.match(note.compiled.userText,/half its former distance/)
  const reply=danceReply(),row=reply.phrases[0]
  row.acting.en='The eyes squint.'
  row.movement={en:'The dancer pivots half as far. The right elbow snaps up. The eyes squint.',zh:'舞者转动一半。右肘猛地抬起。眼睛眯起。'}
  reply.phrases[1].acting={en:'The eyes close.',zh:'双眼闭上。'}
  const changed=readDance(note,reply)
  const patch=workflow.reconcilePerformance(note.intent,changed,'idle')
  assert.deepEqual(patch.actingCues,original.actingCues)
  assert.equal(patch.modelPrompt,original.modelPrompt.replace(danceReply().phrases[0].movement.en,'The dancer pivots half as far.'))
  assert.equal(patch.displayPrompt,original.displayPrompt.replace(danceReply().phrases[0].movement.zh,'舞者转动一半。'))
  const vague=readDance(note,danceReply())
  assert.match(vague.modelPrompt,/0–1.5s: Use half the original range of motion\./)
  assert.match(vague.displayPrompt,/0–1.5秒：动作幅度减半。/)
  assert.doesNotMatch(vague.modelPrompt,/1.5–4s: Use half/)
  for (const specific of ['只改第一段，手臂幅度减半。','只改第一段，幅度不要减半。']) {
    const other=animation(original.displayPrompt,specific)
    assert.doesNotMatch(readDance(other,danceReply()).modelPrompt,/Use half the original range/)
  }
  row.acting={zh:'',en:''}
  const missing=readDance(note,reply)
  assert.ok(workflow.reconcilePerformance(note.intent,missing,'idle').scopeError)
})

test('a local accent in a listening performance is judged in context rather than vetoed by a keyword',()=>{
  const reply=danceReply()
  reply.phrases[0].accent={en:'The head reaches its lowest point with a sharp stop.',zh:'头部到达最低点并突然停止。'}
  const brief='听着音乐有点律动，做个待机'
  assert.ok(readDance(animation(brief),reply))
  assert.ok(readDance(animation(brief+'，要求卡点急停'),reply))
  assert.ok(readDance(animation(brief+'\n上一稿被退回的原因：动作重复。这次必须改正。'),reply))
})

test('a complaint about repeated dips changes the motion path while an eyes-only correction keeps it',()=>{
  const source='【画面与动作】听着节拍，肩膀轻微律动。0–1秒：身体下沉。1–2秒：双肩抬起。'
  const feedback='没有之前那种松弛感。有个性的待机的感觉了。全是下压动作'
  const note=animation(source,feedback,2)
  assert.equal(note.intent.requirements,feedback)
  assert.match(note.compiled.userText,/Recast the listening habit/)
  assert.doesNotMatch(note.compiled.userText,/全是下压动作/)
  assert.match(note.compiled.userText,/轻松连贯的听歌律动/)
  const explicit=animation(source,'我要全是下压动作，不能太僵。',2).compiled.userText
  assert.match(explicit,/我要全是下压动作/)
  assert.doesNotMatch(explicit,/Recast the listening habit/)
  assert.doesNotMatch(animation(source,'只改眼神，虽然全是下压动作也先保留。',2).compiled.userText,/Recast the listening habit/)
})

test('a character review needs distinct visible samples before suggesting an edit',async()=>{
  await import('../../renderer/xiaotao-intent-reader.js')
  const reader=globalThis.FoartXiaotaoIntent
  const report={message:'请判断角色表演',surface:'video',names:['首稿'],last:{surface:'video',request:'听音乐待机',motion:'平均色差 1%'},videoSamples:12}
  const question=reader.buildRatingQuestion(report)
  assert.match(question,/"seen"/)
  assert.match(question,/不能用像素色差评价姿态/)
  const read=(verdict,seen=[[1,'侧身站立'],[7,'身体略向前倾']])=>reader.readRating(JSON.stringify({works:[{
    seen,verdict,canEdit:true,diagnosis:'中段倾斜抢眼',next:'把前倾幅度收小，保留站姿。',check:'对比倾斜角度',ratings:Array.from({length:4},()=>[4,'倾斜角度清晰'])
  }]}),report).items[0]
  assert.equal(read('keep').canEdit,false)
  assert.equal(read('revise').canEdit,true)
  report.diagnostic=true
  report.last.motion='对照取样 #4（高25、宽24格），与#1轮廓接近 和 #8（高24、宽25格），这两格前景轮廓差别最大。'
  assert.match(reader.buildRatingQuestion(report),/必须包括取样 #4 和 #8/)
  assert.equal(read('revise').canEdit,false)
  assert.equal(read('revise',[[4,'侧身站立'],[8,'身体略向前倾']]).canEdit,true)
  report.message='只看表情'
  assert.equal(read('revise').canEdit,true)
  report.diagnostic=false
  for(const item of [read('uncertain'),read('revise',[[1,'身体站立'],[3,'重心变化0.3%']]),read('revise',[[2,'角色站立'],[2,'角色俯身']]),read('revise',[[1,'侧身站立'],[13,'角色转身']])]) {
    assert.equal(item.performance.verdict,'uncertain')
    assert.equal(item.canEdit,false)
    assert.equal(item.score,null)
  }
})

test('open character studies stay off the bilingual camera track and keep expression editable',()=>{
  const take=animation('做一段4秒12拍Breaking舞蹈，循环。')
  const schema=xiaotaoVideoResponseFormat('first_last',take.compiled.timedPerformance,take.compiled.characterStudy).schema
  assert.ok(schema.required.includes('study'))
  assert.deepEqual(schema.properties.phrases.items.required,['endBeat','action','acting'])
  assert.match(take.compiled.userText,/six-step is floor footwork/)
  assert.doesNotMatch(take.compiled.userText,/local contraction and release|muscle hits|party rock|first second on mute/)
  assert.match(animation('做一段4秒12拍Popping').compiled.userText,/precision Robot dance.*electric hits.*sliding and hinged parts.*pass motion to a different joint/)
  assert.match(animation('做一段4秒12拍hiphop').compiled.userText,/head-nodding bounce.*pelvis catch the downbeat.*shoulders swing a fraction late/)
  const listen=animation('两秒听音乐待机','',2)
  assert.ok(listen.compiled.characterStudy)
  assert.doesNotMatch(listen.compiled.userText,/six-step|contraction|bounce or rock|muscle hits|party rock|first second on mute/)
  const line=(en,zh)=>({en,zh})
  const pair={
    study:{portrait:'角色观察',mechanics:'动作定义',silhouette:'表演设计'},
    style:line('3D CG','三维动画'),silhouette:line('',''),
    performance:line('The dancer performs a breaking toprock.','舞者表演站立步。'),
    phrases:danceReply().phrases.map(({movement,acting},i)=>({endBeat:i?12:5,action:movement,acting})),
    overall_soundscape:line('Fabric rustles.','布料摩擦声。'),
    non_diegetic_music:line('A funk beat.','放克节拍。')
  }
  const draft=readDance(take,pair)
  assert.doesNotMatch(JSON.stringify(draft),/角色观察|动作定义|表演设计/)
  const battle=structuredClone(pair)
  battle.performance=line('The dancer breaks with competitive fire.','舞者斗志昂扬地跳着霹雳舞。')
  battle.silhouette=line('A solid green background.','纯绿色背景。')
  battle.non_diegetic_music=line('A sea of drums.','密集鼓点。')
  const accepted=readDance(take,battle)
  assert.match(accepted.modelPrompt,/competitive fire/)
  assert.ok(!Object.hasOwn(accepted,'danceScene'))
  const spring=structuredClone(battle)
  spring.phrases[1].action.en+=' The dancer is ready to fire again.'
  spring.phrases[1].action.zh+=' 舞者蓄势待发。'
  assert.match(readDance(take,spring).modelPrompt,/ready to fire again/)
  spring.silhouette=line('A fire behind the dancer.','舞者身后有火。')
  assert.throws(()=>readDance(take,spring),/水、烟、火或云/)
  spring.silhouette=battle.silhouette
  spring.phrases[1].action.zh+=' 身后还有火焰。'
  assert.throws(()=>readDance(take,spring),/水、烟、火或云/)
  for(const prop of ['fire','water']){
    const scene=structuredClone(battle)
    scene.silhouette.en='A pool of '+prop+' behind the dancer.'
    assert.throws(()=>readDance(take,scene),/水、烟、火或云/)
    scene.silhouette.en=prop==='fire'?'The fire flickers.':'The water ripples.'
    assert.ok(readDance(take,scene))
    const action=structuredClone(battle)
    action.phrases[0].action.en+=' The dancer steps over the '+prop+'.'
    assert.throws(()=>readDance(take,action),/水、烟、火或云/)
  }
  assert.match(draft.displayPrompt,/12拍/)
  assert.equal(draft.actingCues.length,2)
  assert.match(draft.modelPrompt,/0–1\.667s:.*1\.667–4s:/)
  assert.match(draft.displayPrompt,/0–1\.667秒：.*1\.667–4秒：/)
  for(const endBeat of [0,2.5,12,13]){
    const invalid=structuredClone(pair)
    invalid.phrases[0].endBeat=endBeat
    assert.throws(()=>readDance(take,invalid))
  }
  assert.throws(()=>readDance(take,{...pair,study:{...pair.study,extra:'skip'}}))
  assert.throws(()=>readDance(take,{...pair,phrases:pair.phrases.map(row=>({...row,accent:line('','')}))}))
  const edit=animation(draft.displayPrompt,'只改第一段眼神')
  assert.equal(edit.compiled.characterStudy,false)
  assert.match(edit.compiled.userText,/phrase ends in order: 1.667, 4/)
  assert.ok(!xiaotaoVideoResponseFormat('first_last',true,false).schema.properties.study)
})

test('the listening track carries actual support without forcing additional gestures',()=>{
  const shot=animation('两秒听音乐待机','',2)
  const format=xiaotaoVideoResponseFormat('first_last',true,shot.compiled.characterStudy).schema
  assert.ok(format.required.includes('support'))
  assert.ok(!format.required.includes('silhouette'))
  assert.deepEqual(format.properties.phrases.items.required,['endSeconds','action','acting'])
  const line=(en='',zh='')=>({en,zh})
  const pair={
    study:{portrait:'沉着',mechanics:'静态承重',silhouette:'动作意图'},
    style:line('3D CG','三维动画'),
    support:line('Both forepaws stay on the ledge.','两只前爪始终搭在窗沿。'),
    performance:line('The cat listens quietly.','猫安静地听。'),
    phrases:[{endSeconds:2,action:line('One ear turns slightly and relaxes.','一只耳朵微转后放松。'),acting:line()}],
    overall_soundscape:line('Room tone.','室内环境声。'),
    non_diegetic_music:line('Quiet jazz.','轻柔爵士。')
  }
  const draft=readDance(shot,pair)
  assert.match(draft.modelPrompt,/\[Shot 1\] From Picture 1, the cat listens quietly\./)
  assert.match(draft.displayPrompt,/两只前爪始终搭在窗沿。.*0–2秒：一只耳朵微转后放松[。，]/)
  assert.match(draft.modelPrompt,/Both forepaws stay on the ledge.*0–2s: One ear turns slightly and relaxes/)
  assert.doesNotMatch(draft.displayPrompt,/动作意图|静态承重|双脚/)
  assert.throws(()=>readDance(shot,{...pair,silhouette:pair.support}))
})

test('a self-directed take develops a physical idea across the seam without imposing poses',()=>{
  const dance=animation('四秒十二拍Breaking舞蹈，循环')
  assert.equal(dance.compiled.characterStudy,'dance')
  const draft=take=>xiaotaoVideoResponseFormat('first_last',true,take.compiled.characterStudy).schema.properties
  assert.match(dance.compiled.userText,/last phrase deserves a dance idea/)
  assert.match(dance.compiled.userText,/strongest readable pose/)
  assert.match(draft(dance).performance.properties.en.description,/entire combination/)
  assert.doesNotMatch(draft(dance).performance.properties.en.description,/chicken|six-step|toprock/i)
  const idle=animation('听音乐的两秒循环待机','',2)
  assert.equal(idle.compiled.characterStudy,'listen')
  assert.match(idle.compiled.userText,/delayed response/)
  assert.match(draft(idle).phrases.items.properties.action.properties.en.description,/rhythmic contrast/)
  assert.doesNotMatch(idle.compiled.userText,/last phrase deserves|Toprock|head bob|shoulder roll/i)
})

test('explicit floorwork needs support in the action, not just a title or soundtrack',()=>{
  const take=animation('做一段4秒12拍的Breaking地板舞，跳出街舞律动，循环。')
  assert.equal(take.compiled.characterStudy,'floor')
  for(const request of ['4秒12拍Breaking不要地板舞','4秒12拍Breaking without floorwork','4秒12拍Toprock']){
    const shot=animation(request)
    assert.match(shot.compiled.userText,/Toprock is upright/)
    assert.doesNotMatch(shot.compiled.userText,/moving floorwork|BREAKING FLOORWORK/)
  }
  assert.match(take.compiled.userText,/BREAKING FLOORWORK/)
  for(const style of ['Breaking','Breaking，不要地板舞','Breaking without floorwork','Toprock','Popping']){
    assert.equal(animation('4秒12拍'+style+'舞蹈，循环').compiled.characterStudy,'dance')
  }
  const schema=xiaotaoVideoResponseFormat('first_last',true,take.compiled.characterStudy).schema
  assert.deepEqual(schema.properties.phrases.items.required,['endBeat','action','acting'])
  const line=(en='',zh='')=>({en,zh})
  const standing=line('Feet stamp on the floor, shoulders rock back on each beat.','双脚踏地，双肩跟随重拍后摇。')
  const low=line('One palm plants as hips swing low, legs sweep out, then spring up.','单掌撑地，髋部低位摆动，双腿向外扫过借力弹起。')
  const pair=action=>({
    study:{portrait:'沉着',mechanics:'手掌撑地',silhouette:'横向展开'},
    style:line('3D CG','三维动画'),silhouette:line(),
    performance:line('A breaking solo with a hand plant and a leg sweep.','地板舞，单掌撑地扫腿。'),
    phrases:[{endBeat:4,action:standing,acting:line()},{endBeat:12,action,acting:line()}],
    overall_soundscape:line('Palm hits floor.','手掌拍地声。'),non_diegetic_music:line('Funk.','放克节拍。')
  })
  const shuffle=line('Sweep the foot out. Shift into a wide stance and lift the chest.','脚向外扫过，换成宽站姿，挺起胸口。')
  const upright=pair(shuffle)
  upright.phrases[0].action=shuffle
  assert.throws(()=>readDance(take,upright),/地板舞/)
  const explicitTempo=animation('4秒12拍Breaking地板舞，配90 BPM音乐')
  assert.doesNotMatch(explicitTempo.compiled.userText,/180 BPM/)
  assert.match(readDance(take,pair(low)).modelPrompt,/legs sweep/)
  for(const action of [standing,line(low.en,standing.zh),line(standing.en,low.zh)]){
    assert.throws(()=>readDance(take,pair(action)))
  }
  assert.ok(readDance(animation('做一段4秒12拍Breaking舞蹈，循环。'),pair(standing)))
})

test('review observations are evidence, never extra requested actions',()=>{
  const prior=readDance(animation(),danceReply()).displayPrompt
  const report='\n上一次成片未达到要求。根据以下审片观察换一种可见的动作描述，只落实原修改目标。观察仅作参考：'+JSON.stringify('眼睑持续闭合，并非转瞬“眨眼”。没有挥手。')
  const check=goal=>readDance(animation(prior,'只改第1段，'+goal+report+'\n仅改表情和视线，沿用原肢体动作。\n只改目标动作的描述，开头同步消除冲突，整段连续生成。'),danceReply())
  assert.doesNotThrow(()=>check('眼睛眯起。'))
  assert.throws(()=>check('眨眼。'),/用户点名的动作没有写进去：眨眼，/)
})
