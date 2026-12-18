// Run from novaflow-web, with the real drawing workspace and the 桃子 form.
// Default is offline. --live permits at most one RunningHub review per edit.
// For the full local editor, use --case=reward, --case=shop or --case=sea.
// Example: electron tools/xiaotao-drawing-feedback.electron.cjs --case=shop --live
// For an open visual brief with an immediate retake, use --delivery --case=sea --live.
// Cross-tool commission and a separate, offline reopening of its pending project:
//   electron tools/xiaotao-drawing-feedback.electron.cjs --delivery --case=reward --id=job1 --live
//   electron tools/xiaotao-drawing-feedback.electron.cjs --delivery --case=reward --id=job2 --resume=job1
//   electron tools/xiaotao-drawing-feedback.electron.cjs --delivery --case=reward --resume=job2 --inspect-final
// For layered scene work use --case=hierarchy or --case=sunset instead:
//   electron tools/xiaotao-drawing-feedback.electron.cjs --delivery --case=sunset --id=scene1 --live
//   electron tools/xiaotao-drawing-feedback.electron.cjs --delivery --case=sunset --resume=scene1 --inspect-final
// For attachment and isolated peak retakes, use --case=lobby or --case=inventory
// with --delivery, then reopen with --resume=<run id> --inspect-final.
// Only the model transport is live. Account, billing and GPU services stay disconnected.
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
const equipment=['lobby','inventory'].includes(sample);
const openBrief=equipment||['hierarchy','sunset'].includes(sample);
assert.ok(openBrief||['train','reward','shop','sea'].includes(sample));
const shop=sample==='shop',sea=sample==='sea',fullPage=sample!=='train';
if(fullPage)assert.ok(!args.includes('--source'),'drawing route needs the built web-dist');
const delivery=args.includes('--delivery');
const resume=args.find(s=>s.startsWith('--resume='))?.slice(9);
const inspectFinal=args.includes('--inspect-final');
const alternative=args.includes('--alternate-brief');
if(alternative)assert.ok((sea||sample==='hierarchy')&&delivery&&!resume);
if(inspectFinal)assert.ok(resume&&!live);
if(resume)assert.ok(delivery&&/^[a-z0-9-]{1,40}$/.test(resume));
const direct=sea||openBrief;
if(openBrief)assert.ok(delivery);
if(delivery)assert.ok((direct||['reward','shop'].includes(sample))&&!verify&&(!direct||!resume||inspectFinal));
const dir=path.resolve(equipment?'.artifacts/peach-material-motion':openBrief?'.artifacts/peach-art-direction':delivery&&sea?'.artifacts/peach-open-direction':delivery?'.artifacts/peach-commission-20261218':fullPage?'.artifacts/peach-ui-20261218':'.artifacts/peach-drawing-20261218',id);
const asset=path.resolve(equipment?'../work/ui-layer-split-lab/inputs/'+(sample==='lobby'?'rpg_lobby':'xianxia_bag')+'.png':sample==='sunset'?'../work/xiaotao-motion-lab/cases/UI_train/images/bg_background.png':sea?'../work/ui-layer-split-lab/inputs/slot_sea.png':shop?'../work/ui-layer-split-lab/inputs/scifi_shop.png':fullPage?'../work/ui-layer-split-lab/inputs/card_reward.png':'../work/xiaotao-motion-lab/cases/UI_train/images/prop_red_steam_train_prop.png');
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
    if(contents!==w.webContents||!trace||!(delivery?item.getFilename().endsWith('.zip'):item.getURL().startsWith('data:image/png;base64,'))||downloaded){
      event.preventDefault();return;
    }
    item.setSavePath(path.join(dir,trace.order+(delivery?'.zip':'.png')));
    downloaded=new Promise(resolve=>item.once('done',(_,status)=>resolve({status,time:Date.now()})));
  });
  ipcMain.handle('drawing:policy',()=>companionPricingPolicy({...cfg,configRevision:'1',pricingSnapshotReady:true,operationTextChatV3:true,operationVisionChatV3:true,creditConfig:{xiaotao_online:{enabled_models:[model]}}}));
  ipcMain.handle('drawing:chat',async(e,p)=>{
    if(!trace||trace.called||e.sender!==w.webContents||!(p.mode==='chat'||delivery&&p.mode==='foart')||p.modelId!==model||++requests>2)throw Error('Out of scope');
    trace.called=true;trace.mode=p.mode;
    trace.imageCount=p.images?.length||0;
    trace.prompt=p.message?.slice(0,2600);
    if(!live||!cfg.apiKey||cfg.baseUrl!=='https://llm.runninghub.ai/v1'||p.mode==='chat'&&
       (p.images?.length!==1||!/^data:image\/(png|jpeg|webp);base64,/.test(p.images[0].dataUrl)))return {ok:false};
    const {input}=companionInput(p);
    const t=performance.now();
    try{
      const result=await postRunningHubResponses({body:{model,input,temperature:.4,reasoning:{effort:'low'},max_output_tokens:COMPANION_OUTPUT_TOKENS},config:cfg,timeoutMs:60000,maxRetries:0,includeBillingIntegrity:true});
      trace.networkMs=Math.round(performance.now()-t);
      if(result.data.model!==model||result.data.status!=='completed'||result.data.finish_reason==='length')throw Error('Incomplete answer');
      const reply=result.data.output.flatMap(r=>r.content||[]).map(r=>r.text||'').join('');
      trace.reply=reply;
      if(p.mode==='foart'){
        const {readFoartPlan}=await src('foart-tool-plan');
        return {ok:true,data:{toolPlan:readFoartPlan(reply,p.foartContext)}};
      }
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
    if(delivery)await run("window.electronAPI.foartOperationStart=p=>testPort.submit(JSON.parse(JSON.stringify({...p,mode:'foart'})));void 0");
    report.setup=resume?await call(openDelivery,storedFiles(path.join(dir,'..',resume,inspectFinal&&!direct?'3.zip':'2.zip')),model):
      await call(init,image.toString('base64'),path.basename(asset),model,fullPage);
    save();
    console.log('ready',report.setup);
    await new Promise(r=>setTimeout(r,180));
    fs.writeFileSync(path.join(dir,'panel.png'),(await w.webContents.capturePage()).resize({width:920}).toPNG());
    if(inspectFinal){
      assert.equal(report.setup.reopened,'Refined');
      assert.equal(report.setup.mode,'animate');
      assert.equal(report.setup.frame,report.setup.meta.hold);
      assert.equal(report.setup.meta.pending,null);
      assert.ok(report.setup.hasOriginal);
      if(openBrief){
        report.audit=inspectRetake(path.join(dir,'..',resume),image,report.setup.meta.hold);
        save();
      }
      return;
    }
    assert.ok(resume?report.setup.reopened==='Accent'&&report.setup.meta?.pending:
      report.setup.picker&&report.setup.ref&&report.setup.active&&report.setup.ready);
    if(delivery){
      const commissions={
        "lobby": [
          "这张参考图是黄昏的西幻游戏大厅。出征前刚拿到了雷属性，想让玩家一眼看出是她手里的兵器觉醒了，压得住、爆发有冲劲，还看得清原来的金属质感。手、护手、衣服、建筑和所有界面都别动。你看图做主，给我能原位叠加的透明动效、实景预览和可编辑工程。",
          "起势和颜色我认可。只把爆发那一下的范围再放开一点，收尾和其他地方保持原样，直接给我新版。"
        ],
        "inventory": [
          "这张参考图是东方水墨风的道具背包。三把同类兵器里，只有中间那把刚炼出火属性。希望玩家不看说明也能认出哪一件炼成了，劲从金属里透出来，别糊掉原画。格框、其他物品、人物和界面都别动。你看图做主，给我原位叠加的透明动效、实景预览和可编辑工程。",
          "起势和颜色挺好，爆发那一下范围往里收一点，收尾不变，别影响其他格子。直接给我新版。"
        ],
        "hierarchy": [
          "这张参考图是轻松的魔法冒险游戏。玩家现在一眼看过去不知道重点，想让人先清楚自己赢了，再看清这一排拿到了多少奖励，有先后、有庆祝感。字、数字和道具原样清楚，人物和操作区都别动。你看图做主，给我原位叠加的透明动效、实景预览和可编辑工程。",
          "开头那一下我认可。后面还是拖了点，收得利落些，别影响前面。给我新版。"
        ],
        "sunset": [
          "这张参考图是暖金色的城市黄昏场景。开场像贴纸，想让玩家感到远处有阵微风拂过，有空间层次，仍然安静，保留手绘质感。太阳、天际线、悬浮物、前景平台和下面玩法都别动。你自己判断哪里适合表现，给我能叠回去的透明动效、实景预览和可编辑工程。",
          "起势和方向都挺好，后面稍微抢眼了，退得柔和点，开头保留。直接给我新版。"
        ]
      };
      const messages=openBrief?commissions[sample]:sea?["这张参考图是个海洋奇幻风的竖屏游戏。新玩家进来不知道怎么开始，我想让人一眼就知道下一步该点哪里。做一次像潮水一样有节奏的提示，清楚但别喧宾夺主，不挡字和图案，不动其余区域。先比较两种不同的构思，自己挑一个直接做，给我能原位叠加的透明动效、实景预览和可编辑工程。","位置和起势我认可，后面还是有点抢眼，退得轻一点。直接给我改好的版本。"]:[["这张参考图里蓝宝石是这次的大奖，跟其他奖励差不多，不够抢眼。想让它晶莹些，领到的一下有点惊喜，随后安静下来。页面、数量和其他奖励都别动。你做主，交付能叠回原图的透明动效、可改工程和实景预览。","宝石的质感和开头那一下我认可。后面有点拖，收得干净点。先记到这个工程里，下次打开接着做。","继续上次没做完的，给我新版。"],["这张参考图里的商店要推左上第一件装备，银色外壳现在太闷，想让它有高级金属感，选中的时候灵一下，别一直闪。别动其余商品、价格和人物。你自己决定怎么做，给我原位叠加的透明动效和可编辑工程，放回商店里看效果。","选中那一下和装备的样子都挺好，后面存在感还是太强，淡一点。先存到工程，重开再继续。","接着处理上次说的，交付新版本。"]][shop?1:0];
      if(alternative&&sample==='hierarchy')messages[0]='这张参考图还是那款轻松的魔法冒险游戏。看了上一版，感觉庆祝得像抽中大奖了。这里只是日常过关，克制一点，别再往两边撒星星了。还是要先看清自己赢了，再看这一排拿到多少奖励。字、数字和道具保持原样，人物和操作区也别动。你看图做主，给我原位叠加的透明动效、实景预览和可编辑工程。';
      else if(alternative)messages[0]='这张参考图是海洋奇幻风的竖屏游戏，新手不知道下一步该点哪儿。上次的提示被玩家误会成还在加载，这次别有绕圈等待的感觉，要让人感觉现在就能开始，像潮水收回来一下。文字、图案和其他区域都别动。想两种不同的方案比较一下，你选合适的直接做，交付能原位叠加的透明动画、实景预览和可改工程。';
      for(const [index,message] of messages.entries()){
        if(resume?index!==2:index===2)continue;
        trace={order:index+1,message};
        downloaded=null;
        const data=await call(deliver,message);
        Object.assign(trace,data);report.rows.push(trace);save();
        console.log('turn',trace.order,trace.answer?.slice(0,240),trace.error,trace.steps.slice(-4));
        fs.writeFileSync(path.join(dir,'panel-'+trace.order+'.png'),(await w.webContents.capturePage()).resize({width:1120}).toPNG());
        for(let t=0;t<20&&!downloaded;t++)await new Promise(r=>setTimeout(r,90));
        if(!downloaded)break;
        const disk=await downloaded;
        trace.diskMs=disk.time-data.startTime;
        trace.status=disk.status;save();
        assert.equal(disk.status,'completed');
        assert.equal(trace.downloadLink,'Foart-'+['Accent','Pending','Refined'][direct&&index===1?2:index]+'.zip');
        if(direct||index!==1)assert.ok(trace.comparison,'No comparison visible in the reply');
      }
      if(live||resume)assert.ok(report.rows.length===(resume?1:2)&&trace.status==='completed','No complete delivery');
      return;
    }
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
// Reopen exactly what the editor downloaded. No project data, plan, user
// history, or scene pixels are injected from the first browser's memory.
function storedFiles(file){
  const data=fs.readFileSync(file),files=[];
  for(let p=0;data.readUInt32LE(p)===0x04034b50;){
    assert.equal(data.readUInt16LE(p+8),0);
    const size=data.readUInt32LE(p+18),n=data.readUInt16LE(p+26);
    const name=data.subarray(p+30,p+30+n).toString('utf8');
    assert.match(name,/^(?:(?:textures|frames)\/)?[a-zA-Z0-9_.-]+$/);
    p+=30+n+data.readUInt16LE(p+28);
    files.push({name,content:data.subarray(p,p+size).toString('base64')});p+=size;
  }
  return files;
}
// Inspect actual downloaded pixels, independently of the planning model.
// These annotations are for the local test references only. Neither the
// coordinates nor the expected order are sent into the editor or its prompt.
function inspectRetake(folder,original,hold){
  const {nativeImage}=require('electron');
  const read=i=>new Map(storedFiles(path.join(folder,i+'.zip')).map(f=>[f.name,Buffer.from(f.content,'base64')]));
  const a=read(1),b=read(2);
  const meta=JSON.parse(a.get('placement.json'));
  assert.deepEqual({...meta,animation:'Refined'},JSON.parse(b.get('placement.json')));
  assert.ok(original.equals(a.get('textures/context.png')));
  for(const [file,data] of a)if(file.startsWith('textures/'))assert.ok(data.equals(b.get(file)),file);
  const first=JSON.parse(a.get('Accent.json')),second=JSON.parse(b.get('Accent.json'));
  assert.deepEqual(second.animations.Accent,first.animations.Accent);
  const lobby=sample==='lobby';
  if(equipment){
    const edited=structuredClone(second.animations.Refined);
    const originalKeys=first.animations.Accent.bones.release.scale;
    assert.deepEqual(first.bones,second.bones);
    assert.deepEqual(first.skins,second.skins);
    edited.bones.release.scale=originalKeys;
    assert.deepEqual(edited,first.animations.Accent,'Retake changed more than the release scale');
  }else assert.deepEqual(second.animations.Refined.bones,first.animations.Accent.bones);
  const ui=sample==='hierarchy';
  const protectedArt=(x,y)=>lobby?
    x<=80||x>=378||y<=512||y>=839||(x>355&&y<538):x<=887||x>=1011||y<=328||y>=447;
  const blocked=(x,y)=>equipment?protectedArt(x,y):ui?(
    (x>=690&&x<=842&&y>=86&&y<=161)||(x>=339&&x<=1198&&y>=356&&y<=520)||
    y>=670||(x>=1195&&y>=364)
  ):x<120||x>=460||y<334||y>=412;
  const {frames,left,top,size:width,frameHeight:height}=meta;
  const changed=[],tracks=[a,b].map(()=>({firstUpper:null,firstLower:null,end:null,tail:0,protectedPixels:0}));
  // Measure visible reach normal to the physical axis in each reference,
  // independent of any positions or outline returned by the planner.
  const distance=(x,y)=>lobby?Math.abs((x-368)*298+(y-518)*245)/386:
    Math.abs((x-956)*69+(y-373)*58)/90;
  const envelopes=[[],[]];
  for(let i=0;i<frames;i++){
    const name='frames/'+String(i).padStart(3,'0')+'.png';
    const [originalFrame,retake]=[a,b].map((source,j)=>{
      const image=nativeImage.createFromBuffer(source.get(name));
      assert.deepEqual(image.getSize(),{width,height});
      const data=image.toBitmap(),track=tracks[j];
      let reach=0;
      for(let k=3;k<data.length;k+=4){
        if(!data[k])continue;
        const x=left+(k>>2)%width,y=top+Math.floor((k>>2)/width);
        if(blocked(x,y))track.protectedPixels++;
        if(equipment&&data[k]>45)reach=Math.max(reach,distance(x,y));
        // Split in the empty gap between the banner and item row. Soft
        // spill immediately below the banner still belongs to the first beat.
        if(y<320)track.firstUpper??=i;
        else track.firstLower??=i;
        track.end=i;
        if(i>hold)track.tail+=data[k];
      }
      if(equipment)envelopes[j].push(+reach.toFixed(2));
      return data;
    });
    if(!originalFrame.equals(retake))changed.push(i);
  }
  assert.ok(changed.length&&changed[0]>hold,'Missing revision or changed opening');
  for(const t of tracks){
    assert.equal(t.protectedPixels,0);
    assert.ok(t.firstLower!==null);
    if(ui)assert.ok(t.firstUpper!==null&&t.firstUpper<t.firstLower);
  }
  if(equipment){
    const settle=Math.ceil((frames-1)*.72);
    assert.ok(changed.at(-1)<settle,'The approved ending changed');
    const reach=envelopes.map(row=>Math.max(...row));
    assert.ok(lobby?reach[1]>reach[0]:reach[1]<reach[0],'Peak reach not revised as requested');
    return {frames,hold,settle,changed,tracks,reach,envelopes};
  }
  assert.ok(tracks[1].tail<tracks[0].tail);
  if(ui)assert.ok(tracks[1].end<tracks[0].end);
  return {frames,hold,changed,tracks};
}
async function openDelivery(files,model){
  const folder=await (await navigator.storage.getDirectory()).getDirectoryHandle('Reopened',{create:true});
  for(const {name,content} of files){
    const parts=name.split('/'),file=parts.pop();
    const d=parts.length?await folder.getDirectoryHandle(parts[0],{create:true}):folder;
    const stream=await (await d.getFileHandle(file,{create:true})).createWritable();
    await stream.write(Uint8Array.from(atob(content),ch=>ch.charCodeAt(0)));await stream.close();
  }
  await NovaFlowFoartTools.open('animation');
  const api=await NovaFlowSkeletonEditor.ready();
  await api.openProjectFolder(folder,{operation:'append'});
  const panel=NovaFlowXiaotaoArtAgent.panel,agent=panel.controller;
  if(!document.querySelector('.nf-xiaotao-compose')?.offsetWidth)document.querySelector('.nf-xiaotao-launcher').click();
  agent.setModel(model);await agent.refreshPricingPolicy();
  const form=document.querySelector('form.nf-xiaotao-compose'),input=form.querySelector('textarea'),status=document.querySelector('.nf-xiaotao-status');
  window.fixture={rt:window.__NovaFlowArtGenerate,form,input,status,agent,panel};
  const {mode,frame}=api.agentContext();
  return {reopened:api.anim(),mode,frame,hasOriginal:!!api.json()?.animations?.Accent,meta:api.json()?.foartAccent,history:agent.state.history?.length,ready:agent.modelAvailable(model)};
}

async function deliver(message){
  const {form,input,status,agent,rt}=fixture;
  const prior=agent.state.messages.length;
  input.value=message;input.dispatchEvent(new Event('input',{bubbles:true}));
  const result={steps:[],startTime:Date.now()},start=performance.now();
  form.requestSubmit();
  while(performance.now()-start<90000){
    await new Promise(ok=>requestAnimationFrame(()=>setTimeout(ok,0)));
    const t=Math.round(performance.now()-start),s=status.offsetWidth&&status.innerText.trim();
    if(s&&s!==result.steps.at(-1)?.[1])result.steps.push([t,s]);
    if(s&&/已读到|已核对工程|已读取.*像素/.test(s))result.firstMs??=t;
    if(s&&/改法|按工程记录|保留前段/.test(s))result.planMs??=t;
    if(s&&/^取舍/.test(s)&&!result.judgmentMs){
      const decision=agent.state.messages.slice(prior).find(x=>x.role==='assistant'&&x.content.includes('取舍'));
      if(decision&&Array.from(document.querySelectorAll('.nf-xiaotao-message')).at(-1)?.textContent.includes('取舍')){
        result.judgmentMs=t;result.judgment=decision.content;
      }
    }
    const a=agent.state.messages.slice(prior).filter(x=>x.role==='assistant').at(-1);
    if(a){result.answer=a.content;result.replyMs??=t;}
    if(rt.state.results.length&&!result.artMs)result.artMs=t;
    if(!agent.state.pending&&(a||agent.state.error||t>5000&&s&&s.includes('失败')))break;
  }
  const last=agent.state.messages.slice(prior).at(-1);
  const link=Array.from(document.querySelectorAll('.nf-xiaotao-download')).at(-1);
  result.downloadLink=link?.download;
  if(link){
    const rect=link.getBoundingClientRect();
    result.linkVisible=!!rect.width&&link.contains(document.elementFromPoint(rect.left+4,rect.top+rect.height/2));
  }
  if(last?.imageUrl){
    const img=Array.from(document.querySelectorAll('.nf-xiaotao-message img')).find(x=>x.src===last.imageUrl);
    if(img){await img.decode();result.comparison=img.naturalWidth;}
  }
  result.error=agent.state.error;result.animation=window.NovaFlowSkeletonEditor?.api()?.anim?.()||'';
  return result;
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
