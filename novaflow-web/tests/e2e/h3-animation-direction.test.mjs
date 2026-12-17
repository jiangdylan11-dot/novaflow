import test from 'node:test'
import assert from 'node:assert/strict'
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
