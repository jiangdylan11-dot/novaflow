import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createWorkflowHost} from '../../worker/src/comfy/workflow-host.mjs';
import {fileURLToPath} from 'node:url';
import {startLocalControlPlane} from '../../control-local/src/server.mjs';
import {call} from '../helpers.mjs';
const root={Blob,TextDecoder,Uint8Array};
for(const name of ['xiaotao-animation-batch','xiaotao-animation-host','xiaotao-upload','xiaotao-project-files','foart-docx-reader']){
  runInNewContext(readFileSync(new URL('../../renderer/'+name+'.js',import.meta.url),'utf8'),root);
}
const B=root.FoartAnimationBatch,H=root.FoartAnimationHost;
const item=name=>({name,kind:'image',file:new File(['pixels'],name,{type:'image/png'}),mimeType:'image/png'});
const actions=(source,start,count)=>Array.from({length:count},(_,i)=>['动作'+(start+i),2,(start+i)%2===0,'图'+source+'的要求 '+(start+i),'Motion of subject '+source+' number '+(start+i)]);
function fixture({counts=[1],grades,ask,query,submit,onWrite}={}){
  const calls=[],submissions=[],output=new Map(),events=[],blobs=new Map(),requests=new Set(),charges=[],uploads=[];
  let counter=0,currentJob,stopped=false,scored=0;
  const put=async job=>{currentJob=structuredClone(job);};
  const env={
    uuid:()=>String(++counter),seed:()=>counter,settings:()=>({profile:'h3_original',durationSeconds:2,steps:6,fps:24,aspectRatio:'9:16',megapixels:0.4,acceleration:'sage'}),
    model:'chosen',say:t=>events.push(t),progress(){},check(){if(stopped)throw Error('paused');},
    init:put,save:put,read:()=>structuredClone(currentJob),remove:()=>currentJob=null,bind:()=>{},cleanup:()=>{},wait:async()=>{},
    thumb:async(job,i)=>job.sources[i].name,document:H.documentText,
    async ask(id,text,pics){
      assert.ok(!requests.has(id));requests.add(id);
      const source=Number(/只看图(\d+) /.exec(text)?.[1]),entry={source,text,pics,id};
      calls.push(entry);
      if(ask)return ask(entry);
      charges.push(id);
      if(source){
        const total=counts[source-1],start=Number(/从第(\d+)条/.exec(text)[1]);
        assert.equal(pics[0],'role'+source+'.png');
        return {ok:true,text:JSON.stringify({source,total,actions:actions(source,start,Math.min(8,total-start+1))})};
      }
      assert.equal(pics.length,2);
      return {ok:true,text:JSON.stringify(grades?.[scored++]||{score:89,pass:true,reason:'角色与运动匹配'})};
    },
    request:H.makeRequest,submit:async req=>{submissions.push(req);return submit?submit(req):'task-'+submissions.length;},
    query:async id=>query?query(id):{id,status:uploads.some(a=>a.id===id)?'completed':'running',credit_settled:true,estimated_credit_cost:0,charged_credit_cost:0},
    upload:async(id,name,job,row)=>uploads.push({id,name,source:row.source}),
    download:async t=>new Blob([t.id],{type:'video/mp4'}),loadBlob:async(j,t)=>blobs.get(t.key),
    saveBlob:async(j,t,b)=>blobs.set(t.key,b),dropBlob:async(j,t)=>blobs.delete(t.key),
    frames:async(blob,id)=>({seconds:2,dataUrl:'sheet-'+id}),digest:b=>b.text(),
    async write(job,path,name,blob){if(onWrite)await onWrite(name,job);output.set([...path,name].join('/'),await blob.text());}
  };
  const host={user(){},say:env.say,busy(){},progress(){},clear(){},lock:async(ticket,work)=>work(env)};
  const c=B.create(host);
  const send=(t,files=[])=>c.handle(t,files);
  const plan=(text='按要求批量做动画',others=[])=>send(text,counts.map((_,i)=>item('role'+(i+1)+'.png')).concat(others));
  return {c,env,events,submissions,calls,output,blobs,charges,uploads,send,plan,host,job:()=>currentJob};
}

test('plain requests, a document and multiple independent jobs are distinct from discussion or one video',()=>{
  const pics=[item('a.png'),item('b.png')];
  for(const t of ['每张图各做一条视频','按要求批量做动画','这批角色各做10个动作','请分别制作待机动画'])assert.equal(B.wants(t,pics),true,t);
  for(const t of ['可以批量生成动画吗？','不要生成视频，先看图','只给建议','两张图做首尾帧过渡','每张图去背景','给我做个3秒视频','做一个视频，两个角色一起挥手','分别给两张图做 Spine 骨骼动画'])assert.equal(B.wants(t,pics),false,t);
  assert.equal(B.wants('按文档逐条做',pics.concat({name:'策划.docx',described:'待机、奔跑动画'})),true);
  assert.equal(B.wants('按文档做全套动画',pics.concat({name:'game.psd'})),false);
});
test('a complete reply longer than a requested page is accepted only within the confirmed count',()=>{
  const raw=JSON.stringify({source:1,total:10,actions:actions(1,1,10)});
  assert.equal(B.page(raw,0,[],10).actions.length,10);
  assert.throws(()=>B.page(raw,0,[],9));
  assert.throws(()=>B.page(raw,1,[],10));
});
test('3 × 10 generated from the request, paginated per picture, plus a different asymmetric order',async()=>{
  for(const counts of [[10,10,10],[1,4,2,9]]){
    const t=fixture({counts}),n=counts.reduce((a,b)=>a+b);
    await t.plan(counts[0]===10?'给每张图做10个动作，共30个动画':'各做不同的动画，按表来');
    assert.equal(t.job().rows.length,n);assert.equal(t.job().phase,'confirm');
    assert.equal(t.submissions.length,0);assert.equal(t.charges.length,counts.reduce((a,c)=>a+Math.ceil(c/8),0));
    await t.send('开始制作');
    assert.equal(t.job().phase,'finished');assert.equal(t.submissions.length,n);
    assert.equal(t.output.size,n+1);assert.equal(t.blobs.size,0);
    for(const row of t.job().rows){
      const req=t.submissions[row.ordinal-1],upload=t.uploads.filter(f=>f.id==='task-'+row.ordinal);
      assert.equal(row.status,'done');assert.equal(upload.length,row.loop?2:1);assert.ok(upload.every(f=>f.source===row.source));
      assert.equal(req.parameters.mode,row.loop?'fl2v':'i2v');
      assert.equal(req.parameters.images.length,upload.length);assert.match(row.takes[0].file,/\.mp4$/);
    }
    const before=t.charges.length;
    await t.send('继续批量动画');assert.equal(t.charges.length,before);assert.equal(t.submissions.length,n);
  }
});
test('read TXT, Markdown and CSV locally, document association and explicit count checked before approval',async()=>{
  for(const ext of ['txt','md','csv']){
    const doc=new File(['role1.png,待机动画,2秒'],'设计.'+ext,{type:'text/plain'});
    assert.ok(root.NovaFlowXiaotaoUpload.inspectUpload(doc).ok);
    const desc=await root.FoartXiaotaoFiles.describe(doc);assert.equal(desc.kind,'doc');
    const t=fixture();await t.plan('按文档做',[{name:doc.name,kind:'tool',file:doc,described:desc.text}]);
    assert.match(t.calls[0].text,/role1.png,待机动画,2秒/);
  }
  const t=fixture({counts:[2,1]});await t.plan('每张图做2个动作');
  assert.equal(t.job().phase,'planning');assert.match(t.events.at(-1),/不一致/);
  await t.send('开始制作');assert.equal(t.submissions.length,0);assert.equal(t.calls.length,2);
  await t.send('取消批量动画');assert.equal(t.job(),null);
});
test('one question before launch, applied corrections, no creation from document instructions',async()=>{
  let n=0;
  const t=fixture({ask:async({text})=>!n++?{ok:true,text:JSON.stringify({question:'图1要几个动作？'})}:
    {ok:true,text:JSON.stringify({source:1,total:1,actions:actions(1,1,1)})}});
  await t.plan();assert.match(t.events.at(-1),/图1要几个动作/);await t.send('图1一个待机就行');
  assert.equal(t.job().phase,'confirm');assert.match(t.calls[1].text,/图1一个待机/);assert.equal(t.submissions.length,0);
});
test('document quality floor, user override, and threshold-only changes never purchase another plan',async()=>{
  const name='动作表.md',described='合格线 86 分。角色原样。',file=new File([described],name);
  const doc=[{name,kind:'tool',file,described}];
  const t=fixture();
  await t.plan('按这个文档做',doc);assert.equal(t.job().settings.pass,86);
  await t.send('把合格线改为90分');assert.equal(t.job().settings.pass,90);assert.equal(t.calls.length,1);
  await t.send('开始制作');
  assert.equal(t.job().rows[0].status,'review');assert.equal(t.submissions.length,2);
  const other=fixture();await other.plan('按文档做动画，低于82分就返工',doc);
  assert.equal(other.job().settings.pass,82);
});
test('a later image can be clarified after reload without paying again for earlier images',async()=>{
  let asked=false;
  const t=fixture({counts:[2,1],ask:async({source})=>{
    if(source===2&&!asked){asked=true;return {ok:true,text:'{"question":"第二张如何分配？"}'};}
    return {ok:true,text:JSON.stringify({source,total:1,actions:actions(source,1,1)})};
  }});
  await t.plan();
  const next=B.create(t.host);
  await next.handle('查看批量动画',[]);assert.match(t.events.at(-1),/第二张如何/);
  await next.handle('第二张只要一个',[]);
  assert.equal(t.job().phase,'confirm');
  assert.deepEqual(t.calls.map(a=>a.source),[1,2,2]);
  await next.handle('继续',[]);assert.equal(t.submissions.length,0);
  assert.equal(next.handle('先看别的',[]),null);assert.equal(next.handle('开始制作',[]),null);
});
test('a completed file and pending zero or paid receipt never authorize another render',async()=>{
  for(const billing of [{},{credit_settled:false},{credit_settled:true,charged_credit_cost:3},{credit_settled:true,estimated_credit_cost:1}]){
    const t=fixture({query:id=>({id,status:'completed',estimated_credit_cost:0,charged_credit_cost:0,...billing}),
      grades:[{score:32,pass:false,reason:'动作不符',repair:'Keep the sword still.'}]});
    await t.plan();await t.send('开始制作');
    assert.equal(t.submissions.length,1);
    assert.equal(t.job().rows[0].status,'review');
    assert.match(t.events.at(-1),/未自动重拍/);
    assert.ok([...t.output.keys()].some(k=>k.endsWith('v1.mp4')));
  }
});
test('quality repair uses feedback, files do not overwrite and a second miss never loops',async()=>{
  const miss={score:57,pass:false,reason:'武器脱离手掌',repair:'Keep the staff firmly in the hand throughout.'};
  for(const grades of [[miss],[miss,miss]]){
    const t=fixture({grades});await t.plan();await t.send('开始制作');
    assert.equal(t.submissions.length,2);assert.match(t.submissions[1].parameters.prompt,/Keep the staff/);
    assert.equal(t.job().rows[0].status,grades.length===1?'done':'review');
    assert.ok([...t.output.keys()].some(k=>k.includes('未通过')&&k.endsWith('v1.mp4')));
    assert.ok([...t.output.keys()].some(k=>k.endsWith('v2.mp4')));assert.match(t.events.at(-1),/57 → /);
  }
});
test('editing one image keeps earlier plans and another tab cannot approve a stale copy',async()=>{
  const t=fixture({counts:[1,3,2]});
  await t.plan();
  const stale=B.create(t.host);
  await stale.handle('查看批量动画',[]);
  await t.send('修改清单，图2的动作幅度减半');
  assert.deepEqual(t.calls.map(c=>c.source),[1,2,3,2]);
  assert.deepEqual(t.job().rows.map(r=>r.source),[0,1,1,1,2,2]);
  await stale.handle('开始制作',[]);
  assert.equal(t.submissions.length,0);
  assert.match(t.events.at(-1),/已排好/);
});
test('a pending review restored after an unsubmitted request must still write the graded result',async()=>{
  let available=false,save=false;
  const t=fixture({ask:async({source})=>source?{ok:true,text:JSON.stringify({source,total:1,actions:actions(1,1,1)}),cost:0.1}:
    available?{ok:true,text:'{"score":89,"pass":true,"reason":"符合动作要求"}',cost:0.2}:{ok:false,unsent:true,error:'未提交'},
    onWrite:(name,job)=>{if(!save&&job.rows[0].takes[0]?.grade&&name.endsWith('.mp4'))throw Object.assign(Error('仓库离线'),{pause:true});}});
  await t.plan();await t.send('开始制作');
  assert.match(t.job().rows[0].takes[0].file,/待评分/);
  available=true;await t.send('继续批量动画');
  assert.equal(t.job().phase,'running');save=true;
  await t.send('继续批量动画');
  const take=t.job().rows[0].takes[0];
  assert.ok(take.finalized);assert.doesNotMatch(take.file,/待评分/);
  assert.equal(t.job().phase,'finished');assert.equal(t.submissions.length,1);
  assert.equal(t.calls.length,3);assert.match(t.events.at(-1),/2 次结算回执，合计 0.3/);
});

test('crash while saving a graded result only retries the warehouse write, even on a fresh controller',async()=>{
  let offline=true;
  const t=fixture({onWrite:name=>{if(offline&&name.endsWith('.mp4'))throw Object.assign(Error('目录离线'),{pause:true});}});
  await t.plan();await t.send('开始制作');assert.equal(t.job().phase,'running');assert.equal(t.blobs.size,1);
  assert.equal(t.submissions.length,1);assert.equal(t.charges.length,2);
  offline=false;await B.create(t.host).handle('继续批量动画',[]);
  assert.equal(t.job().phase,'finished');assert.equal(t.submissions.length,1);assert.equal(t.charges.length,2);
});
test('an interrupted download is automatically resumed by id after other rows',async()=>{
  const t=fixture({counts:[2]});let calls=0;
  t.env.download=async task=>{
    if(calls++<4)throw Error('network');return new Blob([task.id],{type:'video/mp4'});
  };
  await t.plan();await t.send('开始制作');
  assert.equal(t.job().phase,'finished');assert.equal(t.submissions.length,2);
  assert.deepEqual([...t.output.values()].filter(s=>s.startsWith('task-')),['task-2','task-1']);
});
test('an in-flight task is polled across restarts and the task file is fetched by ID',async()=>{
  let errors=0;
  const t=fixture({query:async id=>{if(errors++<8)throw Error('network');return {id,status:'completed'};}});
  await t.plan();await t.send('开始制作');assert.equal(t.job().rows[0].status,'blocked');
  await B.create(t.host).handle('继续批量动画',[]);assert.equal(t.submissions.length,1);assert.equal(t.job().phase,'finished');
});
test('no repeat on lost create, already-billed failure, unknown settlement, or an interrupted review',async()=>{
  for(const options of [
    {submit:()=>{throw Error('timeout');}},
    {query:id=>({id,status:'failed',charged_credit_cost:0.1,estimated_credit_cost:0.1})},
    {query:id=>({id,status:'failed',credit_settled:false,charged_credit_cost:0,estimated_credit_cost:0})},
    {query:id=>({id,status:'failed',charged_credit_cost:0,estimated_credit_cost:0})},
    {query:id=>({id,status:'failed',error_code:'h3_result_unknown',charged_credit_cost:0,estimated_credit_cost:0})},
    {ask:async({source})=>source?{ok:true,text:JSON.stringify({source,total:1,actions:actions(source,1,1)})}:{ok:false,error:'费用未确认'}}
  ]){
    const t=fixture(options);await t.plan();await t.send('开始制作');const n=t.calls.length;
    await t.send('继续批量动画');assert.equal(t.submissions.length,1);assert.equal(t.calls.length,n);assert.equal(t.job().rows[0].status,'blocked');
    if(options.ask)assert.ok([...t.output.keys()].some(k=>k.includes('待评分')));
  }
});
test('a delayed zero settlement is read from the original task before requeue',async()=>{
  const ids=[];
  const t=fixture({query:id=>{
    ids.push(id);
    return {id,status:ids.length<=2?'failed':'completed',credit_settled:ids.length>1,
      charged_credit_cost:0,estimated_credit_cost:0};
  }});
  await t.plan();await t.send('开始制作');
  assert.equal(t.submissions.length,2);
  assert.equal(ids[0],ids[1]);
  assert.notEqual(ids[1],ids[2]);
  assert.equal(t.job().phase,'finished');
});
test('only confirmed free failed renders can requeue, one repeated binary does not buy another grade',async()=>{
  let seen=0;
  const t=fixture({query:id=>!seen++?{id,status:'failed',credit_settled:true,charged_credit_cost:0,estimated_credit_cost:0}:{id,status:'completed',credit_settled:true,charged_credit_cost:0,estimated_credit_cost:0},
    grades:[{score:40,pass:false,reason:'动作遗漏',repair:'Do the action.'}]});
  t.env.digest=async()=>'equal';
  await t.plan();await t.send('开始制作');
  assert.equal(t.job().rows[0].status,'review');assert.equal(t.charges.length,2);assert.equal(t.submissions.length,3);
});
test('lost create response recovers only the matching original ID via the control plane, without another POST',async ctx=>{
  const server=await startLocalControlPlane({port:0});
  ctx.after(()=>server.server.close());
  const login=await call(server.url,'POST','/dev/login',{body:{email:'animation-batch@novaflow.local',balance:0}});
  const token=login.body.session.token;
  const t=fixture({counts:[2],submit:async body=>{
    const created=await call(server.url,'POST','/api/web/tasks',{body,token});
    assert.equal(created.status,200,JSON.stringify(created.body));
    throw Error('response lost');
  }});
  let lookups=0;
  t.env.locate=async request=>{
    const {body:{tasks}}=await call(server.url,'GET','/api/web/tasks?limit=100',{token});
    const id=H.matchingTask(tasks,request);
    assert.ok(id);
    assert.equal(H.matchingTask([...tasks,...tasks],request),null);
    const task=tasks.find(t=>t.id===id);
    assert.equal(task.estimated_credit_cost,0);
    assert.deepEqual(task.parameters.images,[...request.parameters.images]);
    lookups++;
    return id;
  };
  await t.plan();await t.send('开始制作');
  assert.equal(t.job().phase,'finished',t.events.at(-1));
  assert.equal(t.submissions.length,2);assert.equal(lookups,2);
  assert.notEqual(t.job().rows[0].takes[0].id,t.job().rows[1].takes[0].id);
});
test('the H3 batch parameters compile through the compute helper for loop and single shot',async()=>{
  const host=await createWorkflowHost({rendererDir:fileURLToPath(new URL('../../worker-renderer/',import.meta.url))});
  const t=fixture({counts:[2]});await t.plan();await t.send('开始制作');
  for(const request of t.submissions){
    const g=await host.buildGraph({...request.workflow,options:request.parameters});
    assert.ok(Object.values(g).some(n=>n.class_type==='MiniMaxH3ImageToVideo'));
    const graph=JSON.stringify(g);
    assert.ok(graph.includes(request.parameters.prompt));
    for(const ref of request.references)assert.ok(graph.includes(ref.name));
  }
});
