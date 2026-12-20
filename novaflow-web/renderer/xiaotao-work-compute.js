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
  function adapter({id,section='美工',input='image',output='image',usage,params=none,method,args,mask=false}){
    T.register({id,section,input,output,usage,params,ready,compute:true,resample:method==='buildSeeThroughSplitWorkflow',
      async run({env,job,take,params:p,inputs}){
        const prefix='foart_'+take.key.replace(/-/g,'');
        const files=inputs.map((x,i)=>{
          const ext=x.files[0].name.split('.').at(-1).toLowerCase();
          if(!['jpg','jpeg','png','webp'].includes(ext))bad('节点输入需要静态图片');
          return {name:prefix+'_'+i+'.'+ext,kind:'image',bytes:first(x).size};
        });
        const src=await decode(first(inputs[0]));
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
        const parameters={__args:args(names,prefix,p,take,src)};
        const request={task_type:'renderer_workflow',workflow:{module:'spine-split-runtime',method},parameters,references:files};
        const bridge={...env,request:()=>request,
          upload:(id,name)=>env.uploadFile(id,name,first(inputs[names.indexOf(name)])),
          async query(id){
            const t=await env.query(id);
            if(!t.parameters?.__args||root.FoartAnimationHost.matchingTask([t],request)!==id)
              throw Object.assign(Error('节点回执与本次输入不符，未继续。'),{permanent:true});
            return t;
          },
          async download(task){
            const list=task.output_manifest?.files?.map(f=>f.name)||[];
            if(output==='layers')return readLayers(env,task,list,prefix,src);
            const png=list.filter(f=>/\.png$/i.test(f));
            if(png.length!==1)bad('未找到唯一的原任务 PNG 输出');
            const blob=await env.fetchOutput(task,png[0]);
            return {...one(blob,'image.png'),size:blob.size};
          }};
        const result=await B.render(bridge,job,null,take);
        if(!result)bad(take.error||'节点处理失败');
        return result;
      }});
  }
  const simple=([name],prefix)=>['',name,prefix,null];
  adapter({id:'subject_matte',section:'抠图',usage:'节点智能去背景，主体透明PNG {}',method:'defaultRmbgWorkflow',args:simple});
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
