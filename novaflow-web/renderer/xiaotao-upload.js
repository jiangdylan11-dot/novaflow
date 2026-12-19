(function (root) {
  'use strict';
  // Formats the reference slots and the local pipelines actually accept.
  // Images: art file inputs and the Flash image pipeline take PNG/JPEG/WebP,
  // each at most 24MB (worker/src/flash-art-agent.mjs).
  // Video and audio: the animation picker (getAiSequenceFilePickerTypes) intersected
  // with MiniMax H3 slot extensions. Bytes stop at the worker upload cap
  // (worker/src/gateway/gateway.mjs MAX_UPLOAD_BYTES). Audio is only valid on 多参.
  const IMAGE_MAX_BYTES = 24 * 1024 * 1024;
  const MEDIA_MAX_BYTES = 64 * 1024 * 1024;
  // A Photoshop file is read in the page (foart-psd-reader.js) and never uploaded, so only the format's own 2 GB applies.
  const PSD_MAX_BYTES = 2 * 1024 * 1024 * 1024;
  const FORMATS = Object.freeze([
    format('atlas', 'tool', ['text/plain','application/octet-stream',''], IMAGE_MAX_BYTES, '24MB'),
    format('json', 'tool', ['application/json','text/plain',''], IMAGE_MAX_BYTES, '24MB'),
    format('skel', 'tool', ['application/octet-stream',''], IMAGE_MAX_BYTES, '24MB'),
    format('docx', 'tool', ['application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/octet-stream',''], IMAGE_MAX_BYTES, '24MB'),
    format('psd', 'tool', ['image/vnd.adobe.photoshop','application/x-photoshop','application/photoshop','application/psd','image/psd','application/octet-stream',''], PSD_MAX_BYTES, '2GB'),
    format('gif', 'video', ['image/gif'], MEDIA_MAX_BYTES, '64MB'),
    format('avi', 'tool', ['video/x-msvideo','video/avi',''], MEDIA_MAX_BYTES, '64MB'),
    format('mkv', 'tool', ['video/x-matroska',''], MEDIA_MAX_BYTES, '64MB'),
    format('png', 'image', ['image/png'], IMAGE_MAX_BYTES, '24MB'),
    format('jpg', 'image', ['image/jpeg'], IMAGE_MAX_BYTES, '24MB'),
    format('jpeg', 'image', ['image/jpeg'], IMAGE_MAX_BYTES, '24MB'),
    format('webp', 'image', ['image/webp'], IMAGE_MAX_BYTES, '24MB'),
    format('mp4', 'video', ['video/mp4'], MEDIA_MAX_BYTES, '64MB'),
    format('mov', 'video', ['video/quicktime', 'video/mp4'], MEDIA_MAX_BYTES, '64MB'),
    format('webm', 'video', ['video/webm'], MEDIA_MAX_BYTES, '64MB'),
    format('mp3', 'audio', ['audio/mpeg', 'audio/mp3'], MEDIA_MAX_BYTES, '64MB'),
    format('wav', 'audio', ['audio/wav', 'audio/wave', 'audio/x-wav'], MEDIA_MAX_BYTES, '64MB'),
    format('m4a', 'audio', ['audio/mp4', 'audio/x-m4a', 'audio/m4a'], MEDIA_MAX_BYTES, '64MB'),
    format('aac', 'audio', ['audio/aac', 'audio/x-aac'], MEDIA_MAX_BYTES, '64MB'),
    format('ogg', 'audio', ['audio/ogg'], MEDIA_MAX_BYTES, '64MB'),
    format('flac', 'audio', ['audio/flac', 'audio/x-flac'], MEDIA_MAX_BYTES, '64MB')
  ]);
  const DESTINATIONS = Object.freeze([
    destination('image_video', '图生视频参考', '动画', 'image_video', ['image'], ['参考图', '首帧', '参考图1'], 1),
    destination('first_frame', '首尾帧首帧', '动画', 'first_last', ['image'], ['首帧'], 1),
    destination('last_frame', '首尾帧尾帧', '动画', 'first_last', ['image'], ['尾帧'], 1),
    destination('multi_reference', '多参视频参考', '动画', 'multi_reference', ['image', 'video', 'audio'], [], 0),
    destination('img2img', '图生图参考图', '美工', 'img2img', ['image'], [], 16)
  ]);
  const MULTI_LIMITS = Object.freeze({image:9, video:3, audio:3});
  const AUDIO_RESOURCE=destination('audio_resource','音频资源','音视','',['audio','video'],[],0);
  const VIDEO_EDIT_RESOURCE=destination('video_edit_resource','视频编辑资源','音视','',['image','video','audio'],[],0);
  const EXTENSIONS = Object.freeze(FORMATS.map(item => item.ext));

  function format(ext, kind, mimes, maxBytes, maxLabel) {
    return Object.freeze({ext, kind, mimes:Object.freeze(mimes), maxBytes, maxLabel});
  }
  function destination(id, label, module, mode, accepts, slots, limit) {
    return Object.freeze({id, label, module, mode, accepts:Object.freeze(accepts), slots:Object.freeze(slots), limit});
  }
  function destinationById(id) {
    return DESTINATIONS.find(item => item.id === id) || null;
  }
  function extensionOf(name) {
    const match = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return match ? match[1] : '';
  }
  function mimeOf(value) {
    return String(value || '').split(';', 1)[0].trim().toLowerCase();
  }
  function formatByExtension(ext) {
    return FORMATS.find(item => item.ext === ext) || null;
  }
  function fileAccept() {
    const extensions = FORMATS.map(item => '.' + item.ext).concat(['.txt','.md','.csv']);
    const mimes = [...new Set(FORMATS.flatMap(item => [...item.mimes]))];
    return extensions.concat(mimes).join(',');
  }
  function dialogFilters() {
    const images = FORMATS.filter(item => item.kind === 'image').map(item => item.ext);
    const videos = FORMATS.filter(item => item.kind === 'video').map(item => item.ext);
    const audios = FORMATS.filter(item => item.kind === 'audio').map(item => item.ext);
    return Object.freeze([
      Object.freeze({name:'参考资源', extensions:EXTENSIONS.slice()}),
      Object.freeze({name:'图片', extensions:images}),
      Object.freeze({name:'视频', extensions:videos}),
      Object.freeze({name:'音频', extensions:audios})
    ]);
  }
  function inspectUpload(file) {
    const name = String(file?.name || '未命名文件');
    const ext = extensionOf(name);
    // Chat briefs are read in the browser. Do not extend the worker upload allowlist.
    if (['txt','md','csv'].includes(ext)) {
      const mimeType=mimeOf(file?.type),size=Number(file?.size);
      if(!['','text/plain','text/markdown','text/x-markdown','text/csv','application/vnd.ms-excel','application/octet-stream'].includes(mimeType) ||
          !Number.isFinite(size)||size<=0||size>1024*1024)return {ok:false,message:name+' 请使用 1 MB 内的 UTF-8 需求文档'};
      return {ok:true,name,ext,kind:'tool',mimeType,size,maxBytes:1024*1024};
    }
    const known = formatByExtension(ext);
    if (!known) return {ok:false, message:`不支持 ${name}：只能上传 PNG、JPG、JPEG、WEBP、MP4、MOV、WEBM、MP3、WAV、M4A、AAC、OGG、FLAC，以及 PSD 和 Spine 工程（JSON + ATLAS + 图集图）`};
    const mime = mimeOf(file?.type);
    if (!known.mimes.includes(mime)) return {ok:false, message:`${name} 的扩展名和文件类型不一致`};
    const size = Number(file?.size);
    if (!Number.isFinite(size) || size <= 0) return {ok:false, message:`${name} 是空文件`};
    if (size > known.maxBytes) return {ok:false, message:`${name} 超过 ${known.maxLabel}`};
    return {ok:true, name, ext, kind:known.kind, mimeType:mime, size, maxBytes:known.maxBytes};
  }
  // Same rules as packages/shared/src/xiaotao-upload-guard.mjs. The worker gateway
  // repeats them when the bytes arrive, so this check is not the only gate.
  function inspectWorkerUpload(input) {
    const fileName = String(input?.name || '未命名文件');
    const ext = extensionOf(fileName);
    const known = formatByExtension(ext);
    if (!known) return {ok:false, message:`不支持 ${fileName}：只能上传 PNG、JPG、JPEG、WEBP、MP4、MOV、WEBM、MP3、WAV、M4A、AAC、OGG、FLAC，以及 PSD 和 Spine 工程（JSON + ATLAS + 图集图）`};
    const slot = DESTINATIONS.find(item => item.id === input?.slot);
    if (!slot) return {ok:false, message:`${fileName} 没有目标位置`};
    if (!slot.accepts.includes(known.kind)) return {ok:false, message:`${fileName} 不能放到${slot.label}`};
    const mime = mimeOf(input?.mimeType);
    if (!mime || !known.mimes.includes(mime)) return {ok:false, message:`${fileName} 的扩展名和文件类型不一致`};
    const bytes = input?.bytes;
    const length = Number(bytes?.byteLength ?? bytes?.length);
    if (!Number.isFinite(length) || length <= 0) return {ok:false, message:`${fileName} 是空文件`};
    if (length > known.maxBytes) return {ok:false, message:`${fileName} 超过 ${known.maxLabel}`};
    if (!magicMatches(ext, bytes)) return {ok:false, message:`${fileName} 的文件内容与 ${ext.toUpperCase()} 不符`};
    return {ok:true, name:fileName, ext, kind:known.kind, mimeType:mime, size:length, slot:slot.id};
  }
  function byteAt(bytes, index) { const value = bytes?.[index]; return Number.isInteger(value) ? value : 0; }
  function ascii(bytes, start, length) { let text = ''; for (let i = 0; i < length; i += 1) text += String.fromCharCode(byteAt(bytes, start + i)); return text; }
  function magicMatches(ext, bytes) {
    const brand = ascii(bytes, 4, 4) === 'ftyp' ? ascii(bytes, 8, 4).toLowerCase() : '';
    if (ext === 'png') return ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n';
    if (ext === 'jpg' || ext === 'jpeg') return byteAt(bytes, 0) === 0xff && byteAt(bytes, 1) === 0xd8 && byteAt(bytes, 2) === 0xff;
    if (ext === 'webp') return ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP';
    if (ext === 'mp4') return ['isom', 'iso2', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'dash', 'msnv', 'mmp4'].includes(brand);
    if (ext === 'mov') return brand === 'qt  ' || ['moov', 'mdat', 'wide', 'free'].includes(ascii(bytes, 4, 4));
    if (ext === 'webm') return byteAt(bytes, 0) === 0x1a && byteAt(bytes, 1) === 0x45 && byteAt(bytes, 2) === 0xdf && byteAt(bytes, 3) === 0xa3 && ascii(bytes, 0, 64).toLowerCase().includes('webm');
    if (ext === 'mp3') return ascii(bytes, 0, 3) === 'ID3' || (byteAt(bytes, 0) === 0xff && (byteAt(bytes, 1) & 0xe0) === 0xe0);
    if (ext === 'wav') return ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE';
    if (ext === 'm4a') return ['m4a ', 'm4b ', 'm4p ', 'mp4a'].includes(brand);
    if (ext === 'aac') return byteAt(bytes, 0) === 0xff && (byteAt(bytes, 1) === 0xf1 || byteAt(bytes, 1) === 0xf9);
    if (ext === 'ogg') return ascii(bytes, 0, 4) === 'OggS';
    if (ext === 'flac') return ascii(bytes, 0, 4) === 'fLaC';
    return false;
  }
  function acceptsKind(destination, kind) {
    return Boolean(destination && destination.accepts.includes(kind));
  }
  const DRAW_PICTURE=/(?:^|[，,。！!；;\s]|帮我|给我|请|再|来|就)画(?![面风质布板廊])/;
  function question(text) {
    // "这张图里有什么" is a question too (live: a picture brought with it was made into a video on the video page).
    return /[?？]|吗[。！!]?\s*$|(?:里|上|中)(?:面|边)?(?:有|是)(?:什么|啥|哪些)|(?:画|拍|写)的(?:是)?(?:什么|啥)|这是(?:什么|啥|谁)/.test(text);
  }
  // "放进参考图" names the drawing reference slot unless a video was named.
  // "@参考图1" is a picture's label, not a place: "做一个1秒动画，@参考图1变成@参考图2" asks for a video
  // (live 2.0.375: read as "做…参考", both frames were held back for the drawing page and never placed).
  function drawingReferenceRequest(text){return /(?:放|加|添加|传|设|当|作为|用作|做)[^@]{0,8}参考(?!图\s*[1-9])/.test(text)&&!/视频|动画|动效|首帧|尾帧|多参/.test(text);}
  function namedDestinations(text) {
    const first = /首帧|第一帧|开始帧/.test(text);
    const last = /(?<!首)尾帧|最后一帧|结束帧|末帧/.test(text);
    const frames = /首尾帧/.test(text);
    const hits = [];
    if (first && last) hits.push('first_last_pair');
    else if (last) hits.push('last_frame');
    else if (first) hits.push('first_frame');
    else if (frames) hits.push('first_last_unspecified');
    if (/图生视频/.test(text)) hits.push('image_video');
    if (/多参/.test(text)) hits.push('multi_reference');
    if (/图生图/.test(text)||drawingReferenceRequest(text)) hits.push('img2img');
    return hits;
  }
  // Route from the requested deliverable, independently of the currently open page.
  // Unassigned attachments remain conversation inputs; slot names are never a user decision.
  const VIDEO_OUTPUT=/视频|动画|动效|动态|动起来|动一动|跑起来|转起来|循环动|首尾帧|首帧|尾帧|多参|镜头|剪辑|时间轴/;
  // Making a video: a make-verb whose object is a video, not a video named as source material.
  const MAKES_VIDEO=/(?:生成|制作|做)(?:一段|一个|一条|个|段|条)?[^，。；,;\n]{0,12}(?:视频|动画|动效|片子)(?![^，。；,;\n]*提示词)/;
  // "特效" alone names the AI特效 panel unless the request makes a video: in
  // "生成一段中奖动画，按 slot 特效表现" it describes that video, and the video gets the pictures.
  // The production planner chooses a workspace from the skills it actually
  // has. Exporting an animation project does not imply editing bones.
  function effectAuthoring(message){
    const text=positiveTaskText(message);
    if(/视频|镜头|首尾帧|多参|音频|音乐|音效|蒙皮|骨骼绑定|(?:编辑|调整|修改|移动).{0,10}(?:骨骼|骨架|关键帧|插槽|权重)/.test(text))return false;
    // In a still-image commission an effect can describe the artwork.
    if(/(?:画|生成|制作|设计|做)(?:一张|一幅|个)?[^，。；,;\n]{0,18}(?:海报|插画|原画|静态图|封面)/.test(text)&&
      !/单独|分开|另做|叠加层|透明序列/.test(text))return false;
    const overlay=/透明|原位|叠加|叠回/.test(text)&&/动效|特效|叠加动画/.test(text);
    return overlay||/粒子(?:编辑|特效|系统)|发射器|发射率/.test(text)||
      /特效/.test(text)&&!MAKES_VIDEO.test(text);
  }
  function effectsPanelRequest(message){
    const text=positiveTaskText(message);
    return /AI\s*特效|特效(?:版块|板块|模块|面板)/i.test(text)||/特效/.test(text)&&!/粒子特效/.test(text)&&!MAKES_VIDEO.test(text);
  }
  // A request for one of the utility tools (compress, atlas, the particle editor, the template maker), by the tool's own
  // name. A word that only describes the picture is not one: "前方粒子持续向上飘动" in a video request is content
  // (live 2.0.387: it kept the attached picture out of the frames and 小桃 asked for the picture it had been given).
  function toolRequest(message){
    const text=positiveTaskText(message);
    if(videoRequestKind(message)==='generate')return false;
    return /压缩|去黑|图集|查看器|粒子(?:特效|编辑|系统|版块|板块|面板)|发射器|发射率|模板(?:制作|库)|风格库|格式转换|(?:转换|转为|转成).{0,8}(?:MP4|GIF|WEBM|MOV|AVI|MKV|JPE?G|PNG|WEBP|格式)/i.test(text);
  }
  // One reading of a video request for every brain and path: 'generate' submits a video,
  // 'prompt' only writes the prompt box, '' is not about making a video.
  const VIDEO_GO=new RegExp('(?:并|再|然后|接着|直接|开始|继续|马上|现在)(?:帮我|给我)?(?:生成|出片|制作|做)|重新(?:生成|做|制作)|重做|'+MAKES_VIDEO.source);
  function latestRequest(message){return String(message||'').split('本次最新要求优先，替换与它冲突的旧描述：').at(-1);}
  function videoRequestKind(message){
    const raw=latestRequest(message),text=positiveTaskText(raw);
    if(effectAuthoring(raw)||effectsPanelRequest(raw))return '';
    const forbids=/(?:不要|不用|不需要|不必|无需|(?<!分)别|先不|暂不)(?:再|实际|立即|直接|马上|自动|开始|继续|重新|帮我|给我|\s)*(?:生成|出片|制作)/.test(raw);
    const promptWords=/提示词/.test(text);
    if(forbids)return promptWords||VIDEO_OUTPUT.test(raw)?'prompt':'';
    if(promptWords&&!VIDEO_GO.test(text))return /视频|首尾帧|多参|图生|文生|动画/.test(text)?'prompt':'';
    return /生成|制作|做|出片|渲染/.test(text)&&(VIDEO_OUTPUT.test(text)||VIDEO_GO.test(text))?'generate':'';
  }
  // "然后继续帮我生成视频" adds nothing to the draft already on the page: that draft goes out as it is.
  function bareGenerateCommand(message){
    const text=latestRequest(message).replace(/然后|接着|继续|好的?|行|可以|确认|就这样|没问题|请|麻烦|帮我|给我|直接|现在|马上|开始|就|再|按(?:这个|刚才的?|当前的?|已写好的?|写好的?)?(?:提示词|稿子)?|用(?:这个|当前的?)?(?:提示词|稿子)|一下|生成|出片|做吧|制作|视频|动画|它|吧|啊|呀|[\s，,。.!！~]/g,'');
    return !text&&/生成|出片|做|制作|开始/.test(latestRequest(message));
  }
  function positiveTaskText(message){return String(message||'').replace(/(?:不要|不用|无需|不需要|(?<![分识区类告差鉴])别|先不|暂不|不(?:再|重新|额外)?(?:生成|生图|制作|导出|保存|新建|修改|改动|改变|合并|隐藏|删除|切换|引用|合成|重绘|执行|处理)|不AI改绘)[^，。；;！？!?\n]*/g,'');}
  // Words that ask to cut or retime an existing clip; these go to the 音视 edit resources, not a generation slot.
  const VIDEO_EDIT_WORDS='剪辑|裁切|裁剪|分割|截取|(?:只|仅)?保留(?:前|后|中间|最后)?.{0,4}\\d+(?:\\.\\d+)?\\s*(?:秒|s\\b)|剪(?:掉|成|短|一下)|截(?:成|短)|去掉(?:前|后|开头|结尾)|删掉(?:前|后|开头|结尾)|缩短|拼接|静音|变速|倍速|加速播放|慢放|倒放|镜像';
  // A complaint that the result never came ("怎么没有生成视频") is a request to produce it now.
  function missedResultRequest(message){
    const text=latestRequest(message);
    return /(?:怎么|为什么|为啥|咋|怎么还|还)(?:还)?(?:是)?(?:没|没有|不)(?:有)?(?:开始|帮我|给我|直接)?(?:生成|出片|出图|出来|出结果|结果|动静|反应|制作|提交|做)/.test(text)&&!/(?:不要|不用|(?<!分)别|先不|暂不)(?:再)?(?:生成|制作|提交)/.test(text);
  }
  // Words that carry no request of their own: a greeting, thanks, a bare "好的".
  function smallTalk(message){
    const said=String(message||'').trim();
    if(/^(?:你|小桃)?(?:能|会|可以)(?:做|干|帮我做)?(?:什么|啥|哪些)|^你是谁|有(?:什么|哪些)功能|能帮我(?:做)?(?:什么|啥)/.test(said)&&said.length<=20)return true;
    if(/^(?:好的?|可以|行|嗯+|ok)[，,。.!！\s]*(?:谢谢|多谢|感谢|辛苦了?)[\s，,。.!！~～啊呀]*$/i.test(said))return true;
    return /^(?:你好|您好|嗨|哈喽|在吗|hi|hello|谢谢|多谢|感谢|辛苦了?|好的?|好吧|好哒|行|可以|嗯+|哦+|噢|ok|okay|收到|明白了?|知道了|了解|不错|挺好的?|很好|厉害|真棒|太棒了|哈+|再见|拜拜|晚安)[\s，,。.!！~～啊呀哦呢吧]*$/i.test(String(message||'').trim());
  }
  // "开始吧 / 继续 / 就按这个来": go ahead with what is already prepared. `strong` ones name the doing;
  // the weak ones ("好的", "可以") are a go-ahead only as the answer to an offer.
  function goAhead(message){
    const text=latestRequest(message).trim().replace(/[\s，,。.!！~～]+/g,'');
    if(!text||text.length>16||/[?？]|吗$|不|别|没/.test(text))return '';
    const rest=text.replace(/那就|那|好的?|可以|行|嗯+|对|是的?|没问题|ok|okay|确认|同意|请|麻烦|帮我|给我|直接|现在|马上|立刻|就|再|按|照|用|这个|这样|这版|这一版|刚才的?|当前的?|上面的?|写好的?|提示词|稿子|方案|来|做|弄|搞|出|跑|开始|继续|下一步|生成|出片|出图|制作|提交|执行|视频|动画|图片|图|一下|它|吧|啊|呀|了|go/gi,'');
    if(rest)return '';
    return /开始|继续|下一步|生成|出片|出图|制作|提交|执行|做|弄|搞|来吧|go/i.test(text)?'strong':'weak';
  }
  // page: the generation page the person is looking at ({surface:'video'|'image'|'audio',mode}). A sentence
  // that names no kind of work is about that page: "一只小狗在海边奔跑" on the video page is a video.
  function inferTask(message, files = [], previous = null, page = null) {
    const text = String(message || '').split('本次最新要求优先，替换与它冲突的旧描述：').at(-1).trim();
    const kinds = Array.from(files || []).map(file => file.kind),positive=positiveTaskText(text),previousSurface=previous?.surface || previous?.kind;
    // 图生视频 holds one picture: two pictures ending on the second are 首尾帧, more go to 多参.
    const imageCount=kinds.filter(kind=>kind==='image').length;
    let discussion = question(text) || /怎么|如何|为什么|是什么|能不能|可不可以|能否|是否|多少(?:积分|钱|分|秒|时间)|要多久|哪(?:个|些|种|条)(?:模型|模式|线路)|什么(?:模式|模型|意思|情况|原因|时候)|(?:只|仅).{0,8}(?:分析|看看|提示词|方案|讨论|解释)|(?:不要|不用|(?<!分)别|先不|暂不).{0,8}(?:生成|执行|制作|修改)/.test(text);
    const promptEdit=/(?:提示词.{0,6}(?:优化|修改|调整|改|写入|填入)|(?:优化|修改|调整|写入|填入).{0,6}提示词)/.test(text);
    // A ban on rendering leaves explicitly requested editor settings in scope.
    const settings=/(?:设置|调节|调整|修改|改成|设成|设为).{0,8}(?:宽度|高度|分辨率|时长|帧率|尺寸)|(?:宽度|高度|分辨率|时长|帧率|尺寸).{0,5}(?:设成|设为|改为|调到|改成)/.test(positive);
    if(settings&&/(?:不要|不用|(?<!分)别|先不|暂不)(?:再|直接|自动)?生成/.test(text)&&!question(text)&&
        !/怎么|如何|为什么|能不能|可不可以|能否|是否|(?:只|仅).{0,8}(?:分析|看看|方案|讨论|解释)|(?:不要|不用|(?<!分)别|先不|暂不).{0,6}(?:执行|修改|操作|调整|设置)/.test(text))discussion=false;
    const editing=new RegExp(VIDEO_EDIT_WORDS+'|音量|淡入|淡出|循环\\s*\\d+\\s*次|导出|时间轴|帧编辑','i').test(positiveTaskText(text));
    if(editing&&!question(text)&&!/(?:只|仅).{0,8}(?:分析|看看|方案|讨论|解释)|(?:不要|不用|(?<!分)别|先不|暂不).{0,6}(?:执行|制作|修改|处理)/.test(text))discussion=false;
    if(promptEdit && !question(text) && !/怎么|如何|为什么|能不能|可不可以|能否|是否|(?:不要|不用|(?<!分)别|先不|暂不).{0,6}(?:优化|修改|写入|填入)|(?:只|仅).{0,6}(?:分析|讨论|解释)/.test(text))discussion=false;
    // "怎么没有生成视频" asks for the missing result, not for an explanation.
    const missedResult=missedResultRequest(text);
    if(missedResult)discussion=false;
    const animationExport=/导出/.test(positive)&&(/骨骼动画|Spine|(?:当前|现有|这个|idle).{0,8}动画/i.test(positive)||previousSurface==='animation'&&!/美工|图层|画布|图片|UI设计|PNG压缩|JPG压缩|工具版块|音视|视频(?:版块|编辑|剪辑)|首尾帧|多参|图生视频|文生视频/.test(positive));
    const animationAuthoring=animationExport||/骨骼|蒙皮|权重|关键帧|\broot\b|(?:动画|Spine).{0,8}(?:工程|版块|模块)|Spine\s*编辑/i.test(positiveTaskText(text))&&!/视频|音视|音频|音效|首尾帧|图生|文生|多参/.test(positiveTaskText(text));
    const artTool=/美工|图层|画布扩展|姿势参考|智能补图|局部编辑|去背|UI设计/.test(positive)&&!/视频|音频|音效|音乐/.test(positive);
    const imageEdit = artTool||drawingReferenceRequest(positive)||/换.{0,5}背景|背景.{0,5}(?:换|改)|(?:修改|更换|替换|改变|去掉|去除|移除).{0,8}(?:背景|画风|颜色|服装)|抠图|重绘|修图|图生图/.test(positive)
      // Taking things out of a picture is a picture edit wherever the person is (live 2.0.407: "去掉UI和人物，只保留背景").
      ||/(?:去掉|去除|移除|删掉|删除|抹掉|擦掉|清除).{0,12}(?:人物|人|角色|UI|界面|按钮|文字|字|水印|logo|LOGO|物体|东西|前景)|只(?:保留|留下?)(?:背景|场景)|(?:人物|人|角色|UI|界面|按钮|文字|水印|logo|LOGO|物体|前景).{0,4}(?:去掉|去除|删掉|删除|抹掉|擦掉)/.test(positive);
    const video = VIDEO_OUTPUT.test(positive);
    const audio = /音频|音效|音乐|配乐|音轨|声音|人声|降噪/.test(positive);
    // Writing a video prompt without generating still uses the attached pictures.
    if(video&&/提示词/.test(text)&&!question(text)&&!/(?:只|仅).{0,8}(?:分析|看看|方案|讨论|解释)/.test(text))discussion=false;
    // A picture brought with "换成这张再做一个" names no kind of work: in the middle of a video task, or on the video page,
    // it is material for the video; only elsewhere is it a picture to edit (live 2.0.376: it went to the drawing page).
    const pictureWork=previousSurface==='video'||!previous&&page?.surface==='video'?'video':'image';
    let surface = imageEdit && !/视频|片段/.test(positive) ? 'image' : DRAW_PICTURE.test(positive)&&!VIDEO_OUTPUT.test(positive)&&!audio ? 'image' : audio&&!/视频|动画|动效|动态|首尾帧|多参/.test(positive)?'audio':video ? 'video' : audio ? 'audio'
      : /生图|出图|做图|画图|绘图|静态图|海报|插画|(?:画|做|生成|制作|设计).{0,8}(?:图片|一张图|张图)/.test(positive) ? 'image' : kinds.includes('image') && /换|改|加|做|生成|制作|设计|变成/.test(positive) ? pictureWork : 'chat';
    if(imageEdit&&!video&&!audio&&/调用|请|帮我|换|改|抠图|去背|拆图|放大|扩图|裁切|导出/.test(positive)&&!question(text)&&!/怎么|如何|为什么|能否|是否|(?:只|仅).{0,8}(?:分析|看看|方案|讨论|解释)|(?:不要|不用|(?<!分)别|先不|暂不|不)执行/.test(text))discussion=false;
    if(animationAuthoring)surface='animation';
    if(effectAuthoring(text))surface='foart';
    if (discussion) surface = 'chat';
    // Work on another part of the app is never a change to the task that just finished.
    const elsewhere=/打开|进入|切换|关闭|主题|换皮|拆图|拆分|拆一下|压缩|去黑|图集|查看器|粒子(?:特效|编辑|系统|版块|板块|面板)|骨骼|积分|价格|多少钱/.test(positive);
    const unnamed=surface==='chat'&&!discussion&&!elsewhere&&!smallTalk(text)&&!goAhead(text)&&!/特效|导入|导出|保存|下载|模型|线路/.test(positive);
    const fromPage=unnamed&&!!page?.surface&&(!previous||(previous.surface||previous.kind)===page.surface);
    if(fromPage)surface=page.surface;
    const newTask=/新建|新的任务|另一个任务|另外做|重新开始|不要原来|独立制作/.test(text);
    const feedback=missedResult||unnamed&&/保留|保持/.test(text)||/不符合|不满意|性格|凶悍|凶一点|需要|重新做|重做|换|改|调整|优化|提示词|表情|动作|呲牙|龇牙|刚才|这个|再来|继续|导出|还是|不对|效果|更.{0,8}(?:点|一些|一点)/.test(text);
    const explicitImage=artTool||DRAW_PICTURE.test(positive)&&!VIDEO_OUTPUT.test(positive)||/图生图|生图|出图|静态图|(?:画|生成|制作).{0,5}(?:一张|图片|张图)/.test(positive);
    const explicitVideo=!animationAuthoring&&/视频|动画|动效|动态/.test(positive)&&!(previousSurface==='animation'&&!/视频|首尾帧|多参|图生|文生/.test(positiveTaskText(text)));
    // "把音频1换成这个" inside a 多参 task swaps a slot; it is not a new audio job.
    const swapsMaterial=previousSurface==='video'&&previous?.mode==='multi_reference'&&/(?:图|视频|音频)\s*[1-9].{0,6}(?:换|替换|改用)|(?:换|替换).{0,6}(?:图|视频|音频)\s*[1-9]/.test(positive);
    // A picture brought with a request to change it is its own task: the picture made before has nothing to do with it,
    // unless the words point back ("接着刚才那张…").
    const ownPictures=kinds.includes('image')&&!swapsMaterial&&(surface==='image'||previousSurface==='image')&&!/刚才|刚刚|上一[个张次版]|上次|之前|继续|接着|同一个|原来/.test(text);
    // After a video made from pictures, another video asked for in the same conversation with no new picture is made from
    // those pictures again ("再做一个1秒的循环动画…"): the mode and the frames stay unless the words say otherwise
    // (live 2.0.376: it was read as a new 文生视频 and the page lost its frames).
    const sameMaterial=previousSurface==='video'&&['first_last','image_video','multi_reference'].includes(previous?.mode)&&surface==='video'&&!kinds.length&&!elsewhere&&!animationAuthoring&&!/文生|不要图|不用图|不带图|纯文字/.test(positive);
    const revision=!!previous && surface!=='foart' && !discussion && !newTask && !ownPictures && (feedback&&!elsewhere||fromPage&&!kinds.length||sameMaterial) && (swapsMaterial || (!explicitImage || previousSurface==='image') && (!explicitVideo || previousSurface==='video') && (!(audio&&!explicitVideo)||previousSurface==='audio'));
    if(revision)surface=previousSurface;
    // A loop is also what the page shows: the same picture at both ends of a 首尾帧 task being continued.
    const loop = surface === 'video' && (/循环|无缝|loop/i.test(positive) || revision && (previous.loop===true || page?.sameFrames===true));
    const named = discussion ? [] : namedDestinations(positive);
    let mode = surface === 'image' ? (kinds.includes('image') ? 'img2img' : 'txt2img')
      : surface === 'video' ? kinds.some(kind => kind !== 'image') || /多参/.test(positive) ? 'multi_reference'
        : /首尾帧|首帧|尾帧/.test(positive) || loop && kinds.includes('image') ? 'first_last'
          // "@参考图1 三个猴子检查遗迹，然后到遗迹外面 @参考图2": the clip moves from the first picture to the second (live 2.0.452 went to 多参).
          : imageCount === 2 && (/变成|变为|变回|变到|过渡|最后|最终|结尾|结束/.test(positive) || /参考图s*1[^]*?(?:然后|接着|之后|随后|再)[^]*?参考图s*2/.test(positive) || previousSurface==='video' && previous?.mode==='first_last') ? 'first_last'
            : imageCount > 1 ? 'multi_reference' : kinds.includes('image') ? 'image_video' : 'text_video' : '';
    if (surface==='image' && imageEdit && kinds.includes('image')) mode = 'img2img';
    if (fromPage && !kinds.length && page.mode) mode = page.mode;
    const explicitVideoModes=[...positive.matchAll(/文生视频|图生视频|首尾帧(?:视频)?|多参(?:视频)?/g)].map(m=>({'文生视频':'text_video','图生视频':'image_video'}[m[0]]||(/首尾帧/.test(m[0])?'first_last':'multi_reference')));
    if(surface==='video'&&new Set(explicitVideoModes).size===1)mode=explicitVideoModes[0];
    else if(revision && previous.mode&&!named.length)mode=previous.mode;
    const duration = positive.match(/(\d+(?:\.\d+)?)\s*(?:秒|s\b)/i);
    return {surface, mode, loop, discussion, named,revision, ...(fromPage?{fromPage:true}:{}), ...(duration ? {seconds:Number(duration[1])} : revision && Number.isFinite(previous.seconds)?{seconds:previous.seconds}:{})};
  }
  function planRoutes(message, files, previous=null, page=null) {
    const text = String(message || '').split('本次最新要求优先，替换与它冲突的旧描述：').at(-1).trim();
    const asking = question(text);
    const task = inferTask(message, files,previous,page);
    const named = asking || task.discussion ? [] : namedDestinations(positiveTaskText(text));
    const place = [];
    const ask = [];
    const reject = [];
    const list = Array.from(files || []);
    const images = list.filter(file => file?.kind === 'image');
    const imageHits = [...new Set(named.filter(id => ['image_video', 'first_frame', 'last_frame', 'multi_reference', 'img2img', 'first_last_pair', 'first_last_unspecified'].includes(id)))];
    const inferred = task.surface === 'image' ? 'img2img' : task.surface === 'video' ? task.mode === 'first_last' ? images.length === 2 ? 'first_last_pair' : 'first_frame' : task.mode === 'image_video' ? 'image_video' : task.mode === 'multi_reference' ? 'multi_reference' : '' : '';
    const requestedDecision = imageHits.length === 1 ? imageHits[0] : inferred;
    // "首尾帧" with no word on which picture goes where: one picture opens the clip, two fill both ends.
    const framesNamed=['first_last_pair','first_last_unspecified'].includes(requestedDecision);
    const decision=framesNamed&&images.length===1?'first_frame':framesNamed&&images.length===2?'first_last_pair':requestedDecision;
    // One new picture for a 首尾帧 task that has two different frames, with no word on which one it replaces: the brain
    // decides with the pictures described to it, the app does not guess a slot.
    const whichFrame=task.revision&&task.mode==='first_last'&&!task.loop&&images.length===1&&!imageHits.length;
    const imageDecision = whichFrame ? 'conversation' : decision === 'first_last_pair' && images.length === 2 ? 'pair' : decision && decision !== 'first_last_unspecified' ? 'place' : 'conversation';
    let pairIndex = 0;
    for (const file of list) {
      if(!task.discussion&&task.surface==='audio'&&['audio','video'].includes(file.kind)){place.push(carried(file,AUDIO_RESOURCE));continue;}
      if(!task.discussion&&task.surface==='video'&&!named.length&&new RegExp(VIDEO_EDIT_WORDS+'|导出|时间轴|视频编辑|帧编辑|抠图|色键|颜色校正','i').test(text)){place.push(carried(file,VIDEO_EDIT_RESOURCE));continue;}
      if (file?.kind === 'video' || file?.kind === 'audio') {
        if (task.discussion || task.surface === 'chat') continue;
        const blocked = named.filter(id => id !== 'multi_reference' && id !== 'first_last_pair' && id !== 'first_last_unspecified' && !acceptsKind(destinationById(id), file.kind));
        if (blocked.length && !named.includes('multi_reference')) {
          const label = destinationById(blocked[0])?.label || '该位置';
          reject.push({file, name:file.name, message:`${file.name} 不能放到${label}，${file.kind === 'audio' ? '音频' : '视频'}请放到多参视频`});
        } else place.push(carried(file, destinationById('multi_reference')));
        continue;
      }
      if (file?.kind !== 'image') continue;
      if (imageDecision === 'conversation') continue;
      else if (imageDecision === 'pair') place.push(imagePlace(file, pairIndex++ === 0 ? 'first_frame' : 'last_frame'));
      else {
        place.push(imagePlace(file, decision));
        // "把首帧换成这张" changes that one frame. A picture given with no slot named fills both ends of a loop, and of a new 首尾帧 clip
        // (live 2.0.595: the new picture opened the clip and the last task's monkey stayed at the end).
        if ((task.loop||requestedDecision==='first_last_pair'||requestedDecision==='first_last_unspecified'||!imageHits.length&&!task.revision) && decision === 'first_frame' && images.length === 1 && (!imageHits.includes('first_frame') || /循环|loop/i.test(text))) place.push(imagePlace(file, 'last_frame'));
      }
    }
    // A message's pictures replace the 图生图 references, whether or not it says "作为参考": they belong
    // to this message, and its @参考图N count from 1. Appending them after earlier pictures would shift every number.
    let drawingIndex=0;
    // A new 多参 task starts from its own pictures; a revision keeps them, or swaps the one it names.
    const swapMatch=task.revision?/(?:图|视频|音频)\s*([1-9]).{0,6}(?:换|替换|改用)|(?:换|替换).{0,6}(?:图|视频|音频)\s*([1-9])/.exec(text):null,swapSlot=swapMatch?Number(swapMatch[1]||swapMatch[2]):0;
    const firstMulti=place.find(item=>item.destination.id==='multi_reference');
    return {place:place.map(item=>({...item,targetSurface:task.surface,
      ...(item===firstMulti&&swapSlot?{swapSlot}:item===firstMulti&&!task.revision?{clearBoard:true}:{}),
      ...(item.destination.id==='img2img' ? {replaceReferences:true,referenceIndex:drawingIndex++} : {})})), ask, reject};
  }
  // Placements from a reading of the turn (xiaotao-intent-reader.js): the brain said which of this turn's pictures
  // goes where; this only turns that into the same placement rows planRoutes makes.
  // One picture for 首尾帧 fills both ends unless the other end is kept (live 2.0.594 left 尾帧 empty: 请先上传首帧与尾帧).
  function routeTo(files, reading) {
    const list = Array.from(files || []), place = [];
    const pick = name => {const hit = /^new([1-9])$/.exec(name || ''); return hit ? list[Number(hit[1]) - 1] || null : null;};
    if (reading?.surface === 'video') {
      if (reading.mode === 'first_last') {const first = pick(reading.first), last = pick(reading.last) || (first && reading.last !== 'keep' && list.filter(item => item.kind === 'image').length === 1 ? first : null); if (first) place.push(imagePlace(first, 'first_frame')); if (last) place.push(imagePlace(last, 'last_frame'));}
      else if (reading.mode === 'image_video') {const first = pick(reading.first); if (first) place.push(imagePlace(first, 'image_video'));}
      else if (reading.mode === 'multi_reference') for (const file of list) place.push(carried(file, destinationById('multi_reference')));
    } else if (reading?.surface === 'image' && reading.mode === 'img2img') for (const file of list.filter(item => item.kind === 'image')) place.push(imagePlace(file, 'img2img'));
    let drawingIndex = 0; const firstMulti = place.find(item => item.destination.id === 'multi_reference');
    return {place: place.map(item => ({...item, targetSurface: reading.surface, ...(item === firstMulti ? {clearBoard: true} : {}),
      ...(item.destination.id === 'img2img' ? {replaceReferences: true, referenceIndex: drawingIndex++} : {})})), ask: [], reject: []};
  }
  function carried(file, destination) {
    const blob = file?.file && typeof file.file === 'object' ? file.file : file;
    return {file:blob, name:file.name, kind:file.kind, mimeType:file.mimeType || blob?.type || '', previewUrl:file.previewUrl || '', destination};
  }
  function imagePlace(file, id) {
    return carried(file, destinationById(id));
  }
  function choiceList() {
    return DESTINATIONS.map(item => ({id:item.id, label:item.label}));
  }
  function askText(files) {
    const names = Array.from(files || []).map(file => file.name).filter(Boolean).join('、');
    return (names ? `${names} 要放到哪里？` : '这些图片要放到哪里？') + '请选择一个位置。';
  }
  function filesFromIpc(payload) {
    const files = [];
    const notes = [];
    for (const item of Array.isArray(payload?.files) ? payload.files : []) {
      if (item?.error) {notes.push(String(item.error)); continue;}
      const name = String(item?.name || '');
      const mimeType = mimeOf(item?.mimeType);
      let bytes;
      try {bytes = Uint8Array.from(root.atob(String(item?.base64 || '')), char => char.charCodeAt(0));}
      catch {notes.push(`${name || '文件'} 读取失败`); continue;}
      const file = typeof root.File === 'function'
        ? new root.File([bytes], name, {type:mimeType})
        : {name, type:mimeType, size:bytes.byteLength, arrayBuffer:async () => bytes.buffer};
      files.push(file);
    }
    return {files, notes};
  }
  function press(button) {
    if (!button) return false;
    if (typeof button.click === 'function') button.click();
    else if (typeof button.onclick === 'function') button.onclick({target:button, preventDefault() {}, stopPropagation() {}});
    return true;
  }
  function switchPrimary(doc, label) {
    const buttons = Array.from(doc?.querySelectorAll?.('[data-novaflow-primary-entry="1"]') || []);
    const current = buttons.find(button => button.getAttribute('aria-pressed') === 'true' || button.getAttribute('data-novaflow-primary-active') === '1');
    if (current?.getAttribute('data-novaflow-primary-label') === label) return true;
    return press(buttons.find(button => button.getAttribute('data-novaflow-primary-label') === label));
  }
  function switchMode(doc, mode) {
    const buttons = Array.from(doc?.querySelectorAll?.('[data-novaflow-ai-generation-mode]') || []);
    const button = buttons.find(button => button.getAttribute('data-novaflow-ai-generation-mode') === mode);
    if (button?.getAttribute('aria-pressed') === 'true') return true;
    return press(button);
  }
  /** A file from another window (the site shell, where the docked chat lives) re-made as this window's own File. */
  function ownFile(file) {
    if (!file || typeof root.File !== 'function' || file instanceof root.File) return file;
    if (typeof file.name !== 'string' || typeof file.size !== 'number' || typeof file.slice !== 'function') return file;
    try { return new root.File([file], file.name, {type:file.type || '', lastModified:file.lastModified || Date.now()}); } catch { return file; }
  }
  function assignFiles(input, files, replace) {
    if (!input) return false;
    const list = Array.from(files || []).filter(Boolean).map(ownFile);
    try {
      if (typeof root.DataTransfer === 'function' && typeof root.File === 'function' && list.every(file => file instanceof root.File)) {
        const transfer = new root.DataTransfer();
        for (const file of list) transfer.items.add(file);
        input.files = transfer.files;
      }
    } catch {}
    const previous = Array.isArray(input.__novaflowFiles) ? input.__novaflowFiles : [];
    input.__novaflowFiles = replace ? list.slice() : previous.concat(list);
    if (typeof input.dispatchEvent === 'function' && typeof root.Event === 'function') input.dispatchEvent(new root.Event('change', {bubbles:true}));
    else if (typeof input.onchange === 'function') input.onchange({target:input, type:'change'});
    return true;
  }
  function addResource(doc, file) {
    const input = doc?.getElementById?.('novaflow-ai-sequence-upload-input');
    if (!input) return false;
    return assignFiles(input, [file], false);
  }
  function slotNode(doc, names) {
    for (const name of names) {
      const node = doc?.querySelector?.(`[data-ais-import="${name}"]`);
      const proxy=node?.querySelector?.('input[data-novaflow-ai-sequence-upload-click-proxy="1"]');
      // The original visible picker dispatches both native input and drop.
      // Its offscreen input alone may be cleared before the drop bridge runs.
      if(proxy)return proxy;
      const input = doc?.querySelector?.(`input[data-novaflow-ai-sequence-upload-zone="${name}"]`);
      if (input) return input;
      if (node) return node;
    }
    return null;
  }
  const yieldTimer = typeof root.setTimeout === 'function' ? root.setTimeout.bind(root) : null;
  function yieldFrame(scope) {
    return new Promise(resolve => {
      const raf = scope.requestAnimationFrame;
      if (typeof raf === 'function') {
        // A hidden tab never fires animation frames; the placement must still finish.
        raf(() => resolve());
        if (typeof yieldTimer === 'function') yieldTimer(resolve, 200);
        return;
      }
      if (typeof yieldTimer === 'function') yieldTimer(resolve, 0);
      else resolve();
    });
  }
  // The staged preview is a full base64 data URL. Putting that string into the
  // reference and then rebuilding the art surface on the same turn freezes the page.
  function lightReferenceUrl(scope, file, uploadedName) {
    if (file && typeof scope.URL?.createObjectURL === 'function') {
      try { return scope.URL.createObjectURL(file); } catch {}
    }
    return uploadedName || '';
  }
  function createUploadHost(target) {
    const scope = target || root;
    const placed = [];
    const pause = () => new Promise(resolve => (yieldTimer || scope.setTimeout)(resolve, 40));
    async function ready(read, message) {
      for (let i=0;i<100;i++) {const value=await read();if(value)return value;await pause();}
      throw new Error(message);
    }
    async function openVideo(mode) {
      if (scope.NovaFlowAudioStudio?.open) scope.NovaFlowAudioStudio.open('video');
      else switchPrimary(scope.document, '动画');
      await ready(() => switchMode(scope.document, mode), '视频模式尚未就绪，素材已保留，请重试');
      if (scope.NovaFlowAiSequenceGeneration?.capture) await ready(() => scope.NovaFlowAiSequenceGeneration.capture().genType === mode, '视频模式切换未完成，素材已保留');
      await pause();
    }
    return {
      placed,
      async place(item) {
        const destination = item?.destination;
        const file = ownFile(item?.file);
        if (!destination || !file) throw new Error('没有可放入的文件');
        if (!acceptsKind(destination, item.kind)) throw new Error(`${item.name} 不能放到${destination.label}`);
        const resourceOnly=['audio_resource','video_edit_resource'].includes(destination.id);
        const uploadedName = resourceOnly?null:await stageWorkerUpload(scope, file, destination);
        const doc = scope.document;
        if (destination.id === 'img2img') {
          switchPrimary(doc, destination.module);
          const runtime = scope.__NovaFlowArtGenerate;
          if (typeof runtime?.setReference !== 'function') throw new Error('图生图参考位置不可用');
          const already = runtime.state?.mode === 'img2img';
          await yieldFrame(scope);
          if (!(already && runtime.state?.active !== false)) {
            runtime.activate?.('img2img');
            await yieldFrame(scope);
          }
          if (!already) {
            runtime.setMode?.('img2img');
            await yieldFrame(scope);
          }
          const refs = runtime.references?.() || [];
          // A retry after a failed turn offers the same picture again; keep one copy.
          // A turn that replaces the page must still place every picture it brought.
          if(!item.replaceReferences&&refs.some(ref=>ref?.name===item.name&&ref?.file?.size===file.size))return {destination:destination.id,fileName:item.name};
          const limit = Math.max(1, Number(runtime.referenceLimit?.()) || destination.limit);
          if(item.replaceReferences && item.referenceIndex===0)for(let i=0;i<refs.length;i++)if(refs[i])runtime.setReference(i,null);
          const index = refs.findIndex(ref => !ref?.dataUrl);
          const slot = item.replaceReferences ? item.referenceIndex : index >= 0 ? index : refs.length;
          if (slot >= limit) throw new Error('图生图参考图已满');
          const preview = lightReferenceUrl(scope, file, uploadedName);
          // dataUrl is only the display preview. Submit reads file (or the worker
          // name) and turns it into base64 off this click.
          runtime.setReference(slot, {name:item.name, dataUrl:preview, file, mimeType:item.mimeType, drawingRole:'subject', source:'xiaotao-upload', ...(uploadedName ? {uploadedName} : {})});
          await yieldFrame(scope);
          if (already) {
            if (typeof runtime.refreshReferences === 'function') runtime.refreshReferences();
          } else runtime.render?.({forceBottom:true});
          // Qwen fills W/H from reference 1 asynchronously in the native image
          // onload handler. Consent/fingerprinting must observe that final state.
          if(runtime.state?.referenceSizeFillPending)await ready(()=>!runtime.state.referenceSizeFillPending,'参考图尺寸仍未读取完成，素材已保留');
        } else if (destination.id==='video_edit_resource') {
          scope.NovaFlowAudioStudio?.open('video');
          const before=new Set((scope.NovaFlowAiSequenceAssetBridge?.listResources?.()||[]).map(r=>r.id));
          if(item.kind==='video'&&/\.(mp4|webm)$/i.test(file.name)&&scope.NovaFlowAiSequenceAssetBridge?.addLocalVideoFiles){
            await scope.NovaFlowAiSequenceAssetBridge.addLocalVideoFiles([file],{sourceKind:'xiaotao_upload'});
          }else{
            await ready(()=>!!doc?.getElementById?.('novaflow-ai-sequence-upload-input'),'视频资源导入入口尚未就绪');
            if(!addResource(doc,file))throw new Error('视频资源未导入');
          }
          await ready(()=>(scope.NovaFlowAiSequenceAssetBridge?.listResources?.()||[]).some(r=>!before.has(r.id)),'视频资源导入尚未完成');
        } else if (item.targetSurface === 'audio' && scope.NovaFlowAudioStudio?.importFile) {
          scope.NovaFlowAudioStudio.open('audio');
          const resource=await scope.NovaFlowAudioStudio.importFile(file);
          if(!resource?.id)throw new Error('音频资源导入未完成');
        } else if (destination.id === 'multi_reference') {
          await openVideo(destination.mode);
          const limit = MULTI_LIMITS[item.kind] || 1;
          const media = scope.NovaFlowH3Media;
          const boardId=scope.NovaFlowAiSequenceGeneration?.capture?.().boardId;
          const readBoard=()=>typeof media?.snapshot==='function'?media.snapshot(boardId):typeof media?.store?.snapshot==='function'?media.store.snapshot(boardId):media?.store?.get?.(boardId);
          if(item.clearBoard)for(const entry of await readBoard()||[])await media?.store?.remove?.(entry.sourceId);
          const swapped=item.swapSlot?(await readBoard()||[]).filter(entry=>entry.kind===item.kind)[item.swapSlot-1]:null;
          const swapIndex=swapped?(media?.store?.export?.().items||[]).findIndex(entry=>entry.sourceId===swapped.sourceId):-1;
          if(swapped)await media?.store?.remove?.(swapped.sourceId);
          // Opening the board starts asynchronous IndexedDB restoration. Wait
          // for it before comparing bytes, or a restored file is imported twice.
          const current=typeof media?.snapshot==='function'?await media.snapshot(boardId):typeof media?.store?.snapshot==='function'?await media.store.snapshot(boardId):media?.store?.get?.(boardId);
          // A follow-up often reattaches the same file. Reuse only identical
          // bytes, never just a matching name (a revised file may keep its name).
          const digest=async blob=>Array.from(new Uint8Array(await scope.crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).join(',');
          if(scope.crypto?.subtle&&typeof file.arrayBuffer==='function'){
            let incomingHash;
            for(const entry of current||[]){
              if(entry.kind!==item.kind||entry.fileName!==file.name||entry.size!==file.size)continue;
              let blob=entry.blob;
              if(!blob&&entry.dataUrl&&typeof scope.fetch==='function')blob=await(await scope.fetch(entry.dataUrl)).blob();
              if(!blob||typeof blob.arrayBuffer!=='function')continue;
              incomingHash??=await digest(file);
              if(await digest(blob)===incomingHash){const reused={id:destination.id,kind:item.kind,name:item.name,module:destination.module,mode:destination.mode,uploadedName,reused:true,sourceId:entry.sourceId};placed.push(reused);return reused;}
            }
          }
          if (current?.filter(entry=>entry.kind===item.kind).length >= limit) throw new Error(`${item.kind === 'video' ? '参考视频' : item.kind === 'audio' ? '参考音频' : '参考图'}已满`);
          if (typeof media?.importFiles === 'function') {
            const imported = await media.importFiles(item.kind, [file], {representation:'object-url'});
            if (imported?.errors?.length) throw new Error(imported.errors.map(entry => entry.message).filter(Boolean).join('；') || `${item.name} 导入失败`);
            // @参考图N in the prompt must keep pointing at the same slot.
            if(swapIndex>=0){const saved=media.store.export(),items=saved.items.slice(),fresh=items.pop();items.splice(swapIndex,0,fresh);await media.store.restore({version:1,items});}
          }
          else {
            const fallback = item.kind === 'video' ? ['视频参考'] : item.kind === 'audio' ? ['声音参考'] : ['参考图1', '参考图'];
            const node = slotNode(doc, fallback);
            if (!node) throw new Error('多参视频参考位置还没准备好');
            assignFiles(node.querySelector?.('input') || node, [file], false);
          }
        } else {
          await openVideo(destination.mode);
          const node = await ready(() => slotNode(doc, destination.slots), `${destination.label}尚未就绪，素材已保留，请重试`);
          const key=destination.id==='last_frame'?'last_frame':'first_frame';
          const beforeResource=scope.NovaFlowAiSequenceGeneration?.optimizationContext?(await scope.NovaFlowAiSequenceGeneration.optimizationContext()).resources.find(resource=>resource.key===key):null;
          const imported=async()=>{
            const context=await scope.NovaFlowAiSequenceGeneration.optimizationContext();
            return context.resources.some(resource=>resource.key===key&&resource.occupied&&resource.fileName===file.name&&resource.sourceId&&resource.sourceId!==beforeResource?.sourceId);
          };
          // A slot drawn right after the mode switch can be redrawn once more and drop the file: hand it over again.
          for(let attempt=0;attempt<3;attempt++){
            const slot=attempt?slotNode(doc, destination.slots)||node:node;
            assignFiles(slot.querySelector?.('input') || slot, [file], true);
            slot.setAttribute?.('data-novaflow-resource-occupied', '1');
            if(!scope.NovaFlowAiSequenceGeneration?.optimizationContext)break;
            let done=false;
            for(let i=0;i<(attempt<2?40:100)&&!done;i++){done=await imported();if(!done)await pause();}
            if(done)break;
            if(attempt===2)throw new Error('参考图片仍未导入完成，未提交生成');
          }
        }
        // Importing the same file into the general resource list triggers another
        // React upload/render cycle. Generation references already own the file.
        placed.push({id:destination.id, kind:item.kind, name:item.name, module:destination.module, mode:destination.mode, uploadedName});
        return placed[placed.length - 1];
      }
    };
  }
  async function stageWorkerUpload(scope, file, destination) {
    const api = scope.electronAPI;
    if (typeof api?.runtimeUploadFile !== 'function') return null;
    const bytes = typeof file.arrayBuffer === 'function' ? new Uint8Array(await file.arrayBuffer()) : file;
    const verdict = inspectWorkerUpload({name:file?.name, mimeType:file?.type, bytes, slot:destination?.id});
    if (!verdict.ok) throw new Error(verdict.message);
    const result = await api.runtimeUploadFile({fileName:file.name, bytes, kind:verdict.kind, mimeType:verdict.mimeType, slot:destination.id});
    if (!result?.ok) throw new Error(result?.error || `${file.name} 上传失败`);
    if (result.result?.kind && result.result.kind !== verdict.kind) throw new Error(`${file.name} 不能按图片上传`);
    return result.result?.name || file.name;
  }

  const api = Object.freeze({
    FORMATS, DESTINATIONS, EXTENSIONS, MULTI_LIMITS, IMAGE_MAX_BYTES, MEDIA_MAX_BYTES,
    switchMode, dialogFilters, fileAccept, inspectUpload, inspectWorkerUpload, inferTask, planRoutes, routeTo, toolRequest, smallTalk, goAhead, positiveTaskText, missedResultRequest, effectAuthoring, effectsPanelRequest, videoRequestKind, bareGenerateCommand, destinationById, choiceList, askText, acceptsKind, filesFromIpc, createUploadHost, ownFile
  });
  root.NovaFlowXiaotaoUpload = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
