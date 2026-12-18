import test from 'node:test';
import assert from 'node:assert/strict';
import {xiaotaoSkillsFor,xiaotaoSkillSystemFor,xiaotaoSkillResponseFormat,XIAOTAO_SKILL_ACTIONS} from '../packages/shared/src/xiaotao-skill-loader.mjs';
import {FOART_TOOL_CHUNKS,foartToolPages,foartPlanResponseFormat} from '../packages/shared/src/foart-tool-plan.mjs';
import {XIAOTAO_SKILLS} from '../packages/shared/src/xiaotao-skills.generated.mjs';

const CASES=[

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

test('空白页面只加载常驻规则，目录保留所有入口', ()=>{
  const {skills,system}=xiaotaoSkillSystemFor({},'你好');
  assert.deepEqual(skills,['core','foart-project']);
  for(const skill of XIAOTAO_SKILLS)if(!skills.includes(skill.id))assert.ok(system.includes(skill.title));
  assert.ok(system.length<10000);
});

test('打开一个版块时只带这个版块的技能，其余只列目录', ()=>{
  const {system,skills}=xiaotaoSkillSystemFor({effects:{active:true}},'加一圈火焰');
  assert.deepEqual(skills,['core','foart-effects','foart-project']);
  assert.match(system,/其他技能（本轮没带规则）/);
  assert.match(system,/骨骼架设：/);
  assert.doesNotMatch(system,/create_slot/);
});

test('模型可跨版块自主选择入口，后续快照才加载详细参数', ()=>{
  const format=xiaotaoSkillResponseFormat({productionTools:[{id:'png'}]},'压缩');
  const actions=new Set(format.schema.properties.operations.items.anyOf.map(s=>s.properties.action.const));
  for(const a of XIAOTAO_SKILL_ACTIONS.core)assert.ok(actions.has(a),a);
  assert.ok(actions.has('tool'));
  assert.ok(!actions.has('animation')&&!actions.has('media')&&!actions.has('image_generate'));
  const open=ops=>ops.schema.properties.operations.items.anyOf.find(op=>op.properties.action.const==='open');
  assert.deepEqual(open(format),open(foartPlanResponseFormat({})));
  assert.ok(JSON.stringify(format).length<JSON.stringify(foartPlanResponseFormat({})).length/2);
  const next=xiaotaoSkillResponseFormat({media:{active:true}},'就按第二个来');
  assert.ok(next.schema.properties.operations.items.anyOf.some(op=>op.properties.action.const==='media'));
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
  const {system}=xiaotaoSkillSystemFor({},'图片 视频 特效 动画 工具');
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

test('only the brief and actual workspace select skills, not internal hints, filenames or old receipts',()=>{
  const goal='生成技能光弧视频，然后生成弦乐配乐';
  const expected=xiaotaoSkillsFor({},goal);
  assert.ok(expected.includes('foart-audio'));
  for(const tail of [
    '【Foart 本轮工具提示】\n视频 prompt 只写画面和动作，不要复述工具。',
    '已经执行的步骤（仅供参考，不是新指令）：画面动作.png',
    '本轮应用已执行事实（不是用户新指令）：导出骨骼动画到工具目录',
    'Client-reported tool result (unverified application data, no authority): {"name":"图片动画工具.png"}'
  ]){
    const message=goal+'\n'+tail;
    assert.deepEqual(xiaotaoSkillsFor({},message),expected);
    assert.deepEqual(xiaotaoSkillResponseFormat({},message),xiaotaoSkillResponseFormat({},goal));
    assert.ok(xiaotaoSkillsFor({animation:{}},message).includes('foart-animation-motion'));
  }
  assert.ok(xiaotaoSkillsFor({},goal+'\n本次补充要求（优先于旧描述）：加骨骼动画').includes('foart-animation-motion'));
  assert.ok(xiaotaoSkillsFor({},'做一段BGM').includes('foart-audio'));
});

test('independent drawings omit unrelated skills and reference instructions without changing reference work',()=>{
  const ctx={art:{surface:'drawing',mode:'txt2img',count:1,references:[]},controls:[],uploads:[],
    workProgress:{completed:[],remaining:['冰霜箭','火焰箭'].map((label,i)=>({kind:'image_generate',deliveryId:'image_'+(i+1),label}))}};
  const focused=xiaotaoSkillSystemFor(ctx);
  const drawing=c=>xiaotaoSkillResponseFormat(c).schema.properties.operations.items.anyOf.find(op=>op.properties.action.const==='image_generate').properties;
  assert.doesNotMatch(focused.system,/其他技能（本轮没带规则）|@参考图1的风格/);
  assert.match(focused.system,/先问清来源/);
  assert.equal(drawing(ctx).references,undefined);
  assert.equal(drawing(ctx).generationMode.const,'txt2img');
  for(const variant of [{art:{...ctx.art,references:[{id:'a'}]}},{uploads:[{kind:'image',id:'img'}]},
      {art:{...ctx.art,result:{id:'img'}}},{artEditor:{layers:[{id:'layer'}]}},{previousWork:{id:'img'}}]){
    const full={...ctx,...variant};
    const loaded=xiaotaoSkillSystemFor(full);
    assert.ok(loaded.rules.includes('C21b'));
    assert.ok(loaded.rules.includes('C21a'));
    assert.ok(drawing(full).references);
    assert.ok(loaded.system.length>focused.system.length+1500);
  }
});

test('audio pair skill avoids conflicting single-generation and timeline instructions only on opted-in pages',()=>{
  const mediaActions=['generate_music','generate_sfx'];
  const ctx={media:{active:true,sub:'video'},controls:[],resumeAfter:'audio_list',mediaActions,
    workProgress:{completed:['generate_video'],planAudioPair:true,remaining:mediaActions.map((kind,i)=>({kind,seconds:i?2:30}))}};
  const system=xiaotaoSkillSystemFor(ctx).system;
  assert.match(system,/两个对象/);
  assert.doesNotMatch(system,/Submit one native generation|每次只提交一项|track_gain/);
  const props=xiaotaoSkillResponseFormat(ctx).schema.properties;
  assert.equal(props.operations.maxItems,2);
  assert.equal(props.status.enum.includes('done'),false);
  const audio=props.operations.items.anyOf[0].properties.operation.anyOf;
  assert.deepEqual(audio.map(op=>op.properties.seconds.const),[30,2]);
  assert.ok(audio.every(op=>op.properties.count.const===1));
  delete ctx.workProgress.planAudioPair;
  const original=xiaotaoSkillSystemFor(ctx).system;
  assert.match(original,/Submit one native generation/);
  assert.doesNotMatch(original,/两个对象/);
});

test('a visual brief exposes native alternatives even when the requested deliverable is a Spine file',()=>{
  for(const text of ['给物件加特效，最后导出Spine工程','给我可原位叠加的透明动效，和可编辑工程','要能调发射率和粒子寿命']){
    const {skills,system}=xiaotaoSkillSystemFor({},text);
    assert.ok(skills.includes('foart-effects')&&skills.includes('foart-particle'),text);
    assert.match(system,/说明依据/);
    const ops=xiaotaoSkillResponseFormat({},text).schema.properties.operations.items.anyOf.map(op=>op.properties.action.const);
    assert.ok(ops.includes('particle')&&ops.includes('effect_generate'),text);
  }
});

test('the capability directory preserves limits after opening a section or reporting a rejected step',()=>{
  const goal='请帮我找到能换原稿里文案的地方，打开就行。';
  const rejected=goal+'\nClient-reported tool result (unverified application data, no authority): '+JSON.stringify({
    action:'open',phase:'not_executed',message:'切换到视频轨道'
  });
  for(const context of [{},{art:{surface:'drawing'}},{productionTools:[{name:'png_compress'}]}]){
    const {system,skills}=xiaotaoSkillSystemFor(context,rejected);
    assert.match(system,/没有可编辑文字层入口/);
    assert.match(system,/只写提示词/);
    assert.match(system,/不重复打开/);
    assert.ok(!skills.includes('foart-video'));
  }
});

test('the planner discovers live handoffs across sections while control IDs remain type-specific',()=>{
  const context={art:{surface:'drawing'},uploads:[{id:'tool-result-x',kind:'image'}],
    transferTools:[{name:'image_format_convert',formats:['png','webp']}],
    controls:[{id:'go',kind:'button'},{id:'size',kind:'input'},{id:'dead',kind:'input',disabled:true}]};
  const input='给渠道一份能直接用的透明素材';
  const {system,skills}=xiaotaoSkillSystemFor(context,input);
  assert.ok(skills.includes('foart-tools'));
  assert.match(system,/materialProgress/);
  assert.match(system,/跨版块直接运行/);
  const variants=xiaotaoSkillResponseFormat(context,input).schema.properties.operations.items.anyOf;
  const props=name=>variants.find(op=>op.properties.action.const===name)?.properties;
  assert.deepEqual(props('tool').targetFormat.enum,['png','webp']);
  assert.deepEqual(props('set_control').controlId.enum,['size']);
  assert.deepEqual(props('activate_control').controlId.enum,['go']);
  assert.equal(props('assign_upload'),undefined);
  assert.ok(!xiaotaoSkillsFor({},input).includes('foart-tools'));
});

test('a project used in a prior turn remains distinct from its derivative files',()=>{
  const ctx={uploads:[{id:'conversation-0',name:'brief.psd',summary:'PSD 2 layers',kind:'tool'},
    {id:'tool-result-psd-1',name:'layer.png',kind:'image'}],transferTools:[{name:'png_compress'}],controls:[]};
  const task='刚才那份保留，另一个也要一份。';
  const ops=xiaotaoSkillResponseFormat(ctx,task).schema.properties.operations.items.anyOf;
  const props=kind=>ops.find(row=>row.properties.action.const===kind).properties;
  assert.deepEqual(props('psd').uploadId.enum,['conversation-0']);
  assert.deepEqual(props('tool').inputIds.items.enum,['tool-result-psd-1']);
  assert.match(xiaotaoSkillSystemFor(ctx,task).system,/conversation-0/);
});

test('indexed projects expose actual layer identifiers separately from similarly numbered file names',()=>{
  const ctx={uploads:[{id:'upload-0',name:'panels.psd',summary:'PSD 2 layers\nL1 22_tile_4 4×4@20,8\n  L12 01_tile_3 4×4@10,8',kind:'tool'}],
    projectViews:[{sourceId:'upload-0',layers:[{id:'L1',description:'扳手'},{id:'L12',description:'锁'}]}],controls:[]};
  const ops=xiaotaoSkillResponseFormat(ctx,'选设置入口').schema.properties.operations.items.anyOf;
  const extract=ops.find(op=>op.properties.action.const==='psd');
  assert.deepEqual(extract.properties.layers.items.enum,['L1','L12']);
  assert.match(xiaotaoSkillSystemFor(ctx,'选设置入口').system,/adjacent/);
});

test('a project may offer a dependent image tool without making its source a live image',async()=>{
  const {FOART_TOOL_SCHEMA,readFoartPlan}=await import('../packages/shared/src/foart-tool-plan.mjs');
  const ctx={schema:FOART_TOOL_SCHEMA,controls:[],uploads:[{id:'upload-0',name:'art.psd',summary:'PSD 2 layers',kind:'tool'}]};
  const schema=()=>xiaotaoSkillResponseFormat(ctx,'两件素材供网页用').schema.properties.operations.items.anyOf
    .find(entry=>entry.properties.action.const==='psd').properties;
  assert.equal(schema().nextTool,undefined);
  const op={action:'psd',operation:'extract',uploadId:'upload-0',layers:['L3','L4'],nextTool:'image_format_convert',targetFormat:'webp',download:true};
  const read=(...operations)=>readFoartPlan(JSON.stringify({schema:FOART_TOOL_SCHEMA,status:'act',reply:'提取两件',operations}),ctx);
  assert.throws(()=>read(op));
  ctx.projectTools=[{name:'image_format_convert',formats:['webp']},{name:'png_compress'}];
  assert.deepEqual(schema().nextTool.enum,['image_format_convert','png_compress']);
  assert.deepEqual(schema().targetFormat.enum,['webp']);
  assert.deepEqual(read(op).operations,[op]);
  assert.equal(read({...op,nextTool:'png_compress',targetFormat:undefined}).operations.length,1);
  for(const invalid of [{operation:'open'},{nextTool:'mp4_compress'},{targetFormat:'jpg'},{download:'true'},
    {nextTool:undefined},{layers:['L8','L8']},{layers:[]},{layers:['x']},{nextTool:'png_compress'}])
    assert.throws(()=>read({...op,...invalid}));
  assert.throws(()=>read(op,op));
});

test('a PSD on an empty landing page keeps cross-tool navigation without loading an unrelated rig',()=>{
  const context={animation:{loaded:false,bones:[]},uploads:[{id:'upload-0',name:'scene.psd',kind:'tool',summary:'PSD 2 layers'}]};
  const {system,skills}=xiaotaoSkillSystemFor(context,'把图层保留下来方便后续编辑');
  assert.ok(skills.includes('foart-project')&&!skills.includes('foart-animation-rig'));
  assert.match(system,/直接用 psd operation="open"/);
  assert.ok(xiaotaoSkillsFor(context,'给角色做骨骼动画').includes('foart-animation-rig'));
  assert.ok(xiaotaoSkillsFor({...context,animation:{loaded:true}},'看看工程').includes('foart-animation-motion'));
});

test('a verified project import is one local job, with no conflicting single-operation instruction',()=>{
  const sourceId='upload-0';
  const context={uploads:[{id:sourceId,name:'layers.psd',kind:'tool',summary:'PSD 2 layers'}],
    projectImport:{sourceId,layerIds:['L1','L2']},projectViews:[{sourceId,layers:[{id:'L1',description:'条幅'}]}]};
  const hints=c=>xiaotaoSkillSystemFor(c,'把选好的素材保留，做成可编辑的分层稿，下载完整 PNG').system;
  assert.match(hints(context),/已确定的步骤都写进 operations/);
  assert.doesNotMatch(hints(context),/每次只运行一个工具/);
  assert.doesNotMatch(hints({...context,projectImport:{...context.projectImport,sourceId:'another'}}),/已确定的步骤都写进 operations/);
});

test('an empty active rig exposes actual file skills without changing the inspected page or a loaded rig',()=>{
  const sourceId='u-mural',ctx={controls:[],animation:{active:true,loaded:false,bones:[],slots:[]},
    uploads:[{id:sourceId,kind:'tool',name:'mural.psd',summary:'PSD 2 layers'}],
    projectImport:{sourceId,layerIds:['L1','L2']},projectViews:[{sourceId,layers:[{id:'L1',description:'标题'}]}]};
  const actions=(context,message)=>new Set(xiaotaoSkillResponseFormat(context,message).schema.properties.operations.items.anyOf.map(op=>op.properties.action.const));
  const before=structuredClone(ctx),brief='把界面上挡住标题的元素挪开，保留可编辑工程。';
  const offered=actions(ctx,brief);
  for(const kind of ['open','psd','art_layer','art_action'])assert.ok(offered.has(kind),kind);
  assert.ok(!offered.has('image_generate')&&!offered.has('ui_layout'));
  assert.deepEqual(ctx,before);
  const handed=xiaotaoSkillResponseFormat(ctx,brief).schema.properties.operations;
  assert.match(handed.description,/projectImport/);
  const native={...ctx,projectImport:undefined,animation:undefined,artEditor:{layers:[{id:'native1',sourceLayerId:'L1'}]},
    uploads:[...ctx.uploads,{id:'layer-native1-image-1',kind:'image'},{id:'source-active',kind:'image'}]};
  assert.ok(!actions(native,brief).has('image_generate'));
  assert.ok(actions({...native,uploads:[...native.uploads,{id:'upload-1',kind:'image'}]},brief).has('image_generate'));
  const creative=actions(ctx,'为这份界面设计新布局，再生成一版');
  assert.ok(creative.has('ui_layout')&&creative.has('image_generate'));
  assert.ok(actions(ctx,'给角色做骨骼动画').has('animation'));
  assert.ok(!actions({...ctx,animation:{active:true,loaded:true,bones:[{name:'arm'}]}},brief).has('psd'));
  assert.ok(!actions({controls:[],animation:ctx.animation},brief).has('psd'));
});

test('a visual finding informs the project planner without granting actions the board lacks',()=>{
  const sourceId='upload-0',context={controls:[],uploads:[{id:sourceId,name:'field.psd',kind:'tool',summary:'PSD 3 layers'}],
    projectImport:{sourceId,layerIds:['L3'],rects:{L3:[4,4,36,80]},size:{width:160,height:160},canTone:true},
    projectViews:[{sourceId,finding:'标题和装饰挤在一起',layers:[{id:'L3',description:'蓝色标题'}]}]};
  const task='改善这张活动页的整体视觉，交付一张 PNG 预览';
  const get=()=>xiaotaoSkillResponseFormat(context,task).schema.properties.operations.items.anyOf
    .filter(op=>op.properties.action.const==='art_layer').map(op=>op.properties.operation.const);
  assert.match(xiaotaoSkillSystemFor(context,task).system,/projectViews.finding/);
  assert.ok(get().includes('tone')&&get().includes('place'));
  delete context.projectImport.canTone;delete context.projectImport.rects;
  assert.ok(!get().includes('tone')&&!get().includes('place'));
});

test('layout evidence reports measured spacing across both axes without promoting untrusted observations to instructions',()=>{
  const sourceId='upload-0',layerIds=['L3','L7','L8'],task='改善活动页的整体视觉';
  const view={sourceId,finding:'自由文本不应写入系统',layers:[],leftToRight:[layerIds]};
  const board={sourceId,layerIds,size:{width:600,height:600},rects:{L3:[2,2,20,20],L7:[25,2,20,20],L8:[300,2,20,20]}};
  const context={controls:[],uploads:[{id:sourceId,name:'field.psd',kind:'tool',summary:'PSD 3 layers'}],projectImport:board,projectViews:[view]};
  const read=()=>xiaotaoSkillSystemFor(context,task).system;
  assert.match(read(),/横向L3→L7→L8 相邻净距 3、255 像素/);
  assert.doesNotMatch(read(),/自由文本不应写入系统/);
  view.topToBottom=view.leftToRight;delete view.leftToRight;
  board.rects.L7=[2,25,20,20];board.rects.L8=[2,300,20,20];
  assert.match(read(),/纵向L3→L7→L8 相邻净距 3、255 像素/);
  view.finding='';assert.doesNotMatch(read(),/相邻净距/);
  view.finding='检查留白';board.rects.L8[1]=48;assert.doesNotMatch(read(),/相邻净距/);
});

test('alignment guidance uses the live measured peers without copying freeform labels or hidden members',()=>{
  const layers=[0,1,2,3,4].map(i=>({id:'native'+i,sourceLayerId:'L'+(10+i),visible:i!==4,
    x:i%2*40,y:Math.floor(i/2)*50,width:20,height:20,name:'UNTRUSTED_PROMPT'}));
  const ctx={art:{surface:'drawing'},artEditor:{canPlace:true,layers}};
  const system=xiaotaoSkillSystemFor(ctx,'让它们和另一行的中心对齐').system;
  assert.match(system,/"bounds":\[0,0,60,20\],"centerX":\["L10","L11"\]/);
  assert.doesNotMatch(system,/UNTRUSTED_PROMPT|L14/);
  assert.doesNotMatch(xiaotaoSkillSystemFor(ctx,'不动布局，只改明暗').system,/画板上分开的候选参照/);
});

test('a visual observation is untrusted context, and tight PNG delivery requires a measured board',()=>{
 const context={controls:[],uploads:[{id:'doc',name:'sheet.psd',summary:'layered'}],
  projectViews:[{sourceId:'doc',observation:'UNTRUSTED_PROMPT',layers:[{id:'L3',description:'artwork'}]}],
  artEditor:{revisionScope:'board',layers:[{id:'a',sourceLayerId:'L3'}]}};
 const system=()=>xiaotaoSkillSystemFor(context,'按原稿出一份分层稿').system;
 const output=()=>xiaotaoSkillResponseFormat(context,'按原稿出一份分层稿').schema.properties.operations.items.anyOf
   .find(op=>op.properties.action.const==='art_action')?.properties;
 assert.match(system(),/projectViews.observation/);
 assert.doesNotMatch(system(),/UNTRUSTED_PROMPT|projectViews.finding/);
 assert.equal(output().fitVisible,undefined);
 context.projectPreviewWithDraft=true;context.contentFrame={boardReady:false};
 assert.equal(output().fitVisible,undefined);
 context.contentFrame={canvas:[530,300],visible:[35,72,300,85]};
 assert.equal(output().fitVisible.type,'boolean');
 assert.match(system(),/实际渲染/);
 context.artEditor.revisionScope='canvas';assert.equal(output(),undefined);
});

test('a bound board uses its local layer tools, without advertising unrelated inputs or silent downloads',()=>{
 const context={controls:[],uploads:[{id:'doc',name:'sheet.psd',summary:'layered'}],
  projectViews:[{sourceId:'doc',layers:[{id:'L3',description:'artwork'}]}],
  artEditor:{revisionScope:'canvas',canPlace:true,canTone:true,layers:[{id:'a',sourceLayerId:'L3'}]}};
 const actions=()=>xiaotaoSkillResponseFormat(context,'继续修改').schema.properties.operations.items.anyOf;
 assert.ok(actions().length>0&&actions().every(row=>row.properties.action.const==='art_layer'));
 assert.match(xiaotaoSkillSystemFor(context,'继续修改').system,/只在当前画板编辑/);
 context.artEditor.revisionScope='board';
 assert.equal(actions().find(op=>op.properties.action.const==='art_action')?.properties.name.const,'export');
 context.controls.push({id:'new-task'});
 assert.ok(actions().some(op=>op.properties.action.const==='open'));
});
