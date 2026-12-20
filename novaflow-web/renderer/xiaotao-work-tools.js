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
      const files=source.files.filter(f=>/\.json$/i.test(f.name)&&f.name!=='particle-source.json');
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
      if(src.skeleton.spine===params.version||src.skeleton.spine.startsWith(params.version+'.'))
        return one(first(inputs[0]),'skeleton.json');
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
    return inspectSpine(files,json,pictures,w,h,seconds);
  }
  function readableSpine(json){
    return json.skeleton?.spine?.startsWith('3.8')?root.NovaFlowSpineVersion.fromSpine38(json,'4.2'):json;
  }
  // FoartSpineCheck blends onto transparent black. ImageData and PNG consume
  // straight alpha. Preserve the light of additive overlaps on a dark plate.
  function straightFrame(pixels){
    for(let i=0;i<pixels.length;i+=4){
      const a=Math.max(pixels[i+3],pixels[i],pixels[i+1],pixels[i+2]);
      if(!a||a===255&&pixels[i+3]===255)continue;
      pixels[i+3]=a;
      for(let k=i;k<i+3;k++)pixels[k]=pixels[k]*255/a;
    }
    return pixels;
  }
  async function inspectSpine(files,source,pictures,w,h,seconds,particleSpan=0){
    const particles=particleSpan>0;
    const json=readableSpine(source);
    const player=root.FoartSpineCheck.player(json,pictures),anim=player.animations()[0];
    if(!anim||!player.duration(anim))fail('导出的工程没有有效动作');
    seconds??=player.duration(anim);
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
    const bounds=[],sampled=[];
    // Measure each slot's contribution after compositing. A perfectly valid
    // skeleton can still hide an entire input behind another opaque slot.
    const layers=!particles&&json.slots.length>1?json.slots.map(slot=>({
      slot,visible:0,player:root.FoartSpineCheck.player({...json,slots:[slot]},pictures)
    })):[];
    const viewport={width,height,originX:width/2,originY:height/2,scale:k};
    for(const [i,time] of times.entries()){
      const rgba=straightFrame(player.render(anim,time,viewport));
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
      let top=height,bottom=-1,left=width,right=-1,coverage=0;
      for(let j=3;j<rgba.length;j+=4)if(rgba[j]>24){
        coverage+=rgba[j]/255;
        const x=(j>>2)%width,y=Math.floor((j>>2)/width);
        top=Math.min(top,y);bottom=Math.max(bottom,y);left=Math.min(left,x);right=Math.max(right,x);
      }
      const area=particles?coverage:bottom<0?0:(right-left+1)*(bottom-top+1);
      if(particles){
        const live=player.layers(anim,time);
        const mean=f=>live.length?Math.round(live.reduce((n,l)=>n+f(l),0)/live.length):0;
        const distance=({matrix:m,picture:p})=>Math.hypot(m[0]*p.width/2+m[1]*p.height/2+m[2],m[3]*p.width/2+m[4]*p.height/2+m[5]);
        sampled.push([+time.toFixed(3),live.length,mean(distance),
          mean(({matrix:m})=>Math.hypot(m[0],m[3])*particleSpan),
          mean(l=>l.rgba[3]*100),Math.round(coverage)]);
      }
      if(area>largest){largest=area;detailFrame.getContext('2d').putImageData(frame,0,0);}
      bounds.push(bottom<0?[time,null]:[Number(time.toFixed(3)),top,bottom,right-left+1,bottom-top+1]);
    }
    checkImage(c);
    const preview=await encode(c);
    files.push({name:'preview.png',blob:preview});
    const visible=layers.map(l=>Math.round(100*l.visible));
    const issue=visible.some(n=>n<10)?'逐插槽渲染发现素材被遮挡。按输入顺序，各层在八帧中最大可见比例为 '+visible.join('%、')+'%，应检查位置、缩放和前后关系。':'';
    const metrics=particles?'全体散布范围与单粒大小分别判断。按导出工程采样[秒,粒数,中心距发射点平均距离px,单粒平均去边长径px,平均不透明度%,预览加权可见面积] '+JSON.stringify(sampled)+'。':'';
    return {files,preview,issue,hero:await encode(detailFrame),textures:[...pictures.keys()],detail:'Spine '+source.skeleton.spine+' · '+anim+' · '+seconds+' 秒。已读回骨骼JSON、图集与纹理，插槽数 '+json.slots.length+(layers.length?'，各层最大可见百分比 '+JSON.stringify(visible):'')+'。预览按时间顺序 8 帧，实际渲染像素范围[秒,顶,底,宽,高]，向下为正 '+JSON.stringify(bounds)+'。'+metrics};
  }
  const spineReady=()=>root.FoartSpineAssemble?.create&&root.FoartSpineCheck?.player&&root.NovaFlowSequenceAtlas?.createWriter;
  // Use the editor's native particle exporter on a detached system. No
  // access to the live canvas, its sprites, defaults or download actions.
  register({id:'particle_spine',section:'粒子',input:'image',output:'spine',
    ready:()=>spineReady()&&root.NovaFlowSpineVersion?.fromSpine38,
    usage:'透明单粒贴图→可编辑粒子配置和Spine3.8工程。{mode:burst或stream,count:2~80(持续模式为每秒数量),seconds:0.2~5,life?:寿命秒,speed:最快像素每秒,minSpeed?:最慢像素每秒(接近最快则成环),start:初始可见直径px,end:结束直径px,spread?:发射角宽默认360,angle?:朝向度,gravity?:向下加速度,spin?:度每秒,blend?:normal或add,loop?:布尔}',
    params(p){
      fields(p,['mode','count','seconds','life','speed','minSpeed','start','end','spread','angle','gravity','spin','blend','loop']);
      const mode=pick(p.mode,['burst','stream']),seconds=num(p.seconds,.2,5),count=int(p.count,2,80);
      const loop=pick(p.loop??false,[true,false]);
      if(mode==='stream'&&Math.ceil(seconds*count)>150)fail('单个粒子系统数量过大');
      const life=num(p.life??(mode==='burst'?seconds:seconds/2),.1,seconds);
      if(mode==='stream'&&!loop&&life>=seconds)fail('持续发射需保留粒子消散时间');
      return {mode,count,seconds,life,loop,spread:num(p.spread??360,0,360),angle:num(p.angle??0,-360,360),
        speed:num(p.speed,0,1800),minSpeed:num(p.minSpeed??p.speed*.15,0,p.speed),start:num(p.start,1,640),end:num(p.end,0,640),
        gravity:num(p.gravity??0,-2000,2000),spin:num(p.spin??0,-1080,1080),blend:pick(p.blend??'normal',['normal','add'])};
    },
    async run({inputs,params:p,env}){
      const c=await decode(first(inputs[0]));
      checkImage(c);
      if(Math.max(c.width,c.height)>1024)fail('请将粒子贴图缩至1024以内');
      const pixels=picture(c);
      if(!pixels.rgba.some((v,i)=>i%4===3&&v<20))fail('粒子需要已抠好的透明贴图，未把整张底图当成粒子。');
      // Convert visible diameter to the exporter's full-texture size. An
      // image can contain a small, bright sprite inside very wide padding.
      // Use the same alpha cutoff as the rendered preview. Equal-area discs
      // over-enlarge thin sprites with long tips and a sparse interior.
      let left=c.width,right=-1,top=c.height,bottom=-1;
      for(let j=3;j<pixels.rgba.length;j+=4)if(pixels.rgba[j]>24){
        const x=(j>>2)%c.width,y=Math.floor((j>>2)/c.width);
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      }
      if(right<left)fail('粒子贴图没有可辨认的主体');
      const span=Math.max(right-left+1,bottom-top+1),longEdge=Math.max(c.width,c.height);
      const sizeScale=Math.min(8,longEdge/span);
      const nativeSize=x=>Math.round(Math.min(2048,x*sizeScale)*100)/100;
      const sprite={id:'',name:'Particle',dataUrl:c.toDataURL('image/png'),path:'',weight:1,mode:'single'};
      const system={id:'1',systemName:'Particle',enabled:true,systemX:0,systemY:0,systemScale:1,systemRotationDeg:0,
        emissionAngleEnabled:true,emissionAngleDeg:p.spread,emissionOffsetDeg:p.angle,
        mode:p.mode,burstCount:p.count,rate:p.count,loopIntervalSec:p.seconds,loopAnimation:p.loop,loopDurationSec:p.seconds,
        streamLoopEnabled:p.loop,streamDurationSec:p.loop?p.seconds:p.seconds-p.life,lifetimeMin:p.life*.85,lifetimeMax:p.life,
        speedMin:p.minSpeed,speedMax:p.speed,gravityEnabled:p.gravity!==0,gravityX:0,gravityY:p.gravity,
        sizeStart:nativeSize(p.start),sizeEnd:nativeSize(p.end),useSizeCurve:false,opacityStart:1,opacityEnd:0,useOpacityCurve:false,
        particleSpinDegPerSec:p.spin,rotationMode:'fixed',shape:{type:'point',x:0,y:0},sprites:[sprite],spritePlayback:'single',
        blendMode:p.blend,colorStart:'#ffffff',colorEnd:'#ffffff'};
      const native=await import('./assets/particle-spine-export.js');
      env.check();
      const output=await native.exportSpinePackage([system],'3.8',{exportName:'Particle'});
      const json=JSON.parse(output.json);
      if(!json.skeleton?.spine?.startsWith('3.8')||!json.slots?.length)fail('粒子工程为空或版本不符');
      const files=[];
      // Always supply the atlas and the untrimmed source image, irrespective
      // of the interactive export dialog's current packing preferences.
      const writer=root.NovaFlowSequenceAtlas.createWriter({baseName:'Emitter',version:'3.8',packed:true,skel:false,
        write:async(name,bytes)=>files.push({name,blob:new root.Blob([bytes])})});
      await writer.addRgba(pixels.rgba,c.width,c.height,'Particle');
      await writer.finish(output.json);
      const skeleton=files.find(f=>f.name==='Emitter.json');
      const atlas=files.find(f=>f.name==='Emitter.atlas');
      if(!skeleton||!atlas||!files.some(f=>f.name==='Emitter.png')||!/^Particle\r?$/m.test(await atlas.blob.text()))fail('粒子图集未包含指定贴图');
      files.push({name:'Particle.png',blob:await (await root.fetch(sprite.dataUrl)).blob()},
        {name:'particle-source.json',blob:new root.Blob([JSON.stringify(system)],{type:'application/json'})});
      const out=await inspectSpine(files,JSON.parse(await skeleton.blob.text()),new Map([['Particle',pixels]]),p.start,p.start,null,span);
      out.measurement='贴图包含透明边，原图 '+c.width+'×'+c.height+'，起始有效直径约 '+Math.round(nativeSize(p.start)*span/longEdge)+' 像素，速度 '+p.minSpeed+'~'+p.speed+' 像素/秒。';
      return out;
    }});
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
  function sequenceParams(p){
      fields(p,['fps','removeBlack','removeScreen']);
      if(p.removeBlack&&p.removeScreen)fail('不能同时去黑和色键抠像');
      return {fps:int(p.fps,4,24),removeBlack:pick(p.removeBlack??false,[true,false]),removeScreen:pick(p.removeScreen??false,[false,true])};
  }
  async function sampleClip({inputs,params:p,env},consume){
    return withVideo(first(inputs[0]),async(v,frame)=>{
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
        // Keep full frame coordinates for both exports. Cropping to the
        // visible region would lose registration when placed back in a scene.
        if(p.removeBlack){
          const client=root.NovaFlowAifxRestyleClient;
          if(!client?.keyFrameToRgba)fail('特效抠黑工具未就绪');
          frames.push(picture(client.keyFrameToRgba(c,{})));
        }else frames.push(picture(c));
      }
      return consume(frames);
    });
  }
  async function sequenceProject(output,p){
      const count=output.length;
      const project=root.FoartSpineAssemble.create('Sequence');
      const keys=project.sequenceSlot('frames','root',output,{fps:p.fps,blend:p.removeBlack?'additive':'normal'});
      project.attach('play','frames',[...keys,[count/p.fps,keys[0][1]]]);
      return pack(project,output[0].width,output[0].height,count/p.fps);
  }
  register({id:'sequence_spine',section:'动画',input:'video',output:'spine',ready:spineReady,
    usage:'将已有短片转为Spine换帧动画，非骨骼拆分。{fps:4~24,removeBlack?:布尔仅黑底特效，removeScreen?:布尔仅蓝绿幕，两者互斥}',
    params:sequenceParams,run:ctx=>sampleClip(ctx,frames=>sequenceProject(frames,ctx.params))});
  async function sequenceFiles(frames,fps,env){
    const {width:w,height:h}=frames[0],files=[];
    const scale=Math.min(1,300/Math.max(w,h)),a=Math.ceil(w*scale),b=Math.ceil(h*scale);
    const sheet=canvas(a*4,b*2),g=sheet.getContext('2d'),c=canvas(w,h),ctx=c.getContext('2d',{willReadFrequently:true});
    let visible=0,transparent=0;
    const alphaAreas=[];
    for(const [i,f] of frames.entries()){
      env.check();
      if(f.width!==w||f.height!==h)fail('序列中含尺寸不一致的帧');
      ctx.putImageData(new root.ImageData(new Uint8ClampedArray(f.rgba),w,h),0,0);
      const blob=await encode(c);
      // Inspect the actual encoded PNG. Compare premultiplied colour so that
      // invisible RGB and browser rounding at low alpha don't count as damage.
      const im=await root.createImageBitmap(blob);
      try{
        if(im.width!==w||im.height!==h)fail('PNG 回读尺寸与渲染不一致');
        ctx.clearRect(0,0,w,h);ctx.drawImage(im,0,0);
      }finally{im.close();}
      const decoded=ctx.getImageData(0,0,w,h).data;
      let coverage=0,hasContent=false,hasClear=false;
      for(let j=3;j<decoded.length;j+=4){
        const alpha=decoded[j];
        if(alpha!==f.rgba[j])fail('PNG 第 '+(i+1)+' 帧透明度与渲染不一致');
        for(let q=j-3;q<j;q++)if(Math.abs(decoded[q]-f.rgba[q])*alpha>510)
          fail('PNG 第 '+(i+1)+' 帧颜色与渲染不一致');
        coverage+=alpha/255;if(alpha>8)hasContent=true;
        if(!alpha)hasClear=true;
      }
      if(hasContent)visible++;
      if(hasClear)transparent++;
      if(i===frames.length-1||i%Math.ceil(frames.length/16)===0)alphaAreas.push([i+1,Math.round(coverage*10)/10]);
      files.push({name:'frame_'+String(i+1).padStart(4,'0')+'.png',blob});
      for(let k=0;k<8;k++)if(Math.round(k*(frames.length-1)/7)===i){
        g.drawImage(c,(k%4)*a,Math.floor(k/4)*b,a,b);
      }
    }
    return {files,preview:await encode(sheet),fps,frameSize:w+'×'+h,issue:visible?'':'整组序列全透明',
      detail:'实际逐文件解码核对 '+frames.length+' 帧 PNG，全部 '+w+'×'+h+'，按 '+fps+' fps 等间隔渲染，透明度与颜色均与渲染一致。含全透明像素的帧数 '+transparent+'，含可见像素的帧数 '+visible+'。按顺序抽样[帧号,透明度加权面积] '+JSON.stringify(alphaAreas)};
  }
  register({id:'video_sequence',section:'动画',input:'video',output:'sequence',
    usage:'短片输出逐帧等尺寸PNG序列 {fps:4~24,removeBlack?:黑底特效抠黑,removeScreen?:蓝绿幕抠图}两者互斥',
    ready:()=>root.FoartSetMakers?.pictureOf,params:sequenceParams,
    run:ctx=>sampleClip(ctx,frames=>sequenceFiles(frames,ctx.params.fps,ctx.env))});
  const frameParams=p=>({width:int(p.width,16,2048),height:int(p.height,16,2048),fps:int(p.fps,4,30)});
  register({id:'spine_sequence',section:'动画',input:'spine',output:'sequence',ready:spineReady,reviewWithSource:true,
    usage:'从前序生成的Spine或粒子工程渲染一整段透明PNG帧。{fps:4~30,width:宽,height:高}，按所有帧共同边界等比居中，不裁切',
    params(p){return frameParams(fields(p,['width','height','fps']));},
    async run({inputs:[src],params,env}){
      const skeleton=src.files.find(f=>f.name.endsWith('.json')&&f.name!=='particle-source.json');
      if(!skeleton||!src.textures?.length)fail('缺少可复核的源纹理或骨架，未重建动画');
      const json=readableSpine(JSON.parse(await skeleton.blob.text())),pics=new Map();
      for(const name of src.textures){
        env.check();
        const file=src.files.find(f=>f.name===name+'.png');
        if(!file)fail('缺少工程源图 '+name);
        pics.set(name,picture(await decode(file.blob)));
      }
      return renderFrames(root.FoartSpineCheck.player(json,pics),params,env);
    }});
  async function renderFrames(player,{fps,width,height,animation:anim=player.animations()[0]},env){
      const duration=player.duration(anim),count=Math.round(duration*fps);
      if(!(count>=2&&count<=600&&width*height*count<=48000000))fail('序列长度或像素量超出容量');
      let left=Infinity,right=-Infinity,top=-Infinity,bottom=Infinity;
      for(let i=0;i<count;i++){
        env.check();
        for(const {matrix:m,picture:pic} of player.layers(anim,duration*i/count)){
          for(const x of [0,pic.width])for(const y of [0,pic.height]){
            const u=m[0]*x+m[1]*y+m[2],v=m[3]*x+m[4]*y+m[5];
            left=Math.min(left,u);right=Math.max(right,u);bottom=Math.min(bottom,v);top=Math.max(top,v);
          }
        }
      }
      if(!(right>left&&top>bottom))fail('工程没有可渲染的可见部分');
      const scale=Math.min((width-2)/(right-left),(height-2)/(top-bottom));
      const view={width,height,scale,originX:(width-(left+right)*scale)/2,originY:(height+(top+bottom)*scale)/2};
      const frames=[];
      for(let i=0;i<count;i++){
        env.check();
        frames.push({width,height,rgba:straightFrame(player.render(anim,duration*i/count,view))});
        if(i%8===7)await env.wait(0);
      }
      return sequenceFiles(frames,fps,env);
  }
  // Read the files selected for this order only. Atlas paths are data, never
  // filesystem/URL lookups or output filenames.
  const atlasAPI=()=>root.NovaFlowAifxSpineProject;
  function atlasInputs(ids,seen,withJson){
    const kinds=ids.map(id=>seen.get(id).kind);
    if(kinds.filter(k=>k==='atlas').length!==1||kinds.filter(k=>k==='json').length!==Number(withJson)||
      !kinds.includes('image'))fail('需要'+(withJson?'骨架JSON、':'')+'唯一的 atlas 和对应纹理页');
  }
  async function atlasPictures(inputs,env){
    const files=inputs.flatMap(x=>x.files),atlas=files.find(f=>kind(f.name)==='atlas');
    if(!atlas||atlas.blob.size>4000000)fail('图集描述过大或缺失');
    const pages=atlasAPI().parseAtlas(await atlas.blob.text());
    const images=files.filter(f=>kind(f.name)==='image');
    const project={regions:new Map(),pixels:new Map()};
    if(!pages.length||pages.length!==images.length)fail('纹理页与图集描述数量不符');
    let budget=48000000;
    for(const page of pages){
      env.check();
      const matches=images.filter(f=>f.name.toLowerCase()===page.name.toLowerCase());
      if(matches.length!==1||project.pixels.has(page.name))fail('需要唯一的纹理页 '+page.name);
      const pic=picture(await decode(matches[0].blob));
      if((budget-=pic.width*pic.height)<0||page.width&&page.width!==pic.width||page.height&&page.height!==pic.height)
        fail('纹理页过大或与图集声明尺寸不一致');
      project.pixels.set(page.name,pic);
      for(const r of page.regions){
        const {x,y,width:w,height:h,origW,origH,offX,offY,degrees:d}=r;
        const fits=[x,y,w,h,origW,origH,offX,offY].every(v=>Number.isInteger(v)&&v>=0&&v<=8192)&&
          w>0&&h>0&&w+offX<=origW&&h+offY<=origH&&origW*origH<=16777216&&[0,90].includes(d)&&
          x+(d?h:w)<=pic.width&&y+(d?w:h)<=pic.height;
        if(!fits||project.regions.has(r.name))fail('图集区域越界、重复或旋转方式不支持 '+r.name);
        project.regions.set(r.name,r);
      }
    }
    return project;
  }
  const named=v=>typeof v==='string'&&v.trim()&&v.length<=180?v:fail('请指定工程内的确切名称');
  register({id:'atlas_region',section:'工具',input:'atlas|image+',output:'image',
    ready:()=>atlasAPI()?.regionRgba&&root.FoartSetMakers?.pictureOf,
    usage:'从已有图集提取原尺寸透明PNG，输入atlas和所有纹理页。{region:原区域全名}，恢复裁边、旋转及预乘颜色',
    validate:(ids,seen)=>atlasInputs(ids,seen,false),preserve:['region'],
    params(p){fields(p,['region']);return {region:named(p.region)};},
    async run({inputs,params,env}){
      const src=await atlasPictures(inputs,env);
      const {rgba,width,height}=await atlasAPI().regionRgba(src,params.region);
      const c=canvas(width,height);
      c.getContext('2d').putImageData(new root.ImageData(new Uint8ClampedArray(rgba),width,height),0,0);
      return image(c);
    }});
  register({id:'spine_render',section:'动画',input:'json|atlas|image+',output:'sequence',
    ready:()=>spineReady()&&atlasAPI()?.regionRgba&&root.FoartSetMakers?.pictureOf,
    usage:'读取用户上传的Spine骨架JSON、atlas及所有纹理页，渲染指定动作透明PNG序列。只支持单皮肤普通图片、线性或阶跃骨骼、换帧。{animation:动作全名,width:宽,height:高,fps:4~30}',
    validate:(ids,seen)=>atlasInputs(ids,seen,true),preserve:['animation','width','height','fps'],
    params(p){fields(p,['animation','width','height','fps']);return {...frameParams(p),animation:named(p.animation)};},
    async run({inputs,params,env}){
      const source=inputs.flatMap(i=>i.files).find(f=>kind(f.name)==='json')?.blob;
      if(!source||source.size>8000000)fail('骨架缺失或过大');
      const json=readableSpine(JSON.parse(await source.text()));
      const clip=Object.hasOwn(json.animations||{},params.animation)&&json.animations[params.animation];
      if(!clip)fail('工程没有指定动作 '+params.animation);
      const skins=Array.isArray(json.skins)?json.skins.map(s=>s.attachments):Object.values(json.skins||{});
      const unsupported=()=>fail('当前批量渲染器不能忠实还原该工程，请用原生 Spine 预览');
      if(skins.length!==1||!json.slots?.length||json.slots.length>300||!json.bones?.length||json.bones.length>600||
        ['ik','transform','path','physics'].some(k=>json[k]?.length)||Object.keys(clip).some(k=>!['slots','bones','events'].includes(k))||
        json.bones.some(b=>b.shearX||b.shearY||b.inherit&&b.inherit!=='normal'||b.transform&&b.transform!=='normal')||
        json.slots.some(s=>s.dark||s.blend&&!['normal','additive'].includes(s.blend)))unsupported();
      for(const [group,allowed] of [[clip.bones,['translate','scale','rotate']],[clip.slots,['rgba','attachment']]]){
        for(const track of Object.values(group||{}))for(const [name,keys] of Object.entries(track))
          if(!allowed.includes(name)||!Array.isArray(keys)||keys.some(k=>k.curve&&k.curve!=='stepped'&&k.curve!=='linear'))unsupported();
      }
      const src=await atlasPictures(inputs,env),pics=new Map();
      let budget=48000000;
      for(const slot of json.slots){
        const regions=skins[0]?.[slot.name];
        for(const key of [slot.attachment,...(clip.slots?.[slot.name]?.attachment||[]).map(k=>k.name)]){
          if(!key)continue;
          env.check();
          const a=regions&&Object.hasOwn(regions,key)&&regions[key];
          if(!a||a.type&&a.type!=='region'||a.sequence||a.color&&a.color!=='ffffffff')unsupported();
          const name=a.path||key,r=src.regions.get(name);
          if(!r)fail('图集缺少动作引用的区域 '+name);
          if(pics.has(name))continue;
          if((budget-=r.origW*r.origH)<0)fail('原尺寸纹理总量过大');
          pics.set(name,await atlasAPI().regionRgba(src,name));
        }
      }
      return renderFrames(root.FoartSpineCheck.player(json,pics),params,env);
    }});
  register({id:'frames_spine',section:'动画',input:'sequence|image+',output:'spine',ready:spineReady,
    usage:'一套PNG序列或多张同尺寸图片按序装入Spine换帧动画。{fps:4~24,additive?:布尔}',
    validate(ids,seen){
      if(ids.length===1?seen.get(ids[0]).kind!=='sequence':ids.some(id=>seen.get(id).kind!=='image'))fail('请给一个序列或多张同尺寸图');
    },
    params(p){fields(p,['fps','additive']);return {fps:int(p.fps,4,24),additive:pick(p.additive??false,[true,false])};},
    async run({inputs,params:p,env}){
      const frames=[],files=inputs.flatMap(x=>x.files);
      if(files.length<2||files.length>600)fail('需要2至600帧');
      for(const f of files){
        env.check();
        const c=await decode(f.blob);
        if(c.width*c.height*files.length>48000000||frames.length&&(frames[0].width!==c.width||frames[0].height!==c.height))fail('序列过大或帧尺寸不同');
        frames.push(picture(c));
      }
      return sequenceProject(frames,{fps:p.fps,removeBlack:p.additive});
    }});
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
