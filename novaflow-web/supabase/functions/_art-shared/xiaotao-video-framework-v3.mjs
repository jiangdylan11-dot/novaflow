// GENERATED COPY - source: packages/shared/src/xiaotao-video-framework-v3.mjs
// Server-owned H3 draft contract with optional opening/closing images.
// Each request receives an isolated H3 factory.
import {createHash} from 'node:crypto';
import {restoreChineseTerms} from './h3-chinese-terms.mjs';
import {createH3Format,createH3Workflow} from './xiaotao-h3-factory-v3.mjs';
import {companionInput} from './companion-chat.mjs';
import {breakingDirection,useHeadspinPhrases,useWindmillPhrases} from './xiaotao-breaking-direction.mjs';
import {danceStyleText,hasStreetStyle,hipHop,popping,streetDirection} from './xiaotao-street-dance.mjs';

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
    const timing=performanceTiming(intent);
    const instructions=prepared.requirements.slice(0,-suffix.length).trim();
    const systemText=performanceSystem(instructions,timing)+
      '\n'+(timing?.autonomous?'':CHARACTER_DIRECTION)+(images?
      (images.length===2?'\nThe first supplied image is the first frame and the second is the last frame. Preserve their distinct roles.':'\nThe supplied image is the opening frame.')+' Describe only visible details; do not claim to hear audio. Check the silhouette, gaze, joints and actual contact points before choosing motion. Do not mistake eyelids, facial markings or shadows for accessories. Omit uncertain costume details. Infer attitude from posture and expression unless the user specifies it. Express that attitude through timing and a visible gesture.'+
      (timing?.sameBrief?' When retaining a plain key backdrop, explicitly name its observed color once in the setting in both languages. The occasion motivates the acting, without adding scenery or lighting changes.':'') :
      '\nReference labels identify slots only; no reference media has been analysed. Never invent unseen visual or audio facts.');
    let additional;
    try {additional=workflow.toModelReferences(requirements,prepared.protocol.references);} catch {invalid();}
    // The chat tool can send the same brief twice and append its picture
    // observations. Neither is a request to change an already approved take.
    const evidence=timing?.pictureFacts ? '\n\nReference observations (appearance and starting pose only):\n'+workflow.toModelReferences(timing.pictureFacts,prepared.protocol.references) : '';
    if (timing?.sameBrief) additional='';
    // Live 2.0.370, DeepSeek: 3 of 7 drafts came back with Chinese prose in modelPrompt and were rejected, twice in a row
    // on one request. The schema's field notes alone did not hold it; the contract is now the last thing the model reads.
    const LANGUAGE_CONTRACT=timing?'Output contract: Each en field used for modelPrompt is written entirely in ENGLISH prose. Each zh must be the faithful Simplified Chinese translation of that same field. Use quotation marks only for spoken lines and on-screen text, never for emphasis.':'Output contract: modelPrompt is written entirely in ENGLISH prose, even though the source prompt and requirements are Chinese; only literal dialogue, quoted on-screen text and proper names keep their original wording. displayPrompt is the faithful Simplified Chinese translation of modelPrompt. Use quotation marks only for spoken lines and on-screen text, never for emphasis.';
    // 动作再大一点 came back as the same motions with 猛/深/大幅 added: say next to the words what a resize is.
    const resize=/(?:动作|幅度|动静)?(?:再|更|要)?(?:大|夸张|激烈)(?:一点|一些|点|些)|幅度(?:再|更)?大|更夸张|bigger|larger/i.test(additional)?'\nBigger means only the targeted action becomes a larger movement of the body. Increase its actual range within the existing support, outfit, space and requested action. A stronger adverb on the same motion (猛, 深, 大幅) is not bigger.'
      :/(?:动作|幅度)?(?:再|更|要)?(?:小|收敛|轻)(?:一点|一些|点|些)|幅度(?:再|更)?小|smaller|subtler/i.test(additional)?'\nSmaller means only the targeted action becomes a smaller movement of the body. Reduce its excursion while preserving the action, contacts, style and rhythm.':'';
    // Live 602: the paddle and the water went opposite ways because nothing said which way the boat heads. Any travel, push, throw or flow
    // gets its directions said next to the words, in frame terms.
    const row=DIRECTED_MOTION.test(prepared.prompt+'\n'+additional)?'\n\nDirections: look at the picture and write in both prompts, in frame terms (向左 / 向右 / 向上 / 向下), which way each moving thing heads, which way its action pushes (a stroke, kick or step drives the opposite way), and which way the water, dust, hair, cloth, smoke or bubbles react; all of them agree.':'';
    // A complaint lists what went wrong. Feeding the rejected move as a
    // positive requirement has produced an exaggerated version of that move.
    const writerNote=timing?.restoreEase
      ? additional.replace(repeatedDip,'上版重复的发力方式不合适。恢复轻松连贯的听歌律动。看图里这个角色的体态和神情，重新设计一个只有它才会有的小习惯。')
      : timing?.autonomous==='dance'?danceBrief(additional):additional;
    const writerSource=(timing?.recompose || timing?.expandDance) ? danceContext(prepared.prompt) : timing?.autonomous==='dance'?danceBrief(prepared.prompt):prepared.prompt;
    const technique=breakingDirection(danceBrief(prompt),timing?.sameBrief?'':requirements,{headspinPhrases:timing?.headspinPhrases});
    const spotlight=!!technique && /突出|招牌|主打|重点|主要|为主|专门|专注|\b(?:feature|showcase|focus on|signature)\b/i.test(additional || writerSource);
    const userText='Source prompt:\n'+writerSource+evidence+(additional?'\n\nUser requirements (apply them to the source prompt as a visible change; never return the source plan unchanged; a complaint about the last result, such as the water has no waves or is static, asks for its opposite):\n'+writerNote+resize:'')+row+performanceDirection(prepared.prompt,additional,intent.durationSeconds,intent.h3Mode,timing,spotlight)+technique+'\n\n'+LANGUAGE_CONTRACT;
    const imageParts=images?validatedImages.input.at(-1).content.filter(part=>part.type==='input_image'):[];
    const userContent=[{type:'input_text',text:userText},...(images?[
      {type:'input_text',text:'First frame image:'},imageParts[0],...(imageParts[1]?[{type:'input_text',text:'Last frame image:'},imageParts[1]]:[])
    ]:[])];
    const compiled={input:[{role:'system',content:[{type:'input_text',text:systemText}]},
      {role:'user',content:userContent}],imageCount:images?images.length:0,textOnly:!images,systemText,userText,
      // A draft is written twice (English and Chinese); 1200 tokens cut wordier models off and it failed its checks.
      outputTokens:3000,timedPerformance:!!timing,characterStudy:timing?.freestyle?(timing.recompose?'rework':'freestyle'):timing?.floorSolo?'floor':timing?.autonomous||false};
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
    let actingCues, danceScene;
    if (plain(pair) && Object.hasOwn(pair,'phrases')) {
      const timing=performanceTiming(trusted.intent);
      if (!timing) invalid();
      // A directed take opens with the situation. Keep the private study
      // out of the shot and the choreography on the timeline.
      const hasStudy=Object.hasOwn(pair,'study');
      if(hasStudy){
        const study=pair.study;
        const fields=timing.freestyle && !timing.recompose?['portrait','silhouette']:['portrait','mechanics','silhouette'];
        if(!timing.autonomous||!plain(study)||Object.keys(study).length!==fields.length||
           !fields.every(k=>Object.hasOwn(study,k)&&
             typeof study[k]==='string'&&study[k].trim()&&study[k].length<=400))invalid();
        if(!Array.isArray(pair.phrases))invalid();
        let previousBeat=0;
        pair.phrases=pair.phrases.map(row=>{
          if(!plain(row)||Object.keys(row).length!==3||!Object.hasOwn(row,'action'))invalid();
          const {endBeat,action,acting}=row;
          if(timing.counts&&(!Number.isInteger(endBeat)||endBeat<1||endBeat>timing.counts)){
            invalidBecause('舞句结束拍须为本次总拍数以内的正整数。');
          }
          if(timing.interpretDance || timing.numbered){
            validateLine(action,true);
            for(const text of [action.zh,action.en]){
              const marks=[...text.matchAll(/[（(]\s*(\d+)\s*[）)]/g)];
              if(!marks.length || marks.length!==endBeat-previousBeat || marks.some((mark,index)=>
                Number(mark[1])!==previousBeat+index+1 ||
                !/[a-z\u3400-\u9fff]/i.test(text.slice(mark.index+mark[0].length,marks[index+1]?.index)))){
                invalidBecause('中英文 action 必须逐拍对应。每段从上一段结束拍的下一拍写到本段 endBeat，按 (1) 动作 (2) 动作 连续编号，不能漏拍、空拍或重复编号。表情写入 acting。');
              }
            }
            previousBeat=endBeat;
          }
          const endSeconds=timing.counts?Number((timing.seconds*endBeat/timing.counts).toFixed(3)):row.endSeconds;
          return {endSeconds,movement:action,acting,accent:{en:'',zh:''},response:{en:'',zh:''}};
        });
        if((timing.numbered || timing.interpretDance) && previousBeat!==timing.counts){
          invalidBecause('最后一组必须写到第'+timing.counts+'拍。');
        }
        if(timing.autonomous==='listen'){
          if(Object.hasOwn(pair,'silhouette')||!Object.hasOwn(pair,'support'))invalid();
          pair.silhouette=pair.support;
          delete pair.support;
        }
        delete pair.study;
      }
      const phrases=pair.phrases;
      // A dance pitch describes attitude ("competitive fire"), and the music
      // describes sound. Only the set and the performed action establish scenery.
      if(hasStudy && timing.autonomous==='dance' && typeof pair.silhouette?.en==='string' && pair.silhouette.en.trim()){
        // "Ready to fire again" describes a release of energy. Keep literal
        // fire in the set and in any action whose translation names it.
        const visibleAction=line=>typeof line?.en!=='string' ? '' :
          /火|焰/.test(line.zh) ? line.en : line.en.replace(/\b(?:ready|poised|about)\s+to\s+fire\b/gi,'');
        danceScene=[pair.silhouette.en,...phrases.flatMap(row=>[visibleAction(row.movement),visibleAction(row.acting)])]
          .filter(value=>value.trim()).join('. ');
      }
      actingCues=composePerformance(pair,timing);
      if(timing.floorSolo || timing.headspinPhrases)checkFloorTrack(phrases);
    }
    if(!plain(pair)||!Object.hasOwn(pair,'modelPrompt')||!Object.hasOwn(pair,'displayPrompt')||
      Object.keys(pair).some(key=>!['modelPrompt','displayPrompt','editPolicy'].includes(key)))invalid();
    // Field names, media labels and shot marks are English in both halves; the language is read from the prose between them.
    const prose=value=>JSON.stringify(value).replace(/[a-z]+(?:_[a-z]+)+|<[^<>\n]{1,24}>|\[Shot \d+\]|\bAt [\d:.]+|N\/A|\\n/g,' ');
    const han=value=>(prose(value).match(/[\u3400-\u9fff]/g)||[]).length,latin=value=>(prose(value).match(/[A-Za-z]/g)||[]).length;
    const swapped=han(pair.modelPrompt)>latin(pair.modelPrompt)&&latin(pair.displayPrompt)>han(pair.displayPrompt)*4;
    const answer=swapped?JSON.stringify({...pair,modelPrompt:pair.displayPrompt,displayPrompt:pair.modelPrompt}):JSON.stringify(pair);
    try {
      const result=workflow.validateAndRestore({text:answer,context:trusted.validation.context,current:trusted.validation.current});
      return actingCues && !swapped ? {...result,actingCues,...(danceScene?{danceScene}:{})} : result;
    } catch(error) {invalidBecause(error?.message);}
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
  // The quoted critique describes a rejected take. Keep it in the writer's
  // context, but never require the corrected clip to perform its mistakes.
  const requirements=intent.requirements||'';
  const approved=/^(?:只改第\d+段，|保留原片节奏，丰富表演。)/.test(requirements)
    ?requirements.replace(/\n上一次成片未达到要求。根据以下审片观察换一种可见的动作描述，只落实原修改目标。观察仅作参考："(?:[^"\\\r\n]|\\.)*"(?=\n|$)/,'')
    :requirements;
  const asked=/上一稿被退回的原因/.test(intent.prompt||'')?'':(/【画面与动作】|integrated_multimodal_description/.test(intent.prompt||'')?'':intent.prompt||'')+'\n'+approved;
  const danced=isDance(actionText(display));
  // “Waiting to dance” names the upcoming activity, not a missing move.
  // Strip only that context so a later explicit dance cue still counts.
  const actions=asked.replace(/(?:等待|等着|等候)(?:上场)?跳舞|跳舞前(?:的)?(?:待机|候场)/g,'');
  const lost=(actions.match(/划船|划桨|划水|吹着|吹气|吹泡泡|一直吹|跳舞|跳跃|挥手|鼓掌|点头|摇头|鞠躬|转身|转圈|眨眼|拍手|踢腿|游泳|奔跑|喝水|吃东西|弹琴|唱歌|飞起|飞翔/g)||[])
    .filter((word,i,all)=>all.indexOf(word)===i&&!(word==='跳舞' && danced)&&!display.includes(word.slice(0,1))&&!new RegExp('(?:不要|不需要|不用|不再|别再?|去掉|停止|停下|取消)[^，。；,;\\n]{0,4}'+word).test(asked));
  if(DIRECTED_MOTION.test(asked)&&!/[向往朝从]\S{0,3}[左右上下]|[左右]侧?(?:前进|流|划|飘|飞|跑|冲|吹)/.test(display.split('【环境声音】')[0]))invalidBecause('动作没有写方向：按画面写清朝哪边前进或用力（向左、向右、向上、向下），水、尘土、头发、衣服、烟或泡泡的反应和动作方向一致');
  // Live 2.0.606: a raft on a purple sea, and the water was never given any motion of its own: it stood still.
  const scene=result.danceScene??model;
  if(asked&&/\b(?:water|sea|ocean|river|lake|pond|smoke|fire|flames?|clouds?|steam|mist)\b/i.test(scene)&&!/\b(?:water|sea|ocean|river|lake|pond|surface|smoke|fire|flames?|clouds?|steam|mist)\b[^.]{0,50}\b(?:ripple|wave|flow|swirl|drift|flicker|roll|rise|rising|swell|lap|churn|billow|curl|sway|undulat|surg|heav|bob)\w*|\b(?:ripple|wave|flow|swirl|drift|flicker|roll|swell|lap|churn|billow|curl|sway|undulat|surg|heav|bob)\w*[^.]{0,30}\b(?:water|sea|ocean|river|lake|pond|surface|smoke|fire|flames?|clouds?|steam|mist)\b/i.test(scene))
    invalidBecause('画面里的水、烟、火或云没有写怎么动：按图写出它们自己持续的动作，从开头到结尾一直在动');
  // Live 2.0.611: 「不需要气泡」 was written as "不冒出任何气泡" with the blowing kept, and H3 drew bubbles. What the user
  // removes is not named in the draft at all.
  // In 胸前别着徽章 and 领口别一枚胸针, 别 means to pin an accessory in place.
  const removed=[...String(asked).matchAll(/(?:不要|不需要|不用|去掉|去除|删掉|别(?!着|一[枚朵支只个]|针)再?|取消)(?:再)?([^，。；,;！!？?\n]{1,16})/g)].map(m=>m[1].split('的').at(-1).replace(/^(?:有|出现|吹出|冒出|飘出|显示|让|吹)/,'').replace(/(?:吹|冒|飘|喷|出|来|了|吧|啦|呢|现|起|飞)+$/,'')).filter(word=>word.length>=2&&word.length<=4&&/^[一-鿿]+$/.test(word)&&!/动作|镜头|背景|改变|变化|移动|那么|太|这么/.test(word));
  const named=removed.filter((word,i,all)=>all.indexOf(word)===i&&display.split('【环境声音】')[0].includes(word));
  if(named.length)invalidBecause('用户要去掉的东西又写进了提示词：'+named.join('、')+'。一个字都不要提（也不要写“没有/不冒出”），连同产生它的动作一起换成不会产生它的动作');
  if(lost.length)invalidBecause('用户点名的动作没有写进去：'+lost.join('、')+'，每个点名的动作都要在画面里做出来');
  // Limit rejection to explicit omissions or concrete errors. The presence of a
  // direction word or a particular body part says nothing about acting quality.
  if(asked && intent.h3Mode!=='multi_reference' && !/【画面与动作】|integrated_multimodal_description|【镜头\s*\d+】/.test(intent.prompt)) {
    const issue=firstTakeIssue(asked,model,display);
    if(issue)invalidBecause(issue);
  }
  if (rejectsDance(intent.requirements) && performanceTiming(intent)?.recompose && repeatsDance(intent.prompt,display)) {
    invalidBecause('原稿的主要动作几乎原样重复。请重新设计连贯的舞步，换掉原动作路径和发力顺序，保留角色、舞种、拍数和循环要求。');
  }
  const held=holdFraming(intent,model,display);
  const modelPrompt=restoreChineseTerms(held.model,intent.prompt+'\n'+(intent.requirements||''));
  // Send only cues which survived normalization in both accepted texts.
  const cues=result.actingCues?.map(({range,en,zh})=>en && zh && modelPrompt.includes(en) && held.display.includes(zh)
    ? {range,en,zh} : {range,en:'',zh:''});
  return {displayPrompt:held.display,modelPrompt,...(cues?{actingCues:cues}:{}),h3Mode:intent.h3Mode,durationSeconds:intent.durationSeconds,textOnly:!Array.isArray(intent.images)};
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
    // 这一拍, 下一拍 and 前两拍 refer to existing beats, not a new total.
    if(/(?:这|那|上|下|最后|前|后|每|同|某|剩余)$/.test(before) &&
       (total!=null || /第\s*[一二三四五六七八九十0-9]+\s*拍/.test(text)))continue;
    if(/(?:第|[一二三四五六七八九十\d]+\s*[-–—~～到至、]|不要|不用|别用|取消|去掉|[\d一二三四五六七八九十])$/.test(before))continue;
    const after=text.slice(match.index+match[0].length);
    if(/^\s*(?:太少|太多|不够|过多|过少)/.test(after))continue;
    const token=match[1];
    if(token.includes('十')) {
      const [tens,ones]=token.split('十');
      total=(tens?digits.indexOf(tens):1)*10+(ones?digits.indexOf(ones):0);
    } else total=Number(token)||digits.indexOf(token);
  }
  // A finished draft may have spelled out each beat without repeating the
  // total. Never infer a new total from a request to edit an individual beat.
  if(total==null && /【画面与动作】|integrated_multimodal_description/.test(text)){
    const ordinals=Array.from(text.matchAll(/第\s*(\d+)\s*拍(?!摄)|\bbeat\s+(\d+)\b/gi),m=>Number(m[1]||m[2]));
    if(ordinals.length>=2 && ordinals.every((n,i)=>n===i+1))return ordinals.length;
  }
  return total;
}

// One directing brief for every character. A style label, costume or prop does
// not select a list of moves. Revision scope and requested counts stay explicit.
const CHARACTER_DIRECTION=[
  'Direct character animation as a senior animator. Apply this only to characters and only within the requested scope. Keep named actions, temperament, timing, stillness and explicit constraints. For a revision keep everything outside the requested change.',
  'Read the whole situation together. Infer the present intention and temperament from pose, proportions, expression, costume, props, relationships and the physical and social setting. Consider what the outfit suggests about style AND how its fit, material and weight affect movement. Treat these as clues. Never infer an entire activity from clothing or background music alone. A plain key background is an asset plate. Do not invent scenery, partners or equipment.',
  'Design how THIS character performs the task here. Consider the intended use, shot size and silhouette. Choose where effort starts, how it passes through the body, what resists it and what carries on. Keep a weight-bearing contact planted until the weight transfers. Respect anatomy, occupied hands and supports. For sustained rhythm keep the pulse legible with sound off, including between accents. Let successive impulses differ in effort, overlap or timing as the character feels them. Preserve explicit repetition and holds.',
  'When the face is readable and free to act, connect attention, feeling and physical effort. Let the response develop from the resting expression, reveal an intention and resolve in character. Time it relative to the body. Keep the eyeline motivated by a real target. Avoid automatic smiles, blinking, mouthing or glancing around. Use posture if the face is hidden or fixed.',
  'Ground secondary motion in the actual construction. Keep rigid parts attached. Show how the moving body pulls visible cloth, hair or accessories and how they respond when it slows or reverses. Account for attachment points, gravity, stiffness, drag and settling time. A heavy loose part and fitted fabric behave differently. Preserve grips and contacts. Omit absent details.',
  'Before returning the shot, check silently that the performance fits this individual, place and duration, and that optional gestures never obscure the brief. Write the result as concise, connected physical actions for H3 in both visual descriptions. Integrate expression and material response at the moment of their cause. Skip analysis and appearance inventories.'
].join(' ');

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
  return '';
}

function styleChange(feedback) {
  const change=/(?:换成|改为|改成|换个舞种|switch to|change to)\s*(.+)/i.exec(actionText(feedback));
  return change && isDance(change[1]) ? change[1] : '';
}
const scopedEdit=feedback=>/只(?:改|调整|修改)|仅(?:改|调整|修改)|动作不变|不改动作|保留.{0,5}动作|第.{1,4}(?:拍|段)|\b(?:only|keep the motion|beat \d+)\b/i.test(feedback);
const rejectsDance=feedback=>!scopedEdit(feedback) &&
  !/(?:保留|不动|不改|别改|保持)(?:原来|原有)?(?:的)?(?:开头|结尾|前半|后半)|(?:开头|结尾|前半|后半)(?:段)?(?:不变|不改|不动)/.test(feedback) &&
  /不(?:太|大|怎么|够)?像.{0,4}(?:跳舞|在跳|街舞|舞蹈)|(?:没有|没|缺少|丢了).{0,4}(?:舞感|律动|节奏感)|像.{0,3}摆(?:动作|姿势)|(?:舞步|舞蹈|跳得).{0,5}(?:呆板|生硬|僵硬)|doesn.t look like dancing|lost the groove/i.test(feedback);
const richerDance=/(?:动作|舞步|编舞|舞蹈)[，。！,!?\s]*(?:再|更|要)?丰富/;
// An overall critique may reopen the phrasing. Keep targeted edits local.
const monotonousDance=/(?:动作|舞步|舞蹈|编舞)(?:有点|太|很|过于|略为|略显)?单调|(?:动作|舞步|编舞)(?:的)?变化(?:太少|不够|不足)|(?:动作|舞步)(?:总是|一直|老是|反复)重复/;
function varyDance(source,feedback) {
  if(scopedEdit(feedback) || /保留|不变|保持|开头|结尾|前半|后半|秒|不改|不动|照旧|沿用|原样|继续用|仅调整|keep|preserve/i.test(feedback))return false;
  const critique=monotonousDance.test(feedback);
  const count=requestedBeats(feedback);
  const action=actionText(source);
  // A count constrains the duration of the dance, not the meaning of the
  // feedback. Keep the prior draft for the writer unless explicitly rejected.
  const rejection=rejectsDance(feedback);
  const openCount=hipHop.test(action) && !breaking.test(action) && !popping.test(action) &&
    (count!=null || rejection);
  const lostPulse=rejection && requestedBeats(action)==null && count==null;
  return (critique || (count!=null && richerDance.test(feedback)) || openCount || lostPulse) && isDance(action);
}
const restageRequested = feedback => rejectsDance(feedback) || /(?:动作|舞蹈|舞步).{0,6}(?:丰富|单一|不合理|重复|无聊|太少|太小)|上下蹲|只会蹲|重做动作|只有点头|重新编舞|repetitive|only squats/i.test(feedback) || !!styleChange(feedback);
const danceMotion=/街舞|斗舞|舞蹈|跳舞|舞步|芭蕾|\b(?:danc\w*|footwork)\b/i;
const idleAction=/待机|\b(?:idle|standby)\b/i;
const restrictedSupport=/原地不动|上半身|坐着|坐姿|不离地|(?:脚|腿|下肢|下半身|站姿).{0,5}(?:固定|不动|不移动|不要动|不能动|别动)|固定双脚|不(?:要|许)?(?:迈步|换脚|抬脚|移动脚)|\b(?:seated|stationary|planted|upper body|feet (?:stay |remain )?(?:still|fixed))\b/i;

// Describe how the requested style moves, leaving steps and poses to the
// performer in the reference. Music and clothing alone do not call for dance.
// Normalize only the director's copy of an unambiguous dance brief.
// Keep user text, quoted names, captions and existing drafts verbatim.
function danceBrief(text) {
  if (/文字|字样|写着|字幕|名叫|叫做|名字|原文|标志|标语|["“「]|【画面与动作】|integrated_multimodal_description|\b(?:text|logo|named|caption)\b/i.test(text)) return text;
  const dance=/街舞|斗舞|舞蹈|舞步|跳舞|\bdanc\w*\b/i.test(text);
  if (dance || /跳|编舞|机械|机器人|关节|震感|\d+\s*(?:秒|拍)|^\s*poppin\b['’]?\s*(?:舞|只?做|[。！.!]?\s*$)/i.test(text)) {
    text=text.replace(/\bpoppin\b['’]?/gi,'Popping');
  }
  if (!dance) return text;
  return text.replace(/\b(?:breadking|breakign|breaing)\b/gi,'Breaking')
    .replace(/\bpoping\b/gi,'Popping');
}
function actionText(brief) {
  let action=danceStyleText(danceBrief(brief).split(/【环境声音】|【背景音乐】|overall_soundscape:|non_diegetic_music:/i)[0]);
  // Preserve a rejected Robot interpretation when stripping excluded genres.
  if(popping.test(action))action=action.replace(/(不要再?|别用|不用|去掉|取消|不跳)\s*(?:跳|做|用)?机械舞/g,'不要机械感');
  return action
    .replace(/(?:音乐|配乐|伴奏|服装|穿搭|造型|soundtrack|outfit)\s*(?:换成|改为|改成|用|[:：]|to)?\s*(?:hip[- ]?hop|popp?ing|breaking|嘻哈)/gi,'')
    .replace(/(?:不要再?|别用|不用|去掉|取消|不跳|\b(?:without|no)\s+)(?:跳|做|用)?\s*(?:breaking|break[- ]?dance|hip[- ]?hop|popp?ing|霹雳舞|嘻哈舞|震感舞|机械舞|地板舞)(?:舞蹈|舞)?/gi,'')
    .replace(/(?:街舞|hip[- ]?hop|breaking|popp?ing|嘻哈)(?:风格|风|的)?\s*(?:配乐|音乐|伴奏|服装|穿搭|造型|music|soundtrack|outfit|clothing)/gi,'')
    .replace(/\b(?:breaking (?:waves?|news|glass)|popping bubbles?)\b/gi,'');
}

const breaking=/霹雳舞|地板舞|地面舞|\b(?:breaking|break[- ]?danc\w*|toprock|downrock|floor[ -]?work)\b/i;
const robot=/机械舞|机器人舞|\brobot dance\b/i;
const floorwork=/地板舞|地板动作|地面舞|地板技|下地动作|\b(?:floor[ -]?work|downrock)\b/i;
const excludesFloorwork=/(?:不要|不许|不用|不做|别|禁止|去掉|取消|避免|不需要|只做站立|全程站立)[^，。；\n]{0,6}(?:下地|地板|地面|floor[ -]?work|downrock)|\b(?:without|no|avoid|skip)\s+(?:any )?(?:floor[ -]?work|downrock)\b/i;
function requestsFloorwork(text){
  if(excludesFloorwork.test(text))return false;
  return floorwork.test(actionText(text));
}
// Keep the complete scene for the writer and battleIdle. A venue, a result
// or a gesture at the battle is not on its own a request to choreograph.
function isDance(action){
  if(idleAction.test(action))return false;
  const activity=action.replace(/(?:街舞斗舞|街舞|斗舞)(?:现场|场上|场边|场外|后台|结束后|前夕|(?=[^，。；\n]{0,6}手势))|(?:赢下|输掉|赢了|输了|结束了)(?:这场|一场)?(?:街舞)?斗舞/g,'');
  return danceMotion.test(activity) || breaking.test(activity) || robot.test(activity) || hasStreetStyle(activity);
}

function danceDirection(restricted) {
  return 'Follow the requested dance styles and order. Use the vocabulary and musicality of the requested genre as this particular character would perform it. Describe the visible mechanics, timing and continuity of weight that distinguish the style. '+
    (restricted?'Honor the requested support constraints.':'Choose the supports and transitions to suit this anatomy, environment and intent.');
}

// The general film guide includes examples of cuts, camera moves and dialogue.
// A short locked character shot has its own output schema and needs none of those
// examples. Keep the server's resource bindings and leave other protocols alone.
function performanceSystem(instructions,timing) {
  const protocol=instructions.lastIndexOf('H3 response format: bilingual-v1');
  if (!timing || protocol<0 || !instructions.startsWith('SHORT CHARACTER ANIMATION')) return instructions;
  if (timing.autonomous) return [
    instructions.slice(protocol),
    'One continuous shot. Follow the user’s actual request, explicit motion limits, timing and pauses. Preserve framing, scale, identity, contacts, fitted silhouette, lighting, original rendering and background. Keep a solid key background its exact flat color. Keep any intentional occlusion. Describe only what the camera could see.',
    'Start at the supplied opening pose. Reach the supplied end pose exactly if present. Return the bilingual shot in the requested schema, no shot markers, resource labels or time codes inside fields. The two versions describe identical action and sound. Give the performance appropriate music and sound unless the user requests silence. Preserve literal text.'
  ].join('\n');
  return [
    instructions.slice(protocol),
    'Direct a single continuous game animation based on the supplied images. Follow explicit user actions, counts, order, negative constraints, requested pauses and loop. New corrections override the source only within their scope. Never add an event merely to fill time. Express exclusions through the desired positive action. Keep literal text intact.',
    'Build the performance from the visible pose and the requested activity. For characters, use the performing role and visible costume to maintain identity. Preserve contacts, fitted silhouettes and facial markings. Keep any visible headwear intact, and limb names and motion faithful to the reference. For scenery, objects and effects, describe only their real materials, forces and changes. Leave facial acting empty.',
    'Cast from the reference. Let apparent mass, resting attitude, available space and visible features determine the lead, speed and rebound. Show weight through the time it takes to redirect momentum. A bulky costume, a fitted garment and a suspended ornament respond differently. Keep visible emblems attached. Check which facial features are actually visible in the input. If the gaze is unreadable, omit eye cues and express attention through head angle or posture. For clearly visible eyes use a motivated change. Never invent a garment, prop or facial feature. Respect fixed expressions and restricted motion.',
    'Choose an expressive reversal when appropriate. Let a visible, free gaze anticipate it, then let the resting attitude return. Show the direction and timing of the details that make it readable. Give each limb a distinct job for a skilled action. For an idle, limit how far the character travels. Let the actual stance, mood and activity decide how it balances. Honor any explicit stillness, planted contacts or restricted range. Keep individual gestures legible even at small size.',
    'Start in the exact opening pose. Maintain camera, scale, full framing and original setting unless specifically directed otherwise. Preserve a solid key background as its exact flat color throughout. Keep requested scene motion and forces consistent. When a last frame is supplied land on <Picture 2> at the end of the last phrase. Join matching poses with matching momentum. Respect differing endpoints.',
    'Return the paired JSON schema. Each en is English and each zh its natural Simplified Chinese translation. Write a specific music track and soundscape by default. Use N/A only when explicitly requested. Preserve existing sound and music on unrelated edits. Never describe an unheard input soundtrack as observed.',
    'Write filmable action, not directions to a crew. No time codes outside phrases. Both languages must have identical resource tags, camera, actions, cues, order, names and counts. Avoid invented props or offscreen partners.',
    'For a costumed performer use a performing role with the visible costume as the subject of the opening sentence in both languages. Omit species and breed labels unless explicitly required. They can introduce anatomy hidden by clothing. Describe the continuous outside surface of any fitted head covering, including what stays smooth during the strongest motion. Check the actual contacts when writing sound: never invent footwear, a floor material or props.'
  ].join('\n');
}

// Only frame-guided single shots use the shared clock. Keep authored cuts,
// dialogue, long shots, multi-reference edits and untimed legacy drafts intact.
// A list of preserved elements in feedback does not request a camera move
// or an expression edit. The original requirements still go to the writer.
function editScope(feedback='') {
  return feedback.replace(/(?:表情|眼神|镜头|音乐|配乐|节奏|其他段落|其他部分)(?:[、和与及](?:表情|眼神|镜头|音乐|配乐|节奏|其他段落|其他部分))*(?:都|全部)?(?:原样保留|保持原样|保持不变|不变)/g,'');
}

// On a full dance rejection, replaying the timed list to the writer can
// anchor the new draft to the exact moves that just failed. Keep the brief,
// picture and camera bindings, soundtrack and feedback. A scoped edit always
// receives the complete source; the original remains intact for validation.
const phraseMark=/\d+(?:\.\d+)?\s*–\s*\d+(?:\.\d+)?\s*(?:秒|s)\s*[:：]/;
function danceContext(source) {
  const start=source.search(phraseMark);
  if (start<0) return source;
  const tail=source.slice(start);
  const end=tail.search(/最终落定在|结束时平滑|镜头固定|<Picture 2>|overall_soundscape:|【环境声音】|上一稿被退回的原因/);
  if (end<0 || /(?:不要|必须|不许|保留|保持不变|<Picture [12]>|[“「"])/.test(tail.slice(0,end))) return source;
  return source.slice(0,start)+' [Previous choreography rejected. Create fresh motion.] '+tail.slice(end);
}

function repeatsDance(source,display) {
  const moves=text=>actionText(text).split(phraseMark).slice(1).map(row=>
    row.split(/[。！？.!?]/,2).join('').replace(/[\s，,、]/g,''));
  const before=moves(source),after=moves(display);
  return before.length>=3 && before.length===after.length &&
    before.filter((move,i)=>move && move===after[i]).length>=Math.ceil(before.length*2/3);
}

// Each row carries two successive dance actions on a shared clock. A short,
// open street dance brief can use double time; authored timing always wins.
function dancePairs(source,feedback,seconds,draft,variation) {
  const change=requestedBeats(feedback);
  if (draft && change==null && !variation && !restageRequested(feedback)) return null;
  const action=styleChange(feedback) || (actionText(source)+'\n'+actionText(feedback));
  if (!isDance(action)) return null;
  const brief=draft ? feedback : action;
  if (scopedEdit(brief) || /逐拍|(?:\d+(?:\.\d+)?\s*[-–~至到]\s*)\d+(?:\.\d+)?\s*(?:秒|s|拍)/i.test(brief)) return null;
  let count=change??requestedBeats(action);
  if (count==null) {
    if (seconds!==4 || !(breaking.test(action) || hasStreetStyle(action) || /街舞|斗舞|\bstreet dance\b/i.test(action)) ||
        restrictedSupport.test(brief) || /慢|轻微|简单|舒缓|只做|停留|保持姿势|静止|定格|不要.{0,5}拍|节奏不变|BPM|slow|subtle|gentle|\bhold\b|freeze|only/i.test(brief)) return null;
    count=12;
  }
  // More than eight pairs exceed the row budget. Keep odd totals, very
  // fast counts and short phrases under the writer's own timing instead.
  if (count<6 || count>16 || count%2 || count>4*seconds) return null;
  return Array.from({length:count/2},(_,i)=>Number((seconds*(i+1)*2/count).toFixed(3)));
}

// Only an explicit, numbered change to overall movement range can be
// restored deterministically. Leave limb-specific amounts to the writer.
function halfTravelPhrase(text) {
  const match=/^(?:请|麻烦)?(?:只|仅)(?:改|修改|调整|优化)(?:一下)?第\s*([1-8一二三四五六七八])\s*段[，,。！：:\s]+(?:把|将)?(?:动作|律动)?(?:的)?幅度(?:减半|缩小一半|收小一半|减少一半|缩小到一半)(?=[，,。！\s]|$)/.exec(text.trim());
  return match ? (Number(match[1]) || '〇一二三四五六七八'.indexOf(match[1]))-1 : -1;
}

const repeatedDip=/(?:全是|都是|只会|一直|反复|总在|总是|别再|不要再)(?:在|做|一个|同一个|不断|重复|往下|上下|机械地|用力|身体|往复){0,3}(?:下压|下沉|上下蹲|往下压|耸肩|点头)(?:的?动作)?/;
function rejectsIdleMotion(source,feedback) {
  return repeatedDip.test(feedback) &&
    /没有.{0,12}(?:松弛|个性)|太僵|太硬|呆板|不自然|不松弛|没.{0,4}个性|别再|不要再|太单一|只会/.test(feedback) &&
    !/只改|仅改|不改动作|动作不变|保留动作|要求|我要|必须|希望|需要|改成|继续|只要/.test(feedback) &&
    /听|节拍|律动|摇摆|\b(?:beat|groove|listening)\b/i.test(actionText(source)) &&
    !isDance(actionText(source)+'\n'+feedback);
}
// A battle can be the setting for an idle. Only the actual performance
// requests a dance timeline. Keep edits to a specific moment local.
function battleIdle(action) {
  return idleAction.test(action) &&
    /斗舞|(?:街舞|嘻哈).{0,8}(?:候场|等.{0,4}上场|等待.{0,5}跳舞)|\b(?:dance battle|cypher|battle idle)\b/i.test(action) &&
    !/(?:不要|不想|取消|去掉|不需要|不是).{0,4}(?:斗舞|嘻哈|街舞)|\b(?:without|no) (?:dance )?battle\b/i.test(action);
}
function revisitListening(source,feedback,battle) {
  if(scopedEdit(feedback) || /保留|保持|不变|不动|不改|只要|只做|只需|第.{0,4}秒|前半|后半|开头|结尾|配乐|音量|音效|背景音乐/.test(feedback))return false;
  if(battle && battleIdle(actionText(feedback)))return true;
  const visual=actionText(source);
  return !isDance(visual) && !restrictedSupport.test(visual) &&
    idleAction.test(visual+' '+feedback) && /听.{0,5}(?:音乐|歌|节奏)|随.{0,4}音乐/.test(visual+' '+feedback) &&
    /享受|陶醉|听歌的感觉|跟.{0,3}拍|律动|节奏感/.test(feedback) &&
    /没有|不像|没.{0,4}感觉|不够|不对|缺少|没在|看不出|感受不到/.test(feedback);
}
// A score can "push forward" (低音推进) without a camera push. Only parse
// the authored visual section for camera cues. Keep new instructions separate.
function visualSource(source) {
  return source.replace(/^\s*【参考帧对齐】[\s\S]*?(?=【画面与动作】)/,'')
    .split(/【环境声音】|【背景音乐】|overall_soundscape:|non_diegetic_music:/i)[0];
}
function performanceTiming(intent) {
  const {images,durationSeconds:seconds,prompt,requirements}=intent;
  // Validation feedback can itself mention dialogue or shot labels. It is
  // diagnostic context for the writer, not an instruction to change formats.
  const source=prompt.replace(/\n上一稿被退回的原因：[^\n]*。这次必须改正。$/,'');
  const draft=/【画面与动作】|integrated_multimodal_description/.test(source);
  const tail=requirements.startsWith(source+'\n') ? requirements.slice(source.length+1) : '';
  const sameBrief=!draft && (requirements===source || (!!tail && tail.split('\n').every(line=>/^图\d+：.+/.test(line))));
  const pictureFacts=sameBrief?tail:'';
  const feedback=sameBrief?'':requirements;
  const amplitude=draft&&/^只改整体动作幅度，(收小|放大)。/.exec(feedback)?.[1];
  const enrich=draft&&feedback.startsWith('保留原片节奏，丰富表演。');
  const bounded=draft&&/^只改第[1-8]段，/.test(feedback)&&feedback.endsWith('只改目标动作的描述，开头同步消除冲突，整段连续生成。');
  const visual=visualSource(source);
  // A bound amplitude revision inherits the shot from its source. The
  // reviewer may mention the camera or sound when asking to preserve it.
  const brief=amplitude?visual:visual+'\n'+editScope(feedback);
  // In a locked character shot a hand can pull a prop closer. Ignore only
  // that verb for framing detection, not for writing the action.
  const framing=(amplitude||bounded)&&/镜头固定|固定镜头/.test(visual)
    ? brief.replace(/(手[掌指臂]?[把将][\u4e00-\u9fff]{1,12}?)拉近/g,(match,object)=>
        /镜|机位|画面|主体|人物|角色|视角|景别|焦距|构图|距离/.test(object)?match:object)
    : brief;
  if (!images?.length || seconds>8 || !createH3Format().liveCameraLocked({intent:framing}) ||
      /分镜|转场|切镜|切到|镜头\s*2|\[Shot 2\]|<d>|台词|对白|旁白|配音|说(?:道|出|着)?\s*[：:“「"]|\b(?:cuts? to|montage|dialogue|says?|speaks?|voice[- ]?over)\b/i.test(brief)) return null;
  const spans=Array.from(visual.matchAll(/(\d+(?:\.\d+)?)\s*–\s*(\d+(?:\.\d+)?)\s*(?:秒|s)\s*[:：]/g));
  if (draft && !spans.length) return null;
  const variation=draft && !amplitude && varyDance(source,feedback);
  const battle=battleIdle(actionText(source)+' '+actionText(feedback)) && !restrictedSupport.test(brief);
  const relisten=draft && !rejectsIdleMotion(source,feedback) && revisitListening(source,feedback,battle);
  const retime=relisten || variation || (!scopedEdit(feedback) && restageRequested(feedback)) || /重新编|换动作|重新设计|加速|减速|改节奏|重新分配|retime|restage/i.test(feedback) || requestedBeats(feedback)!=null;
  const ends=spans.map(m=>Number(m[2]));
  const keep=draft && (!retime||amplitude||bounded||enrich) && ends.length<=8 && ends.at(-1)===seconds && spans.every((m,i)=>Number(m[1])===(ends[i-1]||0) && ends[i]>Number(m[1]));
  if(enrich&&keep)return {seconds,ends,enrich:true,halfTravel:-1};
  if(amplitude&&keep)return {seconds,ends,amplitude,halfTravel:-1};
  if(bounded&&keep)return {seconds,ends,bounded,halfTravel:-1};
  const pairs=keep?null:dancePairs(source,feedback,seconds,draft,variation);
  const recompose=draft && !!pairs && rejectsDance(feedback) && !/保持|保留|不变|不要改|不动|keep|preserve/i.test(feedback);
  // Limit contact consistency checks to open briefs without authored support.
  const openDance=pairs?.length>=5 && !draft && source===prompt && !restrictedSupport.test(brief);
  // 这只/一只 as a classifier must not be interpreted as "only".
  const limits=source.replace(/(?:这|那|一|两|三|每)只(?!能|要|用|动|让|想|做|许|改|需)(?=[\u4e00-\u9fff])/g,'');
  const freeListener=!draft && source===prompt && !feedback && idleAction.test(source) &&
    /听.{0,5}(?:歌|音乐|节奏)|随.{0,4}音乐|\blisten\w*\b.{0,24}(?:music|beat|song)/i.test(source) &&
    !restrictedSupport.test(source) && !/停|顿|定格|卡点|急|只|压|点头|重拍|机械|卡拍|脚尖|闭眼|慢|[一二三四五六七八九十0-9]拍|\b(?:stop|pause|hold|sharp|freeze|hit|nod|only|slow|bpm|closed eyes)\b/i.test(limits);
  const restoreEase=draft && rejectsIdleMotion(source,feedback);
  const halfTravel=keep?halfTravelPhrase(feedback):-1;
  const lockReturn=halfTravel>=0 && intent.h3Mode==='first_last' && halfTravel===ends.length-1;
  // The user's activity and clock define the assignment. The writer chooses
  // the motion. Keep scoped corrections on the revision path below.
  const activity=actionText(source)+'\n'+actionText(feedback);
  const redesign=variation && !!pairs && !styleChange(feedback) && !restrictedSupport.test(brief) &&
    (!requestsFloorwork(activity) || monotonousDance.test(feedback));
  // A richer full combination can reuse the overview without copying the
  // timeline beat for beat. Retain it for any requested local preservation.
  const expandDance=redesign && requestedBeats(feedback)!=null && richerDance.test(feedback);
  const interpretDance=redesign && !expandDance && !recompose && requestedBeats(feedback)!=null;
  const freeBattle=battle && !draft && !feedback && !/只|仅|停顿|定格|点头|闭眼|静止|不动|不许|不要|only|still|freeze/i.test(limits);
  // For a short, open acting brief use the same single-call study as for a
  // solo. Keep authored gestures, idles and corrections on their usual paths.
  const reaction=seconds<=2 && sameBrief && !idleAction.test(activity) && !isDance(activity) &&
    /表情|神态|情绪|对手|心情|脸上|反应|角色(?:性格|个性)|\b(?:reaction|expression|emotion|rival)\b/i.test(activity) &&
    !/只|仅|固定表情|面无表情|不动|定格|不许|不要|保持.{0,5}姿势|特效|粒子|图标|\d+\s*[-–~至到]\s*\d|\b(?:only|still|freeze|effects?|particles?)\b/i.test(limits) &&
    !requestedBeats(activity) && !DIRECTED_MOTION.test(activity);
  const autonomous=(relisten || freeBattle) ? 'listen' : (!draft || redesign) && !scopedEdit(feedback) &&
    (isDance(activity)&&pairs&&!restrictedSupport.test(brief)?'dance':freeListener?'listen':reaction?'reaction':'');
  const checkSupport=openDance && !feedback && !/手|掌|臂|翅|支撑|换撑|\b(?:hand\w*|palm\w*|arms?|wings?|support\w*)\b/i.test(source);
  // A genre alone does not specify a count. Respect a count in the source
  // or the requested revision, and leave explicit floorwork on its own path.
  const freestyle=autonomous==='dance' && requestedBeats(activity)==null && !requestsFloorwork(activity);
  const counts=autonomous==='dance'&&!freestyle?pairs.length*2:null;
  const floorSolo=autonomous==='dance'&&requestsFloorwork(styleChange(feedback)||source+'\n'+feedback);
  // Give the transfer and the rotating hold their own movement and accent.
  // Use the existing bilingual phrase format without introducing a draft.
  if (counts && !draft && !feedback && !excludesFloorwork.test(source) && useHeadspinPhrases(danceBrief(source))) {
    return {seconds,counts,sameBrief,pictureFacts,headspinPhrases:true,pairs:null,ends:null,halfTravel:-1};
  }
  const rolling=!!counts && !draft && !feedback && !floorSolo && !excludesFloorwork.test(source) && useWindmillPhrases(danceBrief(source));
  // Number the two tracks together, including battles where the user
  // gives a count but does not explicitly ask for variety.
  const canNumber=!!counts && !floorSolo && !draft && !rolling &&
    !/(?:不要|不用|不必|不要求|不需要|无需).{0,6}(?:多变|丰富|编号|逐拍)/.test(activity);
  const rehearseBattle=canNumber && /斗舞|\bbattle\b/i.test(activity) &&
    !restrictedSupport.test(activity) &&
    !/\b(?:skip|without|no) (?:beat )?(?:numbers|numbering)\b/i.test(activity) &&
    !/(?:不要|不想|无需|不是|取消).{0,5}斗舞|(?:照|保持)原(?:动作|编排|步法)|重复同|\b(?:repeat the same|keep the choreography)\b|\b(?:no|without) (?:a |the )?(?:dance )?battle\b/i.test(activity);
  const numbered=rehearseBattle || (canNumber &&
    /(?:舞蹈|动作|舞步|编舞).{0,4}(?:多变|丰富)|\bvaried (?:moves|dance|steps)\b/i.test(activity));
  return {seconds,autonomous,freestyle,floorSolo,relisten,battle,numbered,rehearseBattle,rolling,redesign,expandDance,interpretDance,counts,lockReturn,sameBrief,pictureFacts,ends:keep?ends:null,pairs:autonomous==='dance'?null:pairs,recompose,checkSupport,restoreEase,halfTravel};
}

// On an open first draft, flag a missing transfer, never substitute the other
// side automatically. An intentional two-hand plant or handoff is legitimate.
function missingHandTransfer(rows) {
  const actions=rows.flatMap(row=>[row.movement.en,row.accent.en]);
  const contact=/\b(left|right) (?:hand|palm) (?:plant\w*|touch\w* down|reach\w* (?:down|to the (?:floor|ground))|brac\w*)\b|\b(?:plant\w*|brac\w*) (?:the |its |his |her )?(left|right) (?:hand|palm)\b/i;
  const release=/\b(?:push\w*|spring\w*|press\w*) (?:off|from) (?:the |its |his |her )?(left|right) (?:hand|palm)\b/i;
  for (const [i,action] of actions.entries()) {
    const launch=release.exec(action);
    if (!launch) continue;
    const approach=actions.slice(Math.max(0,i-2),i).concat(action.slice(0,launch.index)).join(' ');
    const plant=contact.exec(approach);
    if (!plant || (plant[1]||plant[2]).toLowerCase()===launch[1].toLowerCase()) continue;
    if (/\b(?:both|other|switch\w*|transfer\w*|handoff|hands|palms)\b/i.test(approach) ||
        (approach.match(/\b(?:hand|palm)\b/gi)||[]).length!==1) continue;
    return {beat:i+1,hand:(plant[1]||plant[2]).toLowerCase()==='left'?'左':'右'};
  }
  return null;
}

// Only check the moving parts of an explicitly requested floor solo.
// A title, a sound description or feet touching the floor prove nothing.
// Leave the choice of contact, style and timing to the choreographer.
function checkFloorTrack(phrases){
  const actions=lang=>phrases.map(row=>row.movement[lang]).join('\n');
  const en=actions('en'),zh=actions('zh');
  // Reject clear upright-only drafts conservatively. Don't whitelist tricks:
  // unfamiliar movement or anatomy can be evaluated from the actual take.
  const uprightEn=/\b(?:steps?|stepping|shuffle\w*|upright|standing|toprock|bounce\w*|crouch\w*|squat\w*|stamp\w*)\b/i;
  const uprightZh=/踏步|步伐|舞步|侧步|站立|直立|弹跳|下蹲|屈膝|蹲下|踏地/;
  const groundedEn=/\b(?:downrock|floor[ -]?work|support\w*|brac\w*|plant\w*|roll\w*|sweep\w*|spin\w*|bear\w*|inverted|scissor\w*|windmills?|backspins?)\b|\b(?:arms?|hands?|palms?|wings?|head|shoulders?|back|hips?|elbows?|torso)\b[^.!?\n]{0,30}\b(?:floor|ground|down)\b/i;
  const groundedZh=/撑|支地|地板步|贴地|触地|落掌|支点|承重|扫腿|翻滚|倒立|旋转|背旋|风车|剪刀腿/;
  // A standing sweep, a lowered wing or a planted foot can accompany
  // upright steps. Check the level of the body before taking these as proof.
  const stanceOnly=/\b(?:wide stance|standing|upright|toprock)\b/i.test(en) &&
    !/\b(?:low|downrock|floorwork|hips? down|crouch\w*|squat\w*|kneel\w*|knelt|seated|sit\w*|inverted|windmills?|backspins?|flares?|freeze|prone|supine|horizontal|floor|ground)\b/i.test(en) &&
    !/撑|支地|低位|贴地|触地|落掌|支点|承重|翻滚|倒立|背旋|风车|下地|跪|坐|蹲|卧/.test(zh);
  if(stanceOnly||(uprightEn.test(en)&&!groundedEn.test(en))||(uprightZh.test(zh)&&!groundedZh.test(zh))){
    invalidBecause('用户明确要求地板舞，但动作段没有写清下地后的表演。请在中英文 action 中描述身体怎样贴近地面、哪里承重、其余部位如何带着节奏运动，再借力衔接。站立踏步或下蹲不能代替地板舞。');
  }
}

function validateLine(part,required) {
  if (!plain(part) || Object.keys(part).some(k=>!['en','zh'].includes(k)) ||
      ![part.en,part.zh].every(v=>typeof v==='string' && !/[\r\n]|\[Shot\s*\d+\]/i.test(v)) ||
      !!part.en.trim()!==!!part.zh.trim() || (required && !part.en.trim())) invalid();
}

// An overview can mention the groove. A second ordered sequence competing
// with the timed phrases is a concrete drafting error, not a style score.
function sequencesMoves(text) {
  return /(?:接着|随后|紧接着|然后|再(?=带着|顺势|起身|回|落|收|转|跳|压|抬)|最后(?:再|回|收|落)|第[一二三四五六七八九十\d]+拍)|\b(?:followed by|and then|then (?:he|she|it|the|[a-z]+s)\b|and back up|on (?:count|beat) \d+)\b/i.test(text);
}

function composePerformance(pair,{seconds,ends,pairs,counts,checkSupport,halfTravel,lockReturn,battle,numbered}) {
  const rows=pair.phrases;
  if (!Array.isArray(rows) || !rows.length || rows.length>8 || (ends && ends.length!==rows.length)) invalidBecause('动作分段数量无效，局部修改请保持原来的分段。');
  if (pairs && rows.length!==pairs.length) invalidBecause('这段舞需要'+pairs.length+'组连续双拍，每组写两个前后相接的动作。');
  const field='integrated_multimodal_description';
  // Pair each line at the point of writing. A separate translation pass can
  // repeat the English opening or drift from the action the user approves.
  if (Object.hasOwn(pair,'performance')) {
    const keys=['style','silhouette','performance','overall_soundscape','non_diegetic_music'];
    if (Object.keys(pair).length!==keys.length+1) invalid();
    for (const key of keys) validateLine(pair[key],key!=='silhouette');
    for (const lang of ['en','zh']) {
      const en=lang==='en';
      const style=pair.style[lang].trim().replace(/[，,。.]+$/,'');
      const action=pair.performance[lang].trim();
      if ((battle || numbered) && sequencesMoves(action)){
        invalidBecause('开场 performance 只用一句话交代角色、情景、节奏和态度。把先后顺序、具体动作和收尾放回相应的 action，保留分段编排，确保中英文一致。');
      }
      // A revision may omit the private study. It still opens on the situation.
      let intro=en?'From <Picture 1>, ':'<Picture 1> 中，';
      if ((counts||pairs) && requestedBeats(action)==null && !/\b(?:six|eight|ten|twelve|fourteen|sixteen)[ -](?:counts?|beats?)\b/i.test(action)) {
        const count=counts||pairs.length*2;
        intro+=en?'over '+count+' counts, ':'跟着'+count+'拍的节奏，';
      }
      if (!style || /<Picture/i.test(style+action+pair.silhouette[lang])) invalid();
      const sentence=intro+(en?action.replace(/^(The|An|A) /,word=>word.toLowerCase()):action);
      const opening=[/[.!?。！？]$/.test(sentence)?sentence:sentence+(en?'.':'。'),style+(en?'.':'。')];
      pair[en?'modelPrompt':'displayPrompt']={
        [field]:'[Shot 1] '+[...opening,pair.silhouette[lang].trim()].filter(Boolean).join(en?' ':''),
        overall_soundscape:pair.overall_soundscape[lang].trim(),
        non_diegetic_music:pair.non_diegetic_music[lang].trim()
      };
    }
    for (const key of keys) delete pair[key];
  }
  for (const key of ['modelPrompt','displayPrompt']) {
    if (!plain(pair[key]) || typeof pair[key][field]!=='string') invalid();
  }
  const cues=[];
  let start=0;
  for (const [i,row] of rows.entries()) {
    const parts=['movement','accent','acting','response'];
    if (!plain(row) || Object.keys(row).some(k=>k!=='endSeconds' && !parts.includes(k)) || !Number.isFinite(row.endSeconds)) invalid();
    for (const key of parts) validateLine(row[key],key==='movement');
    if (pairs && ['en','zh'].some(lang=>!row.accent[lang].trim() || row.movement[lang].trim()===row.accent[lang].trim())) {
      invalidBecause('第'+(i+1)+'组双拍中，movement 写第一拍，accent 写下一拍的不同动作，中英文都要写全。');
    }
    const end=ends?.[i] ?? pairs?.[i] ?? row.endSeconds;
    if (end<=start || end>seconds || (i===rows.length-1 && end!==seconds)) invalidBecause('各动作的结束秒数必须递增，最后一段结束在所选时长。');
    const range=start+'–'+end;
    cues.push({range,en:row.acting.en.trim(),zh:row.acting.zh.trim()});
    // During revision the writer can copy the original sentence(s) into
    // movement, then translate them again in the structured fields.
    // Match only a contiguous suffix, from the last field backwards.
    let movement=row.movement.zh.trim();
    const included=parts.slice();
    if (ends) for (const key of ['response','acting','accent']) {
      const text=row[key].zh.trim();
      if (!text || !movement.endsWith(text)) continue;
      if (key==='acting' && !row.movement.en.trim().includes(row.acting.en.trim())) continue;
      movement=movement.slice(0,-text.length).trim();
      included.splice(included.indexOf(key),1);
    }
    if (lockReturn && i===halfTravel) {
      // A request to reduce amplitude does not move the supplied endpoint.
      const motion=[row.movement,row.accent].map(part=>part.en+' '+part.zh).join(' ');
      const partial=/\bhalfway (?:back )?(?:to|towards?) (?:the |its |his |her )?(?:neutral|initial|starting|original|opening|resting)\b|(?:摇回|回到|回归|恢复到|回至|回到原位的)(?:了)?一半(?:中立|原|起始|初始|位置|姿势|[，。])/i.exec(motion);
      const full=/\b(?:complet\w* (?:the )?(?:full )?return|(?:return\w*|arriv\w*|settle\w*|land\w*) (?:fully|exactly|all the way)|(?:fully|finally) return\w*)\b|(?:完整|完全|准确|精确)(?:回位|归位|回到|返回|恢复)/i;
      if (partial && !full.test(motion.slice(partial.index+partial[0].length))) {
        invalidBecause('最后一段把回到尾帧的路程减半了。只减小中间动作的起伏幅度，保留完整回程，精确落在原尾帧。');
      }
    }
    const line=lang=>{
      const text=included.map(k=>row[k][lang].trim()).filter(Boolean).join(lang==='en'?' ':'');
      if (i!==halfTravel) return text;
      if (lang==='en') return /\b(?:half|halved)\b|50\s*%/i.test(text) ? text : 'Use half the original range of motion. '+text;
      return /一半|减半|50\s*%/.test(text) ? text : '动作幅度减半。'+text;
    };
    pair.modelPrompt[field]+=' '+range+'s: '+line('en');
    pair.displayPrompt[field]+=' '+range+'秒：'+line('zh');
    start=end;
  }
  if (checkSupport) {
    const gap=missingHandTransfer(rows);
    if (gap) invalidBecause('第'+Math.ceil(gap.beat/2)+'段推起和前面的'+gap.hand+'手落地不在同一侧，缺少换撑。保留原舞种和节奏，写清落手、承重和同侧推起，若换手先交代重心如何交接。');
  }
  delete pair.phrases;
  return cues;
}

// Definitions distinguish neighbouring dance forms. They are never a
// prescribed sequence, and do not override a user’s chosen interpretation.
function movementContext(brief,spotlight){
  return [
    breaking.test(brief)?(excludesFloorwork.test(brief)||/站立步|保持站姿|全程站立|只跳站立|\b(?:toprock|upright only)\b/i.test(brief)
      ?'Toprock is upright, with rhythmic placement across the body and a countering upper body. Translate toprock as 站立步. Choreograph the shape traced by the foot and the weight coming off it.'
      :spotlight
      ?'Breaking: build the groove around the requested technique. In study trace the load from entry through release. Before answering, check the bilingual timed actions against the named technique below. Name it at the moment it happens. If a different skill has taken its place or a limb pushes off without first taking weight, correct that passage. Choose the attitude, musical phrasing and transitions for this performer.'
      :'Breaking: design a memorable battle round. Explore how this anatomy could ride the beat from its stance into moving floorwork. In study imagine the most graphic supported shape this dancer can reach and the momentum that carries them through it. Favour an idea whose change of level and moving support show what makes the genre unique. Adapt to any limits in the request or picture. Technique check: a six-step is floor footwork with weight on the hands as the legs thread around. A freeze needs a believable load-bearing shape.'): '',
    streetDirection(brief)
  ].filter(Boolean).join(' ');
}

// A counted battle can get a second pass within the existing response.
// Only the revised bilingual actions reach H3. Moves and accents are authored per character.
const REHEARSE_BATTLE=[
  'Rehearse and edit your own combination before writing the timeline. In study.mechanics sketch a specific moving groove for this character and style, then a short rough pass of the final phrase by count. In study.silhouette pick the weakest run of counts where the dancer coasts, repeats or starts packing up. Replace it with a stronger answer to the earlier phrase. Name the counts and the new visible paths. Keep the opening pitch about situation and musical attitude.',
  'Write only the revised choreography in action. Let us feel the pulse with the feet hidden and see it again with the upper body hidden. When the support catches the weight, send the free side on a readable counter-path. Develop the same groove through a change in lead, scale or direction that suits the genre. A battle is a conversation: how does this particular dancer answer the rival? Put the attitude in the timing, gaze and follow-through.',
  'Give the closing phrase as much physical detail as the opening. Unless the user asks for a hold, keep dancing through the last count. For a loop the final accent itself lands in the opening shape with energy for the next beat. Save the frame match for the renderer. Keep acting for expression, without a second ending. In the music describe the same pulse over the requested duration.'
].join(' ');

// A lively expression doesn't imply a large displacement. Specify the scale
// in the actual motion fields, including for idles outside the music route.
function idleRange(battle) {
  const scale=battle
    ? 'Keep a compact waiting groove close to the resting height. Let the beat read through timing and attitude, with only a slight shift of balance. Save the big accents for the round.'
    : 'This is a quiet resting loop. Keep the head and pelvis close to their starting height and the trunk close to its resting angle. Treat the resting silhouette as home throughout. Keep planted supports and resting props steady. In a light idle, show even a requested dip as a hint of knee give within a breath, with barely any height change. Describe that small physical motion directly in each cue. Avoid stacking drops of hips, shoulders and head or adding a separate upward bounce. Let expression, attention and overlapping detail carry the energy. When an expression changes briefly, finish that change inside the action that motivates it, leaving the next action visually independent.';
  return scale+' Choose a small, character-specific change that shows what the character feels. Give it clear timing and let a free detail respond a little later. Describe the short travel in both languages in each movement that drives the body. Check that the combined motions still read as waiting. Explicit requests for a different amplitude, contact or stillness take priority.';
}

function directCharacterTake(timing,source,spotlight) {
  const {seconds,counts,autonomous}=timing;
  if(autonomous==='reaction')return '\n\n'+[
    'Direct this '+seconds+' second reaction for the exact reference character. Pitch the occasion and emotional intention in one short performance sentence. Leave all gestures and the return to the timed action. Respect every specified action, restriction and hold.',
    'Write a compact study in Chinese. Read the character’s resting attitude and what just happened. Decide what they want the other party or viewer to feel. Imagine two different physical interpretations within the brief. Which is legible at game size even with the actual face coverings and proportions? Discard the one most easily mistaken for a different emotion. Pick one clear change in the relationship to the target, visible even as a silhouette.',
    'Only the chosen performance reaches H3. Write its physical path in short connected bilingual action sentences. Make the intention readable through the changing orientation, distance or line of attention to the target. A change of pose alone can mean many things. Sustain the specific reaction into its release. Keep feet, grip and secondary motion plausible. Use acting only for visible facial changes. Choose endSeconds from the motion. Match the supplied endpoint through the last action. Preserve the actual background. No new characters, props or cuts.'
  ].join(' ');
  const variation=timing.redesign && !timing.recompose && !timing.expandDance && !timing.interpretDance
    ? 'Read the previous solo to locate the repetition. Identify the groove and the strongest character moment worth keeping. Recompose the rest with contrasting dance phrases from this style. In study compare what the audience sees early, in the middle and late. If the same step or arm pose is just mirrored, sped up or renamed, replace that passage. Change how the dancer takes weight, the path and the timing of the reply. Let the end of one movement launch the next. Keep the original music and duration.' : '';
  if(autonomous==='dance' && !timing.floorSolo){
    const activity=excludesFloorwork.test(source)?source:actionText(source);
    const style=movementContext(activity,spotlight);
    return '\n\n'+[
      'Write performance first. In one compact sentence identify the dancer by the clearest costume cues and pitch the entire combination by dance style, tempo, power and attitude. Aim for 25–40 English words. Reserve individual steps, signature poses and the ending for the timed actions. The reference establishes the opening pose and orientation. Mention the initial view only if clear. Keep anatomy, rendered style, static poses and body-part instructions out of performance. Use style only for the rendering medium and silhouette only for the setting.',
      timing.redesign && timing.recompose?'The user could not recognize a dance. Rebuild the movement from the music and the dancer. Pick a recognizable groove from this dance tradition. Show how its defining action recurs and develops with a clear change in direction, level or syncopation. Preserve the performer, framing and sound. Make the dance unmistakable even in silhouette.':'',
      timing.interpretDance?'Read the full revision in context. In study.mechanics first state what the user wants changed beyond timing. Compare the old and proposed actions at specific counts. Keep the performer, music and anything outside the requested scope. Interpret the count as the musical length. If the dancer already had that many counts and the user wants more movement, the count alone cannot be the edit. Design a different sequence within the groove. Identify the replaced passage, the new physical idea and how it leads out of what you kept. If the old and new silhouettes would match throughout, rewrite that passage before answering. For timing or detail edits keep the dance and change only what was requested. In both action tracks number consecutive counts (1), (2) through the total, aligned with each endBeat. State the physical accent or continuing transfer on each count. A glance or costume motion belongs in acting and cannot substitute for dancing. Keep requested pauses. Check that the second half develops the dance before it resolves.':
      variation,
      timing.expandDance?'Build a richer combination from the original overview. Preserve the performer, genre, character, setting, sound and requested details. Choose a clear physical accent for every requested count. In study map how the dancer takes weight and uses that momentum to change the main step, level and upper-body rhythm across the solo. Within each action, number consecutive counts in parentheses across phrases from (1) to the requested total in both languages. Give each count one short active clause, letting the weight transfer drive the next accent. Vary which body part leads the beat so the feet can keep the groove without needing a new step every time. Include a decisive change of movement in the second half. Write a facial reaction only once, in acting.':'',
      timing.numbered?'In each action field, write consecutive parenthesized counts (1) through ('+counts+') across the whole solo in BOTH languages. Match each group to its endBeat. Each count needs a short, visible physical accent. Vary movement, energy and emphasis across the phrases, with the pulse carrying through changes. Time any hold in the sequence so the final phrase still develops before the return. Check that the action, body part and timing agree in both tracks.':'',
      variation && counts?'For each count, write the visible accent in a short numbered clause in both languages. Which body part executes each action must agree with study in both tracks. Let the musical pulse carry across the groups. Make the last contrast visible before resolving.':'',
      'In study read the character from stance, proportions, face and clothing. Choose its vocabulary and musical phrasing yourself. Could a practitioner identify the style on mute? Rehearse the transition into and out of the strongest readable pose in the fixed view. If clothing or body mass hides the decisive limb, change its visible path or the body angle within the brief. Carry the approach momentum through the actual contact and into the release in both action tracks. Keep the requested skill intact.',
      'Interpret obvious misspellings of dance styles from the context, keeping names, quoted text and artwork lettering intact. In the opening summary include the requested situation and the musical character of the whole performance. Keep competitive intent visible in a battle. Leave all individual moves for the timed phrases.',
      style,
      counts ? 'Fit '+counts+' counts into '+seconds+' seconds. Include the total in performance. A phrase can span multiple counts. Choose phrase lengths from the movement and music. Use cumulative endBeat ending at '+counts+'. Give each count a visible accent within connected actions.'
        : 'Choose the pulse and natural phrase lengths. Use cumulative endSeconds ending at '+seconds+'.',
      timing.rolling ? 'Let support changes set the phrase boundaries. Count the music in study and endBeat, without numbered clauses in action. Connect the last dance step directly to a moving shoulder landing. Show the first face-up slide in its own short phrase. Give the repeated rolls one uninterrupted phrase, the longest of the solo. The stretched legs stay in a wide V, both knees straight and heels reaching apart as the shoulders exchange contact. Use the last pass to carry the dancer onto the feet. Reserve the gaze at the rival for the approach and release so the head can follow the turn. Choose the actual steps and timing yourself.' :
      spotlight && !timing.rehearseBattle && !timing.redesign ? [
        'Make the requested technique the main readable action. Let it lead the performance summary by name. Write its defining path, contacts and release in the action itself. Budget time for the transfer into and out of the move before adding decoration.',
        'Develop the rhythm inside that same technique. If an unrequested step, turn or gesture would obscure the key body part, leave it out. When showcasing standing footwork stay upright throughout unless a drop or floor passage was requested. Preserve all user-specified steps, timing and holds.'
      ].join(' ') :
      timing.rehearseBattle ? REHEARSE_BATTLE :
      timing.recompose && hipHop.test(activity) ? [
        'Let the groove lead. Invent a specific, unmistakable way this dancer puts their whole body into the music. Give that idea the lead in performance and in action. Do not default to a footwork showcase unless requested.',
        'Imagine the dancer with the legs cropped out. Could you still see the pulse, which side takes the weight, the syncopation and the attitude? If not, redesign the dance before writing. Let a planted foot keep carrying the weight while the upper body plays with the beat. Give each accent a visible path, direction and size. Let different parts catch the beat at different moments.',
        'Write short decisive active sentences. Keep cause and response together: finish the landing, the follow-through and its rebound inside the same phrase. Open the next phrase with what that rebound sets in motion. Keep a clear screen direction through the join. Change the groove in the second half without losing it. Dance into the final pose.'
      ].join(' ') : [
        'Write each action as a compact phrase a dancer can perform. Start in motion. Spend the words on what changes and follow each landing through to the next accent. Make the support clear: where the weight lands, how the hips absorb it and the torso answers, which side carries the impulse onward. Link the release to the next move. Show decisive directions in screen space. Use uneven spacing so fast footwork and sustained accents can play off one another. Let expression and a delayed response of an accessory reveal the attitude at a musical accent.',
        'Watch the whole sequence in your mind. If the back half merely mirrors the first, develop the groove into different footwork and an answering upper-body rhythm unless repetition is requested. The last phrase deserves a dance idea as strong as the first. Arrive at the intended end pose through that action. Preserve deliberate holds.'
      ].join(' '),
      'Use natural matched English and Chinese. Only bilingual fields reach the animator. Keep contact sounds faithful to the picture. Describe only the environment in silhouette, with no standing or pose instructions. Leave timestamps, reference labels, camera and technical closure to the renderer.'
    ].filter(Boolean).join(' ');
  }
  const brief=[
    'In performance write one short sentence naming the character, situation, rhythm and attitude. Reserve every gesture, contact change and the ending for the timed actions. Describe the rendering and background only once in their own fields.',
    'Direct a memorable performance from the actual proportions, balance, clothing, mood and setting of this artwork. The user’s instructions take priority. Write study in Chinese before the bilingual shot. Each study entry is a concrete design decision, not a description of the task.',
    autonomous==='listen' && timing.battle?'portrait: how does the dancer feel about their rival while waiting for their turn? mechanics: how does this body carry the beat without starting a routine? silhouette: how can we read both enjoyment and competitive intent on mute?':
    autonomous==='listen'?'portrait: what makes this individual love this music? mechanics: how does that pleasure travel in waves through this particular body? silhouette: what changes between the accents, even at game size?':
    'portrait: read the held pose and face. What does this individual want to show or hide right now? Give that impulse a distinctive physical tell. mechanics: how does this body carry that impulse, where does the weight go, and what follows late? silhouette: describe the strongest readable pose in motion and how it differs from the pose on either side.',
  ];
  if(autonomous==='dance'){
    const activity=actionText(source);
    const form=breaking.test(source)&&!hasStreetStyle(activity)?'BREAKING FLOORWORK':'FLOORWORK in the requested style';
    // A named grounded move can reach this path via 地板动作 or floorwork.
    // Supply its own mechanics without suggesting unrelated upright steps.
    const floorTechnique=streetDirection(activity,{restricted:true});
    if(floorTechnique)brief.push(floorTechnique);
    if(variation)brief.push(variation);
    brief.push(
      'Direct the requested floor dance ('+form+'). Imagine the music first. From the held attitude invent a personal groove. In study describe how the dancer plays with a recurring accent and how that rhythm changes when the support changes. What makes it feel danced even in the moments between tricks?',
      'Carry that groove through the entry, the action down on the floor and the way back out. Give the viewer time to read a changing shape supported near the ground. Show the hips and free limbs travelling around the contact, with the push out answering an earlier accent. Choose your own moves and phrase lengths. Let the face and one loose detail reveal the attitude at the clearest moment.');
    brief.push('Think like a dancer improvising to a break. Hear the track. Choose its vocabulary and musical phrasing yourself. Find authentic material for this body. Name the floor dance in performance. Could a practitioner identify the style from the movement alone?',
      'Fit '+counts+' counts into '+seconds+' seconds. A phrase can span multiple counts. Choose phrase lengths from the movement and music. Use cumulative endBeat for timing, ending at '+counts+'. The renderer adds seconds. In action demonstrate the movement in plain English without reciting beat numbers. Make the accents visible through contrasting paths, levels, spacing or suspension. Spend the available time dancing.',
      'Play the whole solo in your head. If the back half only mirrors the first or winds down early, rediscover the idea from a new direction unless repetition was requested. Let each landing propel the next idea. The last phrase deserves a dance idea as strong as the first. Reach the opening shape through that action instead of spending a phrase resetting.');
  }else if(timing.battle){
    if(!timing.relisten)brief.push(idleRange(true));
    brief.push('Open the shot with this character in a battle-ready hip-hop idle, feeling the beat while watching a rival out of frame and waiting for their turn. Use the reference to choose a personal way of showing confidence, attention and anticipation. Rebuild any passive listening take around this situation. Let a relaxed, unmistakable hip-hop groove continue under the attitude throughout. Design the pulse, changing emphasis and delayed follow-through to fit this body. Keep it small enough to wait in place, feet on their marks, original facing and framing, original cast and scenery. Save traveling steps and show moves for the actual round. Keep the expression engaged through the loop. Carry the rhythm through the seam. Describe audible details and a beat that fit this situation, respecting explicit sound constraints.');
  }else{
    if(timing.relisten)brief.push('The last performance failed to convey enjoyment. Keep the original identity, resting support, framing and sound. Rethink how the character physically enjoys the beat. The old acting and timing are editable, including any long pause or attempt to hide the pleasure.');
    if(!timing.relisten)brief.push(idleRange(false));
    brief.push('This is an ambient game idle lasting '+seconds+' seconds. Protect the relaxed support and facing. Let the rhythm breathe. Pitch the entire shot as this character visibly enjoying music with a continuous, easy groove. Find a repeating pulse the viewer could tap along to on mute. Design it from the picture. Keep the feet at their resting marks. Make the pulse clear at game size without turning the idle into a dance. Let one part start the next impulse while another is still releasing the last. Show the quality of pleasure in the face or bearing and let a loose detail show a delayed response to the beat. Keep the rhythm alive through the last instant and into the first. A single reaction followed by a long hold loses the music. Choose natural endSeconds. Respect any more specific direction.');
  }
  if(autonomous==='listen')brief.push('In the final action keep the personal tell chosen in study visible at the pulse. Check the balance through the reversal as well as the start. If the supports stay planted, let pressure shift within that base. Keep the beat in the music and describe only sound made by actual movement.');
  brief.push('Only the bilingual fields reach the animator. Translate the best idea in study into actual visible movement. Keep the English brief and vivid. Let one action flow through the body and into a believable secondary reaction of the design. Put a revealing change of visible expression or bearing in acting where it belongs. Empty beats need no commentary. The sound of a contact must fit the surface and actual body part. Never assume footwear. Keep visible clothing, surroundings and contacts faithful to the picture. Use natural, faithful Chinese.',
    'Match the supplied endpoints. For a loop, cross the seam in motion. Match the opening pose and momentum unless the user asks to hold. Leave camera setup, timestamps and loop instructions to the renderer.');
  return '\n\n'+brief.join(' ');
}

function performanceDirection(source,feedback,seconds,mode,timing,spotlight) {
  if (timing?.autonomous) return directCharacterTake(timing,source,spotlight);
  if (timing?.enrich) return '\n\n'+[
    'Act out the approved new reaction as the main readable change while keeping the source rhythm underneath. Use the reference character and the same occasion in the opening. Keep the full bilingual phrases array with exact endSeconds '+timing.ends.join(', ')+'. Preserve any original numbered beats.',
    'Make the new action the leading verb of its movement field. Show the change unfolding inside the source movement. Offset its onset or release from the main motion so the character continues acting through the quietest part. Describe a visible progression, not a new pose held until the return. Retain physical support, timing and scale. The expression should tell us why the character reacts. Only keep original details compatible with that action. State each event once. Do not add a second bounce, a camera move, or new props.'
  ].join(' ');
  const faceOnly=timing?.bounded && feedback.includes('\n仅改表情和视线，沿用原肢体动作。\n');
  if (timing?.bounded && (faceOnly || (!/[（(]1[）)]/.test(source) && !isDance(actionText(source))))) {
    const row=/^只改第([1-8])段，/.exec(feedback)?.[1];
    return '\n\n'+[
      'Render one continuous full take. Revise the action in row '+row+' in context. Preserve the other rows, timing, character, setting and audio. Keep the opening focused on the situation. Remove any old action in the opening that conflicts with the edit. Return the full bilingual phrases array with exact endSeconds '+timing.ends.join(', ')+'.',
      feedback.includes('同步理顺相邻表情的状态衔接。')?'The original next facial transition has already happened by the end of the target action. The next acting field MUST contain a complete bilingual continuation. Keep the same resulting expression and timing without any verb of entering that state again. Keep its movement, accent and response unchanged.':'',
      ...(faceOnly?[
        ...(feedback.includes('上一次成片未达到要求。')?[
          'The review describes a failed take, not a new action to perform. Keep the opening about the situation. Put the fix in the acting fields. When the desired state matches the reference, specify its visible degree and shape there, not just the category of expression. For a carried state, repeat the same short positive visual cue on both sides of the reversal, tied to the original movement. Never copy review frame numbers or the failed state into the scene. Keep body timing identical.'
        ]:[]),
        'The edit is facial only. Keep the introduction about the character and occasion, with no facial sequence. In the target acting field alone describe the requested expression in positive visible terms, tied to the original motion. Describe a sustained state as a stable visible feature through the extreme and reversal. Do not temper it, add transient exceptions or repeat rejected cues even in negation. For sustained gaze keep a clear view of both pupils tracking the target with the original head path. Express the original emotion through other features, for example the mouth when the eyes are constrained. Keep acting separate from movement, accent and response. Those three fields will be restored from the original.'
      ]:[
        'Carry momentum from the preceding action into the edited movement and connect naturally to what follows. Lead with the requested visible result and carry it through the original action, including the extremum. Distinguish maintaining a state from entering it late. Keep existing support and body timing. Do not add preparatory business.',
        'For a gaze correction describe visible open eyes and the pupil path to the target while the head moves, unless the request explicitly needs closure. For a held object use the object identified by the user, even if the old text misnamed it. State its visible separation from a body landmark throughout the motion. Use positive spatial descriptions.',
      ]),
      'Keep each field short. Put expression in acting. Leave accent and response empty unless essential. Never repeat the same movement in a second field.'
    ].join(' ');
  }
  // A request to preserve expression or rhythm should not also enter
  // facial direction, timing redesign or the dance composition rules.
  if (timing?.amplitude) {
    const observed=feedback.match(/原片轮廓中心相对开场的主要偏移（全片进度，画面方位）：([^。]+)。/u)?.[1]||'';
    const marks=Array.from(observed.matchAll(/(\d{1,2})%偏([左右上下])/g),([,pct,direction])=>{
      const t=seconds*Number(pct)/100;
      const row=timing.ends.findIndex(end=>end+.02>=t);
      return 'row '+(row+1)+' near '+Number(t.toFixed(2))+'s: '+({左:'screen left',右:'screen right',上:'up',下:'down'})[direction];
    });
    return '\n\n'+[
      'Rescale the whole performance in place. Use one continuous shot and the original bilingual phrases array. Keep exact endSeconds in order: '+timing.ends.join(', ')+'. Preserve the opening situation, character, gaze, framing, background and sound.',
      /[（(]1[）)]/.test(source)?'Keep each original (n) label with its movement in the same row in both languages.':'Write unnumbered prose. No count labels.',
      'Keep the pulse in the rendered take. Make each excursion '+(timing.amplitude==='收小'?'more compact but still clearly moving':'more expansive but controlled')+' within its original duration. Preserve the same weight changes, lift, landing and recoil. Let each motion feed the next. Do not turn side travel into a deeper dip, a follow-through into a new gesture or a small movement into stillness.',
      marks.length?'Observed motion to preserve even if the text omitted it: '+marks.join(' then ')+'. Put those screen directions in movement in the matching rows in English and Chinese. Follow the visible action; outline movement may come from a limb. Describe the moving part only. Do not print percentages, tracking notes, row numbers or times.':'',
      'Use one short sentence per action. Conserve the original expression in acting. Leave accent and response empty unless they carry a distinct original detail. Preserve the loop endpoint.'
    ].filter(Boolean).join(' ');
  }
  const previous=requestedBeats(source);
  const beats=timing?.bounded ? previous : timing?.pairs ? timing.pairs.length*2 : requestedBeats(feedback)??previous;
  const notes=[];
  const revision=feedback && /【画面与动作】|integrated_multimodal_description|【镜头\s*\d+】/.test(source);
  const brief=actionText(source)+'\n'+actionText(feedback);
  const action=styleChange(feedback) || brief;
  const dancing=isDance(action);
  const isolation=dancing && popping.test(action) && !breaking.test(action) && !hipHop.test(action) &&
    !/脚步|舞步移动|移步|移动|滑步|腿|膝|走步|换脚|抬脚|迈步|行进|转圈|跳起|\b(?:travel\w*|walk\w*|mov(?:e|ing) (?:left|right|across)|steps?|slide\w*|glid\w*|footwork|feet|foot|knee\w*|leg\w*|kick\w*|jump\w*)\b/i.test(action);
  const limited=/只(?:许|让|动|眨|做|能|点头|呼吸|摇头)|不(?:要|许|能)?(?:点头|低头|动头)|头(?:部)?(?:保持)?不动|全身静止|完全静止|\b(?:only|motionless|no nodding|head still)\b/i.test(brief);
  const stiff=/生硬|僵硬|呆板|机械感|不够自然|不够生动|\bstiff\b/i.test(feedback || source)
    || /像.{0,3}(?:木偶|提线人偶|机器人)|\b(?:robotic|puppet[- ]?like)\b/i.test(feedback);
  const weakActing=stiff || /不生动|莫名其妙|没感觉|不自然|没用|没什么用|没效果|lifeless/i.test(feedback);
  const fixedFace=/表情不变|面无表情|固定表情|expressionless|fixed expression/i.test(brief);
  const facialEdit=!fixedFace && /眼神|眼睛|眼皮|目光|表情|更拽|再拽|\b(?:gaze|eyes?|expression|cockier)\b/i.test(editScope(feedback));
  const detailEdit=/细节|跟随|惯性|余动|\b(?:details?|follow.through)\b/i.test(feedback);
  const phrasingEdit=/太(?:平均|均匀|规律|刻意|整齐)|(?:别|不要|太)像节拍器|(?:缺少|没有|加点)松弛感|随性(?:一?点|一些)|更随性|律动太死|too (?:even|regular|metronomic)|more laid.back/i.test(feedback);
  const preserveAction=limited || /不改动作|动作不变|保持.{0,6}动作|保留.{0,6}动作|只改|仅改|keep the motion/i.test(feedback);
  const restage=!scopedEdit(feedback) && restageRequested(feedback);
  const recoverGroove=dancing && revision && !preserveAction && rejectsDance(feedback);
  const reviseAction=!preserveAction && (!!timing?.pairs || restage || (weakActing && ((!facialEdit && !detailEdit) || /动作莫名其妙|动作不自然|动作生硬|动作僵硬/i.test(feedback))));
  if (!revision && !preserveAction && !/【画面与动作】|integrated_multimodal_description|【镜头\s*\d+】/.test(source)) {
    notes.push('For character animation, design these '+seconds+' seconds around how this individual experiences the moment here. If a character of the opposite temperament could play the exact same movement with the same timing, personalize the phrasing without changing the task. Mentally play the shot from start to finish. Keep the main action clear throughout. Write how its energy changes over time, with distinct timing for the driver and the response. In both action tracks show how the expression changes with the action when the face is visible and free to move. For visible loose details describe the cause, direction and delayed response on a reversal. Keep fitted items with their attachment. For a loop continue the motion through the join with matching speed, direction, contacts and expression. Respect distinct endpoints and requested pauses.');
    if(mode==='first_last' || mode==='image_video')notes.push('Use Picture 1 for static appearance, pose and facing. In both languages identify the subject by role and reference, then go straight to the action. Skip lists of clothing and appearance. Name a specific garment or accessory only where it visibly participates in an action. Preserve the reference facing without guessing left or right. Specify screen directions for actual travel and forces.');
  }
  if (revision && restage && !preserveAction) {
    notes.push('Replace the rejected movement. Preserve the core activity and any successful qualities. Redesign the actual motion from the character, setting and the latest feedback. Omit the discarded movement from both descriptions.');
  } else if (revision && !preserveAction && !facialEdit && !detailEdit && /^(?:那就|请|麻烦)?(?:继续优化|再优化|再润色|再改进|polish|refine)(?:一下|一点)?[。！! ]*$/i.test(feedback.trim())) {
    notes.push('Keep the recognizable performance and intent. Improve the continuity of effort, timing and natural follow-through within the existing action. Preserve its rhythm and scope.');
  }
  if(beats>0 && beats<=32) {
    notes.push('Fit '+beats+' counts into '+seconds+' seconds. Each count spans '+Number((seconds/beats).toFixed(4))+' seconds. Keep the exact count and any specified cues, repetitions, tempo, holds and ordering.'+(timing?.pairs?' Each count changes the moving silhouette.':' The counts measure time. Motion can carry through several counts.'));
    if(!preserveAction && (!revision || reviseAction || beats!==previous))notes.push('Keep the total explicit in both visual descriptions. Unless individually requested, group the counts into connected ranges with time in seconds. Let the previous release power the next accent.');
  }
  if(!preserveAction && (!revision || reviseAction || beats!==previous)){
    notes.push('For a requested physical performance, silently remove the style name, counts and soundtrack from the draft. Could a viewer recognize the specific activity and the character’s attitude from the moving silhouette alone? If generic, redesign before answering. Keep the scale of the requested activity, including a quiet idle. When asked to dance, choose a signature movement from the requested dance form. Name it in the visual track and develop it through a connected variation. Show the '+(isolation?'impulse travelling between adjacent joints against a steady base':'weight transfer, opposing torso action')+', change of speed, and a character-specific glance or expression on the strongest accent when visible. Cut unrelated tricks.');
    if(mode==='first_last' || mode==='image_video')notes.push('Adapt contacts and their sounds to the visible limbs and actual materials. Preserve the reference facing implicitly. Omit a static pose inventory.');
    if(!recoverGroove && requestsFloorwork(action))notes.push('For floorwork, trace the moving center of mass over planted supports. If it is the main task, devote most of the shot to one connected low travelling phrase. Show where the hips travel close to the ground, the precise path of the free limbs relative to the body, how the support changes and which way the torso faces as a result. Keep the exit connected to the last push.');
  }
  if(!revision && !preserveAction)notes.push('In both languages, lead the visual track with a single active sentence naming the requested action, its exact style, timing and the character’s attitude. Keep that name in the final text. Then describe the visible movement. Weave a reaction of the face and a delayed response of a visible loose detail into the same accent where appropriate.');
  if(revision) {
    if (phrasingEdit && /(?:只|仅)(?:调(?:整)?|改(?:变)?|修改|优化)(?:一下)?(?:动作的?)?(?:节奏|强弱|轻重)|(?:rhythm|timing) only/i.test(feedback)) {
      notes.push('Keep all poses, support contacts, paths, amplitude, expression and soundtrack. Adjust only the timing of the existing motion: contrast a quick arrival with an easy recovery and vary their spacing within the same musical pulse. Respect all user-specified counts and cue times.');
    } else if (phrasingEdit && !preserveAction && !facialEdit && !detailEdit) {
      notes.push('Make the existing motion feel less counted. Preserve the underlying tempo, total counts, direction of attention, character and music. Vary how the effort lands within the phrases: let the main accent arrive decisively and the next answer be smaller or slightly late. Trade a repeated equal bounce for one continuous change of balance where the stance allows. Keep the original travel range. An old draft describing stationary feet is not a user restriction when the correction explicitly frees them. Honor explicit contact and timing constraints.');
    }
    notes.push('Use review observations only to locate the problem. Apply the agreed correction within the existing time span and carry forward the parts that worked. Describe the corrected movement directly in both languages. Reconnect its entry and exit with the surrounding motion. Exclude review notes, sample numbers and diagnostic commentary from the shot.');
    if (reviseAction && !restage && !timing?.pairs) notes.push('The previous performance did not read. Preserve the intended action and constraints. Replace the unmotivated gesture with a specific visible reaction to its trigger. Change the actual path, overlap or rhythm of that gesture, not just adjectives. Keep all unrelated actions intact.');
    if (facialEdit) {
      notes.push('Show the requested attitude through a specific change of gaze direction, eyelid tension or gaze timing. For an eyes-only edit leave the head, body, contacts, amplitude, soundtrack and beat times unchanged. Do not invent eyewear.');
    }
    if (timing?.restoreEase) {
      notes.push('The user wants this listener to loosen up. Replace the repeated dip in the opening and timeline with a different action. Recast the listening habit from the picture. Let the resting line of action, apparent mass and attitude decide which part moves ahead of the music and what catches up late. Show the physical action itself, never write “personal habit” as the action. Keep the original character, contact limits, framing and soundtrack.');
    }
    if (timing?.halfTravel>=0) {
      if (timing.lockReturn) {
        notes.push('The final pose is fixed by Picture 2. Keep the complete return from the previous phrase to that exact endpoint. Halve only the excursion of the intervening gesture around that path, for example the extra height of a rebound. State what travels half as far and what reaches its original mark in full. Preserve timing, contacts and acting verbatim.');
      } else {
        notes.push('Reduce travel in the requested scope to half its former distance. Keep the same leading joint, direction, number of accents, contacts and release. Describe the shorter path in the movement itself, using an observable endpoint. Carry over the original acting lines verbatim unless separately targeted.');
      }
    }
    const revisionTiming=recoverGroove
      ? 'The last take lost its dance groove. Restore a continuous rhythmic weight transfer from the first frame. Keep the style, character, count and user-specified moves. Replace the failed choreography, including incidental holds. Make each landing already drive the next move. Repeat a recognizable rhythm with a change of direction and a playful offbeat answer. Show the delayed shoulders, then let the head and expression answer a strong beat. No pauses for posing or returning to neutral unless explicitly requested.'
      : timing?.pairs ? 'Rebuild the phrasing for the new count. Preserve the original groove and dance style through the changes of support. Replace long balances and early resets with additional dance actions that connect those skills, including the last pair. Preserve the original style, setting, character and loop endpoints.' : restage && reviseAction ? 'Recompose the movement, preserving only explicit timing, the overall duration, identity, scene and endpoints.' : beats && previous && beats!==previous
      ? 'Replace the old count with the new total. Redistribute the existing moves across the same duration, using transitions as accents. Preserve the requested order, identity, camera and endpoints.'
      : 'Preserve other beats and timings verbatim where possible.';
    if (timing?.pairs || (restage && reviseAction)) notes.push(revisionTiming);
    else notes.push('Revise the existing choreography in place. Locate the subject, action and beat first. '+revisionTiming+' For a missed accent sharpen arrival and release. For sliding anchor the support until weight transfers. Apply only the relevant fix and reconnect the edited motion at both ends.');
  }
  if (revision && detailEdit && !timing?.pairs) notes.push('Keep primary movement and timing intact. Update only the requested visible detail, its cause, path and response to changes of speed. Preserve attachment and material properties.');
  if(stiff) {
    notes.push('For stiffness, stagger the initiation, impact and recovery instead of moving every part in unison. In the requested scope only, let visible flexible details trail a reversal, overshoot and settle. For facial acting, let the gaze anticipate a change, a visible expression react to the effort, and the face relax on recovery. Respect any fixed expression or still detail, and use only features present in the reference.');
  }
  if (fixedFace && notes.length) notes.push('Keep the facial expression fixed as requested. Omit any suggested face or eye changes.');
  if (dancing && !revision && limited && popping.test(action) && /只做|\bonly\b/i.test(action)) {
    // Supply only the requested mechanics, without opening a new solo.
    const technique=streetDirection(action,{restricted:true});
    if (technique) notes.push(technique);
  } else if (dancing && !preserveAction && (!revision || reviseAction)) {
    const direction=danceDirection(restrictedSupport.test(brief));
    if (direction) notes.push(direction);
    const street=streetDirection(action,{restricted:restrictedSupport.test(brief)});
    if (street) notes.push(street);
  } else if (dancing && revision && !facialEdit && !detailEdit && !/动作不变|不改动作/.test(feedback)) {
    const edit=actionText(feedback).trim();
    const technique=edit && streetDirection(action,{edit});
    if (technique) notes.push(technique);
  }
  if (timing) {
    notes.push('Write six fields: performance, style, silhouette, phrases, overall_soundscape, non_diegetic_music. Each text is an en/zh pair. The server supplies [Shot 1] and <Picture 1>. In performance write one short sentence about who is doing what, in what situation, with what rhythm and attitude. Keep the story distinct from the visible backdrop and rendering. Reserve the physical details, timing and ending for phrases. Keep the timed acting field independently editable. Put facial expressions there only. Write all head and body motion in movement or accent, including expressive poses. With a hidden face use posture and leave acting empty.');
    if(revision)notes.push('Carry the original situation and purpose into performance in both languages unless the user changes them. If the original opening already states them concisely, reuse that sentence without its reference label. Apply feedback about how to move only in the relevant timed actions. Leave loop and camera instructions to the renderer.');
    notes.push('For a costumed figure, use the performing role plus visible costume instead of repeating a species name in the prompts. Preserve the exact outer head contour. A fitted item covering the head stays smooth, intact and snug through movement. Use the reference for anatomy. Make changes of shape unmistakable in the timed actions.');
    if (!revision || reviseAction) notes.push('Make the character act on something: show where attention goes just before the accent and how it changes after. Read the mood from this pose and setting. Keep fitted parts attached. Let only a visible loose part trail the strongest reversal. Keep facial limits and stillness as requested.');
    if (!preserveAction && (!revision || reviseAction)) {
      notes.push('For characters, infer the impulse from this situation and the resting attitude. Rehearse it at game size from the fixed view. Can we see the leading part clear of the torso and the contact that takes its weight? Adapt the path to actual reach, mass and grip. Show what sets the motion off and how its remaining energy is caught. Preserve intentional occlusion and all stated limits. For objects and scenery omit acting entirely.');
      if (!dancing && !idleAction.test(action) && !/定格|停顿|静止|不动|停住|僵住|保持.{0,5}姿势|\b(?:freeze|pause|hold|motionless|stillness)\b/i.test(brief)) {
        if(!revision && seconds<=2)notes.push('For a brief character reaction, direct it at the actual target of attention. What does this character want that target to understand? Choose a gesture whose meaning survives the costume and viewing angle. If a face is obscured, let the visible body language carry that specific message. Replace an ambiguous generic reaction unless requested. Use one short sentence per event, leaving redundant fields empty. Let the viewer read the attitude before the recovery.');
        notes.push('For a character reaction use the performer and a visible costume cue as the subject. Play through the accent. Imagine the closest wrong interpretation of this reaction with the emotion words removed. What visible change in bearing, timing or expression lets the viewer tell them apart? Put that difference in the timed action and acting. When eyes are hidden use a readable change in posture. For a short reaction spend the available time on the clearest single idea and its follow-through. The occasion alone does not request a dance. Keep specified limits and still parts unchanged.');
      }
    }
    if (idleAction.test(action) && !preserveAction && (!revision || reviseAction)) {
      if(!revision)notes.push(idleRange(battleIdle(action)));
      notes.push('Keep the idle true to the resting pose, activity and energy requested. Preserve quiet parts, contacts, facing and scale unless changed by the user.');
    }
    notes.push('Stage one continuous take. Use one shared phrases array for both languages. The server appends the timed actions. Each row has endSeconds and four en/zh pairs: movement, accent, acting and response. Write connected physical sentences. '+(timing.pairs?'Each row links two moves.':'Describe a single event across the fields, at most one extra short sentence per secondary field.')+' Keep secondary fields short; leave both strings empty if inapplicable. No time labels or shot markers inside a row. Finish at '+seconds+' seconds. Keep the reference endpoint in the last action when supplied.');
    if(timing.ends && /[（(]1[）)]/.test(source) && /^只改第\d+段，/.test(feedback)){
      notes.push('Keep every original (n) count number in its original phrase in BOTH languages, including the closing phrase. Put each count with its action in movement, one short sentence per count. No regrouping or renumbering. Keep expression in acting.');
    } else if(timing.ends && /第\s*[一二三四五六七八九十\d]+\s*拍/.test(feedback) && /[（(]1[）)]/.test(source)){
      notes.push('This is a numbered beat edit. Keep every original (n) label in the same phrase in BOTH languages. Put all numbered clauses in movement, one short sentence per count ending in a full stop. Edit only the requested count, conserving its duration, entry and exit. Make the change visible at that instant without taking time from the adjacent accents. Keep expression in acting. Leave accent and response empty.');
    }
    if (timing.ends) notes.push('This is a local revision. Keep exactly these phrase ends in order: '+timing.ends.join(', ')+'. Copy unchanged Chinese actions verbatim. Keep each separate acting sentence in its original row, including all unchanged eye cues. For a change only to eyes or expression, put the complete replacement facial sentence in acting and leave the other acting sentences identical. Change only the named part of the targeted phrase and translate faithfully. Keep the other contacts, audio and framing.');
    else if (timing.headspinPhrases) {
      notes.push('Keep all '+timing.counts+' musical counts in '+seconds+' seconds. Design the phrasing from the picture and the dancer’s attitude. End the approach with the moving hips tucked over the loaded head. Give sustained Headspin its own timed phrase. In movement describe the inverted body with hips above shoulders and feet high, spinning at full speed around the planted top of the head. Use accent for the force continuing through that same support. Let the next phrase catch the last turn and lead into the dance step. Choose the durations and steps yourself.');
    } else if (timing.pairs) {
      notes.push('Write exactly '+timing.pairs.length+' rows of two successive counts each. Use these endSeconds in order: '+timing.pairs.join(', ')+'. Write the first count in movement and its continuation in accent. Keep explicit choreography and change only the requested aspects.');
    } else notes.push('Place the most expressive accent first on your timeline, then budget its anticipation and release. Group the movement into the fewest connected phrases, typically '+(seconds<=2?'1–2':'2–4')+', at most 8. Contrast their lengths when appropriate. Aim for 15–35 English words per phrase. Spend the final accent arriving at the requested end pose. Keep the rhythm moving through the join for loops.');
  } else if (notes.length && mode!=='multi_reference') notes.push('Return one JSON object with modelPrompt and displayPrompt. Each is a nested object with exactly these three string keys: integrated_multimodal_description, overall_soundscape, non_diegetic_music. No Markdown.');
  return notes.length?'\n\n'+notes.join(' '):'';
}

const DIRECTED_MOTION=/划船|划桨|划水|奔跑|跑步|跑向|冲刺|骑马|骑车|开车|飞向|飞过|游泳|游向|推车|推开|扔|投掷|抛出|踢球|吹风|风吹|刮风|喷水|喷火|水流|河流|瀑布|\b(?:row|rows|rowing|paddl\w*|runs|running|rides|riding|swims|swimming|throws|throwing|wind|flows|flowing)\b/i;
export function holdFraming(intent,model,display) {
  const words=visualSource(intent.prompt)+'\n'+editScope(intent.requirements);
  if(!['image_video','first_last','text_video'].includes(intent.h3Mode)||!createH3Format().liveCameraLocked({intent:words}))return {model,display};
  const hex=/((?:[a-z-]+ ){0,2})(#[0-9a-f]{6})\b/i.exec(model);
  const frame=['image_video','first_last'].includes(intent.h3Mode)&&Array.isArray(intent.images);
  if(!hex&&!frame)return {model,display};
  const mobile=frame && (isDance(actionText(intent.prompt)+" "+actionText(intent.requirements||"")) || /跑步|奔跑|冲刺|跳跃|腾空|翻滚|侧踢|跨步|走路|行走|滑步|\b(?:jump\w*|running|walking|leap\w*)\b/i.test(words))
    && !/位置不动|位置固定|不许移动|固定位置|stay in place|fixed position/i.test(words);
  const locks=[
    ['The camera holds a static shot.', '镜头固定。'],
    ['The camera holds a static shot, keeping the framing of <Picture 1> while the subject performs the requested motion within the frame.', '镜头固定，保持参考图的取景，主体在画面内完成指定动作。'],
    ['The camera holds a static shot, and the subject keeps the size and place it has in <Picture 1>, while the scene around it keeps its own motion.', '镜头固定，主体保持参考图中的大小和位置，周围环境照常运动。'],
    ['The camera holds a static shot, and the subject keeps the size and place it has in <Picture 1>.', '镜头固定，主体保持参考图中的大小和位置。']
  ];
  // Never introduce ambient motion on a solid plate. The shot already
  // describes its colour, or the exact colour lock below will supply it.
  const plate=hex||/纯色背景|绿幕|蓝幕|纯[亮深浅]?\S色?背景|背景.{0,5}纯[色绿蓝白黑]|\b(?:solid|flat|plain|chroma)\b[^.\n]{0,40}\b(?:backdrop|background|screen)\b/i.test(words+'\n'+model.split('overall_soundscape:')[0]);
  const [cameraEn,cameraZh]=locks[mobile?1:!frame?0:plate?3:2];
  const en=[cameraEn,hex?'The whole backdrop is one flat, evenly lit '+(hex[1].replace(/\b(?:hex|of|an?|the|colou?r|backdrop|background)\b/gi,' ').trim().replace(/\s+/g,' ')||'colour')+' ('+hex[2]+', the exact colour of <Picture 1>) from the first frame to the last.':''].filter(Boolean).join(' ');
  const zh=[cameraZh,hex?'整个背景从第一帧到最后一帧都保持同一种均匀的 '+hex[2]+'。':''].filter(Boolean).join('');
  // A writer can put the entire performance after "static shot as ..." or
  // "镜头固定，…". Replace only a standalone lock or our own previous wording.
  const lockEn=/The camera holds (?:a |the )?(?:locked )?static shot(?: and the framing stays stable)?\./i;
  const lockZh=/镜头(?:保持|始终|全程)?(?:固定|静止|锁定)(?:不动|机位)?(?:，构图保持稳定)?。/;
  const putEn=text=>lockEn.test(text)?text.replace(lockEn,en)
    :text.replace(/(integrated_multimodal_description:[^\n]*?)(\s*\n|$)/,(m,body,end)=>body.replace(/\s*$/,'')+' '+en+end);
  const putZh=text=>lockZh.test(text)?text.replace(lockZh,zh)
    :text.replace(/(【画面与动作】\n(?:【镜头 1】)?[^\n]*?)(\n|$)/,(m,body,end)=>body+zh+end);
  for(const [prevEn,prevZh] of locks.slice(1)){
    model=model.replace(prevEn,locks[0][0]);
    display=display.replace(prevZh,locks[0][1]);
  }
  // A list of what the backdrop must not do (不压暗、不变色、无暗角 / no vignette, never darker) made the video model do it: drop it.
  const calmEn=text=>text.replace(/(\b(?:backdrop|background)\b[^.\n]*?)(?:,|;| -)\s*(?:with\s+)?(?:no|never|without|not)\b[^.\n]*\./gi,'$1.');
  const calmZh=text=>text.replace(/(背景[^。\n]*?)[，,；]\s*(?:不|没有|无)(?:压暗|变暗|变色|变灰|出现|会|要)[^。\n]*。/g,'$1。');
  // A revision's source already carries the hold sentence and the writer copies it: keep one.
  const oneEn=text=>hex?text.replace(/\s*The whole backdrop is one flat, evenly lit [^()]*\([^)]*\) from the first frame to the last\./g,''):text;
  const oneZh=text=>hex?text.replace(/整个背景从第一帧到最后一帧都保持同一种均匀的[^。]*。/g,''):text;
  return {model:calmEn(putEn(oneEn(model))),display:calmZh(putZh(oneZh(display)))};
}
