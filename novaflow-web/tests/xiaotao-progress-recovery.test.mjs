import test from 'node:test';
import assert from 'node:assert/strict';
import {FOART_TOOL_SCHEMA} from '../packages/shared/src/foart-tool-plan.mjs';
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

test('a settled start without a continuation passes the blocker to the same model, never retries unknown billing',async()=>{
  for(const settled of [true,false]){
    const controls=['first','second'].map(id=>({id,kind:'input',label:'透明度',value:'1'}));
    const set=controlId=>({action:'set_control',controlId,value:'50'});
    const start=()=>({ok:true,billingConfirmed:settled,billingUnknown:!settled,data:{
      toolPlan:{schema:FOART_TOOL_SCHEMA,status:'act',reply:'调整透明度',operations:[set('first')]},
      ...(settled?{quota:{status:'settled',settled_credits:1}}:{})
    }});
    const p=await probe({page:'effects',controls,plans:[start,set('second')]});
    const tools=p.root.NovaFlowFoartTools,execute=tools.execute;
    tools.execute=async(op,opts)=>{
      if(op.controlId==='first')throw Object.assign(Error('入口失效'),{code:'foart-control-stale',dispatched:false});
      return execute(op,opts);
    };
    const result=await p.say('把光效透明度调到一半');
    assert.equal(p.starts.length,settled?2:1);
    if(settled){
      assert.equal(p.starts[1].modelId,p.starts[0].modelId);
      assert.match(p.starts[1].message,/【Foart 本轮工具提示】[\s\S]*first[\s\S]*not_executed/);
      assert.deepEqual(result.ops,['set_control']);
    }else{
      assert.ok(result.error);
      assert.deepEqual(result.ops,[]);
    }
  }
});

test('a second distinct blocker may be resolved but the planner cannot cycle through stale controls',async()=>{
  for(const last of ['third','first']){
    const controls=['first','second','third'].map(id=>({id,kind:'input',label:'透明度',value:'1'}));
    const plans=['first','second',last].map(controlId=>({action:'set_control',controlId,value:'50'}));
    const p=await probe({page:'effects',controls,plans}),tools=p.root.NovaFlowFoartTools,execute=tools.execute,calls=[];
    tools.execute=async(op,opts)=>{
      calls.push(op.controlId);
      if(op.controlId!=='third')throw Object.assign(Error('控件失效'),{code:'foart-control-stale',dispatched:false});
      return execute(op,opts);
    };
    const result=await p.say('把光效透明度调到一半');
    assert.deepEqual(p.resumes.slice(0,2).map(row=>row.receipt.controlId),['first','second']);
    assert.deepEqual(calls,last==='third'?['first','second','third']:['first','second']);
    assert.equal(!!result.error,last==='first');
  }
});

test('the planner must choose generation itself and cannot report a rejected prompt edit as done',async()=>{
  for(const second of [null,'repeat','clarify']){
    const draft={action:'image_optimize',prompt:'海边风景',generationMode:'txt2img',useResult:false};
    const question=()=>({ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'clarify',reply:'请确认绘图线路。',operations:[]}}});
    const p=await probe({page:'drawing',plans:[draft,second==='repeat'?draft:second==='clarify'?question:null]});
    const result=await p.say('给我画一张海边风景');
    assert.equal(p.resumes.length,1);
    assert.equal(p.resumes[0].receipt.action,'image_optimize');
    assert.equal(p.resumes[0].receipt.phase,'not_executed');
    assert.deepEqual(result.ops,[]);
    if(second==='clarify')assert.match(result.reply,/绘图线路/);
    else assert.ok(result.error);
  }
});

test('explicit navigation stops on verified tool selection and refuses non-navigation controls',async()=>{
  const activate=controlId=>({action:'activate_control',controlId});
  for(const first of ['choose','run']){
    const controls=[{id:'choose',kind:'button',label:'格式转换',navigation:'tool',pressed:false},
      {id:'run',kind:'button',label:'开始转换'}];
    const p=await probe({page:'tools',controls,plans:[activate(first),activate(first==='choose'?'run':'choose')]});
    const tools=p.root.NovaFlowFoartTools,execute=tools.execute;
    const clicks=[];
    tools.execute=async(op,opts)=>{
      clicks.push(op.controlId);
      const receipt=await execute(op,opts);
      controls[0].pressed=true;
      return receipt;
    };
    const result=await p.say('一批小图要交给渠道，找到能转换格式的地方，打开就行。');
    assert.equal(result.error,'');
    assert.deepEqual(clicks,['choose']);
    assert.match(result.reply,/格式转换/);
    assert.equal(p.resumes.length,first==='run'?1:0);
    if(first==='run')assert.equal(p.resumes[0].receipt.phase,'not_executed');
  }
});

async function projectAnswer(change=''){
  const clarify=()=>({ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'clarify',reply:'另一块要哪档？',operations:[]}}});
  const extract={action:'psd',operation:'extract',uploadId:'upload-0',layers:['L1']};
  const convert={action:'tool',name:'image_format_convert',operation:'run',inputIds:[change==='unrelated'?'upload-0':'tool-result-psd-1'],targetFormat:'webp',download:true};
  const p=await probe({page:'other',plans:[clarify,extract,convert]});
  const tools=p.root.NovaFlowFoartTools,grants=[];
  let uploads=[],extracted=false,valid=true;
  p.api().captureFoartSessionGuard=()=>()=>valid;
  tools.setUploads=files=>{uploads=files.map((f,i)=>({id:'upload-'+i,kind:'tool',name:f.name,summary:f.summary}));};
  tools.capture=()=>({schema:FOART_TOOL_SCHEMA,controls:[],uploads:[...uploads,...(extracted?[{id:'tool-result-psd-1',kind:'image',name:'tile.png'}]:[])],transferTools:[{name:'image_format_convert',formats:['webp']}]});
  tools.execute=async(op,opts)=>{
    if(op.action==='psd'){extracted=true;return {action:'psd',operation:'extract',phase:'completed',outputs:[{id:'tool-result-psd-1',name:'tile.png',width:50,height:30}]};}
    grants.push(opts.projectDownload);throw Error('stop before download');
  };
  const stage=()=>p.c.state.staged.push({status:'ready',kind:'tool',mimeType:'image/vnd.adobe.photoshop',file:{name:'panel.psd'},name:'panel.psd',described:'PSD 1层 L1 底板',projectKind:'psd',ext:'psd'});
  stage();
  const first=await p.say('活动页需要两块奖池底板，MINI 已定，另一块我还没说是哪一档，你先问我。定好之后两张一起交，原尺寸，透明 WebP，只要底板，直接下载。');
  assert.match(first.reply,/另一块要哪档/);
  assert.equal(extracted,false);
  if(change==='replacement')stage();
  if(change==='session')valid=false;
  const last=await p.say(change==='cancel'?'取消下载，先不用了。':'另一块要最高一档的 GRAND，按刚才的要求继续。');
  return {grants,last};
}

test('project download consent survives the requested clarification only for new outputs of the same upload',async()=>{
  const {grants,last}=await projectAnswer();
  assert.deepEqual(grants,[true],JSON.stringify(last));
  for(const change of ['replacement','session','unrelated','cancel']){
    const other=await projectAnswer(change);
    assert.ok(!other.grants.includes(true),change);
  }
});

test('a split delivery closes only after distinct file receipts cover both sources',async()=>{
  const ids=['tool-result-psd-1','tool-result-psd-2'];
  const extract={action:'psd',operation:'extract',uploadId:'upload-0',layers:['L1','L2']};
  const branch=(id,name,remainingGoals)=>()=>({ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'act',reply:'处理选中的文件',remainingGoals,
    operations:[{action:'tool',name,operation:'run',inputIds:[id],download:true}]},foartOperationSession:{opaque:1}}});
  const noisy=()=>({ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'done',reply:'1234567890123_abc123',operations:[]}}});
  for(const second of ids){
    const p=await probe({page:'other',plans:[extract,branch(ids[0],'image_format_convert',['另一份']),branch(second,'png_compress',[]),noisy]});
    const tools=p.root.NovaFlowFoartTools;
    const outputs=ids.map((id,i)=>({id,name:'tile'+i+'.png',kind:'image',width:2,height:2}));
    tools.capture=()=>({schema:FOART_TOOL_SCHEMA,controls:[],uploads:[{id:'upload-0',kind:'tool',name:'shop.psd'},...outputs],
      transferTools:[{name:'image_format_convert'},{name:'png_compress'}]});
    tools.execute=async op=>op.action==='psd'?{...op,phase:'completed',outputs}:
      {action:'tool',name:op.name,operation:'run',phase:'completed',inputs:[{id:'native',sourceMaterialId:op.inputIds[0]}],
        outputs:[{name:op.name+'.png',id:'native',bytes:7},{name:'batch.zip',downloadInitiated:true,downloadId:op.name,count:1}]};
    const result=await p.say('从原工程里分别下载两份独立的素材，保持原尺寸。');
    assert.equal(p.resumes.length,second===ids[0]?3:2,JSON.stringify(result));
    if(second===ids[0])assert.doesNotMatch(result.reply,/1234567890123_abc123/);
  }
});

test('visual project answers and questions are read-only, mapped to present layer IDs, and do not request a second decision',async()=>{
  for(const advice of [true,false]){
    const seen=[];
    const answer=advice?'左边有两个入口。':'问：你选左边还是右边？可选金色或蓝色。\nL5:金色图标\nL6:蓝色图标\nL9:不存在的内容';
    const previews=[];
    const p=await probe({page:'other',plans:[],onPreview:text=>previews.push(text)});
    p.api().artAgentChat=async req=>{
      seen.push(req);
      req.onDelta?.(advice?answer:'观察：有两个可选图标。\nL5:金色图标\nL6:蓝色图标');
      return {ok:true,data:{reply:answer}};
    };
    p.root.FoartPsd={needsVisualIndex:()=>true,alignment:()=>({leftToRight:[],topToBottom:[]}),
      visualIndex:async(doc,current)=>current()?{ids:['L5','L6'],dataUrl:'data:image/jpeg;base64,AAAA'}:null};
    const source={status:'ready',kind:'tool',file:{name:'sample.psd'},name:'sample.psd',psd:{layers:[]},described:'PSD 2层',projectKind:'psd',ext:'psd'};
    p.c.state.staged.push(source);
    const result=await p.say(advice?'两个入口的图案有什么区别？只说建议。':'其中一个按钮有用，先问我再决定交哪个。');
    assert.equal(seen.length,1,JSON.stringify(result));
    assert.equal(p.starts.length,0);
    assert.equal(result.reply,answer.split('\n')[0].replace('问：',''));
    assert.ok(previews.includes(advice?answer:'有两个可选图标。'));
    assert.ok(!previews.some(text=>/L5:|L6:/.test(text)));
    assert.equal(result.ops.length,0);
    assert.equal(JSON.stringify(p.c.state.history).includes('base64,'),false);
  }
});

test('standalone advice on an uploaded composition keeps the actual rationale and avoids layer indexing',async()=>{
  for(const mixed of [false,true]){
    const p=await probe({page:'other',plans:[]});
    const answer='前景更清楚。后景有一部分被遮住了，单独展示可能不完整。';
    let overview,looks=0;
    p.api().artAgentChat=async()=>{looks++;return {ok:true,data:{reply:mixed?'问：保留哪一个？\nL5:红色包':answer}};};
    p.root.FoartPsd={needsVisualIndex:()=>true,alignment:()=>({leftToRight:[],topToBottom:[]}),visualIndex:async(doc,current,options)=>{
      overview=options.overviewOnly;
      return {ids:overview?[]:['L5'],dataUrl:'data:image/jpeg;base64,AAAA'};
    }};
    p.c.state.staged.push({status:'ready',kind:'tool',file:{name:'sample.psd'},name:'sample.psd',psd:{layers:[]},described:'PSD 2层',projectKind:'psd',ext:'psd'});
    const result=await p.say(mixed?'先给建议，确定了再隐藏其中一个。':'只看画面，哪个更好？说说依据和问题，先给建议，别改也不要下载。');
    assert.equal(overview,!mixed);
    assert.equal(result.reply,mixed?'保留哪一个？':answer,JSON.stringify({result,looks}));
    assert.equal(looks,1);
    assert.equal(p.starts.length,0);
    assert.equal(result.ops.length,0);
  }
});

test('stop during project identification cancels its live request and cannot dispatch a plan',async()=>{
  const p=await probe({page:'other',plans:[]});
  let started,resolve,stoppedId;
  const waiting=new Promise(done=>{started=done;});
  p.api().artAgentChat=req=>new Promise(done=>{resolve=done;started(req.requestId);});
  p.api().artAgentStop=async req=>{stoppedId=req.requestId;return {ok:true};};
  p.root.FoartPsd={needsVisualIndex:()=>true,alignment:()=>({leftToRight:[],topToBottom:[]}),
    visualIndex:async()=>({ids:['L2'],dataUrl:'data:image/jpeg;base64,AAAA'})};
  p.c.state.staged.push({status:'ready',kind:'tool',file:{name:'draft.psd'},name:'draft.psd',psd:{layers:[]},described:'PSD 2层',projectKind:'psd',ext:'psd'});
  const task=p.say('请选出能领奖的按钮，直接下载 PNG。');
  const id=await waiting;
  await p.c.stop();
  resolve({ok:true,data:{reply:'L2:蓝色按钮'}});
  await task;
  assert.equal(stoppedId,id);
  assert.equal(p.starts.length,0);
});

test('dependent tool binds only new complete material receipts, with no second planning call',async()=>{
  for(const fault of ['','stale','missing','changed','notRequested']){
    const project={id:'upload-0',name:'panel.psd',kind:'tool'};
    const tool={name:'image_format_convert',formats:['webp']};
    const op={action:'psd',uploadId:project.id,operation:'extract',layers:['L1','L2'],nextTool:tool.name,targetFormat:'webp',download:true};
    const plans=[()=>({ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'act',operations:[op],reply:'准备两个入口',remainingGoals:[]},foartOperationSession:{opaque:1}}})];
    const p=await probe({page:'other',plans});
    const tools=p.root.NovaFlowFoartTools;
    const items=[3,7].map(i=>({id:'tool-result-psd-'+i,name:i+'.png',kind:'image',width:15,height:30}));
    const received=[];
    let uploads=fault==='stale'?[project,items[0]]:[project],active=true;
    p.api().captureFoartSessionGuard=()=>()=>active;
    tools.capture=()=>({schema:FOART_TOOL_SCHEMA,controls:[],uploads,projectTools:[tool],transferTools:[tool]});
    tools.execute=async step=>{
      if(step.action==='psd'){
        if(fault==='changed')active=false;
        uploads=[project,...items];
        return {action:'psd',operation:'extract',phase:'completed',outputs:fault==='missing'?items.slice(0,1):items};
      }
      received.push(step);
      return {action:'tool',operation:'run',name:tool.name,phase:'completed',
        inputs:step.inputIds.map(id=>({id,sourceMaterialId:id})),outputs:[{name:'batch.zip',downloadId:'z',downloadInitiated:true,count:2}]};
    };
    const result=await p.say('把两个入口从工程里取出来，转成透明 WebP'+(fault==='notRequested'?'。':'直接下载。'));
    assert.equal(received.length,fault?0:1,JSON.stringify({fault,result}));
    if(!fault){
      assert.deepEqual(Array.from(received[0].inputIds),items.map(f=>f.id));
      assert.equal(received[0].download,true);
      assert.equal(p.resumes.length,0);
    }
  }
});

test('answer during visual indexing waits for the same confirmed question and is consumed only once',async()=>{
  for(const mode of ['answer','stop','changed','both','double']){
    const p=await probe({page:'other',plans:[null]});
    let finish,stream;
    const started=new Promise(resolve=>{stream=resolve;});
    const line=(mode==='both'?'判断：入口在右侧。\n':'')+'问：要左边还是右边？'+(mode==='double'?'是否用左边？':'');
    p.api().artAgentChat=req=>new Promise(resolve=>{
      finish=resolve;
      req.onDelta(line);
      assert.equal(p.c.state.canAnswerProject,false);
      req.onDelta('\nL5:红色包');
      stream();
    });
    p.root.FoartPsd={needsVisualIndex:()=>true,alignment:()=>({leftToRight:[],topToBottom:[]}),
      visualIndex:async()=>({ids:['L5','L6'],dataUrl:'data:image/jpeg;base64,AAAA'})};
    p.c.state.staged.push({status:'ready',kind:'tool',file:{name:'source.psd'},name:'source.psd',psd:{layers:[]},described:'PSD 2层',projectKind:'psd',ext:'psd'});
    const first=p.say('帮我取一个包，先问我再选。');
    await started;
    assert.ok(p.c.state.canAnswerProject);
    const queued=p.c.send('左边那个，继续。');
    assert.equal(p.c.state.waitingProjectAnswer,true);
    assert.equal(await p.c.send('右边那个'),false);
    assert.equal(p.starts.length,0);
    if(mode==='stop')await p.c.stop();
    finish({ok:true,data:{reply:(mode==='changed'?'问：要大号还是小号？':line)+'\nL5:红色包\nL6:蓝色包'}});
    const result=await first;
    await queued;
    assert.equal(p.c.state.canAnswerProject,false);
    assert.equal(p.c.state.waitingProjectAnswer,false);
    const accepted=mode==='answer'||mode==='both'||mode==='double';
    assert.equal(p.starts.length,accepted?1:0,JSON.stringify({mode,result}));
    if(accepted){
      assert.equal(result.reply,'要左边还是右边？');
      assert.match(p.starts[0].message,/左边那个/);
    }
  }
});

test('an interrupted project lookup keeps the local sheet and the original brief, never a network grant',async()=>{
  const p=await probe({page:'other',plans:[]});
  const messages=[];
  let builds=0,active=true;
  p.api().captureFoartSessionGuard=()=>()=>active;
  p.api().artAgentChat=async req=>{
    messages.push(req.message);
    assert.equal(req.imageSessionGuard(),true);
    assert.deepEqual(Array.from(p.c.projectPreview().ids),['L5','L6']);
    return messages.length===1?{ok:false,errorCode:'timeout'}:{ok:true,data:{reply:'问：要左边还是右边？\nL5:红色包\nL6:蓝色包'}};
  };
  p.root.FoartPsd={needsVisualIndex:()=>true,alignment:()=>({leftToRight:[],topToBottom:[]}),
    visualIndex:async()=>{builds++;return {ids:['L5','L6'],dataUrl:'data:image/jpeg;base64,AAAA'};}};
  p.c.state.staged.push({status:'ready',kind:'tool',file:{name:'source.psd'},name:'source.psd',psd:{layers:[]},described:'PSD 2层',projectKind:'psd',ext:'psd'});
  const first=await p.say('帮我取一个包，先问我再选。');
  assert.match(first.reply,/在线识别超时/);
  assert.equal(messages.length,1);
  assert.equal(JSON.stringify(p.c.state.history).includes('base64,'),false);
  const second=await p.say('只要红色的包，按刚才的要求继续。');
  assert.equal(messages.length,2,JSON.stringify(second));
  assert.match(messages[1],/帮我取一个包.*\n用户回答：只要红色的包/);
  assert.equal(p.starts.length,0);
  assert.equal(builds,1);
  active=false;
  assert.equal(p.c.projectPreview(),null);
});

test('a native export only ends the plan on the matching terminal receipt',async()=>{
  for(const mode of ['match','different','partial','missing','format']){
    const op={action:'art_action',name:'export',format:'png'};
    const p=await probe({page:'drawing',plans:[()=>({ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'act',reply:'导出合成图',operations:[op],remainingGoals:mode==='partial'?['继续制作另一稿']:[]},foartOperationSession:{opaque:1}}}),null]});
    const tools=p.root.NovaFlowFoartTools;
    let pending;
    tools.execute=async()=>{
      pending={...op,taskId:mode==='different'?'other':'native1',phase:'completed',fileName:mode==='missing'?'':mode==='format'?'x.psd':'x.png'};
      return {...op,taskId:'native1',phase:'started'};
    };
    tools.settlePending=async()=>{const done=pending;pending=null;return done;};
    const result=await p.say('直接下载当前画板完整 PNG 预览。');
    assert.equal(p.starts.length,1,JSON.stringify(result));
    assert.equal(p.resumes.length,mode==='match'?0:1,mode+JSON.stringify(result));
    if(mode==='match')assert.match(result.reply,/x\.png/);
  }
});

test('interrupted planning retains the confirmed project choice for an explicit retry in this session only',async()=>{
  for(const expire of [false,true]){
    const p=await probe({page:'other',plans:[()=>({ok:false,errorCode:'provider-failed',error:'模型超时',billingUnknown:true}),null]});
    let valid=true,looks=0;
    p.api().captureFoartSessionGuard=()=>()=>valid;
    p.api().artAgentChat=async()=>{looks++;return {ok:true,data:{reply:'问：要左边还是右边？\nL5:红色包\nL6:蓝色包'}};};
    p.root.FoartPsd={needsVisualIndex:()=>true,alignment:()=>({leftToRight:[],topToBottom:[]}),
      visualIndex:async()=>({ids:['L5','L6'],dataUrl:'data:image/jpeg;base64,AAAA'})};
    p.c.state.staged.push({status:'ready',kind:'tool',file:{name:'source.psd'},name:'source.psd',psd:{layers:[]},described:'PSD 2层',projectKind:'psd',ext:'psd'});
    await p.say('帮我取一个包，先问我再选。');
    const failed=await p.say('左边的，继续。');
    assert.match(failed.error,/原稿和要求已保留.*可能另计费/);
    assert.equal(p.starts.length,1);
    valid=!expire;
    const retried=await p.say('继续');
    assert.equal(looks,1);
    assert.equal(p.starts.length,expire?1:2,JSON.stringify(retried));
    if(expire)assert.match(retried.error,/已变化/);
    else assert.equal(p.starts[0].message,p.starts[1].message);
  }
});

test('an explicit local layer number after a timeout uses coordinates without another image or invented labels',async()=>{
  const p=await probe({page:'other',plans:[null]});
  let calls=0;
  p.api().artAgentChat=async()=>{calls++;return {ok:false,errorCode:'timeout'};};
  p.root.FoartPsd={needsVisualIndex:(_,msg)=>!msg.includes('L5'),alignment:()=>({leftToRight:[],topToBottom:[]}),
    visualIndex:async()=>({ids:['L5','L6'],dataUrl:'data:image/jpeg;base64,AAAA'})};
  const tools=p.root.NovaFlowFoartTools,capture=tools.capture;
  tools.capture=()=>({...capture(),uploads:[{id:'upload-0',kind:'tool',name:'x.psd',summary:'PSD 2层'}]});
  p.c.state.staged.push({status:'ready',kind:'tool',file:{name:'x.psd'},name:'x.psd',psd:{layers:[]},described:'PSD 2层',projectKind:'psd',ext:'psd'});
  await p.say('帮我取一个包，先问我再选。');
  const response=await p.say('保留左边，隐藏预览里的 L5，按刚才的要求继续。');
  assert.equal(p.starts.length,1,JSON.stringify(response));
  const view=p.starts[0].foartContext.projectViews[0];
  assert.equal(calls,1);
  assert.equal(view.sourceId,'upload-0');
  assert.deepEqual([...view.requestedLayerIds],['L5']);
  assert.equal(view.layers.length,0);
});

test('a later board revision keeps its target on retry and refuses an unrelated layer or board change',async()=>{
  for(const mode of ['retry','changed','wrong']){
    const fail=()=>({ok:false,errorCode:'provider-failed',billingUnknown:true});
    const edit=()=>({ok:true,data:{toolPlan:{schema:FOART_TOOL_SCHEMA,status:'act',reply:'调整图层',
      operations:[{action:'art_layer',operation:'visibility',visible:false,layerId:mode==='wrong'?'other':'correct'}]},foartOperationSession:{opaque:1}}});
    const p=await probe({page:'other',plans:[fail,edit,null]});
    const tools=p.root.NovaFlowFoartTools,capture=tools.capture;
    let calls=0;
    const doc={layers:[]},layers=[{id:'correct',visible:true},{id:'other',visible:true}];
    tools.capture=()=>({...capture(),artEditor:{layers},uploads:[{id:'conversation-0',name:'screen.psd',kind:'tool',summary:'PSD 2层'}]});
    tools.currentProjectLayers=input=>input===doc?new Map([['L5','correct']]):null;
    tools.execute=async op=>{calls++;return {action:op.action,phase:'applied',message:'已隐藏图层'};};
    p.root.FoartPsd={needsVisualIndex:()=>true,alignment:()=>({leftToRight:[],topToBottom:[]}),
      visualIndex:async()=>({ids:['L5','L6'],dataUrl:'data:image/jpeg;base64,AAAA'})};
    p.api().artAgentChat=async()=>({ok:true,data:{reply:'两个入口的颜色不同。'}});
    p.c.state.staged.push({status:'ready',kind:'tool',file:{name:'screen.psd'},name:'screen.psd',psd:doc,described:'PSD 2层',projectKind:'psd',ext:'psd'});
    await p.say('两个入口的图案有什么区别？只说建议。');
    const failed=await p.say('只把左边入口 L5 隐藏，别动其他图层。');
    assert.match(failed.error,/发送“继续”/);
    if(mode==='changed')layers[0].visible=false;
    const result=await p.say('继续');
    assert.equal(calls,mode==='retry'?1:0,mode+JSON.stringify(result));
    if(mode==='changed')assert.match(result.error,/已变化/);
    else assert.match(p.starts[1].message,/左边入口 L5/);
  }
});

test('an uncertain or already charged look preserves the spoken choice but does not buy a second look',async()=>{
  for(const status of ['unknown','charged','debt']){
    let calls=0,request;
    const p=await probe({page:'other',plans:[]});
    p.api().artAgentChat=async req=>{
      request=req.message;
      if(++calls===1)return {ok:false,errorCode:'timeout',providerSubmitted:true,billingUnknown:status==='unknown',
        billingConfirmed:status!=='unknown',data:{quota:{status:'settled',settled_credits:status==='charged'?1:0,uncollected_credits:status==='debt'?1:0}}};
      return {ok:true,data:{reply:'问：请选择具体位置？\nL1:软包'}};
    };
    p.root.FoartPsd={needsVisualIndex:()=>true,alignment:()=>({leftToRight:[],topToBottom:[]}),
      visualIndex:async()=>({ids:['L1'],dataUrl:'data:image/jpeg;base64,AAAA'})};
    p.c.state.staged.push({status:'ready',kind:'tool',file:{name:'set.psd'},name:'set.psd',psd:{layers:[]},described:'PSD',projectKind:'psd',ext:'psd'});
    await p.say('把大包隐藏，原稿不动，先问我保留哪个。');
    const second=await p.say('保留红色的，其他照旧。');
    assert.match(second.reply,/可能已产生费用/);
    assert.equal(calls,1);
    await p.say('重新识别');
    assert.equal(calls,2);
    assert.match(request,/原稿不动/);
    assert.match(request,/保留红色/);
    assert.equal(p.starts.length,0);
  }
});

test('an already completed look arriving during cancellation is reused, and an unresolved one cannot be resubmitted',async()=>{
  for(const late of [true,false]){
    const p=await probe({page:'other',plans:[]});
    let calls=0,stops=0,finish;
    p.root.setTimeout=(fn,ms,...args)=>setTimeout(fn,ms===60000||ms===40000||ms===30000?1:ms,...args);
    p.api().artAgentChat=async()=>{calls++;return new Promise(resolve=>{finish=resolve});};
    p.api().artAgentStop=async()=>{
      stops++;
      if(late)finish({ok:true,data:{reply:'问：要左边还是右边？\nL1:球\nL2:环'}});
    };
    p.root.FoartPsd={needsVisualIndex:()=>true,alignment:()=>({leftToRight:[],topToBottom:[]}),
      visualIndex:async()=>({ids:['L1','L2'],dataUrl:'data:image/jpeg;base64,AAAA'})};
    p.c.state.staged.push({status:'ready',kind:'tool',file:{name:'s.psd'},name:'s.psd',psd:{layers:[]},described:'PSD',projectKind:'psd',ext:'psd'});
    const first=await p.say('想保留一个，先问我。');
    if(late)assert.equal(first.reply,'要左边还是右边？');
    else{
      assert.match(first.reply,/还在结束/);
      const second=await p.say('只要左边那个，按刚才的要求继续。');
      assert.match(second.reply,/没有重复提交/);
      finish({ok:false,billingUnknown:true});
    }
    assert.equal(calls,1);
    assert.equal(stops,1);
    assert.equal(p.starts.length,0);
  }
});

async function projectProbe(plans=[]){
  const p=await probe({page:'other',plans});
  p.root.FoartPsd={needsVisualIndex:()=>true,alignment:()=>({leftToRight:[],topToBottom:[]}),
    visualIndex:async()=>({ids:['L5','L6'],dataUrl:'data:image/jpeg;base64,AAAA'})};
  p.c.state.staged.push({status:'ready',kind:'tool',file:{name:'source.psd'},name:'source.psd',psd:{layers:[]},described:'PSD 2层',projectKind:'psd',ext:'psd'});
  return p;
}
const projectChoice=()=>({ok:true,data:{reply:'问：要左边还是右边？\nL5:红色包\nL6:蓝色包'}});
const unsent=()=>({ok:false,errorCode:'timeout',providerSubmitted:false,retryable:true});
const noCharge=()=>({ok:false,providerSubmitted:true,billingConfirmed:true,retryable:true,errorCode:'operation-incomplete',
  data:{quota:{status:'settled',settled_credits:0,uncollected_credits:0}}});

test('a slow look finishes on the original connection after the UI deadline without a stop or second upload',async()=>{
  const p=await projectProbe();
  let finish,stops=0,calls=0,extended=0;
  p.api().artAgentChat=async()=>{calls++;return new Promise(resolve=>{finish=resolve;});};
  p.api().artAgentStop=async()=>{stops++;};
  p.root.setTimeout=(fn,ms,...args)=>{
    if(ms===40000){extended++;finish(projectChoice());}
    return setTimeout(fn,ms===60000?1:ms,...args);
  };
  const result=await p.say('帮我取一个包，先问我再选。');
  assert.equal(result.reply,'要左边还是右边？');
  assert.deepEqual([calls,stops,extended],[1,0,1]);
});

test('a project can recover one free attempt without a new brief, but not after a partial question or an account change',async()=>{
  for(const mode of ['unsent','free','twice','partial','changed','refused']){
    const p=await projectProbe();
    const seen=[];
    let valid=true;
    p.api().captureFoartSessionGuard=()=>()=>valid;
    p.api().artAgentChat=async req=>{
      seen.push(req);
      if(seen.length>1)return mode==='twice'?unsent():projectChoice();
      if(mode==='changed')valid=false;
      if(mode==='partial')req.onDelta('问：要左边还是右边？\n');
      if(mode==='refused')return {...noCharge(),retryable:false,errorCode:'provider-failed'};
      return mode==='free'?noCharge():unsent();
    };
    const result=await p.say('帮我取一个包，先问我再选。');
    const expected=['partial','changed','refused'].includes(mode)?1:2;
    assert.equal(seen.length,expected,mode+JSON.stringify(result));
    if(expected===2){
      assert.notEqual(seen[0].requestId,seen[1].requestId);
      assert.equal(seen[0].modelId,seen[1].modelId);
      assert.equal(seen[0].message,seen[1].message);
      if(mode!=='twice')assert.equal(result.reply,'要左边还是右边？');
    }
    assert.equal(p.starts.length,0);
  }
});

test('a safe planning retry uses the approved choice without buying another look or replaying a partial operation',async()=>{
  for(const mode of ['free','unsent','twice','unknown','pending','changed']){
    let valid=true,looks=0;
    const fail=()=>{
      if(mode==='changed')valid=false;
      if(mode==='pending')return {...unsent(),session:{opaque:1}};
      if(mode==='unknown')return {...noCharge(),billingUnknown:true};
      return mode==='free'?noCharge():unsent();
    };
    const p=await projectProbe([fail,mode==='twice'?fail:null,null]);
    p.api().captureFoartSessionGuard=()=>()=>valid;
    p.api().artAgentChat=async()=>{looks++;return projectChoice();};
    await p.say('帮我取一个包，先问我再选。');
    const result=await p.say('左边的，继续。');
    const expected=['unknown','pending','changed'].includes(mode)?1:2;
    assert.equal(p.starts.length,expected,mode+JSON.stringify(result));
    assert.equal(looks,1);
    if(expected===2){
      assert.equal(p.starts[0].message,p.starts[1].message);
      assert.match(p.starts[1].message,/左边/);
      assert.notEqual(p.starts[0].requestId,p.starts[1].requestId);
    }
  }
});

test('a free interruption after import can plan the rest, never import the same document twice',async()=>{
  for(const mode of ['next','repeat','unsettled']){
    const repeat=mode==='repeat',open={action:'psd',operation:'open',uploadId:'upload-0'};
    const afterOpen=mode==='unsettled'?()=>({ok:false,errorCode:'provider-failed',billingUnknown:true,session:{opaque:1}}):noCharge;
    const p=await projectProbe([open,afterOpen,repeat?open:{action:'art_layer',operation:'visibility',layerId:'a',visible:false},null]);
    const tools=p.root.NovaFlowFoartTools,base=tools.capture,ops=[];
    const layers=[{id:'a',visible:true},{id:'b',visible:true}];
    tools.capture=()=>({...base(),uploads:[{id:'upload-0',kind:'tool',name:'source.psd',summary:'PSD 2层'}],
      ...(ops.length?{artEditor:{layers}}:{})});
    tools.currentProjectLayers=()=>ops.length?new Map([['L5','a'],['L6','b']]):null;
    tools.execute=async op=>{
      ops.push(op.action);
      return op.action==='psd'?{action:'psd',operation:'open',phase:'completed',message:'已导入画板'}:
        {action:'art_layer',phase:'applied',message:'已隐藏图层'};
    };
    p.api().artAgentChat=async()=>({ok:true,data:{reply:'判断：左侧是红色包。\nL5:红色包\nL6:蓝色包'}});
    const result=await p.say('这份稿子要继续编辑，隐藏左边红色包，其他别动。');
    if(mode==='unsettled'){
      assert.equal(p.starts.length,1);
      assert.deepEqual(ops,['psd']);
      assert.notEqual(result.status,'工具执行已完成');
    }else{
      assert.equal(p.starts.length,2,JSON.stringify(result));
      assert.deepEqual(ops,repeat?['psd']:['psd','art_layer'],JSON.stringify(result));
    }
  }
});

test('an untagged visual choice uses the original look and asks once without paying for a second plan',async()=>{
  for(const [plain,expected] of [
    ['请先确认留前面的圆标还是后排的横幅，我再隐藏另一层并导出。','请先确认留前面的圆标还是后排的横幅？'],
    ['你希望哪一个留在画面里？','你希望哪一个留在画面里？'],
    ['请您选择左侧还是右侧。','请您选择左侧还是右侧？']
  ]){
    const p=await projectProbe([null]);let calls=0;
    p.api().artAgentChat=async req=>{
      calls++;
      req.onDelta(plain.slice(0,-1));
      assert.ok(!p.c.state.canAnswerProject);
      req.onDelta(plain.slice(-1)+'\n');
      assert.equal(p.c.state.canAnswerProject,true);
      req.onDelta('L5:金色标记\nL6:蓝色横幅');
      return {ok:true,data:{reply:plain+'\nL5:金色标记\nL6:蓝色横幅'}};
    };
    const first=await p.say('这两个只保留一个，先问我，其他别动。');
    assert.equal(first.reply,expected);
    assert.equal(p.starts.length,0);
    assert.deepEqual(first.ops,[]);
    await p.say('留左边那个。');
    assert.equal(calls,1);
    assert.equal(p.starts.length,1);
    assert.match(p.starts[0].message,/左边/);
  }
});
test('layer text, instructions and observations are not untagged project choices',async()=>{
  for(const first of ['L5:左还是右？','请确认支付哪个套餐？','标题还是蓝色。','判断：背景还是蓝色。','已隐藏左侧，保留哪一个？']){
    const p=await projectProbe([null]);
    p.api().artAgentChat=async req=>{
      const reply=first+'\nL6:蓝色横幅';
      req.onDelta(reply);
      return {ok:true,data:{reply}};
    };
    const result=await p.say('把左边横幅隐藏，其他别动。');
    assert.equal(p.starts.length,1,first+JSON.stringify(result));
    assert.notEqual(result.reply,first);
  }
});
