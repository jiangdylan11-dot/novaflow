import test from 'node:test';
import assert from 'node:assert/strict';
import {probe} from './helpers/xiaotao-route-probe.mjs';

const scene=async({retry='second',dispatched=false}={})=>{
  const previews=[],calls=[];
  const controls=['first','second'].map(id=>({id,kind:'input',label:'透明度',value:'1'}));
  const set=controlId=>({action:'set_control',controlId,value:'50'});
  const p=await probe({page:'effects',controls,plans:[set('first'),set(retry)],onPreview:t=>previews.push(t),planReply:'我会把光效透明度调到一半。'});
  const tools=p.root.NovaFlowFoartTools,execute=tools.execute;
  tools.execute=async(op,opts)=>{
    calls.push(op.controlId);
    if(op.controlId==='first')throw Object.assign(Error('入口失效'),{code:'foart-control-stale',dispatched});
    return execute(op,opts);
  };
  const result=await p.say('把光效透明度调到一半');
  return {p,result,calls,previews};
};
test('verified unsubmitted control failure replans within the same session with visible progress',async()=>{
  const {p,result,calls,previews}=await scene();
  assert.deepEqual(calls,['first','second']);
  assert.equal(p.starts.length,1);
  assert.equal(p.resumes[0].receipt.phase,'not_executed');
  assert.equal(p.resumes[0].receipt.controlId,'first');
  assert.deepEqual(result.ops,['set_control']);
  assert.ok(previews.some(t=>t.includes('光效透明度')));
  assert.ok(previews.some(t=>t.includes('其他可用入口')));
  assert.equal(previews.at(-1),'');
  assert.equal(result.error,'');
});
test('no replay after ambiguous dispatch or a repeated stale target',async()=>{
  for(const options of [{retry:'first'},{dispatched:true}]){
    const {p,result,calls,previews}=await scene(options);
    assert.deepEqual(calls,['first']);
    assert.equal(p.resumes.length,options.dispatched?0:1);
    assert.ok(result.error);
    assert.equal(previews.at(-1),'');
  }
});

test('a closed tool can be reopened before submission, then finish using the same operation',async()=>{
  const run={action:'tool',name:'png_compress',operation:'run'};
  const p=await probe({page:'tools',plans:[run,{action:'open',surface:'tools'},run]});
  const tools=p.root.NovaFlowFoartTools,capture=tools.capture,execute=tools.execute;
  tools.capture=()=>({...capture(),productionTools:[{name:'png_compress',active:true,busy:false,items:[{id:'png1'}]}]});
  let closed=true;
  tools.execute=async(op,opts)=>{
    if(op.action==='open')closed=false;
    if(closed)throw Object.assign(Error('工具未打开'),{code:'foart-surface-closed',surface:'tools',dispatched:false});
    return execute(op,opts);
  };
  const result=await p.say('压缩当前 PNG 文件');
  assert.equal(result.error,'');
  assert.deepEqual(result.ops,['open','tool']);
  assert.equal(p.resumes[0].receipt.phase,'not_executed');
  assert.equal(p.starts.length,1);
});
test('vague art feedback compares the matched output with prior constraints without generating',async()=>{
  const task={surface:'image',baseRequest:'奖励金币图标',mode:'txt2img',revisions:['外轮廓保持不变'],outputs:[{id:'coin',name:'coin.png'}]};
  const p=await probe({task,readingOff:true,reading:{plan:'保留外轮廓，拉开内外圈明暗。',next:[]}});
  p.root.__NovaFlowArtGenerate.state.results=[{id:'coin',imageUrl:'data:image/png;base64,AAAA'}];
  const result=await p.say('这个感觉不够高级');
  assert.match(p.questions[0],/外轮廓保持不变/);
  assert.match(p.questions[0],/附图是上次成图/);
  assert.match(p.questions[0],/缩小后是否易读/);
  assert.doesNotMatch(p.questions[0],/动几下/);
  assert.deepEqual(result.ops,[]);
  assert.equal(p.starts.length,0);
});
