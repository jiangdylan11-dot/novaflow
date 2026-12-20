// Trusted adapters for detached files. Model replies name a registered capability
// and pass data only. They cannot select a DOM control, a path, an endpoint or a payer.
(function(root){
  'use strict';
  const B=root.FoartAnimationBatch,registry=new Map();
  const fail=m=>{throw Error(m);};
  function register(def){
    if(!/^[a-z][a-z0-9_]*$/.test(def.id)||registry.has(def.id)||!def.section||!def.input||!def.output||
      !def.usage||typeof def.params!=='function'||typeof def.run!=='function')fail('批量工具定义无效或重名');
    registry.set(def.id,Object.freeze({...def}));
  }
  function available(){
    return new Map([...registry].filter(([,tool])=>!tool.ready||tool.ready()));
  }
  const record=v=>v&&typeof v==='object'&&!Array.isArray(v);
  function fields(v,keys){
    if(!record(v)||Object.keys(v).some(k=>!keys.includes(k)))fail('工具参数不匹配，可用 '+keys.join(','));
    return v;
  }
  const num=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b?v:fail('需要 '+a+'～'+b+' 的数值');
  const int=(v,a,b)=>Number.isInteger(v)?num(v,a,b):fail('需要整数');
  const pick=(v,values)=>values.includes(v)?v:fail('仅支持 '+values.join('/'));
  const color=v=>/^#[0-9a-f]{6}$/i.test(v)?v:fail('需要 #rrggbb 颜色');
  function kind(name){
    const ext=name.split('.').at(-1).toLowerCase();
    if(['png','webp','jpg','jpeg'].includes(ext))return 'image';
    if(['mp4','mov','webm','gif','mkv','avi'].includes(ext))return 'video';
    if(['mp3','wav','flac','m4a','aac','ogg'].includes(ext))return 'audio';
    return ext;
  }
  function canvas(w,h){
    int(w,1,8192);int(h,1,8192);
    if(w*h>16777216)fail('画布超过当前浏览器单次处理上限');
    return Object.assign(root.document.createElement('canvas'),{width:w,height:h});
  }
  const encode=c=>new Promise((ok,no)=>c.toBlob(b=>b?.size?ok(b):no(Error('图片编码失败')),'image/png'));
  async function decode(blob){
    const im=await root.createImageBitmap(blob);
    try{
      const c=canvas(im.width,im.height);
      c.getContext('2d').drawImage(im,0,0);return c;
    }finally{im.close();}
  }
  const one=(blob,name,detail='')=>({files:[{blob,name}],detail});
  const image=async c=>one(await encode(c),'image.png',c.width+'×'+c.height);
  const first=input=>input.files[0].blob;
  const picture=c=>root.FoartSetMakers.pictureOf(c);
  const fileOf=input=>{
    const {blob,name}=input.files[0];
    return new root.File([blob],name,{type:blob.type});
  };
  function checkImage(c){
    const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    let solid=0,empty=0;
    for(let i=3;i<a.length;i+=4){if(a[i]>8)solid++;else empty++;}
    if(!solid)fail('成品完全透明');
    return '透明像素占比 '+(100*empty/(solid+empty)).toFixed(1)+'%';
  }
  register({id:'art_adjust',section:'美工',input:'image',output:'image',ready:()=>root.FoartXiaotaoIntent?.editDrawing,
    usage:'改善质感或局部打光，保留透明度。{mode:clarity细节|tone色调|relight局部提亮,percent:20~90整数}，仅relight另填x,y百分比2~98、radius短边百分比3~14',
    params(p){
      fields(p,['mode','percent','x','y','radius']);
      const v={mode:pick(p.mode,['clarity','tone','relight']),percent:int(p.percent,20,90)};
      if(v.mode==='relight')Object.assign(v,{x:num(p.x,2,98),y:num(p.y,2,98),radius:int(p.radius,3,14)});
      return v;
    },
    async run({inputs,params}){
      const c=await decode(first(inputs[0])),g=c.getContext('2d'),pixels=g.getImageData(0,0,c.width,c.height);
      if(!root.FoartXiaotaoIntent.editDrawing(pixels.data,c.width,c.height,params))fail('美工调整未产生可见变化');
      g.putImageData(pixels,0,0);return image(c);
    }});
  register({id:'art_size',section:'美工',input:'image',output:'image',
    usage:'画布等比缩放，{width,height,fit:contain完整居中留透明边|cover裁切填满,background?:#rrggbb}，或只填{longEdge:最长边像素}保持宽高比',
    params(p){
      fields(p,['width','height','longEdge','fit','background']);
      const size=p.longEdge!=null?{longEdge:int(p.longEdge,1,8192)}:{width:int(p.width,1,8192),height:int(p.height,1,8192)};
      return {...size,fit:pick(p.fit||'contain',['contain','cover']),...(p.background?{background:color(p.background)}:{})};
    },
    async run({inputs,params:p}){
      const src=await decode(first(inputs[0])),w=src.width,h=src.height;
      const k=p.longEdge?p.longEdge/Math.max(w,h):(p.fit==='cover'?Math.max:Math.min)(p.width/w,p.height/h);
      const c=canvas(p.width||Math.max(1,Math.round(w*k)),p.height||Math.max(1,Math.round(h*k))),g=c.getContext('2d');
      if(p.background){g.fillStyle=p.background;g.beginPath();g.rect(0,0,c.width,c.height);g.fill();}
      g.imageSmoothingQuality='high';g.drawImage(src,(c.width-w*k)/2,(c.height-h*k)/2,w*k,h*k);
      return image(c);
    }});
  register({id:'art_compose',section:'美工',input:'image+',output:'image',
    usage:'多素材叠加合成透明PNG。{width,height,layers:[[中心x像素,中心y像素,等比缩放倍数,透明度0~1],...]}按输入从底到顶各一项',
    params(p,n){
      fields(p,['width','height','layers']);
      if(!Array.isArray(p.layers)||p.layers.length!==n)fail('每个输入都要提供位置');
      return {width:int(p.width,1,8192),height:int(p.height,1,8192),layers:p.layers.map(([x,y,k,a])=>[num(x,-8192,16384),num(y,-8192,16384),num(k,.001,50),num(a,0,1)])};
    },
    async run({inputs,params:p}){
      const c=canvas(p.width,p.height),g=c.getContext('2d');
      for(const [i,[x,y,k,a]] of p.layers.entries()){
        const im=await decode(first(inputs[i]));
        g.globalAlpha=a;g.drawImage(im,x-im.width*k/2,y-im.height*k/2,im.width*k,im.height*k);
      }
      const bundle=await image(c);
      // Keep actual subject origins (in centered, Y-up scene coordinates).
      // A subsequent tool need not infer layout from a flattened PNG.
      bundle.layout=p.layers.map(([x,y,k,a])=>[x-p.width/2,p.height/2-y,k,a]);
      return bundle;
    }});
  register({id:'psd_extract',section:'美工',input:'psd',output:'image',ready:()=>root.FoartPsd?.read,
    usage:'读取PSD像素，按确切图层编号提取单层或组{layer:"编号"}，合成整张填{}',
    params(p){fields(p,['layer']);return p.layer?{layer:B.clean(p.layer,120)}:{};},
    async run({inputs,params}){
      const P=root.FoartPsd,doc=await P.read(first(inputs[0]));
      if(!params.layer)return image((await P.renderWhole(doc)).canvas);
      const match=doc.layers.filter(l=>l.id===params.layer||l.path===params.layer);
      if(match.length!==1)fail('图层编号或完整路径不唯一，未猜测');
      return image((await P.render(doc,match[0].id)).canvas);
    }});
  register({id:'image_format_convert',section:'工具',input:'image',output:'image',ready:()=>root.NovaFlowProductionTools?.image_format_convert?.encodeFile,
    usage:'转格式、压缩、等比居中缩放。{format:png|webp|jpg,quality?:1~100,width?,height?,background?:#rrggbb}，JPG丢透明度',
    params(p){
      fields(p,['format','quality','background','width','height']);
      const size=p.width==null&&p.height==null?{}:{width:int(p.width,1,8192),height:int(p.height,1,8192)};
      return {...size,format:pick(p.format,['webp','png','jpg']),quality:int(p.quality??93,1,100),...(p.background?{background:color(p.background)}:{})};},
    async run({inputs,params:p}){
      const source=p.width?await registry.get('art_size').run({inputs,params:{width:p.width,height:p.height,fit:'contain'}}):inputs[0];
      const {blob,width,height}=await root.NovaFlowProductionTools.image_format_convert.encodeFile(fileOf(source),p.format,p.quality,p.background);
      return one(blob,'image.'+p.format,width+'×'+height);
    }});
  register({id:'png_remove_black',section:'工具',input:'image',output:'image',ready:()=>root.NovaFlowBackgroundRemoval?.unmultBlackBackgroundDataUrl,
    usage:'特效黑底去黑转透明，禁止用于普通主体抠图。{}',params:p=>fields(p,[]),
    async run({inputs}){
      const src=await decode(first(inputs[0]));
      const out=await root.NovaFlowBackgroundRemoval.unmultBlackBackgroundDataUrl(src.toDataURL());
      const url=out?.dataUrl||out;
      if(typeof url!=='string'||!url.startsWith('data:image/png'))fail('去黑未返回透明PNG');
      return one(await (await root.fetch(url)).blob,'alpha.png');
    }});
  register({id:'screen_matte',section:'抠图',input:'image',output:'image',ready:()=>root.NovaFlowGreenScreenMatting?.matte,
    usage:'现有色键抠图，限纯绿、蓝、白等可识别幕布转透明PNG。{}',
    repairUsage:'色键抠图修边。只允许这四个参数 {floor:去底0~100整数，100时半透明度以下清除,trim:边界变化-5到5像素负数内收,feather:羽化0~5像素,despill:布尔是否重新净化边缘颜色}。不要过度内收损失轮廓。',
    params(p){
      fields(p,['floor','trim','feather','despill']);
      return {floor:int(p.floor??0,0,100),trim:num(p.trim??0,-5,5),feather:num(p.feather??0,0,5),despill:pick(p.despill??false,[true,false])};
    },
    async run({inputs,params}){
      const c=await decode(first(inputs[0])),g=c.getContext('2d'),data=g.getImageData(0,0,c.width,c.height);
      const engine=root.NovaFlowGreenScreenMatting;
      const keyed=engine.matte(data,{cleanEdges:true,keyTune:params});
      if(!keyed?.data||!keyed.alpha?.some(a=>a<250))fail('未检测到可分离的纯色幕布，未猜测主体');
      const foreground=params.despill?engine.decolorFrame(data,keyed.alpha,{edgeDecolor:true,screen:keyed.screen}):keyed;
      data.data.set(foreground.data);g.putImageData(data,0,0);
      return image(c);
    }});
  register({id:'skel_json',section:'动画',input:'skel',output:'json',ready:()=>root.NovaFlowSpineSkel?.convertFile,
    usage:'原生Spine二进制转为JSON骨架，保留动画。{}',params:p=>fields(p,[]),
    async run({inputs}){
      return one(await root.NovaFlowSpineSkel.convertFile(fileOf(inputs[0])),'skeleton.json');
    }});
  register({id:'spine_binary',section:'动画',input:'json|spine',output:'skel',
    ready:()=>root.NovaFlowSpineBinary?.write&&root.NovaFlowSpineSkel?.convertFile,
    usage:'把Spine骨架或前序工程转同版本 .skel 文件，图集不变 {}',params:p=>fields(p,[]),
    async run({inputs:[source]}){
      const files=source.files.filter(f=>/\.json$/i.test(f.name));
      if(files.length!==1)fail('找不到唯一的骨架描述');
      const doc=JSON.parse(await files[0].blob.text());
      if(!doc?.skeleton?.spine||!doc.bones?.length)fail('缺少Spine版本或骨架');
      const bytes=root.NovaFlowSpineBinary.write(doc);
      const out=one(new root.Blob([bytes],{type:'application/octet-stream'}),'skeleton.skel');
      // The shipped skel importer reads 3.x only. For 4.x inspect the
      // serialized header, string table and bone/slot names independently.
      if(doc.skeleton.spine.startsWith('4.')){
        verifyBinary4(doc,bytes);
        return {...out,structural:'已核对 Spine 4 二进制版本、骨骼和插槽，未验证动画观感。'};
      }
      const check=JSON.parse(await (await root.NovaFlowSpineSkel.convertFile(fileOf(out))).text());
      for(const field of ['bones','slots'])if((doc[field]||[]).some((x,i)=>x.name!==check[field]?.[i]?.name))fail('回读后骨骼或插槽不匹配');
      if(Object.keys(doc.animations||{}).some(k=>!Object.hasOwn(check.animations||{},k)))fail('回读后缺失动画');
      return {...out,structural:'已回读 Spine 3 骨架、插槽与动画名称，未验证动画观感。'};
    }});
  function verifyBinary4(doc,bytes){
    const decoder=new root.TextDecoder(),invalid=()=>fail('Spine 4 二进制结构与源工程不符');
    let pos=8;
    const read=n=>{if(n<0||pos+n>bytes.length)invalid();const start=pos;pos+=n;return bytes.subarray(start,pos);};
    const byte=()=>read(1)[0];
    const integer=()=>{
      let value=0;
      for(let shift=0;shift<35;shift+=7){
        const b=byte();value+=(b&127)*2**shift;
        if(!(b&128))return value;
      }
      invalid();
    };
    const string=()=>decoder.decode(read(Math.max(0,integer()-1)));
    if(string()!==doc.skeleton.spine)invalid();
    const at42=/^4\.2(?:\.|$)/.test(doc.skeleton.spine);
    read(at42?20:16);
    const extra=byte();
    if(extra){read(4);string();string();}
    for(let n=integer();n>0;n--)string();
    if(integer()!==doc.bones.length)invalid();
    for(const [i,b] of doc.bones.entries()){
      if(string()!==b.name||i&&doc.bones[integer()]?.name!==b.parent)invalid();
      read(32);integer();byte();
      if(extra){read(4);if(at42){string();byte();}}
    }
    if(integer()!==(doc.slots||[]).length)invalid();
    for(const slot of doc.slots||[]){
      if(string()!==slot.name||doc.bones[integer()]?.name!==slot.bone)invalid();
      read(8);integer();integer();if(at42&&extra)byte();
    }
  }
  register({id:'spine_version',section:'动画',input:'json',output:'json',ready:()=>root.NovaFlowSpineVersion?.fromSpine38,
    usage:'转换Spine骨架JSON版本，不重做图集。{version:"3.8"|"4.0"|"4.1"|"4.2"}',
    params(p){fields(p,['version']);return {version:pick(p.version,['3.8','4.0','4.1','4.2'])};},
    async run({inputs,params}){
      const v=root.NovaFlowSpineVersion,src=JSON.parse(await first(inputs[0]).text());
      if(!src?.bones?.length||!src.skeleton?.spine)fail('不是带版本号的Spine骨架');
      const out=v.fromSpine38(v.toSpine38(src),params.version);
      if(!out.skeleton.spine.startsWith(params.version)||out.bones.length!==src.bones.length||
        Object.keys(src.animations||{}).some(k=>!Object.hasOwn(out.animations||{},k)))fail('转换丢失动画或骨架');
      return one(new root.Blob([JSON.stringify(out)],{type:'application/json'}),'skeleton.json');
    }});
  register({id:'atlas_38',section:'动画',input:'atlas',output:'atlas',ready:()=>root.NovaFlowSpineVersion?.atlasToSpine38,
    usage:'Spine图集描述转换为3.8格式，不改纹理页。{}',params:p=>fields(p,[]),
    async run({inputs}){
      const out=root.NovaFlowSpineVersion.atlasToSpine38(await first(inputs[0]).text());
      if(!out.pages||!out.text)fail('无法识别图集纹理页');
      return one(new root.Blob([out.text],{type:'text/plain'}),'skeleton.atlas');
    }});
  // Work on byte-returning APIs rather than opening a panel or clearing a
  // user's queue. Each temporary file and output token belongs to this call.
  const api=()=>root.electronAPI;
  register({id:'png_lossless',section:'工具',input:'image',output:'image',ready:()=>api()?.compressSpineAtlasSafe,
    usage:'PNG无损压缩，验证像素，变大时留原文件 {}',params:p=>fields(p,[]),
    async run({inputs:[source]}){
      if(!/\.png$/i.test(source.files[0].name))fail('无损压缩需要PNG');
      const original=first(source);
      const dataUrl=await new Promise((resolve,reject)=>{
        const reader=new root.FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(original);
      });
      const r=await api().compressSpineAtlasSafe({dataUrl,compressionLevel:9});
      if(!r.ok||!r.losslessVerified||!r.bytes?.length)fail(r.error||'PNG无损校验失败');
      const packed=new root.Blob([new Uint8Array(r.bytes)],{type:'image/png'});
      return one(packed.size<original.size?packed:original,'compressed.png');
    }});
  register({id:'atlas_webp',section:'工具',input:'spine|atlas|image+',output:'atlas_pack',ready:()=>api()?.convertSpineAtlasWebp,
    usage:'Spine图集页转WebP并改写atlas。输入一个生成的工程，或atlas后附所有纹理页。{strength:0~100}',
    validate(ids,seen){
      const kind=seen.get(ids[0]).kind;
      if(kind==='spine'&&ids.length===1)return;
      if(kind!=='atlas'||ids.length<2||ids.slice(1).some(id=>seen.get(id).kind!=='image'))fail('图集需要描述和纹理页');
    },
    params(p){fields(p,['strength']);return {strength:int(p.strength??80,0,100)};},
    async run({inputs,params,env}){
      const all=inputs.flatMap(o=>o.files);
      const atlases=[],images=[];
      for(const f of all.filter(f=>/\.atlas$/i.test(f.name)))atlases.push({fileName:f.name,text:await f.blob.text()});
      if(atlases.length!==1)fail('需要唯一的图集描述');
      const pages=atlases[0].text.split(/\r?\n/).map(x=>x.trim()).filter(x=>/\.(png|jpe?g|webp)$/i.test(x));
      if(!pages.length||new Set(pages).size!==pages.length)fail('图集页缺失或重复');
      for(const name of pages){
        const matches=all.filter(f=>f.name===name);
        if(matches.length!==1)fail('缺失或重名的纹理页 '+B.clean(name));
        images.push({fileName:name,bytes:new Uint8Array(await matches[0].blob.arrayBuffer()),alphaMode:'auto',outputFormat:'webp'});
      }
      if(inputs.length>1&&images.length!==inputs.length-1)fail('存在未被图集引用的素材');
      const result=await api().convertSpineAtlasWebp({atlases,images,options:{preset:'compact',strength:params.strength},onProgress:()=>env.check()});
      if(!result?.ok||result.images?.length!==pages.length||!result.atlas?.text)fail(result?.error||'图集转码未完成');
      const files=[{name:result.atlas.fileName,blob:new root.Blob([result.atlas.text],{type:'text/plain'})}];
      for(const f of result.images){
        if(!pages.includes(f.sourceName)||!result.atlas.text.split(/\r?\n/).some(t=>t.trim()===f.fileName)||f.format!=='webp')fail('图集与纹理名不匹配');
        const blob=new root.Blob([new Uint8Array(f.bytes)],{type:'image/webp'});
        const original=await decode(all.find(v=>v.name===f.sourceName).blob),converted=await decode(blob);
        if(original.width!==converted.width||original.height!==converted.height)fail('纹理尺寸发生改变');
        checkImage(converted);files.push({name:f.fileName,blob});
      }
      if(inputs.length===1)files.push(...all.filter(f=>/\.json$/i.test(f.name)));
      return {files,structural:'已回读 '+pages.length+' 页 WebP 并核对图集文件名、尺寸，仅技术检查。'+B.clean((result.warnings||[]).join(' '),180)};
    }});
  register({id:'png_compress',section:'工具',input:'image',output:'image',ready:()=>api()?.compressPngStrong,
    usage:'PNG调色板压缩（有损，保留透明） {quality:1~100,colors:2~256}',preserve:[],
    params(p){fields(p,['quality','colors']);return {quality:int(p.quality??90,1,100),colors:int(p.colors??256,2,256)};},
    async run({inputs,params}){
      const png=await encode(await decode(first(inputs[0])));
      const r=await api().compressPngStrong({...params,bytes:new Uint8Array(await png.arrayBuffer())});
      if(!r.ok||!r.bytes?.length)fail(r.error||'PNG压缩没有返回结果');
      const blob=new root.Blob([new Uint8Array(r.bytes)],{type:'image/png'});
      const original=first(inputs[0]);
      return one(original.type==='image/png'&&original.size<=blob.size?original:blob,'optimized.png');
    }});
  const videoFormat=value=>pick(value||'mp4',['mp4','webm']);
  async function wave(blob){
    const c=new root.OfflineAudioContext(2,1,44100),decoded=await c.decodeAudioData(await blob.arrayBuffer());
    let peak=0;
    for(let i=0;i<decoded.numberOfChannels;i++)for(const s of decoded.getChannelData(i))peak=Math.max(peak,Math.abs(s));
    return {...one(root.NovaFlowAudioTimeline.encodeWav(decoded),'track.wav'),peak,seconds:decoded.duration};
  }
  async function fileOperation(action,file,params,take){
    const runtime=root.NovaFlowWebRuntime,inputPath=api().getPathForFile(file);
    let out;
    try{
      out=await api()[action]({inputPath,...(action==='extractAudioTrack'?{file}:{}),fileName:file.name,jobId:'work-'+take.key,...params});
      if(!out?.ok)fail(out?.error||'媒体工具没有返回文件');
      if(action==='extractAudioTrack')return await wave(out.blob);
      const blob=out.keptOriginal?file:runtime.videoOutputs.get(out.outPath)?.blob;
      if(!blob?.size)fail('视频文件已失效');
      return {...one(blob,'clip.'+(params.format||'mp4')),keptOriginal:!!out.keptOriginal};
    }finally{
      if(out?.outPath&&out.outPath!==inputPath)await api().videoResourceMediaRelease({key:out.outPath});
      runtime.releaseBatchFile(inputPath,file);
    }
  }
  for(const [id,action,usage,params] of [
    ['mp4_compress','compressMp4','压缩MP4 {strength:0~100}，更大时保留原件',p=>{
      fields(p,['strength']);return {strength:int(p.strength??32,0,100)};
    }],
    ['video_format_convert','convertVideoFormat','转码 {format:mp4|webm,scalePct:10~200}',p=>{
      fields(p,['format','scalePct']);return {format:videoFormat(p.format),scalePct:int(p.scalePct??100,10,200)};
    }],
    ['audio_extract','extractAudioTrack','提取原片已有音轨转WAV {}',p=>fields(p,[])]
  ]){
    register({id,input:'video',output:id==='audio_extract'?'audio':'video',section:id==='audio_extract'?'音频':'工具',usage,params,
      ready:()=>root.NovaFlowWebRuntime?.releaseBatchFile&&api()?.[action]&&api().getPathForFile,
      run({inputs,params,take}){
        const file=fileOf(inputs[0]);
        if(id==='mp4_compress'&&!/\.mp4$/i.test(file.name))fail('压缩工具需要 MP4，请先转码');
        return fileOperation(action,file,params,take);
      }});
  }
  async function exportMedia(action,payload){
    const result=await api()[action]({...payload,detachedBatch:true});
    if(!result?.ok||!result.blob?.size)fail(result?.error||'视频导出未返回文件');
    if(result.filePath)await api().videoResourceMediaRelease({key:result.filePath});
    return one(result.blob,'clip.'+result.format);
  }
  register({id:'video_dub',section:'视频',input:'video,audio',output:'video',ready:()=>api()?.videoEditorMux,
    usage:'按画面长度用第二份音频替换原声 {format:mp4|webm}',params(p){fields(p,['format']);return {format:videoFormat(p.format)};},
    run:({inputs:[v,a],params})=>withVideo(first(v),video=>exportMedia('videoEditorMux',{...params,
      video:{blob:first(v),fileName:v.files[0].name,durationSec:video.duration},audio:first(a)}))});
  register({id:'video_edit',section:'视频',input:'video|image+',output:'video',ready:()=>api()?.videoEditorExport,
    usage:'剪辑/拼接/叠加静帧和视频，按输入顺序由底至顶。{width,height,fps,format:mp4|webm,clips:[[时间轴起点秒,源起点秒,输出时长秒,倍速,淡入秒,淡出秒,保留原音布尔,可选中心x,中心y,缩放],...]}，默认居中等比，webm无声',
    preserve:['width','height','fps','format'],
    params(p,n){
      fields(p,['width','height','fps','format','clips']);
      const format=videoFormat(p.format);
      if(!Array.isArray(p.clips)||p.clips.length!==n||p.width%2||p.height%2)fail('需要偶数画布和每份素材的时间段');
      const clips=p.clips.map(c=>{
        if(!Array.isArray(c)||![7,10].includes(c.length))fail('剪辑参数数量不对');
        const [start,offset,length,rate,fadeIn,fadeOut,audio,x,y,k]=c;
        if(start+length>300||fadeIn+fadeOut>length||format==='webm'&&audio)fail('片段超过上限、淡化超长或WebM不支持保留原音');
        return [num(start,0,300),num(offset,0,3600),num(length,.1,300),num(rate,.125,8),num(fadeIn,0,length),num(fadeOut,0,length),
          pick(audio,[true,false]),...(c.length===10?[num(x,-4096,8192),num(y,-4096,8192),num(k,.01,8)]:[])];
      });
      return {width:int(p.width,16,4096),height:int(p.height,16,4096),fps:int(p.fps,1,60),format,clips};
    },
    async run({inputs,params}){
      const {clips,...output}=params,layers=[];
      for(const [i,input] of inputs.entries()){
        const [start,offset,length,rate,fadeIn,fadeOut,audio,x,y,k]=clips[i],blob=first(input);
        const ext=input.files[0].name.split('.').at(-1),still=kind(input.files[0].name)==='image';
        const {width,height,duration}=still?await decode(blob):await withVideo(blob,v=>({width:v.videoWidth,height:v.videoHeight,duration:v.duration}));
        if(still&&(audio||offset||rate!==1)||!still&&offset+length*rate>duration+.04)fail('片段与真实素材时长或静帧类型不符');
        layers.push({source:{blob,fileName:'source_'+i+'.'+ext,width,height},start,offset,length,rate,fadeIn,fadeOut,audio,
          video:true,image:still,transform:{centerX:x??output.width/2,centerY:y??output.height/2,scale:k??Math.min(output.width/width,output.height/height)}});
      }
      return exportMedia('videoEditorExport',{layers,output});
    }});
  async function pack(project,w,h,seconds){
    const files=[];
    await project.write({pages:'png',write:(name,bytes)=>{files.push({name,blob:new root.Blob([bytes])});}});
    for(const ext of ['.json','.atlas','.png'])if(!files.some(f=>f.name.endsWith(ext)&&f.blob.size))fail('工程缺少 '+ext);
    const json=JSON.parse(await files.find(f=>f.name.endsWith('.json')).blob.text());
    // The runtime atlas is premultiplied and trimmed. Importing the JSON in
    // Spine also needs untrimmed source PNGs at skeleton.images ('./').
    const pictures=new Map();
    for(const [name,pic] of project.pictures()){
      const c=canvas(pic.width,pic.height),ctx=c.getContext('2d');
      ctx.putImageData(new root.ImageData(new Uint8ClampedArray(pic.rgba),pic.width,pic.height),0,0);
      const blob=await encode(c);
      files.push({name:name+'.png',blob});
      pictures.set(name,picture(await decode(blob)));
    }
    const player=root.FoartSpineCheck.player(json,pictures),anim=player.animations()[0];
    if(!anim||!player.duration(anim))fail('导出的工程没有有效动作');
    // A single viewport for all samples keeps displacement visible. Include
    // transformed attachment bounds so a stronger revision can't clip the top.
    let extentX=w*1.26,extentY=h*1.26;
    // Retain authored extrema and contact frames when they fall between
    // uniform samples. Fill the largest gaps until there are eight views.
    const keys=new Set([0,seconds]);
    for(const track of Object.values(json.animations[anim]?.bones||{}))
      for(const list of Object.values(track))for(const key of list)keys.add(key.time||0);
    const times=keys.size>8?Array.from({length:8},(_,i)=>seconds*i/7):[...keys].sort((a,b)=>a-b);
    while(times.length<8){
      let gap=1;
      for(let i=2;i<times.length;i++)if(times[i]-times[i-1]>times[gap]-times[gap-1])gap=i;
      times.splice(gap,0,(times[gap]+times[gap-1])/2);
    }
    for(const t of times)for(const {matrix:m,picture:pic} of player.layers(anim,t)){
      for(const x of [0,pic.width])for(const y of [0,pic.height]){
        extentX=Math.max(extentX,2*Math.abs(m[0]*x+m[1]*y+m[2])+4);
        extentY=Math.max(extentY,2*Math.abs(m[3]*x+m[4]*y+m[5])+4);
      }
    }
    const k=Math.min(1,354/Math.max(extentX,extentY)),width=Math.ceil(extentX*k),height=Math.ceil(extentY*k);
    const cols=width>height*1.4?2:4;
    const c=canvas(width*cols,height*(8/cols)),g=c.getContext('2d');
    const detailFrame=canvas(width,height);
    let largest=0;
    const bounds=[];
    // Measure each slot's contribution after compositing. A perfectly valid
    // skeleton can still hide an entire input behind another opaque slot.
    const layers=json.slots.length>1?json.slots.map(slot=>({
      slot,visible:0,player:root.FoartSpineCheck.player({...json,slots:[slot]},pictures)
    })):[];
    const viewport={width,height,originX:width/2,originY:height/2,scale:k};
    for(const [i,time] of times.entries()){
      const rgba=player.render(anim,time,viewport);
      const remaining=new Float32Array(width*height).fill(1);
      for(let j=layers.length-1;j>=0;j--){
        const layer=layers[j],pixels=layer.player.render(anim,time,viewport);
        let visible=0,total=0;
        for(let q=0;q<remaining.length;q++){
          const a=pixels[q*4+3]/255;
          total+=a;visible+=a*remaining[q];
          if(!layer.slot.blend||layer.slot.blend==='normal')remaining[q]*=1-a;
        }
        if(total)layer.visible=Math.max(layer.visible,visible/total);
      }
      const frame=new root.ImageData(rgba,width,height);
      g.putImageData(frame,(i%cols)*width,Math.floor(i/cols)*height);
      let top=height,bottom=-1,left=width,right=-1;
      for(let j=3;j<rgba.length;j+=4)if(rgba[j]>24){
        const x=(j>>2)%width,y=Math.floor((j>>2)/width);
        top=Math.min(top,y);bottom=Math.max(bottom,y);left=Math.min(left,x);right=Math.max(right,x);
      }
      const area=bottom<0?0:(right-left+1)*(bottom-top+1);
      if(area>largest){largest=area;detailFrame.getContext('2d').putImageData(frame,0,0);}
      bounds.push(bottom<0?[time,null]:[Number(time.toFixed(3)),top,bottom,right-left+1,bottom-top+1]);
    }
    checkImage(c);
    const preview=await encode(c);
    files.push({name:'preview.png',blob:preview});
    const visible=layers.map(l=>Math.round(100*l.visible));
    const issue=visible.some(n=>n<10)?'逐插槽渲染发现素材被遮挡。按输入顺序，各层在八帧中最大可见比例为 '+visible.join('%、')+'%，应检查位置、缩放和前后关系。':'';
    return {files,preview,issue,hero:await encode(detailFrame),detail:'Spine '+json.skeleton.spine+' · '+anim+' · '+seconds+' 秒。已读回骨骼JSON、图集与纹理，插槽数 '+json.slots.length+'，各层最大可见百分比 '+JSON.stringify(visible)+'。预览按时间顺序 8 帧，实际渲染像素范围[秒,顶,底,宽,高]，向下为正 '+JSON.stringify(bounds)};
  }
  const spineReady=()=>root.FoartSpineAssemble?.create&&root.FoartSpineCheck?.player&&root.NovaFlowSequenceAtlas?.createWriter;
  register({id:'spine_motion',section:'动画',input:'image+',output:'spine',ready:spineReady,
    usage:'一至多张图各作一根骨骼与插槽，交付可编辑Spine工程及预览。整图只能做物体运动，不能做关节表演。{seconds:0.2~15,tracks:[每图一组关键帧[[时间秒,相对画面中心x像素,y向上像素,旋转度,缩放x倍,缩放y倍],...]]}。每组从0到seconds，循环首尾相同。并排必须各有不同的初始位置',
    recover({params,layout}){
      // Coincident rest poses lose the subject offsets. Keep each local
      // motion intact; only a shared group transform also rotates its offsets.
      const tracks=params.tracks;
      if(!layout||layout.length!==tracks.length||layout.some(a=>a[3]!==1)||
          tracks.some(keys=>JSON.stringify(keys[0])!==JSON.stringify(tracks[0][0])))return null;
      const group=tracks.every(keys=>JSON.stringify(keys)===JSON.stringify(tracks[0]));
      return {...params,tracks:layout.map(([ox,oy,k],i)=>tracks[i].map(([t,x,y,r,sx,sy])=>{
        if(!group)return [t,x+ox,y+oy,r,k*sx,k*sy];
        const a=r*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
        return [t,x+ox*sx*c-oy*sy*s,y+ox*sx*s+oy*sy*c,r,k*sx,k*sy];
      }))};
    },
    params(p,count){
      fields(p,['seconds','tracks']);const seconds=num(p.seconds,.2,15);
      if(!Array.isArray(p.tracks)||p.tracks.length!==count)fail('每张图需要一条独立骨骼轨道');
      let moving=false;
      const tracks=p.tracks.map(keys=>{
        if(!Array.isArray(keys)||keys.length<2||keys[0][0]!==0||keys.at(-1)[0]!==seconds)fail('动作首尾时间不完整');
        return keys.map((key,i)=>{
          if(!Array.isArray(key)||key.length!==6||i&&key[0]<=keys[i-1][0])fail('关键帧应当按时间递增');
          if(i&&key.some((x,j)=>j&&x!==keys[0][j]))moving=true;
          const [t,x,y,r,sx,sy]=key;
          return [num(t,0,seconds),num(x,-8192,8192),num(y,-8192,8192),num(r,-1080,1080),num(sx,.01,10),num(sy,.01,10)];
        });
      });
      if(!moving)fail('骨骼关键帧没有任何运动');
      return {seconds,tracks};
    },
    async run({inputs,params:p}){
      const project=root.FoartSpineAssemble.create('Motion');let w=0,h=0;
      for(const [i,input] of inputs.entries()){
        const pic=picture(await decode(first(input))),name='part_'+i;
        w=Math.max(w,pic.width);h=Math.max(h,pic.height);
        project.bone(name);project.slot(name,name,pic);
        const track=p.tracks[i];
        project.keys('motion',name,'translate',track.map(([t,x,y])=>[t,x,y]));
        project.keys('motion',name,'rotate',track.map(([t,,,r])=>[t,r]));
        project.keys('motion',name,'scale',track.map(([t,,,,x,y])=>[t,x,y]));
      }
      return {...await pack(project,w,h,p.seconds),motion:p};
    }});
  register({id:'spine_replace',section:'动画',input:'spine,image',output:'spine',ready:spineReady,
    usage:'沿用本批已做的spine_motion动作，替换其中一整张图，另交付可编辑副本。{part:要替换第几张图，从1开始}。不适合不同结构角色的骨骼换绑',
    params(p){fields(p,['part']);return {part:int(p.part,1,10000)};},preserve:['part'],
    validate(inputs,sources){
      const parent=sources.get(inputs[0]);
      if(!['spine_motion','spine_replace'].includes(parent?.tool))fail('换图需要前序的独立骨骼工程');
    },
    async run({params:p,inputs:[base,replacement]}){
      if(!base.motion||p.part>base.motion.tracks.length)fail('原动作没有指定的素材');
      const inputs=base.motion.tracks.map((_,i)=>({files:[base.files.find(f=>f.name==='part_'+i+'.png')]}));
      const before=await decode(first(inputs[p.part-1])),src=await decode(first(replacement));
      const k=Math.min(before.width/src.width,before.height/src.height);
      const c=canvas(before.width,before.height);
      c.getContext('2d').drawImage(src,(c.width-src.width*k)/2,(c.height-src.height*k)/2,src.width*k,src.height*k);
      inputs[p.part-1]=await image(c);
      return registry.get('spine_motion').run({inputs,params:base.motion});
    }});
  register({id:'effect_sweep',section:'特效',input:'image',output:'spine',preserve:['seconds'],ready:()=>spineReady()&&root.FoartSetMakers?.create,
    usage:'使用FOART已有特效扫光核心，输出独立叠加光层和原图的Spine工程。{seconds:0.4~3,angle:-180~180,intensity:0.1~1,width:0.1~1}',
    params(p){fields(p,['seconds','angle','intensity','width']);return {seconds:num(p.seconds,.4,3),angle:num(p.angle,-180,180),intensity:num(p.intensity,.1,1),width:num(p.width,.1,1)};},
    async run({inputs,params:{seconds,...opts}}){
      const pic=picture(await decode(first(inputs[0]))),n=Math.max(8,Math.round(seconds*15));
      if(pic.width*pic.height*n>24000000)fail('扫光序列过大，请先缩小素材');
      const {frames}=await root.FoartSetMakers.create().sweep(pic,{...opts,frames:n});
      const project=root.FoartSpineAssemble.create('Sweep');
      project.slot('base','root',pic);
      const keys=project.sequenceSlot('light','root',frames,{fps:frames.length/seconds});
      project.attach('sweep','light',[...keys,[seconds,null]]);
      return pack(project,pic.width,pic.height,seconds);
    }});
  register({id:'video_h3',section:'视频',input:'image',output:'video',compute:true,ready:()=>root.NovaFlowAiSequenceMiniMaxH3Workflow?.getProfileSettings,
    usage:'当前H3算力图生视频，{seconds:1~30,loop:true或false,motion:"完整英文动作和保留要求"}',
    params(p){
      fields(p,['seconds','loop','motion']);
      if(typeof p.loop!=='boolean'||typeof p.motion!=='string'||!/[a-z]/i.test(p.motion)||p.motion.length>1000)fail('需要动作描述和循环要求');
      return {seconds:num(p.seconds,1,30),loop:p.loop,motion:B.clean(p.motion,1000)};
    },
    async run({env,job,take,params,inputs}){
      const source=fileOf(inputs[0]);
      const video={...env,request:()=>root.FoartAnimationHost.makeRequest({settings:job.settings,sources:[source]},{...params,source:0},{...take,motion:params.motion}),
        upload:(id,name)=>env.uploadFile(id,name,source),saveBlob:(j,t,blob)=>env.saveBlob(j,t,one(blob,blob.type==='video/webm'?'clip.webm':'clip.mp4'))};
      const blob=await B.render(video,job,params,take);
      if(!blob)fail(take.error||'视频节点生成失败');
      return one(blob,blob.type==='video/webm'?'clip.webm':'clip.mp4');
    }});
  async function withVideo(blob,work){
    const v=root.document.createElement('video'),url=root.URL.createObjectURL(blob);
    const wait=(event,start)=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish(false),20000);
      function finish(ok){clearTimeout(timer);v.onerror=v['on'+event]=null;ok?resolve():reject(Error('视频无法解码或定位'));}
      v.onerror=()=>finish(false);v['on'+event]=()=>finish(true);start();
    });
    try{
      v.muted=true;v.preload='auto';await wait('loadeddata',()=>{v.src=url;});
      if(!Number.isFinite(v.duration)||!v.duration)fail('无法读取时长');
      const frame=async t=>{
        if(t<0||t>=v.duration)fail('时间点超出视频时长');
        if(Math.abs(t-v.currentTime)>.0001)await wait('seeked',()=>{v.currentTime=t;});
        const c=canvas(v.videoWidth,v.videoHeight);c.getContext('2d').drawImage(v,0,0);return c;
      };
      return await work(v,frame);
    }finally{v.removeAttribute('src');v.load();root.URL.revokeObjectURL(url);}
  }
  register({id:'video_frame',section:'视频',input:'video',output:'image',usage:'截取指定帧做静帧海报 {time:秒}',
    params(p){fields(p,['time']);return {time:num(p.time,0,86400)};},
    run:({inputs,params})=>withVideo(first(inputs[0]),async(_,frame)=>image(await frame(params.time)))});
  register({id:'sequence_spine',section:'动画',input:'video',output:'spine',ready:spineReady,
    usage:'将已有短片转为Spine换帧动画，非骨骼拆分。{fps:4~24,removeBlack:布尔仅黑底特效，removeScreen?:布尔仅蓝绿幕，两者互斥}',
    params(p){fields(p,['fps','removeBlack','removeScreen']);
      if(p.removeBlack&&p.removeScreen)fail('不能同时去黑和色键抠像');
      return {fps:int(p.fps,4,24),removeBlack:pick(p.removeBlack,[true,false]),removeScreen:pick(p.removeScreen??false,[false,true])};},
    run:({inputs,params:p,env})=>withVideo(first(inputs[0]),async(v,frame)=>{
      const count=Math.round(v.duration*p.fps);
      if(count<2||count>600||v.videoWidth*v.videoHeight*count>48000000)fail('序列尺寸或帧数超出单工程容量');
      const frames=[];
      let screen;
      for(let i=0;i<count;i++){
        env.check();
        const c=await frame(i*v.duration/count);
        if(p.removeScreen){
          const engine=root.NovaFlowGreenScreenMatting,g=c.getContext('2d'),data=g.getImageData(0,0,c.width,c.height);
          const key=engine?.detectScreen(data);
          if(!key||!['blue','green'].includes(key.kind)||!(key.confidence>=.85)||screen&&screen.kind!==key.kind)fail('幕布不稳定，未猜测抠图范围');
          screen??=key;
          const cut=engine.matte(data,{cleanEdges:true,screen});
          if(!cut?.alpha?.some(a=>a<250))fail('无法分离幕布');
          data.data.set(engine.decolorFrame(data,cut.alpha,{edgeDecolor:true,screen}).data);g.putImageData(data,0,0);
        }
        frames.push(picture(c));
      }
      const output=p.removeBlack?root.FoartSetMakers.keyFrames(frames,false).frames:frames;
      const project=root.FoartSpineAssemble.create('Sequence');
      const keys=project.sequenceSlot('frames','root',output,{fps:p.fps,blend:p.removeBlack?'additive':'normal'});
      project.attach('play','frames',[...keys,[count/p.fps,keys[0][1]]]);
      return pack(project,output[0].width,output[0].height,count/p.fps);
    })});
  register({id:'project_preview',section:'动画',input:'spine',output:'image',includedInParent:true,usage:'从上一步工程提取八帧预览图 {}',params:p=>fields(p,[]),
    run:({inputs})=>one(inputs[0].preview,'preview.png')});
  register({id:'audio_mix',section:'音频',input:'audio+',output:'audio',ready:()=>root.NovaFlowAudioTimeline?.encodeWav&&root.OfflineAudioContext,
    usage:'本地混音/裁剪现有音频并导出WAV，{seconds:成品秒数,tracks:[[在时间线起点秒,源截取起点秒,音量倍数0~2],...]}。只能做技术检查，不能评音乐审美',
    params(p,n){
      fields(p,['seconds','tracks']);
      if(!Array.isArray(p.tracks)||p.tracks.length!==n)fail('音轨数量不一致');
      return {seconds:num(p.seconds,.1,300),tracks:p.tracks.map(([t,s,k])=>[num(t,0,p.seconds),num(s,0,86400),num(k,0,2)])};
    },
    async run({inputs,params:p}){
      const ctx=new root.OfflineAudioContext(2,Math.round(p.seconds*44100),44100);
      for(const [i,[t,s,k]] of p.tracks.entries()){
        const track=ctx.createBufferSource(),g=ctx.createGain();
        track.buffer=await ctx.decodeAudioData(await first(inputs[i]).arrayBuffer());
        if(s>=track.buffer.duration)fail('音轨起点越界');
        g.gain.value=k;track.connect(g).connect(ctx.destination);track.start(t,s);
      }
      const mixed=await ctx.startRendering();
      let peak=0;
      for(const a of [mixed.getChannelData(0),mixed.getChannelData(1)])for(const x of a)peak=Math.max(peak,Math.abs(x));
      return {...one(root.NovaFlowAudioTimeline.encodeWav(mixed),'mix.wav'),peak};
    }});
  root.FoartWorkTools=Object.freeze({register,available,kind,decode,checkImage,encode,canvas,first,fileOf,fields,int,num,one,pack,withVideo});
})(typeof window==='undefined'?globalThis:window);
