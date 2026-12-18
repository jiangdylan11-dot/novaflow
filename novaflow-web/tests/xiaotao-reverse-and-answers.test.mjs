import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {normalizeCreditConfig} from '../packages/shared/src/feature-credits.mjs';
import {FOART_TOOL_SCHEMA,validateFoartPlan} from '../packages/shared/src/foart-tool-plan.mjs';

// Controller test with synthetic data; no account, model or network is used.
const read=name=>readFileSync(new URL('../renderer/'+name,import.meta.url),'utf8');
const MODEL='deepseek/deepseek-v4.1-flash-1214';
const png=name=>'data:image/png;base64,'+Buffer.from(name).toString('base64');
const clarify=reply=>({ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'clarify',reply,operations:[]}}});
const done=reply=>({ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'reply',reply,operations:[]}}});
async function fixture({refs=[],prompt='',foart=[],chat=[],onPreview}={}) {
  const root={console,crypto:webcrypto,AbortController,setTimeout,clearTimeout,btoa:value=>Buffer.from(value,'binary').toString('base64')};
  root.window=root;createContext(root);
  runInContext(read('xiaotao-prompt-source.js'),root);runInContext(read('xiaotao-upload.js'),root);runInContext(read('xiaotao-art-agent.js'),root);
  const rtState={active:true,prompt,mode:'img2img'};
  root.__NovaFlowArtGenerate={state:rtState,capturePrompt(){},references:()=>refs,capturePromptSourceGuard:()=>({isCurrent:()=>true}),
    captureContext:()=>({generationSurface:'drawing',state:rtState,routeRevision:1,references:refs})};
  root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA,validateFoartPlan,foartAnimationExportAllowed:()=>true,foartUnsupportedMediaAnalysis:()=>false};
  root.NovaFlowFoartTools={setUploads(){},capture:()=>({schema:FOART_TOOL_SCHEMA,controls:[]}),settlePending:async()=>null,images:async()=>[]};
  const config=normalizeCreditConfig({});
  Object.assign(config.xiaotao_online,{billing_scope:'operation',minimum_positive_credits:1,operation_text_chat_v3:true,operation_vision_chat_v3:true,operation_foart_open_v3:true});
  const policy={version:'sha256:'+'a'.repeat(64),expiresAt:Date.now()+60000,defaultModel:'xai/grok-4.7',config,models:[{id:'xai/grok-4.7',available:true},{id:MODEL,available:true}]};
  const chats=[],starts=[];
  const extra={};const api=()=>({...extra,captureFoartBillingOwner:()=>({owner:'test-user',current:()=>true}),captureFoartSessionGuard:()=>()=>true,
    onlineBusinessAvailableSync:()=>true,artAgentStop:async()=>({ok:true}),artAgentStatus:async()=>({ok:true}),companionPricing:async()=>({ok:true,policy}),
    artAgentChat:async payload=>{chats.push(payload);const next=chat.shift();if(!next)throw Error('unexpected chat');
      if(typeof next==='function')return next(payload);
      return {ok:true,data:{reply:next,history:[...payload.history,{role:'user',content:payload.message},{role:'assistant',content:next}].slice(-12)}};},
    foartOperationStart:async payload=>{starts.push(payload);const next=foart.shift();if(!next)throw Error('unexpected planner call');return next;}});
  const bridge={clearPrepared(){},hasResult:()=>false,async captureChat({drawingPreview,includeDrawingReferences}={}){
    return {artContext:{surface:'drawing'},images:includeDrawingReferences?refs.map((ref,i)=>({source:i+1,role:ref.drawingRole,dataUrl:ref.dataUrl,name:ref.name})):[],drawingPreview};}};
  const c=root.NovaFlowXiaotaoArtAgent.createController({bridge,api,onPreview});
  assert.equal(c.setModel('xai/grok-4.7'),true);await c.refreshPricingPolicy();
  return {c,chats,starts,root,tools:root.NovaFlowFoartTools,api:extra,setPrompt:value=>{rtState.prompt=value;}};
}
const refs=()=>[{name:'a.png',dataUrl:png('a'),drawingRole:'subject'},{name:'b.png',dataUrl:png('b'),drawingRole:'style'}];

test('online chat previews are transient and a stopped turn ignores late chunks',{timeout:3000},async()=>{
  for (const stop of [false,true]) {
    const first=Promise.withResolvers(),finish=Promise.withResolvers(), previews=[];
    const f=await fixture({refs:refs(),onPreview:text=>previews.push(text),chat:[async payload=>{
      first.resolve(payload);
      return finish.promise;
    }]});
    const pending=f.c.send('你好');
    const payload=await first.promise;
    assert.equal(payload.images.length,0);
    payload.onDelta('你');
    payload.onDelta('好');
    assert.deepEqual(previews,['你','你好']);
    assert.equal(f.c.state.messages.some(row=>row.role==='assistant'),false);
    if(stop){
      await f.c.stop();
      payload.onDelta('迟到');
      assert.equal(previews.at(-1),'');
    }
    finish.resolve({ok:true,data:{reply:'你好。',history:[]}});
    assert.equal(await pending,!stop);
    assert.equal(previews.at(-1),'');
    assert.deepEqual(Array.from(f.c.state.messages.filter(row=>row.role==='assistant'),row=>row.content),stop?[]:['你好。']);
  }
});

test('反推@参考图N sends only that picture through image chat, never the tool planner',async()=>{
  const f=await fixture({refs:refs(),chat:['一位女孩站在海边']});
  assert.equal(await f.c.send('反推@参考图2'),true);
  assert.equal(f.starts.length,0);assert.equal(f.chats.length,1);
  assert.deepEqual(Array.from(f.chats[0].images,image=>image.dataUrl),[png('b')]);
  assert.match(f.chats[0].message,/提示词/);
  assert.equal(f.c.state.messages.at(-1).content,'一位女孩站在海边');
});
test('反推 with no picture stops before any request',async()=>{
  const f=await fixture();
  assert.equal(await f.c.send('反推@参考图1'),false);
  assert.equal(f.chats.length+f.starts.length,0);assert.match(f.c.state.error,/没有找到要反推的图片/);
});
test('a pointed reply to a planner question keeps the earlier request, with or without a page prompt',async()=>{
  for(const prompt of ['','一位女孩站在海边']){
    const f=await fixture({refs:refs(),prompt,foart:[clarify('要换成什么衣服？'),done('好的')]});
    await f.c.send('帮我把图1的衣服换掉');
    assert.equal(f.c.state.status,'等待补充需求');
    await f.c.send('换成黑色的吊带背心');
    assert.equal(f.starts.length,2);
    assert.match(f.starts[1].message,/帮我把图1的衣服换掉[\s\S]*用户回答：换成黑色的吊带背心/);
    assert.doesNotMatch(f.c.state.status,/提示词来源/);
  }
});
test('a request for details with no question mark still waits for the answer',async()=>{
  const ask='参考图1已收到，但还没说明要换成什么衣服。请告诉我新衣服的款式（例如白色衬衫、红色连衣裙、黑色西装），以及是否保留原图的姿势、背景和人物特征，我就用图生图直接改。';
  const f=await fixture({refs:refs(),prompt:'一位女孩站在海边',foart:[done(ask),done('好的')]});
  await f.c.send('帮我把图1的衣服换掉');
  await f.c.send('换成黑色的吊带背心');
  assert.equal(f.starts.length,2);
  assert.match(f.starts[1].message,/帮我把图1的衣服换掉[\s\S]*用户回答：换成黑色的吊带背心/);
});
test('a question asked in plain chat is answered through the tools with its context',async()=>{
  const f=await fixture({refs:refs(),chat:['你想把衣服换成什么样？'],foart:[done('好的')]});
  await f.c.send('这件衣服是不是不太好看？');
  await f.c.send('黑色的吊带背心');
  assert.equal(f.starts.length,1);
  assert.match(f.starts[0].message,/这件衣服是不是不太好看？[\s\S]*用户回答：黑色的吊带背心/);
});
test('an edit request with no prompt anywhere goes to the tools instead of asking for a prompt',async()=>{
  const f=await fixture({refs:refs(),foart:[done('好的')]});
  await f.c.send('换成黑色的吊带背心');
  assert.equal(f.starts.length,1);assert.doesNotMatch(f.c.state.status,/提示词来源/);
});
test('asking to optimize an empty prompt still asks for the prompt',async()=>{
  const f=await fixture({refs:refs()});
  await f.c.send('优化提示词');
  assert.equal(f.starts.length+f.chats.length,0);assert.match(f.c.state.status,/提示词来源/);
});
test('filling the page after being asked for a prompt just runs the new request',async()=>{
  const f=await fixture({refs:refs()});
  await f.c.send('优化提示词');
  f.setPrompt('换成黑色的吊带背心');
  await f.c.send('优化提示词');
  assert.doesNotMatch(f.c.state.error,/已变化/);
});
test('a prompt written in the message wins over the page, with no source question',async()=>{
  const f=await fixture({refs:refs(),prompt:'海边的女孩',foart:[done('好的')]});
  await f.c.send('优化提示词：森林里的男孩');
  assert.doesNotMatch(f.c.state.status,/提示词来源/);
});
test('a rewrite plus generate goes to the tools as one request',async()=>{
  const f=await fixture({refs:refs(),prompt:'海边的女孩',foart:[done('好的')]});
  await f.c.send('再换成红色连衣裙，直接生成');
  assert.equal(f.starts.length,1);assert.equal(f.c.state.error,'');
});
test('a rejected plan is retried with the rules, then explained plainly',async()=>{
  const rejected={ok:false,providerSubmitted:true,billingConfirmed:true,data:{quota:{status:'settled',settled_credits:0}},errorCode:'operation-planner-incomplete',error:'操作未完成，请查看实际扣分。'};
  const f=await fixture({refs:refs(),foart:[rejected,done('好的')]});
  await f.c.send('帮我找一下配音工具');
  assert.equal(f.starts.length,2);assert.match(f.starts[1].message,/不符合工具规则/);assert.equal(f.c.state.error,'');
  const g=await fixture({refs:refs(),foart:[rejected,rejected,rejected]});
  await g.c.send('帮我找一下配音工具');
  assert.equal(g.starts.length,3);assert.match(g.c.state.error,/换个说法/);
});
test('a mask tool hands the brush to the user instead of failing',async()=>{
  const f=await fixture({refs:refs(),foart:[{ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'act',reply:'开始',operations:[{action:'open',surface:'drawing'}]},foartOperationSession:{opaque:true}}}]});
  let settled=false;
  f.tools.settlePending=async()=>{if(settled||!f.starts.length)return null;settled=true;return {action:'art_action',phase:'returned',name:'cutout',message:'对象提取：在画板上绘制遮罩后再次点击按钮执行'};};
  f.tools.execute=async()=>({action:'open',phase:'opened',surface:'drawing',message:'已打开绘图工具'});
  await f.c.send('把图1的人物抠出来');
  assert.match(f.c.state.messages.at(-1).content,/智能抠图.*涂出/);assert.equal(f.c.state.error,'');
});
test('a planner timeout after a finished tool closes the turn on the real result',async()=>{
  const plan={ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'act',reply:'开始',operations:[{action:'open',surface:'drawing'}]},foartOperationSession:{opaque:true}}};
  const f=await fixture({refs:refs(),foart:[plan]});
  f.tools.execute=async()=>({action:'art_action',phase:'completed',name:'imageUpscale',label:'高清放大',message:'完成'});
  f.api.foartOperationResume=async()=>({ok:false,errorCode:20,error:'操作结果或账单状态待核对，请勿重复提交。'});
  await f.c.send('把图1高清放大');
  assert.equal(f.c.state.error,'');assert.match(f.c.state.messages.at(-1).content,/高清放大/);
});
test('a bare 不满意 after a video asks what to change, and the answer revises that video',async()=>{
  const f=await fixture({refs:refs(),foart:[done('好的')]});
  f.c.state.activeTask={executor:'foart',surface:'video',mode:'text_video',baseRequest:'做一个橘猫视频',revisions:[],status:'completed',outputs:[]};
  await f.c.send('不满意');
  assert.equal(f.starts.length,0);assert.match(f.c.state.messages.at(-1).content,/想改哪里/);
  await f.c.send('猫太小了');
  assert.equal(f.starts.length,1);assert.match(f.starts[0].message,/做一个橘猫视频[\s\S]*猫太小了/);
});
test('a mask tool is painted from a vision box and run again',async()=>{
  const plan=reply=>({ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'act',reply,operations:[{action:'art_action',name:'cutout'}]},foartOperationSession:{opaque:true}}});
  const f=await fixture({refs:refs(),foart:[plan('开始')],chat:['{"box":[0.2,0.2,0.4,0.3]}']});
  const ran=[];let settled=false;
  f.tools.capture=()=>({schema:FOART_TOOL_SCHEMA,controls:[{id:'control-1',kind:'canvas',label:'当前工具选区画布'}],artEditor:{tools:['cutout']}});
  f.root.NovaFlowSpineSplitBridge={getState:()=>({source:{dataUrl:png('a')}})};
  f.tools.settlePending=async()=>{if(settled||!ran.length)return null;settled=true;return {action:'art_action',phase:'opened',name:'cutout',message:'在画板上绘制遮罩后再次点击按钮执行'};};
  f.tools.execute=async op=>{ran.push(op.action);return op.action==='draw'?{action:'draw',phase:'applied'}:ran.filter(v=>v==='art_action').length>1?{action:'art_action',phase:'completed',name:'cutout',label:'智能抠图'}:{action:'art_action',phase:'started',name:'cutout'};};
  f.api.foartOperationResume=async()=>plan('再次执行');
  await f.c.send('把图1的人物抠出来');
  assert.deepEqual(Array.from(ran.slice(0,3)),['art_action','draw','art_action']);assert.equal(f.c.state.error,'');
});
test('a finished generation closes the turn without another planner round',async()=>{
  const plan={ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'act',reply:'开始',operations:[{action:'media',operation:{action:'generate_video',target:'video',prompt:'猫'}}]},foartOperationSession:{opaque:true}}};
  const f=await fixture({refs:refs(),foart:[plan]});let resumed=0;
  f.tools.capture=()=>({schema:FOART_TOOL_SCHEMA,controls:[],media:{active:true,sub:'video'}});
  f.tools.execute=async()=>({action:'media',phase:'completed',results:[{action:'generate_video',resources:[{name:'v.mp4'}]}]});
  f.api.foartOperationResume=async()=>{resumed++;return done('好的');};
  await f.c.send('做一个猫的视频');
  assert.equal(resumed,0);assert.equal(f.c.state.error,'');assert.match(f.c.state.messages.at(-1).content,/v\.mp4/);
});
test('a failed turn stays in this session context',async()=>{
  const f=await fixture({refs:refs(),foart:[{ok:false,error:'操作未完成'},done('好的')]});
  assert.equal(await f.c.send('把图1换成黑白'),false);
  await f.c.send('把图2也换成黑白');
  assert.ok(f.starts[1].history.some(row=>row.content==='把图1换成黑白'));
});
test('with no prompt node a hand-edited draft goes to the cheapest online model, even with another brain selected',async()=>{
  const {c,chats}=await fixture({chat:['```\nA cat walks.\n```']});
  assert.equal(await c.translateH3Online('翻译这段'),'A cat walks.');
  assert.equal(chats[0].modelId,MODEL);assert.equal(chats[0].expectedModelId,MODEL);assert.equal(chats[0].operationBillingV3,true);assert.equal(chats[0].history.length,0);
});
test('local reverse goes down the prompt path when the reference area has a picture',async()=>{
  const f=await fixture({refs:refs()});
  f.root.__NovaFlowArtGenerate.references=()=>refs();
  Object.assign(f.api,{promptAssistantGetStatus:async()=>({ok:true,result:{features:{qwen35CpuTrial:true}}}),qwenBusinessAvailableSync:()=>true});
  await f.c.calibrateLocalStatus();assert.equal(f.c.setModel('qwen3.5-9b-heretic'),true);
  await f.c.send('反推');
  assert.doesNotMatch(f.c.state.messages.map(m=>m.content).join('\n'),/本地模型看不到图片/);
});

test('a message sent while the tool loop is still running is refused instead of invalidating the loop',async()=>{
  // The planner call is the loop's first step; a send during it (a double click, a harness, an eager user) used to pass
  // once an inner prompt step had cleared `pending`, bump `serial`, and make the next charged step fail its selection check.
  const foart=[];let during=null,pendingDuring=null;
  const f=await fixture({refs:refs(),foart});
  foart.push(new Promise(resolve=>setTimeout(async()=>{pendingDuring=f.c.state.pending;during=await f.c.send('再来一次');resolve(done('好的'));},0)));
  assert.equal(await f.c.send('把这张图做成水彩风'),true);
  assert.equal(pendingDuring,true);assert.equal(during,false,'the second send is refused while the loop runs');
  assert.equal(f.starts.length,1);assert.equal(f.c.state.error,'');
});
