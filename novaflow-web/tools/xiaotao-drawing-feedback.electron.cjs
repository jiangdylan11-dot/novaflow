// Run from novaflow-web, with the real drawing workspace and the 桃子 form.
// Default is offline. --live permits at most one RunningHub review per edit.
// For the full local editor, use --case=reward, --case=shop or --case=sea.
// Example: electron tools/xiaotao-drawing-feedback.electron.cjs --case=shop --live
// Recheck downloaded copies with the same --case and --verify --id=<prior run id>.
// The fixtures live under the workspace's untracked work/ directory.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const args=process.argv.slice(2),live=args.includes('--live');
const verify=args.includes('--verify');
assert.ok(!(verify&&live));
const id=args.find(s=>s.startsWith('--id='))?.slice(5)||String(Date.now());
assert.match(id,/^[a-z0-9-]{1,40}$/);
const sample=args.find(s=>s.startsWith('--case='))?.slice(7)||'train';
assert.ok(['train','reward','shop','sea'].includes(sample));
const shop=sample==='shop',sea=sample==='sea',fullPage=sample!=='train';
if(fullPage)assert.ok(!args.includes('--source'),'drawing route needs the built web-dist');
const dir=path.resolve(fullPage?'.artifacts/peach-ui-20261218':'.artifacts/peach-drawing-20261218',id);
const asset=path.resolve(sea?'../work/ui-layer-split-lab/inputs/slot_sea.png':shop?'../work/ui-layer-split-lab/inputs/scifi_shop.png':fullPage?'../work/ui-layer-split-lab/inputs/card_reward.png':'../work/xiaotao-motion-lab/cases/UI_train/images/prop_red_steam_train_prop.png');
const web=path.resolve(args.includes('--source')?'renderer':'web-dist');
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'peach-drawing-'));
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const model='bytedance/doubao-seed-2.1-lite';
app.setPath('userData',scratch);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
const preload=path.join(scratch,'bridge.cjs');
fs.writeFileSync(preload,"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('testPort',{policy:()=>ipcRenderer.invoke('drawing:policy'),submit:p=>ipcRenderer.invoke('drawing:chat',p)});");
const page=path.join(scratch,'board.html');
fs.writeFileSync(page,'<!doctype html><meta charset="utf-8"><base href="'+pathToFileURL(web+path.sep).href+'"><body class="novaflow-primary-target-art" style="margin:0;background:#17191c"><div id="root"><div data-novaflow-art-drawing-host="1"><section class="nf-panel" data-open="1" data-novaflow-spine-split-control-category="generate"><div class="nf-panel-header">生图</div><div class="nf-panel-body"></div></section></div></div></body>');
const src=name=>import(pathToFileURL(path.resolve('packages/shared/src/'+name+'.mjs')).href);
async function main(){
  const image=fs.readFileSync(verify?path.join(dir,'0.png'):asset);
  if(!verify){
    fs.mkdirSync(path.dirname(dir),{recursive:true});
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir,'0.png'),image);
  }
  const report={model,inputs:{asset:hash(image)},rows:[]};
  const {companionInput}=await src('companion-chat');
  const {readRunningHubLlmConfig,postRunningHubResponses}=await src('runninghub-llm');
  const {companionPricingPolicy,COMPANION_OUTPUT_TOKENS}=await src('companion-pricing');
  const cfg={...readRunningHubLlmConfig(process.env),model};
  const w=new BrowserWindow({show:false,width:1600,height:970,webPreferences:{preload,offscreen:true,contextIsolation:true,backgroundThrottling:false,sandbox:true}});
  w.webContents.setFrameRate(60);
  const run=s=>w.webContents.executeJavaScript(s);
  const call=async(fn,...values)=>{
    const v=await run('(async()=>{try{return await ('+fn.toString()+')('+values.map(v=>JSON.stringify(v)).join(',')+')}catch(e){return {failed:e.stack?.slice(0,350)}}})()');
    if(v?.failed)throw Error(v.failed);
    return v;
  };
  const save=()=>fs.writeFileSync(path.join(dir,'measurements.json'),JSON.stringify(report,null,2));
  const checkCopies=async()=>{
    const audit=await call(fullPage?checkPanel:checkTrain,[0,1,2].map(i=>fs.readFileSync(path.join(dir,i+'.png'),'base64')),shop,sea);
    console.log('PNG',audit);
    if(!verify){report.audit=audit;save();}
    if(fullPage){
      assert.ok(audit.body>0&&audit.target>0&&audit.lightGain>0,'no visible change');
      assert.equal(audit.alpha+audit.outside,0,'changes outside the annotated target');
      return;
    }
    assert.ok(audit.body>0&&audit.lamp>0&&audit.lightGain>0,'no visible change');
    assert.equal(audit.alpha+audit.edge+audit.outside,0,'protected pixels changed');
  };
  let trace,requests=0,downloaded;
  w.webContents.session.on('will-download',(event,item,contents)=>{
    if(contents!==w.webContents||!trace||!item.getURL().startsWith('data:image/png;base64,')||downloaded){
      event.preventDefault();return;
    }
    item.setSavePath(path.join(dir,trace.order+'.png'));
    downloaded=new Promise(resolve=>item.once('done',(_,status)=>resolve({status,time:Date.now()})));
  });
  ipcMain.handle('drawing:policy',()=>companionPricingPolicy({...cfg,configRevision:'1',pricingSnapshotReady:true,operationTextChatV3:true,operationVisionChatV3:true,creditConfig:{xiaotao_online:{enabled_models:[model]}}}));
  ipcMain.handle('drawing:chat',async(e,p)=>{
    if(!trace||trace.called||e.sender!==w.webContents||p.mode!=='chat'||p.modelId!==model||++requests>2)throw Error('Out of scope');
    trace.called=true;
    trace.imageCount=p.images?.length||0;
    trace.prompt=p.message?.slice(0,2600);
    if(!live||!cfg.apiKey||cfg.baseUrl!=='https://llm.runninghub.ai/v1'||p.images?.length!==1||
       !/^data:image\/(png|jpeg|webp);base64,/.test(p.images[0].dataUrl))return {ok:false};
    const {input}=companionInput(p);
    const t=performance.now();
    try{
      const result=await postRunningHubResponses({body:{model,input,temperature:.4,reasoning:{effort:'low'},max_output_tokens:COMPANION_OUTPUT_TOKENS},config:cfg,timeoutMs:60000,maxRetries:0,includeBillingIntegrity:true});
      trace.networkMs=Math.round(performance.now()-t);
      if(result.data.model!==model||result.data.status!=='completed'||result.data.finish_reason==='length')throw Error('Incomplete answer');
      const reply=result.data.output.flatMap(r=>r.content||[]).map(r=>r.text||'').join('');
      trace.reply=reply;
      return {ok:true,data:{reply}};
    }catch(error){trace.failure=error.status||error.name;return {ok:false};}
  });
  try{
    if(fullPage)await loadDrawingPage(w,run,report);
    else{
      await w.loadFile(page);
      await w.webContents.insertCSS(fs.readFileSync(path.join(web,'xiaotao-art-agent.css'),'utf8'));
      await run("window.electronAPI={captureFoartSessionGuard:()=>()=>document.body.isConnected&&!!window.testPort,companionPricing:async()=>({ok:true,policy:await testPort.policy()}),artAgentChat:async p=>{if(p.imageSessionGuard&&!p.imageSessionGuard())throw Error('stale');return testPort.submit(JSON.parse(JSON.stringify(p)))}};void 0");
      for(const name of ['art-generate-model.resource','art-generate-lora','art-generate-provider.workflow','art-generate-mode.tool','art-generate-reference-drop.tool','spine-split-runtime','novaflow-web-capabilities','novaflow-brand-runtime','xiaotao-media-agent','xiaotao-prompt-source','xiaotao-upload','xiaotao-intent-reader','foart-tool-contract','xiaotao-foart-tools','xiaotao-result-check','xiaotao-art-agent']){
        const code=fs.readFileSync(path.join(web,name+'.js'),'utf8');
        report.inputs[name]=hash(code);
        const err=await run('try{'+code+'\n;null}catch(e){e.stack.slice(0,380)}\n//# sourceURL='+name+'.js');
        if(err)throw Error(name+' '+err);
      }
    }
    if(verify)return await checkCopies();
    report.setup=await call(init,image.toString('base64'),path.basename(asset),model,fullPage);
    save();
    console.log('ready',report.setup);
    await new Promise(r=>setTimeout(r,180));
    fs.writeFileSync(path.join(dir,'panel.png'),(await w.webContents.capturePage()).resize({width:920}).toPNG());
    assert.ok(report.setup.picker&&report.setup.ref&&report.setup.active&&report.setup.ready);
    const requestsText=sea?["这张参考图是海神主题的竖版游戏界面，画面有点灰，宝石和金属的质感不够，保留原来的配色和布局，你自己想办法优化。","这版整体可以了，只把符号区第一排最左边那块紫色宝石提亮一点，其他地方别动。"]:
      shop?["这张参考图是游戏里的机甲商店，画面有点灰，装备的金属质感没出来。保留原来的布局和配色，你自己想办法优化。","这版整体很好，只把左上角第一件装备的银色外壳提亮一点，其他地方别动。"]:
      fullPage?["这张参考图是游戏的胜利结算页，看起来有点灰，奖励没什么质感，保留原来的布局和配色，你自己想办法优化。","这版整体可以了，只把右边那颗蓝宝石提亮一点，其他地方别动。"]:
      ["这张参考图里的红色蒸汽火车看起来有点灰，车身金属质感不够，保留原有红金配色和轮廓，你自己想办法优化。","这版火车的红金配色和车身质感很好，只把左边车头正面那颗圆形红灯提亮一点，其他地方别动。"];
    for(const [i,message] of requestsText.entries()){
      trace={order:i+1,session:i?'warm':'cold',message};
      downloaded=null;
      const {png,startTime,...data}=await call(drawTurn,message);
      Object.assign(trace,data);
      report.rows.push(trace);
      if(png){
        const disk=await Promise.race([new Promise(r=>setTimeout(r,4000)),(async()=>{
          while(!downloaded)await new Promise(r=>setTimeout(r,20));
          return downloaded;
        })()]);
        trace.diskMs=disk?.time-startTime;
        trace.download=disk?.status;
        save();
        assert.equal(disk?.status,'completed');
        assert.equal(hash(fs.readFileSync(path.join(dir,trace.order+'.png'))),hash(Buffer.from(png,'base64')));
      }
      fs.writeFileSync(path.join(dir,'panel-'+trace.order+'.png'),(await w.webContents.capturePage()).resize({width:1080}).toPNG());
      save();
      console.log(trace.mode,trace.answer?.slice(0,175),trace.error,trace.firstMs,trace.visibleMs,trace.exportMs,trace.imageCount);
      if(!png)break;
    }
    if(live)assert.ok(report.rows.length===2&&report.rows.every(r=>r.visibleMs&&r.exportMs&&r.download==='completed'&&r.networkMs&&!r.error),'Incomplete panel run');
    if(live)await checkCopies();
  }finally{w.destroy()}
}
// This outline is an independent acceptance annotation on the original.
// It is not included in the request, browser editor or tool parameters.
async function checkPanel(files,shop,sea){
  const width=sea?758:1536,height=sea?1640:864;
  const [src,first,after]=await Promise.all(files.map(async text=>
    (await NovaFlowDrawingPng.open(Uint8Array.from(atob(text),c=>c.charCodeAt(0)),width,height)).data));
  const points=sea?[[37,610],[45,594],[79,583],[98,594],[114,641],[104,657],[69,670],[50,663]]:
    shop?[[231,282],[245,253],[241,235],[255,209],[276,197],[314,183],[330,183],[348,217],
    [368,216],[377,232],[378,268],[356,308],[324,315],[310,310],[305,283],[264,312],[235,304]]:
    [[898,424],[917,407],[921,403],[942,391],[967,403],[987,434],[976,465],[939,488],[908,462]];
  function inside(x,y){
    let odd=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++){
      const [a,b]=points[i],[c,d]=points[j];
      if((b>y)!==(d>y)&&x<a+(c-a)*(y-b)/(d-b))odd=!odd;
    }
    return odd;
  }
  const audit={body:0,alpha:0,outside:0,target:0,countLabel:0,otherSlots:0,lightGain:0,poly:points};
  for(let i=0;i<src.length;i+=4){
    if(src[i+3]!==after[i+3]||src[i+3]!==first[i+3])audit.alpha++;
    if(src[i]!==first[i]||src[i+1]!==first[i+1]||src[i+2]!==first[i+2])audit.body++;
    if(after[i]===first[i]&&after[i+1]===first[i+1]&&after[i+2]===first[i+2])continue;
    const x=(i/4)%width,y=Math.floor(i/4/width);
    if(sea){
      if(x<23||x>129||y<575||y>678)audit.otherSlots++;
      if(y<251||y>1135)audit.countLabel++;
    }else if(shop){
      if(x<205||x>409||y<161||y>456)audit.otherSlots++;
      if(x>=215&&x<405&&y>328&&y<447)audit.countLabel++;
    }else{
      if(x<865||x>1022||y<357||y>519)audit.otherSlots++;
      if(x>=987&&y>=477&&x<=1012&&y<=511)audit.countLabel++;
    }
    if(!inside(x+.5,y+.5)){audit.outside++;continue;}
    audit.target++;
    audit.lightGain+=(after[i]-first[i])*.213+(after[i+1]-first[i+1])*.715+(after[i+2]-first[i+2])*.072;
  }
  return audit;
}
// The acceptance region is specific to this reference. It is never sent
// to the model or used by the editor to find the object.
async function checkTrain(files){
  const [src,first,second]=await Promise.all(files.map(async text=>{
    const raw=Uint8Array.from(atob(text),c=>c.charCodeAt(0));
    return (await NovaFlowDrawingPng.open(raw,222,270)).data;
  }));
  const result={alpha:0,edge:0,body:0,lamp:0,outside:0,lightGain:0};
  for(let i=0;i<src.length;i+=4){
    const x=i/4%222,y=Math.floor(i/4/222);
    if(src[i+3]!==first[i+3]||src[i+3]!==second[i+3])result.alpha++;
    const changed=(a,b)=>a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2];
    if(src[i+3]<245&&(changed(src,first)||changed(src,second)))result.edge++;
    if(changed(src,first))result.body++;
    if(!changed(first,second))continue;
    if((x-43)**2+(y-146)**2>17**2)result.outside++;
    else result.lamp++;
    for(let k=i;k<i+3;k++)result.lightGain+=second[k]-first[k];
  }
  return result;
}
// Load the built drawing route in a private HTTP origin. No identity or
// backend is supplied. The test transport only handles the two vision calls.
async function loadDrawingPage(w,run,report){
  const http=require('node:http');
  const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript','.mjs':'application/javascript','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.wasm':'application/wasm','.woff2':'font/woff2'};
  const server=http.createServer((req,res)=>{
    try{
      const file=path.resolve(web,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
      if(!file.startsWith(web+path.sep)||!fs.statSync(file).isFile())throw Error();
      const name=path.basename(file);
      const data=fs.readFileSync(file);
      if(/^xiaotao-|^novaflow-brand-runtime|^editor\.html|^novaflow-web-capabilities/.test(name))report.inputs[name]=hash(data);
      res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'}).end(data);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  w.once('closed',()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  w.webContents.session.webRequest.onBeforeRequest((d,cb)=>{
    const local=d.url.startsWith(base+'/');
    const accounts=local&&new URL(d.url).pathname==='/novaflow-web-account.js';
    cb({cancel:accounts||(/^https?:/.test(d.url)&&!local)});
  });
  await w.loadURL(base+'/editor.html?surface=drawing');
  await run("Object.assign(window.electronAPI, {captureFoartSessionGuard:()=>()=>document.body.isConnected&&!!window.testPort,companionPricing:async()=>({ok:true,policy:await testPort.policy()}),artAgentChat:async p=>{if(p.imageSessionGuard&&!p.imageSessionGuard())throw Error('stale');return testPort.submit(JSON.parse(JSON.stringify(p)))}});void 0");
  await run(`(async()=>{
    for(let i=0;i<140;i++){
      if(!document.getElementById('novaflow-boot-splash')&&window.__NovaFlowArtGenerate&&document.querySelector('.nf-xiaotao-launcher'))break;
      await new Promise(r=>setTimeout(r,100));
    }
    await new Promise(r=>setTimeout(r,450));
  })()`);
  report.entry=await run("({surface:location.pathname+location.search,body:document.body.className,buttons:[...document.querySelectorAll('button')].filter(b=>b.offsetWidth).map(b=>b.textContent.trim().slice(0,18)).filter(Boolean).slice(0,25)})");
  console.log(report.entry);
}
async function init(base64,name,model,fullPage){
  const rt=window.__NovaFlowArtGenerate;
  await new Promise(r=>setTimeout(r,390));
  if(fullPage){
    const button=text=>[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&b.textContent.trim()===text);
    button('生图')?.click();
    await new Promise(r=>setTimeout(r,320));
    button('图生图')?.click();
    await new Promise(r=>setTimeout(r,180));
  }else rt.activate('img2img');
  const opened=rt.state.active;
  const panel=NovaFlowXiaotaoArtAgent.panel,agent=panel.controller;
  if(fullPage)document.querySelector('.nf-xiaotao-launcher').click();
  else panel.open();
  agent.setModel(model);await agent.refreshPricingPolicy();
  const form=document.querySelector('form.nf-xiaotao-compose'),input=form.querySelector('textarea'),status=document.querySelector('.nf-xiaotao-status');
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  await wait(320);
  const picker=document.querySelector('#novaflow-art-generate-workspace input[type=file]');
  if(picker){
    const dt=new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],name,{type:'image/png'}));
    picker.files=dt.files;picker.dispatchEvent(new Event('change',{bubbles:true}));await wait(200);
  }
  window.fixture={rt,panel,agent,form,input,status};
  return {opened,drawing:rt.captureContext().generationSurface,active:rt.state.active,picker:picker?.id,ref:rt.references()[0]?.name,
    model:agent.state.modelId,form:form.offsetWidth,ready:agent.modelAvailable(model),results:rt.state.results.length};
}
async function drawTurn(message){
  const {rt,form,input,status,agent}=fixture;
  const prior=agent.state.messages.length,startId=rt.selectedResult()?.id;
  const result={firstMs:null,visibleMs:null,exportMs:null,steps:[]};
  input.value=message;input.dispatchEvent(new Event('input',{bubbles:true}));
  const paint=()=>new Promise(ok=>requestAnimationFrame(()=>setTimeout(ok,0)));
  const start=performance.now(),ms=()=>Math.round(performance.now()-start);
  result.startTime=Date.now();form.requestSubmit();
  while(ms()<71000){
    await paint();
    const t=ms(),s=status.offsetWidth&&status.innerText.trim();
    if(s&&s!==result.steps.at(-1)?.[1])result.steps.push([t,s]);
    if(/正在制作副本/.test(s))result.planMs??=t;
    const answer=agent.state.messages.slice(prior).filter(m=>m.role==='assistant').at(-1)?.content||'';
    const log=document.querySelector('.nf-xiaotao-messages'),replied=answer&&log?.offsetWidth&&log.innerText.includes(answer.slice(0,6));
    if(result.firstMs==null&&(replied||/当前图.*像素/.test(s))){result.firstMs=t;result.firstText=replied?answer:s;}
    if(replied){result.answer=answer;result.replyMs??=t;}
    const selected=rt.selectedResult();
    if(selected&&selected.id!==startId&&selected.source==='local-edit'&&result.visibleMs==null){
      const preview=document.querySelector('[data-local-drawing-copy] img[data-after]');
      const row=document.querySelector('.novaflow-art-generate-layer-row[data-selected="1"] img');
      if(row?.src===selected.imageUrl&&preview?.src===selected.imageUrl&&preview.offsetWidth&&preview.naturalWidth&&preview.complete){
        result.visibleMs=t;result.edit=selected.editLabel;
        const download=document.querySelector('[data-local-drawing-copy] a[download]');
        if(download?.href===selected.imageUrl){
          const file=await (await fetch(download.href)).blob();
          if(file.size&&file.type==='image/png'){result.exportMs=ms();result.png=download.href.split(',')[1];download.click();}
        }
      }
    }
    if(!agent.state.pending&&(replied||agent.state.error)&&(result.visibleMs||t-(result.replyMs||0)>500||agent.state.error))break;
  }
  result.error=agent.state.error;result.mode=agent.state.mode;result.results=rt.state.results.length;
  return result;
}
app.whenReady().then(main).then(()=>app.quit(),e=>{console.log(e.stack?.slice(0,520));app.exit(1)});
