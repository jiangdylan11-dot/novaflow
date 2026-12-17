import test from 'node:test';
import assert from 'node:assert/strict';
import {xiaotaoSkillsFor,xiaotaoSkillSystemFor,xiaotaoSkillResponseFormat,XIAOTAO_SKILL_ACTIONS} from '../packages/shared/src/xiaotao-skill-loader.mjs';
import {FOART_TOOL_CHUNKS,foartToolPages,foartPlanResponseFormat} from '../packages/shared/src/foart-tool-plan.mjs';
import {XIAOTAO_SKILLS} from '../packages/shared/src/xiaotao-skills.generated.mjs';

const CASES=[
  ['空白页面，没说版块',{},'你好'],
  ['美工生图',{art:{surface:'drawing'}},'画一只猫'],
  ['美工编辑器',{art:{surface:'drawing'},artEditor:{layers:[]}},'把背景扩大'],
  ['UI',{art:{surface:'ui'}},'换成赛博朋克主题'],
  ['视频',{media:{active:true}},'剪掉前两秒'],
  ['帧编辑',{frameEditor:{frames:10}},'改第三帧'],
  ['特效',{effects:{active:true}},'加一圈火焰'],
  ['动画',{animation:{bones:[]}},'做个待机'],
  ['粒子',{particle:{}},'粒子寿命长一点'],
  ['工具',{productionTools:[{id:'png'}]},'压缩这张图'],
  ['空白页面点名视频',{},'帮我做个视频'],
  ['美工里说动画',{art:{surface:'drawing'}},'把这张图做成动画'],
  ['工程文件',{uploads:[{id:'u1',summary:'PSD'}]},'这个 PSD 里有什么'],
];
// Rules written after the move into skills (V1…) belong to no old chunk.
const chunkOf=id=>/^C(\d+)/.test(id)?Number(/^C(\d+)/.exec(id)[1]):0;

test('每种情况下，技能方式带的规则不少于旧分页方式', ()=>{
  for(const [name,context,message] of CASES){
    const pages=foartToolPages(context,message);
    const oldChunks=new Set(FOART_TOOL_CHUNKS.map(([tag],i)=>tag==='core'||pages.includes(tag)?i+1:0).filter(Boolean));
    const loaded=new Set(xiaotaoSkillSystemFor(context,message).rules.map(chunkOf).filter(Boolean));
    const missing=[...oldChunks].filter(n=>!loaded.has(n));
    assert.deepEqual(missing,[],name+' 少了旧说明 '+missing.map(n=>'C'+n).join(','));
  }
});

test('判断不出版块时带上全部技能、全部规则、全部操作', ()=>{
  const all=xiaotaoSkillSystemFor({},'你好');
  assert.equal(all.skills.length,XIAOTAO_SKILLS.length);
  assert.equal(new Set(all.rules.map(chunkOf).filter(Boolean)).size,FOART_TOOL_CHUNKS.length);
  assert.deepEqual(xiaotaoSkillResponseFormat({},'你好'),foartPlanResponseFormat({}));
});

test('打开一个版块时只带这个版块的技能，其余只列目录', ()=>{
  const {system,skills}=xiaotaoSkillSystemFor({effects:{active:true}},'加一圈火焰');
  assert.deepEqual(skills,['core','foart-effects','foart-project']);
  assert.match(system,/其他技能（本轮没带规则）/);
  assert.match(system,/骨骼架设：/);
  assert.doesNotMatch(system,/create_slot/);
});

test('预加载只影响说明，跨版块操作仍可选', ()=>{
  const format=xiaotaoSkillResponseFormat({productionTools:[{id:'png'}]},'压缩');
  const actions=new Set(format.schema.properties.operations.items.anyOf.map(s=>s.properties.action.const));
  for(const a of XIAOTAO_SKILL_ACTIONS.core)assert.ok(actions.has(a),a);
  assert.ok(actions.has('tool'));
  assert.ok(actions.has('animation')&&actions.has('media')&&actions.has('image_generate'));
  const {system}=xiaotaoSkillSystemFor({productionTools:[{id:'png'}]},'让它更有生命力');
  assert.match(system,/骨骼架设：.*open.surface=animation/);
  assert.match(system,/咨询或讨论只回答/);
});

test('每个技能都写明了能用的操作', ()=>{
  for(const s of XIAOTAO_SKILLS)assert.ok(XIAOTAO_SKILL_ACTIONS[s.id],s.id);
  assert.deepEqual(xiaotaoSkillsFor({animation:{}},'做个待机'),['foart-animation-motion','foart-animation-rig','foart-particle','foart-project']);
});

test('测试标记随操作意图一路带到每一步，别的值一律拒绝', async()=>{
  const {canonicalizeXiaotaoV3FoartIntent}=await import('../packages/shared/src/xiaotao-operation-v3-foart-continuation.mjs');
  const {FOART_TOOL_SCHEMA}=await import('../packages/shared/src/foart-tool-plan.mjs');
  const context={schema:FOART_TOOL_SCHEMA,controls:[]};
  const bound=canonicalizeXiaotaoV3FoartIntent({message:'压缩这张图',skillRules:true},context);
  assert.equal(bound.intent.skillRules,true);
  assert.match(bound.compiled.systemText,/其他技能（本轮没带规则）|【技能：/);
  const plain=canonicalizeXiaotaoV3FoartIntent({message:'压缩这张图'},context);
  assert.notEqual(plain.intentHash,bound.intentHash);
  assert.throws(()=>canonicalizeXiaotaoV3FoartIntent({message:'压缩这张图',skillRules:false},context));
});

test('精简后的规则用现行文字，并入的规则不再重复，原文只留着核对', ()=>{
  const {system}=xiaotaoSkillSystemFor({},'你好');
  const rules=XIAOTAO_SKILLS.flatMap(s=>s.rules);
  for(const r of rules.filter(r=>r.current!==undefined)){
    assert.ok(!system.includes(r.text),r.id+' 原文不该再出现');
    if(r.current)assert.ok(system.includes(r.current),r.id+' 现行文字没带上');
  }
  assert.doesNotMatch(system,/GPT Image 2\.5, Nano Banana/);
  assert.match(system,/any label in modelLines/);
});

test('操作清单和旧说明一样放在一起；版块没打开时提醒先打开', ()=>{
  const {system}=xiaotaoSkillSystemFor({animation:{bones:[]}},'做一段5秒的视频：一只小猫在雪地里奔跑');
  const list=system.slice(system.indexOf('Each operation is one of'),system.indexOf('Control IDs, resources'));
  assert.match(list,/\{action:"media",operation:/);
  assert.match(list,/pose_select/);
  assert.match(system,/【技能：视频生成（版块还没打开：先 \{action:"open",surface:"video"\}/);
  assert.match(system,/【技能：音频（版块还没打开：先 \{action:"open",surface:"audio"\}/);
  assert.doesNotMatch(system,/【技能：动作（/);
  assert.doesNotMatch(xiaotaoSkillSystemFor({media:{active:true}},'剪掉前两秒').system,/【技能：视频剪辑（/);
});
