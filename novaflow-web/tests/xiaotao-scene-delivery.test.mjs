import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script=readFileSync(new URL('../renderer/xiaotao-scene-delivery.js',import.meta.url),'utf8');
function load(deps={}){
  runInNewContext(script,deps);
  return deps.FoartSceneDelivery;
}
const proposal={
  target:'左上角的绿色碎片',reason:'把拾取的亮点集中在碎片边沿。',
  art:{tool:'clarity',x1000:132,y1000:241,radius:6,percent:55},
  motion:{tool:'burst',tone:'green',delay:1,duration:24,strength:70,spread:90}
};
const goal='这张图左上角的碎片拾取时亮一下，交付透明动画和可编辑工程。';

test('requires a scene commission, or a pending instruction on the active project',()=>{
  let active=true;
  const foartAccent={version:1,pending:'softer'};
  const {intent}=load({NovaFlowSkeletonEditor:{active:()=>active,api:()=>({json:()=>({foartAccent})})}});
  assert.equal(intent(goal),'make');
  for(const msg of ['看看这张图','给我动画工程','这张参考图给我提亮','只要方案，'+goal,
    '不要上传，'+goal,'别修改，'+goal,goal+'能不能做？','先别做，'+goal,'给我视频，'+goal,
    '不认可开头，后面有点拖','开头不错，后面亮一点','开头满意，收尾别太快','取消待办']){
    assert.equal(intent(msg),'',msg);
  }
  assert.equal(intent('前面可以了，收尾淡一些。'),'feedback');
  const resume='继续上次的任务。';
  assert.equal(intent(resume),'resume');
  active=false;assert.equal(intent(resume),'');
  active=true;foartAccent.pending=null;assert.equal(intent(resume),'');
});
test('accepts bounded tools and a consistent position, rejects invalid model output',()=>{
  const {parsePlan}=load();
  assert.equal(parsePlan(JSON.stringify(proposal),goal).art.tool,'clarity');
  const quoted=JSON.stringify(proposal,(_,n)=>typeof n==='number'?String(n):n);
  assert.equal(parsePlan(quoted,goal).art.x1000,proposal.art.x1000);
  assert.equal(parsePlan(quoted,goal).motion.delay,proposal.motion.delay);
  for(const bad of [null,{}, {...proposal,motion:null}, ...[{tool:'constructor'},{x1000:650},{radius:90},{percent:'65%'},{percent:'6e1'},{radius:'999'},{x1000:' 215'},{x1000:[]}].map(fields=>({
    ...proposal,art:{...proposal.art,...fields}
  })), ...[{duration:0},{delay:12},{tone:'red'},{tool:'toString'}].map(fields=>({
    ...proposal,motion:{...proposal.motion,...fields}
  }))]){
    assert.throws(()=>parsePlan(JSON.stringify(bad),goal));
  }
  assert.throws(()=>parsePlan('not a plan',goal));
});
test('retakes keep the original, early keys and transform tracks unchanged',()=>{
  const {refine}=load();
  const frames=Array.from({length:24},(_,i)=>({time:i/30,color:'aa7744ff'}));
  const original={bones:{root:{rotate:[{angle:37}]}},slots:{accent:{color:frames},glint:{color:frames}}};
  const json=JSON.stringify(original);
  for(const pending of ['quicker','softer']){
    const next=refine(original,{duration:24,hold:8,pending});
    for(const name of Object.keys(original.slots)){
      const keys=next.slots[name].color;
      assert.equal(JSON.stringify(keys.slice(0,9)),JSON.stringify(frames.slice(0,9)));
      assert.equal(keys[20].color,pending==='quicker'?'aa774400':'aa774447');
    }
    assert.equal(JSON.stringify(next.bones),JSON.stringify(original.bones));
    assert.equal(JSON.stringify(original),json);
  }
  assert.throws(()=>refine(original,{duration:22,hold:8,pending:'quicker'}));
});
test('does not send multiple references or write a stale reply to the editor',async()=>{
  let requests=0,writes=0;
  const ref={dataUrl:'data:image/png;base64,AAAA'};
  const ctx={generationSurface:'drawing',state:{active:true,mode:'img2img'},references:[ref,ref],referenceRevision:1};
  const rt={captureContext:()=>({...ctx}),capturePromptSourceGuard:()=>({isCurrent:()=>true}),
    selectedResult:()=>null,publishCornerRepair:()=>writes++};
  const {execute}=load({__NovaFlowArtGenerate:rt,NovaFlowSkeletonEditor:{ready(){}},NovaFlowFoartTools:{open(){},downloadFiles(){}}});
  const callbacks={valid:()=>true,status:()=>{},thumb:async(url,fn)=>{fn({naturalWidth:500,naturalHeight:500});return url;},
    ask:async()=>{requests++;ctx.referenceRevision++;return JSON.stringify(proposal);}};
  await assert.rejects(execute('make',goal,callbacks),/选一张/);
  assert.equal(requests,0);
  ctx.references=[ref];
  await assert.rejects(execute('make',goal,callbacks),/已经切换/);
  assert.equal(requests,1);assert.equal(writes,0);
});

test('resuming a saved instruction packages a standalone preview paused on a visible frame',async()=>{
  const m={version:1,duration:14,hold:5,size:32,width:256,height:128,left:64,top:32,
    anim:'Accent',target:'碎片',pending:'quicker'};
  const json={foartAccent:m,animations:{Accent:{slots:{accent:{
    color:Array.from({length:14},(_,i)=>({time:i/30,color:'aa7744ff'}))
  }}}}};
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([null,null,null,json.animations.Accent,[]])));
  m.fingerprint=Buffer.from(digest).toString('hex');
  let files,disposed=false;
  const source={project:{json},current:()=>true,pictures:[],bytes:async()=>new ArrayBuffer(4),
    update:next=>{source.project.json=next;},
    open:()=>({dispose:()=>{disposed=true;},render:t=>({getContext:()=>({
      readPixels:(x,y,w,h,f,k,data)=>{data[3]=Math.round(t*30)===3?255:0;}
    })})})};
  const {execute}=load({crypto,TextEncoder,Blob,performance,
    document:{createElement:()=>({toBlob:fn=>fn(new Blob(['frame'])),
      getContext:()=>({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){}})})},
    NovaFlowSkeletonEditor:{active:()=>true,api:()=>({agentSceneSource:()=>source})},
    NovaFlowFoartTools:{downloadFiles:list=>{files=list;return {downloadInitiated:true,downloadId:'test',bytes:400};}}
  });
  const callbacks={valid:()=>true,status:()=>{}};
  await execute('resume','继续上次',callbacks);
  assert.equal(disposed,true);
  assert.equal(files.filter(f=>f.name.startsWith('frames/')).length,14);
  assert.equal(source.project.json.foartAccent.pending,null);
  const page=await files.find(f=>f.name==='preview.html').blob.text();
  assert.match(page,/show\(3\)/);
  const placement=JSON.parse(await files.find(f=>f.name==='placement.json').blob.text());
  assert.equal(placement.animation,'Refined');
  source.project.json=json;
  json.animations.Accent.slots.accent.color[0].color='ffff0000';
  await assert.rejects(execute('resume','继续上次',callbacks),/未覆盖/);
});

const choiceSource=readFileSync(new URL('../renderer/xiaotao-motion-choice.js',import.meta.url),'utf8');
function direction(deps={}){
  runInNewContext(choiceSource,deps);
  return deps.FoartMotionChoice;
}
const briefPlan={target:'入口图案',x1000:230,y1000:620,radius:7,trace:'沿轮廓，不占两边的留白',
  gather:'两侧进入，向中间引导目光',choice:'gather',reason:'两侧较暗且没有相邻文字',tone:'green',
  axis:'horizontal',clockwise:false,duration:36,strength:64};
test('requires two distinct concepts and a bounded executable direction',()=>{
  const {parse}=direction(),{requested}=load();
  assert.ok(requested('先比较两种做法再定'));
  assert.equal(requested('做成透明动画'),false);
  assert.equal(requested('这套设计比较暗，做成透明动画'),false);
  assert.equal(parse(JSON.stringify(briefPlan)).choice,'gather');
  assert.match(parse(JSON.stringify(briefPlan)).description,/方案预估/);
  for(const invalid of [{trace:briefPlan.gather},{target:''},{choice:'constructor'},{clockwise:'yes'},
    {duration:90},{strength:-1},{axis:'any'},{radius:'Infinity'},{reason:null}]){
    assert.throws(()=>parse(JSON.stringify({...briefPlan,...invalid})));
  }
});
test('checks the outer edge against pixels and refuses a blank surface',()=>{
  const {fit}=direction(),w=192,h=250,cx=58,cy=110,r=33;
  const arr=new Uint8ClampedArray(w*h*4);
  assert.throws(()=>fit(arr,w,h,cx,cy,r));
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const length=Math.hypot(i-cx,j-cy);
    if(length<=r&&length>=r-5||length<21)arr[(j*w+i)*4]=235;
  }
  const c=fit(arr,w,h,cx+5,cy-2,r);
  assert.ok(Math.hypot(c.x-cx,c.y-cy)<3&&Math.abs(c.r-r)<3);
});

test('an absent motion tool or missing export capability never falls through to a different task',async()=>{
  const rt={captureContext:()=>({generationSurface:'drawing',state:{active:true,mode:'img2img'},
    references:[{dataUrl:'data:image/png;base64,AAAA'}]}),capturePromptSourceGuard:()=>({isCurrent:()=>true}),
    selectedResult:()=>null};
  const deps={__NovaFlowArtGenerate:rt,NovaFlowSkeletonEditor:{ready(){}},NovaFlowFoartTools:{open(){},downloadFiles(){}}};
  const {execute}=load(deps);
  let called=false;
  const cb={valid:()=>true,status:()=>{},thumb:async(url,fn)=>{fn({naturalWidth:500,naturalHeight:500});return url;},
    ask:async()=>{called=true;return JSON.stringify(proposal);}};
  await assert.rejects(execute('make',goal+'先比较两种做法再决定',cb),/方案比较/);
  deps.FoartMotionChoice=direction();
  delete deps.NovaFlowFoartTools.downloadFiles;
  await assert.rejects(execute('make',goal,cb),/导出能力/);
  assert.equal(called,false);
});

test('prefers the proposed direction when empty, switches on obstructed lanes and stops if both are busy',()=>{
  const {flowAxis}=direction(),w=220,h=220,anchor={x:110,y:110,r:40};
  const data=new Uint8ClampedArray(w*h*4);
  const axis=()=>flowAxis(data,w,h,anchor,'vertical');
  assert.equal(axis(),'vertical');
  const mark=(x,y)=>{for(let j=y;j<y+18;j++)for(let i=x;i<x+22;i++)data[4*(j*w+i)]=255;};
  mark(98,43);assert.equal(axis(),'horizontal');
  mark(160,101);assert.throws(axis,/无法安全/);
});

const regionScript=readFileSync(new URL('../renderer/xiaotao-scene-layers.js',import.meta.url),'utf8');
function regions(){
  const deps={};
  runInNewContext(regionScript,deps);
  return {layers:deps.FoartSceneLayers,delivery:load(deps)};
}
const area={name:'上方布景',box:[220,100,780,210],direction:'right',strength:65,tool:'sweep',tone:'gold'};
const band={...area,name:'中间一排',box:[230,400,770,590],tool:'scatter'};
const staging={target:'信息排序',duration:36,reason:'分开显示',layers:[area,band]};
test('orders whole groups, drops conflicting extra motions and rejects a missing beat',()=>{
  const {delivery}=regions();
  const parse=(p,goal)=>delivery.parsePlan(JSON.stringify(p),goal);
  const result=parse(staging,'先看清有什么，再看有多少');
  assert.equal(result.choice,'layers');
  assert.match(result.decision,/上方布景.*→.*中间一排/);
  const goal='上方布景和近景都别动。';
  assert.equal(parse(staging,goal).layers[0].name,band.name);
  assert.throws(()=>parse(staging,goal+'先看清有什么，再看有多少'),/后续读点/);
  assert.throws(()=>parse({...staging,layers:[area]},goal),/冲突/);
  for(const other of [area,{...band,box:[1,20,10,1020]},{...band,strength:0},{...band,tool:'constructor'}])
    assert.throws(()=>parse({...staging,layers:[area,other]},'做出先后感'));
});
test('switches to clear side margins or a clear edge when the chosen route is occupied',()=>{
  const {decide}=regions().layers;
  const clearSides=(x,y,dx)=>x+dx<220||x-dx>780;
  assert.equal(decide(area,1000,1000,clearSides).tool,'scatter');
  assert.equal(decide(band,1000,1000,(x,y,dx)=>dx>180).tool,'sweep');
  assert.throws(()=>decide(area,1000,1000,()=>false),/留白/);
  assert.throws(()=>decide({...area,tool:'drift'},1000,1000,clearSides),/表面/);
  const cropped=decide({...area,tool:'drift'},1000,1000,(x,y,dx)=>dx<140);
  assert.equal(cropped.x,500);
  assert.ok(cropped.w<280&&cropped.h<=110);
});
test('clearance checks the entire path and the texture edges',()=>{
  const {clearance}=regions().layers;
  const image=new Uint8Array(120*80*4).fill(255);
  for(let y=5;y<60;y++)image[(y*120+55)*4]=0;
  const clear=clearance(image,120,80);
  assert.equal(clear(45,30,30,10),false);
  assert.equal(clear(45,30,5,10),true);
  assert.equal(clear(10,30,15,10),false);
});

test('a reference to a protected neighbour in an explanation does not disqualify the actual subject',()=>{
  const {delivery}=regions();
  const layers=[{...band,name:'窗前帘子，映着烛火的颜色',tool:'drift'},{...area,box:[0,0,1000,200]}];
  const quoted=JSON.stringify({...staging,layers},(_,n)=>typeof n==='number'?String(n):n);
  const plan=delivery.parsePlan(quoted,'烛火和桌面都别动。');
  assert.equal(plan.layers.length,1);
  assert.equal(plan.target,'窗前帘子');
  assert.equal(plan.duration,36);
  assert.equal(plan.layers[0].box[2],770);
  assert.throws(()=>delivery.parsePlan(quoted,'先看清窗帘再看到布景'),/边界/);
  assert.throws(()=>delivery.parsePlan(quoted.replace('"770"','"7.7e2"'),'不要动桌面'),/位置/);
});

test('keeps a quiet direction even when the first choice is full',()=>{
  const {layers,delivery}=regions();
  const plan=delivery.parsePlan(JSON.stringify({...staging,layers:[{...area,tool:'backlight'},band]}),
    '不要往外撒星星，先看清第一组再看第二组');
  const [first,next]=plan.layers;
  assert.equal(first.tool,'backlight');
  assert.equal(next.tool,'backlight');
  assert.equal(layers.decide(first,1000,1000,()=>true).tool,'backlight');
  assert.equal(layers.decide(first,1000,1000,(x,y,dx)=>dx>244).tool,'sweep');
  assert.throws(()=>layers.decide({...next,tool:'sweep'},1000,1000,(x,y,dx)=>dx<100),/留白/);
});

test('preserving the subject still permits guidance strictly outside it, never a texture over it',()=>{
  const {delivery}=regions();
  const goal='先看上方再看中间。中间一排保持原样。';
  const plan=delivery.parsePlan(JSON.stringify(staging),goal);
  assert.equal(plan.layers.length,2);
  const over={...staging,layers:[area,{...band,tool:'drift'}]};
  assert.throws(()=>delivery.parsePlan(JSON.stringify(over),goal),/冲突/);
  assert.throws(()=>delivery.parsePlan(JSON.stringify(staging),'中间一排也别动。先看上方再看中间'),/冲突/);
});

test('does not add an implied action after an explicitly ordered pair or relight a protected control',()=>{
  const {delivery}=regions();
  const last={...area,name:'浮动开关',box:[240,710,430,870],tool:'backlight'};
  const parse=(goal,layers=[area,band,last])=>delivery.parsePlan(JSON.stringify({...staging,layers}),goal);
  const pair='先看上方，再看中间。';
  assert.equal(parse(pair).layers.length,2);
  assert.equal(parse(pair+'操作区都别动。').layers.length,2);
  assert.throws(()=>parse('操作区都别动。',[last]),/冲突/);
  assert.throws(()=>parse('先看上方，然后看中间，最后看开关。操作区都别动。'),/冲突/);
  assert.equal(parse('先看上方，然后看中间，最后看开关。').layers.length,3);
  assert.equal(parse('别再往两侧撒星。'+pair).layers.length,2);
});

const materialScript=readFileSync(new URL('../renderer/xiaotao-material-motion.js',import.meta.url),'utf8');
function materials(){
  const deps={};
  runInNewContext(materialScript,deps);
  return {api:deps.FoartMaterialMotion,delivery:load(deps)};
}
const binding={from:[150,500],to:[850,500],power:64,tool:'arcs'};
test('binds to a coherent reflective surface and ignores a separated glint or plain border',()=>{
  const {api}=materials();
  const w=260,h=150,pixels=new Uint8ClampedArray(w*h*4).fill(255);
  const paint=fn=>{
    for(let j=0;j<w*h;j++)pixels.fill(fn(j%w,Math.floor(j/w)),j*4,j*4+3);
  };
  paint((x,y)=>Math.abs(y-59)<5&&(x>46&&x<167||x>204&&x<224)?212:44);
  const axis=api.fit(pixels,w,h,binding);
  assert.ok(Math.abs(axis.y-59)<6&&Math.abs(axis.dy)<.05);
  assert.ok(axis.length>70&&axis.x+axis.length/2<177);
  paint((x,y)=>y>57?220:50);
  assert.throws(()=>api.fit(pixels,w,h,binding),/边缘|附着面/);
  pixels.fill(0);
  assert.throws(()=>api.fit(pixels,w,h,binding),/边缘|附着面/);
});
test('material plans require two valid distinct endpoints and known tools',()=>{
  const {delivery}=materials();
  const parse=b=>delivery.parsePlan(JSON.stringify({target:'银色金属管',reason:'边缘有连续反光',binding:b,duration:36}),goal);
  assert.equal(parse(binding).choice,'binding');
  for(const bad of [{power:110},{tool:'unknown'},{from:binding.to},{to:[-2,10]},{to:['12.5','10']}]){
    assert.throws(()=>parse({...binding,...bad}));
  }
});
test('range feedback changes only the release track inside its middle interval',()=>{
  const {delivery,api}=materials();
  const original={bones:{release:{scale:Array.from({length:32},(_,i)=>({time:i/30,x:1,y:1}))},surface:{}},slots:{accent:{color:[]}}};
  const get=(pending)=>delivery.refine(original,{tool:'binding',duration:32,hold:9,settle:23,pending});
  const wide=get(api.request('只让爆发范围放开一点，结尾不变。'));
  const narrow=get(api.request('爆发那一下范围往里收一点。'));
  assert.equal(api.request('爆发范围保持不变。'),'');
  assert.equal(api.request('收尾快一点。'),'');
  for(let i=0;i<32;i++){
    const a=wide.bones.release.scale[i],b=narrow.bones.release.scale[i];
    assert.equal(a.x,1);assert.equal(b.x,1);
    if(i<=9||i>=23){assert.equal(a.y,1);assert.equal(b.y,1);}
    else assert.ok(a.y>1&&b.y<1);
    assert.equal(original.bones.release.scale[i].y,1);
  }
  assert.equal(JSON.stringify(wide.slots),JSON.stringify(original.slots));
});
