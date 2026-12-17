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
