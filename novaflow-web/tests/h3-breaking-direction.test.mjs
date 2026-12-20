import test from 'node:test';
import assert from 'node:assert/strict';
import {breakingDirection} from '../packages/shared/src/xiaotao-breaking-direction.mjs';
import {canonicalizeXiaotaoV3VideoIntent as plan} from '../packages/shared/src/xiaotao-video-framework-v3.mjs';

const source='4秒12拍的Breaking斗舞循环动画';
const catalog=[
  ['托马斯全旋','Flare','straddle in FRONT'],
  ['空中托马斯','Airflare','airborne turn'],
  ['头转','Headspin','fixed crown'],
  ['背转','Backspin','same patch of upper back'],
  ['风车','Windmill','roll across the upper back'],
  ['侧风车','Halo','side and crown'],
  ['1990','1990','one planted palm'],
  ['2000','2000','stacked hands'],
  ['宝贝定格','Baby Freeze','side of the head form a low base'],
  ['空中宝贝定格','Airbaby','knee on the loaded upper arm'],
  ['空椅','Airchair','lower back'],
  ['肘定格','Elbow Freeze','grounded forearm'],
  ['拱背倒立','Hollowback','deep arch'],
  ['耐克定格','Nike Freeze','angled hook'],
  ['摇滚步','Toprock','torso upright'],
  ['印第安步','Indian Step','diagonally across'],
  ['交叉步','Cross Step','uncross'],
  ['六步','6-Step','six successive foot placements'],
  ['左右侧踢步','CCs','switch support'],
  ['刷步','Swipe','both feet airborne'],
  ['鲤鱼打挺','Kip-up','palms by the ears'],
];

test('each named technique supplies distinctive physical mechanics in both input languages',()=>{
  for (const [zh,en,feature] of catalog) {
    const cue=breakingDirection(source,'加个'+zh);
    assert.ok(cue.includes(feature),zh);
    assert.equal(cue,breakingDirection(source,'Add '+en),en);
    assert.equal(catalog.filter(([, ,key])=>cue.includes(key)).length,1,zh);
  }
});

test('distinguish closed and straddled circles without prescribing another trick',()=>{
  for (const skill of ['并腿全旋','并腿托马斯','托马斯全旋并腿版','托马斯双腿并拢','鞍马并腿全旋','马鞍式并腿全旋','Double leg circle','Virgin Flare','closed-leg flare','Flare with legs together']) {
    const cue = breakingDirection(source+'，'+skill);
    assert.match(cue,/Double leg circle:.*locked together from knees to ankles.*rear support.*front support.*original rear support/,skill);
    assert.doesNotMatch(cue,/Thomas Flare:|straddle|split legs/,skill);
  }
  for (const skill of ['分腿全旋','托马斯全旋','鞍马分腿全旋','Straddled circles']) {
    const cue = breakingDirection(source+'，'+skill);
    assert.match(cue,/Thomas Flare:.*straddle/,skill);
    assert.doesNotMatch(cue,/Double leg circle:/,skill);
  }
  const solo = source+'，托马斯全旋';
  assert.match(breakingDirection(solo+'，双腿并拢'),/Double leg circle:/);
  assert.match(breakingDirection(solo,'改成并腿版'),/Double leg circle:/);
  assert.match(breakingDirection(source+'，并腿全旋','换成分腿'),/Thomas Flare:/);
  assert.match(breakingDirection(source+'，并腿全旋接分腿全旋'),/Double leg circle:.*Thomas Flare:/);
  assert.match(breakingDirection(source+'，并腿全旋'),/successive short timed phrases.*in FRONT.*out BEHIND.*joined feet fly forward/);
  assert.doesNotMatch(breakingDirection(source+'，并腿全旋接分腿全旋'),/successive short timed phrases/);
  assert.match(breakingDirection(source+'，并腿全旋','转速太慢了'),/ankles touching.*rear support.*front support again/);
  assert.match(breakingDirection(source+'，并腿全旋','转速太慢了'),/Double leg circle:.*rotation window/);
  assert.doesNotMatch(breakingDirection(source+'，慢动作并腿全旋'),/Sweep both feet rapidly/);
  assert.equal(breakingDirection(source+'，头转','双腿并拢'),'');
  assert.equal(breakingDirection(solo,'不要并腿全旋'),'');
  assert.equal(breakingDirection('给马装上马鞍'),'');
  assert.equal(breakingDirection('体操运动员在鞍马上做并腿全旋'),'');
});

test('recover a double leg circle from a translated movement only when leg contact is explicit',()=>{
  const draft='【画面与动作】角色正在Breaking斗舞。';
  for (const description of [
    '让并拢的双腿完成双腿全旋的下一次快速扫转，再次换手回到前撑。',
    '他下沉进入双腿全旋：向后倒到髋部后方的双翅支撑上，双腿并拢伸直向前踢出。',
  ]) {
    const prior=draft+description;
    assert.match(breakingDirection(prior,'换成分腿'),/Thomas Flare:/);
    assert.match(breakingDirection(prior,'转速太慢了'),/Double leg circle:.*rotation window/);
    assert.match(breakingDirection(prior,'入招衔接不自然'),/full original window/);
    assert.equal(breakingDirection(prior,'只改眼神'),'');
  }
  for (const text of ['先让双脚并拢。然后双腿全旋。','双腿全旋时双腿分开，收势时双脚并拢。','双腿全旋。【环境声音】双脚并拢。']) {
    assert.equal(breakingDirection(draft+text,'转速太慢了'),'');
  }
});

test('an unrequested trick must not be introduced or revived on revision',()=>{
  for (const brief of [
    source,'做个2秒斗舞待机，等对方做完头转','普通舞蹈','做个Hip-hop斗舞','跳Popping',
    '风车转动，人物把头转向左边','托马斯小火车','Breaking，镜头转向舞者','Breaking，头转过去',
    '1990年代的街舞，采样六步','街舞，2000毫秒','Breaking with lens flare','Breaking，字幕写着托马斯全旋',
    'Breaking，不要风车和托马斯','Breaking，保留头转','做个4秒斗舞，别换成头转',
    'Breaking，背景中有大风车','街舞，头顶的光环发亮','斗舞，用六步采样',
    '客厅里有把空椅子','镜头转向空椅','小猫做个基础定格动画',
  ]) assert.equal(breakingDirection(brief),'',brief);
  const previous=source+'，中间托马斯全旋';
  for(const edit of ['只改眼神','只修改托马斯的表情','去掉托马斯','动作不变，只加鼓声','不要把托马斯换成头转']){
    assert.equal(breakingDirection(previous,edit),'',edit);
  }
  for (const edit of ['把托马斯换成头转','不要托马斯，改用头转','用头转替换托马斯','replace Flare with Headspin']) {
    assert.equal(breakingDirection(previous,edit),breakingDirection(source,'头转'),edit);
  }
  assert.equal(breakingDirection(previous,'其他动作不变，第二段加个头转'),breakingDirection(source,'头转'));
  assert.equal(breakingDirection('给白鸡做一个托马斯'),breakingDirection(source+'，Flare'));
  assert.equal(breakingDirection(source,'加一个托马斯'),breakingDirection(source,'Flare'));
  assert.equal(breakingDirection('白鸡表演','接一个头转'),breakingDirection(source,'头转'));
});

test('preserve combo order and deduplicate aliases, without assigning choreography elsewhere',()=>{
  const cue=breakingDirection(source,'印第安步接托马斯全旋（Flare），最后肘定格');
  assert.ok(cue.indexOf('Indian Step:')<cue.indexOf('Thomas Flare:'));
  assert.ok(cue.indexOf('Thomas Flare:')<cue.indexOf('Elbow Freeze:'));
  assert.equal(cue.match(/Thomas Flare:/g)?.length,1);
  assert.match(cue,/hold the silhouette/);
  assert.equal(breakingDirection(source,'大风车'),breakingDirection(source,'Air Flare'));
});

test('only axial spins call for a fixed pivot, with user timing taking precedence',()=>{
  const rapid=/lightning-fast full revolutions/;
  for(const move of ['头转','背转','单手倒立转','双手倒立转','倒立单手旋转','倒立双手转','1990','2000','Backspin']) {
    const cue=breakingDirection(source,move);
    assert.match(cue,rapid,move);
    assert.match(cue,/Reserve eye contact.*entry or exit/);
    for(const pace of ['慢动作','只转一圈','减速','速度不变',' slow motion']){
      assert.doesNotMatch(breakingDirection(source,move+pace),rapid);
    }
  }
  assert.match(breakingDirection(source,'头转感觉太慢了，要超快速'),rapid);
  assert.match(breakingDirection(source,'风车接背转'),/For Backspin only/);
  for(const other of ['托马斯','风车','空中托马斯','侧风车','六步','肘定格','把后背转向镜头','不要背转']){
    assert.doesNotMatch(breakingDirection(source,other),rapid,other);
  }
  assert.match(breakingDirection('做个背转'),/flat face up.*flat spin on the same patch of upper back/);
  assert.match(breakingDirection('来个双手倒立转'),/stacked hands/);
  assert.doesNotMatch(breakingDirection('Breaking 头转半圈'),/repeatedly/);
});

test('a solo backspin lands on the back before tucking, while edits preserve the existing phrase',()=>{
  const take=breakingDirection(source+'，突出招牌动作背转');
  assert.match(take,/pivot low.*outer hip.*mid-sweep.*following leg chases.*shoulder blades ALREADY TURNING.*flat face up.*both arms around both shins.*upper back/);
  assert.doesNotMatch(take,/disappear and reappear/);
  assert.match(breakingDirection(source+'，背转','转速太慢了'),/full turns inside that same interval/);
  for(const brief of ['背转接头转','风车接背转','慢动作背转','背转只转一圈','风车','头转']){
    assert.doesNotMatch(breakingDirection(source+'，'+brief),/End this entry phrase in mid-sweep/,brief);
  }
});

test('feedback isolates an opposing wind-up or the pace of the existing circle',()=>{
  const prior=source+'，背转';
  for (const edit of ['起手式反了','扫腿方向不对','背转的起势转反了']) {
    const note=breakingDirection(prior,edit);
    assert.match(note,/Correct only the wind-up.*Keep the established spin direction.*trailing leg.*no reversal/);
    assert.doesNotMatch(note,/On exit|clockwise|Rewrite the affected joins/);
  }
  assert.doesNotMatch(breakingDirection(source+'，背转接头转','起手式反了'),/Correct only the wind-up/);
  assert.doesNotMatch(breakingDirection(prior,'只改眼神'),/Correct only the wind-up/);
  for (const name of ['并腿全旋','托马斯全旋']) {
    const note=breakingDirection(source+'，'+name,'托马斯有点慢。');
    assert.match(note,/Revise only the existing spin.*leg shape.*more full circles.*same first hand plant and final catch/);
    assert.doesNotMatch(note,/Thomas Flare:|Double leg circle:|ONE timed movement/);
  }
  assert.doesNotMatch(breakingDirection(prior,'托马斯有点慢'),/more full circles/);
  assert.doesNotMatch(breakingDirection(source+'，托马斯','托马斯有点慢，换成风车'),/more full circles/);
});

test('drive rolling turns through changing contacts and respect pace overrides',()=>{
  const turns=[
    ['风车','rapid successive windmills'],
    ['侧风车','fast linked halos'],
    ['托马斯全旋','split legs rapidly'],
    ['空中托马斯','airborne hand switch at speed'],
    ['刷步','vault a sudden burst of speed'],
  ];
  for (const [name,pace] of turns) {
    const brief=source+'，突出'+name;
    const cue=breakingDirection(brief);
    assert.ok(cue.includes(pace),name);
    assert.doesNotMatch(cue,/support point stationary|lightning-fast full revolutions/);
    for (const override of ['慢动作','只转一圈',' twice']) {
      assert.ok(!breakingDirection(brief+override).includes(pace),name+override);
    }
    const edit=breakingDirection(brief,'转速太慢了，多转几圈');
    assert.match(edit,/Revise only the existing spin.*rotation window and exit times/);
    assert.ok(edit.includes(pace));
    assert.match(breakingDirection(brief,'入招衔接不自然'),/full original window/);
  }
  assert.equal(breakingDirection(source+'，不要风车','转速太慢了'),'');
  assert.equal(breakingDirection(source+'，风车接头转','转速太慢了'),'');
  assert.doesNotMatch(breakingDirection(source+'，地板六步接肘定格'),/rotation window/);
  const feature=source+'，突出招牌动作风车';
  assert.doesNotMatch(breakingDirection(feature),/Put the visible wind-up|speed-only revision/);
  assert.match(breakingDirection(feature+'，出招有惯性'),/Put the visible wind-up/);
  assert.doesNotMatch(breakingDirection(feature,'突出招牌动作风车'),/Repair only/);
  assert.match(breakingDirection(feature,'风车快一点，旋转时间不变'),/rotation window and exit times/);
});

test('a solo windmill rolls onto the shoulders before the hips drive repeated passes',()=>{
  const first=breakingDirection(source+'，突出招牌动作风车');
  assert.match(first,/near shoulder takes weight ON THE FLOOR.*waist twists.*shoulder blades slide on the ground.*hips lead the twist/);
  assert.match(first,/wide V.*shoulder blades again.*until the last pass/);
  assert.match(first,/End that phrase.*near shoulder.*Open the next phrase.*Accent the face-up slide/);
  assert.doesNotMatch(first,/chest briefly face down/);
  for (const brief of ['风车接背转','侧风车','风车只转一圈','慢动作风车']) {
    assert.doesNotMatch(breakingDirection(source+'，'+brief),/Give the drop into the first roll its own moving phrase/,brief);
  }
  assert.doesNotMatch(breakingDirection(source+'，风车','转速加快'),/Give the drop/);
});

test('short spin requests work without a genre and an either/or choice stays open',()=>{
  for(const brief of ['来个高速头转','头转需要快','做个高速背转','背转要超快速的转很多圈','加个Backspin']){
    assert.match(breakingDirection(brief),/lightning-fast full revolutions/,brief);
    assert.match(breakingDirection(source,brief),/full turns inside that same interval/,brief);
  }
  for(const brief of ['倒立单手或者双手转','单手或双手倒立旋转']){
    const cue=breakingDirection(brief);
    assert.match(cue,/choose either a 1990.*or a 2000/);
    assert.doesNotMatch(cue,/1990:|2000:/);
  }
  for(const brief of ['镜头转快点','把头转快点','背转向镜头','网球 backspin','头转一圈']){
    assert.doesNotMatch(breakingDirection(brief),/lightning-fast/,brief);
  }
});

test('a turn-count follow-up changes speed in the same window only for one known spin',()=>{
  const draft=source+'，2–3秒：进入头转，3–4秒：头转后收势';
  const note='转圈时间可以不变。就是转的圈数变多才对吧';
  const cue=breakingDirection(draft,note);
  assert.match(cue,/For Headspin only/);
  assert.match(cue,/preserve the exact spin onset, catch and landing times/);
  assert.match(cue,/more full turns inside that same interval/);
  const speed=breakingDirection(draft,'时间不变，转速要快，圈数要多。只提速，其他动作和节奏都不改。');
  assert.match(speed,/fixed crown/);
  assert.match(speed,/loaded spin interval itself/);
  assert.match(speed,/preserve the exact spin onset/);
  for (const prior of [source,source+'，风车接侧风车',draft+'再接背转','汽车转圈']) {
    assert.equal(breakingDirection(prior,note),'');
  }
  assert.equal(breakingDirection(draft,'不要增加圈数，镜头转速提高'),'');
  assert.doesNotMatch(breakingDirection(draft,'头转慢动作'),/more full turns/);
});

test('the end of a freeze stays planted unless the brief calls for a transition',()=>{
  for (const [cn] of catalog.slice(8,14)){
    const note=breakingDirection(source,'最后用'+cn+'收尾');
    assert.match(note,/holding the same balance through the last frame/,cn);
    assert.doesNotMatch(note,/then release from that same support/,cn);
    assert.match(breakingDirection(source,cn+'接摇滚步'),/then release from that same support/);
  }
  assert.match(breakingDirection(source,'空椅收尾'),/never a piece of furniture/);
  assert.match(breakingDirection(source,'空椅收尾'),/behind the hip.*face the ceiling/);
  assert.match(breakingDirection(source,'宝贝定格收尾'),/three contacts.*tucked knees/);
  assert.match(breakingDirection(source,'空中宝贝定格收尾'),/knee touching the arm/);
  assert.match(breakingDirection(source,'耐克定格收尾'),/pelvis is above the shoulders.*angled hook/);
  assert.match(breakingDirection(source,'CCs'),/right hand and left foot planted, kick the right leg.*Mirror all four/);
  assert.match(breakingDirection(source,'风车'),/face-up passage.*shoulder blades/);
  assert.match(breakingDirection(source,'空中托马斯'),/both hands clear.*opposite palm catches FIRST/);
  assert.match(breakingDirection(source,'六步舞'),/outgoing and returning halves.*do not count as footsteps/);
  assert.match(breakingDirection(source,'刷步'),/chest turns face down.*chest up again.*back stays clear/);
  assert.match(breakingDirection(source,'鲤鱼打挺'),/shoulder blades flat on the floor.*landing rebound/);
});

test('a complaint about joins refers to existing power moves without adding new ones',()=>{
  const note='我看了几个转，和舞步好像不太衔接啊？';
  const before=source+'，摇滚步接背转，再接头转';
  const cue=breakingDirection(before,note);
  assert.match(cue,/Repair only the transitions.*spin interval and speed/);
  assert.match(cue,/last weighted step.*first foot taking weight/);
  assert.doesNotMatch(cue,/Headspin:|Backspin:|lightning-fast/);
  const backOnly=breakingDirection(before,'背转和舞步衔接得太硬了');
  assert.match(backOnly,/outer hip.*trailing leg/);
  assert.doesNotMatch(backOnly,/tangential push/);
  assert.match(cue,/tangential push/);
  assert.match(cue,/Do not infer a count.*supporting foot down until the outside of the hip/);
  assert.doesNotMatch(breakingDirection(before,'头转和舞步衔接得太硬了'),/outside of the hip/);
  assert.match(breakingDirection(before,'加个风车衔接'),/Windmill:/);
  assert.match(breakingDirection(before,'头转的转速也要提高，和舞步衔接好'),/lightning-fast/);
  assert.match(breakingDirection(source,'做一个风车'),/choreograph both joins/);
  for(const old of [source,source+'，交叉步',source+'，不要头转',source+'【环境声音】头转时的音效','镜头转场']) {
    assert.equal(breakingDirection(old,note),'',old);
  }
  for (const change of ['只改音乐衔接','不用改衔接','去掉背转','镜头过渡太硬']) {
    assert.equal(breakingDirection(before,change),'',change);
  }
});

test('distinguish the supporting surface, release and catch of a named Breaking move',()=>{
  const features=[
    ['风车',/near shoulder takes weight.*shoulder blade to the other.*hands are free/],
    ['侧风车',/side and crown.*small circle.*shoulders clear.*head contact/],
    ['托马斯全旋',/high V in FRONT.*leading heel.*trailing leg.*wide split BEHIND.*wide V whips forward/],
    ['空中托马斯',/handstand BEFORE pushing off.*airborne turn.*opposite palm catches FIRST/],
    ['刷步',/BOTH feet flat ahead and ONE hand.*both soles are still planted.*free arm whips across.*feet push off together.*chest up again.*Catch on the feet/],
    ['空中宝贝定格',/knee on the loaded upper arm.*far toes on the ground.*folded foot/],
    ['肘定格',/forearm flat.*shoulder directly above.*feet.*above the head.*forearm horizontal/],
  ];
  for (const [name,feature] of features) {
    const brief='4秒Breaking斗舞，突出'+name;
    const cue=breakingDirection(brief);
    assert.match(cue,feature,name);
    assert.equal(features.filter(([,pattern])=>pattern.test(cue)).length,1,name);
    assert.doesNotMatch(breakingDirection(brief,'只改眼神'),feature);
  }
});
test('first takes distinguish moving support from the exit and keep other techniques isolated',()=>{
  const fresh = skill => breakingDirection('做4秒Breaking斗舞，突出招牌动作'+skill);
  const roll = fresh('风车');
  assert.match(roll,/rapid successive windmills.*shoulder blades.*last pass/);
  assert.doesNotMatch(roll,/head skimming|fixed crown|speed-only revision/);
  const tilted = fresh('侧风车');
  assert.match(tilted,/palm tap.*head skimming.*release of head contact only in the exit.*next leg whip/);
  assert.doesNotMatch(tilted,/Windmill:|push the head clear|fixed crown/);
  assert.doesNotMatch(fresh('侧风车慢动作'),/next leg whip/);
  assert.match(fresh('托马斯全旋'),/leading heel.*trailing leg.*other lifting hand.*feet stay airborne/);
  for (const move of ['托马斯全旋','并腿全旋']) {
    assert.doesNotMatch(fresh(move),/Compress the first complete orbit|full-speed repeats/,move);
  }
  assert.match(fresh('托马斯接头转'),/straddle in FRONT.*legs pass BEHIND.*ONE timed movement/);
  assert.match(fresh('空中托马斯'),/opposite palm catches FIRST.*Still upside down.*both feet high/);
  assert.match(fresh('刷步'),/both feet airborne.*horizontal arc.*Catch on the feet/);
  assert.match(fresh('空中宝贝定格'),/knee is seated.*raise only the far leg.*one deeply tucked foot/);
});

test('the existing pivot determines how the preceding step winds up',()=>{
  for (const [move,trace] of [['头转',/tangential push/],['背转',/outer hip.*trailing leg/],
    ['单手倒立转',/sweep the trailing leg/],['双手倒立转',/rising arc/],
    ['风车',/second heel/],['空中托马斯',/SAME loaded hand/]]) {
    const draft=source+'，'+move;
    assert.match(breakingDirection(draft+'，要有起手式'),trace);
    if(move!=='双手倒立转')assert.doesNotMatch(breakingDirection(draft),/Put the visible wind-up/);
    assert.match(breakingDirection(draft,'起手式得改，入招出招和舞步要连贯'),trace);
    assert.doesNotMatch(breakingDirection(draft,'只改眼神'),trace);
  }
});

test('carry a turning entry into a headspin without prescribing another skill',()=>{
  const single=breakingDirection(source+'，主打头转');
  assert.match(single,/hips already turning.*first revolution without holding a headstand/);
  assert.match(single,/Keep setup outside the spinning time/);
  assert.doesNotMatch(single,/Thomas Flare|one shared transfer|wind the split legs/);
  const join=breakingDirection(source+'，头转','动作的衔接性不够，起手有点生硬');
  assert.match(join,/hips already turning.*tangential push.*same arc/);
  assert.doesNotMatch(join,/Thomas Flare/);
  const combo=breakingDirection(source+'，托马斯全旋接头转');
  assert.match(combo,/Thomas Flare:.*Headspin:.*one shared transfer in the requested order/);
  assert.match(combo,/Omit standalone landings/);
  assert.doesNotMatch(breakingDirection(source+'，只做背转'),/holding a headstand/);
  const prior=source+'，主打头转';
  for (const edit of ['重点是惯性。衔接性。是不是托马斯不重要','要顺着惯性走，像不像托马斯无所谓']) {
    assert.equal(breakingDirection(prior,edit),breakingDirection(prior,'改一下动作的衔接'));
  }
  assert.doesNotMatch(breakingDirection(prior,'只改金链的惯性'),/Repair only/);
  assert.match(breakingDirection(source+'，是不是托马斯不重要但要做头转'),/Headspin:/);
});

test('a fresh headspin can carry a supported low turn into a stationary pivot',()=>{
  const solo=source+'，主打头转，要有起手式，高速连续转很多圈，入招出招和舞步自然衔接。';
  const cue=breakingDirection(solo,'',{headspinPhrases:true});
  assert.match(cue,/one planted hand.*hips already turning.*head spins in place/);
  assert.match(cue,/lightning-fast full revolutions/);
  assert.doesNotMatch(breakingDirection(solo),/low turn around one planted hand/);
  assert.doesNotMatch(breakingDirection(solo,'调整一下头转入招衔接',{headspinPhrases:true}),/low turn around one planted hand/);
});

test('protect the full spin window when a join edit explicitly forbids losing turns',()=>{
  const feedback='旋转和舞步要自然衔接，不能为了衔接把旋转时间和圈数减少了。';
  for(const move of ['头转','背转','单手倒立，下一段连续完成数圈高速完整旋转','双手倒立转']){
    const prior=source+'，'+move;
    const note=breakingDirection(prior,feedback);
    assert.match(note,/Reserve the entire existing spin window.*PRECEDING step.*FOLLOWING phrase/,move);
    assert.match(note,/Preserve every original time boundary, turn count and speed cue/);
    assert.doesNotMatch(note,/more full turns/);
    assert.match(breakingDirection(prior,'衔接自然，转速和圈数不变'),/Reserve the entire/);
    assert.doesNotMatch(breakingDirection(prior,'衔接自然，转速加快，圈数增加'),/Reserve the entire/);
  }
  assert.match(breakingDirection(source+'，2000',feedback),/directly on top of the planted palm/);
  assert.doesNotMatch(breakingDirection(source+'，单手倒立定格',feedback),/Reserve the entire/);
  assert.doesNotMatch(breakingDirection(source+'，风车',feedback),/Reserve the entire/);
  assert.equal(breakingDirection('站在原地，镜头旋转',feedback),'');
});

test('first/last image planner includes only the current named move in the model message',()=>{
  const dataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aS0AAAAASUVORK5CYII=';
  const references=['first_frame','last_frame'].map(key=>({key,kind:'image',sourceId:key+'-test'}));
  const compile=(prompt,requirements)=>plan({mode:'video-rewrite',requestId:'breaking-test',h3Mode:'first_last',
    durationSeconds:4,prompt,requirements,references,images:references.map(({key})=>({key,dataUrl}))},{visionEnabled:true}).compiled;
  const brief=source+'，招牌地板动作来个托马斯全旋。';
  const focus='用白鸡做4秒Breaking斗舞，突出招牌动作风车。';
  const wave=compile(focus,focus).userText;
  assert.match(wave,/main readable action/);
  assert.match(wave,/face-up passage/);
  assert.doesNotMatch(wave,/develop the groove into different footwork/);
  const swipe=focus.replace('风车','刷步');
  const swipeBrief=compile(swipe,swipe).userText;
  assert.match(swipeBrief,/bilingual timed actions.*taking weight.*Swipe:/s);
  assert.doesNotMatch(swipeBrief,/six-step|a freeze needs/i);
  const steps=focus.replace('风车','六步舞');
  assert.match(compile(steps,steps).userText,/Six-Step: show six successive foot placements/);
  for(const open of ['用白鸡做4秒Popping斗舞，突出角色的性格。','白鸡做个待机动画','4秒Breaking斗舞']){
    assert.doesNotMatch(compile(open,open).userText,/main readable action/);
  }
  const fresh=compile(brief,brief);
  assert.match(fresh.input.at(-1).content[0].text,/successive short timed phrases.*high V in FRONT.*wide split BEHIND.*wide V whips forward/);
  assert.doesNotMatch(fresh.input.at(-1).content[0].text,/ONE timed movement|full-speed repeats/);
  assert.doesNotMatch(fresh.systemText,/Thomas Flare/);
  const spin=source+'，主打头转，要有起手式，高速连续转很多圈，入招出招和舞步自然衔接。';
  const first=compile(spin,spin);
  assert.equal(first.characterStudy,false);
  assert.equal(first.timedPerformance,true);
  assert.match(first.userText,/movement, accent, acting and response/);
  assert.match(first.userText,/Keep all 12 musical counts in 4 seconds.*sustained Headspin.*hips above shoulders/);
  assert.match(first.userText,/catch the last turn and lead into the dance step\. Choose the durations and steps yourself/);
  assert.doesNotMatch(first.userText,/both hands catch the floor before the legs descend|every quarter second/);
  assert.doesNotMatch(first.userText,/Repair only the transitions|consecutive parenthesized counts/);
  assert.match(first.userText,/low turn around one planted hand/);
  const signature=source+'，招牌地板动作来个头转。';
  assert.match(compile(signature,signature).userText,/sustained Headspin its own timed phrase.*low turn around one planted hand/s);
  assert.doesNotMatch(compile(brief,brief).userText,/sustained Headspin its own timed phrase/);
  for(const other of [spin+'逐拍编号',spin+'双翅同时撑地',spin+'接托马斯全旋',source+'，高速背转，衔接自然',
    source+'，慢速头转，自然衔接',spin+'只转两圈',source+'，不要头转，衔接好']) {
    assert.doesNotMatch(compile(other,other).userText,/sustained Headspin its own timed phrase|low turn around one planted hand/,other);
  }
  assert.doesNotMatch(compile(brief,spin).userText,/sustained Headspin its own timed phrase/);
  const revised=compile(brief,'第二段换成头转');
  assert.match(revised.userText,/fixed crown/);
  assert.doesNotMatch(revised.userText,/straddle in FRONT/);
  assert.doesNotMatch(compile(brief,'只改眼神').userText,/Named Breaking technique/);
  const draft='【画面与动作】\n【镜头 1】白鸡的四秒Breaking。0–1秒：压低身体。1–3秒：快速背转。3–4秒：落地。';
  const join=compile(draft,'我看了几个转，和舞步好像不太衔接啊？');
  assert.match(join.userText,/Repair only the transitions.*supporting foot down/);
  assert.doesNotMatch(join.userText,/several lightning-fast|main readable action/);
  assert.doesNotMatch(compile(source,source+'\n图1：背景是风车').userText,/Named Breaking technique/);
});
