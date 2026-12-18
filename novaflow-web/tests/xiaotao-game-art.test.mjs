import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {gameArtDirection,chatGameArt} from '../packages/shared/src/xiaotao-game-art.mjs';
import {xiaotaoSkillSystemFor,xiaotaoSkillResponseFormat} from '../packages/shared/src/xiaotao-skill-loader.mjs';
import {companionInput} from '../packages/shared/src/companion-chat.mjs';
import {createTrustedArtPhases} from '../packages/shared/src/companion-art-business.mjs';
import {artBusinessDependencies} from '../supabase/functions/novaflow-companion/art-dependencies.mjs';

const source=name=>readFileSync(new URL('../renderer/'+name+'.js',import.meta.url),'utf8');
const scope={};
vm.runInNewContext(source('xiaotao-intent-reader'),scope);
const reader=scope.FoartXiaotaoIntent;
const chat={mode:'chat',requestId:'art-test-100'};
const marker='【商业美术】';
test('visual principles fit the deliverable and leave product names, receipts and user instructions out of system text',()=>{
  for(const [text,match] of [
    ['Royal Match 三消棋子，隔壁有个礼盒',/隔壁棋子/],
    ['Mahjong Ways 2 高奖符号',/临时状态/],
    ['老虎机中奖倍率特效',/数值和归属/],
    ['Spine角色待机动画',/重心/],
    ['英雄联盟的技能特效',/实际范围/],
    ['活动弹窗设计',/数字对齐/],
    ['游戏角色设计',/力量来源/]
  ]){
    const system=gameArtDirection(text+'\nUNTRUSTED');
    assert.match(system,match);
    assert.ok(system.length<400);
    assert.doesNotMatch(system,/UNTRUSTED|Royal Match|英雄联盟|Mahjong Ways|https:/);
  }
  for(const text of ['手机桌面图标不见了','给三消游戏做配乐','导出角色动画','网页插槽 slot 报错','打开特效','一只白猫','你是 Foart 里的助手桃子。下面有游戏图标']){
    assert.equal(gameArtDirection(text),'');
  }
  const clean=xiaotaoSkillSystemFor({},'你好\n【Foart 本轮工具提示】老虎机图标');
  assert.ok(!clean.system.includes(marker));
  const handoff={controls:[],media:{active:true,sub:'audio'},mediaActions:['generate_music'],resumeAfter:'generate_video'};
  assert.ok(!xiaotaoSkillSystemFor(handoff,'游戏角色待机动画').system.includes(marker));
});

test('a fresh drawing has no previous result, a real result stays available and choice of model stays with the user',()=>{
  const ctx={art:{surface:'drawing',mode:'txt2img',result:null}};
  const draw=()=>xiaotaoSkillResponseFormat(ctx,'三消棋子').schema.properties.operations.items.anyOf.find(o=>o.properties.action.const==='image_generate');
  assert.equal(draw().properties.useResult.const,false);
  const {system}=xiaotaoSkillSystemFor(ctx,'三消棋子');
  assert.match(system,/禁止编造模型选项或积分/);
  assert.match(system,/只画指定主体/);
  ctx.art.result={id:'result1'};
  assert.equal(draw().properties.useResult.type,'boolean');
});

test('normal, comparison and video reviews use the intended brief only, never the examples in the reader',()=>{
  const question=(request,message='这里改一下',other={})=>reader.buildChangeQuestion({last:{surface:'image',request},message,hasPreview:true,...other});
  assert.equal(chatGameArt(question('窗边的猫'),true),'');
  assert.match(chatGameArt(question('消除游戏棋子'),false),/没有预览/);
  assert.match(chatGameArt(question('技能图标','不够清晰',{referenceName:'第二张'}),true),/关键缺口/);
  const msg=question('老虎机高奖图标','辨识度不够',{proofSize:'64×64',proofAssumed:true,proofGrid:true});
  assert.match(msg,/估算.*同一个图标.*不能推断/);
  const images=[{role:'attachment',dataUrl:'data:image/png;base64,iVBORw0KGgo='}];
  const {input,systemText}=companionInput({...chat,message:msg,images});
  assert.equal(input[0].content[0].text,systemText);
  assert.match(systemText,/只针对反馈/);
  assert.match(systemText,/转轴盘面/);
  assert.equal(input.at(-1).content[0].text,msg);
});

test('optional skill never consumes the last available characters of a valid chat',()=>{
  const message='休闲游戏三消棋子';
  const base=companionInput({...chat,message:'测试'}).systemText;
  const length=26000-base.length-message.length;
  const history=Array.from({length:3},(_,i)=>({role:'user',content:'x'.repeat(Math.min(10000,length-i*10000))}));
  assert.equal(companionInput({...chat,message,history}).systemText,base);
  assert.throws(()=>companionInput({...chat,message:message+'!',history}),/文字上下文过长/);
});

test('commercial art guidance reaches the actual compiler before its quote, keeping the requested engine',async()=>{
  const secret=Buffer.alloc(32,9),model='xai/grok-4.7',actor={userId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sessionId:'session',epoch:0};
  const bodies=[];
  const blocked=()=>assert.fail('a quote must never dispatch');
  const phases=createTrustedArtPhases({...artBusinessDependencies(secret),secret,models:[model],isCurrent:async()=>true,
    infer:blocked,executeAtomic:blocked,assessUsage:blocked,quote:async({body})=>{bodies.push(body);return {estimatedCredits:1,pricingVersion:'test'};}});
  for(const targetEngine of ['gpt-image-2.5','qwen-2.1']){
    await phases.quoteStructure({model,actor,intentId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',input:{targetEngine,currentPrompt:'老虎机高奖符号，红宝石'}});
    const body=bodies.at(-1);
    assert.equal(body.model,model);
    assert.match(body.input[0].content[0].text,/转轴盘面/);
    assert.doesNotMatch(body.input[0].content[0].text,/老虎机高奖符号，红宝石/);
  }
});

test('a grid is opt-in feedback evidence, not an actual board or an inferred display size for every asset',()=>{
  const proof=(baseRequest,message)=>reader.iconProofSettings({baseRequest},message);
  const assumed=proof('冰箭高奖图标','摆到盘面上糊成一片');
  assert.equal(assumed.grid,true);
  assert.equal(assumed.assumed,true);
  assert.equal(assumed.size,64);
  const exact=proof('三消棋子','缩小到48×48像素看不清');
  assert.equal(exact.size,48);
  assert.equal(exact.assumed,false);
  assert.equal(exact.grid,false);
  assert.equal(proof('整张盘面有图标','看不清'),null);
  assert.equal(proof('一个图标','缩小到256px'),null);
  assert.equal(proof('冰箭图标','颜色改成红色'),null);
  assert.equal(proof('头像','缩小太糊了'),null);
  assert.equal(proof('技能图标','只看原图，边框太抢'),null);
});

test('timed observations use real labels and reject stray, duplicate and impossible sample indices',()=>{
  const times=Array.from({length:12},(_,i)=>i*.15);
  const read=(index)=>reader.parseChange(JSON.stringify({answer:'change',samples:[{index:2,detail:'火焰明亮。'},{index,detail:'只剩余烬'}],plan:'保留弧形'}),times);
  assert.equal(read(10).observed,'0.15秒，火焰明亮。1.35秒，只剩余烬。');
  for(const n of [0,2,13,2.4,'10'])assert.equal(read(n).observed,undefined);
  const msg=reader.buildChangeQuestion({last:{surface:'video',request:'黑底火焰特效'},message:'打击感不够',hasPreview:true,videoSamples:12,highlights:times});
  assert.match(msg,/实测取样画面.*#1 0%/);
  assert.match(chatGameArt(msg,true),/作用位置/);
});

test('screen-space highlights ignore bright labels and gutters across rows',async()=>{
  const v={set src(url){this.onloadeddata()},set currentTime(t){this.onseeked()},readyState:2,duration:1,videoWidth:2,videoHeight:2,removeAttribute(){},load(){}};
  const canvas={toDataURL:()=> 'data:image/jpeg;base64,AAAA',getContext:()=>({drawImage(){},fillRect(){},fillText(){},getImageData(x,y,w,h){
    const data=new Uint8ClampedArray(w*h*4).fill(255);
    for(let i=0;i<12;i++)for(let j=0;j<4;j++){
      const p=4*((Math.floor(i/4)*24+Math.floor(j/2))*w+(i%4)*4+j%2);
      if(j>=i%5)data.fill(0,p,p+4);
    }
    return {data};
  }})};
  const root={Blob,setTimeout,clearTimeout,document:{createElement:t=>t==='video'?v:canvas},
    NovaFlowAiSequenceAssetBridge:{resolveVideoResource:async()=>({resourceId:'v',objectUrl:'blob:local'})}};
  vm.runInNewContext(source('xiaotao-media-agent'),root);
  const out=await root.NovaFlowMediaAgent.captureFeedbackPreview('v',()=>true,{timeline:true,measureHighlights:true});
  assert.deepEqual([...out.highlights],[0,25,50,75,100,0,25,50,75,100,0,25]);
  assert.equal(await out.sameSource(),true);
  // Generated videos can be rematerialized as a different File per read.
  const et={current:[{id:'v',objectUrl:'blob:local'}]};
  const member=source('assets/index-BbIa-2NM').match(/videoResourceIdentity:id=>{[^}]+},/)[0];
  const identity=vm.runInNewContext('({'+member+'})',{et});
  Object.assign(root.NovaFlowAiSequenceAssetBridge,identity);
  const fresh=await root.NovaFlowMediaAgent.captureFeedbackPreview('v',()=>true,{timeline:true});
  root.NovaFlowAiSequenceAssetBridge={...identity,resolveVideoResource(){throw Error('unexpected repeat download');}};
  assert.equal(await fresh.sameSource(),true);
  et.current[0]={id:'v',objectUrl:'blob:replaced'};
  assert.equal(await fresh.sameSource(),false);
});

test('a real feedback turn sends just one simulation and displays its estimated size without starting a drawing',async()=>{
  const {probe}=await import('./helpers/xiaotao-route-probe.mjs');
  const submitted=[],draws=[];
  const p=await probe({page:'drawing',task:{surface:'image',mode:'txt2img',baseRequest:'休闲老虎机冰箭高奖图标',outputs:[{id:'ice',name:'ice.png'}]},
    chatHandler:async payload=>{
      submitted.push(payload);
      return {ok:true,data:{reply:JSON.stringify({answer:'change',observed:'相邻边框连成亮线。',plan:'只压低边框高光，保留箭头。'})}};
    }});
  p.root.__NovaFlowArtGenerate.state.results=[{id:'ice',imageUrl:'data:image/png;base64,AAAA'}];
  p.root.Image=class{set src(value){this.naturalWidth=this.naturalHeight=1024;this.onload();}};
  p.root.document={createElement:()=>({getContext:()=>({fillRect(){},drawImage(...args){draws.push(args);}}),toDataURL:t=>'data:'+t+';base64,AAAA'})};
  const answer=await p.say('边框太抢眼了，放到盘面上看不清，怎么改？');
  assert.equal(submitted.length,1);
  assert.equal(submitted[0].images.length,2);
  assert.match(submitted[0].message,/尺寸为估算/);
  assert.equal(draws.filter(([img])=>img.width===64).length,9);
  assert.match(answer.reply,/假设按 64×64.*3×3/);
  assert.match(answer.reply,/保留箭头/);
  assert.equal(p.starts.length,0);
});

test('commercial animation feedback binds actual samples and preserves the proposed change for approval',async()=>{
  const {probe}=await import('./helpers/xiaotao-route-probe.mjs');
  const task={surface:'video',baseRequest:'黑底魔法特效',outputs:[{id:'clip',name:'spell.mp4'}]};
  const submitted=[];
  const p=await probe({page:'video',task,chatHandler:async payload=>{
    submitted.push(payload);
    return {ok:true,data:{reply:JSON.stringify({answer:'change',samples:[{index:2,detail:'月牙明亮'},{index:9,detail:'只剩光点'}],plan:'从#9开始收尾，保留颜色。'})}};
  }});
  let options;
  p.root.NovaFlowMediaAgent.captureFeedbackPreview=async(id,current,opts)=>{
    options=opts;
    return {count:12,dataUrl:'data:image/jpeg;base64,AAAA',times:Array.from({length:12},(_,i)=>i*.15),highlights:Array.from({length:12},(_,i)=>12-i)};
  };
  const result=await p.say('结尾有点拖，只想调整收尾，颜色保留。');
  assert.ok(options?.measureHighlights);
  assert.equal(submitted.length,1);
  assert.match(submitted[0].message,/实测取样画面/);
  assert.match(result.reply,/0.15秒，月牙明亮。1.20秒，只剩光点/);
  assert.match(result.reply,/从1.20秒开始/);
  assert.equal(p.starts.length,0);
  for(const message of ['如果结尾有点拖一般怎么调','另做一条动作太慢的示例','取消，结尾有点拖','这个怎么导出']){
    assert.equal(reader.artworkCritique(task,message),false);
  }
});

test('explicit reviews score common visible criteria only and never accept invented totals',()=>{
  const data=levels=>({ratings:levels.map(n=>[n,n===null?'看不到原件':'主体边缘清楚']),next:'保留外形，降低底纹亮度。'});
  const report={surface:'image',names:['火焰箭','冰霜箭']};
  const read=(a,b)=>reader.ratingReply(JSON.stringify({works:[data(a),data(b)],score:100}),report);
  const comparison=read([5,4,3,null],[5,5,5,1]);
  assert.match(comparison,/「冰霜箭」高 20 分/);
  assert.match(comparison,/「火焰箭」80 \/ 100/);
  assert.match(comparison,/无法判断/);
  assert.match(comparison,/优化空间/);
  assert.doesNotMatch(read([null,5,4,null],[4,4,4,5]),/\/ 100/);
  for(const invalid of [[6,4,3,2],[1,2.5,4,4],[1,1],[2,2,'5',3]])assert.equal(read(invalid,[5,5,5,5]),'');
  for(const text of ['不要评分','打分标准和评分系统怎么设置','有必要给作品评分吗','帮我画一张图标','我想知道积分还剩多少'])assert.equal(reader.wantsRating(text),false,text);
  assert.match(chatGameArt('请给这张图打分',true),/共同可评项/);
  assert.doesNotMatch(chatGameArt('不用打分',true),/共同可评项/);
});

test('a request for ratings gets one read-only chat with the two actual outputs and no generation',async()=>{
  const {probe}=await import('./helpers/xiaotao-route-probe.mjs');
  const outputs=[{id:'1',name:'first.png'},{id:'2',name:'second.png'}];
  const task={surface:'image',mode:'txt2img',baseRequest:'一套游戏图标',outputs};
  const calls=[];
  const p=await probe({page:'drawing',task,chatHandler:async payload=>{
    calls.push(payload);
    return {ok:true,data:{reply:JSON.stringify({works:[4,3].map(level=>({ratings:Array.from({length:4},()=>[level,'金框边缘连续']),next:'只调整反光。'}))})}};
  }});
  const results=outputs.map(({id},i)=>({id,imageUrl:'data:image/png;base64,'+(i?'AAAA':'BBBB')}));
  p.root.__NovaFlowArtGenerate.state.results=results;
  const result=await p.say('这两张图分别打个分，说下缺点和优化空间');
  assert.equal(calls.length,1,result.reply);
  assert.deepEqual(Array.from(calls[0].images,x=>x.dataUrl),results.map(r=>r.imageUrl));
  assert.match(result.reply,/「first.png」80 \/ 100/);
  assert.match(result.reply,/「second.png」60 \/ 100/);
  assert.doesNotMatch(result.reply,/要按这个方向改吗/);
  assert.equal(p.starts.length,0);
});

test('a score request cannot be converted into a request to modify the work',async()=>{
  const {probe}=await import('./helpers/xiaotao-route-probe.mjs');
  const task={surface:'video',baseRequest:'火焰特效',outputs:[{id:'v',name:'f.mp4'}]};
  const p=await probe({page:'video',task,chatHandler:async()=>({ok:true,data:{reply:'{"answer":"change","plan":"确认后生成"}'}})});
  p.root.NovaFlowMediaAgent.captureFeedbackPreview=async()=>({count:12,dataUrl:'data:image/jpeg;base64,AAAA'});
  const result=await p.say('给这段特效打分');
  assert.match(result.reply,/暂不给总分/);
  assert.equal(p.starts.length,0);
});

test('audio ratings use the exact local buffer, guard removal and never send the sound to chat',async()=>{
  const {probe}=await import('./helpers/xiaotao-route-probe.mjs');
  const task={surface:'audio',baseRequest:'游戏背景音乐',outputs:[{id:'music1',name:'m.wav'}]};
  const p=await probe({page:'audio',task,chatHandler:async()=>assert.fail('unexpected audio upload')});
  const root={setTimeout,clearTimeout};
  vm.runInNewContext(source('xiaotao-media-agent'),root);
  p.root.NovaFlowMediaAgent=root.NovaFlowMediaAgent;
  const pcm=Float32Array.from({length:44100},(_,i)=>.3*Math.sin(2*Math.PI*440*i/44100));
  const buffer={sampleRate:44100,numberOfChannels:1,length:pcm.length,getChannelData:()=>pcm};
  const resource={id:'music1',kind:'music',name:'m.wav',buffer,loopable:true};
  p.root.NovaFlowAudioStudio={resources:()=>[resource]};
  const rated=await p.say('这段音乐打个分，缺点和优化空间呢？');
  assert.match(rated.reply,/波形技术分 100/);
  assert.match(rated.reply,/未试听/);
  assert.match((await p.say('按刚才建议改')).reply,/只分析了音频波形/);
  pcm.fill(1,1000,1200);
  assert.match((await p.say('再给音乐打分')).reply,/检查过载/);
  pcm.fill(0);
  assert.match((await p.say('音乐评分')).reply,/静音/);
  p.root.NovaFlowAudioStudio.resources=()=>[];
  assert.match((await p.say('音乐评分')).reply,/无法可靠评分/);
  assert.equal(p.starts.length,0);
});

test('corner transparency is distinguished from painted white and a blank edge supplies no structure score',()=>{
  function icon(transparent){
    const data=new Uint8ClampedArray(128*128*4).fill(255);
    if(transparent)for(let i=3;i<data.length;i+=4)data[i]=0;
    const document={createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({data})})})};
    return reader.iconSample({naturalWidth:256,naturalHeight:256},document);
  }
  const current=reader.iconComparison(icon(false),icon(true));
  assert.equal(current.rimDelta,0);
  assert.equal(current.corners,null);
  assert.equal(current.tones[0].clear,0);
  assert.equal(current.tones[1].clear,100);
  const question=reader.buildChangeQuestion({last:{surface:'image',request:'游戏图标'},message:'对照一下四角',referenceName:'参考图',hasPreview:true,comparison:{current}});
  assert.match(question,/近透明像素占这些角点的100%/);
  assert.match(question,/不能.*白底|不把白底/);
  assert.equal(reader.iconSample({naturalWidth:100,naturalHeight:1000},{}),null);
});

test('a malformed delimiter can be recovered without inventing missing scores or works',()=>{
  const report={surface:'video',names:['月牙'],videoSamples:12};
  const packet=JSON.stringify({works:[{ratings:[[3,'可见月牙'],[3,'方向不清'],[4,'亮部收窄'],[4,'形态统一']],next:'强调发力方向'}]});
  for(const wire of [packet,packet.replace('"next":"','"next:""'),packet.replace('"next":"','"next:"')]){
    assert.match(reader.ratingReply(wire,report),/70 \/ 100/);
  }
  const alternate=JSON.stringify({works:[{next:'强调发力方向',ratings:JSON.parse(packet).works[0].ratings}]});
  assert.match(reader.ratingReply(alternate.slice(0,-2),report),/70 \/ 100/);
  assert.equal(reader.ratingReply(alternate.slice(0,-3),report),'');
  assert.equal(reader.ratingReply(alternate.slice(0,-2),{...report,names:['甲','乙']}),'');
});

test('the visible effect result is sampled locally and switching the candidate invalidates an outstanding score',async()=>{
  const {probe}=await import('./helpers/xiaotao-route-probe.mjs');
  const candidates=[{},{}];
  const frames=Array.from({length:24},(_,i)=>({width:120,height:60,i}));
  const state={candidates,selectedCandidate:0,finalProduct:{source:'result'},generatedFrames:frames};
  const draws=[];
  const root={NovaFlowAifxMvp:{isOpen:()=>true,getState:()=>state},document:{createElement:()=>({
    getContext:()=>({fillRect(){},fillText(){},drawImage(img){draws.push(img.i);}}),toDataURL:()=> 'data:image/jpeg;base64,AAAA'
  })}};
  vm.runInNewContext(source('xiaotao-media-agent'),root);
  const requests=[];
  const p=await probe({page:'drawing',chatHandler:async payload=>{
    requests.push(payload);
    state.selectedCandidate=1;
    return {ok:true,data:{reply:'{}'}};
  }});
  p.root.NovaFlowAifxMvp=root.NovaFlowAifxMvp;
  p.root.NovaFlowMediaAgent=root.NovaFlowMediaAgent;
  const result=await p.say('给当前特效打分');
  assert.equal(requests.length,1,result.reply);
  assert.match(requests[0].message,/当前特效候选 1 的结果层/);
  assert.equal(draws.length,12);
  assert.equal(draws.at(-1),23);
  assert.match(result.reply,/已变化/);
  assert.equal(p.starts.length,0);
  state.finalProduct.source='source';
  assert.equal(root.NovaFlowMediaAgent.editorRatingSource('effects'),null);
});

test('the feedback library selects applicable contrasts without leaking the example into unrelated requests',()=>{
  assert.match(gameArtDirection('三消棋盘，同色的小棋子怎么区分'),/缩略对照/);
  assert.match(gameArtDirection('角色动画看着脚滑'),/动作对照/);
  assert.match(gameArtDirection('火焰斩击特效，拖尾太久'),/动效对照/);
  assert.match(gameArtDirection('两张技能图标的金框风格不统一'),/同组外框对照/);
  assert.doesNotMatch(gameArtDirection('手机桌面图标的金框'),/同组外框对照/);
});

test('commercial project criteria, proof at intended size and objective alpha loss support feedback',()=>{
  const last={surface:'image',request:'老虎机高奖图标，切角外透明，实际显示48px',style:'金属亮面'};
  const text=reader.buildRatingQuestion({message:'评分',names:['钱袋'],last});
  assert.match(text,/低奖/);
  assert.match(text,/金属亮面/);
  const proof=reader.iconProofSettings({baseRequest:last.request},'给这张评分');
  assert.equal(proof.size,48);
  assert.equal(proof.grid,true);
  const data={ratings:Array(4).fill([3,'主体可辨']),next:'恢复切角透明',canEdit:true};
  const reply=reader.ratingReply(JSON.stringify({works:[data,data]}),{surface:'image',last,names:['当前版','改前版'],versions:true,comparison:{current:{tones:[{clear:0},{clear:100}]}}});
  assert.match(reply,/100% → 0%/);
  assert.match(reader.alternativePlan('重做光效。',['压暗边缘','重做光效']),/换模型再试/);
  assert.equal(reader.alternativePlan('清除亮边',['细化轮廓','压暗边缘']),'');
});
test('conflicting claims about motion cannot authorize a revision or invent an overall score',()=>{
  const ratings=[[4,'首帧已成形，无法确认起手速度'],[3,'轮廓朝向稳定'],[3,'收尾较长'],[4,'橙黄连续']];
  const parsed=reader.readRating(JSON.stringify({works:[{ratings,next:'重做起手',canEdit:true}]}),
    {surface:'video',names:['斩击'],axisChanges:[true],videoSamples:12});
  assert.equal(parsed.items[0].canEdit,false);
  assert.equal(parsed.items[0].score,null);
  assert.match(parsed.reply,/亮部主轴有偏转/);
  assert.match(parsed.reply,/证据有冲突/);
});
test('local sound evidence measures periodic accents and tonal contour but does not invent a pulse for a sustained tone',async()=>{
  const root={setTimeout,clearTimeout};
  vm.runInNewContext(source('xiaotao-media-agent'),root);
  const rate=16000,pcm=new Float32Array(rate*5);
  const buffer={sampleRate:rate,numberOfChannels:1,length:pcm.length,getChannelData:()=>pcm};
  const resource={buffer,kind:'music',name:'track.wav'};
  const media=root.NovaFlowMediaAgent;
  for(let i=0;i<pcm.length;i++)pcm[i]=.4*Math.sin(2*Math.PI*i*(i<rate*2.5?220:440)/rate);
  const held=await media.audioReport(resource,()=>true,{brief:'120 BPM'});
  assert.match(held,/偏高约 12 个半音/);
  assert.match(held,/证据不足/);
  pcm.fill(0);
  for(let j=0;j<10;j++)for(let i=0;i<640;i++)pcm[j*rate/2+3200+i]=.7*Math.sin(i/2)*Math.exp(-i/200);
  let timing;
  const beats=await media.audioReport(resource,()=>true,{brief:'90 BPM',onTiming:v=>timing=v});
  assert.match(beats,/120 次\/分/);
  assert.match(beats,/90 BPM/);
  assert.equal(timing.first,.2);
  assert.match(media.syncAdvice(timing,{from:.3,to:.4,peak:4}),/早约 0.10 秒/);
  assert.match(media.syncAdvice(timing,{from:null,to:null,peak:4}),/未判断同步/);
});
test('the local cut tool rejects a missing corner, an open border, and large connected transparent areas without partial writes',()=>{
  const size=96,full=new Uint8ClampedArray(size*size*4).fill(255);
  for(const source of [full,full.map(()=>0),full.map((v,i)=>i===3?0:v)]){
    const next=full.slice();
    assert.equal(reader.cornerAlpha(source,next,size),null);
    assert.deepEqual(next,full);
  }
});

test('retiming a Spine copy protects simultaneous events, segment curves and unsupported timelines',()=>{
  const editor={};
  vm.runInNewContext(source('spine-structure.ops'),editor);
  const ops=editor.NovaFlowSpineStructureOps;
  const curve=[.2,0,.7,1];
  const action={bones:{root:{rotate:[{curve},{angle:20,time:2}]}},
    events:[{time:1,name:'hit',int:1},{time:1,name:'hit',int:2}],drawOrder:[{time:1.5,offsets:[]}]};
  const skeleton={bones:[{name:'root'}],animations:{attack:action}};
  const original=JSON.stringify(skeleton);
  const copy=ops.retimeCopy(skeleton,'attack',{speed:2});
  assert.equal(copy.seconds,1);
  const result=copy.json.animations[copy.animation];
  assert.equal(result.bones.root.rotate[1].time,1);
  assert.deepEqual(Array.from(result.bones.root.rotate[0].curve),curve);
  assert.deepEqual(Array.from(result.events,e=>[e.time,e.int]),[[.5,1],[.5,2]]);
  assert.equal(result.drawOrder[0].time,.75);
  assert.equal(JSON.stringify(skeleton),original);
  action.unsupported=[{time:1}];
  assert.throws(()=>ops.retimeCopy(skeleton,'attack',{seconds:3}),/暂不支持/);
});

test('guided critique changes a repeated approach only when there is an independent alternative',()=>{
  const goal='降低金框亮度。';
  const work={next:goal,backup:'改为减少外圈细碎刻线，保留整体亮度。',canEdit:true,
    ratings:[3,4,3,4].map(score=>[score,'缩小时装饰挤在箭头旁边'])};
  const report={surface:'image',diagnostic:true,names:['箭'],last:{attempts:[goal]}};
  const read=()=>reader.readRating(JSON.stringify({works:[work]}),report);
  assert.equal(read().items[0].plan,work.backup);
  assert.match(read().reply,/换个方向/);
  work.backup=goal;
  assert.doesNotMatch(read().reply,/换个方向/);
  assert.equal(reader.wantsDiagnosis('这张图为什么看起来不够高级？'),true);
  for(const text of ['一般来说这张图为什么显得廉价','不要看这段成片为什么没冲击力','帮我改这张图','这个动画怎么制作'])assert.equal(reader.wantsDiagnosis(text),false);
});
test('guided critique ignores invented keys, inconsistent directions and malformed rows',()=>{
  const work={diagnosis:'发力偏晚',next:'提前发力关键姿势。',check:'收尾节奏稳定。',canEdit:true,
    edit:{tool:'key',from:15,to:12},ratings:[3,4,3,4].map(s=>[s,'过渡清楚'])};
  const report={surface:'video',names:['技能'],capability:{kind:'animation',fps:30,frames:30,keys:[15]}};
  const parse=()=>reader.readRating(JSON.stringify({works:[work]}),report);
  assert.equal(parse().items[0].edit.timing.at,.4);
  const malformed=JSON.stringify({works:[work]}).replace(']]}]}',']}]}');
  assert.equal(reader.readRating(malformed,report).items[0].edit.kind,'animation');
  for(const [from,to] of [[14,10],[15,17],[15,1],[15,31],[15,12.5]]){
    work.edit={tool:'key',from,to};
    assert.equal(parse().items[0].edit,null);
  }
  work.edit={tool:'shift',frames:-1};
  assert.equal(parse().items[0].edit,null);
  report.capability={kind:'effect',frames:20,offset:1};
  work.next='延后整条特效。';
  assert.equal(parse().items[0].edit,null);
  work.ratings.pop();
  assert.equal(parse(),'');
});
test('guided critique suppresses conflicting full-clip judgements and preserves alpha on local highlights',()=>{
  const work={diagnosis:'全程亮度均匀',next:'加一道闪光。',canEdit:true,
    ratings:[3,4,3,4].map(s=>[s,'颜色连续'])};
  const result=reader.readRating(JSON.stringify({works:[work]}),{surface:'video',names:['刀光'],highlights:[13,13,6,2,0]});
  assert.equal(result.items[0].canEdit,false);
  assert.doesNotMatch(result.reply,/全程亮度均匀/);
  const p=new Uint8ClampedArray(64*64*4).fill(255);
  p[3]=0;p[4]=p[5]=p[6]=96;p[11]=120;
  assert.ok(reader.shadeRim(p,64,64,{width:8,percent:20,highlights:true}));
  assert.deepEqual([...p.slice(0,12)],[255,255,255,0,96,96,96,255,204,204,204,120]);
  assert.equal(p[(32*64+32)*4],255);
  assert.equal(reader.shadeRim(p,64,64,{width:50,percent:10}),0);
});

test('guided critique applies the same user holds to the first proposal, alternatives and native parameters',()=>{
  const report={surface:'image',names:['火焰箭'],message:'给我两个方案，边框和颜色先别再动。',dual:true,
    last:{surface:'image',request:'技能图标'},capability:{kind:'rim'}};
  const work={diagnosis:'火焰和箭身粘连',next:'收窄火焰尾部，保留轮廓。',check:'箭身清晰。',canEdit:true,
    backup:'将箭杆中段明度压低至深棕近黑。',ratings:[3,3,4,4].map(s=>[s,'箭头难辨认'])};
  const read=()=>reader.readRating(JSON.stringify({works:[work]}),report);
  assert.match(reader.buildRatingQuestion(report),/保留边框，保留原有配色与明暗/);
  assert.doesNotMatch(read().reply,/深棕/);
  work.backup='把飞溅火星移离箭头。';
  assert.match(read().reply,/第二种改法.*飞溅/);
  work.next='压暗边框。';
  assert.match(read().items[0].plan,/飞溅/);
  work.edit={tool:'rim',width:8,percent:20};
  assert.equal(read().items[0].edit,null);
  assert.equal(read().items[0].canEdit,false);
});

test('effect dynamics requires matching regional evidence, direction, permissions and frame bounds',()=>{
  const report={editor:true,surface:'video',diagnostic:true,videoSamples:12,names:['月牙'],last:{surface:'video'},message:'这个特效你自己想办法优化',
    capability:{kind:'effect',frames:39,dynamics:true,fps:24}};
  const pulse={tool:'pulse',sample:4,zone:'中下',radius:2,percent:30};
  const read=(edit=pulse,next='增强中下区域亮度，在#4形成集中明暗重音。',more={})=>reader.readRating(JSON.stringify({
    works:[{canEdit:true,edit,next,diagnosis:'起手过亮，爆发缺乏重音。',check:'月牙轮廓完整。',ratings:[4,3,3,4].map(n=>[n,'取样有可见差异'])}]
  }),{...report,...more}).items[0].edit;
  assert.equal(read().zone,8);
  const accent={...pulse,tool:'accent',radius:3};
  const contrast='中下区域在峰前先压暗再提亮，强化爆发。';
  assert.equal(read(accent,contrast).frame,10);
  assert.equal(read(accent,'中下区域先提亮再压暗。'),null);
  assert.equal(read(accent,contrast,{message:'保留原有起手'}),null);
  assert.equal(read({...accent,sample:2},contrast),null);
  assert.equal(read({...accent,sample:12},contrast),null);
  assert.equal(read({...accent,percent:41},contrast),null);
  for(const bad of [{percent:100},{sample:0},{radius:0},{zone:6},{zone:'右中'},{zone:null},{tool:'shift',frames:1},{percent:-30}]){
    assert.equal(read({...pulse,...bad}),null,JSON.stringify(bad));
  }
  for(const next of ['增强中下区域亮度，在#6形成峰值','增强中下区域亮度20%','压暗中下区域亮度','增强中下区域亮度，同时加宽弧线']){
    assert.equal(read(pulse,next),null,next);
  }
  for(const message of ['原有亮度不变','保持原色','收尾不要动'])assert.equal(read(pulse,undefined,{message}),null);
  const combined={capability:{...report.capability,composite:true,offset:2}};
  assert.equal(read(pulse,undefined,combined),null);
  const tail={tool:'tail',sample:7,percent:60};
  const fade='收尾段逐渐压暗，保留消散节奏。';
  assert.equal(read(tail,fade,combined).frame,19);
  assert.equal(read({...tail,sample:1},fade,combined),null);
  assert.equal(read({...tail,sample:12},fade),null);
  assert.equal(read(tail,fade,{message:'保留原本的拖尾'}),null);
});

test('local copy delegation stays distinct from diagnostics, price, examples and uncertain approval',()=>{
  for(const ask of ['这张图你自己想办法优化','当前特效你看着改一下吧','这版动画你自己决定怎么调整']){
    assert.ok(reader.delegatesCopy(ask),ask);
    assert.ok(reader.wantsDiagnosis(ask),ask);
  }
  for(const ask of ['当前特效怎么没力度','这张图你自己想办法优化可以吗？','这段视频你看着改一下，先给我方案','这个特效你来优化，先别动','假设这张图你自己想办法改','这张图你自己想办法改，需要多少费用？','这张图先看看，这个动画先打分','这段配乐你自己优化']){
    assert.equal(reader.delegatesCopy(ask),false,ask);
  }
});

test('effect dynamics rejects scores that contradict measured peak comparisons',()=>{
  const stats={zone:8,sample:4,now:[50,74,70,112,96,88,57,33,17,9,3,1],before:[50,74,99.2,106.1,96,88,57,33,17,9,3,1]};
  const report={surface:'video',editor:true,versions:true,names:['当前版','改前版'],last:{surface:'video',layerStats:stats}};
  const work=diagnosis=>({diagnosis,canEdit:false,next:'保留原片。',ratings:[3,3,4,4].map(n=>[n,'轮廓清楚'])});
  const read=text=>reader.readRating(JSON.stringify({works:[work(text),work('#4亮度高于#3，峰值较弱。')]}),report);
  const conflict=read('#3中下亮度70，#4峰值112未高于#3。');
  assert.equal(conflict.items.length,0);
  assert.match(conflict.reply,/上升 6.9/);
  assert.match(conflict.reply,/上升 42.0/);
  assert.doesNotMatch(conflict.reply,/\/ 100|未高于/);
  assert.equal(read('#4亮度高于#3，跃升较明显。').items.length,2);
  assert.match(reader.buildRatingQuestion(report),/直接引用.*中下区域平均亮度/);
});

test('a single delegated effect receives measured observations and a checked action without invented ratings',()=>{
  const base={editor:true,surface:'video',diagnostic:true,videoSamples:12,names:['斩击'],last:{surface:'video',lightMap:Array(12).fill('219/中下')},
    message:'这版特效没劲，你自己想办法优化，保留月牙轮廓。',capability:{kind:'effect',frames:39,dynamics:true,fps:24}};
  const work={canEdit:true,diagnosis:'#1至#4亮度接近，爆发缺少重音。',check:'峰值集中，月牙轮廓完整。',
    next:'中下区域先压暗再提亮，保留原有月牙火焰轮廓与39帧时长',
    edit:{tool:'accent',sample:4,radius:3,zone:'中下',percent:30}};
  const read=(report,changes={})=>reader.readRating(JSON.stringify({works:[{...work,...changes}]}),report);
  assert.match(reader.effectObservation(base),/219、219、219.*中下/);
  assert.doesNotMatch(reader.buildRatingQuestion(base),/ratings|backupCheck/);
  const item=read(base).items[0];
  assert.equal(item.edit.frame,10);
  assert.equal(item.score,null);
  assert.equal(read(base,{next:'中下区域先压暗再提亮，改成39帧时长'}).items[0].edit,null);
  for(const diagnosis of ['没劲','#16拖尾太长','#4和#30节奏有问题'])
    assert.equal(read(base,{diagnosis}).items[0].edit,null);
  for(const change of [{versions:true},{diagnostic:false},{editor:false},{message:'这版特效打个分'},{message:'这版特效你看着改，先别动手。'}]){
    const other={...base,...change};
    assert.equal(reader.effectObservation(other),'');
    assert.equal(read(other),'');
  }
  const locked={...base,capability:{...base.capability,protectedThrough:13}};
  assert.match(reader.effectObservation(locked),/取样 #7 至 #9.*只评估收尾/);
  assert.equal(read(locked).items[0].edit,null);
  const tail={tool:'tail',sample:5,percent:60};
  const next='整层收尾逐渐压暗。';
  assert.equal(read(locked,{next,edit:tail}).items[0].edit.frame,14);
  assert.equal(read(locked,{next,edit:{...tail,sample:4}}).items[0].edit,null);
  assert.equal(read(locked,{next:'中下区域收尾逐渐压暗',edit:tail}).items[0].edit,null);
});

test('visible impact requires requested particles and frame indices, and protects the accepted burst',()=>{
  const base={editor:true,surface:'video',diagnostic:true,videoSamples:12,names:['斩击'],last:{surface:'video'},
    message:'这个技能特效上次几乎没看到变化，保留月牙轮廓，先压暗蓄力再让火星从亮边迸发，爆发放在第11帧，强度96%，你自己想办法优化。',capability:{kind:'effect',frames:39,dynamics:true,fps:24}};
  const burst={tool:'burst',sample:4,percent:96};
  const next='先压暗蓄力，再沿亮边迸发火星。';
  const read=(report,edit=burst,plan=next)=>{
    const work={canEdit:true,diagnosis:'#4亮度接近前后，爆发不明显。',check:'爆发清楚，月牙轮廓完整。',next:plan,edit};
    return reader.readRating(JSON.stringify({works:[work]}),report)?.items?.[0]?.edit??null;
  };
  assert.match(reader.buildRatingQuestion(base),/burst .*火星/);
  assert.match(reader.buildRatingQuestion(base),/#4=第11帧/);
  assert.equal(read(base)?.frame,10);
  const open={...base,message:'这版技能特效上次只调亮没感觉，想要那种刀口一甩火星迸发的劲儿，保留月牙轮廓，你自己想办法优化。'};
  assert.equal(read(open)?.mode,'burst');
  assert.equal(read({...open,message:open.message.replace('上次只调亮没感觉','这次只调亮') }),null);
  assert.match(reader.buildRatingQuestion({...base,message:'这版特效刚才的爆发我认可，保留起手和爆发，后面的余焰有点拖，想让它碎开熄灭得干脆点，你自己想办法优化。'}),/quench .*尾焰/);
  for(const change of [{zone:'中下'},{percent:83},{percent:101},{radius:3},{sample:11},{sample:3},{tool:'accent',radius:2,percent:25}])
    assert.equal(read(base,{...burst,...change}),null);
  for(const text of ['没看到任何变化','不要加火花','火花太密了','保留蓄力，让火花迸发','让火花迸发，保留亮度','保留起手，增加火星'])
    assert.equal(read({...base,message:'这版特效'+text+'，你自己想办法优化。'}),null);
  const plain={...base,message:'这版特效你自己想办法优化。'};
  assert.equal(read(plain,{tool:'accent',sample:4,radius:2,percent:30},'先压暗再提亮迸发火星'),null);
  assert.equal(read({...plain,message:'这版特效在第11帧做爆发，你自己想办法优化。'},
    {tool:'accent',sample:11,radius:3,percent:35},'先压暗再提亮'),null);
  const kept={...base,capability:{...base.capability,protectedThrough:21},message:'这版特效刚才的爆发我认可，保留起手和爆发，从第22帧后让尾焰碎开，7帧内完全熄灭，你自己想办法优化。'};
  assert.match(reader.buildRatingQuestion(kept),/quench .*尾焰/);
  const quench={tool:'quench',sample:7,radius:7};
  const end='尾焰逐渐碎散并熄灭。';
  assert.equal(read(kept,quench,end)?.frame,21);
  assert.equal(read(kept),null);
  for(const change of [{radius:6},{percent:50},{zone:'中央'},{radius:14},{sample:6},{sample:12}])
    assert.equal(read(kept,{...quench,...change},end),null);
  assert.equal(read({...kept,capability:{...kept.capability,protectedThrough:22}},quench,end),null);
});

test('Spine bounce preserves the clock and subsequent backlight edits leave the approved motion intact',()=>{
  const editor={};
  vm.runInNewContext(source('spine-structure.ops'),editor);
  const ops=editor.NovaFlowSpineStructureOps;
  const keys=[{x:1,y:1},{time:.1,x:.93,y:.93,curve:'stepped'},{time:.2,x:1.2,y:1.2},{time:1,x:1,y:1}];
  const subject={scale:keys};
  const light={color:[{color:'ff281000'},{time:.2,color:'ff2810fa'},{time:1,color:'ff281044'}]};
  const rig={bones:[{name:'root'},{name:'body',parent:'root'}],
    slots:[{name:'backlight',bone:'root',blend:'additive'},{name:'purse',bone:'body'},
      {name:'backlight_front',bone:'body',blend:'additive'}],
    animations:{reward:{bones:{body:subject},slots:{backlight:light,backlight_front:structuredClone(light)}}}};
  const sourceRig=JSON.stringify(rig);
  const first=ops.poseCopy(rig,'reward',{mode:'bounce',percent:140});
  assert.equal(JSON.stringify(rig),sourceRig);
  const selected=first.json.animations[first.animation],all=selected.bones.body.scale;
  assert.equal(all[2].x,1.4);assert.equal(all[2].y,1.4);
  assert.equal(JSON.stringify(all.map(k=>k.time)),JSON.stringify(keys.map(k=>k.time)));
  assert.equal(all[1].curve,'stepped');
  const approved=JSON.stringify(selected);
  const next=ops.poseCopy(first.json,first.animation,{mode:'backlight',percent:50});
  assert.equal(JSON.stringify(next.json.animations[first.animation]),approved);
  const after=next.json.animations[next.animation];
  assert.equal(JSON.stringify(after.bones),JSON.stringify(selected.bones));
  assert.equal(after.slots.backlight.color[1].color,'ff28107d');
  assert.equal(after.slots.backlight_front.color[1].color,'ff2810fa');
  assert.throws(()=>ops.poseCopy(rig,'reward',{mode:'bounce',percent:151}));
  assert.throws(()=>ops.poseCopy(rig,'reward',{mode:'backlight',percent:100}));
  rig.animations.reward.bones.root=structuredClone(subject);
  rig.slots.push({name:'coin',bone:'root'});
  assert.equal(ops.poseControls(rig,'reward').pulse,null);
  assert.throws(()=>ops.poseCopy(rig,'reward',{mode:'bounce',percent:135}));
});

test('delegated animation review scopes tools to the selected track and grounds peak facts in authored keys',()=>{
  const capability={kind:'animation',frames:45,fps:30,keys:[3,6,15],bounce:{peak:1.2,frame:6},backlights:4};
  const base={capability,surface:'video',diagnostic:true,editor:true,names:['中奖'],last:{surface:'video'},videoSamples:12};
  const message='这段中奖动画里钱袋弹起来有点软，奖励感不够，希望弹得更有劲，保留节奏和造型，你自己想办法优化。',second='这版动画刚才钱袋的弹跳我认可，保持主体动作和节奏不变，背后的光芒太抢了，想让背光弱一点，你自己想办法优化。';
  const plan='增强主体弹跳幅度',glow='减弱背光，保持主体动作';
  const read=(message,tool='bounce',percent=140,next=plan)=>{
    const row={canEdit:true,diagnosis:'#2、#6、#10有峰值。',next,check:'查看 #6 出现的峰值，保持造型和节奏。',edit:{tool,percent}};
    return reader.readRating(JSON.stringify({works:[row]}),{...base,message})?.items?.[0];
  };
  assert.equal(read(message).edit.percent,140);
  assert.match(read(message).issue,/一个峰值.*第 6 帧/);
  assert.doesNotMatch(read(message).issue,/#10/);
  assert.match(read(message).check,/第 6 帧/);
  assert.doesNotMatch(read(message).check,/#6/);
  assert.equal(read(second,'backlight',45,glow).edit.mode,'backlight');
  for(const invalid of [read(message,'speed',15,'整体加速'),read(message,'bounce',159),
    read(second,'bounce',135),read(second,'backlight',90,glow),
    read(message,'backlight',35,glow),read(message,'bounce',135,'增强弹跳并延后关键帧'),
    read('这段动画弹跳太大了，你自己想办法优化。'),read(message.replace('保留节奏','保留弹跳幅度')),
    read(message.replace('更有劲','更有劲，指定峰值130%')),read('这段动画背光太亮，保持原亮度，你自己想办法优化。','backlight',50,glow)])
    assert.ok(!invalid?.edit);
});

test('drawing copy only accepts bounded delegated corrections and stops on conflicting feedback',()=>{
  const [first,second]=["这张参考图里的红色蒸汽火车看起来有点灰，车身金属质感不够，保留原有红金配色和轮廓，你自己想办法优化。","这版火车的红金配色和车身质感很好，只把左边车头正面那颗圆形红灯提亮一点，其他地方别动。"];
  const img={naturalWidth:222,naturalHeight:270};
  const cap=message=>reader.drawingCapability(img,message);
  assert.equal(cap(first).local,false);
  assert.equal(cap(second).local,true);
  for(const message of [first+'亮度不变。',second+'不要修改。',first+'先给建议。',second+'先别上传。',
    '这版只要评分，帮我把左边提亮。','这张参考图发灰，帮我换色。',first+'把背景去掉。','这版帮我把左边提亮30%。']){
    assert.equal(cap(message),null,message);
  }
  assert.equal(reader.drawingCapability({naturalHeight:12,naturalWidth:12},first),null);
  const call=(message,next,edit,constraints=[])=>reader.readRating(JSON.stringify({works:[{
    canEdit:true,diagnosis:'左边灯面偏灰，反光太暗',check:'灯面更亮，周围轮廓不变',next,edit
  }]}),{surface:'image',names:['道具'],capability:cap(message),message,last:{constraints}}).items[0].edit;
  const local={tool:'relight',x1000:230,y1000:520,radius:6,percent:55};
  const tone={tool:'clarity',percent:54};
  assert.equal(call(first,'增强材质层次',tone).mode,'clarity');
  assert.equal(call(second,'局部提亮左侧灯面',local).x,23);
  for(const invalid of [{x1000:800},{y1000:-12},{x:190,y:540},{percent:101},{radius:30},{radius:0},{tool:'tone'}])
    assert.ok(!call(second,'局部提亮左侧灯面',{...local,...invalid}));
  assert.ok(!call(second,'增强材质层次',tone));
  assert.ok(!call(second,'局部提亮左侧灯面',local,['保持亮度']));
  assert.ok(!call(first,'直接换色',tone));
});

test('drawing copy keeps contour, alpha, edge samples and pixels outside the local light',()=>{
  const w=100,h=128,data=new Uint8ClampedArray(w*h*4);
  for(let p=0;p<w*h;p++)data.set([p%w+105,80,29,p%7?255:p%5*53],4*p);
  const original=data.slice();
  assert.ok(reader.editDrawing(data,w,h,{mode:'clarity',percent:55})>0);
  const approved=data.slice();
  assert.ok(reader.editDrawing(data,w,h,{mode:'relight',x:25,y:50,radius:9,percent:60})>0);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4;
    assert.equal(data[i+3],original[i+3]);
    if(original[i+3]<245)assert.deepEqual(data.slice(i,i+4),original.slice(i,i+4));
    if((x+.5-25)**2+(y+.5-64)**2>=81)assert.deepEqual(data.slice(i,i+4),approved.slice(i,i+4));
  }
});

test('drawing copy requires an actual boundary for a round detail and tightens a loose estimate',()=>{
  const data=new Uint8ClampedArray(100*120*4);
  for(let i=0;i<data.length;i+=4)data.set([122,120,90,255],i);
  const spot={mode:'relight',round:true,x:21.4,y:50,radius:12,percent:60};
  assert.equal(reader.editDrawing(data,100,120,spot),0);
  for(let y=0;y<120;y++)for(let x=0;x<100;x++)
    if((x+.5-24)**2+(y+.5-60)**2<64)data.set([155,10,10,255],(y*100+x)*4);
  assert.ok(reader.editDrawing(data,100,120,spot)>0);
  assert.ok(data[(60*100+24)*4]>155);
  for(let i=0;i<data.length;i+=4)if(data[i]>=122&&data[i]<155)assert.equal(data[i],122);
});

test('drawing copy isolates an irregular subject, excludes adjacent labels and skips an ambiguous surface',()=>{
  const message='这版整体满意，只把右边那颗宝石提亮一点，其他地方别动。';
  const img={naturalWidth:360,naturalHeight:200},capability=reader.drawingCapability(img,message);
  const result=reader.readRating(JSON.stringify({works:[{canEdit:true,diagnosis:'右边宝石的内部刻面偏暗',
    next:'局部提亮宝石内部',check:'旁边的数字与底色保持不变',
    edit:{tool:'relight',x1000:750,y1000:500,radius:11,percent:60}}]}),
    {surface:'image',names:['卡片'],message,capability,last:{}});
  const edit=result.items[0].edit;
  assert.equal(edit.isolated,true);
  const data=new Uint8ClampedArray(360*200*4),focus={};
  for(let i=0;i<data.length;i+=4)data.set([18,22,41,255],i);
  assert.equal(reader.editDrawing(data,360,200,edit),0);
  for(let y=0;y<200;y++)for(let x=0;x<360;x++){
    const i=(y*360+x)*4;
    if(Math.abs(x-270)+Math.abs(y-100)<14)data.set([30,146,237,255],i);
    if(x>284&&x<289&&y>=99&&y<=108)data.set([220,224,216,255],i);
  }
  const before=data.slice();
  assert.ok(reader.editDrawing(data,360,200,edit,focus)>0);
  assert.equal(focus.x,.75);assert.equal(focus.y,.5);
  for(let i=0;i<data.length;i+=4){
    if(before[i]===30)continue;
    for(let k=i;k<i+4;k++)assert.equal(data[k],before[k]);
  }
});

test('drawing copy finds two silver plates across a dark seam without selecting an isolated label',()=>{
  const w=300,h=300,pixels=new Uint8ClampedArray(w*h*4);
  const set=(x,y,value)=>pixels.set([...value,255],4*(y*w+x));
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    set(x,y,[6,16,21]);
    if((Math.abs(x+y-284)<10||Math.abs(x+y-316)<10)&&Math.abs(x-y)<35)set(x,y,[136,131,127]);
    if(Math.abs(x-150)<=1&&Math.abs(y-150)<=1)set(x,y,[150,150,150]);
    if(x>178&&x<184&&y>154&&y<166)set(x,y,[210,210,210]);
    if(x<141&&x>133&&y>162&&y<167)set(x,y,[20,205,230]);
  }
  const prior=pixels.slice();
  assert.ok(reader.editDrawing(pixels,w,h,{mode:'relight',x:50,y:50,radius:14,percent:35,isolated:true,neutral:true})>0);
  for(const k of [142,158])assert.ok(pixels[(k*w+k)*4]>136);
  for(let i=0;i<pixels.length;i+=4)if(prior[i]!==136)assert.equal(pixels[i],prior[i]);
});

test('drawing copy preserves the background without punching holes in shaded facets',()=>{
  const a=new Uint8ClampedArray(160*160*4);
  const point=(x,y)=>4*(y*160+x);
  for(let y=0;y<160;y++)for(let x=0;x<160;x++){
    const face=Math.hypot(x-80,y-80)<16&&!(x===84&&y===80);
    a.set(face?[156,63,190,255]:[22,71,115,255],point(x,y));
  }
  reader.editDrawing(a,160,160,{mode:'relight',x:50,y:50,radius:13,percent:55,isolated:true});
  assert.ok(a[point(84,80)]>22);
  assert.equal(a[point(83,80)],a[point(82,80)]);
  assert.equal(a[point(96,80)],22);
  assert.ok(a[point(94,80)]<a[point(90,80)]);
});

test('drawing copy excludes a second background colour where it meets the subject',()=>{
  const data=new Uint8ClampedArray(200*200*4);
  for(let y=0;y<200;y++)for(let x=0;x<200;x++){
    const colour=Math.hypot(x-100,y-100)<14?[170,86,180]:
      (y<101&&x>=100?[31,127,153]:[10,78,107]);
    data.set([...colour,255],4*(y*200+x));
  }
  const original=data.slice();
  assert.ok(reader.editDrawing(data,200,200,{mode:'relight',isolated:true,x:50,y:50,radius:11,percent:45})>0);
  for(let i=0;i<data.length;i+=4)if(original[i]!==170)assert.equal(data[i],original[i]);
});

test('a delegated visual goal permits different model choices without naming a symptom or an operation',()=>{
  const img={naturalWidth:960,naturalHeight:540};
  const goal='这张参考图放进商店后第一眼没记忆点，保留配色和布局，你自己判断，直接改一版。';
  const capability=reader.drawingCapability(img,goal);
  const report={surface:'image',message:goal,capability,names:['活动页'],diagnostic:true,last:{constraints:[]}};
  for(const name of ['tone','clarity','relight'])assert.match(reader.buildRatingQuestion(report),new RegExp(name));
  const choose=(next,edit,canEdit=true)=>reader.readRating(JSON.stringify({works:[{
    canEdit,diagnosis:'奖励高光和背景混在一起',check:'缩小仍能分辨奖励',next,edit
  }]}),report).items[0].edit;
  assert.equal(choose('拉开明暗对比',{tool:'tone',percent:30}).mode,'tone');
  assert.equal(choose('增强材质层次',{tool:'clarity',percent:35}).mode,'clarity');
  const point={tool:'relight',x1000:420,y1000:570,radius:7,percent:50};
  assert.equal(choose('局部提亮奖励高光',point).x,42);
  assert.ok(!choose('局部提亮奖励高光',{...point,y1000:987}));
  assert.ok(!choose('拉开明暗对比',{...point,tool:'tone'}));
  assert.ok(!choose('局部提亮奖励高光',point,false));
  assert.ok(!choose('重新画一份',{tool:'image_generate'}));
  for(const limit of ['只是举例，先别做。','不上传。','先给建议。','保持背景不变。','先等我确认。'])
    assert.equal(reader.drawingCapability(img,goal+limit),null,limit);
});

test('a protected interval filters the actual affected frames without prescribing the next adjustment',()=>{
  const report={editor:true,surface:'video',diagnostic:true,videoSamples:12,names:['测试作品'],last:{surface:'video'},
    message:'这版特效起手保留，后面右上角太亮，你自己想办法优化。',capability:{kind:'effect',frames:39,dynamics:true,fps:24,protectedThrough:13}};
  const prompt=reader.buildRatingQuestion(report);
  assert.match(prompt,/pulse/);
  assert.doesNotMatch(prompt,/只能用 tail/);
  const result=radius=>reader.readRating(JSON.stringify({works:[{canEdit:true,diagnosis:'#6右上亮部抢眼。',check:'起手不变，右上不抢主体。',
    next:'右上区域减弱亮度。',edit:{tool:'pulse',zone:'右上',sample:6,radius,percent:-25}}]}),report).items[0];
  // Sample 6 centres on zero-based 17. A radius of four reaches protected frame 13.
  assert.equal(result(3).edit.frame,17);
  assert.equal(result(4).edit,null);
});

test('an ineffective tonal pass cannot be relabelled as a new solution, and explicit new instructions still win',()=>{
  const report={editor:true,surface:'video',diagnostic:true,videoSamples:12,names:['测试作品'],last:{surface:'video'},
    message:'这版特效上次只提亮还是没劲，你自己想办法优化。',capability:{kind:'effect',frames:39,dynamics:true,fps:24}};
  const work={canEdit:true,diagnosis:'#7亮部没有层次。',check:'末段变暗。',next:'整层收尾逐渐压暗。',edit:{tool:'tail',sample:7,percent:35}};
  const read=r=>reader.readRating(JSON.stringify({works:[work]}),r).items[0];
  assert.equal(read(report).edit,null);
  const next={...report,last:{...report.last,revisions:[{label:'改变亮度峰值',mode:'pulse',rejected:true}]},message:'这版特效你自己想办法优化。'};
  assert.match(reader.buildRatingQuestion(next),/用户反馈无可见改善/);
  assert.equal(read(next).canEdit,false);
  assert.equal(read({...next,message:'这版特效我想让尾部再压暗一点，你自己想办法优化。'}).edit.mode,'tail');
});
