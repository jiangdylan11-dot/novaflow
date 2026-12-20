// File adapters for the existing self-hosted workflows. Never accept a
// module, endpoint, model, file path or raw graph from a model response.
(function(root){
  'use strict';
  const T=root.FoartWorkTools,B=root.FoartAnimationBatch;
  const {fields,int,num,decode,encode,canvas,first,one}=T;
  const bad=m=>{throw Error(m);};
  const ready=()=>root.NovaFlowWebRuntime?.control&&root.NovaFlowWebRuntime?.fetchTaskOutput;
  const none=p=>fields(p,[]);
  const intent=v=>typeof v==='string'&&v.trim()&&v.length<=800?B.clean(v,800):bad('需给出简明的画面要求');
  const prompt=(p,n)=>{
    if(n!==2)bad('这项操作需要两张有序的图');
    fields(p,['prompt']);return {prompt:intent(p.prompt)};
  };
  // Compare translucent mask pixels with a screen measured from the
  // untouched source. Never key a natural background or an opaque costume.
  async function maskEdges(source,output,correct){
    const engine=root.NovaFlowGreenScreenMatting;
    if(!engine?.detectScreen||!engine.decolorFrame)return;
    const src=await decode(first(source)),c=await decode(first(output));
    if(src.width!==c.width||src.height!==c.height)return;
    const raw=src.getContext('2d').getImageData(0,0,src.width,src.height);
    const screen=engine.detectScreen(raw);
    if(!screen||screen.confidence<.9||!['blue','green'].includes(screen.kind))return;
    const g=c.getContext('2d'),im=g.getImageData(0,0,c.width,c.height);
    const alpha=new Uint8ClampedArray(c.width*c.height);
    const [red,green,blue]=screen.rgb;
    let edges=0,spill=0;
    const tiles=new Map(),side=Math.min(120,c.width,c.height);
    for(let i=0,j=0;i<im.data.length;i+=4,j++){
      const a=alpha[j]=im.data[i+3];
      if(a<=25||a>=230)continue;
      edges++;
      if(Math.max(Math.abs(im.data[i]-red),Math.abs(im.data[i+1]-green),Math.abs(im.data[i+2]-blue))<=45){
        spill++;
        if(correct){
          const x=Math.floor(j%c.width/side),y=Math.floor(j/c.width/side),key=y*c.width+x;
          const t=tiles.get(key)||{x,y,count:0};
          t.count++;tiles.set(key,t);
        }
      }
    }
    if(!correct){
      output.measurement=(output.beforeSpill!=null?'修边前同口径残色 '+output.beforeSpill+' 像素。':'')+'已解码当前实际 PNG，透明度 26~229 区域 '+edges+' 像素中，与原幕布 RGB 各通道差不超过 45 的有 '+spill+' 像素。此项仅筛查幕布残色。';
      return spill>Math.max(30,edges*.03)?'半透明区域中有 '+spill+' 个像素仍接近原幕布色，边缘需要净化。':'';
    }
    const subjectMask={width:c.width,height:c.height,data:alpha};
    const clean=engine.decolorFrame(raw,alpha,{edgeDecolor:true,screen,subjectMask});
    for(let i=0;i<im.data.length;i+=4){
      if(im.data[i+3]===0||im.data[i+3]>=230)continue;
      for(let j=0;j<3;j++)im.data[i+j]=clean.data[i+j];
    }
    // Inspect the same high-spill locations in both versions. A small
    // full-image preview alone cannot resolve one-pixel outlines.
    const regions=[...tiles.values()].sort((a,b)=>b.count-a.count).slice(0,3);
    if(!regions.length)return;
    const page=canvas(regions.length*240,480),ctx=page.getContext('2d');
    ctx.fillStyle='#575655';ctx.fillRect(0,0,page.width,page.height);
    ctx.imageSmoothingEnabled=false;
    const sample=top=>regions.forEach(({x,y},i)=>ctx.drawImage(c,Math.min(x*side,c.width-side),Math.min(y*side,c.height-side),
      side,side,i*240,top,240,240));
    sample(0);
    g.putImageData(im,0,0);sample(240);
    return {...one(await encode(c),'image.png'),comparison:await encode(page),beforeSpill:spill};
  }
  function adapter({id,section='美工',input='image',output='image',usage,params=none,method,args,mask=false,matte=false,
    module='spine-split-runtime',enabled=ready,capture,validate,prepare,selection=false}){
    T.register({id,section,input,output,usage,params,ready:enabled,capture,validate,compute:true,
      ...(matte?{inspectLocal:(src,out)=>maskEdges(src,out,false),repairLocal:(src,out)=>maskEdges(src,out,true)}:{}),
      ...(selection?{
        inspectLocal:(src,out,mask)=>selectedPixels(src,out,mask,false),
        repairLocal:(src,out,mask)=>selectedPixels(src,out,mask,true)
      }:{}),
      resample:method==='buildSeeThroughSplitWorkflow',
      async run({env,job,take,params:p,inputs,config}){
        const prefix='foart_'+take.key.replace(/-/g,'');
        const prepared=prepare?await prepare(inputs,p):null;
        if(prepared?.local&&!take.creating&&!take.id){
          take.localOnly=true;
          return prepared.local;
        }
        const uploads=prepared?.files||inputs;
        const files=uploads.map((x,i)=>{
          const ext=x.files[0].name.split('.').at(-1).toLowerCase();
          if(output==='video'&&i===0){
            if(!['mp4','webm','mov'].includes(ext))bad('特效换风格需要源视频');
            return {name:prefix+'_'+i+'.'+ext,kind:'video',bytes:first(x).size};
          }
          if(!['jpg','jpeg','png','webp'].includes(ext))bad('节点输入需要静态图片');
          return {name:prefix+'_'+i+'.'+ext,kind:'image',bytes:first(x).size};
        });
        const src=output==='video'?await T.withVideo(first(inputs[0]),async(v,frame)=>{
          // Keep an in-flight request byte-for-byte compatible, including
          // legacy takes that were dispatched before source analysis existed.
          if(!take.creating&&!take.id&&!take.restyle){
            const detector=root.NovaFlowAifxShapeDetect;
            if(!detector?.analyse)bad('特效形状检测还没就绪，未套用默认形状。');
            const samples=[],n=Math.min(48,Math.max(2,Math.round(v.duration*16)));
            const probe=canvas(128,128),ctx=probe.getContext('2d',{willReadFrequently:true});
            for(let i=0;i<n;i++){
              env.check();
              const c=await frame(v.duration*i/n);
              ctx.clearRect(0,0,128,128);ctx.drawImage(c,0,0,128,128);
              samples.push(ctx.getImageData(0,0,128,128));
            }
            const shape=detector.analyse(samples);
            if(!shape?.shape||!(shape.metrics?.frames>=2))bad('没有识别出连续的特效主体，未下单。');
            take.restyle={shape:shape.shape,plainShape:shape.plainShape||shape.shape,
              lifecycle:shape.lifecycle,lifecycleClause:shape.lifecycleClause,steps:8};
          }
          return {width:v.videoWidth,height:v.videoHeight,seconds:v.duration};
        }):
          inputs.length?await decode(first(inputs[0])):null;
        if(mask){
          const alpha=await decode(first(inputs[1]));
          if(src.width!==alpha.width||src.height!==alpha.height)bad('蒙版与原图尺寸不同');
          const pixels=alpha.getContext('2d').getImageData(0,0,alpha.width,alpha.height).data;
          let white=0,black=0;
          for(let i=0;i<pixels.length;i+=4){
            if(pixels[i+3]!==255||Math.abs(pixels[i]-pixels[i+1])>3||Math.abs(pixels[i]-pixels[i+2])>3)bad('第二张必须是黑白蒙版');
            if(pixels[i]<5)black++;if(pixels[i]>250)white++;
          }
          if(!white||!black)bad('没有明确的保护区域和编辑区域');
        }
        const names=files.map(f=>f.name);
        const values=await args(names,prefix,p,take,src,config,inputs);
        const parameters=Array.isArray(values)?{__args:values}:values;
        const request={task_type:'renderer_workflow',workflow:{module,method},parameters,references:files};
        const bridge={...env,request:()=>request,
          upload:(id,name)=>env.uploadFile(id,name,first(uploads[names.indexOf(name)])),
          async query(id){
            const t=await env.query(id);
            if(!t.parameters||root.FoartAnimationHost.matchingTask([t],request)!==id)
              throw Object.assign(Error('节点回执与本次输入不符，未继续。'),{permanent:true});
            return t;
          },
          async download(task){
            const list=task.output_manifest?.files?.map(f=>f.name)||[];
            if(output==='video'){
              const blob=await env.download(task);
              return {...one(blob,blob.type==='video/webm'?'clip.webm':'clip.mp4'),size:blob.size};
            }
            if(output==='layers')return readLayers(env,task,list,prefix,src);
            const png=list.filter(f=>/\.png$/i.test(f));
            if(png.length!==1)bad('未找到唯一的原任务 PNG 输出');
            const raw=await env.fetchOutput(task,png[0]);
            const blob=prepared?await prepared.finish(raw):raw;
            return {...one(blob,'image.png'),size:blob.size};
          }};
        const result=await B.render(bridge,job,null,take);
        if(!result)bad(take.error||'节点处理失败');
        return result;
      }});
  }
  // Resolve the panel's active local route at approval time. No raw workflow,
  // model name, sampling preset or provider from the plan may select a payer.
  function drawingRoute(count,ui){
    const state=root.__NovaFlowArtGenerate?.state,mode=count?'img2img':'txt2img';
    if(!state||state.provider!=='local'||state.nsfw||state.nsfwLoraEnabled||state.loras?.length)return;
    const cap=root.NovaFlowArtGenerateModels?.capabilityFor?.(state.provider,mode,state);
    if(cap?.engine!=='qwen-2.1'||count>cap.referenceLimit||ui&&!root.NovaFlowUiDesignGenerateWorkflow)return;
    return {label:'本地 Qwen 2.1 '+mode,mode,engine:cap.engine,variant:state.localQwen21Variant||'turbo',
      strength:state.localEditStrength==='enhanced'?'enhanced':'faithful',
      seed:state.randomSeed===false&&Number.isSafeInteger(state.seed)&&state.seed>=0?state.seed:null};
  }
  for(const ui of [false,true]){
    adapter({id:ui?'ui_design':'art_draw',section:ui?'UI设计':'绘图',input:'image*',
      module:'novaflow-brand-runtime',method:'buildArtGenerateRunWorkflow',
      enabled:()=>ready()&&drawingRoute(0,ui),capture:n=>drawingRoute(n,ui)||bad('本地绘图参考数量或模型不匹配'),
      usage:(ui?'本地UI画面设计':'本地绘图/改图')+'，无参考传[]。{prompt:完整要求,width,height:256~2048的16倍数'+(ui?',preserveLayout:布尔':'')+'}',
      params(p,n){
        fields(p,ui?['prompt','width','height','preserveLayout']:['prompt','width','height']);
        if(p.width%16||p.height%16)bad('尺寸需为16的倍数');
        if(ui&&(typeof p.preserveLayout!=='boolean'||!n&&p.preserveLayout))bad('保留布局需要参考图');
        return {prompt:intent(p.prompt),width:int(p.width,256,2048),height:int(p.height,256,2048),...(ui?{preserveLayout:p.preserveLayout}:{})};
      },
      async args(names,prefix,p,take,src,config,inputs){
        if(!config||!take.creating&&!take.id&&JSON.stringify(config)!==JSON.stringify(drawingRoute(names.length,ui)))
          bad('绘图选项与确认清单不同，请恢复后继续。');
        const sizes=[];
        for(const [i,input] of inputs.entries()){
          const {width,height}=i?await decode(first(input)):src;sizes.push({width,height});
        }
        const {mode,engine}=config;
        const state={provider:'local',mode,width:p.width,height:p.height,seed:config.seed??take.seed,randomSeed:false,
          localQwen21Variant:config.variant,localEditStrength:config.strength,
          ...(ui?{localUiEngine:engine,uiRunIntent:p.preserveLayout?'iteration':'redesign',uiPreserveLayout:p.preserveLayout,
            uiLayoutMode:p.preserveLayout?'preserve':names.length?'reflow':'create'}:{localDrawEngine:engine})};
        return ['local',mode,names,prefix,p.prompt,'',prefix,sizes,state,null,ui?{taskProfile:'ui-design'}:{}];
      }});
  }
  adapter({id:'effect_restyle',section:'特效',input:'video|image+',output:'video',
    module:'NovaFlowAifxRestyleWorkflow',method:'buildWorkflow',
    enabled:()=>ready()&&root.NovaFlowAifxRestyleWorkflow?.buildWorkflow,
    usage:'AI特效变换材质。首份特效短片，可附参考图。{prompt:英文材质描述,silhouette?:英文形状,strength?:0~100整数,tint?:#RRGGBB目标色,lockMotion?:布尔}。严格保留轮廓和时序时可用lockMotion把原片作为运动参考（仅单视频）并用低强度。高强度更换材质。形状看不清则省略。',
    validate(ids,seen){
      if(seen.get(ids[0]).kind!=='video'||ids.slice(1).some(id=>seen.get(id).kind!=='image')||
        ids.length>1+root.NovaFlowAifxRestyleWorkflow.MAX_REFERENCE_IMAGES)bad('需要一份特效短片，后跟可选风格参考图');
    },
    params(p,n){
      fields(p,['prompt','strength','tint','silhouette','lockMotion']);
      const result={prompt:intent(p.prompt)};
      if(p.lockMotion!==undefined){
        if(typeof p.lockMotion!=='boolean'||p.lockMotion&&n!==1)bad('运动参考模式只接受单个原视频');
        if(p.lockMotion)result.lockMotion=true;
      }
      if(p.silhouette!==undefined){
        const shape=intent(p.silhouette);
        if(shape.length>300||!/[a-z]/i.test(shape))bad('需要简短的英文形状描述');
        result.silhouette=shape;
      }
      if(p.strength!==undefined)result.strength=int(p.strength,0,100);
      if(p.tint!==undefined){
        if(typeof p.tint!=='string'||!/^#[0-9a-f]{6}$/i.test(p.tint))bad('特效目标色需要 #RRGGBB');
        result.tint=p.tint.toLowerCase();
      }
      return result;
    },
    args:([sourceVideo,...referenceImages],prefix,p,take,src)=>({sourceVideo,referenceImages,
      width:src.width,height:src.height,durationSec:num(src.seconds,.1,30),seed:take.seed,
      filenamePrefix:prefix,supplement:p.prompt,...take.restyle,
      ...(p.lockMotion?{motionReference:sourceVideo,prompt:[
        'summary: [video editing] The target video is an edited version of <Video 1>. Only the surface material of the visible effect changes.',
        'retention_analysis: <Video 1>: motion_transfer - keep the exact silhouette, timing, trajectory, placement, extent, framing and background of every source frame.',
        'detailed_description: <Video 1> supplies the moving effect. Preserve its boundaries throughout. '+p.prompt,
        'overall_soundscape: Silent.'
      ].join('\n\n')}:{}),
      ...(p.silhouette?{shape:p.silhouette,plainShape:p.silhouette}:{}),
      ...(p.strength!==undefined?{strength:p.strength}:{}),...(p.tint?{tint:p.tint}:{})})});

  // A completion may invent pixels hidden from view. It must not discard
  // visible, selected pixels in the process. Work in original coordinates.
  async function selectedPixels(source,output,selection,fix){
    if(!selection)bad('没有已确认的选区');
    const mask=await decode(first(selection)),out=await decode(first(output)),{width,height}=mask;
    if(out.width!==width||out.height!==height)bad('补全结果与选区不在同一画布');
    const gate=mask.getContext('2d').getImageData(0,0,width,height).data;
    const g=out.getContext('2d'),pixels=g.getImageData(0,0,width,height);
    let selected=0,missing=0;
    for(let i=0;i<gate.length;i+=4){
      if(gate[i]<128)continue;
      selected++;
      if(pixels.data[i+3]<128)missing++;
    }
    if(!fix){
      output.measurement='在原坐标核对选区，'+selected+' 个已选像素中 '+missing+' 个的输出透明度低于一半。仅检查覆盖，另需核对内容。';
      return missing>Math.max(8,selected*.01)?'补全时丢失选中内容。'+output.measurement:'';
    }
    const original=await decode(first(source));
    if(original.width!==width||original.height!==height)bad('原图与选区尺寸不符');
    const src=original.getContext('2d').getImageData(0,0,width,height);
    // Only the alpha of a user-supplied matte is a selection. Never copy
    // colours from a guide. Keep generated content in occluded regions.
    const matte=selection.coverage?await decode(selection.coverage):mask;
    const alpha=matte.getContext('2d').getImageData(0,0,width,height).data;
    const idx=selection.coverage?3:0;
    for(let i=0;i<gate.length;i+=4){
      const coverage=alpha[i+idx];
      if(coverage<=8){
        if(pixels.data[i+3]<=8)pixels.data[i+3]=0;
        continue;
      }
      pixels.data[i]=src.data[i];pixels.data[i+1]=src.data[i+1];pixels.data[i+2]=src.data[i+2];
      pixels.data[i+3]=Math.min(coverage,src.data[i+3]);
    }
    g.putImageData(pixels,0,0);
    const restored=one(await encode(out),'image.png');
    return await maskEdges(source,restored,true)||restored;
  }
  T.register({id:'alpha_mask',section:'抠图',input:'image',output:'image',
    usage:'透明图转原尺寸黑白蒙版（白为主体，黑为保护），可供局部编辑或对象分离 {}',params:none,
    async run({inputs:[source]}){
      const mask=await decode(first(source)),ctx=mask.getContext('2d'),im=ctx.getImageData(0,0,mask.width,mask.height);
      let visible=0;
      for(let i=0;i<im.data.length;i+=4){
        const inside=im.data[i+3]>=128;
        if(inside)visible++;
        im.data[i]=im.data[i+1]=im.data[i+2]=inside?255:0;
        im.data[i+3]=255;
      }
      if(!visible||visible===mask.width*mask.height)bad('透明通道没有明确的前景和背景');
      ctx.putImageData(im,0,0);
      return {...one(await encode(mask),'mask.png'),coverage:first(source)};
    }});
  // Only sample a flat plate if all four corners agree and most of the
  // frame is exactly that colour. Never extend an existing user mask.
  function flatPlate(source){
    const {width,height}=source,pixels=source.getContext('2d').getImageData(0,0,width,height);
    const a=pixels.data,total=width*height;
    if(a[3]!==255)return;
    const matches=i=>a[i]===a[0]&&a[i+1]===a[1]&&a[i+2]===a[2]&&a[i+3]===255;
    if(![width-1,total-width,total-1].every(p=>matches(p*4)))return;
    const changed=new Uint8Array(total);
    let n=0;
    for(let p=0;p<total;p++)if(!matches(p*4)){changed[p]=1;n++;}
    if(n<16||n>total*.6)return;
    return {changed,n,pixels};
  }
  T.register({id:'flat_mask',section:'抠图',input:'image',output:'image',
    usage:'仅纯色底，按四角原色提取所有差异（含投影）为白选黑保蒙版。不得替换限定选区 {}',params:none,
    async run({inputs:[input]}){
      const c=await decode(first(input)),plate=flatPlate(c);
      if(!plate)bad('原图没有可核对的单色背景，请提供选区');
      const {pixels,changed}=plate;
      for(let i=0;i<changed.length;i++){
        const j=i*4,v=changed[i]?255:0;
        pixels.data[j]=pixels.data[j+1]=pixels.data[j+2]=v;pixels.data[j+3]=255;
      }
      c.getContext('2d').putImageData(pixels,0,0);
      return one(await encode(c),'selection.png');
    }});
  async function restoreFlat(source,gate){
    const plate=flatPlate(source);
    if(!plate)return;
    const {changed,pixels}=plate,rgba=pixels.data;
    let inside=0,outside=0;
    for(let i=0;i<changed.length;i++){
      if(!changed[i])continue;
      if(gate[i*4]!==255){outside++;continue;}
      inside++;
      for(let j=0;j<4;j++)rgba[i*4+j]=rgba[j];
    }
    // A colourful scene or other unselected objects need the native tool.
    if(!inside||outside>plate.n*.025)return;
    source.getContext('2d').putImageData(pixels,0,0);
    const out=one(await encode(source),'image.png');
    out.measurement='四角与背景同色。按原色恢复蒙版内 '+inside+' 个像素，选区外保持原样。';
    if(outside){
      out.measurement+='选区外还有 '+outside+' 个像素不等于底色。若要求纯色无残留，请检查保留范围。';
      out.constraint='选区外还有 '+outside+' 个非底色像素，已原样保护。如需整张纯色，请提供包括残留区域的蒙版，或明确是否允许扩大选区。';
    }
    return out;
  }
  // These two stages are independent jobs. An order can request only the
  // repaired plate, only a completed object, or both with one shared mask.
  for(const stage of ['object','background']){
    adapter({id:stage==='object'?'object_complete':'background_restore',input:'image,image',
      selection:stage==='object',method:'buildGenerativeSplitWorkflow',enabled:()=>ready()&&root.NovaFlowGenerativeSplitWorkflow?.prepareFrame,
      usage:(stage==='object'?'分离并补全遮挡对象':'移除对象补全底图')+'，原图与原尺寸白选黑保蒙版 {subject:对象名称,prompt:要求'+(stage==='background'?',flat:目标纯色底时true，优先本机复原':'')+'}',
      params(p){
        fields(p,stage==='object'?['subject','prompt']:['subject','prompt','flat']);
        if(p.flat!==undefined&&typeof p.flat!=='boolean')bad('是否为纯色应为布尔值');
        return {subject:intent(p.subject),prompt:intent(p.prompt),...(stage==='background'?{flat:p.flat===true}:{})};
      },
      args:([imageName,guideName],outputPrefix,p,take)=>[{},{
        taskProfile:'generative-split',stage,imageName,guideName,objectName:p.subject,prompt:p.prompt,seed:take.seed,outputPrefix
      }],
      async prepare([original,selection],params){
        const source=await decode(first(original)),mask=await decode(first(selection));
        const {width,height}=source;
        if(width!==mask.width||height!==mask.height)bad('对象蒙版尺寸必须与原图相同');
        const {data}=mask.getContext('2d').getImageData(0,0,width,height);
        let minX=width,minY=height,maxX=-1,maxY=-1,count=0;
        for(let i=0;i<data.length;i+=4){
          const v=data[i];
          if(data[i+3]!==255||Math.abs(data[i+1]-v)>3||Math.abs(data[i+2]-v)>3)bad('需要白选黑保的灰度蒙版');
          if(v<=8)continue;
          const x=i/4%width,y=Math.floor(i/4/width);
          minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);count++;
        }
        if(count===width*height)bad('整张图被选中，没有保护区域');
        if(stage==='background'&&params.flat){
          const local=await restoreFlat(source,data);
          if(local)return {local};
        }
        const a=root.NovaFlowGenerativeSplitWorkflow;
        const frame=a.planFrame(width,height,{minX,minY,width:maxX-minX+1,height:maxY-minY+1,count});
        const prepared=a.prepareFrame(source,mask,frame);
        const files=await Promise.all([prepared.imageDataUrl,prepared.guideDataUrl].map(async(url,i)=>{
          if(!url.startsWith('data:image/png;base64,'))bad('对象分离未生成有效参考图');
          return one(await (await root.fetch(url)).blob(),i?'guide.png':'source.png');
        }));
        return {files,async finish(raw){
          const generated=await decode(raw);
          const result=stage==='object'?a.composeObject(source,generated,frame,mask).canvas:a.composeBackground(source,generated,frame,mask);
          T.checkImage(result);return encode(result);
        }};
      }});
  }

  const simple=([name],prefix)=>['',name,prefix,null];
  adapter({id:'subject_matte',matte:true,section:'抠图',usage:'节点智能去背景，主体透明PNG {}',method:'defaultRmbgWorkflow',args:simple});
  adapter({id:'point_matte',matte:true,section:'抠图',method:'samPointWorkflowFromPrompts',
    usage:'SAM从多主体场景抠出指定对象。{points:[[x百分比,y百分比,保留1或排除0],...]} 至少一个保留点',
    params(p){
      fields(p,['points']);
      if(!Array.isArray(p.points)||p.points.length>60||!p.points.some(v=>v?.[2]===1))bad('需要 1 到 60 个提示点，至少一个在目标内');
      return {points:p.points.map(([x,y,label])=>[num(x,0,100),num(y,0,100),int(label,0,1)])};
    },
    args:([name],prefix,p,_,src)=>[null,name,prefix,{
      points:p.points.map(([x,y])=>[Math.round((src.width-1)*x/100),Math.round((src.height-1)*y/100)]),
      labels:p.points.map(v=>v[2])},{}]});
  adapter({id:'effect_extract',section:'特效',usage:'从图片分离已有特效为黑底图 {}',method:'buildEffectExtractQwenWorkflow',args:simple});
  adapter({id:'effect_remove',section:'特效',usage:'去掉原图特效，保留主体 {}',method:'buildEffectDeeffectQwenWorkflow',args:simple});
  adapter({id:'art_upscale',method:'buildSeedVr2ImageUpscaleWorkflow',usage:'SeedVR2放大 {resolution:目标短边像素512~4096，长边上限4096}',
    params(p){fields(p,['resolution']);return {resolution:int(p.resolution,512,4096)};},
    args:([name],prefix,p)=>[null,name,prefix,{...p,maxResolution:4096}]});
  adapter({id:'art_extend',method:'buildQwenImageOutpaintWorkflow',usage:'向外扩图并补背景 {left,top,right,bottom:四边新增像素0~2048,prompt:补画要求}',
    params(p){
      const sides=['left','top','right','bottom'];
      fields(p,[...sides,'prompt']);
      if(!sides.some(k=>p[k]>0))bad('没有新增画布');
      return {...Object.fromEntries(sides.map(k=>[k,int(p[k],0,2048)])),prompt:intent(p.prompt)};
    },
    args:([name],prefix,{prompt,...pad},_,src)=>{
      const safeSize={width:src.width+pad.left+pad.right,height:src.height+pad.top+pad.bottom};
      if(safeSize.width*safeSize.height>16777216)bad('扩图后画布过大');
      return [null,name,prefix,pad,{prompt,safeSize}];
    }});
  adapter({id:'art_viewpoint',method:'buildImageAngleAdjustWorkflow',usage:'重绘拍摄视角 {horizontalAngle:0~359,verticalAngle:-60~90,zoom:1~8}',
    params(p){fields(p,['horizontalAngle','verticalAngle','zoom']);return {horizontalAngle:int(p.horizontalAngle,0,359),verticalAngle:int(p.verticalAngle,-60,90),zoom:num(p.zoom,1,8)};},
    args:([name],_,p)=>[null,name,p]});
  adapter({id:'art_transfer',input:'image+',method:'buildObjectTransferQwen21Workflow',usage:'将第二张参考主体迁移到第一张摆放图 {prompt:描述}',
    params:prompt,args:([placementName,referenceName],prefix,p)=>[null,{placementName,referenceName},prefix,null,p.prompt,{}]});
  for(const [id,method,operation] of [['art_inpaint','defaultQwenInpaintWorkflow','局部重绘'],['art_erase','defaultRemovalInpaintWorkflow','移除物体']]){
    adapter({id,method,mask:true,input:'image+',usage:operation+'，第一张原图第二张同尺寸黑白蒙版（白改黑保留） {prompt:要求}',params:prompt,
      args:([image,mask],prefix,p,take)=>['',image,mask,prefix,p.prompt,{seed:take.seed,inpaintMode:'edit'}]});
  }
  adapter({id:'art_split',method:'buildSeeThroughSplitWorkflow',output:'layers',usage:'单角色分层拆图，透明零件、层序坐标和回拼稿，不承诺关节绑定 {}',
    args:([name],prefix,p,take)=>['',name,{prefix,seed:take.seed,resolution:1024,steps:30,useLama:true,headLayer:false}]});

  // Normalize the worker's cropped layers into the original canvas coordinate
  // system, preserving depth order. Use our own filenames in the warehouse.
  async function readLayers(env,task,list,prefix,src){
    const metadata=list.filter(n=>n.startsWith(prefix)&&n.endsWith('_layers.json'));
    if(metadata.length!==1)bad('未找到本次拆图的图层清单');
    const doc=JSON.parse(await (await env.fetchOutput(task,metadata[0])).text());
    const scale=Math.min(int(doc.width,1,16384)/src.width,int(doc.height,1,16384)/src.height);
    const x0=(doc.width-scale*src.width)/2,y0=(doc.height-scale*src.height)/2;
    const composite=canvas(src.width,src.height),g=composite.getContext('2d');
    const files=[],layers=[],seen=new Set();
    if(!Array.isArray(doc.layers)||!doc.layers.length)bad('拆图没有图层');
    for(const layer of doc.layers){
      env.check();
      const n=layer.filename;
      if(!list.includes(n)||seen.has(n)||!n.startsWith(prefix)||!n.endsWith('.png'))bad('拆图文件重名、缺失或归属不明');
      seen.add(n);
      const im=await decode(await env.fetchOutput(task,n));
      const name='part_'+B.seq(layers.length+1)+'.png';
      const left=int(layer.left??0,-16384,16384),top=int(layer.top??0,-16384,16384);
      const x=Math.round((left-x0)/scale),y=Math.round((top-y0)/scale);
      const width=Math.max(1,Math.round(im.width/scale)),height=Math.max(1,Math.round(im.height/scale));
      if(x>=src.width||y>=src.height||x+width<=0||y+height<=0)bad('图层超出原画范围');
      g.drawImage(im,x,y,width,height);
      files.push({name,blob:await encode(im)});
      layers.push({name,tag:B.clean(layer.name,100),x,y,width,height});
    }
    T.checkImage(composite);
    const preview=await encode(composite);
    const layout={width:src.width,height:src.height,layers};
    files.push({name:'layers.json',blob:new root.Blob([JSON.stringify(layout)],{type:'application/json'})},{name:'composite.png',blob:preview});
    return {size:files.reduce((n,f)=>n+f.blob.size,0),files,preview,layout,
      detail:'按真实层序与偏移回拼的静态预览。未展示被覆盖部分，无法据此评价隐藏区域。图层 '+layers.map(l=>l.tag).join('、')};
  }
  T.register({id:'layer_image',section:'美工',input:'layers',output:'image',ready,
    usage:'提取实际拆分零件 {tag:唯一英文部件名}，不确定时仅交付拆图。{}导出全部回拼图',
    params(p){fields(p,['tag']);return p.tag?{tag:intent(p.tag)}:{};},
    async run({inputs:[bundle],params:p}){
      if(!p.tag)return one(bundle.preview,'composite.png');
      const match=bundle.layout.layers.filter(l=>l.tag.toLowerCase()===p.tag.toLowerCase());
      if(match.length!==1)bad('没有同名唯一拆件，未猜测 '+p.tag);
      const layer=match[0],c=canvas(layer.width,layer.height);
      c.getContext('2d').drawImage(await decode(bundle.files.find(f=>f.name===layer.name).blob),0,0,c.width,c.height);
      return one(await encode(c),'part.png');
    }});
})(typeof window==='undefined'?globalThis:window);
