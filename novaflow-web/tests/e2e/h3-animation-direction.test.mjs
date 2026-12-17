import test from 'node:test'
import assert from 'node:assert/strict'
import {canonicalizeXiaotaoV3VideoIntent,holdFraming} from '../../packages/shared/src/xiaotao-video-framework-v3.mjs'
import '../../renderer/h3-prompt-format.js'
import '../../renderer/ai-sequence-minimax-h3-prompt.workflow.js'

const workflow=globalThis.NovaFlowAiSequenceMiniMaxH3PromptWorkflow
function plan(prompt,requirements='',durationSeconds=4) {
  const request={mode:'video-rewrite',requestId:'animation-616',h3Mode:'text_video',durationSeconds,prompt,requirements,references:[]}
  return canonicalizeXiaotaoV3VideoIntent(request).compiled
}
test('short briefs receive character acting and an explicit pulse without forcing an action on idle clips',()=>{
  const dance=plan('白鸡街舞，八拍，循环')
  assert.match(dance.userText,/8 counts into 4 seconds.*0.5 seconds/)
  assert.match(dance.systemText,/Each contact launches the next move/)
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
  assert.match(userText,/exactly 12 numbered dance accents/)
  assert.match(userText,/Redistribute the existing moves/)
  assert.match(userText,/gaze anticipate/)
  assert.match(userText,/overshoot and settle/)
  assert.doesNotMatch(userText,/Fit 8 counts|Preserve other beats and timings verbatim/)
  assert.match(plan(source,'改成十二拍，不要8拍').userText,/Fit 12 counts/)
  assert.match(plan(source,'只改第三至五拍').userText,/Fit 8 counts/)
  assert.match(plan(source,'第十二拍的表情').userText,/Fit 8 counts/)
  assert.doesNotMatch(plan('一只猫眨眼').userText,/dance accents|gaze anticipate/)
})

test('music idle directs a grounded pulse unless the brief specifies movement or timing',()=>{
  const groove=plan('做个2秒的待机动画，让鸡有点律动听音乐的感觉','',2)
  assert.match(groove.userText,/a steady pulse that fits 2 seconds/)
  assert.match(groove.userText,/second part answer off the beat/)
  assert.match(groove.userText,/characteristic way/)
  assert.doesNotMatch(groove.userText,/nods twice/)
  assert.doesNotMatch(groove.userText,/numbered dance accents|supplied frame defines/)
  assert.doesNotMatch(plan('听音乐待机，只眨眼，头部不动','',2).userText,/characteristic way|a steady pulse/)
  assert.doesNotMatch(plan('听音乐待机，90 BPM','',2).userText,/a steady pulse/)
  assert.doesNotMatch(plan('待机听音乐，四拍','',2).userText,/a steady pulse/)
  assert.doesNotMatch(plan('角色安静待机','',2).userText,/characteristic way|a steady pulse/)
  assert.doesNotMatch(plan('音乐按钮待机律动','',2).userText,/characteristic way|a steady pulse/)
  assert.match(plan('角色起跳落地').userText,/support taking weight/)
  const edit=plan('【画面与动作】鸡听音乐待机，两次点头','再拽一点，只改眼神',2)
  assert.match(edit.userText,/eyes-only edit/)
  assert.doesNotMatch(edit.userText,/characteristic way|a steady pulse/)
})

test('weak acting feedback changes musical idle staging and respects a local eye edit',()=>{
  const prior='【画面与动作】鸡站在原地连续点头，跟着律动。【背景音乐】嘻哈鼓点'
  const revised=plan(prior,'动画不生动，动作莫名其妙，反馈没什么用',2)
  assert.match(revised.userText,/Replace the unmotivated gesture/)
  assert.match(revised.userText,/rhythm apparent/)
  const acting=plan(prior,'动画不生动，动作莫名其妙。表情和细节表现很重要',2)
  assert.match(acting.userText,/keep the gaze anchored/)
  assert.match(acting.userText,/flexible one lags/)
  assert.match(acting.userText,/second part answer off the beat/)
  assert.doesNotMatch(plan(prior,'动作不变，只改细节',2).userText,/second part answer off the beat|gaze direction/)
  const frozen=plan(prior,'表情不变，只改羽毛跟随细节',2)
  assert.match(frozen.userText,/flexible one lags/)
  assert.doesNotMatch(frozen.userText,/eyes-only edit|gaze anchored/)
  const eyes=plan(prior,'表情不生动，只改眼神，保持其他动作',2)
  assert.match(eyes.userText,/eyes-only edit/)
  assert.doesNotMatch(eyes.userText,/second part answer off the beat|Replace the unmotivated/)
  assert.doesNotMatch(plan('【画面与动作】溪水流淌','效果不自然').userText,/rhythm apparent/)
})

test('character, surroundings and current request control the choreography',()=>{
  const source='【画面与动作】绿幕上的鸡膝盖弹动，头部随节奏点头。【背景音乐】嘻哈鼓点'
  const change=plan(source,'动作要丰富。一直上下蹲，一点街舞节奏都没，动作设计完全不合理。',2)
  assert.match(change.systemText,/physical and social setting/)
  assert.match(change.userText,/Replace the failed repeated movement/)
  assert.match(change.userText,/opposite shoulder rolls forward/)
  assert.doesNotMatch(change.userText,/Preserve other beats|knee spring/)
  const seat=plan('性格拘谨的小鸡坐在图书馆，双翼端着热茶，听嘻哈节拍。待机律动','',2)
  assert.match(seat.userText,/occupied limbs/)
  assert.doesNotMatch(seat.userText,/sweep across the chest|heel pivot/)
  for(const cue of ['街舞鸡安静待机','原地听音乐待机，不要街舞','街舞服装，坐着待机']){
    assert.doesNotMatch(plan(cue,'',2).userText,/heel pivot|chest hit/)
  }
  assert.doesNotMatch(plan(source,'保留原动作，只改眼神，背景仍是街舞舞台',2).userText,/heel pivot|chest hit/)
})

test('a short polish request keeps the signature move and creates one contrasting answer',()=>{
  const prior='【画面与动作】鸡站在绿幕上，肩向前滚，左翼横扫胸前，头随节拍转动。【背景音乐】嘻哈鼓点'
  const refine=plan(prior,'那就继续优化',2)
  assert.match(refine.userText,/recognizable signature move/)
  assert.match(refine.userText,/one decisive accent/)
  assert.match(refine.userText,/smaller offbeat answer/)
  assert.doesNotMatch(refine.userText,/Replace the failed repeated movement/)
  for(const request of ['只改眼神，其它保持','动作不变，优化音乐','保留动作，继续优化背景细节']){
    assert.doesNotMatch(plan(prior,request,2).userText,/one decisive accent/)
  }
  assert.doesNotMatch(plan('【画面与动作】人坐在窗前喝水。【背景音乐】嘻哈音乐','那就继续优化',2).userText,/one decisive accent/)
  const seat=plan('坐在椅子上双手端杯子，听街舞音乐，待机律动','',2)
  assert.match(seat.userText,/occupied limbs/)
  assert.doesNotMatch(seat.userText,/sideways shoulder roll|single shoulder tick/)
})
