// GENERATED COPY - source: packages/shared/src/xiaotao-video-framework-v3.mjs
// Server-owned H3 draft contract with optional opening/closing images.
// Each request receives an isolated H3 factory.
import {createHash} from 'node:crypto';
import {restoreChineseTerms} from './h3-chinese-terms.mjs';
import {createH3Format,createH3Workflow} from './xiaotao-h3-factory-v3.mjs';
import {companionInput} from './companion-chat.mjs';

const FIELDS=new Set(['mode','requestId','h3Mode','durationSeconds','prompt','requirements','references','images']);
const REF_FIELDS=new Set(['key','kind','sourceId']);
const MODES=new Set(['text_video','image_video','first_last','multi_reference']);
const KINDS=new Set(['image','video','audio']);
const invalid=()=>{throw Object.assign(new Error('video-intent-unsupported'),{code:'video-intent-unsupported',statusCode:400});};
const invalidBecause=reason=>{throw Object.assign(new Error(String(reason||'video-intent-unsupported').slice(0,200)),{code:'video-intent-unsupported',statusCode:400});};
const plain=x=>x && typeof x==='object' && !Array.isArray(x);
const digest=x=>createHash('sha256').update(JSON.stringify(x),'utf8').digest('hex');

export function createServerOwnedH3Intent({workflow}={}) {
  if(!workflow || typeof workflow.prepareRequest!=='function' || typeof workflow.toModelReferences!=='function' || typeof workflow.validateAndRestore!=='function')
    throw new TypeError('trusted H3 workflow is required');
  function canonicalize(raw,{visionEnabled=false}={}) {
    if(!plain(raw)||Object.keys(raw).some(k=>!FIELDS.has(k))||raw.mode!=='video-rewrite'||
      typeof raw.requestId!=='string'||!/^[A-Za-z0-9_-]{8,128}$/.test(raw.requestId)||!MODES.has(raw.h3Mode)||
      typeof raw.durationSeconds!=='number'||!Number.isFinite(raw.durationSeconds)||raw.durationSeconds<1||raw.durationSeconds>30||
      typeof raw.prompt!=='string'||!raw.prompt.trim()||raw.prompt.length>1500||
      (raw.requirements!==undefined&&(typeof raw.requirements!=='string'||raw.requirements.length>1000))||
      !Array.isArray(raw.references)||raw.references.length>15) invalid();
    // Reference slots are text bindings only: this prototype accepts no image,
    // audio, video bytes or URLs and must not claim to have analysed media.
    const refs=raw.references.map(ref=>{
      if(!plain(ref)||Object.keys(ref).some(k=>!REF_FIELDS.has(k))||
        typeof ref.key!=='string'||!ref.key||ref.key.length>80||!KINDS.has(ref.kind)||
        typeof ref.sourceId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(ref.sourceId))invalid();
      return {key:ref.key,kind:ref.kind,sourceId:ref.sourceId};
    });
    const prompt=raw.prompt.trim(),requirements=(raw.requirements||'').trim();
    if(/data:(?:image|audio|video)\//i.test(prompt+' '+requirements))invalid();
    let images,validatedImages;
    if(Object.hasOwn(raw,'images')){
      const frames=raw.h3Mode==='first_last'?['first_frame','last_frame']:raw.h3Mode==='image_video'?['first_frame']:null;
      if(visionEnabled!==true||!frames||!Array.isArray(raw.images)||raw.images.length!==frames.length||refs.filter(ref=>ref.kind==='image').length!==frames.length)invalid();
      images=frames.map(key=>{
        const slots=refs.filter(ref=>ref.key===key&&ref.kind==='image');
        const input=raw.images.filter(image=>plain(image)&&image.key===key);
        if(slots.length!==1||input.length!==1||Object.keys(input[0]).some(k=>!['key','dataUrl'].includes(k))||typeof input[0].dataUrl!=='string')invalid();
        return {key,dataUrl:input[0].dataUrl};
      });
      // Reuse the established image byte/MIME/20 MiB validation; the resulting
      // image parts, not caller-supplied metadata, are sent to the provider.
      try {validatedImages=companionInput({mode:'chat',requestId:raw.requestId,message:'Validate H3 reference images.',promptLanguage:'en',images:images.map(image=>({role:'reference',dataUrl:image.dataUrl}))});}
      catch {invalid();}
      if(validatedImages.imageCount!==images.length||validatedImages.textOnly!==false)invalid();
    }
    const intent={mode:'video-rewrite',requestId:raw.requestId,h3Mode:raw.h3Mode,durationSeconds:raw.durationSeconds,prompt,requirements,references:refs,...(images?{images}:{})};
    const current={modelId:workflow.MINIMAX_H3_MODEL_ID,mode:intent.h3Mode,durationSeconds:intent.durationSeconds,
      prompt:intent.prompt,requirements:intent.requirements,resources:intent.references,contentPolicy:{}};
    let prepared;
    try {prepared=workflow.prepareRequest(current);} catch {invalid();}
    // Source is untrusted user input, so do not put it inside system text.
    const suffix='Source prompt:\n'+prepared.prompt;
    if(!prepared.requirements.endsWith(suffix))invalid();
    const systemText=prepared.requirements.slice(0,-suffix.length).trim()+
      '\nFor character acting, reason silently from the requested purpose, the physical and social setting and the specific character. Identify the current activity, the trigger for moving and which parts are free to respond. Give the action a motive the viewer can see. Express temperament through the chosen gesture, effort, asymmetry and timing. A reserved character might suppress a reaction where an outgoing one follows through. Match the available space, footing, props, relationships and anatomy. Keep the requested task, identity, framing and explicit limits above any examples. Never assume a dance from clothing or background music. When the brief is sparse, preserve the original situation and avoid inventing props or bystanders. Apply this only where a character is present.'+(images?
      (images.length===2?'\nThe first supplied image is the first frame and the second is the last frame. Preserve their distinct roles.':'\nThe supplied image is the opening frame.')+' Describe only visible details; do not claim to hear audio. Check the silhouette, gaze, joints and actual contact points before choosing motion. Do not mistake eyelids, facial markings or shadows for accessories. Omit uncertain costume details. Infer attitude from posture and expression unless the user specifies it. Express that attitude through timing and a visible gesture.' :
      '\nReference labels identify slots only; no reference media has been analysed. Never invent unseen visual or audio facts.');
    let additional;
    try {additional=workflow.toModelReferences(requirements,prepared.protocol.references);} catch {invalid();}
    // Live 2.0.370, DeepSeek: 3 of 7 drafts came back with Chinese prose in modelPrompt and were rejected, twice in a row
    // on one request. The schema's field notes alone did not hold it; the contract is now the last thing the model reads.
    const LANGUAGE_CONTRACT='Output contract: modelPrompt is written entirely in ENGLISH prose, even though the source prompt and requirements are Chinese; only literal dialogue, quoted on-screen text and proper names keep their original wording. displayPrompt is the faithful Simplified Chinese translation of modelPrompt. Use quotation marks only for spoken lines and on-screen text, never for emphasis.';
    // 动作再大一点 came back as the same motions with 猛/深/大幅 added: say next to the words what a resize is.
    const resize=/(?:动作|幅度|动静)?(?:再|更|要)?(?:大|夸张|激烈)(?:一点|一些|点|些)|幅度(?:再|更)?大|更夸张|bigger|larger/i.test(additional)?'\nBigger means only the targeted action becomes a larger movement of the body: the arms reach overhead or fully out, a dip becomes a deep squat, a heel lift becomes a hop or jump, the lean and twist go further and the face is bigger. A stronger adverb on the same motion (猛, 深, 大幅) is not bigger.'
      :/(?:动作|幅度)?(?:再|更|要)?(?:小|收敛|轻)(?:一点|一些|点|些)|幅度(?:再|更)?小|smaller|subtler/i.test(additional)?'\nSmaller means only the targeted action becomes a smaller movement of the body: the arms stay near the body, a squat becomes a dip, a jump becomes a heel lift, the face is quieter.':'';
    // Live 602: the paddle and the water went opposite ways because nothing said which way the boat heads. Any travel, push, throw or flow
    // gets its directions said next to the words, in frame terms.
    const row=DIRECTED_MOTION.test(prepared.prompt+'\n'+additional)?'\n\nDirections: look at the picture and write in both prompts, in frame terms (向左 / 向右 / 向上 / 向下), which way each moving thing heads, which way its action pushes (a stroke, kick or step drives the opposite way), and which way the water, dust, hair, cloth, smoke or bubbles react; all of them agree.':'';
    const userText='Source prompt:\n'+prepared.prompt+(additional?'\n\nUser requirements (apply them to the source prompt as a visible change; never return the source plan unchanged; a complaint about the last result, such as the water has no waves or is static, asks for its opposite):\n'+additional+resize:'')+row+performanceDirection(prepared.prompt,additional,intent.durationSeconds,!!images,intent.h3Mode)+'\n\n'+LANGUAGE_CONTRACT;
    const imageParts=images?validatedImages.input.at(-1).content.filter(part=>part.type==='input_image'):[];
    const userContent=[{type:'input_text',text:userText},...(images?[
      {type:'input_text',text:'First frame image:'},imageParts[0],...(imageParts[1]?[{type:'input_text',text:'Last frame image:'},imageParts[1]]:[])
    ]:[])];
    const compiled={input:[{role:'system',content:[{type:'input_text',text:systemText}]},
      {role:'user',content:userContent}],imageCount:images?images.length:0,textOnly:!images,systemText,userText,
      // A draft is written twice (English and Chinese); 1200 tokens cut wordier models off and it failed its checks.
      outputTokens:3000};
    const intentHash=digest({schema:images?'nf.xiaotao.operation.video-h3-vision.v1':'nf.xiaotao.operation.video-h3-text.v1',intent});
    return {intent,compiled,intentHash,validation:{context:prepared.context,current}};
  }
  function validateResult(text, rawIntent, expectedIntentHash) {
    if(typeof text!=='string'||!text.trim()||text.length>12000||typeof expectedIntentHash!=='string'||!/^[a-f0-9]{64}$/.test(expectedIntentHash))invalid();
    // Reconstruct from the signed request; never trust a client-supplied
    // validation context. The caller must verify the ticket before passing
    // its expected hash here. A live editor must independently check staleness
    // and obtain user confirmation before applying the returned draft.
    const trusted=canonicalize(rawIntent,{visionEnabled:true});if(trusted.intentHash!==expectedIntentHash)invalid();
    // Some providers wrap an otherwise valid response in one Markdown JSON
    // fence. Unwrap only a complete, standalone fence; never extract JSON from
    // surrounding prose or relax the H3 schema and semantic validation.
    const fence=text.trim().match(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i);
    const content=fence?fence[1]:text;
    let pair;try{pair=JSON.parse(content);}catch{invalidBecause('模型输出不是完整的 JSON');}
    if(!plain(pair)||!Object.hasOwn(pair,'modelPrompt')||!Object.hasOwn(pair,'displayPrompt')||
      Object.keys(pair).some(key=>!['modelPrompt','displayPrompt','editPolicy'].includes(key)))invalid();
    // Field names, media labels and shot marks are English in both halves; the language is read from the prose between them.
    const prose=value=>JSON.stringify(value).replace(/[a-z]+(?:_[a-z]+)+|<[^<>\n]{1,24}>|\[Shot \d+\]|\bAt [\d:.]+|N\/A|\\n/g,' ');
    const han=value=>(prose(value).match(/[\u3400-\u9fff]/g)||[]).length,latin=value=>(prose(value).match(/[A-Za-z]/g)||[]).length;
    const swapped=han(pair.modelPrompt)>latin(pair.modelPrompt)&&latin(pair.displayPrompt)>han(pair.displayPrompt)*4;
    const answer=swapped?JSON.stringify({...pair,modelPrompt:pair.displayPrompt,displayPrompt:pair.modelPrompt}):content;
    try {return workflow.validateAndRestore({text:answer,context:trusted.validation.context,current:trusted.validation.current});} catch(error) {invalidBecause(error?.message);}
  }
  return Object.freeze({canonicalize,validateResult});
}

export function canonicalizeXiaotaoV3VideoIntent(raw,options) {
  return createServerOwnedH3Intent({workflow:createH3Workflow()}).canonicalize(raw,options);
}

export function inspectXiaotaoV3VideoReply({intent,intentHash,reply}={}) {
  const adapter=createServerOwnedH3Intent({workflow:createH3Workflow()});
  const result=adapter.validateResult(reply,intent,intentHash);
  const display=String(result?.text||'').trim(),model=String(result?.modelText||'').trim();
  if(!display||!model||display.length>12000||model.length>12000)invalid();
  // Names and style words may stay Chinese in the English text; mostly Chinese prose fails.
  const prose=model.replace(/<d>[\s\S]*?<\/d>|"([^"\n]*)"|“([^”\n]*)”/g,''),han=(prose.match(/[\u3400-\u9fff]/g)||[]).length;
  if(han>8&&(prose.match(/[A-Za-z]{2,}/g)||[]).join('').length<han*2)invalidBecause('英文稿里还有大段中文');
  // Live 2.0.583, DeepSeek: "水面持续波浪" came back with no water at all, and "水面现在是静态的" as "flat still water".
  // Asked water motion must be in the draft as moving water; the retry is told why.
  if(/波浪|浪花|海浪|水浪|起伏的水|水面|水流|流水|\bwaves?\b/i.test(intent.prompt+'\n'+(intent.requirements||''))&&/波浪|浪|起伏|流动|流淌|荡漾|翻滚|涌|\bwaves?\b|ripple|swell|surf/i.test(intent.prompt+'\n'+(intent.requirements||''))&&
    (!/\bwaves?\b|ripple|swell|crest|trough|surf|\bcurrent\b|\bflow/i.test(model)||/\b(?:still|static|flat|calm|motionless|unmoving|placid)\b[^.]{0,30}\b(?:water|surface|sea|lake|pond|cream|juice)\b/i.test(model)))
    invalidBecause('用户要求的水面动态没有写进去：水面要从头到尾持续翻滚起伏，写出波浪方向，船和漂浮物随浪起伏，不能写成静止或平坦的水面');
  // Live 2.0.591: a revision of a prompt that had music came back with 背景音乐 无 though nobody asked for silence.
  const hadMusic=/【背景音乐】\s*\n?\s*(?!无|N\/A)[^\s【]/.test(intent.prompt||'')||/non_diegetic_music\s*:\s*(?!N\/A|none|无)\S/i.test(intent.prompt||'');
  if(hadMusic&&!/安静|静音|无声|没声音|不要声音|无音乐|没有音乐|不要音乐|去掉音乐|无配乐|不要配乐|去掉配乐|不要背景音乐|去掉背景音乐|\bsilen|no music/i.test(intent.prompt+'\n'+(intent.requirements||''))&&
    /^\s*non_diegetic_music\s*:\s*(?:N\/A|none|无)?\s*$/im.test(model))
    invalidBecause('背景音乐被写成了无：用户没有要求安静，要按画面写合适的背景音乐（乐器、速度、节奏随动作起伏）');
  // Live 2.0.602: 「右边的划船」 came back as hugging the candy cane and rocking; an action the user names is in the draft.
  // Live 2.0.605: these two checks sent back all four drafts and the raw brief went out (camera moved, brows drawn). They ask
  // once: a retry, which carries 上一稿被退回的原因, is not held to them, so a written draft always comes back.
  const asked=/上一稿被退回的原因/.test(intent.prompt||'')?'':(/【画面与动作】|integrated_multimodal_description/.test(intent.prompt||'')?'':intent.prompt||'')+'\n'+(intent.requirements||'');
  const lost=(asked.match(/划船|划桨|划水|吹着|吹气|吹泡泡|一直吹|跳舞|跳跃|挥手|鼓掌|点头|摇头|鞠躬|转身|转圈|眨眼|拍手|踢腿|游泳|奔跑|喝水|吃东西|弹琴|唱歌|飞起|飞翔/g)||[])
    .filter((word,i,all)=>all.indexOf(word)===i&&!display.includes(word.slice(0,1))&&!new RegExp('(?:不要|不需要|不用|不再|别再?|去掉|停止|停下|取消)[^，。；,;\\n]{0,4}'+word).test(asked));
  if(DIRECTED_MOTION.test(asked)&&!/[向往朝从]\S{0,3}[左右上下]|[左右]侧?(?:前进|流|划|飘|飞|跑|冲|吹)/.test(display.split('【环境声音】')[0]))invalidBecause('动作没有写方向：按画面写清朝哪边前进或用力（向左、向右、向上、向下），水、尘土、头发、衣服、烟或泡泡的反应和动作方向一致');
  // Live 2.0.606: a raft on a purple sea, and the water was never given any motion of its own: it stood still.
  if(asked&&/\b(?:water|sea|ocean|river|lake|pond|smoke|fire|flames?|clouds?|steam|mist)\b/i.test(model)&&!/\b(?:water|sea|ocean|river|lake|pond|surface|smoke|fire|flames?|clouds?|steam|mist)\b[^.]{0,50}\b(?:ripple|wave|flow|swirl|drift|flicker|roll|rise|rising|swell|lap|churn|billow|curl|sway|undulat|surg|heav|bob)\w*|\b(?:ripple|wave|flow|swirl|drift|flicker|roll|swell|lap|churn|billow|curl|sway|undulat|surg|heav|bob)\w*[^.]{0,30}\b(?:water|sea|ocean|river|lake|pond|surface|smoke|fire|flames?|clouds?|steam|mist)\b/i.test(model))
    invalidBecause('画面里的水、烟、火或云没有写怎么动：按图写出它们自己持续的动作，从开头到结尾一直在动');
  // Live 2.0.611: 「不需要气泡」 was written as "不冒出任何气泡" with the blowing kept, and H3 drew bubbles. What the user
  // removes is not named in the draft at all.
  const removed=[...String(asked).matchAll(/(?:不要|不需要|不用|去掉|去除|删掉|别再?|取消)(?:再)?([^，。；,;！!？?\n]{1,16})/g)].map(m=>m[1].split('的').at(-1).replace(/^(?:有|出现|吹出|冒出|飘出|显示|让|吹)/,'').replace(/(?:吹|冒|飘|喷|出|来|了|吧|啦|呢|现|起|飞)+$/,'')).filter(word=>word.length>=2&&word.length<=4&&/^[一-鿿]+$/.test(word)&&!/动作|镜头|背景|改变|变化|移动|那么|太|这么/.test(word));
  const named=removed.filter((word,i,all)=>all.indexOf(word)===i&&display.split('【环境声音】')[0].includes(word));
  if(named.length)invalidBecause('用户要去掉的东西又写进了提示词：'+named.join('、')+'。一个字都不要提（也不要写“没有/不冒出”），连同产生它的动作一起换成不会产生它的动作');
  if(lost.length)invalidBecause('用户点名的动作没有写进去：'+lost.join('、')+'，每个点名的动作都要在画面里做出来');
  // The editor retries a rejected draft with the reason attached. Review the actual
  // English action track once, before paying for a video. Music cannot supply a missing pose.
  if(asked && intent.h3Mode!=='multi_reference' && !/【画面与动作】|integrated_multimodal_description|【镜头\s*\d+】/.test(intent.prompt)) {
    const issue=firstTakeIssue(asked,model,display);
    if(issue)invalidBecause(issue);
  }
  const held=holdFraming(intent,model,display);
  return {displayPrompt:held.display,modelPrompt:restoreChineseTerms(held.model,intent.prompt+'\n'+(intent.requirements||'')),h3Mode:intent.h3Mode,durationSeconds:intent.durationSeconds,textOnly:!Array.isArray(intent.images)};
}

// Live 2.0.589 (灵猴 a1.png on a plain blue): with a locked camera the writer wrote only "The camera holds a static shot", the video
// darkened the blue from the second frame and pushed in; "镜头推近了" was even read as a camera request. The sentence that holds
// (local A/B, same seeds) names the backdrop colour with its hex value and says it stays from the first frame to the last, and
// keeps the subject's size and place, in positive words only (no vignette / never darker made the video model do exactly that).
// The writer is asked for it; here it is made sure of, so it does not depend on the model remembering it.
// Something that travels, pushes, throws or flows: its directions are written in frame terms and agree (live 602 rowing).
function requestedBeats(text) {
  // An ordinal targets an edit. In "8拍太少，得12拍" the last requested total wins.
  const digits='零一二三四五六七八九';
  const counts=/(\d{1,2}|[一二三]?十[一二三四五六七八九]?|[一二三四五六七八九])\s*个?\s*(?:拍(?!摄)|节拍|[- ]?beats?\b|[- ]?counts?\b)/gi;
  let total;
  for(const match of text.matchAll(counts)) {
    const before=text.slice(0,match.index).trimEnd();
    if(/(?:第|第[一二三四五六七八九十\d]+\s*[-–到至、]|不要|不用|别用|取消|去掉|[\d一二三四五六七八九十])$/.test(before))continue;
    const after=text.slice(match.index+match[0].length);
    if(/^\s*(?:太少|太多|不够|过多|过少)/.test(after))continue;
    const token=match[1];
    if(token.includes('十')) {
      const [tens,ones]=token.split('十');
      total=(tens?digits.indexOf(tens):1)*10+(ones?digits.indexOf(ones):0);
    } else total=Number(token)||digits.indexOf(token);
  }
  return total;
}

function groovePhrasing({constrained,hiphop,hasFrames,fixedFace,refine}) {
  const cues=[
    'Build a single musical phrase with an uneven distribution of effort. Let an easy pickup gather momentum into one decisive accent. Briefly catch the leading part on the beat while a loose detail continues. Release along a different arc with a smaller offbeat answer. Avoid repeating the whole move in mirror image unless explicitly requested.',
    'Keep the pulse legible in silhouette. Give the strongest change of direction a matching musical accent if music is requested. Respect named moves, tempo, repetitions, silence and timing.'
  ];
  if (!constrained) {
    cues.push(hiphop
      ? 'For a free-standing hip-hop move, twist the shoulders against the hips into a clear asymmetric pose. Keep the support planted. Let the response be an isolation, such as a single shoulder tick, rather than another full-body dip.'
      : 'Choose the rhythm from the character. A confident subject listening casually might lean into a sideways shoulder roll and stop it with a small chin accent. A cautious one might conceal the pulse in a quieter gesture. Use only the response that fits.');
  }
  if (hasFrames && !fixedFace) cues.push('Let the original expression anticipate that one accent and relax after it. Keep the same eyeline unless a real target draws attention. Choose one visible flexible feature for follow-through.');
  if (refine) cues.push('Keep the recognizable signature move from the existing direction. Sharpen its arrival, shorten the secondary response and preserve the rest of the staging. State the actual physical sequence directly.');
  return cues.join(' ');
}

function firstTakeIssue(brief,model,display) {
  const action=model.split(/overall_soundscape\s*:/i)[0].split(/integrated_multimodal_description\s*:/i).at(-1);
  const visible=display.split('【环境声音】')[0];
  if(/\b(?:shoulders?|arms?|hands?|knees?|feet)\s+(?:nod(?:s|ding|ded)?\b|(?:rise|lift|drop)\w* in a (?:\w+ ){0,2}nod\b)/i.test(action)
    || /(?:肩膀|双肩|手臂|膝盖)(?:轻轻|克制|缓慢|微微|快速|地)*点头/.test(visible))
    return '点头的发力部位写错了。按角色实际结构写动作，头部才做点头，肩只能跟随抬落或转动。保留原意和幅度，对齐中英文。';
  if(/只(?:许|让|做|动|要|能|改|眨|点)|仅|静止|不动|轻微|安静|克制|表情不变|面无表情|不要|别再|图标|按钮|粒子|特效|\b(?:only|still|subtle|quiet|no|without|icon|effect)\b/i.test(brief))return '';
  const facial=/\b(?:eyes?|lids?|eyelids?|brows?|eyebrows?|gaze|glanc\w*|blink\w*|grin\w*|smil\w*|smirk\w*|squint\w*|frown\w*|mouth|lips?|expression)\b/i.test(action);
  if(!facial && /眼神|眼睛|眨眼|挑眉|皱眉|微笑|表情变化|\b(?:facial expression|eye contact|smile|frown)\b/i.test(brief))
    return '画面动作遗漏了指定的表情表演。保留原动作和节奏，在中英文画面段写出指定部位何时如何变化。';
  const musical=/律动|听(?:着|到)?(?:音乐|歌)|\b(?:groov\w*|listening to (?:the )?music)\b/i.test(brief);
  const expressive=musical || /跟着节奏|随节拍|跳舞|斗舞|庆祝|欢呼|吓一跳|\b(?:dancing|celebrat\w*|cheering|startled)\b/i.test(brief);
  if(!expressive || !/\b(?:head|chin|shoulders?|arms?|hands?|wings?|torso|hips?|knees?|feet)\b/i.test(action))return '';
  // A head tilt over a sway can be the entire performance in a close-up or a
  // constrained pose. In an open brief with free limbs, check the main path too.
  if(musical && /点头|摇摆|侧倾|耸肩|轻轻|固定动作|动作不变|\b(?:nod\w*|sway\w*|gently)\b/i.test(brief))return '';
  const openGroove=musical && !/坐|躺|捧|抱|端着|特写|背对|双手.{0,4}(?:拿|提)|seated|holding|close.up/i.test(brief);
  const simpleRock=/\b(?:sway|tilt|dip|bob|nod|lean|roll)\w*\b/i.test(action);
  const path=/\b(?:across|past|toward\w*|over|under|behind|against|inward|outward|sweep\w*|swing\w*|pivot\w*|twist\w*|tuck\w*|flick\w*|tap\w*|curl\w*)\b/i;
  const gesture=action.split(/[.,;]/).some(part=>/\b(?:wings?|arms?|hands?|shoulders?|chin|feet|foot|heels?|hips?|torso)\b/i.test(part) && path.test(part));
  if(openGroove && simpleRock && /\b(?:wings?|arms?|hands?)\b/i.test(action) &&
    !/\b(?:seated|sitting|prone|holding|carrying|gripping|close.up)\b/i.test(action) && !gesture)
    return '上一稿只靠头肩摆动，轮廓变化太小。根据性格选一个能看清起点和落点的招牌动作。自信外放的角色可用空闲肢体斜扫过身体中线，在胸前定拍，重心侧移，抬颏斜看，沿另一条弧线收回。内敛角色可在肩后藏一下下巴。选符合姿态的一种，服从手持物、幅度和脚下限制。把动作路径和眼神写进中英文画面段。';
  if(facial)return '';
  const contrast=/\b(?:snap|catch|pause|freeze|accelerat|decelerat|sharply|abrupt|sudden|briefly|quick|linger|hesitat|offbeat|off-beat|recoil|rebound|overshoot)\w*|\d+\.\d+\s*(?:s\b|seconds?)/i;
  if(!contrast.test(action.replace(/\b0\.0+\s*(?:s\b|seconds?)/gi,'')))
    return '动作稿缺少能读出性格的反应和快慢对比。保留任务、姿势和限制，用一个具体动作到达有辨识度的关键姿势，短暂停住再放松回位。脸可见时把眼神变化落在这一下，否则用姿态表达。在中英文画面段都写清楚。';
  return '';
}

function firstTakeDirection(seconds) {
  const pacing=seconds<=2
    ? 'In this short shot spend the time on a single clear change of pose and its response. Overlap the recovery with the trailing detail.'
    : 'Connect the poses through changes of support. Vary the time spent entering, holding and leaving the most important pose.';
  return 'For a character brief, silently compare two ways this individual could perform the same request in this setting. Discard the interchangeable version. Select the one whose intent reads with the sound off, at the actual framing. Keep all specified actions, counts and limits. '+pacing+
    ' For H3, translate that choice into a short sequence of physical events in both descriptions. Lead with the distinctive gesture. Show which part moves where relative to another, where it catches, and how the next movement follows. Give the strongest pose room to register. Put a visible facial reaction on that same action when the face permits it. Check the draft before returning it. If swapping the character for one with the opposite temperament would change nothing, revise the gesture or timing. If several independent actions compete, simplify optional details. Output only the selected shot. Skip this acting pass for scenery, objects and effects.';
}

function performanceDirection(source,feedback,seconds,hasFrames,mode) {
  const previous=requestedBeats(source);
  const beats=requestedBeats(feedback)??previous;
  const notes=[];
  const revision=feedback && /【画面与动作】|integrated_multimodal_description|【镜头\s*\d+】/.test(source);
  const brief=source.split(/【环境声音】|【背景音乐】|overall_soundscape:|non_diegetic_music:/i)[0]+'\n'+feedback;
  const idle=/待机|原地轻晃|呼吸循环|\b(?:idle|idling|standby|breathing loop)\b/i.test(brief)
    && !/不要待机|取消待机|待机转|从待机|离开待机|按钮|图标|呼吸灯|粒子特效|\b(?:icon|button|particles|idle to)\b/i.test(brief);
  const groove=/听(?:着|到)?(?:音乐|歌)|律动|跟着节奏|随节拍|\b(?:groov\w*|listening to (?:the )?music|nod\w* to the beat)\b/i.test(brief)
    && !/不要律动|不跟节拍|不听音乐|without music|no groove/i.test(brief);
  const limited=/只(?:许|让|动|眨|做|能|点头|呼吸|摇头)|不(?:要|许|能)?(?:点头|低头|动头)|头(?:部)?(?:保持)?不动|全身静止|完全静止|\b(?:only|motionless|no nodding|head still)\b/i.test(brief);
  if (!idle && !revision && !limited && /挥手|招手|鞠躬|转身|跳跃|起跳|落地|庆祝|街舞|斗舞|打斗|连招|冲刺|\b(?:jumps?|bows?|dancing|celebrates?|sprints?)\b/i.test(brief)) {
    notes.push('Design the performance around the character’s intention. Pick one readable anticipation, a decisive pose and a recovery within the available time. Make the eyes or balance lead, show the support taking weight before it releases, and let a visible loose detail finish last. With multiple actions, use the recovery to prepare the next move. Follow the requested order and avoid adding tricks.');
  }
  const weakActing=/不生动|莫名其妙|没感觉|不自然|没用|没什么用|没效果|僵硬|生硬|机械感|lifeless|robotic|stiff/i.test(feedback);
  const fixedFace=/表情不变|面无表情|固定表情|expressionless|fixed expression/i.test(brief);
  const facialEdit=!fixedFace && /眼神|眼睛|眼皮|目光|表情|更拽|再拽|\b(?:gaze|eyes?|expression|cockier)\b/i.test(feedback);
  const detailEdit=/细节|跟随|惯性|余动|\b(?:details?|follow.through)\b/i.test(feedback);
  const preserveAction=limited || /不改动作|动作不变|保持.{0,6}动作|保留.{0,6}动作|只改|仅改|keep the motion/i.test(feedback);
  const restage=/动作.{0,6}(?:丰富|单一|不合理|重复|无聊|太少|太小)|上下蹲|只会蹲|重做动作|只有点头|重新编舞|repetitive|only squats/i.test(feedback);
  const reviseAction=!preserveAction && (restage || (weakActing && ((!facialEdit && !detailEdit) || /动作莫名其妙|动作不自然|动作生硬|动作僵硬/i.test(feedback))));
  const danceDirection=brief.replace(/(?:不要|不想|取消|别|没有必要|without |no )(?:跳|做)?(?:街舞|嘻哈|斗舞|hip[- ]?hop|street dance)/gi,'')
    .replace(/(?:街舞|嘻哈|斗舞)(?:鸡|风格|服装|造型|音乐|背景|海报)|hip[- ]?hop (?:music|clothes|outfit|poster)/gi,'');
  const hiphop=/街舞|嘻哈|斗舞|hip[- ]?hop|street dance|popping|locking/i.test(danceDirection);
  const constrained=/坐着|坐在|坐姿|躺|趴着|双手.{0,4}(?:捧|拿|端|抱)|双翼.{0,4}(?:捧|拿|端|抱)|手脚不动|\b(?:seated|sitting|lying down|both hands full)\b/i.test(brief);
  const firstTake=!revision && !preserveAction && !/【画面与动作】|integrated_multimodal_description|【镜头\s*\d+】/.test(source);
  if(firstTake && !fixedFace && (idle || hiphop || groove || notes.length || hasFrames || /角色|人物|主角|表演|演员|character|actor/i.test(brief))) {
    notes.push(firstTakeDirection(seconds));
  }
  const musicalRevision=revision && reviseAction && (hiphop || (/律动|听歌|点头|\b(?:groove|nods?)\b/i.test(brief) && /音乐|鼓点|节拍|\b(?:music|beat)\b/i.test(source+' '+feedback)));
  const refine=revision && !preserveAction && !facialEdit && !detailEdit && !restage &&
    /继续优化|再优化|节奏感|轻重|不够卡点|松弛感|重拍|更有律动|syncopation|stronger groove/i.test(feedback) &&
    /律动|滚肩|肩.{0,3}滚|街舞|扫.{0,4}胸|击拍|舞步|跳舞|groove|dance|shoulder roll/i.test(brief);
  if (refine || musicalRevision || (idle && !revision && !preserveAction && (groove || hiphop))) {
    notes.push(groovePhrasing({constrained,hiphop,hasFrames,fixedFace,refine}));
  }
  if ((idle || musicalRevision || hiphop || restage) && !preserveAction) {
    notes.push('Before writing, choose the action by the brief, setting and character. The requested activity and limits take priority. Read what the character is doing, where weight can move, what occupies the hands and who or what could prompt a reaction. Infer temperament from posture and expression, not clothing alone. Make a specific choice of gesture and timing that reveals that temperament. Respect the setting: keep seated or supported figures supported, leave occupied hands busy, and treat a flat key background as an asset plate with no invented scenery or partner. Fit the action to the available space. Do not print the analysis.');
  }
  if ((idle && !revision && !limited) || musicalRevision) {
    if (hasFrames) notes.push('The supplied frame defines appearance. Refer to the subject by role and frame. Skip the inventory of clothing, colours, accessories and facial features. Describe only what moves. Do not introduce eyewear or other new objects.');
    if (groove || hiphop || musicalRevision) {
      if (hiphop && !constrained) {
        notes.push('For an in-place hip-hop groove, let the character own the beat through the upper body. Change the silhouette across the phrase. If standing freely, shift weight sideways over one foot as the opposite shoulder rolls forward. Let the free arm or wing sweep across the chest, then open with a crisp chest hit. Reverse the shoulder angle on the rebound, with a quick heel pivot or wrist flick if allowed. Keep the hips at a steady height. Choose only the moves that suit this character, mood, anatomy and setting. Keep an idle compact, with a visible contrast between a loose swing and a sharp stop. Let one loose detail carry past the stop.');
        if (restage) notes.push('Replace the failed repeated movement completely. Lead the action paragraph with NEW choreography, in order, using physical verbs and clear screen directions. Omit the rejected action from the generated description, even as a negative. Give the most distinctive gesture space to read. The character stays on the same marks.');
      } else {
        if (constrained) notes.push('Keep occupied limbs and existing supports in place throughout. Pick an unoccupied part that is actually free to move and keep the rhythm there.');
        notes.push('For a musical idle choose a characteristic way the subject keeps time. Start with the part that is free to move in this setting. Let a second part answer off the beat, then recover through a different path. Vary the silhouette without leaving the task or the starting marks. Keep the rhythm apparent with the face cropped out. Do not default to vertical bouncing or repeated nods.');
      }
      if (!beats && !/速度|快慢|节奏快|慢速|每秒|次|bpm|tempo|once|twice|第.{0,4}秒|[0-9]\.[0-9]+/i.test(brief)) {
        notes.push('Choose a steady pulse that fits '+seconds+' seconds. Use a pickup, a clear accent and a relaxed release. Give the soundtrack the same pulse. Keep the action concise.');
      }
      if (firstTake && !constrained && !hiphop && !fixedFace) notes.push('Choose the signature pose for this listener from posture and expression. Write its concrete destination against a visible body landmark. A defiant listener might roll one shoulder forward, sweeping a free limb inward across the sternum as the chin angles away. A shy listener might tuck the chin behind one raised shoulder for a moment. Invent the equivalent for this subject. Keep the response in a different joint. Replace alternating lifts, uniform sways or nods unless requested. Keep the original facing angle.');
      if (hasFrames && !fixedFace) notes.push('Include one visible change in the eyes or expression timed to the pulse, then release it. Replace appearance lists with a reference to Picture 1.');
    } else {
      notes.push('Direct a restrained character idle. Use one small readable action led by an articulating joint. Keep the original support contacts and balance. Let one connected body part respond slightly later, then let one visible loose detail catch up. Give the face one quiet thought through the gaze or eyelid tension. Avoid adding independent gestures, props or camera changes. Respect explicit stillness, action limits and anatomy.');
    }
    if (/循环|无缝|loop/i.test(brief) || groove || musicalRevision) notes.push('For matching endpoints, bring the body, gaze and trailing detail back into phase with matching speed across the seam. Keep the pulse through the cut. Distinct requested endpoints take priority.');
  }
  if(beats>0 && beats<=32) {
    notes.push('Fit '+beats+' counts into '+seconds+' seconds. Each count spans '+Number((seconds/beats).toFixed(4))+' seconds. Preserve explicit cues. Land contacts or changes of direction on the pulse. Group quick counts into one gesture and its rebound.');
    if(/街舞|斗舞|舞蹈|跳舞|舞步|\bdanc\w*|breaking|hip[- ]?hop/i.test(source+' '+feedback)) {
      notes.push('Write exactly '+beats+' numbered dance accents in both prompts. Connect them with changes in support and flowing arcs. Vary the speed within beats. Show a short compression before a hit and let the rebound power the next count. Keep any requested holds.');
    }
  }
  if(revision) {
    if (reviseAction && !restage) notes.push('The previous performance did not read. Preserve the intended action and constraints. Replace the unmotivated gesture with a specific visible reaction to its trigger. Change the actual path, overlap or rhythm of that gesture, not just adjectives. Keep all unrelated actions intact.');
    if (facialEdit) {
      notes.push('Show the requested attitude through a specific change of gaze direction, eyelid tension or gaze timing. For an eyes-only edit leave the head, body, contacts, amplitude, soundtrack and beat times unchanged. Do not invent eyewear.');
    }
    const timing=restage && reviseAction ? 'Recompose the movement, preserving only explicit timing, the overall duration, identity, scene and endpoints.' : beats && previous && beats!==previous
      ? 'Replace the old count with the new total. Redistribute the existing moves across the same duration, using transitions as accents. Preserve the requested order, identity, camera and endpoints.'
      : 'Preserve other beats and timings verbatim where possible.';
    if (restage && reviseAction) notes.push(timing);
    else notes.push('Revise the existing choreography in place. Locate the subject, action and beat first. '+timing+' For a missed accent sharpen arrival and release. For sliding anchor the support until weight transfers. Apply only the relevant fix and reconnect the edited motion at both ends.');
  }
  if (facialEdit || detailEdit || (hasFrames && !revision && !limited)) {
    if (!fixedFace && (!revision || facialEdit)) notes.push('If the face is readable, express a change of thought, not a static mood label. Tie one small, visible facial change to the motive for the action. Describe the resting expression, its change just before or on the accent, and the release. Use only the requested area on a localized edit. When there is no new visual target, keep the gaze anchored. Show a change in eyelid tension or focus instead of arbitrary side-to-side glances. Do not force a smile, wink or blink.');
    if (!revision || detailEdit) notes.push('For secondary motion, choose a distinctive feature already visible. Show cause and timing: what pulls it, which way it continues when the driver reverses, and how it settles. A rigid detail follows its attachment; a flexible one lags. Keep primary movement and timing intact on a detail edit.');
  }
  if(/生硬|僵硬|机械感|不够自然|不够生动|\bstiff\b/i.test(feedback || source)) {
    notes.push('For stiffness, stagger the initiation, impact and recovery instead of moving every part in unison. In the requested scope only, let visible flexible details trail a reversal, overshoot and settle. For facial acting, let the gaze anticipate a change, a visible expression react to the effort, and the face relax on recovery. Respect any fixed expression or still detail, and use only features present in the reference.');
  }
  if (musicalRevision && facialEdit && !fixedFace && /自信|拽|挑衅|傲|confident|cocky/i.test(brief)) notes.push('On the musical accent let the lids soften in enjoyment for an instant before the usual confident stare returns. Maintain a single eyeline. Fold that response into the revised groove, not a separate final action.');
  if (fixedFace && notes.length) notes.push('Keep the facial expression fixed as requested. Omit any suggested face or eye changes.');
  if (notes.length && mode!=='multi_reference') notes.push('Return one JSON object with modelPrompt and displayPrompt. Each is a nested object with exactly these three string keys: integrated_multimodal_description, overall_soundscape, non_diegetic_music. No Markdown.');
  return notes.length?'\n\n'+notes.join(' '):'';
}

const DIRECTED_MOTION=/划船|划桨|划水|奔跑|跑步|跑向|冲刺|骑马|骑车|开车|飞向|飞过|游泳|游向|推车|推开|扔|投掷|抛出|踢球|吹风|风吹|刮风|喷水|喷火|水流|河流|瀑布|\b(?:row|rows|rowing|paddl\w*|runs|running|rides|riding|swims|swimming|throws|throwing|wind|flows|flowing)\b/i;
export function holdFraming(intent,model,display) {
  const words=intent.prompt+'\n'+(intent.requirements||'');
  if(!['image_video','first_last','text_video'].includes(intent.h3Mode)||!createH3Format().liveCameraLocked({intent:words}))return {model,display};
  const hex=/((?:[a-z-]+ ){0,2})(#[0-9a-f]{6})\b/i.exec(model);
  const frame=['image_video','first_last'].includes(intent.h3Mode)&&Array.isArray(intent.images);
  if(!hex&&!frame)return {model,display};
  const mobile=frame && /街舞|斗舞|舞蹈|跳舞|舞步|跑步|奔跑|冲刺|跳跃|腾空|翻滚|侧踢|跨步|走路|行走|滑步|\b(?:danc\w*|hip[- ]?hop|breaking|footwork|jump\w*|running|walking|leap\w*)\b/i.test(words)
    && !/位置不动|位置固定|不许移动|固定位置|stay in place|fixed position/i.test(words);
  const en=['The camera holds a static shot'+(mobile?', keeping the framing of <Picture 1> while the subject performs the requested motion within the frame':frame?', and the subject keeps the size and place it has in <Picture 1>, while the scene around it keeps its own motion':'')+'.',hex?'The whole backdrop is one flat, evenly lit '+(hex[1].replace(/\b(?:hex|of|an?|the|colou?r|backdrop|background)\b/gi,' ').trim().replace(/\s+/g,' ')||'colour')+' ('+hex[2]+', the exact colour of <Picture 1>) from the first frame to the last.':''].filter(Boolean).join(' ');
  const zh=['镜头固定'+(mobile?'，保持参考图的取景，主体在画面内完成指定动作':frame?'，主体保持参考图中的大小和位置，周围环境照常运动':'')+'。',hex?'整个背景从第一帧到最后一帧都保持同一种均匀的 '+hex[2]+'。':''].filter(Boolean).join('');
  const putEn=text=>/The camera holds (?:a |the )?(?:locked )?static shot[^.]*\./i.test(text)?text.replace(/The camera holds (?:a |the )?(?:locked )?static shot[^.]*\./i,en)
    :text.replace(/(integrated_multimodal_description:[^\n]*?)(\s*\n|$)/,(m,body,end)=>body.replace(/\s*$/,'')+' '+en+end);
  const putZh=text=>/镜头(?:保持|始终|全程)?(?:固定|静止|锁定)(?:不动)?[^。]*。/.test(text)?text.replace(/镜头(?:保持|始终|全程)?(?:固定|静止|锁定)(?:不动)?[^。]*。/,zh)
    :text.replace(/(【画面与动作】\n(?:【镜头 1】)?[^\n]*?)(\n|$)/,(m,body,end)=>body+zh+end);
  // A list of what the backdrop must not do (不压暗、不变色、无暗角 / no vignette, never darker) made the video model do it: drop it.
  const calmEn=text=>text.replace(/(\b(?:backdrop|background)\b[^.\n]*?)(?:,|;| -)\s*(?:with\s+)?(?:no|never|without|not)\b[^.\n]*\./gi,'$1.');
  const calmZh=text=>text.replace(/(背景[^。\n]*?)[，,；]\s*(?:不|没有|无)(?:压暗|变暗|变色|变灰|出现|会|要)[^。\n]*。/g,'$1。');
  // A revision's source already carries the hold sentence and the writer copies it: keep one.
  const oneEn=text=>hex?text.replace(/\s*The whole backdrop is one flat, evenly lit [^()]*\([^)]*\) from the first frame to the last\./g,''):text;
  const oneZh=text=>hex?text.replace(/整个背景从第一帧到最后一帧都保持同一种均匀的[^。]*。/g,''):text;
  return {model:calmEn(putEn(oneEn(model))),display:calmZh(putZh(oneZh(display)))};
}
