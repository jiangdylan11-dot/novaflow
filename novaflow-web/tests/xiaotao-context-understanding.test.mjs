import test from 'node:test';
import assert from 'node:assert/strict';
import {probe} from './helpers/xiaotao-route-probe.mjs';

// What a sentence means depends on the page in front of the person and on what 小桃 just finished.
// Synthetic controller runs: no account, model or network.
const P='一只小猫在草地上奔跑，阳光明媚';
const videoTask={surface:'video',mode:'text_video',baseRequest:'生成一段小猫奔跑的视频',outputs:[{id:'r0',name:'cat.mp4'}]};
const imageTask={surface:'image',mode:'txt2img',baseRequest:'画一只小猫',outputs:[{id:'i0',name:'cat.png'}]};
const optimizeVideo=prompt=>({action:'media',operation:{action:'optimize_video_prompt',target:'video',prompt}});
const generateVideo=prompt=>({action:'media',operation:{action:'generate_video',target:'video',prompt}});

const fillOnly='用当前首尾帧里的角色，做一段4秒循环的 Popping 街舞斗舞。请你自行编排动作，只优化并填入视频提示词，先不生成视频。';
const panelDraft='【参考帧对齐】\n【画面与动作】\n'+'角色随节拍移动重心。\n'.repeat(220)+'【背景音乐】';
async function videoDraftProbe(){
  const p=await probe({page:'video',genType:'first_last',frame:{width:512,height:512},plans:[optimizeVideo('本轮动作')],planReply:'我会写入提示词。\n'+panelDraft});
  const execute=p.root.NovaFlowFoartTools.execute;
  p.root.NovaFlowFoartTools.execute=async op=>{
    const row=await execute(op);
    if(op.operation?.action==='optimize_video_prompt'){
      p.video.prompt=panelDraft;
      Object.assign(row.results[0],{modeLabel:'首尾帧视频',displayPrompt:panelDraft,executedPrompt:'H3 execution text'});
    }
    return row;
  };
  return p;
}
test('video fill confirms only the write, and a later read uses the live panel without another plan',async()=>{
  const p=await videoDraftProbe();
  const filled=await p.say(fillOnly);
  assert.deepEqual(filled.ops,['optimize_video_prompt']);
  assert.equal(filled.reply,'已更新首尾帧视频面板里的提示词。');
  assert.equal(p.video.prompt,panelDraft);
  p.video.prompt+='\n手工修改';
  const read=await p.say('把当前视频提示词发我看看');
  assert.equal(read.reply,p.video.prompt);
  assert.deepEqual(read.ops,[]);
  assert.equal(p.starts.length,1);
});
test('an explicit preview includes the entire panel draft once, never the execution payload',async()=>{
  const p=await videoDraftProbe();
  const result=await p.say(fillOnly+'把提示词发我看看。');
  assert.equal(result.reply,'已更新首尾帧视频面板里的提示词。\n\n'+panelDraft);
  assert.deepEqual(result.ops,['optimize_video_prompt']);
});
test('reading an empty video prompt cannot start a rewrite',async()=>{
  const p=await videoDraftProbe();
  const result=await p.say('给我看看现在的提示词');
  assert.equal(result.reply,'视频面板里还没有提示词。');
  assert.equal(p.starts.length,0);
  assert.deepEqual(result.ops,[]);
});

test('a change asked after a finished video is made, not written into the prompt box',async()=>{
  for(const words of ['改成夜晚','加入下雨的效果','猫跑得再快一点','让它跳起来','太暗了','优化一下','不够可爱，再可爱一点']){
    // Dylan 2026-12-14: the change is proposed first and made once the person agrees.
    const p=await probe({page:'video',prompt:P,task:videoTask,plans:[optimizeVideo('夜晚的小猫')],reading:()=>({plan:'按“'+words+'”改，镜头照旧',next:[]}),readingOff:true});
    const proposed=await p.say(words);
    assert.match(proposed.reply,/要按这个方向改吗？$/,words);assert.deepEqual(proposed.ops,[],words);
    const r=await p.say('好的');
    assert.equal(r.route,'planner',words);
    assert.deepEqual(r.ops,['generate_video'],words);
    assert.match(r.sent,/继续修改同一个视频任务[\s\S]*用户已同意的修改意见[\s\S]*直接用生成操作出结果/,words);
  }
});
test('the same words with a prompt on the page and no task yet are still a request for the video',async()=>{
  for(const words of ['改成夜晚','换成一只小狗','再加点烟雾']){
    const p=await probe({page:'video',prompt:P,plans:[optimizeVideo('夜晚')]});
    const r=await p.say(words);
    assert.equal(r.route,'planner',words);assert.deepEqual(r.ops,['generate_video'],words);
  }
});
test('a plain description is about the page it is typed on',async()=>{
  const video=await probe({page:'video',plans:[optimizeVideo('小狗在海边奔跑')]});
  const r=await video.say('一只小狗在海边奔跑');
  assert.equal(r.route,'planner');assert.deepEqual(r.ops,['generate_video']);assert.match(r.sent,/视频生成页面/);
  const drawing=await probe({page:'drawing'});
  assert.match((await drawing.say('一只小狗在海边奔跑')).sent,/绘图页面[\s\S]*不要只优化提示词/);
  const audio=await probe({page:'audio'});
  assert.match((await audio.say('轻快的钢琴曲')).sent,/音频生成页面/);
});
test('only words about the prompt itself stay with the prompt box',async()=>{
  for(const words of ['优化提示词','帮我优化一下提示词','把提示词改成夜晚的版本'])
    assert.equal((await (await probe({page:'video',prompt:P,task:videoTask})).say(words)).route,'video-prompt',words);
  // With nothing made yet, "优化一下" can only mean the text in the box.
  assert.equal((await (await probe({page:'video',prompt:P})).say('优化一下')).route,'video-prompt');
});
test('a rewritten prompt offers the generation, and "好的" runs that draft as it is',async()=>{
  const p=await probe({page:'video',prompt:P,plans:[generateVideo('改写后的内容')]});
  const first=await p.say('优化提示词');
  assert.equal(first.route,'video-prompt');assert.match(first.reply,/要现在直接生成吗/);
  assert.equal(p.video.prompt,'【写好的视频稿】');
  const second=await p.say('好的');
  assert.equal(second.route,'planner');assert.deepEqual(second.ops,['generate_video']);
  assert.match(second.sent,/现在就开始/);
});
test('declining the offer costs nothing, and another request after it is read on its own',async()=>{
  const p=await probe({page:'video',prompt:P});
  await p.say('优化提示词');
  const no=await p.say('不用了');
  assert.equal(no.route,'reply');assert.equal(p.starts.length,0);
  const q=await probe({page:'video',prompt:P});
  await q.say('优化提示词');
  const other=await q.say('帮我画一张海报');
  assert.equal(other.route,'planner');assert.doesNotMatch(other.sent,/按页面上刚写好的视频提示词/);
});
test('"开始吧" runs the prompt waiting on the page; a thank-you stays a thank-you',async()=>{
  for(const words of ['开始吧','生成吧','好，做吧','那就开始']){
    const p=await probe({page:'video',prompt:P,plans:[generateVideo(P)]});
    const r=await p.say(words);
    assert.equal(r.route,'planner',words);assert.deepEqual(r.ops,['generate_video'],words);assert.match(r.sent,/现在就开始/,words);
  }
  for(const words of ['谢谢','好的','不错']){
    const r=await (await probe({page:'video',prompt:P,task:videoTask})).say(words);
    assert.notEqual(r.route,'planner',words);assert.deepEqual(r.ops,[],words);
  }
});
test('a finished task\'s prompt is not carried into a new topic, a new conversation or a new picture',async()=>{
  const p=await probe({page:'video',prompt:P,plans:[generateVideo(P)]});
  await p.say('生成吧');
  // Same conversation, a change to that video: its prompt is the base.
  const change=await p.say('再快一点');
  assert.equal(p.starts.at(-1).foartContext.media.generation.prompt,P);assert.doesNotMatch(change.sent,/旧提示词/);
  // A new conversation: the box still holds the old prompt, the new request does not get it.
  await p.c.send('新对话');
  const fresh=await p.say('一只小狗在海边奔跑');
  assert.equal(p.starts.at(-1).foartContext.media.generation.prompt,'');assert.match(fresh.sent,/旧提示词[\s\S]*不要沿用/);
  // Naming the prompt brings it back.
  const named=await p.say('按输入框里的提示词再生成一次');
  assert.equal(p.starts.at(-1).foartContext.media.generation.prompt,P);assert.doesNotMatch(named.sent,/旧提示词/);
});
test('a prompt typed by hand after the last result is the person\'s own and is kept',async()=>{
  const p=await probe({page:'video',prompt:P,plans:[generateVideo(P)]});
  await p.say('生成吧');await p.c.send('新对话');
  p.video.prompt='一条金鱼在水里游';
  await p.say('再加点水草');
  assert.equal(p.starts.at(-1).foartContext.media.generation.prompt,'一条金鱼在水里游');
});
test('other work named after a finished task is not treated as a change to it',async()=>{
  for(const words of ['切换成暗色主题','打开音频','帮我把这张图拆一下']){
    const r=await (await probe({page:'video',prompt:P,task:videoTask})).say(words);
    if(words==='打开音频')assert.deepEqual(r.ops,['open']);
    else assert.equal(r.route,'planner',words);
    assert.doesNotMatch(r.sent,/继续修改同一个视频任务/,words);
  }
  const drawing=await (await probe({page:'drawing',prompt:P,task:imageTask})).say('这个要多少积分');
  assert.doesNotMatch(drawing.sent,/继续修改同一个/);
});
test('a picture brought with its own request is a new task, not a change to the last picture',async()=>{
  const p=await probe({page:'drawing',prompt:P,task:imageTask});
  const upload=p.root.NovaFlowXiaotaoUpload,page={surface:'image',mode:'img2img'},picture=[{kind:'image',name:'toy.png'}];
  assert.equal(upload.inferTask('把背景换成海边沙滩',picture,imageTask,page).revision,false);
  assert.equal(upload.inferTask('把背景换成海边沙滩',[],imageTask,page).revision,true);
  // Pointing back at the earlier picture keeps the thread.
  assert.equal(upload.inferTask('接着刚才那张，把背景换成这张图里的沙滩',picture,imageTask,page).revision,true);
});
test('the local brain keeps writing prompts: a change there is still a rewrite of the box',async()=>{
  const p=await probe({page:'video',prompt:P});
  const source=p.root.NovaFlowXiaotaoPromptSource;
  assert.equal(source.classifyPromptAction('改成夜晚',{promptBrain:true}),'optimize');
  assert.equal(source.classifyPromptAction('改成夜晚'),'none');
});
test('"怎么还没出来" after a finished result points at it instead of making it again',async()=>{
  const p=await probe({page:'video',prompt:P,task:videoTask});
  const r=await p.say('怎么还没出来');
  assert.equal(r.route,'reply');assert.match(r.reply,/cat\.mp4/);assert.equal(p.starts.length,0);
  // Nothing was made yet: the same words ask for it now.
  const q=await probe({page:'video',prompt:P,plans:[generateVideo(P)]});
  assert.deepEqual((await q.say('怎么还没生成')).ops,['generate_video']);
});
test('a finished generation keeps what the brain said in front of the receipt',async()=>{
  const p=await probe({page:'video',prompt:P,task:videoTask,plans:[generateVideo('更可爱Q弹的待机')]});
  const r=await p.say('动画太生硬了，要求可爱Q弹');
  assert.match(r.reply,/^开始\n\n已调用[\s\S]*out\.mp4/);
});
test('a size said in words is set by the app; with none said, the video takes its first picture\'s size',async()=>{
  const said=await probe({page:'video',prompt:P,task:videoTask,genType:'first_last',frame:{width:960,height:1280},plans:[generateVideo(P)]});
  const r=await said.say('960*960分辨率，重新做');
  assert.deepEqual(said.video.h3,{custom:true,width:'960',height:'960'});
  assert.match(r.sent,/视频分辨率已按用户说的设为 960×960/);assert.deepEqual(r.ops,['generate_video']);
  // A later change in the same task keeps the size the person chose.
  await said.say('再可爱一点');
  const unsaid=await probe({page:'video',genType:'image_video',frame:{width:960,height:1280},plans:[generateVideo('小猴子待机')]});
  await unsaid.say('做一个2秒循环待机动画，要求动画生动');
  assert.deepEqual(unsaid.video.h3,{custom:true,width:'960',height:'1280'});
  // A first picture of 756×1638 gives a 756×1638 video, never rounded to 32 (the page pads and crops back itself).
  const exact=await probe({page:'video',genType:'first_last',frame:{width:756,height:1638},plans:[generateVideo('小猴子待机')]});
  await exact.say('让它动起来');
  assert.deepEqual(exact.video.h3,{custom:true,width:'756',height:'1638'});
  // A picture past the page's ceiling keeps its shape under it.
  const large=await probe({page:'video',genType:'image_video',frame:{width:3000,height:3000},plans:[generateVideo('小猴子待机')]});
  await large.say('让它动起来');
  assert.deepEqual(large.video.h3,{custom:true,width:'1455',height:'1455'});
  // 多参 holds its pictures in its own board: the first picture there gives the size.
  const multi=await probe({page:'video',genType:'multi_reference',plans:[generateVideo('两只猴子对话')]});
  multi.video.h3References=[{key:'multi_ref_image_1',sourceId:'m1',name:'a.png'}];
  multi.root.NovaFlowH3Media={getResources:()=>[{kind:'audio',dataUrl:'data:audio/mp3;base64,AA'},{kind:'image',dataUrl:'data:image/png;base64,AA'}]};
  multi.root.Image=class{set src(value){this.naturalWidth=960;this.naturalHeight=1280;setTimeout(()=>this.onload());}};
  const made=await multi.say('让参考图1里的猴子说话，生成视频');
  assert.deepEqual(made.ops,['generate_video']);assert.deepEqual(multi.video.h3,{custom:true,width:'960',height:'1280'});
});
test('a step that changes nothing is skipped with a word to the planner, and a stuck turn ends in plain words',async()=>{
  const width={id:'w1',label:'自定义宽',section:'视频',kind:'input',value:'960',scope:'video_generation'};
  const setWidth={action:'set_control',controlId:'w1',value:960};
  // On a page where nothing is waiting to be generated; a video turn that goes round in circles ends in the video instead.
  const p=await probe({page:'other',controls:[width],plans:[setWidth,setWidth,setWidth,setWidth]});
  const r=await p.say('宽度设成九百六');
  assert.equal(r.error,'');assert.deepEqual(r.ops,[]);
  assert.match(r.reply,/后面的步骤这次没做完/);
});
test('a video draft that fails once is tried again instead of sending the planner\'s raw brief',async()=>{
  const p=await probe({page:'video',plans:[generateVideo('一只猴子站在画面中央')],draftFailures:1});
  const r=await p.say('做一个2秒循环待机动画，要求猴子表情丰富');
  assert.deepEqual(r.prompts,['【写好的视频稿】']);
});
test('"@参考图1变成@参考图2" with two pictures is a 首尾帧 video, not pictures for the drawing page',async()=>{
  const p=await probe({page:'video'});
  const upload=p.root.NovaFlowXiaotaoUpload,two=[{kind:'image',name:'a.png'},{kind:'image',name:'b.png'}];
  const words='做一个1秒动画，@参考图1变成@参考图2，要求猴子动画生动，下面的石台快速出现';
  assert.equal(upload.planRoutes(words,two,null,null).place.map(item=>item.destination.id).join(),'first_frame,last_frame');
  // Asking for a place in words still names the drawing references.
  assert.equal(upload.planRoutes('把这张图放进参考图',[two[0]],null,null).place.map(item=>item.destination.id).join(),'img2img');
});
test('another video asked for after one made from pictures keeps the mode and the frames',async()=>{
  const p=await probe({page:'video'});
  const upload=p.root.NovaFlowXiaotaoUpload,made={surface:'video',mode:'first_last',loop:true,seconds:2},page={surface:'video',mode:'first_last'};
  for(const words of ['再做一个1秒的循环动画。猴子向下坠落一下马上恢复原位，框子不动','做一个3秒的版本','960*960分辨率，重新做','这次让它转个圈']){
    const task=upload.inferTask(words,[],made,page);
    assert.equal(task.revision,true,words);assert.equal(task.mode,'first_last',words);
  }
  assert.equal(upload.inferTask('再做一个1秒的循环动画',[],made,page).seconds,1);
  // Naming another way of making it, or another part of the app, is not a follow-up on those frames.
  assert.equal(upload.inferTask('做一个文生视频，一只小狗在跑',[],made,page).mode,'text_video');
  assert.equal(upload.inferTask('打开音频',[],made,page).revision,false);
});
test('a new picture in the middle of a video task goes where the task and the words put it',async()=>{
  const p=await probe({page:'video'});
  const upload=p.root.NovaFlowXiaotaoUpload,one=[{kind:'image',name:'n.png'}],two=[{kind:'image',name:'a.png'},{kind:'image',name:'b.png'}];
  const loop={surface:'video',mode:'first_last',loop:true},pair={surface:'video',mode:'first_last',loop:false},page={surface:'video',mode:'first_last'};
  const placed=(words,files,made,view=page)=>upload.planRoutes(words,files,made,view).place.map(item=>item.destination.id).join();
  // A loop keeps one picture at both ends; a named frame changes only that frame.
  assert.equal(placed('换成这张图再做一个',one,loop),'first_frame,last_frame');
  assert.equal(placed('换成这张图再做一个',one,{surface:'video',mode:'first_last'},{...page,sameFrames:true}),'first_frame,last_frame');
  assert.equal(placed('把尾帧换成这张',one,pair),'last_frame');
  assert.equal(placed('把首帧换成这张',one,loop),'first_frame');
  // Two different frames and no word on which one: the app does not guess, the brain decides.
  assert.equal(placed('换成这张图再做一个',one,pair),'');
  assert.equal(upload.inferTask('换成这张图再做一个',one,pair,page).surface,'video');
  // Two new pictures replace both ends.
  assert.equal(placed('做一个1秒动画，@参考图1变成@参考图2',two,loop),'first_frame,last_frame');
  assert.equal(placed('用这两张再做一个',two,pair),'first_frame,last_frame');
  // A picture to edit, with no video task in sight, still goes to the drawing page.
  assert.equal(placed('把背景换成海边',one,null,null),'img2img');
  assert.equal(upload.inferTask('帮我画一张海报',[],null,page).surface,'image');
});
test('a planner call refused because an earlier request is still winding down is sent again, not shown as an error',async()=>{
  const p=await probe({page:'video',prompt:P,plans:[{busy:true},{busy:true},generateVideo(P)]});
  const r=await p.say('生成吧');
  assert.equal(r.error,'');assert.deepEqual(r.ops,['generate_video']);assert.equal(p.starts.length,3);
});
test('a word that describes the picture is not a request for a tool',async()=>{
  const p=await probe({page:'video'});
  const upload=p.root.NovaFlowXiaotaoUpload,one=[{kind:'image',name:'baboon.png'}],page={surface:'video',mode:'text_video'};
  const words='做一个2秒循环待机动画，要求白狒狒上下浮动，表情严肃，动画生动。前方粒子持续向上飘动消失';
  assert.equal(upload.toolRequest(words),false);
  assert.equal(upload.planRoutes(words,one,null,page).place.map(item=>item.destination.id).join(),'first_frame,last_frame');
  // Later in the same task, particles as content are still a change to that video.
  assert.equal(upload.inferTask('粒子再多一点',[],{surface:'video',mode:'first_last',loop:true},{...page,mode:'first_last'}).revision,true);
  // The tools by their own names.
  for(const tool of ['帮我压缩这张PNG','打开粒子编辑','把这个转成GIF','做成图集','模板制作里加一个'])assert.equal(upload.toolRequest(tool),true,tool);
});
test('"弄错了，要的是首尾帧" after a 多参 video moves the pictures already given into the frames and makes it',async()=>{
  const made={surface:'video',mode:'multi_reference',seconds:10,baseRequest:'用这两张图做一个10秒的视频'};
  const p=await probe({page:'video',genType:'multi_reference',task:made,plans:[generateVideo('首尾帧')]});
  const png='data:image/png;base64,iVBORw0KGgo=',frames={},board=[{kind:'image',fileName:'a.png',previewUrl:png},{kind:'image',fileName:'b.png',previewUrl:png}];
  p.root.fetch=async()=>({blob:async()=>({type:'image/png'})});
  p.root.File=class{constructor(parts,name){this.name=name;}};
  p.root.NovaFlowAiSequenceGeneration.optimizationContext=async()=>({resources:p.video.genType==='multi_reference'?board
    :['first_frame','last_frame'].map(key=>({key,kind:'image',occupied:!!frames[key],fileName:frames[key]||''}))});
  p.root.NovaFlowXiaotaoUpload={...p.root.NovaFlowXiaotaoUpload,switchMode:(doc,mode)=>{p.video.genType=mode;return true;},
    createUploadHost:()=>({place:async item=>{frames[item.destination.id]=item.name;return {ok:true};}})};
  const r=await p.say('弄错了。要的是首尾帧制作。首帧和尾帧需完全对准');
  assert.equal(p.video.genType,'first_last');
  assert.deepEqual(frames,{first_frame:'a.png',last_frame:'b.png'});
  assert.deepEqual(r.ops,['generate_video']);
  assert.match(r.sent,/首帧 = a\.png，[^\n]*尾帧 = b\.png/);
});
test('a correction that did not get made is what "再试" retries',async()=>{
  const p=await probe({page:'video',genType:'multi_reference',task:{surface:'video',mode:'multi_reference',seconds:10,baseRequest:'做视频'},plans:[generateVideo('首尾帧')]});
  p.root.NovaFlowFoartTools.execute=async()=>{throw Error('素材未就绪');};
  const r=await p.say('弄错了。要的是首尾帧制作');assert.notEqual(r.error,'');
  assert.equal(p.c.state.activeTask.mode,'first_last');
  const upload=p.root.NovaFlowXiaotaoUpload;
  assert.equal(upload.inferTask('再试',[],p.c.state.activeTask,{surface:'video',mode:'multi_reference'}).mode,'first_last');
  for(const words of ['再试一次','重试'])assert.equal(upload.inferTask(words,[],p.c.state.activeTask,{surface:'video',mode:'first_last'}).revision,true,words);
});
test('two pictures joined by "然后" go from the first to the second: 首尾帧, not 多参',async()=>{
  const p=await probe({page:'video'});
  const upload=p.root.NovaFlowXiaotaoUpload,two=[{kind:'image',name:'a.png'},{kind:'image',name:'b.png'}];
  const words='做10秒动画。@参考图1三个猴子检查遗迹，然后到遗迹外面@参考图2。你先规划整个动画节奏和内容。视频需要大气，酷炫。史诗级级大片的开头。';
  assert.equal(upload.inferTask(words,two,null,{surface:'video',mode:'multi_reference'}).mode,'first_last');
  assert.equal(upload.planRoutes(words,two,null,null).place.map(item=>item.destination.id).join(),'first_frame,last_frame');
  // Two pictures with no movement between them are still 多参 material.
  assert.equal(upload.inferTask('用@参考图1的角色和@参考图2的场景做个视频',two,null,null).mode,'multi_reference');
});
