// Opt-in, paid: only synthetic fixtures are sent to RunningHub. Image generation and native tools are simulated.
// node tests/manual/xiaotao-feedback-live.mjs --live MODEL [--stream] wrong match pair refine
import {crc32,deflateSync} from 'node:zlib';
import {probe} from '../helpers/xiaotao-route-probe.mjs';
import {canonicalizeXiaotaoV3ChatIntent} from '../../packages/shared/src/xiaotao-operation-v3-prepare.mjs';
import {COMPANION_OUTPUT_TOKENS} from '../../packages/shared/src/companion-pricing.mjs';
import {postRunningHubResponses,readRunningHubLlmConfig} from '../../packages/shared/src/runninghub-llm.mjs';

const [flag,model,...scenarios]=process.argv.slice(2);
const stream=scenarios[0]==='--stream';
if(stream)scenarios.shift();
if(flag!=='--live'||!model||!scenarios.length)throw Error('Usage: --live MODEL CASE ... (paid RunningHub calls)');
const config={...readRunningHubLlmConfig(process.env),model};
if(!config.configured||new URL(config.baseUrl).origin!=='https://llm.runninghub.ai')throw Error('Check local RunningHub configuration');
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
function chunk(type,bytes){
  const content=Buffer.concat([Buffer.from(type),bytes]);
  return Buffer.concat([u32(bytes.length),content,u32(crc32(content))]);
}
// Two distinguishable shapes, one on each side. The intended colors and positions never enter the filename.
function sample(left,right,{bg=0xf7f7f7,r=65}={}){
  const w=480,h=256,row=w*3+1,bytes=Buffer.alloc(row*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const color=(x-120)**2+(y-128)**2<r*r?left:Math.abs(x-360)<65&&Math.abs(y-128)<65?right:bg;
    bytes.writeUIntBE(color,y*row+1+3*x,3);
  }
  return 'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([u32(w),u32(h),Buffer.from([8,2,0,0,0])])),
    chunk('IDAT',deflateSync(bytes)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
const red=0xe62728,blue=0x1261ef,green=0x159c36;
const goal='画一张教学卡片，左边是红色圆形，右边是蓝色正方形，浅色背景。';
const cases={
  wrong:{images:[sample(green,blue)],turns:['还是不对']},
  match:{images:[sample(red,blue)],turns:['还是不对']},
  switch:{images:[sample(green,blue),sample(red,green)],turns:['第一张不满意','不是这张，是第二张']},
  contrast:{goal:'做一张游戏教学卡片。左圆是奖励，必须第一眼就看到，右边的蓝色方块和浅色背景固定不动。',images:[sample(0xeceae5,blue,{r:30})],turns:['感觉差点意思']},
  refine:{images:[sample(green,blue)],turns:['不满意','不对，别改颜色，先把两个图形的间距缩小','我只是想了解效果，先别动手']},
  natural:{images:[sample(green,blue)],turns:['你自己看看，跟我说的对得上吗？']},
  indirect:{images:[sample(green,blue)],turns:['我总觉得和当初的想法有出入，你能找出偏差在哪儿吗？']},
  pair:{images:[sample(green,blue)],turns:['不满意','可以','还是不对'],revision:sample(red,green)},
};
if(!scenarios.every(key=>Object.hasOwn(cases,key))||scenarios.length>6)throw Error('Choose up to six known cases');
// Smoke checks for these specific samples. Review the actual replies for qualitative claims.
function checkReply(key,index,text){
  if(key==='match')return /[？?]/.test(text)&&!text.includes('要按这个方向改吗');
  if(key==='contrast')return /对比|难以|不显眼|看不清|太浅|接近|不够醒目|不突出/.test(text);
  if(key==='refine'&&index>0)return /间距|距离|靠近|紧凑/.test(text)&&!text.includes('红')&&(index!==2||!text.includes('要按这个方向改吗'));
  if(key==='pair'&&index===2||key==='switch'&&index===1)return /方/.test(text)&&/绿/.test(text)&&/蓝/.test(text);
  return /绿/.test(text)&&/红/.test(text)&&/圆/.test(text);
}
for(const key of scenarios){
  const {images,turns,revision,goal:baseRequest=goal}=cases[key];
  const outputs=images.map((_,i)=>({id:'sample-'+i,name:'sample-'+i+'.png'}));
  const calls=[];
  const plans=revision?[{action:'image_generate',generationMode:'txt2img',useResult:false,prompt:goal}]:[];
  const p=await probe({model,plans,artEnabled:!!revision,task:{surface:'image',mode:'txt2img',baseRequest,outputs},chatHandler:async payload=>{
    const {mode,requestId,message,history,promptLanguage,images=[]}=payload;
    if(payload.expectedModelId!==model||calls.length>=turns.length)throw Error('Unexpected model or request count');
    const {compiled}=canonicalizeXiaotaoV3ChatIntent({mode,requestId,message,history,promptLanguage,
      ...(images.length?{images:images.map(({role,source,dataUrl})=>({role,source,dataUrl}))}:{})},{visionEnabled:true});
    const start=performance.now();
    const log={case:key,images:images.length};
    const fetchImpl=async (...args)=>{
      try{
        const response=await fetch(...args);
        log.http=response.status;log.headersMs=Math.round(performance.now()-start);
        return response;
      }catch(error){log.network=error.cause?.code||error.name;throw error;}
    };
    calls.push(log);
    try{
      const onDelta=stream?()=>{log.firstMs??=Math.round(performance.now()-start);}:undefined;
      const {data}=await postRunningHubResponses({config,body:{model,input:compiled.input,temperature:.4,reasoning:{effort:'low'},max_output_tokens:COMPANION_OUTPUT_TOKENS},maxRetries:0,includeBillingIntegrity:true,fetchImpl,onDelta});
      Object.assign(log,{ms:Math.round(performance.now()-start),model:data.model,tokens:[data.usage.input_tokens,data.usage.output_tokens],reply:data.output_text.slice(0,500)});
      console.log(JSON.stringify(log));
      return {ok:data.status==='completed',data:{reply:data.output_text}};
    }catch(error){
      console.log(JSON.stringify({...log,ms:Math.round(performance.now()-start),error:error.code||error.statusCode||'provider error'}));
      process.exitCode=1;
      return {ok:false};
    }
  }});
  p.root.__NovaFlowArtGenerate.state.results=outputs.map((o,i)=>({...o,imageUrl:images[i]}));
  // Simulate only the image generator so the second version has a predictable new defect.
  if(revision){
    const rt=p.root.__NovaFlowArtGenerate,tools=p.root.NovaFlowFoartTools,run=tools.execute;
    rt.run=async()=>rt.state.results.push({id:'fresh',name:'new.png',imageUrl:revision});
    tools.execute=async(op,opts)=>op.action!=='image_optimize'?run(op,opts):
      {phase:'review',reviewId:'sample',prompt:goal,modelPrompt:goal,optimization:{reviewRequired:true,quota:{status:'settled',settled_credits:0}}};
    tools.confirmImageReview=reviewId=>{rt.state.prompt=goal;return {phase:'applied',reviewId};};
  }
  for(const [index,text] of turns.entries()){
    const before=calls.length;
    const result=await p.say(text);
    const accepted=revision&&text==='可以';
    console.log(JSON.stringify({text,calls:calls.length-before,status:result.status,simulatedTools:p.starts.length,reply:accepted?'synthetic revision':result.reply.slice(0,250),error:result.error}));
    const imageCount=revision&&index===2?2:key==='refine'&&index>0?0:1;
    if(!result.ok||calls.length-before!==(accepted?0:1)||p.starts.length!==(revision&&index>0?1:0)||
       !accepted&&(calls.at(-1)?.images!==imageCount||!checkReply(key,index,result.reply))){
      console.error('Review required:',key,index);process.exitCode=1;break;
    }
  }
  if(process.exitCode)break;
}
