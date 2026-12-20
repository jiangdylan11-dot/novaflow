// Browser-owned batch state. Account-scoped web locks serialize the control
// request and its journal across tabs. Videos are staged separately from the
// manifest, so persisting progress never clones the entire batch of movies.
(function(root){
  'use strict';
  const pause=message=>Object.assign(Error(message),{pause:true,permanent:true});
  const uuid=()=>root.crypto.randomUUID();
  const seed=()=>root.crypto.getRandomValues(new Uint32Array(1))[0];
  // The marker is scoped to one tab. It contains no account, file or prompt
  // data. Only a running order in that account's locked journal can match it.
  const resumeKey='foart.work.running.v1';
  let leaving=false;
  root.addEventListener?.('pagehide',()=>{leaving=true;});
  root.addEventListener?.('pageshow',()=>{leaving=false;});
  function marker(){
    try{return root.sessionStorage?.getItem(resumeKey)||'';}catch{return '';}
  }
  function forget(token){
    try{if(token&&marker()===token)root.sessionStorage.removeItem(resumeKey);}catch{}
  }
  function watchReload(ready,resume){
    const token=marker();
    if(!token||root.performance?.getEntriesByType?.('navigation')?.[0]?.type!=='reload')return;
    let polls=0;
    const poll=()=>{
      if(leaving||marker()!==token)return;
      const status=ready();
      if(status==='stop')return;
      // An offline minute must not consume the startup budget before
      // authentication and the node have had a chance to reconnect.
      if(root.navigator.onLine===false){root.addEventListener('online',poll,{once:true});return;}
      if(!status){if(++polls<120)root.setTimeout(poll,500);return;}
      void resume(token);
    };
    root.setTimeout(poll,500);
  }
  function openStore(){
    return new Promise((resolve,reject)=>{
      const request=root.indexedDB.open('foart-animation-batches',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('orders');
      request.onblocked=request.onerror=()=>reject(pause('无法打开本机进度，未提交动画。'));
      request.onsuccess=()=>resolve(request.result);
    });
  }
  function records(db,owner){
    const tx=(mode,work)=>new Promise((resolve,reject)=>{
      const transaction=db.transaction('orders',mode);
      transaction.onabort=()=>reject(pause('本机进度保存失败，请检查浏览器剩余空间后继续。'));
      transaction.oncomplete=()=>resolve(result?.result);
      let result;
      try{result=work(transaction.objectStore('orders'));}catch(e){transaction.abort();reject(e);}
    });
    const get=key=>tx('readonly',s=>s.get(key));
    const save=job=>tx('readwrite',s=>s.put(job,owner));
    const key=(job,file)=>owner+'/'+job.id+'/'+file;
    return {
      read:()=>get(owner),save,remove:()=>tx('readwrite',s=>s.delete(owner)),
      init:(job,files)=>tx('readwrite',s=>{
        files.forEach((file,i)=>s.put(file,key(job,i)));
        s.put(job,owner);
      }),
      image:(job,i)=>get(key(job,i)),
      saveBlob:(job,take,blob)=>tx('readwrite',s=>s.put(blob,key(job,take.key))),
      loadBlob:(job,take)=>get(key(job,take.key)),
      dropBlob:(job,take)=>tx('readwrite',s=>s.delete(key(job,take.key))),
      cleanup:job=>tx('readwrite',s=>{
        job.sources.forEach((_,i)=>s.delete(key(job,i)));
        for(const r of job.rows)for(const t of r.takes)s.delete(key(job,t.key));
        if(job.phase==='finished'){
          // Retain a receipt, not the source files, vision responses or a directory handle.
          if(job.kind==='work'){
            s.put({kind:job.kind,id:job.id,phase:job.phase,receipt:job.receipt},owner);
            return;
          }
          const sources=job.sources.map(({name})=>({name}));
          const rows=job.rows.map(row=>({...row,takes:row.takes.map(({review,...take})=>take)}));
          s.put({...job,doc:'',brief:'',edited:'',directory:null,sources,rows},owner);
        }
      })
    };
  }
  async function documentText(item){
    let content='';
    if(/\.docx$/i.test(item.name)){
      if(!root.FoartDocx)throw Error('Word 读取模块没有加载。');
      const doc=await root.FoartDocx.read(item.file,{limit:12001});
      content=doc.text;
    }else{
      try{content=new TextDecoder('utf-8',{fatal:true}).decode(await item.file.arrayBuffer());}
      catch{throw Error(item.name+' 需要 UTF-8 文本。');}
    }
    if(!content.trim()||content.includes('\0'))throw Error(item.name+' 没有可读取的正文，请检查文字和表格。');
    return content.trim();
  }
  function settings(){
    const w=root.NovaFlowAiSequenceMiniMaxH3Workflow;
    if(!w?.getProfileSettings)throw Error('H3 视频组件没有就绪。');
    const profile=w.assertProfileActive(w.getSelectedProfile());
    const v=w.getProfileSettings(profile);
    return {profile,durationSeconds:v.durationSeconds,fps:v.fps,steps:v.steps,acceleration:v.acceleration,
      ...(v.resolutionMode==='custom'?{width:v.width,height:v.height}:{aspectRatio:v.aspectRatio,megapixels:v.megapixels})};
  }
  function makeRequest(job,row,take) {
    const source=job.sources[row.source],ext=source.name.split('.').at(-1).toLowerCase();
    if(!['png','webp','jpg','jpeg'].includes(ext))throw Error('不支持的原图格式。');
    const names=(row.loop?['start','end']:['start']).map(k=>'anim-'+take.key+'-'+k+'.'+ext);
    const {pass,...profile}=job.settings;
    const motion=take.motion;
    const prompt='Animate the exact subject in the input image. Preserve identity, outfit, proportions, colors and props. '+motion+
      (row.loop?' Complete one seamless loop, returning to the original pose and framing.':'');
    return {task_type:'renderer_workflow',workflow:{module:'NovaFlowAiSequenceMiniMaxH3Workflow',method:'buildWorkflow'},
      parameters:{...profile,prompt,mode:row.loop?'fl2v':'i2v',durationSeconds:row.seconds,images:names,seed:take.seed,outputPrefix:'video/Video',loras:[]},
      references:names.map(name=>({name,kind:'image',bytes:source.size}))};
  }
  // A timeout may have swallowed a successful POST. The unique filenames are
  // generated before that POST and echoed in the owner's task list.
  function matchingTask(tasks,request){
    const p=request.parameters;
    if(p.sourceVideo){
      const matches=tasks.filter(t=>t.task_type==='renderer_workflow'&&t.model_id==='minimax-h3'&&
        (!t.workflow||t.workflow.module===request.workflow.module&&t.workflow.method===request.workflow.method)&&
        sameArgs(t.parameters,p));
      return matches.length===1?matches[0].id:null;
    }
    if(p.__args){
      const matches=tasks.filter(t=>t.task_type==='renderer_workflow'&&
        (!t.workflow||t.workflow.module===request.workflow.module&&t.workflow.method===request.workflow.method)&&
        sameArgs(t.parameters?.__args,p.__args));
      return matches.length===1?matches[0].id:null;
    }
    const matches=tasks.filter(t=>t.task_type==='renderer_workflow'&&t.model_id==='minimax-h3'&&
      t.parameters?.seed===p.seed&&t.parameters.profile===p.profile&&t.parameters.mode===p.mode&&
      JSON.stringify(t.parameters.images)===JSON.stringify(p.images));
    return matches.length===1?matches[0].id:null;
  }
  // Some control-plane stores reorder JSON object keys.
  function sameArgs(a,b){
    if(a===b)return true;
    if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
    return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&sameArgs(a[k],b[k]));
  }
  function environment(host,ticket,binding,store) {
    const runtime=root.NovaFlowWebRuntime,warehouse=root.NovaFlowWebWarehouse,model=host.model();
    const mode=runtime?.computeMode,node=runtime?.computeNode?.id||'';
    function current(){
      return binding.current()&&!host.retired()&&host.model()===model&&root.NovaFlowWebRuntime===runtime&&
        runtime?.computeMode===mode&&(runtime?.computeNode?.id||'')===node;
    }
    const check=()=>{
      if(ticket.paused)throw pause('批量制作已暂停。');
      if(!current())throw pause('账号、模型或算力节点已变化，批量任务已暂停。');
    };
    const save=async job=>{
      if(!binding.current())throw pause('账号已变化，未继续。');
      await store.save(job);
    };
    const thumbCache=new Map();
    async function thumb(job,i){
      if(!thumbCache.has(i)){
        const file=await store.image(job,i);check();
        if(!file)throw pause('原图没有保存在本机，未重新提交。');
        thumbCache.set(i,await host.thumb(file));
      }
      return thumbCache.get(i);
    }
    return {
      ...store,check,save,model,uuid,seed,document:documentText,settings,thumb,preview:host.thumb,progress:host.progress,
      async online(){
        if(root.navigator?.onLine!==false)return;
        host.progress('网络已断开，进度已保留，联网后会核对原任务。');
        while(root.navigator.onLine===false){
          check();await new Promise(resolve=>root.setTimeout(resolve,750));
        }
        check();host.progress('网络已恢复，正在核对本批进度…');
      },
      async arm(job){
        check();
        const token=job.resumeToken=uuid();
        await save(job);check();
        try{root.sessionStorage?.setItem(resumeKey,token);}catch{/* manual resume still works */}
        ticket.disarm=()=>{if(!leaving)forget(token);};
      },
      duration:(seconds,fps)=>root.NovaFlowAiSequenceMiniMaxH3Workflow.normalizeDuration({seconds,fps}).actualDuration,
      say:text=>{if(current())host.say(text);},
      wait:ms=>new Promise(resolve=>root.setTimeout(resolve,ms)),
      ask:(id,text,images)=>{check();return host.ask(id,text,images,()=>current()&&!ticket.paused);},
      async bind(job){
        check();
        const compute=job.kind!=='work'||job.rows.some(r=>r.compute);
        if(compute&&(!runtime?.control||!runtime?.putTaskInput||!runtime?.fetchTaskOutput))throw pause('请在 FOART 官网连接算力节点。');
        const directory=await warehouse?.captureFolder?.();
        if(!directory)throw pause('请到仓库连接文件夹或恢复授权，再回复「开始制作」。');
        if(job.directory&&!await job.directory.isSameEntry(directory))throw pause('仓库目录已改变，请重新连接这批原来的目录。');
        if(job.compute&&(job.compute.mode!==mode||job.compute.node!==node))throw pause('请切回本批原先的算力节点再继续。');
        if(job.settings.profile&&settings().profile!==job.settings.profile)throw pause('请切回清单中的 H3 版本，没有自动切换。');
        job.directory=directory;if(compute)job.compute={mode,node};check();
      },
      async write(job,path,name,blob){
        check();
        const result=await warehouse.saveFolder({path,files:[{name,bytes:blob}],expectedDirectory:job.directory,
          preserveExisting:job.kind==='work'&&path.length>1});
        if(result?.reason==='conflict')throw pause('同名文件内容不同，保留已有文件，请核对 '+path.join('/')+'/'+name+'。');
        if(!result?.ok){
          if(result?.reason==='error')throw Object.assign(Error(result.error||'仓库写入失败'),{pause:true});
          throw pause('仓库授权或文件夹已变化，请恢复原目录后回复「'+(job.kind==='work'?'继续批量制作':'继续批量动画')+'」。');
        }
      },
      request:makeRequest,
      async preflight(request){
        const workflow=request.workflow;
        if(mode!=='shared'||!workflow?.module)return;
        check();
        const cap=await runtime.control('GET','/api/web/capabilities?workMethod='+encodeURIComponent(workflow.method)+
          '&workModule='+encodeURIComponent(workflow.module));
        check();
        if(cap.workMethod===workflow.method&&cap.available_workers===0)
          throw Object.assign(Error('当前没有支持这项处理的在线算力，保留进度，尚未下单。'),{recoverable:true});
      },
      async locate(request){
        check();
        const result=await runtime.control('GET','/api/web/tasks?limit=100');
        check();
        return matchingTask(result?.tasks||[],request);
      },
      async submit(request){
        check();
        // Same self-hosted renderer workflow as the original panels. Never fall
        // back to a provider or touch the currently edited board and its uploads.
        const response=await runtime.control('POST','/api/web/tasks',request);
        const id=response?.task?.id;
        if(typeof id!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(id))throw pause('创建响应未确认，请查看原任务。');
        return id;
      },
      async query(id){
        check();
        const result=await runtime.control('GET','/api/web/tasks/'+encodeURIComponent(id));
        check();
        if(result?.task?.id!==id)throw Error('原任务尚未找到。');
        return result.task;
      },
      async upload(id,name,job,row){
        const file=await store.image(job,row.source);check();
        if(!file||file.size!==job.sources[row.source].size)throw pause('找不到原图，未发送其他文件。');
        return this.uploadFile(id,name,file);
      },
      async uploadFile(id,name,file){
        check();
        await runtime.putTaskInput(id,name,new Uint8Array(await file.arrayBuffer()),undefined,{assertCurrent:check,retryConnection:true,expectedNodeId:node});
      },
      async fetchOutput(task,name){
        check();
        if(!task.output_manifest?.files?.some(f=>f.name===name)||!/^[-a-zA-Z0-9_.]+$/.test(name))throw pause('文件不属于本次输出清单。');
        const bytes=await runtime.fetchTaskOutput(task,name,{assertCurrent:check});check();
        if(!bytes?.byteLength)throw Error('原任务尚未传回文件。');
        return new root.Blob([bytes],{type:/\.png$/i.test(name)?'image/png':'application/json'});
      },
      async download(task){
        check();
        const files=(task.output_manifest?.files||[]).filter(f=>/\.(mp4|webm)$/i.test(f.name||''));
        if(files.length!==1)throw Error('无法唯一确认原任务的成片。');
        const data=await runtime.fetchTaskOutput(task,files[0].name,{assertCurrent:check});check();
        if(!data?.byteLength)throw Error('原任务尚未传回视频。');
        return new root.Blob([data],{type:/\.webm$/i.test(files[0].name)?'video/webm':'video/mp4'});
      },
      async digest(blob){
        const hash=await root.crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
        return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
      },
      async frames(blob,id){
        const sheet=await root.NovaFlowMediaAgent.captureFeedbackPreview(id,current,{timeline:true,dense:true,batchBlob:blob});
        if(sheet?.count!==12||!sheet.dataUrl||!Number.isFinite(sheet.seconds))throw Error('成片无法解码抽帧，保留原件待评分。');
        return {dataUrl:sheet.dataUrl,seconds:sheet.seconds,frozen:sheet.motion?.peak===0&&sheet.motion.count>1};
      }
    };
  }
  function create(host){
    const shared={...host,async lock(ticket,work){
      const binding=host.owner();
      if(!binding?.owner||!binding.current())throw Error('请登录后继续，任务进度只在当前账号使用。');
      if(!root.navigator?.locks||!root.indexedDB)throw Error('请用支持本机存储的 Chrome 或 Edge 打开官网。');
      return root.navigator.locks.request('foart-animation-batch/'+binding.owner,{ifAvailable:true},async lock=>{
        if(!lock)throw Error('另一个页面正在处理这批动画，未重复提交。');
        const db=await openStore();
        try{
          const env=environment(host,ticket,binding,records(db,binding.owner+(ticket.work?':work':'')));
          env.check();return await work(env);
        }finally{ticket.disarm?.();db.close();}
      });
    }};
    const animation=root.FoartAnimationBatch.create(shared),batch=root.FoartWorkBatch?.create(shared);
    if(!batch)return animation;
    return {
      resume:token=>marker()===token&&batch.resume(token),
      handle(text,items){
        const result=batch.handle(text,items);
        if(result!==null){animation.reset();return result;}
        return animation.handle(text,items);
      },
      reset(){animation.reset();batch.reset();},
      stop(){return batch.stop()||animation.stop();}
    };
  }
  root.FoartAnimationHost=Object.freeze({create,makeRequest,documentText,matchingTask,watchReload});
})(typeof window==='undefined'?globalThis:window);
