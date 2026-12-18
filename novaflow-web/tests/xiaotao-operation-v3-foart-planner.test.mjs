import {createHash} from 'node:crypto';
import test from 'node:test';
import {postRunningHubResponses} from '../packages/shared/src/runninghub-llm.mjs';
import assert from 'node:assert/strict';
import {createXiaotaoV3FoartPlanner as create} from '../packages/shared/src/xiaotao-operation-v3-foart-planner.mjs';
import {ceilXiaotaoLedgerCredit} from '../packages/shared/src/xiaotao-decimal-usage.mjs';

const actor={userId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sessionId:'session'},nonce='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',model='xai/grok-4.7';
const schema='nf.foart.tool-plan.v1',secret=Buffer.alloc(32,7),context=()=>({schema,controls:[],projectName:'SYNTHETIC PRIVATE PROJECT'});
const intent=()=>({message:'Open the animation workspace, then report the state.',history:[],promptLanguage:'zh-CN'});
const planOpen=()=>({schema,status:'act',reply:'Opening animation.',operations:[{action:'open',surface:'animation'}]});
const planDone=()=>({schema,status:'done',reply:'The animation workspace is open.',operations:[]});
const provider=()=>({apiKey:'fixture',model,configRevision:'1',pricingSnapshotReady:true,creditConfig:{},operationTextChatV3:true,operationFoartOpenV3:true,operationFoartGeneralV3:true});
function ledger(){
  const operations=new Map(),calls=[];
  const rpc=async(name,args)=>{
    calls.push({name,args:structuredClone(args)});const id=args.p_operation_id;
    if(name==='claim_xiaotao_operation_route_v3')return {route:'v3',idempotent:false};
    if(name==='reserve_xiaotao_operation_stage_v3'){
      if(operations.has(id))return {status:'reserved',idempotent:true};
      operations.set(id,{status:'open',snapshot:{status:'open',policy_version:args.p_policy_version,policy_snapshot_text:args.p_policy_snapshot_text,
        expected_config:args.p_expected_config,phase_cap:args.p_expected_cap,round_mode:args.p_round_mode},stages:new Map([[args.p_phase_id,{status:'reserved'}]])});
      return {status:'reserved',idempotent:false};
    }
    const operation=operations.get(id);if(!operation)throw Error('missing operation');
    if(name==='get_xiaotao_operation_snapshot_v3')return operation.snapshot;
    if(name==='mark_xiaotao_operation_stage_dispatched_v3'){
      const stage=operation.stages.get(args.p_phase_id);if(stage.status!=='reserved')return {status:stage.status,first_dispatch:false};
      stage.status='dispatched';return {status:'dispatched',first_dispatch:true};
    }
    if(name==='reject_xiaotao_operation_stage_v3'){
      const stage=operation.stages.get(args.p_phase_id);if(stage.status!=='dispatched')return {status:stage.status};
      stage.status='rejected';return {status:'rejected'};
    }
    if(name==='record_xiaotao_operation_stage_usage_v3'){
      const stage=operation.stages.get(args.p_phase_id);if(stage.status!=='dispatched')throw Error('not dispatched');
      stage.status='recorded';stage.raw=args.p_raw_credits;return {status:'recorded'};
    }
    if(name==='record_xiaotao_foart_plan_v3'){
      const stage=operation.stages.get(args.p_phase_id);if(stage?.status!=='recorded')throw Error('not recorded');
      operation.journal={recorded:true,sequence:args.p_sequence,userId:args.p_user_id,sessionId:args.p_session_id,operationId:id,
        model:args.p_model,policyVersion:args.p_policy_version,intentHash:args.p_intent_hash,planHash:args.p_plan_hash,contextHash:args.p_context_hash,surface:args.p_surface};
      return {status:'recorded',planHash:args.p_plan_hash,idempotent:false};
    }
    if(name==='load_xiaotao_foart_plan_v3')return operation.journal;
    if(name==='claim_xiaotao_foart_next_v3'){
      if(operation.stages.has(args.p_phase_id))return {status:'reserved',first:false,phaseId:args.p_phase_id,estimatedCredits:args.p_estimated_credits};
      operation.stages.set(args.p_phase_id,{status:'reserved'});return {status:'reserved',first:true,phaseId:args.p_phase_id,estimatedCredits:args.p_estimated_credits};
    }
    if(name==='finalize_xiaotao_operation_v3_refund'){args={...args,p_outcome:'cancel',refund:true};name='finalize_xiaotao_operation_v3';}if(name==='finalize_xiaotao_operation_v3'){
      if(operation.status==='settled')return {...operation.receipt,idempotent:true};
      if([...operation.stages.values()].some(s=>s.status==='dispatched'))return {status:'pending-reconciliation'};
      const raw=[...operation.stages.values()].reduce((sum,s)=>sum+(s.raw||0),0);operation.status='settled';
      const decimal=JSON.parse(operation.snapshot.policy_snapshot_text).config.xiaotao_online.credit_amount_policy==='decimal-v1';
      operation.snapshot.status='settled';operation.receipt={status:'settled',outcome:args.p_outcome,charged:args.refund?0:raw>0?(decimal?ceilXiaotaoLedgerCredit(String(raw)):Math.max(1,Math.ceil(raw))):0,uncollected:0};return operation.receipt;
    }
    throw Error('unexpected RPC '+name);
  };
  return {rpc,calls,operations};
}
function result(plan,selectedModel=model){return {data:{model:selectedModel,status:'completed',finish_reason:'stop',usage:{billing_token_usage_invalid:false,input_tokens:80,output_tokens:20,total_tokens:100,input_tokens_details:{cached_tokens:0}},
  output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(plan)}]}]}};}
async function fixture(plans=[planOpen(),planDone()],initialContext=context(),options={}){
  const db=ledger();let providerCalls=0;
  const selectedModel=options.model||model;
  const configured=options.provider||provider();
  const service=create({enabled:true,foartGeneralEnabled:options.general!==false,secret,loadProvider:async()=>configured,rpc:db.rpc,infer:async request=>{
    assert.equal(request.maxRetries,0);assert.equal(request.model,selectedModel);options.onInfer?.(request);const next=plans[providerCalls++];if(next instanceof Error)throw next;if(next.noUsage)return {data:{model:selectedModel}};return result(next,selectedModel);}});
  const shared={actor,originalIntent:options.intent||intent(),initialContext,isCurrent:async()=>true};
  const prepared=await service.prepare({...shared,nonce,model:selectedModel});
  return {db,service,shared,prepared,get providerCalls(){return providerCalls;}};
}
test('a scoped media plan waits for a complete RunningHub response and final usage before releasing actions',async()=>{
  const originalIntent={...intent(),skillRules:true,message:'取消配乐，只做2秒光弧音效'};
  const initialContext={schema,controls:[],media:{active:true,sub:'audio'},mediaActions:['generate_sfx'],
    resumeAfter:'scope_change',workProgress:{completed:['generate_video'],only:'generate_sfx',outstanding:'generate_sfx'}};
  const plan={schema,status:'act',reply:'补音效。',operations:[{action:'media',operation:{action:'generate_sfx',target:'audio',prompt:'光弧掠过',seconds:2}}]};
  for(const outcome of ['complete','truncated','missing usage','json']){
    const db=ledger(),sent=[],started=Promise.withResolvers();
    let writer;
    const fetchImpl=async(url,options)=>{
      sent.push(JSON.parse(options.body));
      if(outcome==='json')return Response.json({model,choices:[{message:{content:JSON.stringify(plan)},finish_reason:'stop'}],
        usage:{prompt_tokens:80,completion_tokens:20,total_tokens:100}});
      return new Response(new ReadableStream({start(controller){writer=controller;started.resolve();}}),
        {headers:{'content-type':'text/event-stream'}});
    };
    const service=create({enabled:true,foartGeneralEnabled:true,secret,loadProvider:async()=>provider(),rpc:db.rpc,
      infer:request=>postRunningHubResponses({...request,fetchImpl,config:{apiKey:'fixture',baseUrl:'https://llm.runninghub.ai/v1',model}})});
    const shared={actor,originalIntent,initialContext,isCurrent:async()=>true};
    const prepared=await service.prepare({...shared,nonce,model});
    const running=service.start({...shared,operationToken:prepared.token});
    if(outcome!=='json'){
      await started.promise;
      const send=chunk=>writer.enqueue(new TextEncoder().encode('data: '+JSON.stringify({model,...chunk})+'\n\n'));
      const text=JSON.stringify(plan);
      send({choices:[{delta:{content:text.slice(0,40)}}]});
      send({choices:[{delta:{content:text.slice(40)},finish_reason:'stop'}]});
      await new Promise(resolve=>setImmediate(resolve));
      assert.ok(!db.calls.some(c=>c.name==='record_xiaotao_foart_plan_v3'));
      if(outcome!=='missing usage')send({choices:[],usage:{prompt_tokens:80,completion_tokens:20,total_tokens:100}});
      if(outcome!=='truncated')writer.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
      writer.close();
    }
    const reply=await running;
    assert.equal(sent.length,1);
    assert.equal(sent[0].stream,true);
    assert.equal(sent[0].stream_options.include_usage,true);
    const valid=outcome==='complete'||outcome==='json';
    assert.equal(reply.ok,valid,outcome);
    assert.equal(db.calls.filter(c=>c.name==='record_xiaotao_foart_plan_v3').length,valid?1:0);
    if(!valid)assert.equal(reply.receipt.charged,0);
  }
});
test('operation planner remains closed without trusted server assembly',async()=>{
  await assert.rejects(create().prepare({}),e=>e.code==='operation-billing-disabled');
});
test('first planner stage reserves using its frozen decimal policy, while legacy remains integer',async()=>{
  const deepseek='deepseek/deepseek-v4.1-flash-1214';
  // Use a small synthetic multiplier: the Foart system prompt is deliberately
  // long, so the real-rate estimate may legitimately exceed one credit.
  const config={credits_per_usd:1,xiaotao_online:{markup:1.5,enabled_models:[deepseek],credit_amount_policy:'decimal-v1',credit_precision:6,credit_rounding:'ceil',minimum_positive_credits:0}};
  const decimalProvider={...provider(),model:deepseek,operationTextChatV3:true,operationFoartOpenV3:true,operationDecimalCreditsV1:true,operationDecimalLedgerReady:true,creditConfig:config};
  const f=await fixture([planOpen()],context(),{model:deepseek,provider:decimalProvider});
  assert.equal((await f.service.start({...f.shared,operationToken:f.prepared.token})).ok,true);
  const reserve=f.db.calls.find(row=>row.name==='reserve_xiaotao_operation_stage_v3');
  assert.equal(JSON.parse(reserve.args.p_policy_snapshot_text).config.xiaotao_online.credit_amount_policy,'decimal-v1');
  assert.ok(reserve.args.p_estimated_credits>0 && reserve.args.p_estimated_credits<1);
  const legacy=await fixture([planOpen()]);
  assert.equal((await legacy.service.start({...legacy.shared,operationToken:legacy.prepared.token})).ok,true);
  const legacyHold=legacy.db.calls.find(row=>row.name==='reserve_xiaotao_operation_stage_v3').args.p_estimated_credits;
  assert.ok(Number.isSafeInteger(legacyHold) && legacyHold>=1);
});
test('one open plus one completed plan is one operation, with no project prose in journal',async()=>{
  const f=await fixture(),first=await f.service.start({...f.shared,operationToken:f.prepared.token});
  assert.equal(first.ok,true);assert.equal(first.toolPlan.operations[0].action,'open');assert.equal(first.billing.status,'pending');
  const journal=f.db.calls.find(x=>x.name==='record_xiaotao_foart_plan_v3');assert.ok(journal);assert.ok(!JSON.stringify(journal).includes('PRIVATE'));
  const args={...f.shared,operationToken:f.prepared.token,previousContext:context(),continuationToken:first.continuationToken,
    receipt:{action:'open',phase:'opened',surface:'animation'},context:context()};
  const done=await f.service.resume(args);assert.equal(done.ok,true);assert.equal(done.toolPlan.status,'done');assert.equal(done.receipt.charged,1);assert.equal(f.providerCalls,2);
  await assert.rejects(f.service.resume(args));assert.equal(f.providerCalls,2);
});
test('changed previous project context fails before another provider call',async()=>{
  const f=await fixture(),first=await f.service.start({...f.shared,operationToken:f.prepared.token});
  await assert.rejects(f.service.resume({...f.shared,operationToken:f.prepared.token,previousContext:{...context(),projectName:'other'},
    continuationToken:first.continuationToken,receipt:{action:'open',phase:'opened',surface:'animation'},context:context()}));
  assert.equal(f.providerCalls,1);
});
test('changing the initial context after prepare fails before provider dispatch',async()=>{
  const f=await fixture();
  const original=f.shared.initialContext;original.controls=[{id:'b',kind:'button',label:'Synthetic',enabled:true}];
  // The signed intent binds the initial context; a post-prepare change must fail.
  await assert.rejects(f.service.start({...f.shared,operationToken:f.prepared.token}));assert.equal(f.providerCalls,0);
});
test('explicit cancellation after the first known stage settles without another provider',async()=>{
  const f=await fixture(),first=await f.service.start({...f.shared,operationToken:f.prepared.token});assert.equal(first.ok,true);
  const receipt=await f.service.cancel({...f.shared,operationToken:f.prepared.token});assert.equal(receipt.outcome,'cancel');assert.equal(receipt.charged,1);assert.equal(f.providerCalls,1);
  const again=await f.service.cancel({...f.shared,operationToken:f.prepared.token});assert.equal(again.idempotent,true);assert.equal(again.charged,1);assert.equal(f.providerCalls,1);
});
test('a browser cancel cannot ask for a refund: the known stage is still charged',async()=>{
  const f=await fixture(),first=await f.service.start({...f.shared,operationToken:f.prepared.token});assert.equal(first.ok,true);
  const receipt=await f.service.cancel({...f.shared,operationToken:f.prepared.token,refund:true});assert.equal(receipt.outcome,'cancel');assert.equal(receipt.charged,1);
});
test('a provider failure on the first plan releases the hold at once and is not dispatched again',async()=>{
  const f=await fixture([new Error('synthetic timeout')]);
  const failed=await f.service.start({...f.shared,operationToken:f.prepared.token});
  assert.equal(failed.ok,false);assert.equal(failed.errorCode,'provider-failed');assert.equal(failed.receipt.status,'settled');assert.equal(failed.receipt.charged,0);
  const operation=[...f.db.operations.values()][0];assert.equal(operation.stages.get('foart_1').status,'rejected');assert.equal(operation.status,'settled');
  await assert.rejects(f.service.start({...f.shared,operationToken:f.prepared.token}),e=>e.code==='operation-status-unknown');
  assert.equal(f.providerCalls,1);
});
test('a provider failure on a later plan keeps the phases already used, like a browser cancel',async()=>{
  const f=await fixture([planOpen(),new Error('synthetic timeout')]);
  const first=await f.service.start({...f.shared,operationToken:f.prepared.token});
  const failed=await f.service.resume({...f.shared,operationToken:f.prepared.token,previousContext:f.shared.initialContext,continuationToken:first.continuationToken,receipt:{action:'open',surface:'animation',phase:'opened'},context:{...context(),surface:'animation'}});
  assert.equal(failed.errorCode,'provider-failed');assert.equal(failed.receipt.outcome,'cancel');assert.ok(failed.receipt.charged>0);
  assert.equal(f.db.calls.some(x=>x.name==='finalize_xiaotao_operation_v3_refund'),false);
});
test('a provider answer without usage closes the same way',async()=>{
  const f=await fixture([{noUsage:true}]);
  const failed=await f.service.start({...f.shared,operationToken:f.prepared.token});
  assert.equal(failed.errorCode,'provider-failed');assert.equal(failed.receipt.charged,0);
  assert.equal([...f.db.operations.values()][0].stages.get('foart_1').status,'rejected');
});
test('a stale hold is swept before the next plan, and a sweep failure blocks nothing',async()=>{
  const f=await fixture([planOpen()]);
  await f.service.start({...f.shared,operationToken:f.prepared.token});
  const names=f.db.calls.map(x=>x.name);
  assert.ok(names.indexOf('sweep_xiaotao_stale_dispatched_v3')>=0);
  assert.ok(names.indexOf('sweep_xiaotao_stale_dispatched_v3')<names.indexOf('reserve_xiaotao_operation_stage_v3'));
});
test('general operation runs any validated tool one step at a time and settles once',async()=>{
  const initial={...context(),controls:[{id:'fixture-input',kind:'input'},{id:'fixture-other',kind:'input'}]};
  const write={schema,status:'act',reply:'Change fields.',operations:[{action:'set_control',controlId:'fixture-input',value:'a'},{action:'set_control',controlId:'fixture-other',value:'b'}]};
  const f=await fixture([write,planDone()],initial,{general:true,provider:{...provider(),operationTextChatV3:true,operationFoartOpenV3:true,operationFoartGeneralV3:true}});
  const first=await f.service.start({...f.shared,operationToken:f.prepared.token});
  assert.equal(first.ok,true);assert.equal(first.toolPlan.operations.length,1);assert.equal(first.toolPlan.operations[0].controlId,'fixture-input');
  assert.equal(f.db.calls.find(x=>x.name==='record_xiaotao_foart_plan_v3').args.p_surface,'tools');
  const args={...f.shared,operationToken:f.prepared.token,previousContext:initial,continuationToken:first.continuationToken,context:initial};
  await assert.rejects(f.service.resume({...args,receipt:{action:'set_control',previewUrl:'data:image/png;base64,AAAA'}}),e=>e.code==='foart-media-consent-required');
  const done=await f.service.resume({...args,receipt:{action:'set_control',phase:'applied'}});
  assert.equal(done.ok,true);assert.equal(done.toolPlan.status,'done');assert.equal(done.receipt.outcome,'success');assert.equal(f.providerCalls,2);
});
test('general operation stays closed unless both the server switch and the policy opt in',async()=>{
  const initial={...context(),controls:[{id:'fixture-input',kind:'input'}]};
  const write={schema,status:'act',reply:'Change a field.',operations:[{action:'set_control',controlId:'fixture-input',value:'changed'}]};
  for(const options of [{general:false},{provider:{...provider(),operationFoartGeneralV3:false}}]){
    const f=await fixture([write],initial,options),result=await f.service.start({...f.shared,operationToken:f.prepared.token});
    assert.equal(result.ok,false);assert.equal(result.errorCode,'foart-operation-unsupported');assert.equal(result.toolPlan,undefined);
  }
});

const files=['冰霜箭技能图标','火焰箭技能图标','闪电箭技能图标'].map((label,i)=>({
  kind:'image_generate',deliveryId:'image_'+(i+1),label,role:'图标'
}));
const imageContext=()=>({schema,controls:[{id:'model',kind:'select',value:'gpt',options:[{value:'gpt'},{value:'local'}]}],
  art:{surface:'drawing',mode:'txt2img',modelControlId:'model',count:1,references:[]},
  workProgress:{completed:[],remaining:files}});
const imageIntent={...intent(),skillRules:true,message:'分开交付三个文件：一张冰霜箭技能图标、一张火焰箭技能图标、一张闪电箭技能图标。'};
const drawings=()=>({schema,status:'act',reply:'逐张制作。',operations:files.map(({deliveryId,label})=>({
  action:'image_generate',generationMode:'txt2img',deliveryId,prompt:label+'，石板底切角金边',useResult:false
}))});
test('complete image list settles one planning phase with all independent drawings and no open ticket',async()=>{
  for(const echo of [false,true]){
    const plan=drawings();
    if(echo)plan.operations.unshift({action:'set_control',controlId:'model',value:'gpt'});
    const f=await fixture([plan],imageContext(),{intent:imageIntent});
    const first=await f.service.start({...f.shared,operationToken:f.prepared.token});
    assert.equal(first.ok,true,JSON.stringify(first));
    assert.deepEqual(first.toolPlan.operations,drawings().operations);
    assert.equal(first.receipt.outcome,'success');
    assert.equal(first.receipt.status,'settled');
    assert.equal(first.continuationToken,undefined);
    assert.equal(f.providerCalls,1);
    const rows=f.db.calls.filter(row=>row.name==='record_xiaotao_foart_plan_v3');
    assert.equal(rows.length,1);
    assert.equal(rows[0].args.p_surface,'drawing');
    assert.equal(rows[0].args.p_plan_hash,createHash('sha256').update(JSON.stringify(first.toolPlan)).digest('hex'));
    assert.doesNotMatch(JSON.stringify(rows),/石板底|冰霜箭/);
    assert.equal(f.db.calls.filter(r=>r.name==='finalize_xiaotao_operation_v3').length,1);
  }
});
test('only a complete independent set may finish planning early, invalid sets do not release any step',async()=>{
  for(const change of [
    p=>p.operations.splice(1,1),
    p=>p.operations[1]=p.operations[0],
    p=>p.operations[2].count=2,
    p=>p.operations[0].prompt='无法识别的作品',
    p=>p.operations.unshift({action:'set_control',controlId:'model',value:'local'}),
    p=>p.operations.unshift({action:'set_control',controlId:'model',value:'gpt',extra:'invalid'}),
  ]){
    const plan=drawings();change(plan);
    const f=await fixture([plan],imageContext(),{intent:imageIntent});
    const response=await f.service.start({...f.shared,operationToken:f.prepared.token});
    assert.equal(response.errorCode,'operation-planner-incomplete',JSON.stringify(response));
    assert.equal(response.toolPlan,undefined);
    assert.equal(response.receipt.charged,0);
    assert.equal(f.db.calls.some(r=>r.name==='record_xiaotao_foart_plan_v3'),false);
  }
});
test('drawing lists preserve the normal single step path without Skills or with dependent tools',async()=>{
  for(const options of [{intent:intent()},{intent:imageIntent,single:true}]){
    const plan=drawings();
    if(options.single)plan.operations=plan.operations.slice(0,1);
    const f=await fixture([plan],imageContext(),options);
    const first=await f.service.start({...f.shared,operationToken:f.prepared.token});
    assert.equal(first.toolPlan.operations.length,1);
    assert.equal(first.billing.status,'pending');
    assert.ok(first.continuationToken);
  }
});

test('a declared audio pair settles one planner phase without a continuation ticket and rejects unrelated steps',async()=>{
  const ctx={schema,controls:[],media:{active:true,sub:'video'},mediaActions:['generate_music','generate_sfx'],resumeAfter:'audio_list',
    workProgress:{planAudioPair:true,completed:['generate_video'],remaining:[
      {kind:'generate_music',label:'配乐',seconds:30},{kind:'generate_sfx',label:'音效',seconds:2}]}};
  const plan={schema,status:'act',reply:'制作两份独立音频。',operations:ctx.workProgress.remaining.map(row=>({
    action:'media',operation:{action:row.kind,target:'audio',prompt:row.label,seconds:row.seconds,count:1,...(row.kind==='generate_music'?{bpm:90,loop:false}:{})}
  }))};
  const input={...intent(),skillRules:true,message:'分开交付一段30秒配乐和2秒音效。'};
  for(const change of [null, c=>delete c.workProgress.planAudioPair,c=>c.workProgress.completed.push('generate_music'),
    c=>c.workProgress.remaining[1].requires='generate_music',(c,p)=>p.operations[1].operation.loop=true,(c,p)=>p.operations.reverse().at(0).operation.count=3,
    (c,p)=>p.operations[1]=p.operations[0]]){
    const snap=structuredClone(ctx),answer=structuredClone(plan);
    change?.(snap,answer);
    const f=await fixture([answer],snap,{intent:input});
    const first=await f.service.start({...f.shared,operationToken:f.prepared.token});
    const records=f.db.calls.filter(row=>row.name==='record_xiaotao_foart_plan_v3');
    assert.equal(f.providerCalls,1);
    assert.equal(first.continuationToken,undefined);
    if(change){
      assert.equal(first.ok,false);
      assert.equal(records.length,0);
    }else{
      assert.equal(first.ok,true,JSON.stringify(first));
      assert.equal(first.receipt.outcome,'success');
      assert.deepEqual(first.toolPlan.operations,plan.operations);
      assert.equal(records.length,1);
      assert.equal(records[0].args.p_surface,'audio');
      assert.equal(records[0].args.p_plan_hash,createHash('sha256').update(JSON.stringify(first.toolPlan)).digest('hex'));
    }
  }
});

test('only a terminal project edit with a verified source can return all local steps after settlement',async()=>{
  const sourceId='upload-0';
  const base={...context(),uploads:[{id:sourceId,name:'design.psd',kind:'tool',summary:'PSD 2 layers'}],
    projectImport:{sourceId,layerIds:['L1','L2']},projectViews:[{sourceId,layers:[{id:'L2',description:'蓝色图案'}]}]};
  for(const mode of ['import','native','missing','more','legacy','unrelated']){
    const ctx=structuredClone(base);
    const operations=[{action:'psd',operation:'open',uploadId:sourceId},
      {action:'art_layer',operation:'visibility',layerId:'L2',visible:false},
      {action:'art_action',name:'export',format:'png'}];
    if(mode==='native'){
      operations.shift();operations[0].layerId='native2';
      ctx.artEditor={busy:false,layers:[{id:'native2',visible:true}]};delete ctx.projectImport;
    }
    if(mode==='missing')delete ctx.projectViews;
    if(mode==='unrelated')ctx.projectViews[0].sourceId='upload-2';
    const input={...intent(),message:'隐藏蓝色图层再导出 PNG。',...(mode==='legacy'?{}:{skillRules:true})};
    let streaming;
    const f=await fixture([{schema,status:'act',reply:'隐藏蓝色图层再导出。',operations,remainingGoals:mode==='more'?['再导出工程']:[]}],
      ctx,{intent:input,onInfer:req=>{streaming=typeof req.onDelta==='function';}});
    const first=await f.service.start({...f.shared,operationToken:f.prepared.token});
    assert.equal(streaming,mode!=='legacy'&&mode!=='missing',mode);
    const complete=mode==='import'||mode==='native';
    assert.equal(first.toolPlan.operations.length,complete?operations.length:1,mode);
    assert.equal(!!first.continuationToken,!complete);
    assert.equal(f.providerCalls,1);
    assert.equal(f.db.calls.filter(r=>r.name==='finalize_xiaotao_operation_v3').length,complete?1:0);
  }
});

test('only complete independent local packages can share a single terminal planner stage',async()=>{
  const sourceId='upload-0',ctx={...context(),uploads:[{id:sourceId,name:'local.psd',kind:'tool'}],
    projectImport:{sourceId,layerIds:['L1','L2','L3']},projectTools:[{name:'image_format_convert',formats:['webp','png']}]};
  for(const done of [true,false]){
    const operations=['webp','png'].map((targetFormat,i)=>({action:'psd',operation:'extract',uploadId:sourceId,
      layers:i?['L3']:['L1','L2'],nextTool:'image_format_convert',targetFormat,download:true}));
    const input={...intent(),message:'分开打包给我。',skillRules:true};
    const f=await fixture([{schema,status:'act',reply:'按组处理。',operations,remainingGoals:done?[]:['继续做样张']}],ctx,{intent:input});
    const result=await f.service.start({...f.shared,operationToken:f.prepared.token});
    assert.equal(result.toolPlan.operations.length,done?2:1);
    assert.equal(!!result.continuationToken,!done);
    assert.equal(f.providerCalls,1);
    assert.equal(f.db.calls.filter(r=>r.name==='finalize_xiaotao_operation_v3').length,done?1:0);
  }
});
