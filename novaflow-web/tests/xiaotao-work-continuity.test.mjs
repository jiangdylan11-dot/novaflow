import test from 'node:test';
import assert from 'node:assert/strict';
import {probe} from './helpers/xiaotao-route-probe.mjs';
import {xiaotaoSkillResponseFormat} from '../packages/shared/src/xiaotao-skill-loader.mjs';

const coin={surface:'image',mode:'txt2img',baseRequest:'金币图标',revisions:['不要太黄'],outputs:[{id:'coin',name:'coin.png'}]};
async function sequence({id='coin',occupied=false,reading,omitReference=false}={}){
  const placed=[];
  const p=await probe({page:'video',task:coin,reading,readingOff:true,
    plans:[{action:'media',operation:{action:'generate_video',target:'video',prompt:'轻微转动',...(!omitReference?{resourceId:id}:{})}}],
    uploadHost:{async place(item){placed.push(item.name);p.video.genType='image_video';p.video.referenceSlots=[{occupied:true,name:item.name}];}}});
  p.root.fetch=fetch;p.root.File=File;
  p.root.__NovaFlowArtGenerate.state.results=[{id:'coin',imageUrl:'data:image/png;base64,iVBORw0KGgo='}];
  if(occupied)p.video.referenceSlots=[{occupied:true,name:'other.png'}];
  return {p,placed};
}
test('keep is a constraint, the planner can carry the exact output across tools',async()=>{
  const {p,placed}=await sequence({reading:{answer:'keep',plan:'保留造型',next:[]}});
  const keep=await p.say('保留现在的造型');
  assert.equal(p.starts.length,0,JSON.stringify(keep));
  assert.deepEqual(Array.from(p.c.state.activeTask.constraints||[]),['保留现在的造型']);
  p.c.state.history=[];
  const result=await p.say('再给它加个动效');
  assert.equal(result.error,'');
  const ctx=p.starts[0].foartContext;
  assert.equal(ctx.previousWork.goal,'金币图标');
  assert.equal(ctx.previousWork.revisions[0],'不要太黄');
  assert.ok(!JSON.stringify(ctx).includes('base64'));
  const format=xiaotaoSkillResponseFormat(ctx,'再给它加个动效');
  const media=format.schema.properties.operations.items.anyOf.find(op=>op.properties.action.const==='media');
  assert.equal(media.properties.operation.anyOf.find(op=>op.properties.action.const==='generate_video').properties.resourceId.const,'coin');
  assert.deepEqual(placed,['coin.png']);
  assert.deepEqual(result.ops,['generate_video']);
  const log=p.c.state.messages.at(-1).workLog;
  assert.equal(log.kept[0],'保留现在的造型');
  assert.ok(log.steps.some(step=>step.includes('coin.png')));
  assert.ok(log.steps.some(step=>step.includes('out.mp4')));
  assert.equal(p.c.state.activeTask.sourceWork.id,'coin');
  assert.equal(p.c.state.activeTask.constraints[0],'保留现在的造型');
});
test('unselected, mismatched or occupied images never replace existing references',async()=>{
  for(const options of [{omitReference:true},{id:'bad'},{occupied:true}]){
    const {p,placed}=await sequence(options);
    const result=await p.say(options.omitReference?'帮我做一段小猫视频':'把刚才的图标做成动画');
    assert.deepEqual(placed,[]);
    if(!options.omitReference){assert.ok(result.error);assert.deepEqual(result.ops,[]);}
    else assert.deepEqual(result.ops,['generate_video']);
  }
});

test('a blocked turn resumes its goal without asking again or attaching to a new topic',async()=>{
  const width={id:'w',kind:'input',label:'宽度',value:'960'};
  const set={action:'set_control',controlId:'w',value:960};
  for(const resume of [true,false]){
    const p=await probe({page:'other',controls:[width],plans:[set,set]});
    const paused=await p.say('宽度设成九百六，再调整布局');
    assert.match(paused.reply,/说“继续”/);
    assert.match(paused.status,/等待继续/);
    assert.deepEqual(paused.ops,[]);
    const next=await p.say(resume?'继续':'打开音频版块');
    if(resume){
      assert.match(next.sent,/接续未完成的任务：宽度设成九百六，再调整布局/);
      assert.match(next.sent,/960/);
    }else assert.doesNotMatch(next.sent,/接续未完成|九百六/);
  }
});
test('switching views and clearing the chat respect work boundaries',async()=>{
  const p=await probe({page:'other',task:coin,plans:[{action:'open',surface:'video'}]});
  const opened=await p.say('打开视频版块');
  assert.deepEqual(opened.ops,['open']);
  assert.equal(p.resumes.length,0);
  assert.equal(p.c.state.activeTask.baseRequest,coin.baseRequest);
  assert.equal(p.c.reset(),true);
  assert.equal(p.c.state.activeTask,null);
});
