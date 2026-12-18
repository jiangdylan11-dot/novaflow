import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {createDomSandbox} from '../worker/src/comfy/dom-shim.mjs';

const version='sha256:'+'a'.repeat(64),fingerprint='sha256:'+'b'.repeat(64),model='xai/grok-4.7';
const operationId='cccccccc-cccc-4ccc-8ccc-cccccccccccc',accountA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',accountB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const prefix='novaflow.xiaotao-operation-recovery.v1:',authKey='novaflow.client.auth.session.v1';
const token=owner=>'nfs_'+Buffer.from(JSON.stringify({sub:owner,exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.synthetic';
const decimalTerms={credit_amount_policy:'decimal-v1',credit_precision:6,credit_rounding:'ceil',minimum_positive_credits:0};
const login=(storage,owner)=>storage.set(authKey,JSON.stringify({session:{token:token(owner)}}));
const payload=()=>({provider:'api',mode:'chat',requestId:'request_12345678',modelId:model,message:'PRIVATE PROMPT',history:[],artContext:{},
  pricingVersion:version,pricingExpiresAt:Date.now()+60000,expectedModelId:model,operationBillingV3:true});
function setup({storage=new Map(),owner=accountA,failStorage=false,execute,status,quote,pricing}={}){
  login(storage,owner);const calls=[];
  const localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>{if(failStorage&&key.startsWith(prefix))throw Error('synthetic storage failure');storage.set(key,value);},
    removeItem:key=>storage.delete(key),key:i=>[...storage.keys()][i]??null,get length(){return storage.size}};
  const sandbox=createDomSandbox({setTimeout:(fn,ms)=>setTimeout(fn,ms<=10000?1:ms),clearTimeout,Image:undefined,Response,Request,Blob,FormData,AbortSignal,AbortController,Event,
    crypto:{randomUUID:()=> 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'},location:{hash:'',pathname:'/',search:''},history:{replaceState(){}},
    localStorage,atob:s=>Buffer.from(s,'base64').toString('binary'),NovaFlowClientAuth:{hasPersistedSessionIdentity:()=>true},
    NOVAFLOW_WEB_CONFIG:{localAssistant:false,authUrl:'https://auth.test',controlUrl:'https://control.test'},
    fetch:async(url,init)=>{const path=String(url);calls.push({path,body:init.body});
      if(path.endsWith('/pricing'))return pricing?pricing():Response.json({ok:false});
      if(path.endsWith('/quote'))return quote?quote(init):Response.json({ok:true,quote:{pricingVersion:version,quoteFingerprint:fingerprint,modelId:model,estimatedCredits:7}});
      if(path.endsWith('/operation/prepare'))return Response.json({ok:true,operation:{operationId,token:'SYNTHETIC.TICKET',model,policyVersion:version}});
      if(path.endsWith('/operation/execute'))return execute?execute(init):Response.json({ok:true,reply:'ok',model,receipt:{status:'settled',outcome:'success',charged:1,uncollected:0}});
      if(path.endsWith('/operation/status'))return status?status(init):Response.json({ok:true,operation:{operationId,status:'pending-reconciliation'}});
      return Response.json({ok:true});}});
  runInContext(readFileSync(new URL('../renderer/novaflow-web-runtime.js',import.meta.url),'utf8'),createContext(sandbox));
  return {api:sandbox.electronAPI,calls,storage};
}
const plain=value=>JSON.parse(JSON.stringify(value));

test('chat reads fragmented Chinese SSE text before the terminal receipt and accepts JSON fallback',{timeout:3000},async()=>{
  const seen=Promise.withResolvers(), parts=[];
  let stream;
  const final={ok:true,reply:'桃子',model,receipt:{status:'settled',outcome:'success',charged:1,uncollected:0}};
  const f=setup({execute:init=>{
    assert.equal(init.headers.Accept,'text/event-stream');
    return new Response(new ReadableStream({start(controller){
      stream=controller;
      for(const byte of new TextEncoder().encode('data: {"delta":"桃"}\n\n')) controller.enqueue(Uint8Array.of(byte));
    }}),{headers:{'content-type':'text/event-stream'}});
  }});
  const pending=f.api.artAgentChat({...payload(),onDelta:text=>{parts.push(text);seen.resolve();}});
  await seen.promise;
  assert.deepEqual(parts,['桃']);
  stream.enqueue(new TextEncoder().encode('data: {"delta":"子"}\n\ndata: '+JSON.stringify({status:200,body:final})+'\n\n'));
  stream.close();
  const result=await pending;
  assert.equal(result.data.reply,'桃子');
  assert.equal(result.data.history.length,2);
  assert.deepEqual(parts,['桃','子']);
  const legacy=setup();
  assert.equal((await legacy.api.artAgentChat({...payload(),onDelta:assert.fail})).data.reply,'ok');
});

test('a session switch suppresses later stream chunks and the final message',async()=>{
  const received=[],storage=new Map();
  const f=setup({storage,execute:()=>new Response([
    {delta:'第一段'}, {delta:'第二段'},
    {status:200,body:{ok:true,reply:'最终回复',model,receipt:{status:'settled',outcome:'success',charged:1,uncollected:0}}}
  ].map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})});
  const result=await f.api.artAgentChat({...payload(),onDelta:text=>{
    received.push(text);
    login(storage,accountB);
  }});
  assert.deepEqual(received,['第一段']);
  assert.equal(result.ok,false);
  assert.equal(result.data?.reply,undefined);
});

test('a tool turn reuses a fresh policy only in the same session and still validates the quote',async()=>{
  const storage=new Map();
  const policy={version,expiresAt:Date.now()+60000,models:[{id:model,available:true}],
    config:{xiaotao_online:{billing_scope:'operation',minimum_positive_credits:1,operation_text_chat_v3:true,operation_foart_general_v3:true}}};
  const f=setup({storage,pricing:()=>Response.json({ok:true,policy}),quote:()=>Response.json({ok:false})});
  await f.api.companionPricing();
  const tool={...payload(),mode:'foart',foartContext:{schema:'nf.foart.tool-plan.v1',controls:[]}};
  const result=await f.api.foartOperationStart(tool);
  assert.equal(result.errorCode,'companion-pricing-changed');
  assert.deepEqual(f.calls.filter(row=>row.path.includes('/companion/')).map(row=>row.path.split('/').pop()),['pricing','quote']);
  login(storage,accountB);
  await f.api.foartOperationStart({...tool,requestId:'request_23456789'});
  assert.equal(f.calls.filter(call=>call.path.endsWith('/pricing')).length,2);
});

test('a disconnected preview has no final answer and does not redispatch',async()=>{
  const f=setup({execute:()=>new Response('data: {"delta":"部分"}\n\n',{headers:{'content-type':'text/event-stream'}})});
  const result=await f.api.artAgentChat({...payload(),onDelta:()=>{}});
  assert.equal(result.ok,false);
  assert.equal(result.billingUnknown,true);
  assert.equal(f.calls.filter(call=>call.path.endsWith('/execute')).length,1);
});

test('fractional operation quote, receipt, and recovered status preserve six-digit amounts',async()=>{
  const storage=new Map();
  const first=setup({storage,
    quote:()=>Response.json({ok:true,quote:{pricingVersion:version,quoteFingerprint:fingerprint,modelId:model,estimatedCredits:0.125}}),
    execute:()=>Response.json({ok:true,reply:'ok',model,receipt:{status:'settled',outcome:'success',charged:0.000001,uncollected:0}})});
  const response=await first.api.artAgentChat(payload());assert.equal(response.ok,true);assert.equal(response.data.quota.settled_credits,0.000001);assert.equal(response.data.quota.quote_estimated_credits,0.125);
  const key=prefix+accountA+':'+operationId;assert.equal(storage.has(key),false);
});

test('invalid precision or malformed fractional operation quote cannot dispatch',async()=>{
  for(const amount of [0.0000001,-1,10000000000,'0.1',null]){
    const current=setup({quote:()=>Response.json({ok:true,quote:{pricingVersion:version,quoteFingerprint:fingerprint,modelId:model,estimatedCredits:amount}})});
    const result=await current.api.artAgentChat(payload());assert.equal(result.ok,false);assert.equal(result.providerSubmitted,false);
    assert.equal(current.calls.some(x=>x.path.endsWith('/operation/prepare')),false);
  }
});
test('missing cache usage after dispatch is clearly pending and never retried or reported as refunded',async()=>{
  const storage=new Map(),key=prefix+accountA+':'+operationId;
  const f=setup({storage,
    quote:()=>Response.json({ok:true,quote:{pricingVersion:version,quoteFingerprint:fingerprint,modelId:model,estimatedCredits:0.125}}),
    execute:()=>Response.json({ok:false,errorCode:'operation-usage-unknown',receipt:{status:'pending-reconciliation'}})});
  const result=await f.api.artAgentChat(payload());assert.equal(result.ok,false);assert.equal(result.providerSubmitted,true);assert.equal(result.billingUnknown,true);
  assert.match(result.error,/可以再试一次/);assert.doesNotMatch(result.error,/待核|核对|勿重复|免费|退款|未扣/);
  assert.equal(f.calls.filter(x=>x.path.endsWith('/operation/status')).length,3);
  assert.equal(f.calls.filter(x=>x.path.endsWith('/operation/execute')).length,1);
  assert.equal(storage.has(key),false);
});
test('a chat answer lost in flight reports what the server settled',async()=>{
  const f=setup({
    quote:()=>Response.json({ok:true,quote:{pricingVersion:version,quoteFingerprint:fingerprint,modelId:model,estimatedCredits:0.125}}),
    execute:()=>new Response('cut off',{status:546}),
    status:()=>Response.json({ok:true,operation:{operationId,status:'settled',outcome:'cancel',charged:0,uncollected:0}})});
  const result=await f.api.artAgentChat(payload());
  assert.equal(result.billingConfirmed,true);assert.equal(result.data.quota.settled_credits,0);assert.match(result.error,/本次未扣费/);
  assert.equal(result.retryable,true);
});
test('never replay a settled success, charge, debt or incomplete receipt after a lost response',async()=>{
  for(const settlement of [{outcome:'success',charged:0,uncollected:0},{outcome:'cancel',charged:0.125,uncollected:0},
      {outcome:'cancel',charged:0,uncollected:0.125},{outcome:'cancel',charged:0}]){
    const f=setup({
      quote:()=>Response.json({ok:true,quote:{pricingVersion:version,quoteFingerprint:fingerprint,modelId:model,estimatedCredits:0.125}}),
      execute:()=>new Response('cut off',{status:546}),
      status:()=>Response.json({ok:true,operation:{operationId,status:'settled',...settlement}})});
    const result=await f.api.artAgentChat(payload());
    assert.equal(result.retryable,false);
    if(settlement.uncollected)assert.equal(result.data.quota.uncollected_credits,0.125);
    assert.equal(f.calls.filter(x=>x.path.endsWith('/operation/execute')).length,1);
  }
});
test('quote failure is not marked as submitted and nothing is stored',async()=>{
  const badQuote=setup({quote:()=>Response.json({error:'fixture'}, {status:503})});const second=await badQuote.api.artAgentChat(payload());
  assert.equal(second.retryable,true);assert.equal(second.ok,false);assert.equal(second.providerSubmitted,false);assert.equal(badQuote.calls.some(x=>x.path.endsWith('/operation/prepare')),false);
  assert.equal([...badQuote.storage.keys()].some(k=>k.startsWith(prefix)),false);
});

test('structured feedback signals only its first content and waits for a settled response',{timeout:3500},async()=>{
  const first=Promise.withResolvers(),events=[];
  let stream,finished=false;
  const f=setup({execute:init=>{
    assert.equal(init.headers.Accept,'text/event-stream');
    assert.doesNotMatch(init.body,/onResponseStarted|onDelta/);
    return new Response(new ReadableStream({start(controller){
      stream=controller;
      for(const delta of [' ','{"answer":','"change"}'])controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify({delta})+'\n\n'));
    }}),{headers:{'content-type':'text/event-stream'}});
  }});
  const pending=f.api.artAgentChat({...payload(),readingOnly:true,onDelta:assert.fail,
    onResponseStarted:(...args)=>{events.push(args);first.resolve();}}).then(result=>{finished=true;return result;});
  await first.promise;
  assert.equal(finished,false);
  const body={ok:true,reply:'{"answer":"keep"}',model,receipt:{status:'settled',outcome:'success',charged:1,uncollected:0}};
  stream.enqueue(new TextEncoder().encode('data: '+JSON.stringify({status:200,body})+'\n\n'));
  stream.close();
  const result=await pending;
  assert.deepEqual(events,[[]]);
  assert.equal(result.data.reply,body.reply);
  assert.doesNotMatch(JSON.stringify(result),/change/);
});

test('project quote deadline is independent of the vision call and stops before an operation can be created',async()=>{
  const f=setup({quote:({signal})=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(new Error('quote interrupted')),{once:true});
  })});
  const result=await f.api.artAgentChat({...payload(),operationVisionBillingV3:true,projectLook:true,
    images:[{dataUrl:'data:image/png;base64,AAAA',role:'attachment',source:1}],imageSessionGuard:()=>true,confirmImageUpload:async()=>true});
  assert.equal(result.providerSubmitted,false);
  assert.equal(result.retryable,true,JSON.stringify(result));
  assert.equal(result.errorCode,'timeout');
  assert.equal(f.calls.filter(row=>row.path.endsWith('/quote')).length,1);
  assert.ok(!f.calls.some(row=>row.path.includes('/operation/')));
  assert.equal(Object.hasOwn(JSON.parse(f.calls.find(row=>row.path.endsWith('/quote')).body),'projectLook'),false);
});
