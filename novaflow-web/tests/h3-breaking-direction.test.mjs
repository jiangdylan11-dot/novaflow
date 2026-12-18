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
  ['宝贝定格','Baby Freeze','side of the head'],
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
  assert.equal(breakingDirection('给白鸡做一个托马斯'),breakingDirection(source,'Flare'));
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

test('only axial spins call for rapid repeated rotations, with user timing taking precedence',()=>{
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
  assert.match(breakingDirection('做个背转'),/Spin flat/);
  assert.match(breakingDirection('来个双手倒立转'),/stacked hands/);
  assert.doesNotMatch(breakingDirection('Breaking 头转半圈'),/repeatedly/);
});

test('short spin requests work without a genre and an either/or choice stays open',()=>{
  for(const brief of ['来个高速头转','头转需要快','做个高速背转','背转要超快速的转很多圈','加个Backspin']){
    assert.match(breakingDirection(brief),/full turns inside that same interval/,brief);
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
  for (const prior of [source,source+'，风车',draft+'再接背转','汽车转圈']) {
    assert.equal(breakingDirection(prior,note),'');
  }
  assert.equal(breakingDirection(draft,'不要增加圈数，镜头转速提高'),'');
  assert.doesNotMatch(breakingDirection(draft,'头转慢动作'),/more full turns/);
});

test('first/last image planner includes only the current named move in the model message',()=>{
  const dataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aS0AAAAASUVORK5CYII=';
  const references=['first_frame','last_frame'].map(key=>({key,kind:'image',sourceId:key+'-test'}));
  const compile=(prompt,requirements)=>plan({mode:'video-rewrite',requestId:'breaking-test',h3Mode:'first_last',
    durationSeconds:4,prompt,requirements,references,images:references.map(({key})=>({key,dataUrl}))},{visionEnabled:true}).compiled;
  const brief=source+'，招牌地板动作来个托马斯全旋。';
  const fresh=compile(brief,brief);
  assert.match(fresh.input.at(-1).content[0].text,/straddle in FRONT.*legs pass BEHIND.*reopen the V in front.*ONE timed movement/);
  assert.doesNotMatch(fresh.systemText,/Thomas Flare/);
  const revised=compile(brief,'第二段换成头转');
  assert.match(revised.userText,/fixed crown/);
  assert.doesNotMatch(revised.userText,/straddle in FRONT/);
  assert.doesNotMatch(compile(brief,'只改眼神').userText,/Named Breaking technique/);
  assert.doesNotMatch(compile(source,source+'\n图1：背景是风车').userText,/Named Breaking technique/);
});
