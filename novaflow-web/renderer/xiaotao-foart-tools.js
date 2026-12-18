(function(root){
  'use strict';
  const fail=message=>{throw new Error(message);},copy=v=>JSON.parse(JSON.stringify(v)),sleep=ms=>new Promise(r=>root.setTimeout(r,ms));
  const reviewUncertain=message=>{throw Object.assign(new Error(message),{code:'foart-review-state-uncertain'});};
  let pendingImageReview=null,imageReviewUndo=null;
  const ART_SETTINGS=['provider','cloudImageModel','mode','prompt','negativePrompt','width','height','steps','cfg','seed','randomSeed','count','nsfw','samplingOverrides','loras','localDrawEngine','localQwen21Variant','drawingTask','localTextQuality','localEditStrength','localUiEngine','gptQualityTxt2img','gptQualityImg2img','gptSize','gptCustomWidth','gptCustomHeight','uiRunIntent','uiPreserveLayout','uiLayoutMode','uiNativeEditPrompt','iterationReferenceCount'];
  const artSettings=state=>Object.fromEntries(ART_SETTINGS.filter(key=>state[key]!==undefined).map(key=>[key,state[key]]));
  const contract=()=>root.NovaFlowFoartToolContract;
  const SCOPE='[data-novaflow-art-drawing-host="1"],[data-novaflow-art-ui-host="1"],#novaflow-art-generate-workspace,#novaflow-spine-split-workspace-overlay,#novaflow-spine-split-right-workspace,[data-novaflow-spine-split],#novaflow-audio-studio,[data-novaflow-ai-main-stage="1"],[data-novaflow-ai-resource-card="1"],[data-novaflow-ai-bottom-workspace="1"],[data-nf-color-correction-panel],[data-novaflow-ai-cutout-detail],[data-novaflow-ai-cutout-edit-canvas],[data-novaflow-ai-settings-fields],[data-novaflow-ai-top-mode-tabs],[data-novaflow-ai-generation-panel],[data-nf-ve-shell],.nf-ve-shell,[data-novaflow-ai-tool-heading],[data-novaflow-ai-mode-section="1"],[data-novaflow-ai-prompt-dock],[data-novaflow-ai-mode-controls],[data-novaflow-pose-reference="1"],#novaflow-video-frame-edit-overlay,[data-novaflow-video-frame-edit-panel],[data-novaflow-ai-post-section="1"],[data-novaflow-ui-design-inspector="1"],[data-novaflow-ui-layer-properties="1"],[data-novaflow-ui-design-workspace="1"],.nf-panel,[data-novaflow-spine-split-control-category]';
  const ELEMENTS='[data-novaflow-ai-resource-card="1"],button,input,textarea,select,[role="button"],[role="checkbox"],[role="option"],.nf-panel-header,svg[data-svg],[data-novaflow-spine-split-tool-action],[data-novaflow-selection-tool-canvas],canvas[data-novaflow-ai-cutout-edit-canvas],canvas[data-novaflow-mask-tool-canvas],[data-novaflow-split-canvas-art="1"] canvas,.nf-vm-stage canvas,[data-novaflow-ui-design-block],[data-ui-workbench-block],[data-novaflow-spine-split-control-action]';
  const PRODUCTION_SCOPE='#novaflow-aifx-mvp,.fxm-overlay,#novaflow-png-remove-black-root,#novaflow-mp4-compress-root,#novaflow-video-format-convert-root,#novaflow-image-format-convert-root,#novaflow-spine-atlas-webp-root,#novaflow-spine-viewer-root,[data-novaflow-tools-workspace],[data-novaflow-tools-left-panel],[data-novaflow-tools-entry]';
  const productionTools=()=>Object.values(root.NovaFlowProductionTools||{}).map(t=>t.snapshot()).filter(t=>t.active);
  const uiLayout=()=>{if(!root.NovaFlowUiDesignDrawing?.isActive?.())return null;const node=root.NovaFlowUiDesignBridge?.getAgentLayout?.();return {active:true,selectedBlockId:root.NovaFlowUiDesignDrawing.agentSelection?.()?.blockId,partialEditEngine:'qwen-2.1',id:node?.id,width:node?.data?.canvasSize?.width,height:node?.data?.canvasSize?.height,blocks:(node?.data?.blocks||[]).map(({id,name,purpose,requirements,x,y,width,height})=>({id,name,purpose,requirements,x,y,width,height}))};};
  const particle=()=>{if(!root.document.body?.classList?.contains('novaflow-primary-target-particle')||root.NovaFlowAifxMvp?.isOpen?.())return null;const snapshot=root.NovaFlowParticleAgent?.snapshot?.();return snapshot?{...snapshot,exportSettings:root.NovaFlowParticleExportAgent?.snapshot?.()}:null;};
  const effectIds=new WeakMap();let effectSequence=0;
  // 特效的三种做法（aifx-repaint-runtime MODES）：一张图 + 一句话 / 一段动作视频 + 一句话 / 一段黑底特效换风格
  const EFFECT_MODES=Object.freeze({picture:'图片加特效',video:'视频加特效',restyle:'特效换风格'});
  function effects(){const tool=root.NovaFlowAifxMvp;if(!tool?.isOpen?.())return null;const s=tool.getState(),refs=Array.isArray(s.references)?s.references:s.reference?[s.reference]:[],ref=refs[0]||null,presets=Array.isArray(s.presets)?s.presets:[],attribute=s.attribute??presets[0];if(s.source&&!effectIds.has(s.source))effectIds.set(s.source,'effect-source-'+(++effectSequence));return {active:true,busy:s.isGenerating,status:s.status,detail:s.detail,source:s.source?{id:effectIds.get(s.source),name:s.source.fileName,bytes:s.source.blob?.size,width:s.source.width,height:s.source.height,duration:s.source.duration,frames:s.sourceFrames.length}:null,mode:s.mode||'',modeLabel:EFFECT_MODES[s.mode]||'',sourceKind:s.source?s.icon?'picture':s.motion?'video':'effect_clip':'',picture:s.icon?{name:s.icon.fileName,width:s.icon.w,height:s.icon.h}:null,project:s.spineProject&&s.resources?.includes?.(s.spineProject)?{name:s.spineProject.name,meta:String(s.spineProject.meta||'').slice(0,200)}:null,styles:presets.map(id=>root.NovaFlowAifxRestyleWorkflow?.getPreset?.(id)?.label||id),references:refs.map(r=>({name:r.fileName,materialState:r.materialState})),reference:ref?{name:ref.fileName,materialState:ref.materialState}:null,attribute,attributeLabel:root.NovaFlowAifxRestyleWorkflow?.getPreset?.(attribute)?.label||'',strength:s.strength??root.NovaFlowAifxRestyleWorkflow?.defaultStrengthFor?.(ref?'':attribute,s.lifecycle,Boolean(String(s.supplement||'').trim())),presetStrength:root.NovaFlowAifxRestyleWorkflow?.defaultStrengthFor?.(ref?'':attribute,s.lifecycle,false),shape:tool.detectedShape?.()||null,supplement:s.supplement,count:s.candidateCount,selected:s.selectedCandidate,candidates:s.candidates.map(c=>{if(!effectIds.has(c))effectIds.set(c,'effect-'+(++effectSequence));return {id:effectIds.get(c),seed:c.seed,frames:c.result?.frames?.length||0,...(c.inner?.length?{layers:2,innerBlend:c.innerBlend||'additive'}:{}),...(c.under?{under:true}:{})};}),displayedSource:s.finalProduct?.source};}
  const FORBIDDEN=/登录|登出|退出账号|退出登录|密码|密钥|API\s*Key|充值|购买|会员|授权码|算力.*分享|分享.*算力|(?:清空|删除).*(?:全部|所有|账号|工程|项目)/i;
  const ids=new WeakMap(),elements=new Map(),materials=new Map();let sequence=0,nativePending=null,lastResult=null,lastToolOutput=null;
  const imageIds=new WeakMap();let imageSequence=0;
  function imageIdentity(item){if(!item||typeof item!=='object')return '';const url=item.dataUrl||item.imageUrl||'';let prior=imageIds.get(item);if(!prior||prior.url!==url){prior={url,id:'image-'+(++imageSequence)};imageIds.set(item,prior);}return prior.id;}
  function nativeResultExists(){const s=root.NovaFlowSpineSplitBridge?.getState?.();return !!(lastResult?.nativePartId?(s?.parts||[]).some(p=>p.id===lastResult.nativePartId):lastResult?.nativeSourceIdentity&&s?.source&&imageIdentity(s.source)===lastResult.nativeSourceIdentity);}
  async function rememberNativeResult(){
    const bridge=root.NovaFlowSpineSplitBridge,s=bridge?.getState?.(),part=(s?.parts||[]).find(p=>p.id===s.activePartId)||(s?.parts||[]).at(-1);
    let dataUrl=part?.dataUrl||s?.source?.dataUrl,name=part?.name||part?.label||s?.source?.fileName||'美工结果.png';
    if(root.NovaFlowUiDesignDrawing?.isActive?.()&&bridge?.getUiLayerExport)try{const composite=await bridge.getUiLayerExport('png');dataUrl=composite.dataUrl;name=composite.name;}catch{}
    if(dataUrl)lastResult={id:'native-'+(part?'layer:'+part.id:'source:'+imageIdentity(s.source)),...(part?{nativePartId:part.id}:{nativeSourceIdentity:imageIdentity(s.source)}),name:name.replace(/\.(png|jpe?g|webp)$/i,'')+(/^data:image\/jpeg/.test(dataUrl)?'.jpg':/^data:image\/webp/.test(dataUrl)?'.webp':'.png'),imageUrl:dataUrl};
    return lastResult?{id:lastResult.id,name:lastResult.name}:null;
  }
  let psdSequence=0;
  const importTargets=new WeakMap(),boardSources=new WeakMap();
  function currentProjectLayers(doc){
    const source=boardSources.get(doc),active=root.NovaFlowSpineSplitBridge?.getState?.();
    if(!source||active?.activeSplitSetId!==source.setId)return null;
    const live=new Set(active.parts.map(p=>p.id));
    return new Map([...source.ids].filter(([,id])=>live.has(id)));
  }
  // Resolve only explicit references to a complete version here. Leave the
  // actual art direction and choice of edits to the selected planner.
  function layerRevisionRequest(message){
    const s=String(message||'').trim().replace(/[。！!\s]+$/u,'');
    if(!s||/如果|假如|能否|能不能|是否|可以吗|怎么|建议|考虑|先别|先不|暂不|不要恢复|不要回|不想|别回|[?？]|吗$/.test(s))return null;
    const version='这(?:一)?[稿版]';
    const approval=new RegExp('^'+version+'(?:我)?(?:通过|认可|满意|定了|确认了|就这样定了|可以了|OK)$','i');
    const remember=new RegExp('^(?:请|帮我|我|就|先)*(?:记住|记下|保留|用|选|认可|确认)(?:现在的|当前的?)?'+version+'(?:作为基准|为准|吧|了)?$');
    const clauses=s.split(/[，,。！!\s]+/).filter(Boolean);
    if(approval.test(s)||remember.test(clauses.at(-1))&&clauses.slice(0,-1).every(part=>
      approval.test(part)||/^(?:好的?|可以|就这样|没问题|这(?:一)?[稿版](?:可以|挺好|不错|我确认))$/.test(part)))return {action:'approve'};
    const match=s.match(/^(?:好[的吧]?[，, ]*|我想|帮我|请|那就|还是|先|给我|直接)*(回到|退回到?|恢复到?|还原到?|切回到?|换回|用回|按|基于|对比一下|对比|比较)(?:刚才|之前|我|已经|已|最早|刚刚)*(认可|确认|选定|通过|满意|定好|接受|保留|批准|上一|上上|上|最初|原来|第一|第[一二三四五六七八九十两\d]{1,3})(?:了?的)?(?:那|这)?(?:一)?[版稿](.*)$/u);
    if(!match)return null;
    const [,verb,name,tail]=match;
    const rest=tail.replace(/^(?:的基础上|吧)?[，,。；;：:\s]*/u,'');
    const compare=/^(?:对比|比较)/.test(verb);
    if(compare&&rest&&!/^(?:和|跟|与)(?:现在|这|当前)(?:的|这一)?(?:版|稿)?(?:的变化|的区别|的差别)?$/.test(rest))return null;
    if(!compare&&(/^(?:按|基于)$/.test(verb)&&!rest||/^(?:的|里|中|里面|上面)/.test(rest)||
       tail&&!/^(?:[，,。；;：:\s]|吧|的基础上|再|继续|接着|只|然后|并)/.test(tail)))return null;
    if(rest&&/(?:只看|只说|只讨论|先问|先分析|不要执行|别执行|不执行|不操作|不要动手|先看看|只需分析|不改稿|不改动|不做改动|不要动|别动手|先不动|只是问|仅供参考|讨论一下|先等|先确认|等我确认|是举例)/.test(rest))return null;
    if(!compare&&/(?:还是|或者|或|和|跟|与|回到|退回|切回).{0,8}(?:第[一二三四五六七八九十两\d]+|上一?|认可的那)[稿版]/.test(rest))
      return {action:'choose'};
    const number=name.slice(1);
    const digit=s=>!s?0:s==='两'?2:'一二三四五六七八九十'.indexOf(s)+1;
    const chinese=/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(number);
    const index=/^第/.test(name)?(Number(number)||(chinese?(digit(chinese[1])||1)*10+digit(chinese[2]):digit(number))):
      /^(原来|最初)$/.test(name)?1:null;
    return {action:compare?'compare':'restore',index,back:name==='上上'?2:name.startsWith('上')?1:0,rest};
  }
  // Distinguish an invitation to design the whole composition from a
  // request about a particular property, a critique, or a locked layout.
  function projectDesignBrief(text){
    const brief=String(text||'').split('本次最新要求优先，替换与它冲突的旧描述：').at(-1);
    if(/[?？]|(?:只|仅)(?:能|要|需|想|允许)?(?:改|调|优化|处理|看|说|给|讨论)|建议|先分析|不要动|别动|不许|不改|先不|不需要改|只读|不要改|保持.{0,6}(?:位置|布局|排版)/.test(brief))return false;
    return /界面|版面|布局|构图|画面|页面|整[体张稿]|视觉|\bUI\b/i.test(brief)&&
      /优化|改版|重做|重排|改善|调整|打磨|提升|润色|设计|改好|做成|做好|精修/.test(brief);
  }
  // A requested file is different from a request to inspect a preview.
  // Asking to receive an archive allows a local file link, not a browser
  // download, publication, or sending anything to a named recipient.
  function requestedArchive(text){
    const brief=String(text||'').split('本次最新要求优先，替换与它冲突的旧描述：').at(-1);
    if(/[?？]|(?:只|先)(?:讨论|看看|分析|建议|说|问)|建议|怎么做|如何|能否|可不可以|(?:取消|停止|暂停)|(?:不要|不用|不必|不需要|无需|禁止|先不|暂不|(?<!分)别|不许|不)(?:再|帮我|直接|自动|生成|交付|给我|给|做|要|提供|建|创建|\s)*(?:打包|出包|压缩包|归档|导出|保存|下载|zip)/i.test(brief))return false;
    return /(?:给我|交付|提供|需要|我要|做成|整理成|分成|输出|做|出|各给).{0,24}(?:压缩包|素材包|资源包|文件包|\bzip\b|[一二两三四五\d]个包)|(?:请|帮我|分别|单独|各自|一起|分开|都|给我)打包|打包(?:给我|交付|成|下载)/i.test(brief);
  }
  function requestedProjectPreview(text){
    const brief=String(text||'').split('本次最新要求优先，替换与它冲突的旧描述：').at(-1);
    if(/(?:先不|暂不|不需要|不要|不用|无需|别|不)(?:再|额外|给我|帮我|自动)?(?:生成|给|发|下载|保存|导出|出图|做|执行|提供|修改|预览|PNG)|只(?:看|说|聊|问|讨论|给建议)|先(?:讨论|说说)|给我看|建议|[?？]/i.test(brief))return false;
    return brief.split(/[，。；,;\n]/).some(s=>!/(?:别|不要|无需|不用|先不|不需要|禁止|不必|暂不)/.test(s)&&
      /(?:给我|交付|提供|另给|给一)[^。]{0,36}\bPNG\b\s*(?:预览|文件|整图|图片|成品|$)/i.test(s));
  }
  // A review may refine only targets already delegated to the planner. It
  // cannot introduce a new tool, change membership, resize, or send a file.
  function stalledLayout(brief,steps,board,sourceIds){
    if(!board?.canPlace||board.busy||board.editingTool||!sourceIds?.size||
       !requestedProjectPreview(brief)||!/(?:交稿|交付|发我|出图|导出|给我)前.{0,16}(?:看|检|核|对照|验)|(?:自己|自行|主动).{0,6}(?:检查|核对|验收|看一眼|看下)/.test(brief)||
       !/(?:自己|自行|主动|直接).{0,6}(?:修|改|调|处理)|(?:不合适|不对|有问题|不满意).{0,8}(?:修|改|调)/.test(brief)||
       !/(?:紧凑|居中|对齐|排版|间距|布局|靠拢|重排|排成|排布|位置)/.test(brief)||
       /(?:别|禁止|不许|不用|不要|无需|不必|先不).{0,10}(?:检查|核对|上传|看图|移动|挪|改|调整|修|调用)|原位|位置不变|坐标|像素|\d+\s*px|(?:另外|还要|同时|然后|再)(?:做|给|生成|导出|上传)|\b(?:PSD|JSON)\b/i.test(brief))return;
    const live=new Map(board.layers.map(p=>[p.id,p]));
    const refs=new Map([...sourceIds].map(([key,id])=>[id,key]));
    if(refs.size!==live.size||live.size!==board.layers.length||board.layers.some(p=>!refs.has(p.id)))return;
    const targets=[];
    for(const step of steps){
      if(step.action==='art_action'&&step.name==='export'&&step.format==='png'&&step===steps.at(-1))continue;
      if(step.action!=='art_layer')return;
      if(step.operation==='visibility'&&(step.layerIds||[step.layerId]).every(id=>live.get(id)?.visible===step.visible))continue;
      const p=live.get(step.layerId);
      if(step.operation!=='place'||!p?.movable||!p.visible||p.locked||p.x!==step.x||p.y!==step.y||targets.includes(p.id))return;
      targets.push(p.id);
    }
    if(!targets.length||targets.length>5||board.layers.some(p=>p.visible&&!p.movable))return;
    const boxes=board.layers.filter(p=>p.visible).map(p=>[refs.get(p.id),p.x,p.y,p.width,p.height,targets.includes(p.id)]);
    const center=/(?:整组|一组|整体|画布|画心)[^，。；\n]{0,10}居中/.test(brief)&&
      !/水平|垂直|横向|纵向|偏[左右上下]|[上下左右]方|(?:不要|别|无需|不必|不用|不).{0,4}居中/.test(brief);
    return {targets,boxes,center};
  }
  function checkedLayout(text,review,board){
    const reject=()=>fail('复核没有给出安全有效的新方案，保留画板，未导出。');
    let verdict;
    try{verdict=JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));}catch{reject();}
    if(typeof verdict?.reason!=='string'||!verdict.reason.trim()||verdict.reason.length>180||
       /(?:已(?:经)?(?:调整|完成|下载|修改|导出|保存)|https?:|data:|[<>{}]|\bL\d+\b)/i.test(verdict.reason)||
       !Array.isArray(verdict.positions)||Object.keys(verdict).some(k=>!['decision','reason','positions'].includes(k)))reject();
    const {decision,reason,positions}=verdict;
    if(decision==='ask'&&!positions.length&&/[？?]/.test(reason))return {question:reason};
    if(decision!=='revise'||!positions.length||positions.length>review.targets.length)reject();
    const edits=[],seen=new Set(),visible=board.layers.filter(p=>p.visible);
    if(visible.length!==review.boxes.length||visible.some((p,i)=>!p.movable||
      ![p.x,p.y,p.width,p.height].every((v,j)=>v===review.boxes[i][j+1])))reject();
    const moved=visible.map(p=>({...p}));
    for(const row of positions){
      if(!Array.isArray(row)||row.length!==3)reject();
      const [key,x,y]=row,i=review.boxes.findIndex(b=>b[0]===key),p=moved[i];
      if(!p||!review.targets.includes(p.id)||p.locked||seen.has(key)||![x,y].every(Number.isSafeInteger)||
         x<0||y<0||x+p.width>board.size.width||y+p.height>board.size.height)reject();
      seen.add(key);
      if(p.x===x&&p.y===y)continue;
      Object.assign(p,{x,y});
    }
    // Compute uniform translation from the actual extents. The model
    // chooses the arrangement, the editor enforces an explicit canvas anchor.
    let summary=reason;
    if(review.center&&visible.length===review.targets.length){
      const bounds=(items,axis,size)=>{
        const start=Math.min(...items.map(p=>p[axis]));
        const end=Math.max(...items.map(p=>p[axis]+p[size]));
        return {length:end-start,offset:Math.round((board.size[size]-end-start)/2)};
      };
      const dims=items=>[bounds(items,'x','width'),bounds(items,'y','height')];
      const [w,h]=dims(moved),[oldW,oldH]=dims(visible);
      for(const p of moved){p.x+=w.offset;p.y+=h.offset;}
      if(moved.some(p=>p.x<0||p.y<0||p.x+p.width>board.size.width||p.y+p.height>board.size.height))reject();
      summary='原排布占 '+oldW.length+' × '+oldH.length+' 像素，原方案没有改变画面。重新排布为 '+w.length+' × '+h.length+' 像素，按整组外框居中。';
    }
    for(const [i,p] of moved.entries())
      if(p.x!==visible[i].x||p.y!==visible[i].y)edits.push({action:'art_layer',operation:'place',layerId:p.id,x:p.x,y:p.y});
    if(!edits.length)reject();
    const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*
      Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
    for(let i=0;i<moved.length;i++)for(let j=0;j<i;j++)
      if(overlap(moved[i],moved[j])>overlap(visible[i],visible[j]))reject();
    return {reason:summary,edits};
  }
  function bindImportedLayers(receipt,steps){
    const imported=importTargets.get(receipt);
    importTargets.delete(receipt);
    if(!imported||root.NovaFlowSpineSplitBridge?.getState?.()?.activeSplitSetId!==imported.setId)
      fail('未核实导入后的图层，已保留画板，没有继续编辑或导出。');
    const resolve=id=>imported.ids.get(id)||fail('原稿和画板的图层无法一一对应，没有继续操作。');
    return steps.map(op=>op.action!=='art_layer'?op:Array.isArray(op.layerIds)
      ?{...op,layerIds:op.layerIds.map(resolve)}:{...op,layerId:resolve(op.layerId)});
  }
  function setUploads(files=[]){for(const key of materials.keys())if(key.startsWith('upload-'))materials.delete(key);for(const [i,item] of files.entries())materials.set('upload-'+i,{...item,id:'upload-'+i});}
  // Ordinary previous attachments remain private to the input resolver. A project
  // we have actually read can be selected again within the same live session.
  function setConversationInputs(files=[],canReadProject){
    for(const key of materials.keys())if(key.startsWith('conversation-'))materials.delete(key);
    for(const [i,item] of files.entries())materials.set('conversation-'+i,{...item,id:'conversation-'+i,
      projectCurrent:canReadProject&&/\.psd$/i.test(item.name)?()=>canReadProject(item):null});
  }
  async function referenceDataUrl(item){
    const data=item?.dataUrl||item?.imageUrl;if(/^data:image\/(png|jpeg|webp);base64,/.test(data||''))return data;
    if(typeof root.resolveReferenceDataUrl==='function')return root.resolveReferenceDataUrl(item);
    let file=item?.file;if(!file&&String(data||'').startsWith('blob:'))file=await(await root.fetch(data)).blob();
    if(file&&typeof root.FileReader==='function')return new Promise((resolve,reject)=>{const reader=new root.FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('图片原始字节读取失败'));reader.readAsDataURL(file);});
    fail('图片没有可读取的完整内容');
  }
  const imageTools=['image_format_convert','png_compress','jpg_compress','png_remove_black'];
  // Some mounted editors take a native FileList instead of addFiles.
  // Only expose the capability, never a closed editor's existing batch.
  function availableImageTools(){
    return imageTools.flatMap(name=>{
      const api=root.NovaFlowProductionTools?.[name];
      if(!api?.run||!api.snapshot||!api.addFiles&&!api.files)return [];
      const state=api.snapshot();
      if(!state||state.busy||state.name!==name)return [];
      const formats=api.setFormat?state.settings?.formats?.filter(f=>['png','jpg','webp'].includes(f)):null;
      return [{name,...(formats?.length?{formats}:{})}];
    });
  }
  function materialList(){
    for(const key of materials.keys())if(!key.startsWith('upload-')&&!key.startsWith('conversation-')&&!key.startsWith('tool-result-'))materials.delete(key);
    const state=root.NovaFlowSpineSplitBridge?.getState?.(),partExists=nativeResultExists(),generatedExists=root.__NovaFlowArtGenerate?.state.results?.some(r=>r.id===lastResult?.id);
    for(const result of [partExists||generatedExists?lastResult:null,root.__NovaFlowArtGenerate?.selectedResult?.()])if(result?.id&&result.imageUrl)materials.set('result-'+result.id,{id:'result-'+result.id,kind:'image',name:result.name||'上次成图.png',dataUrl:result.imageUrl});
    for(const part of (state?.parts||[]).slice(0,60))if(part.dataUrl)materials.set('layer-'+part.id+'-'+imageIdentity(part),{id:'layer-'+part.id+'-'+imageIdentity(part),kind:'image',name:(part.name||part.label||'图层').replace(/\.png$/i,'')+'.png',dataUrl:part.dataUrl});
    for(const source of (root.NovaFlowSpineSplitBridge?.getSourceResources?.()||[]).slice(-30))if(source.dataUrl)materials.set('source-'+source.id,{id:'source-'+source.id,kind:'image',name:source.fileName||source.name||'原图.png',dataUrl:source.dataUrl});
    for(const r of root.NovaFlowAudioStudio?.resources?.()||[])if(!r.pending&&r.blob)materials.set('audio-resource-'+r.id,{id:'audio-resource-'+r.id,kind:'audio',name:(r.name||'音频').replace(/\.wav$/i,'')+'.wav',blob:r.blob});
    for(const item of root.NovaFlowAiSequenceAssetBridge?.listResources?.()||[])materials.set('resource-'+item.id,{id:'resource-'+item.id,kind:/\.(wav|mp3|ogg|flac|m4a)$/i.test(item.name)?'audio':/\.(png|jpe?g|webp)$/i.test(item.name)?'image':'video',name:item.name,resourceId:item.id});
    const effect=effects(),candidate=effect?.candidates?.[effect.selected];
    if(candidate?.frames&&root.NovaFlowAifxMvp.getState().result)materials.set('effect-result-'+candidate.id,{id:'effect-result-'+candidate.id,kind:'video',name:candidate.id+'.mp4',effectResultId:candidate.id});
    for(const [name,tool] of Object.entries(root.NovaFlowProductionTools||{}))for(const item of tool.files?.()||[])materials.set('tool-'+name+'-'+item.id,{...item,id:'tool-'+name+'-'+item.id,kind:/\.(atlas|json|skel)$/i.test(item.name)?'tool':/\.(png|jpe?g|webp)$/i.test(item.name)?'image':/\.(wav|mp3|flac|ogg)$/i.test(item.name)?'audio':'video'});
    return [...materials.values()].filter(item=>!item.id.startsWith('conversation-')||item.projectCurrent?.()).sort((a,b)=>Number(b.id===lastToolOutput?.id)-Number(a.id===lastToolOutput?.id)).slice(0,100).map(({id,name,kind,resourceId,summary})=>({id,name,kind,...(resourceId?{resourceId}:{}),...(summary?{summary:String(summary).slice(0,2400)}:{})}));
  }
  function isGallerySource(id,resultIds){
    if(!id?.startsWith('source-'))return false;
    const url=materials.get(id)?.dataUrl;
    return !!url&&root.__NovaFlowArtGenerate?.state.results?.some(row=>row.imageUrl===url&&(!resultIds||resultIds.has(row.id)))===true;
  }
  async function materialFile(id){
    const item=materials.get(id);if(!item)fail('素材已不存在，请重新提供');
    if(item.effectResultId){const current=effects();if(current?.candidates?.[current.selected]?.id!==item.effectResultId)fail('所选特效结果已变化，请重新确认当前结果');const result=await root.NovaFlowAifxMvp.agentResultFile();return new root.File([result.blob],result.name,{type:result.blob.type});}
    if(item.file)return item.file;
    if(item.blob)return new root.File([item.blob],item.name,{type:item.blob.type||'audio/wav'});
    if(item.url){const blob=await(await root.fetch(item.url)).blob();return new root.File([blob],item.name,{type:blob.type});}
    if(item.resourceId){const adapter=root.NovaFlowAiSequenceVideoMergeResourceBridge?.createAdapter?.({allowAudio:true,allowImages:true});if(!adapter)fail('资源解析工具尚未就绪');const descriptor=await adapter.resolveResource(item.resourceId);let file=descriptor.file||descriptor.blob;if(!file&&descriptor.localPath)file=root.NovaFlowWebRuntime?.fileForToken?.(descriptor.localPath)||root.NovaFlowWebRuntime?.videoOutputs?.get?.(descriptor.localPath)?.blob;if(!file&&descriptor.objectUrl)file=await(await root.fetch(descriptor.objectUrl)).blob();if(!file)fail('当前资源没有可读取的原始文件');return new root.File([file],descriptor.fileName||item.name||'resource.mp4',{type:file.type||descriptor.mimeType});}
    const dataUrl=item.dataUrl;if(!/^data:image\/(png|jpeg|webp);base64,/.test(dataUrl||''))fail('素材没有完整图片字节');
    const mime=dataUrl.slice(5,dataUrl.indexOf(';')),blob=await(await root.fetch(dataUrl)).blob();return new root.File([blob],item.name||'result.png',{type:mime});
  }
  function visible(el){if(!el)return false;const r=el.getBoundingClientRect?.(),style=root.getComputedStyle?.(el);return !!(el.isConnected&&r?.width>0&&r?.height>0&&!el.closest?.('[hidden],[aria-hidden="true"],#nf-xiaotao-art-root')&&style?.visibility!=='hidden'&&style?.display!=='none'&&style?.opacity!=='0');}
  // 特效描述: the box the user types in is drawn by the mention tool over the real textarea, which is therefore not "visible";
  // it is still the field the sentence goes into.
  function effectDescription(el){return el?.id==='novaflow-aifx-prompt-supplement'&&visible(el.closest('.aifx-dock-prompt')||el.closest('.aifx-dock'));}
  function fieldLabel(el){
    if(!['INPUT','SELECT','TEXTAREA'].includes(el.tagName))return '';
    let parent=el.parentElement;
    for(let level=0;parent&&level<3;level++,parent=parent.parentElement){const text=String(parent.textContent||'').trim().replace(/\s+/g,' ');if(text&&text.length<=100&&!/^(?:s|ms|px|%|\/s|°|x|y|z|r|g|b|a)$/i.test(text))return text;}
    return '';
  }
  function label(el){const reference=el?.tagName==='BUTTON'&&/^[×✕]$/.test(String(el.textContent||'').trim())?el.closest?.('[data-novaflow-h3-source-id]'):null;if(reference)return '移除'+String(reference.getAttribute('aria-label')||reference.getAttribute('data-novaflow-h3-filename')||'多参引用').slice(0,110);return String(el.getAttribute?.('aria-label')||el.getAttribute?.('title')||el.getAttribute?.('placeholder')||el.labels?.[0]?.textContent||el.getAttribute?.('data-novaflow-spine-split-control-action')||el.getAttribute?.('data-novaflow-spine-split-tool-action')||(["INPUT","SELECT","TEXTAREA"].includes(el.tagName)?el.previousElementSibling?.textContent:"")||el.textContent||el.name||el.id||el.previousElementSibling?.textContent||(el.tagName==='CANVAS'?'当前工具选区画布':'')).trim().replace(/\s+/g,' ').slice(0,120);}
  function catalog(){
    const doc=root.document;if(!doc)return [];
    const candidates=new Set(),mediaOpen=root.NovaFlowAudioStudio?.isOpen?.(),audioOnly=mediaOpen&&root.NovaFlowAudioStudio.sub()==='audio';
    const animationActive=doc.body?.classList?.contains('novaflow-primary-target-animation')&&!mediaOpen;
    const productionActive=!!effects()||productionTools().length>0||doc.body?.classList?.contains('novaflow-primary-target-tools');
    for(const scope of doc.querySelectorAll(audioOnly?'#novaflow-audio-studio':productionActive?PRODUCTION_SCOPE:SCOPE)){if(visible(scope)){if(scope.matches(ELEMENTS))candidates.add(scope);scope.querySelectorAll(ELEMENTS).forEach(el=>candidates.add(el));}}
    if(particle())for(const scope of doc.querySelectorAll('[data-novaflow-template-manager],[data-novaflow-template-popup-layer="1"],[data-novaflow-bottom-controls="1"],[data-novaflow-canvas-bar-button],[aria-label="画布宽度"],[aria-label="画布高度"]'))if(visible(scope)){if(scope.matches(ELEMENTS))candidates.add(scope);scope.querySelectorAll(ELEMENTS).forEach(el=>candidates.add(el));}
    const skeletonFrame=animationActive?doc.querySelector('#novaflow-skeleton-editor-frame'):null;
    if(skeletonFrame&&visible(skeletonFrame))skeletonFrame.contentDocument?.querySelectorAll('button,input,select,textarea,.row[data-key],.row.node,canvas#overlay,.wrow[data-bone]').forEach(el=>candidates.add(el));
    const viewer=doc.querySelector('#novaflow-spine-viewer-root:not([hidden]) iframe');
    if(viewer&&visible(viewer))viewer.contentDocument?.querySelectorAll('button,input,select,textarea').forEach(el=>candidates.add(el));
    if(!audioOnly)for(const scope of doc.querySelectorAll('[data-novaflow-ai-video-merge-workspace="1"],.nf-ve-panel'))if(visible(scope))scope.querySelectorAll(ELEMENTS).forEach(el=>candidates.add(el));
    // Only Foart-owned production dialogs; never account, browser or OS dialogs.
    for(const scope of doc.querySelectorAll('[role="dialog"],[id*="dialog"],[class*="dialog"],[class*="modal"],.aifx-library,[data-novaflow-export-modal-root="1"]')){
      if(scope===doc.body||scope===doc.documentElement||scope.id==='root')continue;
      if(visible(scope)&&(/art|image|split|canvas|mask|upscale|outpaint|video|audio|ui-design|object-transfer|pose|aifx|export/.test(scope.id+' '+scope.className)||scope.matches('[data-novaflow-export-modal-root="1"]'))&&!FORBIDDEN.test(scope.getAttribute('aria-label')||''))scope.querySelectorAll(ELEMENTS).forEach(el=>candidates.add(el));
    }
    // 帮助 under 导出 (foart-shortcut-help.js): the button everywhere, and its own list while it is open.
    const help=doc.querySelector('#foart-shortcut-help');if(help&&!help.hidden)help.querySelectorAll('button').forEach(el=>candidates.add(el));else{const entry=doc.querySelector('[data-novaflow-primary-help-entry="1"]');if(entry&&visible(entry))candidates.add(entry);}
    elements.clear();const result=[];
    const activeModal=[...doc.querySelectorAll('[role="dialog"][aria-modal="true"],[data-novaflow-export-modal-root="1"]'),...(skeletonFrame?.contentDocument?.querySelectorAll('[role="dialog"],.mask .dialog,.modal,#menu')||[])].filter(el=>visible(el)&&!el.closest('#nf-xiaotao-art-root')).at(-1);
    const modalScope='[role="dialog"],[data-novaflow-export-modal-root="1"],.fxm-overlay,.aifx-library,#menu';
    const orderedCandidates=[...candidates].sort((a,b)=>Number(!!b.closest(modalScope))-Number(!!a.closest(modalScope)));
    for(const el of orderedCandidates){
      if(skeletonFrame&&el.ownerDocument!==skeletonFrame.contentDocument&&!el.closest('#foart-shortcut-help')){const r=el.getBoundingClientRect(),f=skeletonFrame.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;if(x>=f.left&&x<=f.right&&y>=f.top&&y<=f.bottom)continue;}
      // A modal covers the workspace in the real UI. Do not offer covered
      // sidebar actions as an alternative to confirming its current fields.
      if(activeModal&&!activeModal.contains(el))continue;
      const file=el.type==='file',exposed=visible(el)||effectDescription(el)||file&&(visible(el.parentElement)||productionActive&&!!el.closest(PRODUCTION_SCOPE)||!!viewer&&el.ownerDocument===viewer.contentDocument||!!skeletonFrame&&el.ownerDocument===skeletonFrame.contentDocument);
      if(result.length>=240||!exposed||el.closest('#novaflow-web-account-header,[class*="auth"],[id*="auth"],[class*="account"],[id*="account"],[class*="login"],[id*="login"]')||['password','hidden'].includes(el.type))continue;
      const animationCanvas=!!skeletonFrame&&el.ownerDocument===skeletonFrame.contentDocument&&el.tagName==='CANVAS'&&el.id==='overlay';
      const artMaskCanvas=el.matches('canvas[data-novaflow-mask-tool-canvas]');
      const artSelectionCanvas=el.matches('canvas[data-novaflow-selection-tool-canvas]');
      if(el.tagName==='CANVAS'&&root.getComputedStyle?.(el)?.pointerEvents==='none')continue;
      const penCanvas=el.tagName==='CANVAS'&&!artMaskCanvas&&!artSelectionCanvas&&!!el.closest('[data-novaflow-split-canvas-art="1"]');
      if(penCanvas&&!root.NovaFlowSpineSplitBridge?.getState?.()?.penTool?.active)continue;
      const videoMaskCanvas=el.tagName==='CANVAS'&&!!el.closest('.nf-vm-stage');
      if(videoMaskCanvas&&doc.body?.getAttribute('data-nf-ve-masking')!=='1')continue;
      const makerCanvas=el.matches('svg[data-svg]');
      const title=animationCanvas?'骨骼动画原生画布（与当前画板预览坐标一致）':makerCanvas?'特效模板轮廓画布':effectDescription(el)?'特效描述（一句话说要什么特效）':file?(el.getAttribute('aria-label')||el.accept||'原生素材输入'):el.getAttribute('data-novaflow-ai-resource-card')==='1'?'加载资源：'+String(el.textContent||'').replace(/^×/,'').slice(0,110):artMaskCanvas?'美工蒙版画布（原图坐标）':artSelectionCanvas?'美工局部选区画布（原图坐标）':penCanvas?'钢笔轮廓画布':videoMaskCanvas?'视频蒙版画布':label(el)||fieldLabel(el);if(!title||FORBIDDEN.test(title)||el.tagName==='A')continue;
      let id=ids.get(el);if(!id){id='control-'+(++sequence);ids.set(el,id);}elements.set(id,el);
      const tag=el.tagName?.toLowerCase(),role=el.getAttribute('role');
      const kind=file?'file':tag==='canvas'||makerCanvas?'canvas':tag==='select'?'select':tag==='textarea'?'textarea':['checkbox','radio'].includes(el.type)||role==='checkbox'?'checkbox':tag==='input'?'input':'button';
      const row={id,label:title,kind,disabled:!!el.disabled||!!el.readOnly||el.getAttribute('aria-disabled')==='true',dialog:!!el.closest('[role="dialog"],[id*="dialog"],[class*="dialog"],[class*="modal"]'),section:label(el.closest('.nf-panel')?.querySelector('.nf-panel-header')||el.closest('[role="dialog"]')||{textContent:''})};
      if(particle()&&['input','select','checkbox'].includes(kind))row.group=fieldLabel(el);
      if(el.closest('[data-novaflow-art-generate-prompt-kind="positive"]')&&['textarea','input'].includes(kind))row.purpose='image_prompt';
      else if(el.closest('[data-novaflow-ai-prompt-kind="positive"]')&&['textarea','input'].includes(kind))row.purpose='video_prompt';
      if(el.hasAttribute?.('aria-expanded'))row.expanded=el.getAttribute('aria-expanded')==='true';
      if(el.hasAttribute?.('data-novaflow-tools-entry')){
        row.navigation='tool';
        row.pressed=el.getAttribute('data-novaflow-tools-entry-active')==='1';
      }else if(el.matches('.nf-panel-header,[data-novaflow-spine-split-control-category-toggle]'))row.navigation='panel';
      if(el.matches('.nf-panel-header')&&!el.hasAttribute('aria-expanded'))row.expanded=visible(el.nextElementSibling);
      if(el.hasAttribute?.('data-novaflow-ai-resource-id')){row.resourceId=el.getAttribute('data-novaflow-ai-resource-id');row.pressed=el.getAttribute('data-novaflow-ai-resource-card-active')==='1';}
      if(el.hasAttribute?.('aria-pressed'))row.pressed=el.getAttribute('aria-pressed')==='true';
      if(skeletonFrame&&el.ownerDocument===skeletonFrame.contentDocument&&el.hasAttribute?.('data-selected'))row.pressed=el.getAttribute('data-selected')==='1';
      if(el.closest?.('[data-track-id]'))row.trackId=el.closest('[data-track-id]').getAttribute('data-track-id');
      if(penCanvas)row.pointerMode='points';
      if(kind==='canvas'){row.width=el.width;row.height=el.height;}
      if(animationCanvas)row.surface='animation';
      if(artMaskCanvas||artSelectionCanvas){const rect=el.getBoundingClientRect();row.displayWidth=rect.width;row.displayHeight=rect.height;row.brushSizeUnit='screen_pixels';row.sourcePixelsPerBrushPixel=el.width/Math.max(1,rect.width);}
      if(mediaOpen&&root.NovaFlowAudioStudio.sub()==='video'&&!el.closest('.nf-ve-shell,[data-nf-ve-shell],#novaflow-video-frame-edit-overlay,[data-novaflow-ai-cutout-detail]')&&el.closest('[data-novaflow-ai-generation-panel],[data-novaflow-ai-prompt-dock],[data-novaflow-ai-mode-controls],[data-novaflow-ai-settings-fields],[data-novaflow-ai-bottom-workspace]'))row.scope='video_generation';
      if(el.type==='range'&&Number(el.min)===.2&&Number(el.max)===5&&el.closest('[data-novaflow-ai-bottom-workspace]'))row.label='视频时间轴缩放';
      if(makerCanvas&&root.__NovaFlowFxMakerOpen?.state?.drawing)row.pointerMode='points';
      if(['input','textarea','select'].includes(kind))row.value=String(el.value||'').slice(0,12000);
      if(kind==='checkbox')row.value=el.checked??el.getAttribute('aria-checked')==='true';
      if(tag==='select')row.options=Array.from(el.options).map(o=>({value:o.value,label:o.textContent,disabled:o.disabled}));
      if(file){row.accept=el.accept||'';row.multiple=!!el.multiple;}
      if(el.getAttribute('data-novaflow-ai-tool-heading')==='frame-edit'&&!root.NovaFlowVideoFrameEditTool?.isOpen?.()&&root.NovaFlowVideoFrameEditTool?.canOpen?.()===false)row.disabled=true;
      if(['number','range'].includes(el.type)){row.type=el.type;for(const key of ['min','max','step'])if(el.getAttribute(key)!==null&&Number.isFinite(Number(el[key])))row[key]=Number(el[key]);}
      if(el.type==='color')row.type='color';
      if(el.matches('[data-novaflow-timeline-time-display]')||el.type==='range'&&el.closest('[data-novaflow-bottom-controls="1"]')&&el.parentElement?.querySelector('[data-novaflow-playback-icon]')){row.volatile=true;row.label='预览播放时间（秒）';row.purpose='preview_time';}
      if(particle()&&el.querySelector('.fa-copy'))row.label='复制当前粒子系统';
      result.push(row);
    }
    return result;
  }
  function imageBinding(rt){return JSON.stringify({settings:artSettings(rt.state),referenceSizeFillPending:rt.state.referenceSizeFillPending??null,references:(rt.references?.()||[]).map(r=>r&&({identity:imageIdentity(r),drawingRole:r.drawingRole??null,role:r.role??null,name:r.name??null,width:r.width??null,height:r.height??null,sourceResultId:r.sourceResultId??null})),result:rt.selectedResult?.()?.id});}
  // Descriptors only: source selection never reads or uploads image bytes.
  const prepareUploadReferenceTransaction=(()=>{
// Isolated prototype: one user-confirmed prompt + reference insertion.
// The caller must supply a project/selection guard; this is not a published API.
const MAX=20*1024*1024;
const ROLES=new Set(['subject','style','pose','background','material','color','composition','lighting','object','result','output','attachment','reference']);
const UI_ROLES=new Set(['layout','style','content','asset','combined','color','material','character','subject','reference']);
const KEYS=['provider','mode','prompt','negativePrompt','width','height','gptSize','gptCustomWidth','gptCustomHeight','referenceSizeFillPending','count'];
const META=['dataUrl','name','role','drawingRole','width','height','sourceResultId'];
const stateValue=s=>Object.fromEntries(KEYS.map(key=>[key,s[key]]));
const refValue=r=>r?Object.fromEntries(META.map(key=>[key,r[key]])):null;
const encode=x=>JSON.stringify(x);
const fail=m=>{throw new Error(m)};

async function prepareUploadReferenceTransaction({runtime:rt,uploads,isProjectCurrent,decodeImage,replaceExisting=false,uiReferenceOnly=false}){
  if(!rt||typeof isProjectCurrent!=='function'||typeof decodeImage!=='function'||
     typeof rt.references!=='function'||typeof rt.referenceLimit!=='function'||typeof rt.setReference!=='function'||typeof rt.isReferenceSizePending!=='function'||
     typeof rt.captureAgentPreparedSnapshot!=='function'||typeof rt.replaceAgentPrepared!=='function'||
     typeof rt.restoreAgentPrepared!=='function'||typeof rt.isAgentPreparedReplacementCurrent!=='function')fail('reference-transaction-unavailable');
  if(uiReferenceOnly&&(typeof rt?.isAgentPreparedSnapshotEmptyAndCurrent!=='function'||
      root.NovaFlowUiDesignDrawing?.isActive?.()!==true||rt.captureContext?.()?.generationSurface!=='ui'))fail('UI reference context unavailable');
  const uiContextCurrent=()=>!uiReferenceOnly||(root.NovaFlowUiDesignDrawing?.isActive?.()===true&&rt.captureContext?.()?.generationSurface==='ui');
  if(!Array.isArray(uploads)||uploads.length<1||uploads.length>3)fail('invalid-reference-count');
  if(rt.state?.mode!=='img2img'||rt.state.running||rt.state.referenceSizeFillPending||isProjectCurrent()!==true)fail('reference-context-unavailable');
  const originalRefs=rt.references().slice(),originalRef=rt.state.reference,originalState=stateValue(rt.state);
  const originalPresence=Object.fromEntries(KEYS.map(key=>[key,Object.hasOwn(rt.state,key)])),hadReference=Object.hasOwn(rt.state,'reference');
  const originalObjects=originalRefs.slice(),originalMeta=encode(originalRefs.map(refValue));
  const limit=rt.referenceLimit();if(!Number.isSafeInteger(limit)||limit<1||limit>16)fail('invalid-reference-limit');
  const existing=originalRefs.filter(Boolean);
  if(existing.length&&replaceExisting!==true)fail('replacement-confirmation-required');
  if(originalRefs.slice(3).some(Boolean)||uploads.length>Math.min(limit,3))fail('reference-capacity-unsupported');
  const slots=Array.from({length:uploads.length},(_,i)=>i);
  // Preserve exact old objects/metadata and never revoke a blob which might be
  // shared elsewhere. This initial replacement path accepts only data URLs.
  const originalFull=JSON.stringify(originalRefs);
  const noPending=()=>originalRefs.every((ref,index)=>!ref||!rt.isReferenceSizePending(index,ref.dataUrl))&&sources.every((image,index)=>!rt.isReferenceSizePending(index,image.dataUrl));
  if(existing.some(ref=>typeof ref.dataUrl!=='string'||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(ref.dataUrl)))fail('原参考图无法安全保存或解码，未提交或扣费');
  if(existing.reduce((total,ref)=>total+Math.ceil(ref.dataUrl.length*3/4),0)>MAX)fail('原参考图过大，暂不能安全替换，未提交或扣费');
  const preparedSnapshot=rt.captureAgentPreparedSnapshot();
  if(uiReferenceOnly&&!rt.isAgentPreparedSnapshotEmptyAndCurrent(preparedSnapshot))fail('UI drawing preparation is not empty');
  const preparedCurrent=()=>!uiReferenceOnly||rt.isAgentPreparedSnapshotEmptyAndCurrent(preparedSnapshot)===true;
  const isOriginal=()=>{
    try{const current=rt.references();return isProjectCurrent()===true&&uiContextCurrent()&&preparedCurrent()&&!rt.state.running&&encode(stateValue(rt.state))===encode(originalState)
      &&noPending()&&rt.referenceLimit()===limit&&rt.state.reference===originalRef&&current.length===originalObjects.length&&current.every((x,i)=>x===originalObjects[i])&&encode(current.map(refValue))===originalMeta&&JSON.stringify(current)===originalFull;}
    catch{return false;}
  };
  // Validate every previous source before any side effect. A failed decode or
  // changing workspace never replaces even a single original slot.
  const sources=uploads.map(image=>Object.freeze({id:image?.id,role:image?.role,dataUrl:image?.dataUrl,name:image?.name}));
  if(uiReferenceOnly&&(sources.some(image=>typeof image.id!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(image.id))||new Set(sources.map(image=>image.id)).size!==sources.length))fail('invalid-reference-identity');
  for(const ref of existing){const size=await decodeImage(ref.dataUrl);if(!isOriginal())fail('reference-context-changed');
    if(!size||!Number.isSafeInteger(size.width)||!Number.isSafeInteger(size.height)||size.width<1||size.height<1)fail('原参考图无法安全保存或解码，未提交或扣费');}
  let total=0;
  const copies=[];
  for(const image of sources){
    if(!image||typeof image!=='object'||!(uiReferenceOnly?UI_ROLES:ROLES).has(image.role)||typeof image.dataUrl!=='string')fail('invalid-reference-role');
    const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image.dataUrl);
    if(!match||match[2].length%4)fail('invalid-reference-format');
    const bytes=match[2].length/4*3-(match[2].endsWith('==')?2:match[2].endsWith('=')?1:0);total+=bytes;
    if(bytes<1||total>MAX)fail('invalid-reference-size');
    const size=await decodeImage(image.dataUrl);if(!isOriginal())fail('reference-context-changed');
    if(!size||!Number.isSafeInteger(size.width)||!Number.isSafeInteger(size.height)||size.width<1||size.height<1||size.width>32768||size.height>32768)fail('reference-decode-failed');
    copies.push({...(uiReferenceOnly?{id:image.id}:{}),name:String(image.name||'reference').slice(0,180),dataUrl:image.dataUrl,role:image.role,drawingRole:image.role,width:size.width,height:size.height});
  }
  if(!isOriginal())fail('reference-context-changed');
  let phase='ready',undoToken=null,appliedState=null,appliedRefs=null,appliedMeta=null,appliedReference=null;
  function restoreOriginal(){rt.state.references=originalRefs.slice();if(hadReference)rt.state.reference=originalRef;else delete rt.state.reference;
    for(const [key,value] of Object.entries(originalState)){if(originalPresence[key])rt.state[key]=value;else delete rt.state[key];}}
  function isApplied(){try{const refs=rt.references();return isProjectCurrent()===true&&uiContextCurrent()&&preparedCurrent()&&!rt.state.running&&encode(stateValue(rt.state))===encode(appliedState)
    &&noPending()&&JSON.stringify(originalRefs)===originalFull&&rt.referenceLimit()===limit&&rt.state.reference===appliedReference&&refs.length===appliedRefs.length&&refs.every((x,i)=>x===appliedRefs[i])&&encode(refs.map(refValue))===appliedMeta&&(uiReferenceOnly||rt.isAgentPreparedReplacementCurrent(undoToken)===true);}catch{return false;}}
  return Object.freeze({
    ...(uiReferenceOnly?{requestReferences:Object.freeze(copies.map(ref=>Object.freeze({id:ref.id,role:ref.role,dataUrl:ref.dataUrl})))}:{}),
    apply({prompt,negativePrompt,createPrepared}){
      if(phase!=='ready'||!isOriginal()||typeof prompt!=='string'||!prompt.trim()||typeof negativePrompt!=='string'||(!uiReferenceOnly&&typeof createPrepared!=='function'))fail('reference-context-changed');
      let expectedState=stateValue(rt.state),expectedRefs=rt.references().slice(),expectedMeta=encode(expectedRefs.map(refValue)),expectedReference=rt.state.reference;
      const matchesExpected=()=>{try{const refs=rt.references();return isProjectCurrent()===true&&uiContextCurrent()&&preparedCurrent()&&!rt.state.running&&encode(stateValue(rt.state))===encode(expectedState)&&noPending()&&rt.referenceLimit()===limit&&rt.state.reference===expectedReference&&refs.length===expectedRefs.length&&refs.every((x,i)=>x===expectedRefs[i])&&encode(refs.map(refValue))===expectedMeta;}catch{return false;}};
      try{
        for(let i=0;i<slots.length;i++){
          rt.setReference(slots[i],copies[i]);
          while(expectedRefs.length<=slots[i])expectedRefs.push(null);
          expectedRefs[slots[i]]=copies[i];
          if(slots[i]===0)expectedReference=copies[i];
          if(slots[i]===0){const pending=rt.state.referenceSizeFillPending;if(pending!==originalState.referenceSizeFillPending&&pending!==''&&pending!==copies[i].dataUrl)fail('reference-commit-unconfirmed');expectedState.referenceSizeFillPending=pending;}
          expectedMeta=encode(expectedRefs.map(refValue));
          if(!matchesExpected())fail('reference-commit-unconfirmed');
        }
        // Remove any old trailing slots after installing the uploaded images.
        // Every original item was verified as a data URL, so no shared blob is revoked.
        if(replaceExisting){for(let index=slots.length;index<Math.min(limit,3);index++){
          if(!expectedRefs[index])continue;
          rt.setReference(index,null);expectedRefs[index]=null;expectedMeta=encode(expectedRefs.map(refValue));
          if(!matchesExpected())fail('reference-commit-unconfirmed');
        }}
        // Image dimensions were decoded before commit, and
        // no previous size-fill was pending. Do not schedule a new fill.
        rt.state.referenceSizeFillPending=originalState.referenceSizeFillPending;expectedState.referenceSizeFillPending=originalState.referenceSizeFillPending;
        rt.state.prompt=prompt;rt.state.negativePrompt=negativePrompt;expectedState.prompt=prompt;expectedState.negativePrompt=negativePrompt;
        if(!matchesExpected())fail('reference-commit-unconfirmed');
        if(!uiReferenceOnly){
          const prepared=createPrepared({references:rt.references().slice(),slots:slots.slice()});
          if(!matchesExpected())fail('reference-commit-unconfirmed');
          undoToken=rt.replaceAgentPrepared(preparedSnapshot,prepared);
          if(!matchesExpected())fail('reference-commit-unconfirmed');
        }
        appliedState=stateValue(rt.state);appliedRefs=rt.references().slice();appliedMeta=encode(appliedRefs.map(refValue));appliedReference=rt.state.reference;
        if(!isApplied())fail('reference-commit-unconfirmed');phase='applied';return {slots:slots.slice()};
      }catch(error){
        if(!matchesExpected())fail('reference-rollback-unconfirmed');
        if(undoToken){if(!rt.isAgentPreparedReplacementCurrent(undoToken))fail('reference-rollback-unconfirmed');rt.restoreAgentPrepared(undoToken);}
        restoreOriginal();phase='closed';throw error;
      }
    },
    undo(){if(phase!=='applied'||!isApplied())fail('reference-context-changed');if(!uiReferenceOnly)rt.restoreAgentPrepared(undoToken);restoreOriginal();phase='closed';return true;},
    isCurrent(){return phase==='applied'&&isApplied()},
    cancel(){if(phase!=='ready')return false;phase='closed';return true;}
  });
}

    return prepareUploadReferenceTransaction;
  })();
  function captureDrawingReferenceRoles(){
    const rt=root.__NovaFlowArtGenerate,ctx=rt?.captureContext?.();
    if(ctx?.generationSurface!=='drawing'||rt?.state?.mode!=='img2img'||typeof rt.references!=='function')fail('请先打开图生图页面');
    const refs=Array.from(rt.references()),last=refs.findLastIndex(Boolean);
    if(last<0||last>=3||refs.slice(0,last+1).some(r=>!r))fail('请确认一至三张连续参考图');
    return refs.slice(0,last+1).map((r,i)=>Object.freeze({index:i+1,identity:imageIdentity(r),role:r.drawingRole??r.role??'auto'}));
  }
  // An exact rail navigation requires no editable controls, thumbnails or timeline data.
  function navigationSnapshot(){
    return {schema:contract().FOART_TOOL_SCHEMA,controls:[],pending:nativePending?{state:nativePending.state}:null};
  }
  // An imported layer can also be exposed as a gallery image, an upload,
  // a button and a PSD row. For local revisions send just one live identity
  // plus its original visual description. Keep the complete source locally.
  function focusLayerRevision(context,view,canvasOnly){
    const editor=context.artEditor,source=context.uploads?.find(f=>f.id===view?.sourceId);
    if(!source||!editor?.layers?.length||editor.busy||editor.editingTool||!view?.layers?.length||
       context.previousWork||context.workProgress||context.projectImport||context.pending)return view;
    const ids=new Set(editor.layers.map(p=>p.sourceLayerId));
    if(ids.has(undefined)||ids.size!==editor.layers.length)return view;
    const layers=view.layers.filter(l=>ids.has(l.id));
    if(layers.length!==ids.size)return view;
    editor.revisionScope=canvasOnly?'canvas':'board';
    context.controls=[];
    context.uploads=[{...source,summary:'分层工程，当前画板 '+editor.layers.length+' 层。图层内容见 projectViews，位置和状态以 artEditor 为准。'}];
    delete context.productionTools;
    delete context.projectTools;
    delete context.mediaActions;
    delete context.shortcuts;
    return {sourceId:view.sourceId,layers};
  }
  // The planner can address these rows by stable art_layer IDs instead of
  // hundreds of visually identical row buttons. Keep the full local snapshot.
  function projectControls(controls,layers){
    const ids=new Set(layers.map(layer=>layer.id));
    return controls.filter(c=>{
      if(c.kind!=='button'||c.dialog||c.volatile)return true;
      const row=elements.get(c.id)?.closest?.('[data-novaflow-spine-split-layer-row]');
      return !ids.has(row?.getAttribute?.('data-novaflow-spine-split-layer-row'));
    });
  }
  function capture(){
    const rt=root.__NovaFlowArtGenerate,s=root.NovaFlowSpineSplitBridge?.getState?.(),result=rt?.selectedResult?.();
    const rawMedia=root.NovaFlowMediaAgent?.capture?.().artContext;
    const media=rawMedia?.active?rawMedia.sub==='audio'?{surface:'media',active:true,sub:'audio',audio:rawMedia.audio,audioResources:rawMedia.audioResources,videoResources:rawMedia.videoResources,audioSettings:rawMedia.audioSettings}:{...rawMedia,audio:undefined,audioResources:undefined,audioSettings:undefined}:null;
    const movable=p=>p?.metadata?.kind==='legacy-ui-project'&&[p.x,p.y,p.width,p.height].every(Number.isSafeInteger);
    const canTone=typeof root.NovaFlowSpineSplitBridge?.adjustUiLayerTone==='function';
    const canPlace=typeof root.NovaFlowSpineSplitBridge?.patchUiLayer==='function'&&!!s?.sourceSize&&s.parts?.some(movable);
    const generationSurface=rt?.captureContext?.().generationSurface,artActive=!media&&['drawing','ui'].includes(generationSurface);
    const controls=catalog();
    // The drawable model lines and the 模型方式 select 小桃 switches with set_control, so it can ask
    // which line to use and then act on the answer.
    const modelLines=rt&&artActive?root.NovaFlowArtGenerateModels?.modelLines?.(rt.state,root.NovaFlowFeatureCreditPrices?.quoteGptImage)||null:null;
    const modelControlId=rt&&artActive?controls.find(row=>row.kind==='select'&&row.label==='模型方式')?.id||null:null;
    const uploads=materialList();
    const hasInputs=uploads.some(item=>item.kind==='image'&&item.id.startsWith('tool-result-'));
    const hasProject=uploads.some(item=>/\.psd$/i.test(item.name||''));
    // Source IDs are only offered before import, never for a populated editor.
    const fresh=hasProject&&!s?.busy&&!s?.parts?.length&&uploads.filter(item=>/^upload-\d+$/.test(item.id)&&/\.psd$/i.test(item.name));
    const source=fresh?.length===1&&materials.get(fresh[0].id);
    const leaves=source?.psd?.layers?.filter(l=>l.kind==='layer'&&l.shown&&l.width&&l.height);
    const refs=leaves?.map(l=>l.id);
    // The source layout contains measurements only. Native IDs are bound and
    // the full plan checked a second time after a successful import.
    const layout=refs?.length&&refs.length<=60&&typeof root.NovaFlowSpineSplitBridge?.patchUiLayer==='function'
      ?{size:{width:source.psd.width,height:source.psd.height},
        rects:Object.fromEntries(leaves.map(l=>[l.id,[l.left,l.top,l.width,l.height]]))}:null;
    const available=hasInputs||hasProject?availableImageTools():[];
    // A project can provide new images, but is never an image input itself.
    return {schema:contract().FOART_TOOL_SCHEMA,controls,uploads,
      ...(hasInputs&&available.length?{transferTools:available}:{}),
      ...(hasProject&&available.length?{projectTools:available}:{}),
      ...(refs?.length&&refs.length<=60?{projectImport:{sourceId:source.id,layerIds:refs,...layout,...(canTone&&layout?{canTone:true}:{})}}:{}),
      art:rt&&artActive?{surface:generationSurface,provider:rt.state.provider,mode:rt.state.mode,count:rt.state.count||1,prompt:rt.state.prompt||'',running:!!rt.state.running,error:rt.state.error||'',...(modelLines?{modelLines,modelControlId}:{}),result:result?{id:result.id,name:result.name,width:result.width,height:result.height,requestedWidth:result.requestedWidth,requestedHeight:result.requestedHeight,placedInSource:result.placedInSource}:null,references:(rt.references?.()||[]).filter(Boolean).map((r,i)=>({index:i+1,identity:imageIdentity(r),name:r.name||r.file?.name||'',drawingRole:r.drawingRole??null,role:r.role??null,hasImage:!!r.dataUrl})),referenceLimit:rt.referenceLimit?.()}:rt?{surface:'inactive',provider:rt.state.provider,result:result?{id:result.id,name:result.name}:null}:null,
      artEditor:s&&artActive?{busy:!!s.busy,action:s.busyAction||'',editingTool:s.maskEditor?.active?'mask':s.selectionTool?.active?'selection':s.penTool?.active?'pen':s.objectTransfer?.active?'objectTransfer':null,editingAction:s.maskEditor?.active?'mask':s.selectionTool?.active?(s.selectionTool.mode==='inpaint'?{edit:'inpaintEdit',repair:'inpaintRepair',completion:'inpaintCompletion'}[s.selectionTool.inpaintMode]||'inpaintCompletion':s.selectionTool.generativeSplit?'generativeSplit':'cutout'):s.penTool?.active?(s.penTool.mode==='fill'?'penFill':'penCutout'):s.objectTransfer?.active?'objectTransfer':null,objectTransfer:root.NovaFlowSpineSplitBridge?.agentTransferContext?.()||null,message:s.message||'',error:!!s.messageError,source:s.source?{identity:imageIdentity(s.source),name:s.source.fileName||'',hasImage:!!s.source.dataUrl}:null,size:s.sourceSize,...(canPlace?{canPlace:true}:{}),...(canTone&&canPlace?{canTone:true}:{}),selected:s.selectedPartIds||[],layers:(s.parts||[]).slice(0,60).map(p=>({id:p.id,identity:imageIdentity(p),...(canTone&&p.metadata?.legacyUiLayer?.type==='image'?{tone:p.metadata.legacyUiLayer.toneAdjustment||null}:{}),...(canPlace&&movable(p)?{movable:true,x:p.x,y:p.y,width:p.width,height:p.height}:{}),name:p.name||p.label||p.id,label:p.name||p.label||p.id,visible:p.visible!==false,locked:!!p.locked})),tools:contract().FOART_ART_ACTIONS}:null,
      media,animation:!media&&root.NovaFlowSkeletonEditor?.active?.()?root.NovaFlowSkeletonEditor.api()?.agentContext?.()||null:null,uiLayout:uiLayout(),particle:particle(),effects:effects(),productionTools:productionTools(),pose:root.NovaFlowPoseReferenceTool?.agentContext?.()||null,frameEditor:root.NovaFlowVideoFrameEditTool?.agentContext?.()||null,mediaActions:['generate_video','optimize_video_prompt','generate_music','generate_sfx','import_resource','select_clip','split','trim','move','rate','volume','fade','duplicate','remove','export','save_mix','loops','play','pause','seek','track_gain','track_mute','track_solo','clip_transform','clip_visibility'],
      shortcuts:root.NovaFlowShortcutHelp?.text?.()||'',lastToolOutput:lastToolOutput?{...lastToolOutput}:null,pending:nativePending?{id:nativePending.id,name:nativePending.name,state:nativePending.state,error:nativePending.error||''}:null,lastOutput:lastResult?{id:lastResult.id,name:lastResult.name}:null};
  }
  function click(el){const r=el.getBoundingClientRect(),init={bubbles:true,cancelable:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,button:0,pointerId:1,pointerType:'mouse',isPrimary:true};for(const type of ['pointerdown','mousedown','pointerup','mouseup','click'])el.dispatchEvent(type.startsWith('pointer')?new root.PointerEvent(type,init):new root.MouseEvent(type,init));}
  // 页面上看到的名字：顶栏 动画 / 特效 / 视频 / 音频 / 美工 / 工具；美工的生图分 文生图 | 图生图 | UI 设计
  const SURFACE_NAMES=Object.freeze({drawing:'美工（生图）',ui:'美工（生图 · UI 设计）',animation:'动画',video:'视频',audio:'音频',tools:'工具版块',effects:'特效',particle:'粒子特效'});
  async function open(surface,{signal}={}){
    if(surface==='tools'&&signal?.aborted)fail('操作已停止，请确认当前工作区。');
    const toolsReady=()=>root.NovaFlowAudioStudio?.isOpen?.()!==true&&root.document.body?.classList?.contains('novaflow-primary-target-tools')===true;
    const mediaOpen=root.NovaFlowAudioStudio?.isOpen?.()===true;
    const drawingReady=()=>{
      if(root.__NovaFlowArtGenerate?.captureContext?.().generationSurface!=='drawing')return false;
      const split=root.NovaFlowSpineSplitBridge?.getState?.();
      const editing=split&&(split.maskEditor?.active||split.selectionTool?.active||split.penTool?.active||split.objectTransfer?.active
        ||(split.source&&root.document.getElementById('novaflow-spine-split-workspace-overlay')));
      return !!editing||root.__NovaFlowArtGenerate?.state?.active===true
        &&!!root.document.getElementById('novaflow-art-generate-workspace');
    };
    const uiReady=()=>root.__NovaFlowArtGenerate?.captureContext?.().generationSurface==='ui'&&root.NovaFlowUiDesignDrawing?.isActive?.()===true;
    const beforeUiSurface=surface==='ui'?root.__NovaFlowArtGenerate?.captureContext?.().generationSurface:null;
    const drawingCurrent=surface==='drawing'&&!mediaOpen&&root.__NovaFlowArtGenerate?.captureContext?.().generationSurface==='drawing';
    const alreadyOpen=(surface==='drawing'&&!mediaOpen&&drawingReady())
      ||(surface==='ui'&&!mediaOpen&&uiReady())
      ||surface==='animation'&&!mediaOpen&&root.NovaFlowSkeletonEditor?.active?.()
      ||surface==='tools'&&!mediaOpen&&root.document.body?.classList?.contains('novaflow-primary-target-tools')
      ||surface==='effects'&&!mediaOpen&&!!effects()
      ||surface==='particle'&&!mediaOpen&&!!particle()
      ||['audio','video'].includes(surface)&&mediaOpen&&root.NovaFlowAudioStudio.sub()===surface;
    // Re-clicking the current art entry reactivates generation and discards an
    // in-progress mask. A tool handoff within the same surface must preserve it.
    if(alreadyOpen)return {action:'open',phase:'opened',surface,reused:true,message:'已在当前'+SURFACE_NAMES[surface]+'中继续'};
    if(surface==='animation'){
      root.NovaFlowAudioStudio?.close?.();
      let primaryAttempts=0,idleSamples=0,selectedSecondary=false;
      for(let i=0;i<60&&!root.NovaFlowSkeletonEditor?.active?.();i++){
        const inAnimation=root.document.body?.classList?.contains('novaflow-primary-target-animation');
        if(!inAnimation){
          const settling=root.NovaFlowPrimaryAnimationEntrySettling?.();
          if(primaryAttempts===0 || (primaryAttempts===1 && settling===false && ++idleSamples>=3)){
            const nav=Array.from(root.document.querySelectorAll('[data-novaflow-primary-entry="1"]')).find(el=>label(el)==='动画'&&visible(el));
            if(nav){click(nav);primaryAttempts++;idleSamples=0;}
          }
          if(settling!==false)idleSamples=0;
        } else if(!selectedSecondary && root.NovaFlowPrimaryAnimationEntrySettling?.() !== true){
          const secondary=Array.from(root.document.querySelectorAll('[data-novaflow-secondary-entry="1"]')).find(el=>label(el)==='骨骼动画'&&visible(el));
          if(secondary){const selected=secondary.getAttribute('aria-pressed')==='true'||secondary.getAttribute('data-novaflow-secondary-active')==='1';if(!selected)click(secondary);selectedSecondary=true;}
        }
        await sleep(100);
      }
      if(!root.NovaFlowSkeletonEditor?.active?.())fail('动画编辑器尚未就绪');
    }
    else if(['audio','video'].includes(surface)){if(!root.NovaFlowAudioStudio)fail('视频 / 音频工具尚未加载');root.NovaFlowAudioStudio.open(surface);}
    else if(['effects','particle','tools'].includes(surface)){
      root.NovaFlowAudioStudio?.close?.();
      const title=surface==='tools'?'工具':'特效';
      const nav=Array.from(root.document.querySelectorAll('[data-novaflow-primary-entry="1"]')).find(el=>(el.getAttribute('data-novaflow-primary-label')||el.getAttribute('aria-label')||el.textContent).trim()===title);if(!nav)fail(title+'入口尚未就绪');click(nav);await sleep(100);
      if(surface==='tools'){
        for(let attempt=0;attempt<30&&!toolsReady();attempt++){
          if(signal?.aborted)fail('操作已停止，请确认当前工作区。');
          await sleep(100);
        }
        if(signal?.aborted||!toolsReady())fail('工具工作区尚未准备完成，请重试。');
      }
      if(surface==='effects')await root.NovaFlowAifxMvp?.open?.();
      if(surface==='particle'){const tab=Array.from(root.document.querySelectorAll('[data-novaflow-secondary-entry="1"]')).find(el=>label(el)==='粒子特效');if(!tab)fail('粒子特效入口尚未就绪');click(tab);}
    }
    else{
      if(!drawingCurrent){
        const nav=Array.from(root.document.querySelectorAll('[data-novaflow-primary-entry="1"]')).find(el=>/美工/.test(el.getAttribute('data-novaflow-primary-label')||el.getAttribute('aria-label')||el.textContent));if(!nav)fail('美工入口尚未就绪');click(nav);await sleep(80);
        if(surface==='ui'&&signal?.aborted)fail('操作已停止，请确认当前工作区。');
        const afterPrimary=surface==='ui'?root.__NovaFlowArtGenerate?.captureContext?.().generationSurface:null;
        if(surface==='ui'&&afterPrimary&&afterPrimary!==beforeUiSurface&&afterPrimary!=='drawing'&&afterPrimary!=='ui')fail('已切换工作区，请重新打开 UI 设计。');
        if(signal?.aborted)fail('操作已停止，请确认当前工作区。');
        if(!(surface==='ui'?uiReady():drawingReady())){
          const secondary=Array.from(root.document.querySelectorAll('[data-novaflow-secondary-entry="1"]')).find(el=>label(el)===(surface==='ui'?'UI':'绘图'));
          if(secondary){click(secondary);await sleep(80);}
        }
      }
      if(surface==='ui'){
        for(let attempt=0;attempt<30&&!uiReady();attempt++){
          if(signal?.aborted)fail('操作已停止，请确认当前工作区。');
          const current=root.__NovaFlowArtGenerate?.captureContext?.().generationSurface;
          if(current&&current!=='ui'&&current!=='drawing')fail('已切换工作区，请重新打开 UI 设计。');
          await sleep(100);
        }
        if(signal?.aborted)fail('操作已停止，请确认当前工作区。');
        if(!uiReady())fail('美工 UI 设计模式尚未准备完成，请重试。');
      }
      if(surface==='drawing'){
        // A route class alone does not mean the drawing workspace has mounted.
        // Only retry while it is absent; reactivating an open workspace can reset edits.
        let reachedDrawing=drawingCurrent;
        for(let attempt=0;attempt<100&&!drawingReady();attempt++){
          const rt=root.__NovaFlowArtGenerate;
          const current=rt?.captureContext?.().generationSurface;
          if(current==='drawing')reachedDrawing=true;
          else if(reachedDrawing&&current)fail('已切换工作区，请重新打开美工。');
          if(current==='drawing'&&attempt%3===0){
            if(rt.state?.active!==true)rt.activate?.();
            else if(!root.document.getElementById('novaflow-art-generate-workspace'))rt.render?.();
          }
          if(!drawingReady())await sleep(100);
        }
        if(!drawingReady())fail('美工工作区尚未准备完成，请重试。');
      }
    }
    await sleep(100);
    if(surface==='tools'&&(signal?.aborted||!toolsReady()))fail('工具工作区已变更或停止，请确认当前页面。');
    if(surface==='ui'&&(signal?.aborted||!uiReady()))fail('美工 UI 设计模式已变更或停止，请确认当前页面。');
    if(['audio','video'].includes(surface)&&(root.NovaFlowAudioStudio?.isOpen?.()!==true||root.NovaFlowAudioStudio?.sub?.()!==surface))fail((surface==='audio'?'音频':'视频')+'版块未保持打开，请根据当前工作区重试');
    return {action:'open',phase:'opened',surface,message:'已打开'+SURFACE_NAMES[surface]};
  }
  // Only the same review chain may replace inputs it placed. Slot IDs alone
  // cannot distinguish a user re-adding a file or changing a reference role.
  const reviewedSlots=new WeakMap();
  function reviewSlotState(rt){
    const revision=rt.captureContext?.().referenceRevision;
    if(!Number.isSafeInteger(revision))return null;
    return JSON.stringify([revision,Array.from(rt.references()||[],ref=>ref&&
      [imageIdentity(ref),ref.sourceResultId,ref.drawingRole,ref.role])]);
  }
  async function useResult(reviewed){
    const rt=root.__NovaFlowArtGenerate;
    const reference=reviewed?.reference;
    if(reviewed){
      const original=rt?.state?.results?.find(row=>row.id===reviewed.id);
      if(!original?.imageUrl||original.imageUrl!==reviewed.imageUrl||rt.captureContext?.().generationSurface!=='drawing'||rt.state.running)fail('刚才分析的作品已变化，未替换参考图。');
      if(reference&&(!reference.imageUrl||!rt.state.results.some(row=>row.id===reference.id&&row.imageUrl===reference.imageUrl)))fail('同组参考图已变化，未提交修改。');
      if(reference&&rt.referenceLimit?.()<2)fail('当前模型只支持一张参考图，未自动切换模型。');
      const owned=reviewedSlots.get(reviewed.slotGroup);
      const unchanged=owned&&owned.rt===rt&&owned.slots===reviewSlotState(rt);
      if(!unchanged&&Array.from(rt.references?.()||[]).some(ref=>ref&&ref.dataUrl!==original.imageUrl&&ref.dataUrl!==reference?.imageUrl))
        fail('绘图已有其他参考素材，未覆盖。');
    }
    const nativeStillExists=!reviewed&&nativeResultExists();
    if(!reviewed&&(lastResult?.nativePartId||lastResult?.nativeSourceIdentity)&&!nativeStillExists)fail('上次制作的图片已不存在，请指定当前要修改的图片');
    if(nativeStillExists)await rememberNativeResult();
    const result=reviewed?rt.state.results.find(row=>row.id===reviewed.id):nativeStillExists?lastResult:rt?.selectedResult?.()||(rt?.state.results?.some(r=>r.id===lastResult?.id)?lastResult:null);if(!result?.imageUrl)fail('没有真实的上次成图，不能基于不存在的结果修改');
    if(rt.captureContext?.().generationSurface==='other')await open('drawing');
    rt.setMode('img2img');
    const count=(rt.references?.()||[]).length;
    rt.setReference(0,{dataUrl:result.imageUrl,name:result.name||'上次成图',sourceResultId:result.id,...(reviewed?{drawingRole:'subject'}:{})});
    if(reference)rt.setReference(1,{dataUrl:reference.imageUrl,name:reference.name,sourceResultId:reference.id,drawingRole:'reference'});
    for(let i=reference?2:1;i<count;i++)rt.setReference(i,null);
    const slots=reviewed?.slotGroup&&reviewSlotState(rt);
    rt.refreshReferences?.();rt.render?.({forceBottom:true});await sleep(100);
    if(rt.references?.()[0]?.dataUrl!==result.imageUrl||reference&&rt.references?.()[1]?.dataUrl!==reference.imageUrl||slots&&slots!==reviewSlotState(rt))fail('上次成图未绑定到图生图输入');
    if(slots)reviewedSlots.set(reviewed.slotGroup,{rt,slots});
    return {action:'use_result',phase:'applied',sourceResultId:result.id,name:result.name};
  }
  async function loadNativeResourceCard(resourceId,{signal}={}){
    const card=()=>[...root.document.querySelectorAll('[data-novaflow-ai-resource-card="1"]')].find(el=>el.getAttribute('data-novaflow-ai-resource-id')===resourceId);
    const resource=root.NovaFlowAiSequenceAssetBridge?.listResources?.().find(r=>r.id===resourceId);
    for(let i=0;i<60&&!visible(card());i++){if(signal?.aborted)fail('已停止载入资源');await sleep(50);}
    const initial=card();
    if(!resource||!visible(initial))fail('指定资源卡尚未就绪，未选择其他文件');
    // The original card events update both its board session and the React
    // media. Calling only the low-level loader leaves the old board selected.
    click(initial);
    const matches=()=>{const selected=card();if(selected?.getAttribute('data-novaflow-ai-resource-card-active')!=='1')return false;if(!/\.(mp4|webm)$/i.test(resource.name||''))return true;const preview=root.NovaFlowVideoFrameEditTool?.previewContext?.();return preview?.resourceId===resourceId&&preview.ready;};
    for(let i=0;i<60&&!matches();i++){if(signal?.aborted)fail('已停止载入资源');await sleep(50);}
    if(!matches())fail('指定资源与画板来源尚未同步，未继续操作其他文件');
    return resource;
  }
  async function frameOpen(resourceId,{signal,onStatus}){
    const resource=capture().media?.videoResources?.find(r=>r.id===resourceId),tool=root.NovaFlowVideoFrameEditTool;
    if(!resource||!tool?.agentOpen)fail('当前视频或原生帧编辑器不存在或尚未更新');
    const activeCard=()=>[...root.document.querySelectorAll('[data-novaflow-ai-resource-card="1"]')].find(el=>el.getAttribute('data-novaflow-ai-resource-id')===resourceId&&el.getAttribute('data-novaflow-ai-resource-card-active')==='1');
    if(tool.isOpen?.()){
      const current=tool.agentContext?.();
      if(!activeCard()||current?.sourceName!==resource.name)fail('另一个视频帧编辑仍打开，请先完成或退出，未覆盖当前帧编辑');
      return {action:'frame_open',phase:'opened',resourceId,name:resource.name,...current,message:'已在当前视频帧编辑器中继续：'+resource.name+'（'+current.frames+' 帧）'};
    }
    if(root.NovaFlowAiSequenceVideoMergeWorkspace?.isOpen?.())fail('视频剪辑工作区仍打开，请先将需要编辑的剪辑保存为资源，未关闭或丢弃当前时间轴');
    await open('video');
    onStatus('正在载入指定视频的原生帧编辑器…');
    await loadNativeResourceCard(resourceId,{signal});
    if(!activeCard()||tool.canOpen?.()===false)fail('指定视频尚未加载到画板，未打开其他视频的帧');
    // The native agent entry expands its own original tool group and returns
    // errors inline, instead of leaving the whole page blocked by window.alert.
    await tool.agentOpen();await waitNativeIdle(signal,onStatus);
    if(!tool.isOpen?.())fail('原生帧编辑未能打开指定视频');
    const actual=tool.agentContext?.();if(!actual||actual.sourceName!==resource.name||!actual.frames)fail('帧编辑实际来源与指定视频不一致，未继续修改');
    return {action:'frame_open',phase:'opened',resourceId,name:resource.name,...actual,message:'已打开指定视频帧编辑：'+actual.sourceName+'（'+actual.frames+' 帧，'+actual.fps+' fps，'+actual.width+'×'+actual.height+'）'};
  }
  async function image(op,{signal,requirements,onStatus,provider,modelId,onlineBusiness,selectionStillCurrent,currentDrawingTextOnly,currentDrawingVisionOnly,referenceSource,projectStillCurrent,referenceRoles,uploadReferences,attachmentStillCurrent,replacePageReferencesConfirmed}){
    const scopedText=currentDrawingTextOnly===true;
    const scopedVision=currentDrawingVisionOnly===true;
    const scopedUploads=scopedVision&&referenceSource==='uploads';
    if(scopedText&&scopedVision)fail('绘图优化范围冲突，未提交或扣费。');
    if(scopedVision&&(provider!=='api'||op.action!=='image_optimize'||op.generationMode!=='img2img'||!['page','uploads'].includes(referenceSource)))
      fail('请先在美工页面确认参考图来源和用途，未提交或扣费。');
    if(scopedText&&(provider!=='api'||op.action!=='image_optimize'||op.generationMode!=='txt2img'))
      fail('该入口只支持当前绘图的纯文字提示词优化，未提交或扣费。');
    const selectedOnlineArt=provider==='api'&&(scopedText
      ?root.electronAPI?.onlineTextArtAvailableSync?.()===true
      :scopedVision?root.electronAPI?.onlineVisionArtAvailableSync?.()===true
      :root.electronAPI?.onlineBusinessAvailableSync?.()===true);
    if(scopedText&&!selectedOnlineArt)fail('在线纯文字绘图优化尚未开通，未提交或扣费。');
    if(scopedVision&&!selectedOnlineArt)fail('所选模型的参考图提示词优化尚未开通，未提交或扣费。');
    const selectedLocalArt=provider==='local'&&modelId==='qwen3.5-9b-heretic'&&root.electronAPI?.qwenBusinessAvailableSync?.()===true;
    if(provider==='api'){
      const selected=root.NovaFlowXiaotaoArtAgent?.panel?.controller?.businessModelSnapshot?.();
      if(!selected||selected.provider!=='api'||!selected.modelId||(modelId&&selected.modelId!==modelId))fail('当前模型选择无法确认，未提交或扣费。');
      if(scopedText&&(!modelId||!Number.isSafeInteger(selected.epoch)))fail('当前模型选择无法确认，未提交或扣费。');
      modelId=selected.modelId;
    }
    if(provider==='local' && modelId==='qwen3.5-9b-heretic' && !selectedLocalArt)fail('Qwen 9B 的提示词优化节点尚未就绪，未提交或切换模型。');
    if(signal?.aborted)fail('制作已停止');
    const rt=root.__NovaFlowArtGenerate;if(!rt)fail('绘图工具尚未就绪');if(rt.state.running)fail('已有绘图任务运行中');
    const ui=root.NovaFlowUiDesignDrawing?.isActive?.();
    if(scopedVision){
      const selectedCurrent=selectionStillCurrent,initialRoute=rt.captureContext?.()?.routeRevision;
      if(!Number.isSafeInteger(initialRoute))fail('页面状态无法核验，请重新打开后重试');
      if(typeof selectedCurrent!=='function'||typeof projectStillCurrent!=='function')fail('无法验证当前模型与页面，未提交或扣费。');
      selectionStillCurrent=()=>{try{return selectedCurrent()===true&&projectStillCurrent()===true&&root.__NovaFlowArtGenerate===rt&&root.NovaFlowUiDesignDrawing?.isActive?.()!==true&&rt.captureContext?.()?.generationSurface==='drawing'&&rt.captureContext?.()?.routeRevision===initialRoute&&rt.state.active===true;}catch{return false;}};
      if(!selectionStillCurrent())fail('请回到当前美工页面选择参考图，未提交或扣费。');
    }
    if(scopedText&&(ui||rt.state.mode!=='txt2img'||typeof rt.references!=='function'||Array.from(rt.references()).some(Boolean)))
      fail('该入口不支持参考图片或图生图，未提交或扣费。');
    if(!ui&&provider==='local'&&!selectedLocalArt&&rt.state.provider==='gpt')
      fail('本地桃子大脑尚未接通该绘图优化，未调用在线优化器或扣费。');
    const localReferenceSlots=Array.from(rt.references?.()||[]),localReferences=localReferenceSlots.filter(Boolean);
    if(scopedText&&localReferences.length)fail('参考图状态已变化，未提交或扣费。');
    const localImageEdit=selectedLocalArt&&op.generationMode==='img2img'&&localReferences.length>=1&&localReferences.length<=3&&root.electronAPI?.qwen21LocalImageEditAvailableSync?.()===true;
    if(localImageEdit){
      const selectedCurrent=selectionStillCurrent,context=rt.captureContext?.(),route=context?.routeRevision,revision=context?.referenceRevision;
      if(rt.state.nsfw===true||typeof selectedCurrent!=='function'||!Number.isSafeInteger(route)||!Number.isSafeInteger(revision)||context?.generationSurface!=='drawing'||context.state!==rt.state||rt.state.active!==true)
        fail('当前美工页面、参考图或内容状态无法核验，未提交。');
      selectionStillCurrent=()=>{try{const now=rt.captureContext();return selectedCurrent()===true&&root.__NovaFlowArtGenerate===rt&&now.state===rt.state&&rt.state.active===true&&now.generationSurface==='drawing'&&now.routeRevision===route&&now.referenceRevision===revision;}catch{return false;}};
      if(!selectionStillCurrent())fail('美工页面或参考图已变化，未提交。');
    }
    if(selectedLocalArt && (ui||op.action!=='image_optimize'||!(op.generationMode==='txt2img'&&!localReferences.length||localImageEdit)))
      fail('本地节点仅在能力就绪时支持 1–3 张参考图优化；请检查图片数量和节点版本。');
    if(!ui&&(selectedOnlineArt||selectedLocalArt)){
      if((selectedOnlineArt&&!onlineBusiness)||typeof selectionStillCurrent!=='function')fail('\u6240\u9009\u6a21\u578b\u7684\u786e\u8ba4\u7ec4\u4ef6\u4e0d\u53ef\u7528\uff0c\u672a\u63d0\u4ea4\u3002');
      const selected=root.NovaFlowXiaotaoArtAgent?.panel?.controller?.businessModelSnapshot?.(),sessionStillCurrent=root.electronAPI?.captureFoartSessionGuard?.();
      if(selected?.provider!==provider||selected?.modelId!==modelId||typeof sessionStillCurrent!=='function'||!sessionStillCurrent())fail('\u6a21\u578b\u6216\u8d26\u53f7\u4f1a\u8bdd\u4e0d\u53ef\u9a8c\u8bc1\uff0c\u672a\u63d0\u4ea4\u3002');
      const gptDrawing=rt.state.provider==='gpt';
      if(selectedLocalArt&&gptDrawing)fail('Qwen 9B 目前只能优化 Qwen 绘图模型的文字提示词，未提交。');
      if(!gptDrawing&&rt.state.provider!=='local')fail('当前绘图模型未接通所选桃子大脑，未提交。');
      const requestedText=String(requirements||'');
      const requestedGpt=/GPT\s*(?:Image\s*)?2[.．]5/i.test(requestedText),requestedQwen=/Qwen|千问/i.test(requestedText);
      if(requestedGpt&&requestedQwen)fail('请明确本次使用哪个绘图模型，未提交优化。');
      if(!gptDrawing&&requestedGpt)
        fail('请先在美工生图面板选择 GPT Image 2.5，未提交优化。');
      if(gptDrawing&&requestedQwen)fail('请先在美工生图面板选择 Qwen 绘图模型，未提交优化。');
      if(op.useResult)fail('请先在美工页面手动选好要使用的结果，再提交优化。');
      if(rt.state.mode!==op.generationMode)fail('请先在美工页面切换到所需模式，再提交优化。');
      const capability=root.NovaFlowArtGenerateModels?.capabilityFor?.(rt.state.provider,op.generationMode,rt.state);
      if(!capability||(gptDrawing?capability.negativePrompt!==false:!['qwen-2.1','qwen-2.1-turbo'].includes(capability.engine)))
        fail('当前绘图引擎尚未接入所选桃子在线模型，未提交优化或生成。');
      // Reading a reference's size takes a moment after it lands or the mode changes; wait for it rather than give up.
      for(let i=0;i<50&&rt.state.referenceSizeFillPending&&!signal?.aborted;i++)await sleep(100);
      if(rt.state.referenceSizeFillPending)fail('参考图尺寸仍在读取，未提交优化。');
      const referenceSlots=Array.from(rt.references?.()||[]), lastReference=referenceSlots.findLastIndex(Boolean);
      if(scopedUploads&&lastReference>=0&&replacePageReferencesConfirmed!==true)fail('请先确认使用上传图替换页面参考；当前内容保留，未提交或扣费。');
      if(scopedUploads&&(typeof attachmentStillCurrent!=='function'||attachmentStillCurrent()!==true))fail('上传图片已变化，请重新选择；未提交或扣费。');
      if(scopedVision&&!scopedUploads&&lastReference<0)fail('请先把要使用的参考图放入绘图参考槽，未提交或扣费。');
      if(scopedText&&lastReference>=0)fail('参考图状态已变化，未提交或扣费。');
      if(lastReference>=3||referenceSlots.slice(0,lastReference+1).some(ref=>!ref))fail('参考图最多三张，且请先填满前面的参考图位置；未提交优化。');
      const sizes=[...new Set([...String(requirements||'').matchAll(/\b(\d{2,4})\s*[×xX*＊]\s*(\d{2,4})\b/g)].map(m=>m[1]+'x'+m[2]))];
      const countMatch=/(?:生成|来|画|出图)[^数字\n]{0,16}?(\d{1,2}|一|两|二|三|四|五|六|七|八|九|十)\s*张/.exec(String(requirements||''));
      const countWord=countMatch?.[1],requestedCount=countWord?({一:1,两:2,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10}[countWord]??Number(countWord)):undefined;
      // A size or count the user asked for goes into the native fields here, as a person would set them, instead of being sent back to the page.
      const drawingField=name=>[...root.document.querySelectorAll('input[data-novaflow-art-generate-value-field="1"]')].find(el=>el.getAttribute('aria-label')===name&&visible(el));
      const writeDrawingField=async(name,value)=>{const el=drawingField(name);if(!el||String(el.value)===String(value))return;setControl(el,String(value));await sleep(60);};
      if(!gptDrawing&&sizes.length===1&&sizes[0]!==String(rt.state.width)+'x'+String(rt.state.height)){const [w,h]=sizes[0].split('x');await writeDrawingField('W',w);await writeDrawingField('H',h);}
      const wantedCount=op.count??requestedCount;
      if(Number.isInteger(wantedCount)&&wantedCount>=1&&wantedCount<=10&&wantedCount!==rt.state.count)await writeDrawingField('生成数量',wantedCount);
      const currentSize=gptDrawing?(rt.state.gptSize==='Custom'?String(rt.state.gptCustomWidth)+'x'+String(rt.state.gptCustomHeight):String(rt.state.gptSize||'')):String(rt.state.width)+'x'+String(rt.state.height);
      if(sizes.length>1||sizes.length===1&&sizes[0]!==currentSize)
        fail('请先在美工页面设置所需尺寸，再提交优化。');
      if((op.count!==undefined&&op.count!==rt.state.count)||(requestedCount!==undefined&&requestedCount!==rt.state.count))fail('请先在美工页面设置所需数量，再提交优化。');
      const count=rt.state.count??1;
      if(!Number.isInteger(count)||count<1||count>10)fail('绘图数量不在原有范围内。');
      if(typeof rt.captureAgentPreparedSnapshot!=='function'||typeof rt.replaceAgentPrepared!=='function'||typeof rt.restoreAgentPrepared!=='function'||typeof rt.isAgentPreparedReplacementCurrent!=='function'||typeof selectionStillCurrent!=='function')
        fail('当前绘图版本缺少安全审核接口，未提交优化。');
      if(!selectionStillCurrent())fail('模型选择已变化，未提交优化。');
      const beforeBinding=imageBinding(rt),preparedSnapshot=rt.captureAgentPreparedSnapshot();
      const roleMap=scopedVision?(Array.isArray(referenceRoles)?referenceRoles.map(entry=>({index:entry?.index,identity:entry?.identity,id:entry?.id,role:entry?.role})):null):null;
      if(scopedVision&&!scopedUploads&&(!roleMap||roleMap.length!==lastReference+1))fail('请先确认每张参考图的用途');
      const images=[];let uploadTransaction=null,uploadCommitted=false;
      if(scopedUploads){
        if(!Array.isArray(uploadReferences)||uploadReferences.length<1||uploadReferences.length>3||!roleMap||roleMap.length!==uploadReferences.length)fail('请先确认一至三张上传图片及用途，未提交或扣费。');
        const seen=new Set();
        for(const [i,item] of uploadReferences.entries()){
          const choice=roleMap[i];
          if(!item||typeof item.id!=='string'||!item.id||seen.has(item.id)||!choice||choice.index!==i+1||choice.id!==item.id||typeof choice.role!=='string'||!/^image\/(png|jpeg|webp)$/.test(item.mimeType||'')||typeof item.previewUrl!=='string'||!Number.isFinite(item.size)||item.size<1)fail('上传图片或用途无法核验，未提交或扣费。');
          seen.add(item.id);const dataUrl=await referenceDataUrl({dataUrl:item.previewUrl});
          if(signal?.aborted||!selectionStillCurrent()||!sessionStillCurrent()||!attachmentStillCurrent()||imageBinding(rt)!==beforeBinding)fail('上传图片或绘图状态已变化，未提交或扣费。');
          if(!dataUrl.startsWith('data:'+item.mimeType+';base64,'))fail('上传图片格式不一致，未提交或扣费。');
          images.push({role:choice.role,dataUrl,name:item.name});
        }
        const decodeImage=dataUrl=>new Promise((resolve,reject)=>{const img=new root.Image();img.onload=()=>resolve({width:img.naturalWidth||img.width,height:img.naturalHeight||img.height});img.onerror=()=>reject(new Error('图片解码失败，未提交或扣费。'));img.src=dataUrl;});
        uploadTransaction=await prepareUploadReferenceTransaction({runtime:rt,uploads:images,decodeImage,replaceExisting:lastReference>=0&&replacePageReferencesConfirmed===true,isProjectCurrent:()=>selectionStillCurrent()&&sessionStillCurrent()&&(uploadCommitted||attachmentStillCurrent())});
      } else for(const [refIndex,ref] of referenceSlots.slice(0,lastReference+1).entries()){
        const drawingRole=ref.drawingRole??null,genericRole=ref.role??null;
        const normalizeRole=value=>value==='auto'?'reference':value;
        if(drawingRole!==null&&genericRole!==null&&normalizeRole(drawingRole)!==normalizeRole(genericRole))
          fail('参考图角色信息冲突，请重新选择用途；未提交优化。');
        let role=normalizeRole(drawingRole??genericRole??'auto');
        // An unset slot on the local brain takes the subject/style role the prompt gives it ("用图1的风格画图2").
        if(localImageEdit&&role==='reference'){
          const said=root.NovaFlowArtPrepare?.input?.({state:{...rt.state,prompt:op.prompt},references:referenceSlots})?.references?.find(item=>item.source===refIndex+1)?.roles||[];
          if(said.length===1&&['subject','style'].includes(said[0]))role=said[0];
        }
        if(scopedVision){
          const choice=roleMap[refIndex],prior=drawingRole??genericRole??'auto';
          if(!choice||choice.index!==refIndex+1||choice.identity!==imageIdentity(ref)||typeof choice.role!=='string'||
            (prior!=='auto'&&prior!==''&&prior!==choice.role))fail('参考图或用途已变化，请重新确认');
          role=choice.role;
        }
        if(role==='none')fail('参考图设置为不使用，请移除该参考或更改用途后重试；未提交优化。');
        if(!['subject','style','pose','background','material','color','composition','lighting','object','result','output','attachment','reference'].includes(role))
          fail('参考图角色不受支持，未提交优化。');
        const dataUrl=await referenceDataUrl(ref);
        if(signal?.aborted||!selectionStillCurrent()||!sessionStillCurrent()||imageBinding(rt)!==beforeBinding)fail('绘图内容或模型选择已变化，未提交优化。');
        images.push({role,dataUrl});
      }
      if(scopedVision){
        const subjects=images.filter(image=>image.role==='subject').length,styles=images.filter(image=>image.role==='style').length;
        // 风格参考可以有多张，一起作为画风来源；有风格参考时仍要一张明确的主体。
        // No clear subject is no reason to stop: the first picture that is not a style one takes the role, else the first.
        if(op.generationMode==='img2img'&&images.length&&subjects!==1){
          const pick=images.find(image=>image.role!=='style')||images[0];
          for(const image of images)if(image===pick)image.role='subject';else if(image.role==='subject')image.role='reference';
        }
      }
      onStatus('正在按所选模型优化提示词。');
      // 风格重绘固定主体在前：请求和生成按这个顺序，页面上的提示词仍用原槽位编号。
      const styleSet=!gptDrawing&&images.some(image=>image.role==='style')&&images.filter(image=>image.role==='subject').length===1&&images.every(image=>['subject','style'].includes(image.role));
      const referenceOrder=styleSet?images.map((_,index)=>index).sort((a,b)=>Number(images[b].role==='subject')-Number(images[a].role==='subject')):null;
      const requestImages=referenceOrder?referenceOrder.map(index=>images[index]):images;
      const toRequestSlots=text=>referenceOrder?String(text).replace(/(<image|@参考图\s*)(\d+)/g,(tag,head,n)=>head+(referenceOrder.indexOf(Number(n)-1)+1||n)):text;
      const optimizeOnce=()=>root.__NovaFlowSmartAI.optimizeForAgent({assistantSelectionScope:'xiaotao',surface:'art',prompt:toRequestSlots(op.prompt),plannerBrief:op.plannerBrief===true,
        negativePrompt:rt.state.negativePrompt||'',requirements:toRequestSlots(requirements),generationMode:op.generationMode,
        engine:gptDrawing?'gpt-image-2.5':'qwen-2.1-turbo',supportsNegativePrompt:!gptDrawing,signal,onProgress:onStatus,...onlineBusiness,images:requestImages,
        selectionStillCurrent,isImageInputCurrent:()=>imageBinding(rt)===beforeBinding&&(!scopedUploads||attachmentStillCurrent()),...(scopedText?{currentDrawingTextOnly:true}:{}),...(scopedVision?{currentDrawingVisionOnly:true}:{})});
      // Only the runtime has the verified settlement needed to authorize one retry.
      const optimized=await optimizeOnce();
      if(signal?.aborted||!selectionStillCurrent()||!sessionStillCurrent()||(scopedUploads&&!attachmentStillCurrent())||imageBinding(rt)!==beforeBinding)fail('绘图内容或模型选择已变化，未写入。');
      const draft=optimized.displayPrompt||optimized.prompt,modelPrompt=optimized.prompt,negativePrompt=optimized.negativePrompt;
      const prompt=referenceOrder?String(draft).replace(/<image(\d+)>/g,(tag,n)=>`<image${(referenceOrder[Number(n)-1]??Number(n)-1)+1}>`):draft;
      const promptOwnsReferenceRoles=optimized.optimization?.modelPromptPolicy==='qwen21-style-redraw-v1';
      const localPolicy=optimized.optimization?.modelPromptPolicy;
      const validLocalPolicy=localPolicy==='qwen21-task-policy-v1'||((op.generationMode==='txt2img'||localImageEdit)&&localPolicy==='qwen21-native-rewrite-v3')||(localImageEdit&&localPolicy==='qwen21-style-redraw-v1');
      if(selectedLocalArt&&(optimized.analysisBackend!=='qwen-cpu'||optimized.optimization?.modelIdentity?.id!=='qwen35-heretic'||!validLocalPolicy))fail('本地优化模型或专业规则未确认，未写入。');
      if(selectedLocalArt&&(typeof prompt!=='string'||!prompt.trim()||typeof modelPrompt!=='string'||!modelPrompt.trim()))fail('审核草稿不完整，未写入。');
      const optimization=selectedLocalArt?{...optimized.optimization,reviewRequired:true,modelPromptLanguage:localImageEdit?optimized.optimization.modelPromptLanguage:'en'}:optimized.optimization;
      if(optimization?.reviewRequired!==true||typeof prompt!=='string'||typeof modelPrompt!=='string'||typeof negativePrompt!=='string'||typeof root.crypto?.randomUUID!=='function')
        fail('审核草稿不完整，未写入。');
      let generationBinding=null;
      const proof=optimized.compilerBinding;
      if(gptDrawing&&op.generationMode==='img2img'&&count===1&&proof&&typeof proof.proof==='string'&&proof.proof&&
         proof.modelPrompt===modelPrompt&&proof.modelId===selected.modelId&&proof.epoch===selected.epoch&&
         Array.isArray(proof.images)&&proof.images.length===images.length&&[1,2].includes(images.length)&&
         proof.images.every((item,index)=>item.role===images[index].role&&item.dataUrl===images[index].dataUrl)&&
         images[0].role==='subject'&&(images.length===1||images[1].role==='style')&&root.crypto?.subtle?.digest){
        const hash=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(beforeBinding));
        if(signal?.aborted||!selectionStillCurrent()||!sessionStillCurrent()||(scopedUploads&&!attachmentStillCurrent())||imageBinding(rt)!==beforeBinding)fail('绘图数据、账号或模型已变化，未应用草稿。');
        const pageHash=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
        generationBinding=Object.freeze({compilerBinding:proof,confirmationPageHash:pageHash,confirmedBoundGeneration:true});
      }
      const generationAvailable=!!generationBinding&&root.electronAPI?.confirmedArtImageAvailableSync?.()===true;
      const reviewId=root.crypto.randomUUID();
      pendingImageReview={generationBinding,reviewId,rt,beforeBinding,preparedSnapshot,prompt,modelPrompt,negativePrompt,referenceRoles:(gptDrawing||scopedVision||localImageEdit)?requestImages.map(image=>image.role):null,referenceOrder,promptOwnsReferenceRoles,op:copy(op),count,selectionStillCurrent,sessionStillCurrent,...(scopedUploads?{uploadTransaction,attachmentStillCurrent,markUploadCommitted:()=>{uploadCommitted=true}}:{})};
      return {action:op.action,phase:'review',provider:rt.state.provider,prompt,modelPrompt,negativePrompt,optimization,reviewId,generationAvailable};
    }
    // The legacy online optimizer can finish after the model or account changes.
    fail('绘图优化入口不可用，未提交或扣费。');
  }
  function activity(){
    if([...root.document.querySelectorAll('[data-novaflow-export-blocking]')].some(visible))return '原生导出';
    if(root.__NovaFlowFxMakerOpen?.state?.busy)return '特效模板制作';
    if(effects()?.busy)return '特效生成';
    if(productionTools().some(t=>t.busy))return '实用工具处理';
    if(root.NovaFlowSpineSplitBridge?.getState?.()?.busy)return '美工处理';
    if(root.NovaFlowVideoFrameEditTool?.isBusy?.())return '视频帧编辑';
    if(root.NovaFlowAiSequenceVideoMergeWorkspace?.snapshot?.()?.exporting)return '视频导出';
    if(root.document.body?.getAttribute('data-novaflow-ai-cutout-saving')==='1')return '视频抠图保存';
    if([...root.document.querySelectorAll('[data-nf-color-correction-busy="1"]')].some(visible))return '颜色校正';
    const smart=root.document.querySelector('#novaflow-smart-ai-dialog-root');
    if(smart&&visible(smart)&&[...smart.querySelectorAll('button')].some(el=>el.disabled&&/处理中|优化中|分析中|生成中/.test(el.textContent)))return '原有提示词优化';
    return '';
  }
  async function waitNativeIdle(signal,onStatus){const start=Date.now();for(let busy=activity();busy;busy=activity()){if(signal?.aborted)fail('已停止等待，请以当前原生工具状态确认任务结果');if(Date.now()-start>30*60*1000)fail('原生工具等待超时，请检查该工具当前状态');onStatus('正在等待'+busy+'完成…');await sleep(300);}}
  const downloads=new Map();let downloadSequence=0;
  function downloadFile(id){return downloads.get(id)||null;}
  // The browser schedules each Blob read separately. Read a bounded
  // contiguous group at a time, then keep zero-copy views in archive order.
  // A single large entry still uses its original one-file read.
  async function readZipGroup(entries,start){
    let end=start+1,size=entries[start].blob.size;
    while(end<entries.length&&end-start<128&&size+entries[end].blob.size<=8*1024*1024){
      size+=entries[end++].blob.size;
    }
    const block=end===start+1?entries[start].blob:new root.Blob(entries.slice(start,end).map(item=>item.blob));
    const buffer=await block.arrayBuffer();
    if(buffer.byteLength!==size)fail('读取导出文件不完整');
    let offset=0;
    for(let i=start;i<end;i++){
      const item=entries[i];
      item.bytes=new Uint8Array(buffer,offset,item.blob.size);
      offset+=item.blob.size;
    }
    return end;
  }
  const crcTable=Uint32Array.from({length:256},(_,i)=>{
    for(let bit=0;bit<8;bit++)i=(i>>>1)^((i&1)?0xedb88320:0);
    return i;
  });
  function crc32(bytes){
    let crc=0xffffffff;
    for(let i=0;i<bytes.length;i++)crc=(crc>>>8)^crcTable[(crc^bytes[i])&255];
    return (crc^0xffffffff)>>>0;
  }
  async function downloadFiles(files,baseName,{offerOnly=false,archive=false}={}){
    if(!files?.length||files.length>65535)fail('没有可下载的实际文件，或文件数超出 ZIP 范围');
    const usedNames=new Set(),entries=[];
    for(const item of files){const blob=item.blob||await(await root.fetch(item.url)).blob();if(!blob?.size)fail('导出结果为空');const original=String(item.name).replace(/\\/g,'/').split('/').filter(part=>part&&part!=='.'&&part!=='..'&&!/^[a-z]:$/i.test(part)).join('/');if(!original)fail('导出文件名为空');let name=original,index=2;while(usedNames.has(name)){const dot=original.lastIndexOf('.'),hasExt=dot>original.lastIndexOf('/')+1;name=(hasExt?original.slice(0,dot):original)+' ('+(index++)+')'+(hasExt?original.slice(dot):'');}usedNames.add(name);entries.push({name,blob});}
    let name=entries[0].name,blob=entries[0].blob;
    if(archive||entries.length>1){
      const locals=[],central=[];let offset=0;
      const encoder=new TextEncoder();
      for(let i=0,end=0;i<entries.length;i++){
        if(i===end)end=await readZipGroup(entries,i);
        const item=entries[i],bytes=item.bytes,label=encoder.encode(item.name),crc=crc32(bytes);
        const header=new Uint8Array(30+label.length),view=new DataView(header.buffer);view.setUint32(0,0x04034b50,true);view.setUint16(4,20,true);view.setUint16(6,0x800,true);view.setUint32(14,crc,true);view.setUint32(18,bytes.length,true);view.setUint32(22,bytes.length,true);view.setUint16(26,label.length,true);header.set(label,30);locals.push(header,bytes);
        const entry=new Uint8Array(46+label.length),ev=new DataView(entry.buffer);ev.setUint32(0,0x02014b50,true);ev.setUint16(4,20,true);ev.setUint16(6,20,true);ev.setUint16(8,0x800,true);ev.setUint32(16,crc,true);ev.setUint32(20,bytes.length,true);ev.setUint32(24,bytes.length,true);ev.setUint16(28,label.length,true);ev.setUint32(42,offset,true);entry.set(label,46);central.push(entry);offset+=header.length+bytes.length;
      }
      const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,central.reduce((n,e)=>n+e.length,0),true);v.setUint32(16,offset,true);blob=new root.Blob([...locals,...central,end],{type:'application/zip'});name=baseName+'.zip';
    }
    const downloadId=retainFile(name,blob);
    if(offerOnly)return {name,bytes:blob.size,count:entries.length,downloadId,linkReady:true,downloadInitiated:false};
    const a=root.document.createElement('a');
    a.href=downloads.get(downloadId).url;a.download=name;a.click();
    return {name,bytes:blob.size,count:entries.length,downloadId,downloadInitiated:true};
  }
  function retainFile(name,blob){
    const url=root.URL.createObjectURL(blob),downloadId='download-'+(++downloadSequence);
    // Keep a real file link in the reply when an asynchronous browser download
    // is blocked or the user needs to download it again. Bound session memory.
    downloads.set(downloadId,{url,name,bytes:blob.size});
    let retained=0;for(const item of downloads.values())retained+=item.bytes;
    while(downloads.size>1&&(downloads.size>5||retained>256*1024*1024)){const [id,item]=downloads.entries().next().value;downloads.delete(id);retained-=item.bytes;root.URL.revokeObjectURL(item.url);}
    return downloadId;
  }
  // A layered draft and its preview belong to the same edit. Provide a local
  // link on request, without triggering a second automatic browser download.
  function includeDraft(brief,previous=false){
    const wantsSource=/(?:可(?:继续|再)?编辑|可修改|分层)(?:的)?(?:稿|版本|文件|工程|源图|副本)|可编辑源文件/.test(brief);
    const previewAlone=/(?:只|仅)(?:需要|给|要|下载|导出)?(?:一张|一个)?\s*(?:整图|预览|PNG)|(?:别|不用|不要|不需要|无需|禁止|不必)[^，。；\n]{0,12}(?:稿|分层|源|工程|文件|JSON|可编辑)/i.test(brief);
    return !previewAlone&&(wantsSource||previous);
  }
  // A tight derivative has a different canvas. Never infer it from
  // transparency alone: full-size overlays depend on their original origin.
  function contentFrameRequested(text){
    const goal=String(text||'').split('本次最新要求优先，替换与它冲突的旧描述：').at(-1);
    if(/[?？]|原尺寸|原画布|原分辨率|原始尺寸|保留.{0,6}(?:留白|透明边|画布|坐标)|(?:不要|禁止|不许|不用|不|别).{0,4}(?:裁|去白边|去透明边)|\d+\s*(?:像素|px|[×x*]\s*\d+)/i.test(goal))return false;
    return /紧贴(?:可见|图案|内容|素材|主体|边界|边缘)|(?:去掉|裁掉|切掉|去除|不要|裁去|剔除|清掉|别留|去)(?:多余的?|外围的?|四周的?|大块的?|周围的?)*(?:透明(?:区|空白|边|留白)|空白边|留白)|按(?:可见)?(?:内容|图案|主体).{0,5}(?:裁|收紧)|trim transparent|crop to content/i.test(goal);
  }
  function visibleFrame(rgba,width,height){
    if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<=0||height<=0||
       width*height>12000000||rgba?.length!==width*height*4)fail('无法核对画板尺寸，未导出。');
    let left=width,top=height,right=-1,bottom=-1;
    for(let y=0,i=3;y<height;y++)for(let x=0;x<width;x++,i+=4){
      if(!rgba[i])continue;
      if(x<left)left=x;if(x>right)right=x;
      if(y<top)top=y;if(y>bottom)bottom=y;
    }
    if(right<0)fail('当前画板完全透明，未交付空白文件。');
    return {left,top,width:right-left+1,height:bottom-top+1};
  }
  // Verify exactly the PNG that would be delivered, not declared layer
  // rectangles (raster layers often include transparent padding).
  async function readComposite(blob){
    const image=await root.createImageBitmap(blob);
    try{
      if(image.width*image.height>12000000)fail('画板过大，未裁切。');
      const canvas=root.document.createElement('canvas');
      canvas.width=image.width;canvas.height=image.height;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,0,0);
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
      return {pixels,frame:visibleFrame(pixels.data,canvas.width,canvas.height)};
    }finally{image.close();}
  }
  async function inspectProjectFrame(doc){
    const bridge=root.NovaFlowSpineSplitBridge;
    const revision=bridge?.captureUiLayerRevision?.();
    if(!revision||!currentProjectLayers(doc)?.size)return null;
    const original=await bridge.getUiLayerExport('png');
    const {pixels,frame}=await readComposite(await(await root.fetch(original.dataUrl)).blob());
    if(!revision.matches())fail('画板在测量时已变化，未采用旧结果。');
    return {canvas:[pixels.width,pixels.height],visible:[frame.left,frame.top,frame.width,frame.height]};
  }
  function frameProject(project,frame){
    if(frame.width<64||frame.height<64)fail('可见范围小于分层画板支持的 64 像素下限，未缩放或裁掉内容。');
    return {...project,width:frame.width,height:frame.height,layers:project.layers.map(p=>({
      ...p,x:p.x-frame.left,y:p.y-frame.top
    }))};
  }
  async function framedDelivery(bridge,doc,binding,revision,file,attach,current){
    const valid=()=>current()&&revision?.matches()&&boardSources.get(doc)===binding&&
      currentProjectLayers(doc)?.size===binding.ids.size&&binding.ids.size===bridge.getState()?.parts?.length;
    if(!valid())fail('画板与工程图层不再一致，未裁切或下载。');
    const {pixels,frame}=await readComposite(file.blob);
    if(!valid())fail('当前画板已变化，未导出旧稿。');
    const project=bridge.exportUiLayerProject();
    if(project.width!==pixels.width||project.height!==pixels.height||project.layers.length!==binding.ids.size)
      fail('预览与分层画布不一致，未交付。');
    const fitted=frameProject(project,frame);
    const canvas=await root.NovaFlowUiDesignLayers.composite(fitted,root.document);
    const actual=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    // Compare premultiplied channels: an 8-bit PNG round-trip can round
    // semitransparent colours. Alpha and pixel coordinates must match exactly.
    for(let y=0;y<frame.height;y++){
      let src=((y+frame.top)*pixels.width+frame.left)*4;
      for(let x=0,dst=y*frame.width*4;x<frame.width;x++,src+=4,dst+=4){
        const a=pixels.data[src+3];
        if(actual[dst+3]!==a)fail('分层稿和预览的透明度不同，未下载。');
        for(let i=0;i<3;i++)if(Math.abs(pixels.data[src+i]-actual[dst+i])*a>255)
          fail('分层稿和预览对不上，已保留原画板，未下载。');
      }
    }
    // Use the editor's PNG encoder so that re-exporting after reopening
    // also preserves unpremultiplied RGB at semitransparent edges.
    const png=canvas.toDataURL('image/png');
    if(!png.startsWith('data:image/png;base64,'))fail('未能生成透明 PNG，未下载。');
    const blob=await(await root.fetch(png)).blob();
    const draft=attach&&new root.Blob([JSON.stringify(fitted)],{type:'application/json'});
    if(!blob?.size||!valid()||blob.size+(draft?.size||0)>256*1024*1024)fail('未能核实导出内容，未发起下载。');
    const result=await downloadFiles([{name:file.name,blob}],'Foart-美工导出');
    if(draft){
      result.projectDownloadId=retainFile('可编辑稿.ui-layers.json',draft);
      binding.editableDraft=true;
    }
    result.frame={...frame,sourceWidth:pixels.width,sourceHeight:pixels.height};
    return result;
  }
  function artDelivery(bridge,format,doc,brief,fitVisible=false,current=()=>true){
    const binding=doc&&boardSources.get(doc);
    const attach=format==='png'&&binding&&includeDraft(brief,binding.editableDraft)&&
      typeof bridge.exportUiLayerProject==='function';
    if(fitVisible){
      if(!binding||format!=='png'||!contentFrameRequested(brief))fail('未确认按可见内容取景，未裁切。');
      const revision=bridge.captureUiLayerRevision?.();
      return file=>framedDelivery(bridge,doc,binding,revision,file,attach,current);
    }
    const parts=attach&&bridge.getState()?.parts;
    return async file=>{
      const result=await downloadFiles([file],'Foart-美工导出');
      if(!attach||!parts?.length||parts!==bridge.getState()?.parts||
         currentProjectLayers(doc)?.size!==parts.length||binding.ids.size!==parts.length)return result;
      try{
        const project=bridge.exportUiLayerProject();
        if(project.layers?.length!==parts.length)return result;
        const blob=new root.Blob([JSON.stringify(project)],{type:'application/json'});
        if(blob.size+result.bytes>256*1024*1024)return result;
        result.projectDownloadId=retainFile('可编辑稿.ui-layers.json',blob);
        binding.editableDraft=true;
      }catch{
        // The preview was already sent. Never repeat that download on failure.
        result.projectLinkError=true;
      }
      return result;
    };
  }
  function setControl(el,value){
    if(el.matches?.('[data-novaflow-export-name-input="1"]')&&root.NovaFlowAgentExportSession?.purpose==='particle-export'){if(root.NovaFlowExportDialogAgent?.setName(el,value)!==true)fail('原生粒子导出名称未写入');return;}
    if(el.type==='radio'){if(!value&&el.checked)fail('单选参数请改选另一项');if(value&&!el.checked)click(el);return;}
    if(el.type==='checkbox'||el.getAttribute('role')==='checkbox'){const current=el.type==='checkbox'?el.checked:el.getAttribute('aria-checked')==='true'||el.getAttribute('aria-pressed')==='true';if(current!==!!value)click(el);return;}
    const proto=el.tagName==='TEXTAREA'?root.HTMLTextAreaElement.prototype:el.tagName==='SELECT'?root.HTMLSelectElement.prototype:root.HTMLInputElement.prototype;
    const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;if(!setter)fail('控件不支持写入');setter.call(el,String(value));
    el.dispatchEvent(new root.Event('input',{bubbles:true}));el.dispatchEvent(new root.Event('change',{bubbles:true}));
    el.dispatchEvent(new root.Event('focusout',{bubbles:true}));
  }
  // Only signal a missing surface before any native action, upload or export.
  function missingSurface(surface,message){
    throw Object.assign(new Error(message),{code:'foart-surface-closed',surface,dispatched:false});
  }
  async function execute(op,{snapshot,toneBatch,placeBatch,previousAdjustments,projectDoc,fingerprint,signal,reviewed,requirements='',optimizerRequirements=requirements,projectDownload=false,onStatus=()=>{},provider='local',modelId,selectionStillCurrent,onlineBusiness,currentDrawingTextOnly,currentDrawingVisionOnly,referenceSource,projectStillCurrent,referenceRoles,uploadReferences,attachmentStillCurrent,replacePageReferencesConfirmed}={}){
    if(currentDrawingTextOnly===true&&op?.action!=='image_optimize')
      fail('该入口只支持当前绘图的纯文字提示词优化，未提交或扣费。');
    if(signal?.aborted)fail('Foart 操作已停止');
    if(op.action==='open')return open(op.surface,{signal});
    if(op.action==='ui_theme'){
      // 换主题 is 小桃's job (Dylan, 2026-11-10): the theme flow runs with the user's own words.
      const rt=root.__NovaFlowArtGenerate,theme=root.FoartUiThemeSwitch;
      if(rt?.captureContext?.().generationSurface!=='ui')missingSurface('ui','请先打开美工生图的 UI 设计模式');
      if(!theme?.runBatch)fail('主题切换工具尚未就绪');
      if(rt.state.running)fail('已有生成正在进行，请稍候');
      const screens=[];
      for(const id of Array.isArray(op.uploadIds)?op.uploadIds:[]){
        const file=await materialFile(id);if(!/^image\/(png|jpeg|webp)$/.test(file.type))fail('主题切换只接受 PNG/JPG/WebP 界面图');
        const dataUrl=await new Promise((resolve,reject)=>{const reader=new root.FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
        screens.push({id:'ui-theme-'+id,name:file.name,dataUrl});
      }
      if(!screens.length){
        const result=rt.selectedResult?.(),ref=(rt.references?.()||[]).find(r=>r?.dataUrl);
        const dataUrl=result?.imageUrl||result?.dataUrl||ref?.dataUrl;if(!dataUrl)fail('请先提供要换主题的界面图');
        screens.push({id:'ui-theme-current',name:result?.name||ref?.name||'界面.png',dataUrl});
      }
      const themes=theme.themeLines(op.theme,{prose:true});if(!themes.length)fail('请写出要换的主题');
      // A result this action just drew in the same theme is not themed again: asked for 当前这张界面, the planner
      // ran ui_theme on each new result in turn (live 2.0.504: three pictures, each further from the screen).
      const themedKey=themes.map(item=>item.name).join('|'),sourceIds=(Array.isArray(op.uploadIds)&&op.uploadIds.length?op.uploadIds.map(id=>String(id).replace(/^result-/,'')):[String(rt.selectedResult?.()?.id||'')]).filter(Boolean);
      const themed=root.__nfXiaotaoThemedResults||(root.__nfXiaotaoThemedResults=new Map());
      if(sourceIds.length&&sourceIds.every(id=>themed.get(id)===themedKey))return {action:op.action,phase:'completed',plannerPrompt:true,provider:rt.state.provider,done:0,total:0,outputs:[],message:'这张图就是刚才按该主题生成的结果，任务已经完成，不再重复生成'};
      // A theme change redesigns the parts for the theme (Dylan: 只换材质不算换主题); 只换皮 is asked for by name.
      // The screen is read by the online picture reader (20-50 s inside a turn, live 2.0.503); when that does
      // not come back the picture is drawn as 换皮. op.inventory is never used: the planner sees no picture
      // and what it wrote there was invented (a reward screen came out as a website, live 2.0.503).
      const layout=['reskin','follow','free'].includes(op.layout)?op.layout:'follow';
      onStatus('正在按主题重画界面…');
      const batch=keepLayout=>theme.runBatch({screens,themes,keepText:op.keepText!==false,keepLayout,variety:false,useSketch:layout!=='free',note:String(op.note||''),signal:signal||new root.AbortController().signal,onProgress:onStatus,requireSketch:true});
      // A screen that could not be read is not drawn as 换皮 any more: that picture added icon rows, changed
      // numbers and kept the old character (live 2.0.512). The user is told, and to try another model
      // (Dylan 2026-11-30: 可以提示换模型); the reader is 桃子's selected online model.
      const outcome=await batch(layout==='reskin'),fellBack=false;
      if(!outcome.done&&layout!=='reskin'&&!signal?.aborted&&!outcome.failed)fail('这次没能读出界面内容，所以没有出图。当前在线模型没读成，请在桃子顶部换一个模型后再发一次；只想换材质不改造型，可以说“只换皮”。');
      if(!outcome.done)fail(outcome.error||'主题切换未生成图片');
      const outputs=(rt.state.results||[]).slice(0,outcome.done).map(item=>({id:item.id,name:item.name,width:item.width,height:item.height}));
      for(const item of outputs)themed.set(String(item.id),themedKey);
      // plannerPrompt: the finished pictures end the turn, like a finished image_generate. Asked again, the
      // planner kept ordering the same theme for the new result and never said done (live 2.0.504 and 506).
      return {action:op.action,phase:'completed',plannerPrompt:true,provider:rt.state.provider,modelLabel:root.NovaFlowArtGenerateModels?.providerTitle?.(rt.state.provider,rt.state)||'',done:outcome.done,total:outcome.total,outputs,message:'已按主题生成 '+outcome.done+' 张界面，已放入结果列表'+(fellBack?'；这次没能读出界面清单，按保留原布局的换皮方式画的':'')+(outcome.error?'；'+outcome.error:'')};
    }
    if(op.action==='ui_layout'){
      if(!uiLayout())missingSurface('ui','请先打开美工生图的 UI 设计模式');
      const result=await root.NovaFlowUiDesignBridge.applyAgentLayout({width:op.width,height:op.height,blocks:copy(op.blocks)});
      const refs=root.__NovaFlowArtGenerate?.references?.()||[];if(!refs.some(ref=>ref?.uiLayoutId===result?.id&&ref.dataUrl))fail('原生布局参考未生成，尚不能制作UI');
      return {action:op.action,phase:'applied',uiLayout:uiLayout(),message:'已创建并启用原生布局参考，共 '+result.data.blocks.length+' 个模块；尚未生成最终UI图片'};
    }
    if(op.action==='particle'){
      if(!/导出|下载|保存/.test(requirements))fail('本次未要求导出粒子');
      if(!particle())missingSurface('particle','请先打开粒子特效');
      if(op.operation==='export_config'){const value=root.NovaFlowParticleAgent[op.all?'exportAllConfigs':'exportConfig'](),output=await downloadFiles([{name:'Foart-粒子配置.json',blob:new root.Blob([value],{type:'application/json'})}],'Foart-粒子配置');return {action:op.action,phase:'completed',outputs:[output],message:'已发起粒子配置下载：'+output.name};}
      const session={files:new Map(),purpose:'particle-export'};root.NovaFlowAgentExportSession=session;let retainSession=false;
      try{
      if(![...root.document.querySelectorAll('[data-novaflow-export-modal-root="1"]')].some(visible)){const button=root.document.querySelector('[data-novaflow-primary-export-entry="1"]');if(!button)fail('原生导出入口尚未就绪');click(button);await sleep(120);}
      if(![...root.document.querySelectorAll('[data-novaflow-export-modal-root="1"]')].some(visible))fail('原生导出对话框未打开，请检查当前账号导出权限');
      if(op.operation==='open_export'){retainSession=true;return {action:op.action,phase:'opened',message:'已打开原生粒子导出参数，尚未导出文件'};}
      const agent=root.NovaFlowParticleExportAgent;if(!agent)fail('粒子原生导出接口尚未就绪');
      const settings=Object.fromEntries(['fps','seconds','width','height','scale','transparent','format'].filter(key=>op[key]!==undefined).map(key=>[key,op[key]]));
      if(op.operation==='export_video'&&op.transparent===true&&!settings.format)settings.format='webm';
      agent.configure(settings);let actual;
      for(let i=0;i<100;i++){if(signal?.aborted)fail('粒子导出已停止');await sleep(50);actual=root.NovaFlowParticleExportAgent.snapshot();if(Object.entries(settings).every(([key,value])=>actual[key]===value))break;}
      if(!Object.entries(settings).every(([key,value])=>actual[key]===value))fail('粒子导出参数尚未写入原生设置，未开始编码');
      if(op.fileName){const input=root.document.querySelector('[data-novaflow-export-name-input="1"]');if(!input)fail('原生导出名称输入框尚未就绪');setControl(input,op.fileName);await sleep(80);if(input.value!==op.fileName)fail('原生导出名称未生效，未开始编码');}
        onStatus('正在使用原生粒子渲染器编码导出…');await root.NovaFlowParticleExportAgent[op.operation==='export_sequence'?'sequence':'video']();await waitNativeIdle(signal,onStatus);
        if(signal?.aborted)fail('已停止等待粒子导出');
        const files=[...session.files].map(([name,blob])=>({name,blob}));if(!files.length)fail('原生粒子导出没有返回实际文件');
        const pngs=files.filter(file=>/\.png$/i.test(file.name)),metadata={fps:actual.fps,frames:pngs.length};
        if(pngs.length){const bytes=await pngs[0].blob.slice(0,24).arrayBuffer(),view=new DataView(bytes);if(view.byteLength<24||view.getUint32(0)!==0x89504e47)fail('原生导出返回的PNG文件头无效');metadata.width=view.getUint32(16);metadata.height=view.getUint32(20);metadata.seconds=pngs.length/actual.fps;}
        const output=await downloadFiles(files,op.fileName||'Foart-粒子'+(op.operation==='export_sequence'?'序列帧':'视频'));root.NovaFlowParticleExportAgent.close();
        return {action:'particle',operation:op.operation,phase:'completed',outputs:[output],exportSettings:actual,...metadata,message:'原生粒子导出已返回 '+files.length+' 个文件，已发起下载：'+output.name+'（'+output.bytes+' 字节）'};
      }finally{if(!retainSession&&root.NovaFlowAgentExportSession===session)root.NovaFlowAgentExportSession=null;}
    }
    // A Photoshop file handed to 桃子: its layers become pictures any tool can take, or layers on the 美工 board.
    if(op.action==='psd'){
      const psd=root.FoartPsd,item=materials.get(op.uploadId);if(!psd)fail('PSD 读取模块未加载');
      if(op.uploadId.startsWith('conversation-')&&!item?.projectCurrent?.())fail('原工程或会话已变化，未读取旧工程。');
      if(!item?.file||!/\.psd$/i.test(item.name||''))fail('这不是一个 PSD 文件，请确认素材编号');
      onStatus('正在读取 '+item.name+'…');
      const doc=item.psd||(item.psd=await psd.read(item.file));
      if(doc.note&&!doc.layers.length)fail(doc.note);
      const toFile=async(canvas,name)=>{const blob=await new Promise(done=>canvas.toBlob(done,'image/png'));if(!blob)fail('图层「'+name+'」导出失败');return new root.File([blob],name.replace(/[\/:*?"<>|]+/g,'_')+'.png',{type:'image/png'});};
      const pick=words=>{const hits=psd.find(doc,words);
          if(op.nextTool&&(hits.length!==1||hits[0].id!==words))fail('工程中的图层编号不匹配，未使用相近名称的素材。');
          if(!hits.length)fail('PSD 里找不到「'+words+'」。可用的名字见素材的图层清单');
        // one name on several layers: a group stands for its content; otherwise the planner names the id
        const groups=hits.filter(layer=>layer.kind==='group');if(hits.length>1&&groups.length===1)return groups[0];
        if(hits.length>1)fail('「'+words+'」对应多个图层：'+hits.slice(0,8).map(layer=>layer.id+' '+layer.path).join('；')+'。请用编号指定');return hits[0];};
      if(op.operation==='extract'){
        const wanted=Array.isArray(op.layers)&&op.layers.length?op.layers.map(pick):[null],outputs=[];
        for(const layer of wanted){
          if(signal?.aborted)fail('已停止读取 PSD');
          const drawn=layer?await psd.render(doc,layer.id):await psd.renderWhole(doc);
          const name=layer?layer.name:String(item.name).replace(/\.psd$/i,''),file=await toFile(drawn.canvas,name),id='tool-result-psd-'+(++psdSequence);
          materials.set(id,{id,kind:'image',name:file.name,file});
          outputs.push({id,name:file.name,width:drawn.canvas.width,height:drawn.canvas.height,left:drawn.left,top:drawn.top,from:layer?layer.path:'整张'});
        }
        return {action:'psd',operation:'extract',phase:'completed',outputs,message:'已从 '+item.name+' 取出 '+outputs.length+' 张图：'+outputs.map(o=>o.from+'（'+o.width+'×'+o.height+'）→ 素材 '+o.id).join('；')+'。这些素材可以像上传的图片一样放进任何位置'};
      }
      if(op.operation==='open'){
        const bridge=root.NovaFlowSpineSplitBridge,projectFrom=root.NovaFlowUiSplitV2?.projectFrom;if(typeof bridge?.importUiLayerProject!=='function'||!projectFrom)fail('美工图层入口尚未就绪');
        const roots=Array.isArray(op.layers)&&op.layers.length?op.layers.map(pick):null;
        const inside=layer=>!roots||roots.some(top=>layer.id===top.id||layer.path.startsWith(top.path+'/'));
        // bottom first, as the board stacks them; hidden layers stay out unless they were asked for by name
        const leaves=doc.layers.filter(layer=>layer.kind==='layer'&&layer.width&&layer.height&&inside(layer)&&(layer.shown||roots?.some(top=>top.id===layer.id))).reverse();
        if(!leaves.length)fail('这个范围里没有可见的图层');
        if(leaves.length>120)fail('一次最多放 120 个图层，这里有 '+leaves.length+' 个；请指定其中的组');
        await open('drawing',{signal});
        const layers=[];
        let nextUpdate=0;
        for(const [index,layer] of leaves.entries()){
          if(signal?.aborted)fail('已停止读取 PSD');
          // A panel refresh can cost more than decoding a small layer.
          // Yield between batches so a stop can still interrupt the import.
          if(!index||Date.now()>=nextUpdate||index+1===leaves.length){
            if(index)await sleep(0);
            if(signal?.aborted)fail('已停止读取 PSD');
            onStatus('正在取出图层 '+(index+1)+' / '+leaves.length+'：'+layer.name);
            nextUpdate=Date.now()+160;
          }
          const drawn=await psd.render(doc,layer.id);
          layers.push({name:layer.name,group:layer.path.includes('/')?layer.path.slice(0,layer.path.lastIndexOf('/')):'',x:layer.left,y:layer.top,width:layer.width,height:layer.height,dataUrl:drawn.canvas.toDataURL('image/png')});
          drawn.canvas.width=1;
        }
        if(signal?.aborted)fail('已停止读取 PSD');
        const result=await bridge.importUiLayerProject(projectFrom([doc.width,doc.height],layers,{psd:{name:item.name}}),{name:String(item.name).replace(/\.psd$/i,''),activate:true});
        if(!result)fail('PSD 图层没有放进美工');
        const active=bridge.getState?.(),parts=active?.parts;
        const receipt={action:'psd',operation:'open',phase:'completed',layers:layers.map(layer=>layer.name),message:'已把 '+item.name+' 的 '+layers.length+' 个图层放进美工画板（'+doc.width+'×'+doc.height+'），图层名和位置与 PSD 一致'};
        // Retain the exact chosen subset for subsequent observations and downloads.
        // Bind only an exact set of visible leaf IDs. A name, group or expanded
        // selection needs a fresh observation before planning any edits.
        const exact=!roots||op.layers.length===leaves.length&&new Set(op.layers).size===leaves.length&&
          leaves.every(layer=>layer.shown&&op.layers.includes(layer.id));
        if(result.setId&&active?.activeSplitSetId===result.setId&&parts?.length===layers.length&&
           parts.every((p,i)=>p.id&&p.name===layers[i].name&&['x','y','width','height'].every(k=>p[k]===layers[i][k])&&p.visible!==false)&&
           new Set(parts.map(p=>p.id)).size===parts.length){
          const source={setId:result.setId,ids:new Map(leaves.map((l,i)=>[l.id,parts[i].id]))};
          if(exact)importTargets.set(receipt,source);
          boardSources.set(doc,source);
        }
        return receipt;
      }
      fail('PSD 操作无效');
    }
    // A Spine project handed to 桃子 (json + atlas + its pages, or a .skel) opens in 动画 as one more project.
    if(op.action==='spine_open'){
      const ids=Array.isArray(op.uploadIds)?op.uploadIds:[],files=[];
      for(const id of ids)files.push(await materialFile(id));
      if(!files.some(file=>/\.(?:json|skel)$/i.test(file.name)))fail('没有 Spine 工程的 .json 或 .skel 文件');
      await open('animation',{signal});
      const panel=root.NovaFlowAutoMeshPanel;if(typeof panel?.importPhotoshopProject!=='function')fail('动画工程导入入口尚未就绪');
      let said='';onStatus('正在把工程导入动画…');
      const opened=await panel.importPhotoshopProject(files,text=>{said=String(text||'');},{operation:'append'});
      if(!opened||opened.canceled)fail(said||'工程没有导入');
      const context=root.NovaFlowSkeletonEditor?.api?.()?.agentContext?.()||null;
      return {action:'spine_open',phase:'completed',files:files.map(file=>file.name),context,message:'已把 Spine 工程导入动画：'+files.find(file=>/\.(?:json|skel)$/i.test(file.name)).name+(said?'（'+said+'）':'')};
    }
    if(op.action==='tool'){
      const exportGoal=optimizerRequirements.split('本次最新要求优先，替换与它冲突的旧描述：').at(-1);
      const archive=op.download===true&&op.operation==='run'&&op.inputIds?.every(id=>id.startsWith('tool-result-'))&&requestedArchive(exportGoal);
      if((op.operation==='export'||op.download===true)&&(!projectDownload&&!archive&&!/导出|下载|保存/.test(exportGoal)||
        /(?:不要|不必|不用|无需|不需要|先不|(?<!分)别|不允许|拒绝|禁止|暂不|不想|无法|取消|停止|暂停|不)(?:再|直接|自动|单独|分别|逐一|帮我|给我|实际|先|马上|立即|进行|去|做|执行|点|点击|任何|开始|一键|批量|\s)*(?:导出|下载|保存)/.test(exportGoal)))fail('本次未授权下载，未导出文件');
      if(op.download===true&&(!imageTools.includes(op.name)||op.operation!=='run'||!op.inputIds?.length))fail('没有确认本次要下载的文件');
      let tool=root.NovaFlowProductionTools?.[op.name],before=tool?.snapshot();
      if(before&&!before.active&&!before.busy&&imageTools.includes(op.name)&&tool?.run&&(tool.addFiles||tool.files)&&op.operation==='run'&&
        op.inputIds?.length&&op.inputIds.every(id=>id.startsWith('tool-result-')&&materials.get(id)?.kind==='image')){
        if(signal?.aborted)fail('已停止操作');
        onStatus('正在连接所选图片工具…');
        await open('tools',{signal});
        for(let i=0;i<20&&!signal?.aborted;i++){
          tool=root.NovaFlowProductionTools?.[op.name];before=tool?.snapshot();
          if(before?.active||before?.busy)break;
          const entry=Array.from(root.document.querySelectorAll('[data-novaflow-tools-entry]')).find(el=>
            el.getAttribute('data-novaflow-tools-entry')===op.name&&!el.disabled&&visible(el));
          if(entry){
            click(entry);
            for(let j=0;j<20&&!signal?.aborted&&!tool.snapshot().active;j++)await sleep(50);
            before=tool.snapshot();
            break;
          }
          await sleep(50);
        }
        if(signal?.aborted)fail('已停止操作');
      }
      if(before&&!before.active&&!before.busy)missingSurface('tools','请先打开对应工具并等待就绪');
      if(!before?.active||before.busy)fail('请先打开对应工具并等待就绪');
      let inputIds=op.inputIds||(op.name!=='spine_atlas'&&before.selectedId&&/同一张|这张|刚才|上一步|上次|实际结果|这一个|这个结果/.test(requirements)&&!/全部|批量|所有/.test(requirements)?[before.selectedId]:undefined);
      const latestRequirements=requirements.split('本次最新要求优先，替换与它冲突的旧描述：').at(-1);
      const continueOutput=op.operation==='run'&&lastToolOutput&&/(?:刚才|上次|上一|实际结果|压缩结果)/.test(latestRequirements)&&/(?:结果|输出)/.test(latestRequirements)&&!/全部|批量|所有/.test(latestRequirements);
      // 把一份素材放进这个工具的原生输入，返回工具里对应的那一项（same：工具里已有的哪一项就是它）
      const bindMaterial=async(expected,same,missing)=>{
        let bound=before.items.find(same);
        if(!bound){
          const file=await materialFile(expected);file.__nfFoartMaterialId=expected;
          const previousIds=new Set(before.items.map(item=>item.id));
          onStatus('正在接入「'+file.name+'」…');
          if(typeof tool.addFiles==='function')await tool.addFiles([file]);
          else{
            const accepts=control=>!control.accept||control.accept.split(',').some(token=>{token=token.trim().toLowerCase();return token==='*/*'||token===file.type.toLowerCase()||token.endsWith('/*')&&file.type.toLowerCase().startsWith(token.slice(0,-1))||token.startsWith('.')&&file.name.toLowerCase().endsWith(token);});
            const inputs=catalog().filter(control=>control.kind==='file'&&!control.disabled&&accepts(control));
            if(inputs.length!==1)fail('素材的原生输入位置不唯一，未处理旧素材');
            await execute({action:'assign_upload',controlId:inputs[0].id,uploadId:expected},{signal,requirements,onStatus,provider});
          }
          for(let attempt=0;attempt<30;attempt++){
            if(attempt)await sleep(50);
            tool=root.NovaFlowProductionTools[op.name];before=tool.snapshot();
            bound=before.items.find(item=>!previousIds.has(item.id)&&(item.sourceMaterialId===expected||item.name===file.name&&item.inputBytes===file.size));
            if(bound)break;
          }
        }
        if(!bound)fail(missing);
        return bound;
      };
      if(op.targetFormat!==undefined&&(op.operation!=='run'||op.name!=='image_format_convert'||
        !['jpg','png','webp'].includes(op.targetFormat)||!before.settings?.formats?.includes(op.targetFormat)||typeof tool.setFormat!=='function'))
        fail('该工具不支持指定的目标格式。');
      if(op.inputIds?.some(id=>id.startsWith('tool-result-'))){
        // Only batch adapters that preserve File identity even when a decoder rejects an item.
        // The same per-ID checks below determine the final order; never guess by name.
        if(tool.bindsMaterialBatch===true&&op.operation==='run'&&op.inputIds.length>1&&
          new Set(op.inputIds).size===op.inputIds.length&&imageTools.includes(op.name)&&
          op.inputIds.every(id=>id.startsWith('tool-result-')&&materials.get(id)?.kind==='image'&&
            !before.items.some(item=>item.sourceMaterialId===id||item.id===id))){
          const files=await Promise.all(op.inputIds.map(async id=>{
            const file=await materialFile(id);
            file.__nfFoartMaterialId=id;
            return file;
          }));
          const live=tool.snapshot();
          if(signal?.aborted||live.busy||!live.active||selectionStillCurrent&&!selectionStillCurrent())fail('工具状态已变化，未接入本批素材');
          onStatus('正在接入本批 '+files.length+' 张素材…');
          await tool.addFiles(files);
          before=tool.snapshot();
          if(!op.inputIds.every(id=>before.items.filter(item=>item.sourceMaterialId===id).length===1))
            fail('本批素材未全部接入，未处理其他文件');
        }
        const ids=[];
        for(const id of op.inputIds){
          if(signal?.aborted)fail('已停止传递素材');
          const source=materials.get(id);
          const transferable=id.startsWith('tool-result-')&&source?.kind==='image'&&
            imageTools.includes(op.name);
          const matches=before.items.filter(item=>item.id===id||transferable&&item.sourceMaterialId===id);
          if(matches.length>1||!matches.length&&(!transferable||op.operation!=='run'))fail('没有唯一对应的素材，未处理其他文件');
          const bound=matches[0]||await bindMaterial(id,item=>item.sourceMaterialId===id,'未能绑定上一步的素材');
          if(!matches.length&&bound.sourceMaterialId!==id||ids.includes(bound.id))fail('素材来源无法核实或重复，未处理其他文件');
          ids.push(bound.id);
        }
        inputIds=ids;
      }else if(continueOutput){
        const expected=lastToolOutput.id;
        inputIds=[(await bindMaterial(expected,item=>item.sourceMaterialId===expected,'上一份实际输出尚未进入当前工具，未处理旧素材')).id];
      }
      // 2026-12-03 线上 2.0.542：新对话里传了 mage.png，PNG 压缩里还留着上一段对话的 badge.png；「这张图」按工具里选中的那张处理，
      // 压缩和转 WebP 都做在了旧图上。这次对话带来的图（视频工具则是视频）工具里还没有，就先放进去，只处理它。
      else if(op.operation==='run'&&!op.inputIds&&!/全部|批量|所有/.test(latestRequirements)){
        const kind=/^(?:mp4_compress|video_format_convert)$/.test(op.name)?'video':/^(?:png_compress|jpg_compress|png_remove_black|image_format_convert)$/.test(op.name)?'image':'';
        const fits=item=>item.kind===kind&&(op.name!=='png_compress'&&op.name!=='png_remove_black'||/\.png$/i.test(item.name||'')||/^data:image\/png/.test(item.dataUrl||''))&&(op.name!=='jpg_compress'||/\.jpe?g$/i.test(item.name||'')||/^data:image\/jpeg/.test(item.dataUrl||''));
        const pick=prefix=>[...materials.values()].filter(item=>item.id.startsWith(prefix)&&fits(item));
        // 这句话带了素材就处理它；没带就是这段对话前面带来的那份
        const uploads=kind?(pick('upload-').length?pick('upload-'):pick('conversation-')):[];
        if(uploads.length){
          const ids=[];
          for(const upload of uploads){
            // 编号按位置给（upload-0…），换了对话会重复，前一句放进来时又是另一个编号：按名字和大小认同一份
            const file=await materialFile(upload.id);
            ids.push((await bindMaterial(upload.id,item=>item.name===file.name&&item.inputBytes===file.size,'这次的素材没有进入当前工具，未处理旧素材')).id);
          }
          inputIds=ids;
        }
      }
      if(inputIds?.some(id=>!before.items.some(item=>item.id===id)))fail('要处理的工具素材已不存在');
      if(op.operation==='run'&&!before.items?.length)fail('请先提供该工具需要的素材');
      if(signal?.aborted||!before.active||before.busy)fail('当前工具状态已变化，未开始处理。');
      if(op.operation==='export'){
        const files=(await tool.files()).filter(file=>!inputIds||inputIds.includes(file.id));
        if(inputIds?.some(id=>files.filter(f=>f.id===id).length!==1))fail('部分指定文件没有可导出的结果，未发起不完整下载');
        if(signal?.aborted)fail('已取消导出');
        const result=await downloadFiles(files,op.name);
        return {action:'tool',name:op.name,operation:'export',phase:'completed',inputs:files.map(f=>({id:f.id,name:f.name})),outputs:[result],message:'已发起下载：'+result.name+'（'+result.bytes+' 字节）'};
      }
      if(op.targetFormat){
        if(before.settings?.format!==op.targetFormat)await tool.setFormat(op.targetFormat);
        const active=tool.snapshot();
        if(signal?.aborted||!active.active||active.busy||active.settings?.format!==op.targetFormat||
          inputIds?.some(id=>!active.items.some(item=>item.id===id)))fail('格式或输入已变化，未运行工具。');
      }
      onStatus('正在使用原生工具处理…');await tool.run(inputIds);await sleep(60);await waitNativeIdle(signal,onStatus);
      const after=root.NovaFlowProductionTools[op.name].snapshot(),targetItems=after.items?.filter(i=>!inputIds||inputIds.includes(i.id))||[],outputs=targetItems.filter(i=>i.output&&i.status!=='error').map(i=>i.output);
      const failed=targetItems.filter(i=>!i.output||i.status==='error');
      if(op.operation==='run'&&(!outputs.length||failed.length))fail(failed.map(i=>i.name+'：'+(i.message||i.status)).join('；')||'原生工具未返回实际输出');
      if(inputIds?.some(id=>!targetItems.some(item=>item.id===id))||op.targetFormat&&outputs.some(o=>o.format!==op.targetFormat))
        fail('实际输出与选择的素材或格式不一致，未进行后续导出。');
      if(outputs.length===1||outputs.length>1&&imageTools.includes(op.name)){
        const files=await root.NovaFlowProductionTools[op.name].files?.()||[];
        lastToolOutput=null;
        for(const [i,output] of outputs.entries()){
          const actual=files.find(file=>file.id===output.id);
          if(!actual||!actual.blob&&!actual.url)continue;
          const id='tool-result-'+root.crypto.randomUUID(),kind=/\.(png|jpe?g|webp)$/i.test(actual.name)?'image':/\.(mp4|webm|mov)$/i.test(actual.name)?'video':'tool';
          materials.set(id,{...actual,id,kind});
          outputs[i]={...output,uploadId:id};
          if(outputs.length===1)lastToolOutput={id,tool:op.name,name:actual.name,bytes:output.bytes};
        }
        if(op.download===true){
          const requested=outputs.map(o=>files.find(file=>file.id===o.id&&file.name===o.name));
          if(signal?.aborted||selectionStillCurrent&&!selectionStillCurrent())fail('任务已变化，未下载处理结果。');
          if(requested.length!==inputIds.length||requested.some((file,i)=>!file||
            file.blob&&file.blob.size!==outputs[i].bytes)||new Set(requested).size!==requested.length)
            fail('没有取齐本批处理结果，未下载部分文件。');
          const label=op.targetFormat?.toUpperCase()||op.name;
          const packet=await downloadFiles(requested,archive?label+'-'+outputs.length+'份':op.name,
            {archive,offerOnly:archive&&!/下载|保存到本地/.test(exportGoal)});
          outputs.push(packet);
        }
        // Preserve batch siblings and source handles for later tools, within
        // a bounded cache. A batch never selects an arbitrary "last" image.
        const cached=[...materials.keys()].filter(key=>key.startsWith('tool-result-'));
        let bytes=0;
        for(const [index,key] of cached.reverse().entries()){
          const source=materials.get(key);
          bytes+=source.blob?.size||source.file?.size||0;
          if(index>0&&(bytes>128*1024*1024||index>=48))materials.delete(key);
        }
      }
      const inputs=before.items.filter(item=>!inputIds||inputIds.includes(item.id)).map(item=>({id:item.id,name:item.name,bytes:item.inputBytes,sourceMaterialId:item.sourceMaterialId}));
      return {action:'tool',name:op.name,operation:op.operation,phase:op.operation==='run'?'completed':'returned',inputs,outputs,atlases:after.atlases,message:op.operation==='run'?'原生工具已返回实际结果':'已调用原生导出，请以工具保存状态为准'};
    }
    if(op.action==='effect_generate'){
      const tool=root.NovaFlowAifxMvp;let before=effects();if(!before?.source||before.busy)fail('特效素材尚未就绪');
      // 三种做法：图片加特效要一张底图，视频加特效 / 特效换风格要一段视频；手上的素材不对就说清楚，不让面板自己改成另一种
      if(op.mode&&op.mode!==before.mode){
        if(op.mode==='picture'?before.sourceKind!=='picture':before.sourceKind==='picture')fail(EFFECT_MODES[op.mode]+'需要'+(op.mode==='picture'?'一张底图':'一段视频')+'，当前素材是'+(before.sourceKind==='picture'?'一张图':'一段视频')+'；请先放入对应素材');
        tool.setMode?.(op.mode);await sleep(60);before=effects();if(before?.mode!==op.mode)fail('特效模式没有切到'+EFFECT_MODES[op.mode]);
      }
      // 图片加特效 / 视频加特效 always need the sentence; 特效换风格 needs it only with no style or reference. The user's own words fill 特效描述 rather than stopping.
      if(!String(before.supplement||'').trim()&&(before.mode!=='restyle'||!before.references?.length&&!before.styles?.length&&!before.attributeLabel)){if(/PSD|工程|规格|导出|图层/i.test(requirements))fail('「特效描述」还是空的：先用 set_control 把要什么特效写成一句话放进去（只写特效本身，不写取图、工程和导出这些步骤），再生成');const words=String(requirements||'').replace(/(?:请|帮我|给我|麻烦)|(?:用|给|为|在|把)?(?:这|那)(?:段|个|张|组)?[^，。,]{0,8}?(?:视频|素材|图片|图|序列帧?|动图)(?:上面?|里面?)?(?:加上?|添加|配上?)?|(?:生成|制作|做成?|变成|改成|换成)|(?:一|1)(?:个|段|组|种)|AI\s*|特效|效果/gi,' ').replace(/\s+/g,' ').replace(/^[的，,。\s]+|[的，,。\s]+$/g,'').slice(0,400);if(words){const field=root.document.getElementById('novaflow-aifx-prompt-supplement');if(field){setControl(field,words);await sleep(60);}if(!String(tool.getState().supplement||'').trim())tool.setSupplement?.(words);}}
      const abort=()=>tool.cancel?.();signal?.addEventListener('abort',abort,{once:true});
      try{onStatus('正在按原有特效材质、形状和运动规则编译并生成…');const selected=root.NovaFlowXiaotaoArtAgent?.panel?.controller?.businessModelSnapshot?.();await tool.runProductionPipeline({model:selected?.provider==='api'?selected.modelId:''});if(signal?.aborted)fail('已停止特效生成');const after=effects(),ids=new Set(before.candidates.map(c=>c.id)),outputs=after.candidates.filter(c=>!ids.has(c.id)&&c.frames>0);if(!outputs.length)fail('特效没有返回新结果');return {action:op.action,phase:'completed',outputs,mode:after.mode,modeLabel:after.modeLabel,selected:after.selected,displayedSource:after.displayedSource,attributeLabel:after.attributeLabel,strength:after.strength,message:(after.modeLabel?'「'+after.modeLabel+'」':'')+'已用'+(after.styles?.length?after.styles.join('、'):after.attributeLabel||(after.mode==='restyle'?'当前材质':'特效描述'))+'生成 '+outputs.length+' 个新特效候选（'+outputs.map(o=>o.frames+' 帧'+(o.layers===2?'，两层：图外面一层 + 图里面一层（'+(o.innerBlend==='normal'?'带内容，正常混合':'只有多出来的光，叠加')+'）':o.under?'，垫在图下面':'')).join('、')+'）'+(after.displayedSource==='result'?'，结果已显示在画板。':'。'),optimization:{framework:'native-aifx-material-shape-lifecycle'}};}finally{signal?.removeEventListener('abort',abort);}
    }
    if(op.action==='effect_export'){
      if(!/导出|下载|保存/.test(requirements))fail('本次未要求导出特效');
      const before=effects();if(!before||before.busy)fail('特效尚未准备好导出');
      const candidateId=before.displayedSource==='result'?before.candidates[before.selected]?.id:null;
      if(/(?:当前|选中|生成).{0,8}(?:候选|结果)|不(?:要)?导出源/.test(requirements)&&before.displayedSource!=='result')fail('当前预览是原素材，尚未选中要导出的生成候选');
      // 图片加特效 / 视频加特效: what sits on the board before a result is the picture's stand-in clip or the user's own video, never something to hand back as the effect
      if(before.mode!=='restyle'&&before.mode&&before.displayedSource!=='result')fail('特效还没有生成出结果，没有可导出的内容');
      if(op.format==='spine'){
        if(typeof root.NovaFlowAifxMvp.agentSpineProjectFiles!=='function')fail('特效的动画工程导出尚未就绪');
        if(before.displayedSource!=='result'||!candidateId)fail('还没有生成出的特效结果，不能导出动画工程');
        onStatus('正在把特效打包成动画工程…');
        const made=await root.NovaFlowAifxMvp.agentSpineProjectFiles(),now=effects();
        if(now.candidates[now.selected]?.id!==candidateId)fail('导出期间所选特效已变化，未下载旧候选');
        if(!made.files?.length)fail('动画工程没有生成出文件');
        const result=await downloadFiles(made.files,'Foart-特效动画工程');
        return {action:op.action,phase:'completed',format:'spine',candidateId,spec:made.spec,slot:made.slot,frames:made.frames,files:made.files.map(file=>file.name),outputs:[result],message:'已导出动画工程（'+made.files.length+' 个文件：'+made.files.slice(0,4).map(file=>file.name).join('、')+(made.files.length>4?' …':'')+'）'+(made.spec?'，插槽、帧数、时间和 Spine '+made.spec.version+' 版本照旧工程「'+made.spec.name+'」':'，Spine '+made.version+'，没有旧工程所以是新建的单插槽工程')+'，特效在插槽 '+made.slot+'、'+made.frames+' 帧；已发起下载：'+result.name};
      }
      const files=await root.NovaFlowAifxMvp.agentFiles(op.format),after=effects();
      if(after?.displayedSource!==before.displayedSource||candidateId&&after.candidates[after.selected]?.id!==candidateId)fail('导出期间所选特效已变化，未下载旧候选');
      const result=await downloadFiles(files,'Foart-特效序列帧');
      return {action:op.action,phase:'completed',format:op.format,exportSource:before.displayedSource,candidateId,outputs:[result],message:'已将'+(candidateId?'当前生成候选':'原素材')+'导出为'+(op.format==='seq'?result.count+' 张透明 PNG 序列帧'+(files.some(file=>/_inner_\d+\.png$/.test(file.name))?'（含图里面那层 _inner）':'')+(files.some(file=>/_front_\d+\.png$/.test(file.name))?'（含角色身前那层 _front）':''):'视频')+'，已发起下载：'+result.name+'（'+result.bytes+' 字节）'};
    }
    if(op.action==='ui_select'){const selected=root.NovaFlowUiDesignDrawing?.selectAgentBlock(op.blockId);if(!selected)fail('UI修改区域未选中');return {action:op.action,phase:'applied',blockId:selected.blockId,name:selected.block.name,message:'已选中UI模块：'+selected.block.name};}
    if(op.action==='animation'){const api=root.NovaFlowSkeletonEditor?.active?.()&&root.NovaFlowSkeletonEditor.api();if(!api?.agentAction)fail('动画编辑器尚未就绪');if(op.operation==='inspect_project'){
      if(typeof api.agentInspectProject!=='function')fail('当前动画编辑器不支持只读工程检查');
      const inspection=api.agentInspectProject();return {action:'animation',operation:op.operation,phase:'observed',inspection,message:'已读取当前动画工程状态'};
    }if(op.operation==='inspect_bones'){
      if(typeof api.agentInspectBones!=='function')fail('当前动画编辑器不支持只读关键帧检查');
      const inspection=api.agentInspectBones(op);
      return {action:'animation',operation:op.operation,phase:'observed',inspection,message:inspection.complete?'已读取当前动画的目标骨骼关键帧':'关键帧信息不完整，不能据此执行相对修改'};
    }if(['export_project','export_media'].includes(op.operation)){
      const positive=root.NovaFlowXiaotaoUpload?.positiveTaskText?.(requirements)??requirements.replace(/(?:不要|不用|无需|不需要|不导出)[^，。；,;\n]*/g,'');
      if(!/导出|下载|export/i.test(positive))fail('本次未要求导出动画');
      const files=[],write=async(name,bytes)=>{files.push({name,blob:new root.Blob([bytes],{type:/\.png$/i.test(name)?'image/png':'application/octet-stream'})})};
      onStatus('正在使用原生动画导出器编码实际文件…');
      const result=op.operation==='export_project'?await api.exportSelectedProjects({version:op.version||api.agentContext().exportVersion,skel:op.format==='skel',packed:op.packed!==false,write}):await api.exportMedia({kind:op.kind==='sequence'?'frames':'video',format:op.format||'mp4',mode:op.mode||'independent',name:op.name,transparent:op.transparent??(op.kind==='sequence'),encoder:root.electronAPI,write});
      if(signal?.aborted)fail('已停止等待动画导出');if(result?.canceled||!files.length)fail('原生动画导出未返回文件');
      // A skeleton with no images writes an empty .atlas; it is left out instead of failing the whole export.
      const nonEmpty=files.filter(file=>file.blob.size>0);if(!nonEmpty.length)fail('原生动画导出返回的文件都是空的');files.splice(0,files.length,...nonEmpty);
      const output=await downloadFiles(files,op.name||'Foart-动画'+(op.operation==='export_project'?'工程':op.kind==='sequence'?'序列帧':'视频'));
      return {action:'animation',operation:op.operation,phase:'completed',projects:result.projects?.map(p=>({name:p.name,images:p.images,missing:p.missing})),outputs:[output],message:'原生动画导出已返回 '+files.length+' 个实际文件，已发起下载：'+output.name+'（'+output.bytes+' 字节）'};
    }if(op.operation==='from_art_layers'){const R=root.NovaFlowMotionRecipes,bridge=root.NovaFlowSpineSplitBridge,st=bridge?.getState?.();if(!R?.projectFromLayers)fail('动作合成模块尚未加载');const parts=(st?.parts||[]).filter(p=>p&&p.visible!==false&&p.dataUrl&&p.width>0&&p.height>0).sort((a,b)=>(Number(a.layer)||0)-(Number(b.layer)||0));if(parts.length<2)fail('美工里还没有拆好的图层，先在美工运行一键拆图');onStatus('正在把 '+parts.length+' 个美工图层建成动画工程…');const src=R.projectFromLayers(parts,st.sourceSize,{name:op.name||st.source?.fileName});const ok=await api.loadSource(src,{operation:'append',noFolderAsk:true});if(!ok||!api.loaded())fail('动画工程没有建立');return {action:'animation',operation:op.operation,phase:'completed',layers:parts.length,context:api.agentContext(),message:'已把美工的 '+parts.length+' 个图层建成新的动画工程（还没有骨骼，做角色动作时会自动架设、蒙皮、权重）'};}if(op.operation==='add_effect'){onStatus('正在加特效…');const result=await api.agentAction(op);if(result?.phase!=='applied')fail('特效没有写入');return {action:'animation',operation:'add_effect',phase:'applied',effect:result.effect,animation:result.animation,time:result.time,end:result.end,layers:result.layers,context:result.context,message:result.parts?'已给动画「'+result.animation+'」配上'+result.label+'（'+(result.kit==='loop'?'循环段':'进场段')+'）：'+result.parts.map(p=>p.label).join('、')+'，共 '+result.layers+' 层':'已在动画「'+result.animation+'」的 '+Math.round(result.time*100)/100+' 秒处加上「'+result.label+'」，共 '+result.layers+' 层'+(result.under?'，放在主体后面':'')+(result.read&&result.read.swing?'，跟着挥动的轨迹':'')+(result.tone?'，色调用'+({fire:'火红',gold:'金色',green:'青绿',ice:'冰蓝',purple:'紫色'}[result.tone]||'')+(op.tone?'':'（配主体的颜色）'):'')};}if(op.operation==='motion'){onStatus('正在生成动作…');const result=await api.agentAction(op);if(result?.phase!=='applied')fail('动作没有写入');return {action:'animation',operation:'motion',phase:'applied',motion:result.motion,animation:result.animation,report:result.report,prepared:result.prepared,context:result.context,into:result.into,message:(result.into==='merged'?'已把动作加进动画「'+result.animation+'」':result.into==='filled'?'已写进动画「'+result.animation+'」':result.into==='beside'?'原有动画「'+result.kept+'」保持不变，新动作放在「'+result.animation+'」':'已生成动画「'+result.animation+'」')+'：'+(result.report?.keys||0)+' 个关键帧'+(result.prepared?'；先自动架设了 '+result.prepared.bones+' 根骨、蒙皮 '+result.prepared.meshes+' 层':'')};}if(op.operation==='new_project'){if(!/新建|新工程|创建.{0,6}工程|new project/i.test(requirements))fail('本次未要求新建动画工程');const result=await api.newProject(op.name,{operation:'append'});if(!result||!api.loaded())fail('原生动画工程未建立');return {action:op.action,phase:'completed',operation:op.operation,context:api.agentContext(),message:'已新增独立动画工程：'+result.name};}if(op.operation==='resize_pictures'){onStatus('正在缩放素材…');const result=await api.agentAction(op);if(result?.phase!=='applied')fail('素材缩放没有完成');return {action:'animation',operation:'resize_pictures',phase:'applied',pictures:result.pictures,regions:result.regions,meshes:result.meshes,percent:result.percent,context:result.context,message:'已把 '+result.pictures+' 张素材缩到 '+result.percent+'%，'+(result.regions+result.meshes)+' 个附件用自身缩放补回，画面不变（可撤销，保存工程时写入图片）'+(result.skipped?'；'+result.skipped+' 张没缩放':'')};}if(op.operation==='paste_mesh'){onStatus('正在粘贴网格…');const result=await api.agentAction(op);if(result?.phase!=='applied')fail('网格没有粘贴');return {action:'animation',operation:'paste_mesh',phase:'applied',count:result.count,source:result.source,lock:result.lock,context:result.context,message:'已把网格「'+result.source+'」的顶点和权重粘贴到 '+result.count+' 个附件'+(result.lock?'（锁定顶点：改原网格时一起变）':'（不锁定，各自独立）')};}if(op.operation==='auto_rig'){if(!/自动(?:架设|骨骼|绑定|搭建)|骨架生成|(?:生成|建|搭|做|重做|重新生成)(?:一[套副个])?骨(?:架|骼)|auto.?rig/i.test(requirements))fail('未要求自动架设（骨架生成），未替换当前骨架');if(typeof api.autoRig!=='function')fail('原生自动架设尚未就绪');onStatus('正在运行原生自动架设…');const result=await api.autoRig(onStatus);if(!result||!(result.bones>0))fail('原生自动架设没有返回骨架结果');return {action:'animation',operation:'auto_rig',phase:'applied',...result,context:api.agentContext(),message:'原生自动架设已完成：'+result.bones+' 根骨骼、'+result.ik+' 个IK约束、'+result.layers+' 个图层'};}const result=await api.agentAction(op);return {action:op.action,...result,message:result.slot?(op.operation==='create_slot'?'已新建':op.operation==='update_slot'?'已修改':'已选中')+'原生插槽：'+result.slot.name+'，父骨骼 '+result.slot.bone:result.skin?(op.operation==='create_skin'?'已新建':'已选中')+'原生皮肤：'+result.skin.name:result.constraint?(op.operation==='create_constraint'?'已建立':op.operation==='update_constraint'?'已修改':'已选中')+'原生'+({ik:'IK',transform:'变换',path:'路径'}[op.constraintKind]||'')+'约束“'+result.constraint.name+'”：'+result.constraint.bones.join(' → ')+'，目标 '+result.constraint.target+(op.constraintKind==='ik'?'，混合 '+(result.constraint.mix??1):''):result.attachment?(op.operation==='auto_mesh'?'已运行原生自动蒙皮：':op.operation==='auto_weights'?'已运行原生自动权重：':'已打开原生附件：')+result.attachment.name+'（'+result.attachment.vertexCount+' 个顶点）':op.operation==='key_bones'?'已向原生动画写入 '+result.keyCount+' 组骨骼关键帧':op.operation==='seek'?'已定位到第 '+op.frame+' 帧':op.operation==='select_bone'?'已选中骨骼：'+op.boneName:op.operation==='create_bone'?'已新建骨骼：'+op.name:op.operation==='update_bone'?(result.changed===false?'骨骼参数已符合要求，未重复修改：':'已修改骨骼：')+op.boneName:op.operation==='create_animation'?'已新建动画：'+op.name:op.operation==='select_animation'?'已切换动画：'+op.name:({play:'已播放动画',pause:'已暂停动画',undo:'已撤销上一步动画修改',redo:'已重做动画修改'}[op.operation]||'已更新原生动画')};}
    if(op.action==='use_result')return useResult(reviewed);
    if(op.action==='pose_select'){const selected=root.NovaFlowPoseReferenceTool?.agentSelectBone?.(op.boneName);if(!selected)fail('请先打开姿势参考工具');return {action:op.action,phase:'applied',...selected,message:'已选中姿势关节：'+selected.label};}
    if(op.action==='frame_open')return frameOpen(op.resourceId,{signal,onStatus});
    if(op.action==='frame_select'){const tool=root.NovaFlowVideoFrameEditTool;if(!tool?.agentSelectRange)fail('帧编辑选择工具尚未加载');return {action:op.action,phase:'applied',...tool.agentSelectRange(op.startFrame,op.endFrame),message:'已选中第'+(op.startFrame+1)+'至'+(op.endFrame+1)+'帧'};}
    if(op.action.startsWith('image_'))return image(op,{signal,requirements:optimizerRequirements,onStatus,provider,modelId,onlineBusiness,selectionStillCurrent,currentDrawingTextOnly,currentDrawingVisionOnly,referenceSource,projectStillCurrent,referenceRoles,uploadReferences,attachmentStillCurrent,replacePageReferencesConfirmed});
    if(op.action==='media'){
      await open(op.operation.target);
      const media=root.NovaFlowMediaAgent,context=media.capture();
      const result=await media.execute({planId:root.crypto.randomUUID(),contextFingerprint:await fingerprint(context),operations:[op.operation]},{snapshot:context,fingerprint,signal,requirements:optimizerRequirements,analysisProvider:provider,assistantSelectionScope:'xiaotao',selectionStillCurrent,onOptimizationStatus:onStatus});
      return {action:'media',phase:'completed',results:result.results};
    }
    if(op.action==='art_transfer_place'){const bridge=root.NovaFlowSpineSplitBridge;if(typeof bridge?.agentPlaceTransfer!=='function')fail('万物迁移位置接口尚未就绪');const result=bridge.agentPlaceTransfer({x:op.x,y:op.y,scale:op.scale});return {action:op.action,...result,message:'已按原生规则放置参考物：X '+result.placement.x+'，Y '+result.placement.y+'，缩放 '+result.placement.scale};}
    if(op.action==='art_layer'){
      if(op.operation==='select'){
        const bridge=root.NovaFlowSpineSplitBridge;if(typeof bridge?.agentSelectLayers!=='function')fail('图层选择入口尚未更新');
        const actual=await bridge.agentSelectLayers(op.layerIds);return {action:op.action,operation:op.operation,...actual,message:'已选中图层：'+actual.selectedLayerNames.join('、')};
      }
      const bridge=root.NovaFlowSpineSplitBridge;if(typeof bridge?.agentLayerAction!=='function')fail('图层操作入口尚未更新');
      if(op.operation==='tone'){
        const latest=String(optimizerRequirements||requirements).split('本次最新要求优先，替换与它冲突的旧描述：').at(-1);
        const steps=toneBatch||[op];
        const soften=/(?:往回|稍微|再|回)(?:收|退)|(?:收|退)(?:回|敛|一[点些]|点)|回调|减弱|减轻|柔和|弱化|缓和|降一点|轻一点|过(?:头|火)|太重|太狠|太强/.test(latest)&&
          !/[?？]|建议|先别|只看|分析|只说|不要改|先不|只挪|只移动|只隐藏|只显示|别调整|不调整/.test(latest);
        // Model-selected intensity is allowed to move back between the
        // verified branch value and neutral, never across it or onto a new layer.
        const easing=soften&&previousAdjustments&&steps.every(step=>step.layerIds?.every(id=>{
          const original=previousAdjustments.get(id),actual=snapshot?.artEditor?.layers?.find(l=>l.id===id)?.tone;
          const keys=['lightness','contrast'];
          return original&&actual&&keys.every(k=>actual[k]===original[k]&&
            step[k]>=Math.min(0,original[k])&&step[k]<=Math.max(0,original[k]))&&keys.some(k=>step[k]!==original[k]);
        }));
        if(/(?:只|仅)(?:允许|要|需)?(?:调整|改变|改|移动|挪动|动)[^，。；]{0,8}(?:位置|间距|布局|排版)/.test(latest)||
           (!easing&&!projectDesignBrief(latest)&&!/明暗|亮度|压暗|提亮|太亮|太暗|太灰|对比|层次|反差|调色|深浅|显眼|醒目|突出/.test(latest))||
           /(?:不|别|禁止)(?:再|要)?(?:调色|修改|改变|动|调整|改)(?:[^，。；]{0,10})?(?:明暗|亮度|颜色|原色|对比|色调)|(?:明暗|亮度|颜色|原色|对比度|色调)(?:不变|别动)/.test(latest))
          fail('本轮没有确认调整图层明暗，未应用。');
        if(steps[0]!==op||!steps.every(s=>s.action==='art_layer'&&s.operation==='tone'&&Array.isArray(s.layerIds)&&
          s.layerIds.length&&[s.lightness,s.contrast].every(v=>Number.isInteger(v)&&Math.abs(v)<=60)))fail('调色方案无效。');
        const edits=steps.flatMap(s=>s.layerIds.map(id=>({id,lightness:s.lightness,contrast:s.contrast})));
        const ids=edits.map(e=>e.id),board=bridge.getState?.(),set=board?.activeSplitSetId;
        if(!set||typeof bridge.adjustUiLayerTone!=='function'||!snapshot?.artEditor?.canTone||
           !ids.length||ids.length>60||new Set(ids).size!==ids.length)fail('图层调色参数无效。');
        const prior=snapshot.artEditor.layers;
        const current=()=>{
          const live=bridge.getState();
          return !signal?.aborted&&(!selectionStillCurrent||selectionStillCurrent())&&live.activeSplitSetId===set&&ids.every(id=>{
            const expected=prior.find(p=>p.id===id),layer=live.parts.find(p=>p.id===id);
            return expected?.visible&&!expected.locked&&expected.tone!==undefined&&layer&&!layer.locked&&layer.visible!==false&&
              (!easing||['lightness','contrast'].every(k=>expected.tone[k]===layer.metadata?.legacyUiLayer?.toneAdjustment?.[k]))&&
              expected.identity===imageIdentity(layer)&&['x','y','width','height'].every(k=>expected[k]===layer[k]);
          });
        };
        if(!current())fail('目标图层或项目已变化，未调整明暗。');
        const changed=await bridge.adjustUiLayerTone(edits,current);
        const after=bridge.getState();
        if(after.activeSplitSetId!==set||!Number.isInteger(changed)||changed<=0||changed>ids.length||edits.some(({id,lightness,contrast})=>{
          const layer=after.parts.find(p=>p.id===id),tone=layer?.metadata?.legacyUiLayer?.toneAdjustment;
          return !layer||layer.visible===false||tone?.lightness!==lightness||tone?.contrast!==contrast;
        }))fail('未能核实调色结果，已停止后续操作。');
        return {action:op.action,phase:'applied',operation:'tone',layerIds:ids,changed,adjustments:edits,
          message:'已调整 '+changed+' 个图层的明暗与对比度，保留原始图像。'};
      }
      if(op.operation==='place'){
        const latest=String(optimizerRequirements||requirements).split('本次最新要求优先，替换与它冲突的旧描述：').at(-1);
        if(!projectDesignBrief(latest)&&!/布局|重排|排版|移动|挪|移到|移近|靠近|靠拢|靠左|靠右|居中|对齐|位置|贴边|间距|间隔|太远|太偏|往[上下左右]|向[上下左右]/.test(latest)||
           /(?:保持|保留|维持)(?:现在的|当前的|原来的|原有的)?(?:原位|位置)|位置(?:保持|别动|不动|不变|别改|不要改|不要动)|不移动|不挪|(?:不要|别|禁止|不许|不)(?:再)?(?:移动|挪|(?:调整|改变|动|改)[^，。；]{0,8}位置)/.test(latest))fail('本轮没有确认调整图层位置，未移动。');
        const steps=placeBatch||[op],set=bridge.getState?.()?.activeSplitSetId;
        const valid=()=>{
          const board=bridge.getState?.();
          return set&&board?.activeSplitSetId===set&&!board.busy&&!signal?.aborted&&
            (!selectionStillCurrent||selectionStillCurrent())&&steps.every(step=>{
              const expected=snapshot?.artEditor?.layers?.find(p=>p.id===step.layerId);
              const layer=board.parts?.find(p=>p.id===step.layerId);
              return step.action==='art_layer'&&step.operation==='place'&&layer&&!layer.locked&&layer.visible!==false&&
                board.parts.filter(p=>p.id===step.layerId).length===1&&expected?.visible&&!expected.locked&&
                expected.movable&&layer.metadata?.kind==='legacy-ui-project'&&expected.identity===imageIdentity(layer)&&
                ['x','y','width','height'].every(key=>expected[key]===layer[key])&&
                [step.x,step.y,board.sourceSize?.width,board.sourceSize?.height].every(Number.isSafeInteger)&&
                step.x>=0&&step.y>=0&&step.x+layer.width<=board.sourceSize.width&&step.y+layer.height<=board.sourceSize.height;
            });
        };
        if(steps[0]!==op||!valid()||typeof bridge.patchUiLayer!=='function')fail('图层位置、画板或可编辑状态不匹配，没有移动。');
        const expected=snapshot.artEditor.layers.find(p=>p.id===op.layerId);
        let changed;
        if(placeBatch){
          const moves=steps.map(step=>({id:step.layerId,x:step.x,y:step.y}));
          changed=await bridge.placeUiLayers(moves,valid);
        }else{
          if(expected.x===op.x&&expected.y===op.y)fail('该图层已经位于目标位置，未重复移动。');
          await bridge.patchUiLayer(op.layerId,{x:op.x,y:op.y});
        }
        const current=bridge.getState();
        if(current.activeSplitSetId!==set||!steps.every(step=>{
          const before=snapshot.artEditor.layers.find(p=>p.id===step.layerId);
          const after=current.parts?.find(p=>p.id===step.layerId);
          return after&&after.x===step.x&&after.y===step.y&&after.width===before.width&&after.height===before.height&&after.visible!==false;
        }))fail('无法核对移动后的图层，已停止后续操作。');
        if(placeBatch)return {action:op.action,phase:'applied',operation:'place',layerIds:steps.map(step=>step.layerId),changed,
          message:'已一次移动 '+changed+' 个图层，原尺寸不变，可整组撤销。'};
        const layer=current.parts.find(p=>p.id===op.layerId);
        const dx=layer.x-expected.x,dy=layer.y-expected.y;
        const delta=[dx&&(dx>0?'向右':'向左')+Math.abs(dx)+' 像素',dy&&(dy>0?'向下':'向上')+Math.abs(dy)+' 像素'].filter(Boolean).join('、');
        return {action:op.action,phase:'applied',operation:'place',layerId:layer.id,x:op.x,y:op.y,
          message:'已将“'+layer.name+'”移动到新位置（'+delta+'），尺寸不变。'};
      }
      if(op.operation==='visibility'&&Array.isArray(op.layerIds)){
        const ids=op.layerIds,board=bridge.getState?.(),setId=board?.activeSplitSetId;
        const valid=state=>state&&state.activeSplitSetId===setId&&!state.busy&&ids.every(id=>{
          const matches=state.parts?.filter(p=>p.id===id);
          return matches?.length===1&&!matches[0].locked;
        });
        if(!ids.length||ids.length>60||ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length||
           typeof op.visible!=='boolean'||op.layerId!==undefined||!valid(board))fail('图层或画板已变化，没有批量调整。');
        if(signal?.aborted||typeof bridge.agentLayerVisibility!=='function')fail('当前画板无法批量调整图层，未改动。');
        const changed=await bridge.agentLayerVisibility(ids,op.visible);
        const after=bridge.getState?.();
        if(!valid(after)||ids.some(id=>(after.parts.find(p=>p.id===id).visible!==false)!==op.visible))
          fail('未能核实全部图层状态，已停止后续操作。');
        return {action:op.action,phase:'applied',operation:op.operation,layerIds:ids,visible:op.visible,changed,
          message:'已'+(op.visible?'显示':'隐藏')+ids.length+' 个指定图层，本次更改 '+changed+' 层。'};
      }
      const actual=await bridge.agentLayerAction(op);
      return {action:op.action,...actual,message:op.operation==='rename'?'已将实际图层命名为“'+actual.name+'”':(actual.visible?'已显示图层“':'已隐藏图层“')+actual.name+'”'};
    }
    if(op.action==='art_action'){
      if(nativePending&&nativePending.state==='running')fail('上一个美工工具尚未完成');
      const latestRequirements=requirements.split('本次最新要求优先，替换与它冲突的旧描述：').at(-1);
      const previewOnly=op.name==='export'&&!/导出|下载|PSD|保存.{0,8}文件/i.test(latestRequirements);
      if(op.name==='export'&&(/(?:不要|不用|不必|不需要|无需|别|先不|暂不|禁止|不)(?:再|自动|直接|额外)?(?:下载|导出)(?!\s*(?:PNG|PSD|JSON))/i.test(latestRequirements)||
         previewOnly&&(op.format==='layer'||!requestedProjectPreview(latestRequirements))))fail('本次仅要求保留资源，未额外导出文件');
      const formatRequest=latestRequirements.replace(/(?:不要|不用|无需|别|不必|先不|暂不|不需要|禁止|不)(?:再|自动|直接|额外)?(?:导出|下载|保存)?(?:为|成)?\s*(?:PNG|PSD|JSON)\b/gi,'');
      if(op.name==='export'&&formatRequest!==latestRequirements&&!/\b(?:PNG|PSD|JSON)\b/i.test(formatRequest))
        fail('本次仅要求保留资源，未额外导出文件');
      const requestedFormats=[...new Set((formatRequest.match(/\b(?:PNG|PSD|JSON)\b/gi)||[]).map(v=>v.toLowerCase()))];
      const requestedFormat=op.name==='export'&&requestedFormats.length===1?requestedFormats[0]:undefined;
      const exportFormat=op.format==='layer'?'layer':requestedFormat||(previewOnly?'png':op.format||'psd');
      await open('drawing');
      // Export reads the current canvas directly. Opening the edit panel
      // triggers a workspace render and changes the user's panel layout.
      if(op.name!=='export'){
        const category=['imageUpscale','imageOutpaint','imageAngleAdjust','objectTransfer','poseReference'].includes(op.name)?'enhance':['split','cutout','generativeSplit','penCutout','uiSplitCoarse','uiSplitFine'].includes(op.name)?'split':'edit';
        const panel=root.document.querySelector('[data-novaflow-spine-split-control-category="'+category+'"]');if(panel?.getAttribute('data-open')==='0'){const heading=panel.querySelector('.nf-panel-header');if(heading)click(heading);await sleep(80);}
      }
      const bridge=root.NovaFlowSpineSplitBridge;if(typeof bridge?.agentAction!=='function')fail('美工工具控制入口尚未更新');
      const imageUploads=[...materials.values()].filter(item=>item.id.startsWith('upload-')&&item.kind==='image');
      const referenceOnly=op.name==='objectTransfer'&&bridge.getState?.()?.source?.dataUrl&&/参考物|迁移到当前|放入当前/.test(latestRequirements);
      const sourceUpload=referenceOnly?null:op.uploadId||(!bridge.getState?.()?.source?.dataUrl&&imageUploads.length===1&&!['export','poseReference','merge','uiSplitFine'].includes(op.name)?imageUploads[0].id:null);
      if(sourceUpload){const file=await materialFile(sourceUpload);const dataUrl=await referenceDataUrl({file,mimeType:file.type});await bridge.importSourceDataUrl(file.name,dataUrl,{silent:true});}
      // No picture on the canvas and none brought this turn, but one sits in the drawing page's reference slot: "把这张图拆一下"
      // means that picture (live 2.0.387: the tool stopped at "没有导入图片").
      else if(!referenceOnly&&!bridge.getState?.()?.source?.dataUrl&&!imageUploads.length&&!['export','poseReference','merge'].includes(op.name)){
        const refs=Array.from(root.__NovaFlowArtGenerate?.references?.()||[]).filter(ref=>ref?.dataUrl);
        if(refs.length===1){
          let dataUrl=String(refs[0].dataUrl);
          if(!dataUrl.startsWith('data:')){const blob=await(await root.fetch(dataUrl)).blob();dataUrl=await new Promise((done,no)=>{const reader=new root.FileReader();reader.onload=()=>done(String(reader.result));reader.onerror=()=>no(reader.error);reader.readAsDataURL(blob);});}
          await bridge.importSourceDataUrl(refs[0].fileName||refs[0].name||'reference.png',dataUrl,{silent:true});
        }
      }
      const toolLabel=op.name==='export'?exportFormat.toUpperCase()+'导出':root.document.querySelector('[data-novaflow-spine-split-control-action="'+op.name+'"]')?.textContent?.trim()||({imageUpscale:'高清放大',imageOutpaint:'无限扩图',imageAngleAdjust:'角度调整',objectTransfer:'万物迁移',poseReference:'姿势参考',canvasResize:'画布调整',split:'一键拆图',uiSplitCoarse:'界面拆分',uiSplitFine:'对象拆分',cutout:'智能抠图',penCutout:'钢笔抠图',generativeSplit:'智能抠图',inpaintCompletion:'智能补图',inpaintEdit:'局部编辑',inpaintRepair:'去除物体',merge:'合并图层',mask:'蒙版'}[op.name]||'美工工具');
      const pending={id:root.crypto.randomUUID(),name:op.name,label:toolLabel,state:'running'};nativePending=pending;
      pending.done=Promise.resolve().then(()=>bridge.agentAction(op.name,{format:exportFormat,...(op.name==='export'?{deliverFile:artDelivery(bridge,exportFormat,projectDoc,latestRequirements,op.fitVisible,()=>!signal?.aborted&&(!selectionStillCurrent||selectionStillCurrent()))}:{}),...(op.name==='imageOutpaint'&&op.prompt?{outpaintPrompt:op.prompt}:{}),...(['canvasResize','imageOutpaint'].includes(op.name)&&op.width!==undefined?{canvasResize:{width:op.width,height:op.height,anchor:op.anchor||'center'}}:{})})).then(value=>{pending.state='completed';pending.value=value;},error=>{pending.state='failed';pending.error=String(error?.message||error);});
      if(op.name!=='export')await sleep(120);
      return {action:op.action,phase:'started',taskId:pending.id,name:op.name,label:toolLabel,message:'已启动'+toolLabel+'，等待参数或实际结果'};
    }
    const el=elements.get(op.controlId);if(!el||!(visible(el)||effectDescription(el)||op.action==='assign_upload'&&(visible(el.parentElement)||el.closest(PRODUCTION_SCOPE)||el.ownerDocument!==root.document))||el.disabled)
      throw Object.assign(new Error('控件已变化，请重新读取工具目录'),{code:'foart-control-stale',dispatched:false});
    if(FORBIDDEN.test(label(el)))fail('该操作不属于美工、视频或音频的制作工具');
    if(op.action==='assign_upload'){
      if(el.type!=='file')fail('不是原生素材输入位置');const uploadIds=op.uploadIds||[op.uploadId],files=[];
      const compressionInput=productionTools().find(tool=>['png_compress','jpg_compress'].includes(tool.name));
      if(uploadIds.length>1&&!el.multiple)fail('该原生位置只接收一个文件');
      for(const id of uploadIds){const file=await materialFile(id),inspected=root.NovaFlowXiaotaoUpload?.inspectUpload?.(file);if(inspected?.ok===false)fail(inspected.message);file.__nfFoartMaterialId=id;
        const accept=String(el.accept||'').toLowerCase();if(accept&&accept!=='*/*'&&!accept.split(',').some(t=>{t=t.trim();return t===file.type.toLowerCase()||t.endsWith('/*')&&file.type.toLowerCase().startsWith(t.slice(0,-1))||t.startsWith('.')&&file.name.toLowerCase().endsWith(t);}))fail('素材类型不符合该模式的原有输入规则');files.push(file);}
      // The upload router may already have placed this picture; the planner must not add it twice.
      if(/^novaflow-art-generate-reference-input/.test(el.id||'')&&files.length===1){
        const placed=Array.from(root.__NovaFlowArtGenerate?.references?.()||[]).some(ref=>ref?.name===files[0].name&&(!ref.file?.size||ref.file.size===files[0].size));
        if(placed)return {action:op.action,phase:'applied',control:label(el)||'参考图',uploadId:uploadIds[0],name:files[0].name,files:[{name:files[0].name,uploadId:uploadIds[0]}],message:files[0].name+' 已在参考图中'};
      }
      const nativeKey=el.closest('#novaflow-png-remove-black-root')?'png_remove_black':el.closest('#novaflow-mp4-compress-root')?'mp4_compress':el.closest('#novaflow-video-format-convert-root')?'video_format_convert':el.closest('#novaflow-image-format-convert-root')?'image_format_convert':el.closest('#novaflow-spine-atlas-webp-root')?'spine_atlas':null;
      const viewerImport=el.ownerDocument!==root.document&&typeof el.ownerDocument.defaultView?.NovaFlowSpineViewer?.importFiles==='function';
      if(nativeKey)await root.NovaFlowProductionTools[nativeKey].addFiles(files);
      else if(viewerImport)await el.ownerDocument.defaultView.NovaFlowSpineViewer.importFiles(files);
      else if(el.matches('[data-template-input]'))await root.NovaFlowAifxMvp.loadSourceFiles(files);
      else if(el.matches('[data-style-input]'))await root.NovaFlowAifxMvp.loadStyleFiles(files);
      else{const transfer=new root.DataTransfer();files.forEach(file=>transfer.items.add(file));el.files=transfer.files;el.dispatchEvent(new root.Event('change',{bubbles:true}));}
      if(compressionInput){
        let ready=false;
        for(let attempt=0;attempt<100;attempt++){
          const actual=root.NovaFlowProductionTools[compressionInput.name]?.snapshot();
          ready=uploadIds.every(id=>actual?.items?.some(item=>item.sourceMaterialId===id));
          if(ready)break;if(signal?.aborted)fail('已停止等待工具素材导入');await sleep(50);
        }
        if(!ready)fail('图片仍未进入原生压缩工具，未在导入完成前执行处理');
      }
      await sleep(100);return {action:op.action,phase:'applied',control:label(el)||el.accept||'原生素材输入',...(files.length===1?{uploadId:uploadIds[0],name:files[0].name}:{}),files:files.map((file,i)=>({name:file.name,uploadId:uploadIds[i]})),message:'已放入'+(label(el)||'素材位置')+'：'+files.map(f=>f.name).join('、'),...(viewerImport?{viewer:root.NovaFlowProductionTools.spine_viewer.snapshot().viewer}:{})};
    }
    if(op.action==='set_control'){
      if((el.matches('[data-novaflow-timeline-time-display]')||el.type==='range'&&el.closest('[data-novaflow-bottom-controls="1"]')&&el.parentElement?.querySelector('[data-novaflow-playback-icon]'))&&!/播放(?:位置|进度|时间)|定位(?:到|至)|跳(?:到|至)|预览.{0,4}(?:到|至)/.test(requirements))fail('这是预览播放时间，不是粒子的生命周期参数；请使用基础属性中的生命周期');
      if(el.closest('[data-novaflow-art-generate-prompt-kind="positive"],[data-novaflow-ai-prompt-kind="positive"]'))fail('请使用原有提示词优化工具，未直接改字段冒充优化');
      setControl(el,op.value);await sleep(60);
      if(effectDescription(el)&&String(root.NovaFlowAifxMvp?.getState?.().supplement||'')!==String(op.value))root.NovaFlowAifxMvp?.setSupplement?.(String(op.value));
      if(el.isConnected&&el.type!=='checkbox'&&String(el.value)!==String(op.value))fail('参数“'+(label(el)||fieldLabel(el))+'”未按要求写入：要求 '+String(op.value)+'，当前 '+String(el.value));
      return {action:op.action,phase:'applied',control:label(el)||fieldLabel(el),value:op.value,...(particle()?{particle:particle()}:{})};
    }
    if(op.action==='activate_control'){
      const artAction=el.getAttribute('data-novaflow-spine-split-control-action');
      if(['inpaintEdit','inpaintRepair','inpaintCompletion','cutout','generativeSplit','penCutout','penFill','objectTransfer'].includes(artAction))return execute({action:'art_action',name:artAction},{signal,requirements,optimizerRequirements,onStatus,provider});
      if(el.getAttribute('data-novaflow-ai-tool-heading')==='frame-edit'&&!root.NovaFlowVideoFrameEditTool?.isOpen?.()&&root.NovaFlowVideoFrameEditTool?.canOpen?.()===false)fail('请先选择并加载对应视频资源，再打开帧编辑');
      if(/删除|移除|清空|清除/.test(label(el))&&!/删除|移除|清空|清除|重新选择|重画|重置/.test(requirements))fail('本次未要求删除或清空素材，未执行该操作');
      // A native art wrapper can pause in its own parameter dialog. Its submit
      // resumes that same optimized task and receipt; it is not a bypass of the
      // ordinary image/video generation wrappers.
      const nativeArtConfirmation=nativePending?.state==='running'&&!!el.closest('#novaflow-spine-split-mode-dialog[role="dialog"]');
      if(el.matches('[data-novaflow-art-generate-submit]')||!nativeArtConfirmation&&/^(?:生成|开始生成|重新生成)(?:\s|·|$)/.test(label(el)))fail('请使用对应生成工具，以保留优化、引用和执行回执');
      if(el.matches('#novaflow-aifx-mvp [data-action="generate"],[data-prb-run],[data-mp4-run],[data-vfc-run],[data-saw-run]')||el.closest('[data-novaflow-tools-workspace]')&&/开始压缩/.test(label(el)))fail('请使用特效或工具执行操作，以确认实际输出');
      const referenceCard=/^移除/.test(label(el))?el.closest('[data-novaflow-h3-source-id]'):null;
      const removedReference=referenceCard?{sourceId:referenceCard.getAttribute('data-novaflow-h3-source-id'),name:referenceCard.getAttribute('data-novaflow-h3-filename'),label:referenceCard.getAttribute('aria-label'),boardId:referenceCard.closest('[data-novaflow-h3-media-panel]')?.getAttribute('data-board-id')}:null;
      const beforePrompt=root.__NovaFlowArtGenerate?.state.prompt,beforeMedia=new Set((root.NovaFlowMediaAgent?.capture?.().artContext.videoResources||[]).map(r=>r.id));
      const beforeEffect=effects()?.source?.id,beforeParticle=JSON.stringify(particle());
      const beforeSource=root.NovaFlowSpineSplitBridge?.getState?.()?.source?.dataUrl;
      const beforeLayers=(root.NovaFlowSpineSplitBridge?.getState?.()?.parts||[]).map(p=>p.id+':'+imageIdentity(p)).join('|');
      const resourceId=el.getAttribute('data-novaflow-ai-resource-id');
      const loadedResource=resourceId?await loadNativeResourceCard(resourceId,{signal}):null;
      if(loadedResource){await waitNativeIdle(signal,onStatus);return {action:op.action,phase:'applied',resourceId,name:loadedResource.name,control:label(el),message:'已按原生画板流程加载资源：'+loadedResource.name+'；资源卡与画板来源已同步'};}
      else click(el);
      await sleep(100);await waitNativeIdle(signal,onStatus);const afterPrompt=root.__NovaFlowArtGenerate?.state.prompt;
      if(removedReference){
        const references=await root.NovaFlowH3Media?.snapshot?.(removedReference.boardId);
        if(!Array.isArray(references)||references.some(ref=>ref.sourceId===removedReference.sourceId))fail('该多参引用尚未移除，未报告完成');
        return {action:op.action,phase:'applied',control:label(el),message:'已移除引用绑定：'+removedReference.label+'；原始文件保留',sources:references.map(ref=>({id:ref.sourceId,name:ref.fileName,label:ref.label,kind:ref.kind}))};
      }
      const exportSession=root.NovaFlowAgentExportSession;
      if(exportSession?.files?.size){
        const output=await downloadFiles([...exportSession.files].map(([name,blob])=>({name,blob})),'Foart-粒子导出');root.NovaFlowAgentExportSession=null;
        return {action:op.action,phase:'completed',control:label(el),outputs:[output],message:'原生导出已编码 '+output.count+' 个文件，已发起下载：'+output.name+'（'+output.bytes+' 字节）'};
      }
      const afterEffect=effects();
      if(afterEffect?.source?.id&&afterEffect.source.id!==beforeEffect&&afterEffect.source.frames>0)return {action:op.action,phase:'completed',control:label(el),outputs:[afterEffect.source],message:'已制作并写入特效素材：'+afterEffect.source.name+'（'+afterEffect.source.frames+' 帧，'+afterEffect.source.bytes+' 字节）'};
      const afterParticle=particle();if(afterParticle&&JSON.stringify(afterParticle)!==beforeParticle)return {action:op.action,phase:'applied',control:label(el),particle:afterParticle,message:'已更新粒子工具：'+label(el)};
      const resources=(root.NovaFlowMediaAgent?.capture?.().artContext.videoResources||[]).filter(r=>!beforeMedia.has(r.id));
      const frameResult=root.NovaFlowVideoFrameEditTool?.lastResult?.();
      if(frameResult&&resources.some(r=>r.name===frameResult.fileName)){
        const actualResource=resources.find(r=>r.name===frameResult.fileName);let stageActivated=true,activationError='';
        try{await loadNativeResourceCard(actualResource.id,{signal});}catch(error){stageActivated=false;activationError=String(error.message||error).slice(0,200);}
        return {action:op.action,phase:'completed',control:label(el),stageActivated,resources:resources.map(r=>r.name===frameResult.fileName?{...r,...frameResult}:r),message:'原生帧编辑已返回新资源：'+frameResult.fileName+'（'+frameResult.frames+' 帧，'+frameResult.fps+' fps，'+frameResult.width+'×'+frameResult.height+'）；原片 '+frameResult.sourceFrames+' 帧'+(stageActivated?'；新资源已选中并加载到画板':'；新资源已保留，但画板切换尚未完成：'+activationError)};
      }
      const sourceChanged=beforeSource!==root.NovaFlowSpineSplitBridge?.getState?.()?.source?.dataUrl;
      const layers=(root.NovaFlowSpineSplitBridge?.getState?.()?.parts||[]),layersChanged=beforeLayers!==layers.map(p=>p.id+':'+imageIdentity(p)).join('|');
      const actualOutput=layersChanged||sourceChanged?await rememberNativeResult():null;
      return {action:op.action,phase:resources.length||sourceChanged||layersChanged?'completed':beforePrompt!==afterPrompt?'applied':'activated',control:label(el),...(actualOutput?{outputs:[actualOutput]}:{}),...(resources.length?{resources:resources.map(({id,name,promptId})=>({id,name,promptId})),message:'原生工具已返回新资源：'+resources.map(r=>r.name).join('、')}:layersChanged?{layers:layers.map(p=>({id:p.id,name:p.name||p.label})),message:'原生工具已更新实际图层：'+layers.map(p=>p.name||p.label||p.id).join('、')}:sourceChanged?{message:'原生工具已更新实际图片内容'}:beforePrompt!==afterPrompt?{nativePromptApplied:true,prompt:afterPrompt,message:'已将原生工具返回的新提示词写入绘图字段'}:{message:'已操作原生控件；生成或导出结果仍以实际回执为准'})};
    }
    if(op.action==='draw'){
      if(el.tagName!=='CANVAS'&&!el.matches('svg[data-svg]'))fail('当前不是可绘制选区');const r=el.getBoundingClientRect();
      const animationCanvas=el.tagName==='CANVAS'&&el.id==='overlay'&&el.ownerDocument!==root.document;
      const animationApi=animationCanvas&&root.NovaFlowSkeletonEditor?.api?.(),animationBefore=animationApi?.agentContext?.();
      const pen=!!el.closest('[data-novaflow-split-canvas-art="1"]')&&!el.matches('canvas[data-novaflow-mask-tool-canvas]')&&!el.matches('canvas[data-novaflow-selection-tool-canvas]')||el.matches('svg[data-svg]')&&!!root.__NovaFlowFxMakerOpen?.state?.drawing;
      for(let i=0;i<op.points.length;i++){
        if(signal?.aborted)fail('绘制已停止');const [x,y]=op.points[i],types=pen?['pointerdown','pointerup']:i===0?['pointerdown']:i===op.points.length-1?['pointermove','pointerup']:['pointermove'];
        for(const type of types){el.dispatchEvent(new root.PointerEvent(type,{bubbles:true,cancelable:true,pointerId:1,pointerType:'mouse',isPrimary:true,button:0,buttons:type==='pointerup'?0:1,clientX:r.left+x*r.width,clientY:r.top+y*r.height}));await sleep(20);}
      }
      if(animationCanvas){const context=animationApi.agentContext();const changed=context.revision!==animationBefore.revision;const vertexChanges=(context.editingVertices||[]).flatMap(vertex=>{const before=animationBefore.editingVertices?.find(item=>item.index===vertex.index);return before&&(Math.abs(before.x-vertex.x)>1e-7||Math.abs(before.y-vertex.y)>1e-7)?[{index:vertex.index,before:{x:before.x,y:before.y},after:{x:vertex.x,y:vertex.y}}]:[];});const weightChanges=(context.editingVertices||[]).filter(vertex=>{const before=animationBefore.editingVertices?.find(item=>item.index===vertex.index);return before&&JSON.stringify(before.weights)!==JSON.stringify(vertex.weights);}).map(vertex=>({index:vertex.index,weights:vertex.weights}));return {action:'draw',phase:'applied',surface:'animation',changed,pointCount:op.points.length,strokeBounds:{x:[Math.min(...op.points.map(p=>p[0])),Math.max(...op.points.map(p=>p[0]))],y:[Math.min(...op.points.map(p=>p[1])),Math.max(...op.points.map(p=>p[1]))]},weightChanges,vertexChanges,context,message:changed?'原生骨骼画布操作已修改当前工程':'已操作原生骨骼画布，尚未检测到工程数据修改'};}
      return {action:'draw',phase:'applied',control:pen?'钢笔轮廓画布':label(el),pointCount:op.points.length};
    }
    fail('Foart 工具操作不受支持');
  }
  async function images({requirements='',preferUploads=false}={}){
    await root.NovaFlowMediaAgent?.prepareCapture?.();
    const result=[],rt=root.__NovaFlowArtGenerate,artState=root.NovaFlowSpineSplitBridge?.getState?.(),source=artState?.source;
    if(preferUploads)for(const item of [...materials.values()].filter(m=>m.id.startsWith('upload-')&&m.kind==='image').slice(0,3))result.push({role:'attachment',name:item.name,dataUrl:await referenceDataUrl(item)});
    const animationApi=root.NovaFlowSkeletonEditor?.active?.()&&root.NovaFlowSkeletonEditor.api?.();
    if(animationApi?.agentContext?.().loaded&&typeof animationApi.agentPreview==='function'){
      const dataUrl=animationApi.agentPreview();if(dataUrl)result.unshift({role:'result',name:'当前骨骼动画画板.png',dataUrl});
      return result.slice(0,3);
    }
    if(particle()){
      if(/发射率|发射速率|寿命|生命周期|画板|画布|FPS|帧率|导出|下载|保存|透明|重力|噪声|速度|缩放|角度|着色|颜色/i.test(requirements)&&!/分析|看看|看一下|评价|根据|参考|像|匹配|设计|制作|画出|做出|优化外观/.test(requirements))return result;
      const canvas=[...root.document.querySelectorAll('canvas')].filter(visible).sort((a,b)=>b.width*b.height-a.width*a.height)[0];
      if(canvas)result.push({role:'reference',name:'当前粒子特效.png',dataUrl:canvas.toDataURL('image/png')});return result.slice(0,3);
    }
    if(effects()){
      const state=root.NovaFlowAifxMvp.getState();
      for(const [name,image] of [['当前特效素材.png',state.sourceFrames?.[0]],['当前特效结果.png',state.resultFrames?.[0]],['材质参考.png',state.reference?.image]])if(image){const canvas=root.document.createElement('canvas');canvas.width=image.naturalWidth||image.width;canvas.height=image.naturalHeight||image.height;canvas.getContext('2d').drawImage(image,0,0);result.push({role:'reference',name,dataUrl:canvas.toDataURL('image/png')});}
      return result.slice(0,3);
    }
    if(productionTools().length||root.document.body?.classList?.contains('novaflow-primary-target-tools')){
      if(!/分析|识别|看看|检查画面|检查效果|主体/.test(requirements))return result;
      const activeNames=productionTools().map(t=>t.name),allImages=[...materials.values()].filter(m=>m.kind==='image'),current=allImages.filter(m=>activeNames.some(name=>m.id.startsWith('tool-'+name+'-'))),references=allImages.filter(m=>m.id.startsWith('upload-'));
      for(const item of [...current,...references].slice(0,3)){try{const file=await materialFile(item.id);result.push({role:'reference',name:item.name,dataUrl:await referenceDataUrl({file})});}catch{}}
      return result.slice(0,3);
    }
    const pose=root.NovaFlowPoseReferenceTool?.getEditor?.();if(pose?.viewer){const dataUrl=await pose.capture();return [...result,{role:'reference',dataUrl,name:'当前姿势人偶.png'}].slice(0,3);}
    const frame=root.NovaFlowVideoFrameEditTool?.isOpen?.()&&root.document.querySelector('#novaflow-video-frame-edit-overlay .nf-vfe-stage canvas');
    if(frame?.width&&frame?.height)result.push({role:'reference',dataUrl:frame.toDataURL('image/png'),name:'当前视频帧.png'});
    const mediaActive=root.NovaFlowAudioStudio?.isOpen?.();
    if(!mediaActive&&root.NovaFlowSpineSplitBridge?.getState?.()?.maskEditor?.active){
      const live=root.document.querySelector('canvas[data-novaflow-mask-live-canvas]');
      if(live?.width&&live?.height&&visible(live))result.push({role:'result',name:'当前蒙版实际预览.png',dataUrl:live.toDataURL('image/png')});
    }
    if(mediaActive&&!frame&&root.NovaFlowAudioStudio.sub()==='video'){
      const video=[...root.document.querySelectorAll('video')].filter(v=>visible(v)&&v.readyState>=2&&v.videoWidth>0).sort((a,b)=>b.getBoundingClientRect().width*b.getBoundingClientRect().height-a.getBoundingClientRect().width*a.getBoundingClientRect().height)[0];
      if(video)try{const canvas=root.document.createElement('canvas'),scale=Math.min(1,960/video.videoWidth);canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);result.push({role:'reference',dataUrl:canvas.toDataURL('image/png'),name:'当前视频画面.png'});}catch{}
    }
    // Explicit drawing references take priority over an automatically captured
    // result, which must not silently displace a selected third image.
    if(!mediaActive&&!frame&&rt?.captureContext?.().generationSurface==='drawing'){
      const slots=Array.from(rt.references?.()||[]),last=slots.findLastIndex(Boolean);
      if(last>=0){
        if(last>=3||slots.slice(0,last+1).some(ref=>!ref))fail('参考图最多三张且不能跳号，未提交。');
        const binding=imageBinding(rt),selected=[];
        for(const ref of slots.slice(0,last+1)){
          const drawingRole=ref.drawingRole??null,genericRole=ref.role??null,normalizeRole=value=>value==='auto'?'reference':value;
          if(drawingRole!==null&&genericRole!==null&&normalizeRole(drawingRole)!==normalizeRole(genericRole))fail('参考图角色信息冲突，未提交。');
          const role=normalizeRole(drawingRole??genericRole??'auto');
          if(role==='none')fail('参考图设为不使用，请移除该参考或选择用途后重试，未提交。');
          if(!['subject','style','pose','background','material','color','composition','lighting','object','result','output','attachment','reference'].includes(role))fail('参考图角色暂不支持，未提交。');
          const dataUrl=await referenceDataUrl(ref);if(imageBinding(rt)!==binding)fail('参考图已变化，未提交。');
          if(!/^data:image\/(png|jpeg|webp);base64,/.test(dataUrl))fail('参考图格式无效，未提交。');
          selected.push({role,dataUrl,name:ref.name||ref.file?.name||''});
        }
        const extras=result.filter(item=>!selected.some(ref=>ref.dataUrl===item.dataUrl));
        if(selected.length+extras.length>3)fail('所选图片超过三张，请减少素材后重试，未提交。');
        return [...selected,...extras];
      }
    }
    const nativeStillExists=nativeResultExists();
    const composite=artState?.viewMode==='parts'&&artState.splitPreviewDataUrl?{imageUrl:artState.splitPreviewDataUrl,name:'当前美工画板合成预览.png'}:null;
    const candidates=mediaActive?[...materials.values()].filter(m=>m.id.startsWith('upload-')&&m.kind==='image'):[composite,nativeStillExists?lastResult:null,rt?.selectedResult?.(),...(rt?.references?.()||[]).filter(Boolean),source];
    for(const item of candidates.filter(Boolean)){
      if(result.length>=3)break;
      let dataUrl=item.imageUrl||item.dataUrl;
      if(!dataUrl||result.some(r=>r.dataUrl===dataUrl))continue;
      if(!/^data:image\/(png|jpeg|webp);base64,/.test(dataUrl))dataUrl=await referenceDataUrl({...item,dataUrl});
      if(/^data:image\/(png|jpeg|webp);base64,/.test(dataUrl))result.push({role:item.imageUrl?'result':'reference',dataUrl,name:item.name||item.fileName||''});
      if(result.length===3)break;
    }
    return result.slice(0,3);
  }
  async function settlePending({signal,onStatus=()=>{}}={}){
    if(!nativePending)return null;
    while(nativePending.state==='running'){
      if(signal?.aborted)fail('美工工具等待已停止，请在当前工具中确认任务状态');
      if(catalog().some(c=>c.dialog&&!c.disabled))return null;
      onStatus('正在等待'+nativePending.label+'处理…');
      // The dialog/stop poll is a fallback. An export has its own completion signal.
      if(nativePending.name==='export'&&nativePending.done)await Promise.race([nativePending.done,sleep(500)]);
      else await sleep(500);
    }
    const finished=nativePending;nativePending=null;
    if(finished.state==='failed')fail(finished.error);
    const state=root.NovaFlowSpineSplitBridge?.getState?.();if(state?.messageError)fail(state.message||'美工工具未完成');
    const actualOutput=finished.value?.output||(finished.value?.phase==='completed'&&(finished.value?.layersChanged||finished.value?.sourceChanged)?await rememberNativeResult():null);
    return {action:'art_action',phase:finished.value?.phase||'returned',name:finished.name,label:finished.label,taskId:finished.id,...(finished.value?.fileName?{fileName:finished.value.fileName}:{}),...(actualOutput?{outputs:[actualOutput]}:{}),message:(state?.message||'原生工具已返回')+(actualOutput?.projectLinkError?'。未能生成分层文件，画板仍可编辑。':''),result:finished.value,sources:root.NovaFlowSpineSplitBridge?.getSourceResources?.().map(r=>({id:r.id,name:r.fileName||r.name})),layers:(state?.parts||[]).map(p=>({id:p.id,name:p.name||p.label||p.id,label:p.name||p.label||p.id}))};
  }
  // Keep the community selection capability separate from the general animation
  // action bridge: no generic agentAction call can serve as user approval.
  function communitySelection(method,...args) {
    const api=root.NovaFlowSkeletonEditor?.active?.() && root.NovaFlowSkeletonEditor.api();
    if(typeof api?.[method]!=='function')fail('当前动画编辑器尚不支持安全的骨骼选择预览');
    return api[method](...args);
  }
  const reviewReferences=(review,references)=>review.referenceOrder?review.referenceOrder.map(index=>references[index]):references;
  function confirmImageReview(reviewId,{attachGenerationProof=false}={}){
    const review=pendingImageReview,rt=root.__NovaFlowArtGenerate;
    if(!review||review.reviewId!==reviewId||rt!==review.rt||rt.state.running||!review.selectionStillCurrent()||!review.sessionStillCurrent()||imageBinding(rt)!==review.beforeBinding)
      fail('绘图内容或模型选择已变化，审核稿未应用。');
    if(attachGenerationProof&&(!review.generationBinding||root.electronAPI?.confirmedArtImageAvailableSync?.()!==true))fail('当前生成验证不可用，请重新优化。');
    if(review.uploadTransaction){
      if(review.attachmentStillCurrent()!==true)fail('上传图片已变化，草稿未应用。');
      let binding='';
      review.uploadTransaction.apply({prompt:review.prompt,negativePrompt:review.negativePrompt,createPrepared({references}){
        binding=imageBinding(rt);
        return {...(attachGenerationProof?review.generationBinding:{}),state:copy({...artSettings(rt.state),running:false,count:review.count}),promptSnapshot:{prompt:review.modelPrompt,negativePrompt:review.negativePrompt},references:reviewReferences(review,references.filter(Boolean)),agentRun:true,promptOnlyOptimization:!attachGenerationProof,promptOwnsReferenceRoles:review.promptOwnsReferenceRoles===true,
          referenceRolePlan:{roles:review.referenceRoles.slice(),conditioning:[],allowMultipleSubjects:true},originalPrompt:review.op.prompt,
          assertCurrent:()=>{if(!review.selectionStillCurrent()||!review.sessionStillCurrent()||imageBinding(rt)!==binding)fail('绘图内容或模型选择已变化，草稿失效。');}};
      }});
      review.markUploadCommitted();imageReviewUndo={reviewId,rt,binding,transaction:review.uploadTransaction,selectionStillCurrent:review.selectionStillCurrent,sessionStillCurrent:review.sessionStillCurrent};pendingImageReview=null;
      try{rt.render?.({forceBottom:true,syncAgentPrompt:true});if(!review.uploadTransaction.isCurrent()||imageBinding(rt)!==binding)throw Error('drawing changed');}
      catch{try{review.uploadTransaction.undo();imageReviewUndo=null}catch{reviewUncertain('草稿应用后状态变化，请查看美工页面。')}fail('草稿应用失败，写入已撤销。');}
      return {phase:'applied',reviewId};
    }
    const previous={prompt:rt.state.prompt,negativePrompt:rt.state.negativePrompt};let undoToken,writtenBinding=null;
    try{
      rt.state.prompt=review.prompt;rt.state.negativePrompt=review.negativePrompt;
      const binding=imageBinding(rt),refs=review.op.generationMode==='txt2img'?[]:(rt.references?.()||[]).filter(Boolean);writtenBinding=binding;
      const prepared={...(attachGenerationProof?review.generationBinding:{}),state:copy({...artSettings(rt.state),running:false,count:review.count}),
        promptSnapshot:{prompt:review.modelPrompt,negativePrompt:review.negativePrompt},references:reviewReferences(review,refs),agentRun:true,promptOnlyOptimization:!attachGenerationProof,promptOwnsReferenceRoles:review.promptOwnsReferenceRoles===true,
        ...(review.referenceRoles&&review.op.generationMode==='img2img'?{referenceRolePlan:{roles:review.referenceRoles.slice(),conditioning:[],allowMultipleSubjects:true}}:{}),
        originalPrompt:review.op.prompt,
        assertCurrent:()=>{if(!review.selectionStillCurrent()||!review.sessionStillCurrent()||imageBinding(rt)!==binding)fail('绘图内容或模型选择已变化，审核稿失效。');}};
      undoToken=rt.replaceAgentPrepared(review.preparedSnapshot,prepared);
      imageReviewUndo={reviewId,rt,binding,undoToken,previous,selectionStillCurrent:review.selectionStillCurrent,sessionStillCurrent:review.sessionStillCurrent};pendingImageReview=null;
    }catch(error){
      let canRestore=false;try{canRestore=!!writtenBinding&&imageBinding(rt)===writtenBinding;}catch{}
      if(!canRestore)reviewUncertain('审核时绘图状态已变化，请查看当前内容。');
      rt.state.prompt=previous.prompt;rt.state.negativePrompt=previous.negativePrompt;throw error;
    }
    try{
      rt.render?.({forceBottom:true,syncAgentPrompt:true});
      if(!review.selectionStillCurrent()||!review.sessionStillCurrent()||imageBinding(rt)!==imageReviewUndo.binding||!rt.isAgentPreparedReplacementCurrent(undoToken))
        fail('审核稿应用后状态已变化，请查看美工页面。');
    }
    catch(error){
      try{
        if(imageBinding(rt)!==imageReviewUndo.binding)throw Error('drawing changed');
        rt.restoreAgentPrepared(imageReviewUndo.undoToken);
        rt.state.prompt=previous.prompt;rt.state.negativePrompt=previous.negativePrompt;imageReviewUndo=null;
      }catch{reviewUncertain('审核稿可能已写入且状态发生变化，请先查看美工页面。');}
      fail('显示审核稿失败，本次写入已撤销。');
    }
    return {phase:'applied',reviewId};
  }
  let confirmedImageGenerationInFlight=false;
  async function confirmImageReviewAndGenerate(reviewId,event){
    if(confirmedImageGenerationInFlight||!root.Event||!(event instanceof root.Event)||event.isTrusted!==true||
      event.currentTarget?.getAttribute?.('data-nf-xiaotao-art-generate')!=='1'||
      root.navigator?.userActivation?.isActive!==true||root.document?.contains?.(event.currentTarget)!==true)
      fail('请在桃子面板中由用户确认生成。');
    const review=pendingImageReview,rt=root.__NovaFlowArtGenerate,ctx=rt?.captureContext?.();
    if(!review||review.reviewId!==reviewId||rt!==review.rt||!ctx||ctx.state!==rt.state||
      ctx.generationSurface!=='drawing'||ctx.state.active!==true||!Number.isSafeInteger(ctx.routeRevision)||
      review.count!==1||!review.selectionStillCurrent()||!review.sessionStillCurrent())fail('当前绘图、账号或模型已变化，未生成。');
    const revision=ctx.routeRevision,previous=rt.selectedResult?.()?.id??null,
      beforeIds=new Set((rt.state.results||[]).map(row=>row?.id).filter(Boolean)),
      selected=root.NovaFlowXiaotaoArtAgent?.panel?.controller?.businessModelSnapshot?.();
    if(!selected||selected.provider!=='api'||!selected.modelId||!Number.isSafeInteger(selected.epoch))fail('当前模型状态不可验证，未生成。');
    if(!review.generationBinding||root.electronAPI?.confirmedArtImageAvailableSync?.()!==true||rt.state.provider!=='gpt')fail('当前生成验证不可用，请重新优化。');
    confirmedImageGenerationInFlight=true;
    try{
      const applied=confirmImageReview(reviewId,{attachGenerationProof:true});
      if(applied?.phase!=='applied'||applied.reviewId!==reviewId)fail('审核稿应用未确认。');
      const now=rt.captureContext?.();
      if(now?.state!==rt.state||now?.generationSurface!=='drawing'||now?.routeRevision!==revision||
        !review.selectionStillCurrent()||!review.sessionStillCurrent())return {phase:'applied-not-started',reviewId};
      try{
        // Reuse the native generation entry and its existing task/credit checks.
        // An unknown outcome is never automatically re-submitted.
        const runResult=await rt.run();
        if(runResult?.phase==='cancelled-before-dispatch')return {phase:'cancelled-before-dispatch',reviewId};
        const result=rt.selectedResult?.(),after=rt.captureContext?.(),
          selectedAfter=root.NovaFlowXiaotaoArtAgent?.panel?.controller?.businessModelSnapshot?.();
        // Successful native placement legitimately invalidates the original
        // project guard. The native prepared assertion already checks that
        // guard before placement; after run compare session/model/route instead.
        if(root.__NovaFlowArtGenerate!==rt||!review.sessionStillCurrent()||after?.generationSurface!=='drawing'||after?.routeRevision!==revision||
           selectedAfter?.provider!==selected.provider||selectedAfter?.modelId!==selected.modelId||selectedAfter?.epoch!==selected.epoch)return {phase:'unknown',reviewId};
        if(result?.id&&result.id!==previous&&!beforeIds.has(result.id)&&result.imageUrl)
          return {phase:result.placedInSource===true?'completed':'completed-not-placed',reviewId,id:result.id,name:result.name,imageUrl:result.imageUrl};
        return {phase:'unknown',reviewId};
      }catch{return {phase:'unknown',reviewId};}
    }finally{confirmedImageGenerationInFlight=false;}
  }
  function undoImageReview(reviewId){
    const undo=imageReviewUndo,rt=root.__NovaFlowArtGenerate;
    if(!undo||undo.reviewId!==reviewId||rt!==undo.rt||rt.state.running||!undo.selectionStillCurrent()||!undo.sessionStillCurrent()||imageBinding(rt)!==undo.binding)
      fail('绘图内容已变化，不能覆盖当前内容进行撤销。');
    if(undo.transaction){undo.transaction.undo();imageReviewUndo=null;try{rt.render?.({forceBottom:true,syncAgentPrompt:true});return {phase:'undone',reviewId};}catch{return {phase:'undone',reviewId,warning:'撤销已恢复，请刷新查看。'};}}
    rt.restoreAgentPrepared(undo.undoToken);
    try{rt.state.prompt=undo.previous.prompt;rt.state.negativePrompt=undo.previous.negativePrompt;}
    catch{imageReviewUndo=null;reviewUncertain('准备态已恢复，提示词恢复未确认，请查看美工页面。');}
    imageReviewUndo=null;
    try{rt.render?.({forceBottom:true,syncAgentPrompt:true});return {phase:'undone',reviewId};}
    catch{return {phase:'undone',reviewId,warning:'内容已恢复，但美工页面刷新失败，请手动刷新。'};}
  }
  function cancelImageReview(reviewId){
    if(!pendingImageReview||pendingImageReview.reviewId!==reviewId)return false;
    pendingImageReview.uploadTransaction?.cancel();pendingImageReview=null;return true;
  }
  root.NovaFlowFoartTools=Object.freeze({setConversationInputs,capture,layerRevisionRequest,contentFrameRequested,inspectProjectFrame,projectDesignBrief,requestedArchive,requestedProjectPreview,includeDraft,stalledLayout,checkedLayout,projectControls,focusLayerRevision,bindImportedLayers,currentProjectLayers,isGallerySource,navigationSnapshot,captureDrawingReferenceRoles,prepareUploadReferenceTransaction,execute,images,settlePending,catalog,open,useResult,setUploads,downloadFiles,downloadFile,confirmImageReview,confirmImageReviewAndGenerate,undoImageReview,cancelImageReview});
})(typeof window!=='undefined'?window:globalThis);
