// A scene delivery is a bounded plan over the existing drawing and Spine
// tools. The model identifies the subject in the user's image. Its response
// is never a path, script, file name, credential, or unrestricted operation.
(function(root){
  'use strict';
  const effects={sparkle:'星光闪烁',burst:'光圈爆开',backlight:'背光',rays:'转光'};
  const tones=['ice','purple','gold','green','fire'];
  const tools={relight:'提亮切面',clarity:'增强局部材质',tone:'拉开局部明暗'};
  const assert=(ok,message)=>{if(!ok)throw Error(message)};
  const number=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
  const host=()=>root.NovaFlowSkeletonEditor;
  const liveSource=()=>host()?.active?.()&&host().api()?.agentSceneSource?.();
  const copy=obj=>JSON.parse(JSON.stringify(obj));
  const bytes=async blob=>new Uint8Array(await blob.arrayBuffer());
  const uri=blob=>new Promise((resolve,reject)=>{
    const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(blob);
  });
  const hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',value instanceof Uint8Array?value:
    new TextEncoder().encode(JSON.stringify(value))))].map(b=>b.toString(16).padStart(2,'0')).join('');
  function intent(text){
    if(!text||/不上传|不要上传|别上传|不传|先别|只看|只聊|只说|只要方案|不认可|不满意|不要(?:动|修改)(?:这张图|这张参考图|本图)|不许改|不做修改|不用修改|别修改|暂时不|不需要做|不想改|不要做|先不做|多少钱|怎么做的|能否|能不能|吗|[?？]|取消|停止|音乐|音频|视频|拆件|换角色|不执行|不要执行|别执行|禁止|先等等|不许|不想做|只需说明|先给方案|先评|只分析|先分析|不要下载|不下载|不用导出/.test(text))return '';
    if(/参考图|这张图|这张界面|当前画面/.test(text)&&/动效|特效|动画/.test(text)&&/透明|叠回|叠加/.test(text)&&
      /工程|可编辑|可改/.test(text)&&/交付|给我|做一|帮我做|做成|导出/.test(text)&&!/别做|不需要|不用做|只想|不要导出|不要生成|不做|^(?:先)?不(?:要)?(?:改|动)[，。！\s]/.test(text))return 'make';
    if(!host()?.active?.())return '';
    const m=host().api()?.json?.()?.foartAccent;
    if(!m||m.version!==1)return '';
    if(m.tool==='binding'&&root.FoartMaterialMotion?.request(text)&&!/只评|别存|不要动|别改|不改了/.test(text))return 'feedback';
    if(m.pending&&/^(?:请|帮我)?(?:接着|继续|完成|恢复)/.test(text)&&/刚才|上次|待办|剩下|没做完|继续做|接着做/.test(text)&&!/先不|不要|不继续|别做|暂缓/.test(text))return 'resume';
    if(/认可|保留|挺好|不错|满意|可以了/.test(text)&&/后面|拖|收尾|余光|尾巴|尾段/.test(text)&&
      !/不要改|先不改|别改|别太快|不要太快|再亮|更亮|强一点|亮一点|不保存|不用存|别存|只评/.test(text))return 'feedback';
    return '';
  }
  function parsePlan(raw,message){
    let p;
    try{p=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g,''));}catch{throw Error('模型没有返回完整的编辑参数，未修改画面。');}
    if(p?.binding)return root.FoartMaterialMotion.parse(p);
    if(p?.layers)return root.FoartSceneLayers.parse(p,message);
    const a=p?.art,m=p?.motion;
    // Some vision responses quote every integer. Accept only a canonical
    // decimal representation on these fields, then apply the same bounds.
    for(const [part,fields] of [[a,['x1000','y1000','radius','percent']],[m,['delay','duration','strength','spread']]]){
      for(const field of fields){
        const n=part?.[field];
        if(typeof n==='string'&&/^(?:0|[1-9]\d{0,2})$/.test(n))part[field]=Number(n);
      }
    }
    assert(p?.target?.length&&typeof p.target==='string'&&p.target.length<=40&&typeof p.reason==='string'&&p.reason.length<=160&&
      typeof a?.tool==='string'&&typeof m?.tool==='string'&&Object.hasOwn(tools,a.tool)&&Object.hasOwn(effects,m.tool)&&tones.includes(m.tone)&&
      number(a.x1000,20,980)&&number(a.y1000,20,980)&&number(a.radius,3,14)&&number(a.percent,20,85)&&
      number(m.delay,0,6)&&number(m.duration,14,45)&&number(m.strength,25,90)&&number(m.spread,55,135),
      '没拿到可执行的局部动效方案，原图未改。');
    assert(!(/最左|左上|左下/.test(message)&&a.x1000>=500||/最右|右上|右下/.test(message)&&a.x1000<=500||
      /左上|右上/.test(message)&&a.y1000>=500||/左下|右下/.test(message)&&a.y1000<=500),'定位和指定方位冲突，未执行。');
    return p;
  }
  function brief(message){
    return [
      '看实图，根据美术目标自由选能衔接的美工和动画工具。对象不明确或做不到时只回 {}。禁止改动页面，禁止整屏光效。只回 JSON。',
      '目标 '+message,
      'art 局部材质工具选 relight 提亮暗部、clarity 增强已有材质层次、tone 拉开局部明暗。x1000,y1000 为目标中心在全图从左上角起的千分坐标 (0 到 1000)。radius 是包住该物体的半径占整图短边的百分比，整数3至14。percent 力度20到85。',
      'motion 按读点选择一个现有骨骼特效，burst 短促爆开，sparkle 星光闪烁，backlight 背光，rays 转光。tone 选 ice purple gold green fire。delay 0到6 帧，duration 14到45 帧含收尾，30fps。strength 25到90，spread 占目标直径的百分数55到135。参数均为整数。',
      '{"target":"实图部位","reason":"一句观察和判断","art":{"tool":"工具","x1000":整数,"y1000":整数,"radius":整数,"percent":整数},"motion":{"tool":"特效","tone":"色调","delay":整数,"duration":整数,"strength":整数,"spread":整数}}',
      root.FoartSceneLayers?.prompt||'',
      root.FoartMaterialMotion?.prompt||''
    ].join('\n');
  }
  async function artwork(raw,w,h,plan,message){
    const image=await root.NovaFlowDrawingPng.open(raw,w,h);
    const original=image.data.slice(),a=plan.art;
    const selection={mode:'relight',x:a.x1000/10,y:a.y1000/10,radius:a.radius,percent:a.percent,isolated:true,neutral:/银色|银白|白色|灰白/.test(message)};
    const adjust=root.FoartXiaotaoIntent.editDrawing;
    assert(adjust(image.data,w,h,selection)>0,'目标边缘和背景难以分开，未动原图。');
    const layer=image.data.slice();
    if(a.tool!=='relight'){
      const enhanced=original.slice();
      adjust(enhanced,w,h,{mode:a.tool,percent:a.percent});
      image.data.set(enhanced);
    }
    let l=w,t=h,r=0,b=0,count=0;
    for(let i=0;i<original.length;i+=4){
      if(original[i]===layer[i]&&original[i+1]===layer[i+1]&&original[i+2]===layer[i+2]){
        layer[i+3]=0;
        if(a.tool!=='relight')for(let k=i;k<i+3;k++)image.data[k]=original[k];
      }else{
        const x=i/4%w,y=Math.floor(i/4/w);
        l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);count++;
        if(a.tool!=='relight')for(let k=i;k<i+3;k++)layer[k]=image.data[k];
      }
    }
    const span=Math.max(r-l+1,b-t+1),x=Math.round((l+r+1)/2),y=Math.round((t+b+1)/2);
    assert(span>=12&&span<=440&&count>span*span*.06,'无法分离出完整的目标，未合成动效。');
    const size=2*Math.ceil(span*1.12),left=x-size/2,top=y-size/2;
    const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
    canvas.getContext('2d').putImageData(new ImageData(layer,w,h),-left,-top);
    const output=await uri(new Blob([await image.encode()],{type:'image/png'}));
    return {output,texture:canvas.toDataURL(),placement:{size,left,top,width:w,height:h,span}};
  }
  const rgbAlpha=(color,amount)=>color.slice(0,6)+Math.round(parseInt(color.slice(6),16)*amount).toString(16).padStart(2,'0');
  function sampleColor(keys,at,base){
    let prev=keys[0];
    if(!prev||(prev.time||0)>at)return base;
    for(const key of keys){
      if((key.time||0)>at){
        if(prev.curve==='stepped')return prev.color;
        const f=(at-(prev.time||0))/(key.time-(prev.time||0));
        return [0,2,4,6].map(k=>{
          const v=parseInt(prev.color.slice(k,k+2),16),u=parseInt(key.color.slice(k,k+2),16);
          return Math.round(v+(u-v)*f).toString(16).padStart(2,'0');
        }).join('');
      }
      prev=key;
    }
    return prev.color;
  }
  function shape(json,m){
    const anim=json.animations.Accent,n=m.duration,tracks=[];
    // Library sparkles are authored at 512 px. On small rewards the
    // original cores can be subpixel. Keep their authored rotation/phase,
    // fit the glint to the local silhouette and retain two size classes.
    if(m.tool==='sparkle'){
      const holder=json.bones.find(b=>b.name.startsWith('fx_sparkle_')&&b.parent==='root');
      const span=json.foartAccent.span;
      if(holder)for(const slot of json.slots){
        const bone=json.bones.find(b=>b.name===slot.bone&&b.parent===holder.name);
        const track=anim.bones[slot.bone]?.scale;
        if(!bone||!track?.length)continue;
        const major=slot.name.includes('star');
        const radius=Math.hypot(bone.x,bone.y)*holder.scaleX;
        if(radius>0){
          const k=Math.min(1.55,span*.47/radius);
          bone.x*=k;bone.y*=k;
        }
        const peak=Math.max(...track.map(k=>k.x||0))*holder.scaleX;
        const picture=Object.values(json.skins[0].attachments[slot.name]||{})[0];
        if(peak&&picture?.width){
          const factor=Math.max(1,Math.min(7,span*(major ? .54 : .16)/(peak*picture.width)));
          for(const key of track){key.x*=factor;key.y*=factor;}
        }
      }
    }
    for(const group of [anim.slots,anim.bones])for(const item of Object.values(group||{}))
      for(const keys of Object.values(item))if(Array.isArray(keys))tracks.push(keys);
    const length=Math.max(.01,...tracks.flatMap(keys=>keys.map(k=>k.time||0)));
    for(const keys of tracks)for(const key of keys)key.time=(m.delay+(key.time||0)/length*(n-m.delay-1))/30;
    for(const slot of json.slots){
      const item=anim.slots[slot.name]||={};
      const keys=item.color||[],base=slot.color||'ffffffff';
      item.color=Array.from({length:n},(_,i)=>{
        const t=Math.max(0,(i-m.delay)/(n-m.delay-1));
        const gain=i<=m.delay?0:Math.min(1,t*8,(1-t)*2.4);
        const subject=slot.name==='accent';
        const value=subject?'ffffffff':sampleColor(keys,i/30,base);
        const strength=m.tool==='sparkle'?Math.sqrt(m.strength/100):m.strength/100;
        return {time:i/30,color:rgbAlpha(value,gain*(subject?1:strength))};
      });
    }
  }
  function refine(original,m){
    const anim=copy(original),n=m.duration,first=m.hold+1,short=m.pending==='quicker';
    if(m.tool==='binding'&&['expand','contract'].includes(m.pending))return root.FoartMaterialMotion.revise(anim,m);
    const end=short?first+Math.max(3,Math.floor((n-first)*.46)):n-1;
    for(const item of Object.values(anim.slots)){
      assert(item.color?.length===n,'轨道已有手工改动，未覆盖。');
      for(let i=first;i<n;i++){
        const t=Math.min(1,(i-first+1)/(end-first+1));
        const opacity=short?(1-t)**1.5:.28+.72*(1-Math.min(1,t*3));
        item.color[i].color=rgbAlpha(item.color[i].color,opacity);
      }
    }
    return anim;
  }
  async function create(api,art,ref,plan,valid){
    const {size,span}=art.placement,guide=art.guide;
    const m=guide?{tool:plan.choice,duration:plan.duration,delay:0}:plan.motion;
    const metadata={version:1,anim:'Accent',...art.placement,target:plan.target,tool:m.tool,duration:m.duration,
      hold:art.hold??(m.delay+Math.round((m.duration-m.delay)*.35)),pending:null};
    const json={skeleton:{spine:'3.8.99',fps:30,images:'textures/'},bones:[{name:'root'}],
      slots:[{name:'accent',bone:'root',attachment:'accent'}],
      skins:[{name:'default',attachments:{accent:{accent:{width:size,height:size}}}}],
      animations:{Accent:{slots:{accent:{color:[{time:0,color:'ffffff00'},{time:m.duration/30,color:'ffffff00'}]}}}},
      foartAccent:metadata};
    let pictures;
    if(guide){
      const {pictures:assets,...structure}=guide;
      Object.assign(json,structure);
      pictures=assets;
    }else pictures=[{fileName:'accent.png',dataUrl:art.texture}];
    assert(valid(),'工作区已变化。');
    await api.loadSource({skeleton:{fileName:'Accent.json',text:JSON.stringify(json)},atlas:{fileName:'',text:''},
      images:[...pictures,{fileName:'context.png',dataUrl:ref}]},
      {operation:'append',noFolderAsk:true});
    assert(valid()&&api.json()?.foartAccent?.target===plan.target,'骨骼编辑器没有载入本次素材。');
    if(!guide){
      const fx=await api.agentAction({action:'animation',operation:'add_effect',effect:m.tool,
        name:'Accent',scale:span*m.spread/51200,x:0,y:0,time:0,tone:m.tone});
      assert(fx?.phase==='applied','特效未能写入工程。');
    }
    const source=api.agentSceneSource();
    assert(valid()&&source,'未能读取新工程。');
    const next=copy(source.project.json);
    if(!guide)shape(next,m);
    next.foartAccent.fingerprint=await fingerprint(source,next);
    assert(valid()&&source.current(),'写入前工程已变化。');
    source.update(next);
    return api.agentSceneSource();
  }
  async function fingerprint(source,json){
    const textures=[];
    for(const pic of source.pictures)textures.push(pic.fileName+':'+await hash(await bytes(pic.blob)));
    return hash([json.bones,json.slots,json.skins,json.animations.Accent,textures.sort()]);
  }
  function validate(source){
    const m=source?.project.json.foartAccent;
    assert(m&&m.version===1&&number(m.duration,14,45)&&number(m.hold,2,m.duration-3)&&
      number(m.size,32,1024)&&number(m.frameHeight??m.size,32,1024)&&number(m.width,64,4096)&&number(m.height,64,4096)&&number(m.left,-512,m.width)&&
      number(m.top,-512,m.height)&&typeof m.target==='string'&&m.target.length<=40&&
      ([null,'quicker','softer'].includes(m.pending)||m.tool==='binding'&&['expand','contract'].includes(m.pending)),'请打开刚才的动效工程并选中原动作。');
    return m;
  }
  // A preview reads the same transparent files shipped to the user.
  function preview(m,peak){
    // Only validated numbers enter this standalone page. All images are local.
    return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Foart · 原位预览</title>
<style>
body{background:#12151b;color:#eee;text-align:center;font:15px system-ui;margin:12px}
img{display:block}#stage{position:relative;margin:auto;width:min(95vw,${79*m.width/m.height}vh,${m.width}px);overflow:hidden}
#fx{position:absolute;width:${100*m.size/m.width}%;left:${100*m.left/m.width}%;top:${100*m.top/m.height}%}
button{font:inherit;background:#364451;border:0;padding:7px 14px;color:#fff;border-radius:6px;margin:6px 3px;cursor:pointer}
#again{background:#f9b477;color:#161823}input{vertical-align:middle;accent-color:#f9b477}#count{font-variant-numeric:tabular-nums}
</style><div id="stage"><img width="100%" src="textures/context.png"><img id="fx"></div>
<button id="again">播放一次</button><button id="pause">暂停</button><button id="peak">看亮起时</button>
<button id="before">看原图</button><input aria-label="逐帧" id="seek" type="range" min="0" max="${m.duration-1}" value="${peak}">
<span id="count"></span>
<script>
const el=id=>document.getElementById(id),fx=el('fx'),seek=el('seek');
const frames=Array.from({length:${m.duration}},(_,i)=>{
  const img=new Image();img.src='frames/'+String(i).padStart(3,'0')+'.png';return img;
});
let timer;
function show(i){
  fx.src=frames[i].src;seek.value=i;fx.hidden=false;fx.style.visibility='visible';
  el('before').textContent='看原图';el('count').textContent=(i+1)+' / '+frames.length;
}
function stop(){clearInterval(timer)}
function peak(){stop();show(${peak})}
el('again').onclick=()=>{
  stop();let i=0;show(i);
  timer=setInterval(()=>{if(++i>=frames.length)stop();else show(i)},1000/30);
};
el('before').onclick=()=>{
  stop();
  if(fx.style.visibility==='hidden')show(+seek.value);
  else{fx.style.visibility='hidden';el('before').textContent='看动效'}
};
el('pause').onclick=stop;el('peak').onclick=peak;
seek.oninput=()=>{stop();show(+seek.value)};
peak();
</script></html>`;
  }
  // Read the native renderer once per exported frame. Convert its premultiplied
  // output to a normal-blend PNG, retaining the additive highlights.
  function frameReader(size,height=size){
    // Both asynchronous canvas encoders may wait for an idle slice on
    // every large frame while the editor is active. Keep the native PNG
    // bytes, yielding between small batches so cancellation remains usable.
    const canvas=document.createElement('canvas');canvas.width=size;canvas.height=height;
    let since=performance.now();
    const ctx=canvas.getContext('2d'),output=ctx.createImageData(size,height);
    const rgba=new Uint8Array(output.data.length);
    return async(scene,i)=>{
      const gl=scene.render(i/30).getContext('webgl');
      gl.readPixels(0,0,size,height,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      let coverage=0;
      for(let row=0;row<height;row++){
        let p=(height-1-row)*size*4;
        const end=(row+1)*size*4;
        for(let j=row*size*4;j<end;j+=4,p+=4){
          const a=Math.max(rgba[j],rgba[j+1],rgba[j+2],rgba[j+3]);
          if(a>8)coverage+=a;
          for(let k=0;k<3;k++)output.data[p+k]=a?255*rgba[j+k]/a:0;
          output.data[p+3]=a;
        }
      }
      ctx.putImageData(output,0,0);
      let frame;
      if(canvas.toDataURL){
        const encoded=canvas.toDataURL('image/png').split(',')[1];
        const raw=Uint8Array.fromBase64?Uint8Array.fromBase64(encoded):Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
        frame=new Blob([raw],{type:'image/png'});
        if(performance.now()-since>40){
          await new Promise(resolve=>setTimeout(resolve,0));
          since=performance.now();
        }
      }else frame=await new Promise(resolve=>canvas.toBlob(resolve));
      assert(frame?.size,'透明帧导出失败。');
      return {frame,coverage};
    };
  }
  async function closeup(source,m,frames,peak,read){
    const bg=source.pictures.find(x=>x.fileName==='context.png');
    if(!bg||!root.createImageBitmap)return '';
    let i=peak,prior;
    const revision=m.anim!=='Accent';
    if(revision){
      // Compare the two edits at the same time, where their opacity curves
      // diverge most. Comparing the retained opening would hide the retake.
      const a=source.project.json.animations.Accent.slots,b=source.project.json.animations[m.anim].slots;
      let max=0;
      for(let f=m.hold+1;f<m.duration;f++){
        let d=0;
        for(const name of Object.keys(a))d+=Math.abs(parseInt(a[name].color[f].color.slice(6),16)-parseInt(b[name].color[f].color.slice(6),16));
        if(d>max){max=d;i=f;}
      }
      if(!max&&m.tool==='binding'){
        const {Accent,Refined}=source.project.json.animations;
        const base=Accent.bones.release.scale;
        for(const [f,key] of Refined.bones.release.scale.entries()){
          const d=Math.abs(key.y-base[f].y);
          if(d>max){max=d;i=f;}
        }
      }
      const original=source.open('Accent');
      try{prior=(await read(original,i)).frame;}finally{original.dispose();}
    }
    const board=document.createElement('canvas');board.width=512;board.height=308;
    const ctx=board.getContext('2d');
    ctx.fillStyle='#181c23';ctx.fillRect(0,0,512,308);
    const span=Math.min(m.size,Math.ceil((m.span||m.size)*1.78)),inset=(m.size-span)/2;
    const wide=m.size>2*m.frameHeight;
    const draw=async(blob,side,isBackground=false)=>{
      const bitmap=await root.createImageBitmap(blob);
      try{
        if(m.frameHeight){
          const w=wide?512:256,h=wide?120:256;
          const scale=Math.min(w/m.size,h/m.frameHeight),dw=m.size*scale,dh=m.frameHeight*scale;
          ctx.drawImage(bitmap,isBackground?m.left:0,isBackground?m.top:0,m.size,m.frameHeight,
            (wide?0:side*256)+(w-dw)/2,(wide?side*154:0)+(h-dh)/2,dw,dh);
        }else ctx.drawImage(bitmap,inset+(isBackground?m.left:0),inset+(isBackground?m.top:0),span,span,side*256,0,256,256);
      }
      finally{bitmap.close();}
    };
    await draw(bg.blob,0,true);await draw(bg.blob,1,true);
    if(prior)await draw(prior,0);
    await draw(frames[i],1);
    ctx.fillStyle='#fff';ctx.font='25px system-ui';ctx.textAlign='center';
    ctx.fillText(revision?'改前 · '+(i+1)+' 帧':'原图',wide?256:128,wide?143:291);
    ctx.fillText((revision?'改后':'效果')+' · '+(i+1)+' 帧',wide?256:384,wide?297:291);
    return board.toDataURL();
  }
  async function deliver(source,valid,render=true){
    const m=validate(source),files=[];
    const check=()=>assert(valid()&&source.current(),'工程或选择已经变化，未导出过期版本。');
    check();
    const blob=(name,value)=>files.push({name,blob:value instanceof Blob?value:new Blob([value])});
    for(const item of source.pictures)blob('textures/'+item.fileName,item.blob);
    blob('Accent.foart',await source.bytes());
    const json=copy(source.project.json);delete json.foartAccent;
    blob('Accent.json',JSON.stringify(json));
    let comparison='';
    if(render){
      const read=frameReader(m.size,m.frameHeight),frames=[];
      const scene=source.open();
      let best=0,peak=m.hold;
      try{
        for(let i=0;i<m.duration;i++){
          check();
          const {frame,coverage}=await read(scene,i);
          if(coverage>best){peak=i;best=coverage;}
          frames.push(frame);
          blob('frames/'+String(i).padStart(3,'0')+'.png',frame);
        }
        assert(best>0,'工程输出没有可见图像。');
      }finally{scene.dispose();}
      check();
      comparison=await closeup(source,m,frames,peak,read);
      blob('preview.html',preview(m,peak));
      blob('placement.json',JSON.stringify({fps:30,frames:m.duration,width:m.width,height:m.height,left:m.left,top:m.top,
        size:m.size,frameHeight:m.frameHeight??m.size,animation:m.anim,blend:'normal',origin:'top-left'},null,2));
    }
    check();
    const file=await root.NovaFlowFoartTools.downloadFiles(files,'Foart-'+(m.pending?'Pending':m.anim));
    assert(file?.downloadInitiated&&file.downloadId&&file.bytes>0,'未收到有效的下载凭据，请检查导出权限。');
    return {...file,comparison};
  }
  function requested(message){
    return /(?:两|二|2|几|多)(?:个|套|种|条|版)(?:不同的?)?(?:构思|方案|做法|思路|方向|创意|设计)/.test(message)||
      /(?:比较|比一比|对比|择优)[^。！？]{0,10}(?:构思|方案|做法|思路|创意)/.test(message);
  }
  async function execute(kind,message,{valid,status,thumb,ask,decision}){
    const editor=host(),rt=root.__NovaFlowArtGenerate;
    if(kind==='make'){
      const ctx=rt?.captureContext?.(),refs=ctx?.references?.filter(r=>r?.dataUrl)||[];
      assert(ctx?.generationSurface==='drawing'&&ctx.state.active&&!ctx.state.running&&ctx.state.mode==='img2img'&&refs.length===1,
        '请在绘图的图生图里选一张完整场景作为参考图。');
      const ref=refs[0],url=ref.dataUrl,guard=rt.capturePromptSourceGuard(),selection=rt.selectedResult();
      assert(/^data:image\/png;base64,/.test(url),'请使用 PNG 场景，以便保留未修改区域。');
      const current=()=>valid()&&guard.isCurrent()&&rt.selectedResult()===selection&&!ctx.state.running&&
        rt.captureContext().referenceRevision===ctx.referenceRevision&&ref.dataUrl===url;
      let w,h;
      const image=await thumb(url,img=>{w=img.naturalWidth;h=img.naturalHeight;});
      assert(current()&&image&&Math.min(w,h)>=128&&Math.max(w,h)<=4096&&w*h<=8388608,'画面或参考图已变化，未提交。');
      status('已读到 '+w+' × '+h+' 像素的场景，原页面将保留。');
      const options=root.FoartMotionChoice;
      const compare=requested(message);
      assert(!compare||options?.brief&&options.parse&&options.locate&&options.build,'方案比较组件未加载，未生成或修改作品。');
      assert(editor?.ready&&root.NovaFlowFoartTools?.open&&root.NovaFlowFoartTools?.downloadFiles,
        '缺少动画编辑或导出能力，无法制作。');
      const answer=await ask(compare?options.brief(message):brief(message),image,current);
      assert(current(),'参考图已经切换，未修改。');
      let plan,art,selected;
      const p=compare?options.parse(answer):parsePlan(answer,message);
      if(p.binding||p.layers){
        decision?.(p.decision);
        status(p.decision);
        const toolsForScene=p.binding?root.FoartMaterialMotion:root.FoartSceneLayers;
        art=await toolsForScene.build(url,w,h,p);
        assert(current(),'场景已经切换，未改动。');
        plan=art.report;
      }else if(compare){
        decision?.(p.description);
        status(p.decision);
        const placement=await options.locate(url,w,h,p);
        assert(current(),'素材已变化，未制作。');
        const changedAxis=placement.axis&&placement.axis!==p.axis;
        if(changedAxis&&/只能|必须|指定|只从|仅从/.test(message)&&/上下|左右|横向|纵向|垂直|水平/.test(message))
          throw Error('指定方向没有足够留白，未更改方向。');
        art={placement,guide:options.build(p,placement)};
        const adjustment=changedAxis?'原方向靠近其他图案，已改为'+(placement.axis==='horizontal'?'左右':'上下')+'汇入。':'';
        plan=adjustment+'已完成'+p.target+'的外围引导，原图未动';
      }else{
        plan=p.target+' · '+tools[p.art.tool]+' → '+effects[p.motion.tool];
        status('改法　'+plan);
        art=await artwork(await bytes(await (await fetch(url)).blob()),w,h,p,message);
        const id='input_'+crypto.randomUUID();
        assert(current()&&rt.publishCornerRepair(id,url,art.output,p.art.tool,{id,name:ref.name,url,current}),
          '绘图目标已变化，原图未动。');
        status('材质副本已就绪，正在将局部图层送入骨骼编辑器。');
        selected=rt.selectedResult();
        assert(selected?.imageUrl===art.output,'素材选择已变化，未进入动画编辑器。');
      }
      await root.NovaFlowFoartTools.open('animation');
      const api=await editor.ready(),inEditor=()=>valid()&&editor.active()&&editor.api()===api;
      assert(inEditor()&&api?.agentSceneSource&&api.loadSource&&(art.guide||selected.imageUrl===art.output&&api.agentAction),
        '无法确认动画编辑器权限，未交付。');
      const source=await create(api,art,url,p,inEditor);
      status('已写入骨骼轨道，正在导出透明序列和实景预览。');
      const file=await deliver(source,inEditor);
      return {file,text:(art.guide?'':p.reason+'\n')+plan+'。解压打开 preview.html 看实景，在动画编辑器导入工程文件夹可继续改。'};
    }
    const source=liveSource(),m=validate(source);
    assert(m.anim==='Accent'&&source.project.json.animations.Accent&&!source.project.json.animations.Refined,'请选中未改动的原稿。');
    status('已核对工程中的 '+m.target+'，原动作 '+m.duration+' 帧。');
    assert(m.fingerprint===await fingerprint(source,source.project.json)&&source.current()&&valid(),'已认可的造型或动作有变化，未覆盖。');
    const next=copy(source.project.json);
    const defer=kind==='feedback'&&/下次|重开|先记|先存|打开再|稍后/.test(message);
    const request=message.slice(message.search(/后面|收尾|尾段|尾巴|余光|拖/));
    const extent=m.tool==='binding'&&root.FoartMaterialMotion?.request(message);
    const pending=kind==='resume'?m.pending:extent||(/快|短|干净|拖|利落/.test(request)?'quicker':/淡|弱|轻|柔和|太亮|抢|存在感/.test(request)?'softer':'');
    assert(pending,'请明确要减弱尾光还是更快收住。');
    if(defer){
      next.foartAccent.pending=pending;
      next.foartAccent.feedback=message.slice(0,260);
      source.update(next);
      status('正在保存认可版本和未完成的修改要求。');
      const file=await deliver(liveSource(),valid,false);
      return {file,text:'已保存原动作和待办，未调整画面。下次导入待办工程后，说“继续上次的修改”即可。'};
    }
    const resize=pending==='expand'||pending==='contract';
    const action=pending==='expand'?'扩大爆发范围':pending==='contract'?'收窄爆发范围':pending==='quicker'?'收短余光':'减弱尾光';
    status('按工程记录保留'+(resize?'起势、配色和收尾':'前段和材质')+'，只'+action+'。');
    next.animations.Refined=refine(next.animations.Accent,{...m,pending});
    next.foartAccent={...m,anim:'Refined',pending:null};
    source.update(next);
    const file=await deliver(liveSource(),valid);
    if(resize)return {file,text:'已保留原版、起势和收尾，只在 Refined 动作里'+action+'。已导出工程、透明序列和预览。'};
    return {file,text:'已保留原动作及开头，新动作 Refined '+(pending==='quicker'?'更早收住。':'减弱了收尾余光。')+'已导出新工程、透明序列和预览。'};
  }
  root.FoartSceneDelivery=Object.freeze({intent,parsePlan,execute,refine,requested});
})(globalThis);
