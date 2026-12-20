import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {createWorkflowHost} from '../../worker/src/comfy/workflow-host.mjs';
import {withReferences} from '../../worker/src/worker-core.mjs';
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
  env.submit=req=>{
    request=structuredClone(req);
    task={...request,id:'original',output_manifest:{files:[{name:'cutout.png'}]}};
    submits++;throw Error('lost response');
  };
  env.locate=req=>H.matchingTask(allowLocate?[task]:[],req);
  env.query=id=>({...task,id,status:uploads?'completed':'running'});
  env.uploadFile=(id,n)=>{assert.equal(id,'original');assert.equal(n,request.references[0].name);uploads++;};
  env.fetchOutput=async()=>new Blob(['bytes'],{type:'image/png'});
  await f.plan();await f.run();
  assert.equal(f.read().phase,'running');
  allowLocate=true;
  await f.reopen().handle('继续批量制作',[]);
  assert.equal(submits,1);assert.equal(uploads,1);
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

test('a low score never resubmits a compute task whose charge could not be confirmed',async()=>{
  const f=fixture([{...node('n1'),tool:'art_split',params:{}}]);
  const job={rows:[{...node('n1'),tool:'art_split',params:{},compute:true,kind:'layers',status:'working',
    takes:[{finalized:true,grade:{pass:false,score:25,reason:'bad'},free:false}]}],sources:[{id:'s1',name:'in.png'}],settings:{pass:80}};
  await W.run(f.env,job,tools);
  assert.equal(f.read().rows[0].status,'review');
  assert.equal(f.calls.length,0);assert.match(f.messages.at(-1),/费用/);
});
