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
  const {execute}=load({__NovaFlowArtGenerate:rt});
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
  const {execute}=load({crypto,TextEncoder,Blob,
    document:{createElement:()=>({toBlob:fn=>fn(new Blob(['frame'])),
      getContext:()=>({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){}})})},
    NovaFlowSkeletonEditor:{active:()=>true,api:()=>({agentSceneSource:()=>source})},
    NovaFlowFoartTools:{downloadFiles:list=>{files=list;}}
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
