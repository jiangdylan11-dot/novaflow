import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {createWorkflowHost} from '../../worker/src/comfy/workflow-host.mjs';
import {withReferences} from '../../worker/src/worker-core.mjs';
import {startLocalControlPlane} from '../../control-local/src/server.mjs';
import {call} from '../helpers.mjs';
import {priceTask} from '../../packages/shared/src/pricing.mjs';

const root={Blob,File,TextDecoder,Uint8Array,NovaFlowWebRuntime:{control(){},fetchTaskOutput(){}},
  createImageBitmap:async()=>({width:32,height:32,close(){}}),
  document:{createElement:()=>({
    getContext:()=>({drawImage(){},getImageData:()=>({data:[0,0,0,255]})}),
    toBlob:f=>f(new Blob(['thumb'],{type:'image/png'}))
  })}};
for(const name of ['animation-batch','work-tools','work-compute','work-batch','animation-host']){
  runInNewContext(readFileSync(new URL('../../renderer/xiaotao-'+name+'.js',import.meta.url),'utf8'),root);
}
const W=root.FoartWorkBatch,T=root.FoartWorkTools,H=root.FoartAnimationHost;
for(const id of ['join_files','finish_art','noop_art']){
  T.register({id,section:id==='join_files'?'排版':'美工',input:id==='join_files'?'image+':'image',output:'image',
    usage:'test',params(p){T.fields(p,['value']);return {value:T.int(p.value,0,100)};},
    async run({inputs,env,params}){
      env.events.push(id+'-'+params.value);
      if(env.failOnce){env.failOnce=false;throw Error('temporary');}
      const data=await Promise.all(inputs.map(i=>T.first(i).text()));
      return T.one(new Blob([...data,id==='noop_art'?'':String(params.value)],{type:'image/png'}),'out.png');
    }});
}
const tools=T.available();
const file=(name,data=name)=>({file:new File([data],name),name,kind:name.endsWith('.png')?'image':'tool'});
const doc=file('需求.md','不可改动其他已交付内容，合格线85分');
const node=(id,inputs=['s1'],tool='finish_art',value=5,deliver=true)=>({id,inputs,tool,params:{value},name:'作品'+id,goal:'清晰完整',deliver});
const approved={score:90,pass:true,reason:'完整可辨'};
const reject=(id,value)=>({score:81,pass:true,reason:'内容局部遮挡',fix:{id,params:{value}}});
function fixture(rows,{answers=[],images=[file('a.png')],plan}={}){
  let counter=0,job,files;
  const calls=[],events=[],messages=[],out=new Map(),blobs=new Map();
  const save=j=>{job=structuredClone(j);};
  const env={events,model:'selected',uuid:()=>String(++counter),seed:()=>counter,check(){},wait(){},progress(){},say:t=>messages.push(t),
    init(j,f){save(j);files=f;},image:(j,i)=>files[i],document:H.documentText,preview:b=>b.text(),digest:b=>b.text(),
    read:()=>structuredClone(job),save,bind(){},cleanup:save,remove(){job=null;},
    loadBlob:(j,t)=>blobs.get(t.key),saveBlob:(j,t,v)=>blobs.set(t.key,v),
    async write(j,path,name,b){out.set([...path,name].join('/'),await b.text());},
    async ask(id,text,pics){
      const i=calls.length;
      calls.push({id,text,pics});
      const response=i===0?plan||{rows}:answers.shift()||approved;
      return response.error?response:{ok:true,text:JSON.stringify(response),cost:1};
    }};
  const host={user(){},say:env.say,clear(){},busy(){},progress(){},lock:async(t,f)=>f(env)};
  const c=W.create(host);
  const send=(t,items=[])=>c.handle(t,items);
  return {env,calls,events,messages,out,read:env.read,reopen:()=>W.create(host),send,
    plan:()=>send('请按文档批量制作并入库',[...images,doc]),run:()=>send('开始制作')};
}

test('read-only text and single-purpose video keep their entrances; document plus mixed media enters work planning',()=>{
  const files=[file('a.png'),doc];
  assert.equal(W.wants('能按文档做一批吗？',files),false);
  assert.equal(W.wants('只规划批量制作',files),false);
  assert.equal(W.wants('请按文档批量制作动画',files),false);
  assert.equal(W.wants('批量制作动画再做特效',[...files,file('c.wav')]),true);
  assert.equal(W.wants('按文档要求执行',[file('a.png'),file('动作.md')]),true);
});

test('reject missing inputs, cycles, duplicate spending, unexpected parameters and unknown tools before execution',()=>{
  const src=[{id:'s1',kind:'image'}],a=node('n1');
  for(const rows of [[node('n1',['n1'])],[a,a],[a,node('n2')],[{...a,params:{value:1,url:'elsewhere'}}],
      [{...a,tool:'eval'}],[{...a,deliver:false}],[{...a,inputs:['s1','s1']}]]){
    assert.throws(()=>W.compile(rows,src,tools));
  }
  assert.throws(()=>W.compile([a],[...src,{id:'s2',kind:'audio'}],tools),/遗漏/);
  assert.throws(()=>tools.get('art_transfer').params({prompt:'red'},1));
  assert.throws(()=>tools.get('art_extend').params({top:1,bottom:1,left:1,right:1,prompt:'fill',url:'x'}));
});

test('arbitrary fan-in and fan-out, preserve approved sibling, only revise the private branch',async()=>{
  const f=fixture([node('n1',['s1','s2'],'join_files',1,false),node('n2',['n1']),node('n3',['n1'],'finish_art',4,false),node('n4',['n3'])],
    {images:[file('a.png'),file('b.png')],answers:[approved,reject('n3',7),approved]});
  await f.plan();
  assert.match(f.calls[0].text,/不可改动其他/);
  assert.equal(f.read().settings.pass,85);
  assert.deepEqual(f.events,[]);
  await f.run();
  assert.equal(f.read().phase,'finished',f.messages.at(-1));
  assert.deepEqual(f.events,['join_files-1','finish_art-5','finish_art-4','finish_art-5','finish_art-7','finish_art-5']);
  assert.equal(f.calls.length,4);
  const files=[...f.out].filter(([path])=>path.endsWith('.png'));
  assert.deepEqual(files.map(x=>x[1]),['a.pngb.png15','a.pngb.png145','a.pngb.png175']);
  assert.match(files[1][0],/美工\/04_.*\/未通过\/v1/);
  assert.match(files[2][0],/美工\/04_.*\/v2/);
  assert.match(f.messages.at(-1),/交付 2\/2/);
});

test('unchanged rework reuses score, unapproved input is blocked and independent branch survives',async()=>{
  const f=fixture([node('n1',['s1'],'noop_art'),node('n2',['n1']),node('n3',['s1'],'finish_art',9)],{answers:[reject('n1',9),approved]});
  await f.plan();await f.run();
  assert.deepEqual(f.read().rows.map(r=>r.status),['review','failed','done']);
  assert.equal(f.calls.length,3);
  assert.match(f.read().receipt,/沿用原评分/);
});

test('temporary local failure and four failed writes resume by themselves without rerunning review',async()=>{
  const f=fixture([node('n1')]);f.env.failOnce=true;
  const put=f.env.write;let n=0;
  f.env.write=async(...a)=>{if(a[2]==='out.png'&&n++<4)throw Error('file locked');await put(...a);};
  await f.plan();await f.run();
  assert.equal(f.read().rows[0].status,'done');
  assert.equal(n,5);assert.equal(f.events.length,2);assert.equal(f.calls.length,2);
});

test('a new panel can resume write after permission loss; model switch does not consume prior order',async()=>{
  const f=fixture([node('n1')]),put=f.env.write;
  f.env.write=async(...a)=>{if(a[2]==='out.png')throw Object.assign(Error('permission'),{pause:true,permanent:true});await put(...a);};
  await f.plan();await f.run();
  assert.equal(f.read().phase,'running');
  f.env.write=put;f.env.model='other';
  await f.reopen().handle('继续批量制作',[]);
  assert.match(f.messages.at(-1),/未切换/);
  f.env.model='selected';
  await f.reopen().handle('继续批量制作',[]);
  assert.equal(f.read().phase,'finished');assert.equal(f.events.length,1);assert.equal(f.calls.length,2);
});

test('ambiguous review charge stops at saved request, never charges again even after reopen',async()=>{
  const f=fixture([node('n1')],{answers:[{error:'费用未确认'}]});
  await f.plan();await f.run();
  await f.reopen().handle('继续批量制作',[]);
  assert.match(f.messages.at(-1),/费用未确认/);
  assert.equal(f.calls.length,2);
  assert.equal(f.events.length,1);
  assert.ok([...f.out.keys()].some(k=>k.includes('/待评分/')));
});

test('ask for a real ambiguity once, answer updates the plan, stale or implicit confirmation cannot execute',async()=>{
  const f=fixture([],{plan:{question:'哪个是主角？'},answers:[{rows:[node('n1')]}]});
  await f.plan();assert.equal(f.messages.at(-1),'哪个是主角？');
  await f.send('戴帽子的');
  assert.match(f.calls[1].text,/戴帽子的/);
  await f.reopen().handle('开始批量制作',[]);
  assert.equal(f.events.length,0);
  await f.run();assert.equal(f.events.length,1);
});

test('a lost self-hosted creation reply only queries the original unique inputs; real builder accepts the resulting graph',async()=>{
  const r={...node('n1'),tool:'subject_matte',params:{}};
  const f=fixture([r]),env=f.env;
  let submits=0,uploads=0,request,task,allowLocate=false;
  const progress=[];env.progress=t=>progress.push(t);
  env.submit=req=>{
    request=structuredClone(req);
    task={...request,id:'original',output_manifest:{files:[{name:'cutout.png'}]}};
    submits++;throw Error('lost response');
  };
  env.locate=req=>H.matchingTask(allowLocate?[task]:[],req);
  env.query=id=>({...task,id,progress:37,status:uploads?'completed':'running'});
  env.uploadFile=(id,n)=>{assert.equal(id,'original');assert.equal(n,request.references[0].name);uploads++;};
  env.fetchOutput=async()=>new Blob(['bytes'],{type:'image/png'});
  await f.plan();await f.run();
  assert.equal(f.read().phase,'running');
  allowLocate=true;
  await f.reopen().handle('继续批量制作',[]);
  assert.equal(submits,1);assert.equal(uploads,1);
  assert.ok(progress.some(t=>t.includes('节点处理中 37%')));
  assert.ok(progress.some(t=>t.includes('正在取回原文件')));
  assert.equal(f.read().phase,'finished',f.messages.at(-1));
  assert.equal(H.matchingTask([task,task],request),null);
  assert.equal(H.matchingTask([{...task,parameters:{__args:[]}}],request),null);
  assert.equal(priceTask(request.task_type,request.parameters).creditCost,0);
  const rendererDir=fileURLToPath(new URL('../../worker-renderer/',import.meta.url));
  const host=await createWorkflowHost({rendererDir,objectInfo:{
    BiRefNetRMBG:{input:{required:{image:['IMAGE'],model:[['BiRefNet-general']]},optional:{background:[['Alpha','Color'],{default:'Alpha'}]}}}
  }});
  const options=withReferences(request.parameters,['uploaded.png'],request.references,request.workflow.method);
  const graph=await host.buildGraph({...request.workflow,options});
  assert.equal(graph['1'].inputs.image,'uploaded.png');assert.equal(graph['2'].class_type,'BiRefNetRMBG');
});

test('no paid retry on a task reporting a nonzero cost, including after a controller restart',async()=>{
  const f=fixture([{...node('n1'),tool:'art_upscale',params:{resolution:1024}}]);
  let count=0,req;
  f.env.submit=r=>{count++;req=r;return 'A';};
  f.env.query=id=>({...req,id,status:'failed',estimated_credit_cost:1,charged_credit_cost:1});
  await f.plan();await f.run();await f.reopen().handle('继续批量制作',[]);
  assert.equal(count,1);assert.equal(f.read().rows[0].status,'blocked');
});

function spineTools(){
  root.FoartSpineAssemble={create(){}};root.FoartSpineCheck={player(){}};root.NovaFlowSequenceAtlas={createWriter(){}};
  return T.available();
}
test('only restore measured offsets when tracks share a rest pose; no inference for unrelated layers',()=>{
  const tracks=[[[0,0,0,0,1,1],[1,0,0,90,1,1]],[[0,0,0,0,1,1],[1,0,0,90,1,1]]];
  const params={seconds:1,tracks},layout=[[-30,0,.5,1],[35,0,1,1]];
  const {recover}=spineTools().get('spine_motion');
  const changed=recover({params,layout});
  assert.equal(changed.tracks[0][0][1],-30);assert.equal(changed.tracks[1][1][2],35);
  assert.equal(recover({params,layout:null}),null);
  tracks[1][1]=[1,0,-5,0,1,1];
  const individual=recover({params,layout});
  assert.equal(individual.tracks[1][1][1],35);
  assert.equal(individual.tracks[1][1][2],-5);
  tracks[1][0][1]=2;assert.equal(recover({params,layout}),null);
});

test('truncated correction can preserve a complete rejection but cannot authorize a pass or an edit',()=>{
  const prefix='{"score":42,"pass":false,"reason":"遮挡","fix":{"id":"n2","params":{';
  const r=W.reviewData(prefix,80);
  assert.equal(r.grade.score,42);assert.equal(r.fix,undefined);
  assert.throws(()=>W.reviewData(prefix.replace('false','true').replace('42','90'),80));
  assert.throws(()=>W.reviewData('{"pass":false,"fix":{',80));
});

test('explicit final format must be planned and checked against bytes before a visual score can approve it',async()=>{
  spineTools();
  root.NovaFlowProductionTools={image_format_convert:{encodeFile:async(f,fmt)=>({width:32,height:32,blob:new Blob(['encoded'],{type:'image/'+fmt})})}};
  const f=fixture([node('n1')]);
  await f.send('按文档批量制作',[file('a.png'),file('brief.md','交付透明 WebP。')]);
  assert.equal(f.read().rows.length,2);assert.equal(f.read().rows[0].deliver,false);
  assert.match(f.messages.at(-1),/WEBP（入库）/);
  await f.run();assert.ok([...f.out.keys()].some(k=>k.endsWith('image.webp')));
  assert.equal(f.calls.length,2);
  const g=fixture([node('n1')]);
  await g.send('按文档批量制作',[file('a.webp'),file('brief.md','原始文件是 a.webp，不要转成 JPG。')]);
  assert.equal(g.read().rows.length,1);
  const bundle=fixture([node('n1'),{...node('n2'),tool:'spine_motion',params:{seconds:2,tracks:[[[0,0,0,0,1,1],[2,1,1,0,1,1]]]}},
    {...node('n3',['n2']),tool:'project_preview',params:{}}]);
  await bundle.send('按文档批量制作',[file('a.png'),file('brief.md','交付透明 WebP 和带预览的 Spine。')]);
  assert.deepEqual(bundle.read().rows.filter(r=>r.deliver).map(r=>r.tool),['spine_motion','image_format_convert']);
});

test('heterogeneous inputs require actual prior motion plus a replacement texture in order',()=>{
  const t=spineTools(),src=[{id:'s1',kind:'image'},{id:'s2',kind:'image'}];
  const motion={...node('n1'),tool:'spine_motion',params:{seconds:1,tracks:[[[0,0,0,0,1,1],[1,0,7,0,1,1]]]}};
  const swap={...node('n2',['n1','s2']),tool:'spine_replace',params:{part:1}};
  assert.equal(W.compile([motion,swap],src,t)[1].kind,'spine');
  assert.throws(()=>W.compile([motion,{...swap,inputs:['s2','n1']}],src,t));
  assert.throws(()=>W.compile([motion,{...swap,inputs:['n1']}],src,t));
  assert.throws(()=>W.compile([{...motion,tool:'art_size',params:{longEdge:50}},swap],src,t));
});

test('planning may span multiple model pages and many independent outputs with a shared input',async()=>{
  const rows=Array.from({length:31},(_,i)=>node('n'+(i+1),['s1'],'finish_art',i+1));
  const f=fixture([],{plan:{rows:rows.slice(0,12),more:true},answers:[{rows:rows.slice(12,24),more:true},{rows:rows.slice(24)}]});
  await f.plan();assert.equal(f.read().rows.length,31);
  assert.equal(f.calls.length,3);assert.equal(f.events.length,0);
  await f.run();assert.equal(f.events.length,31);
  assert.equal(f.out.size,32);assert.match(f.messages.at(-1),/交付 31\/31/);
});

test('reject corrective attempts to change the approved delivery format or dimensions',async()=>{
  const r={...node('n1'),tool:'art_size',params:{width:100,height:100,fit:'contain'}};
  const f=fixture([r],{answers:[{...reject('n1',0),fix:{id:'n1',params:{...r.params,width:50}}},{stop:true}]});
  await f.plan();await f.run();
  assert.equal(f.read().rows[0].status,'review');
  assert.equal(f.read().rows[0].takes.length,1);
});

for(const free of [true,false])test('a low score cannot resubmit a legacy take without settlement, cached free='+free,async()=>{
  const f=fixture([{...node('n1'),tool:'art_split',params:{}}]);
  const job={rows:[{...node('n1'),tool:'art_split',params:{},compute:true,kind:'layers',status:'working',
    takes:[{finalized:true,grade:{pass:false,score:25,reason:'bad'},free}]}],sources:[{id:'s1',name:'in.png'}],settings:{pass:80}};
  await W.run(f.env,job,tools);
  assert.equal(f.read().rows[0].status,'review');
  assert.equal(f.calls.length,0);assert.match(f.messages.at(-1),/费用/);
});

test('capacity check is authenticated, method-scoped and creates no task',async ctx=>{
  const server=await startLocalControlPlane({port:0});
  ctx.after(()=>server.server.close());
  const path='/api/web/capabilities?workMethod=';
  const get=(method,token)=>call(server.url,'GET',path+method,{token});
  assert.equal((await get('defaultRmbgWorkflow')).status,401);
  const {body}=await call(server.url,'POST','/dev/login',{body:{email:'work-capacity@novaflow.local',balance:0}});
  const token=body.session.token;
  assert.equal((await get('unknownWorkflow',token)).status,400);
  const reply=await get('defaultRmbgWorkflow',token);
  assert.equal(reply.body.available_workers,0);
  assert.equal(reply.body.workMethod,'defaultRmbgWorkflow');
  assert.equal((await call(server.url,'GET','/api/web/tasks',{token})).body.tasks.length,0);
});

test('a recoverable node outage preserves descendants and only sends when available',async()=>{
  const f=fixture([{...node('n1'),tool:'subject_matte',params:{},deliver:false},node('n2',['n1'])]);
  let probes=0,posts=0,request;
  f.env.preflight=()=>{if(++probes===1)throw Object.assign(Error('offline'),{recoverable:true});};
  f.env.submit=req=>{request=req;posts++;return 'id';};
  f.env.query=id=>({...request,id,status:'completed',output_manifest:{files:[{name:'done.png'}]}});
  f.env.fetchOutput=async()=>new Blob(['ready'],{type:'image/png'});
  await f.plan();await f.run();
  assert.equal(f.read().phase,'finished',f.messages.at(-1));
  assert.equal(probes,2);assert.equal(posts,1);assert.deepEqual(f.events,['finish_art-5']);
});

test('a positive settlement overrides a contradictory unsent/retry flag, including on reopen',async()=>{
  const f=fixture([node('n1')],{answers:[{error:'ambiguous',unsent:true,transient:true,cost:4}]});
  await f.plan();await f.run();await f.reopen().handle('继续批量制作',[]);
  assert.equal(f.calls.length,2);
  assert.equal(f.read().meter.credits,5);
  assert.equal(f.read().receipts.at(-1).unsent,false);
  assert.match(W.report(f.read()),/4 积分/);
  assert.equal(f.read().phase,'running');
});

test('repair a failed mask locally, even on a paid node, and use the corrected output downstream',async()=>{
  let posts=0,repairs=0;
  T.register({id:'mask_test',section:'抠图',input:'image',output:'image',usage:'test',compute:true,params:p=>p,
    run({take}){posts++;take.id='node-1';take.free=false;take.credits=4;return T.one(new Blob(['v1']),'image.png');},
    async inspectLocal(src,out){if(await T.first(out).text()==='v1')return 'spill';out.measurement='current result measured';},
    async repairLocal(src,prev){assert.equal(await T.first(prev).text(),'v1');repairs++;
      return {...T.one(new Blob(['v2']),'image.png'),comparison:new Blob(['both'])};}
  });
  const f=fixture([{...node('n1'),tool:'mask_test',params:{}},node('n2',['n1'])]);
  const write=f.env.write;
  f.env.write=(...args)=>{if(args[1].includes('v2'))throw Object.assign(Error('lost permission'),{pause:true});return write(...args);};
  await f.plan();await f.run();
  assert.equal(f.read().phase,'running');
  f.env.write=write;await f.reopen().handle('继续批量制作',[]);
  assert.equal(f.read().phase,'finished',f.messages.at(-1));
  assert.equal(posts,1);assert.equal(repairs,1);
  assert.equal(f.calls.length,3);
  assert.match(f.calls[1].text,/current result measured/);
  assert.equal(f.calls[1].pics.at(-2),'both');
  assert.equal(f.calls[2].pics.at(-1),'v25');
  assert.ok([...f.out.keys()].some(n=>n.includes('未通过/v1')));
  assert.match(W.report(f.read()),/node-1 节点4 积分/);
});

test('mixed video timelines bind every source and refuse unrepresentable clips',()=>{
  root.electronAPI={videoEditorExport(){}};
  try{
    const t=T.available(),sources=[{id:'s1',kind:'video'},{id:'s2',kind:'image'}];
    const params={width:640,height:480,fps:24,format:'mp4',clips:[[0,0,1,1,0,0,true],[0,0,1,1,0,0,false]]};
    const compile=(v={})=>W.compile([{...node('n1',['s1','s2']),tool:'video_edit',params:{...params,...v}}],sources,t);
    assert.equal(compile()[0].kind,'video');
    for(const v of [{width:101},{clips:[]},{format:'webm'},{outputPath:'x'}])assert.throws(()=>compile(v));
  }finally{delete root.electronAPI;}
});

test('only expose drawing with an explicit local route; never accept a provider or graph from a document',()=>{
  root.__NovaFlowArtGenerate={state:{provider:'local',localQwen21Variant:'turbo',seed:42,randomSeed:false}};
  root.NovaFlowArtGenerateModels={capabilityFor:()=>({referenceLimit:2,engine:'qwen-2.1'})};
  root.NovaFlowUiDesignGenerateWorkflow={};
  try{
    const t=T.available(),params={width:640,height:640,prompt:'夜航提灯'};
    const base={...node('n1',[]),tool:'art_draw',params};
    const row=W.compile([base],[],t)[0];
    assert.equal(row.config.mode,'txt2img');
    assert.equal(row.config.seed,42);
    assert.throws(()=>W.compile([{...base,params:{...params,provider:'external'}}],[],t));
    assert.throws(()=>W.compile([{...base,params:{...params,__args:[]}}],[],t));
    assert.throws(()=>W.compile([node('n1',[])],[],t));
    assert.throws(()=>W.compile([{...base,tool:'ui_design',params:{...params,preserveLayout:true}}],[],t));
    root.__NovaFlowArtGenerate.state.provider='gpt';
    assert.equal(T.available().has('art_draw'),false);
    assert.equal(T.available().has('ui_design'),false);
  }finally{delete root.__NovaFlowArtGenerate;delete root.NovaFlowArtGenerateModels;delete root.NovaFlowUiDesignGenerateWorkflow;}
});

test('a format-only plan inherits the unique output dimensions, a mismatched bitmap cannot be graded as a pass',async()=>{
  root.NovaFlowProductionTools={image_format_convert:{encodeFile:async()=>({width:512,height:512,blob:new Blob(['encoded'],{type:'image/webp'})})}};
  const row={...node('n2',['n1']),name:'背包小图',tool:'image_format_convert',params:{format:'webp',quality:90},goal:'256×256 WebP'};
  const f=fixture([node('n1'),row]);
  await f.send('按文档批量制作',[file('a.png'),file('brief.md','原画 512×512 PNG，另交付 256×256 WebP 小图')]);
  assert.equal(f.read().rows[1].params.width,256);
  assert.match(f.messages.at(-1),/256×256 WEBP/);
  await f.run();
  assert.notEqual(f.read().rows[0].status,'done');
  assert.ok(f.read().rows[0].takes.some(t=>t.grade?.reason.includes('实际 32×32')));
  assert.equal(f.calls.some(x=>x.text.startsWith('仅审核本项实际交付')),false);
});

test('effect restyle requires source video first and the complete original payload when looking up a lost operation',()=>{
  root.NovaFlowAifxRestyleWorkflow={buildWorkflow(){},MAX_REFERENCE_IMAGES:4};
  try{
    const t=T.available(),sources=[{id:'s1',kind:'video'},{id:'s2',kind:'image'}];
    const row={...node('n1',['s1','s2']),tool:'effect_restyle',params:{prompt:'按参考材质保留原运动'}};
    assert.equal(W.compile([row],sources,t)[0].kind,'video');
    const params=extra=>W.compile([{...row,params:{...row.params,...extra}}],sources,t)[0].params;
    assert.equal(params({}).strength,undefined);
    assert.equal(params({strength:0}).strength,0);
    assert.equal(params({tint:'#12FFaB'}).tint,'#12ffab');
    for(const invalid of [{tint:'blue'},{tint:['#112233']},{strength:-1},{strength:101},{strength:1.5},{steps:300}])
      assert.throws(()=>params(invalid));
    assert.throws(()=>W.compile([{...row,inputs:['s2','s1']}],sources,t));
    const request={task_type:'renderer_workflow',workflow:{module:'NovaFlowAifxRestyleWorkflow',method:'buildWorkflow'},
      parameters:{sourceVideo:'unique.mp4',referenceImages:['a.png'],supplement:'keep',seed:55}};
    const task={...request,id:'original',model_id:'minimax-h3'};
    assert.equal(H.matchingTask([task],request),'original');
    assert.equal(H.matchingTask([{...task,parameters:{...task.parameters,strength:12}}],request),null);
    assert.equal(H.matchingTask([{...task,parameters:{...task.parameters,referenceImages:['b.png']}}],request),null);
  }finally{delete root.NovaFlowAifxRestyleWorkflow;}
});

test('a constrained local result cannot trigger a fresh order, a new bill or a false pass',async()=>{
  let runs=0;
  T.register({id:'protected_mask_test',input:'image',output:'image',usage:'test',section:'test',compute:true,
    params:p=>p,run({take}){
      runs++;take.localOnly=true;
      return {...T.one(new Blob(['protected']),'file.png'),constraint:'选区外有残留，已保护'};
    }});
  const f=fixture([node('n1',['s1'],'protected_mask_test'),node('n2',['n1']),node('n3')]);
  await f.plan();await f.run();
  assert.equal(runs,1);
  assert.deepEqual(f.read().rows.map(r=>r.status),['review','failed','done']);
  assert.equal(f.calls.length,2);
  assert.match(f.messages.at(-1),/选区外有残留/);
});

test('server acknowledgement lost with unknown cost is written to the warehouse before pausing',async()=>{
  let count=0;
  const f=fixture([{...node('n1'),tool:'subject_matte',params:{}}]);
  f.env.submit=()=>{count++;throw Error('timeout');};
  f.env.locate=()=>null;
  await f.plan();await f.run();
  await f.reopen().handle('继续批量制作',[]);
  assert.equal(count,1);
  assert.equal(f.read().phase,'running');
  const summary=[...f.out.entries()].find(([key])=>key.endsWith('清单与评分.txt'));
  assert.match(summary[1],/创建结果未确认/);
});
