// From novaflow-web: electron tools/xiaotao-spine-feedback.electron.cjs
// Uses the development web renderer without starting a service. No requests
// by default. --live sends at most two sampled sheets to RunningHub.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const args=process.argv.slice(2),live=args.includes('--live');
const previous=args.find(s=>s.startsWith('--reopen='))?.slice(9);
if(previous)assert.ok(!live&&/^[a-z0-9-]+$/.test(previous));
const id=args.find(s=>s.startsWith('--id='))?.slice(5)||String(Date.now());
assert.match(id,/^[a-z0-9-]{1,40}$/);
const dir=path.resolve('.artifacts/peach-spine-review-20261218',id);
const original=path.resolve('../work/xiaotao-motion-lab/deliver/工程/4_UI图标');
const web=path.resolve(args.includes('--source')?'renderer':'web-dist'),scratch=fs.mkdtempSync(path.join(os.tmpdir(),'peach-spine-'));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const model='bytedance/doubao-seed-2.1-lite';
app.setPath('userData',scratch);
app.commandLine.appendSwitch('use-gl','angle');
app.commandLine.appendSwitch('use-angle','swiftshader');
app.commandLine.appendSwitch('disable-gpu-compositing');
const preload=path.join(scratch,'bridge.cjs');
fs.writeFileSync(preload,"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('testPort',{policy:()=>ipcRenderer.invoke('spine:policy'),submit:p=>ipcRenderer.invoke('spine:chat',p)});");
const page=path.join(scratch,'board.html');
fs.writeFileSync(page,'<!doctype html><meta charset="utf-8"><base href="'+pathToFileURL(web+path.sep).href+'"><body class="novaflow-primary-target-animation" style="margin:0;background:#17191c"><main id="root"><div data-novaflow-skeleton-workspace style="width:1050px;height:850px"></div></main></body>');
const src=name=>import(pathToFileURL(path.resolve('packages/shared/src/'+name+'.mjs')).href);
async function main(){
  assert.ok(!fs.existsSync(dir),'Choose a new run id');
  fs.mkdirSync(dir,{recursive:true});
  const files=['skeleton.json','skeleton.atlas','skeleton.png'];
  const report={model,inputs:{},rows:[]};
  for(const f of files){
    const data=fs.readFileSync(path.join(original,f));
    report.inputs[f]=hash(data);
    fs.writeFileSync(path.join(dir,f),data);
  }
  const read=f=>fs.readFileSync(path.join(dir,f));
  const project={skeleton:{fileName:files[0],text:read(files[0]).toString()},atlas:{fileName:files[1],text:read(files[1]).toString()},
    images:[{fileName:files[2],dataUrl:'data:image/png;base64,'+read(files[2]).toString('base64')}]};
  const {companionInput}=await src('companion-chat');
  const {readRunningHubLlmConfig,postRunningHubResponses}=await src('runninghub-llm');
  const {companionPricingPolicy,COMPANION_OUTPUT_TOKENS}=await src('companion-pricing');
  const cfg={...readRunningHubLlmConfig(process.env),model};
  if(live&&(!cfg.apiKey||cfg.baseUrl!=='https://llm.runninghub.ai/v1'))throw Error('No local RunningHub configuration');
  const w=new BrowserWindow({show:false,width:1490,height:900,webPreferences:{preload,offscreen:true,contextIsolation:true,backgroundThrottling:false,sandbox:true}});
  const run=s=>w.webContents.executeJavaScript(s);
  const call=async(fn,...values)=>{
    const v=await run('(async()=>{try{return await ('+fn.toString()+')('+values.map(v=>JSON.stringify(v)).join(',')+')}catch(e){return {failed:e.stack?.slice(0,320)}}})()');
    if(v?.failed)throw Error(v.failed);
    return v;
  };
  const save=()=>fs.writeFileSync(path.join(dir,'measurements.json'),JSON.stringify(report,null,2));
  const picture=(file,data)=>fs.writeFileSync(path.join(dir,file+'.png'),Buffer.from(data.split(',')[1],'base64'));
  let trace,requests=0,localOnly=false;
  ipcMain.handle('spine:policy',()=>companionPricingPolicy({...cfg,configRevision:'1',
    pricingSnapshotReady:true,operationTextChatV3:true,operationVisionChatV3:true,
    creditConfig:{xiaotao_online:{enabled_models:[model]}}}));
  ipcMain.handle('spine:chat',async(e,p)=>{
    if(localOnly){report.unexpectedRequest=true;throw Error('No model calls during reuse')}
    if(!live||e.sender!==w.webContents||p.mode!=='chat'||p.modelId!==model||p.images?.length!==1||
       !p.images[0].dataUrl.startsWith('data:image/jpeg;base64,')||!trace||trace.called||++requests>2)throw Error('Out of scope');
    trace.called=true;
    const {input}=companionInput(p);
    trace.prompt=p.message;
    fs.writeFileSync(path.join(dir,trace.order+'-input.jpg'),Buffer.from(p.images[0].dataUrl.split(',')[1],'base64'));
    const t=performance.now();
    try{
      const result=await postRunningHubResponses({body:{model,input,temperature:.4,reasoning:{effort:'low'},max_output_tokens:COMPANION_OUTPUT_TOKENS},
        config:cfg,timeoutMs:60000,maxRetries:0,includeBillingIntegrity:true});
      trace.networkMs=Math.round(performance.now()-t);
      if(result.data.model!==model||result.data.status!=='completed'||result.data.finish_reason==='length')throw Error('Incomplete answer');
      const reply=result.data.output.flatMap(r=>r.content||[]).map(r=>r.text||'').join('');
      trace.reply=reply;
      return {ok:true,data:{reply}};
    }catch(error){trace.failure=error.status||error.name;return {ok:false};}
  });
  try{
    async function load(reopen){
    await w.loadFile(page);
    await w.webContents.insertCSS(fs.readFileSync(path.join(web,'xiaotao-art-agent.css'),'utf8'));
    const sw=await run("(()=>{const gl=document.createElement('canvas').getContext('webgl');return gl?.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL)})()");
    assert.match(sw||'',/swiftshader/i);
    report.renderer=sw;
    await run("window.electronAPI={captureFoartSessionGuard:()=>()=>document.body.isConnected&&!!window.testPort,companionPricing:async()=>({ok:true,policy:await testPort.policy()}),artAgentChat:async p=>{if(p.imageSessionGuard&&!p.imageSessionGuard())throw Error('stale');return testPort.submit(JSON.parse(JSON.stringify(p)))}};void 0");
    for(const name of ['spine-skeleton-editor.host','xiaotao-media-agent','xiaotao-prompt-source','xiaotao-upload','xiaotao-intent-reader','xiaotao-art-agent']){
      const code=fs.readFileSync(path.join(web,name+'.js'),'utf8');
      report.inputs[name]=hash(code);
      await run(code+'\n;void 0;\n//# sourceURL='+name+'.js');
    }
    const folder=await run("("+projectDirectory.toString()+")("+(reopen?'':JSON.stringify(project))+").then(folder=>{window.walletFolder=folder;return folder.name})");
    assert.equal(folder,'Wallet');
    return call(init,project,model,reopen);
    }
    if(previous)project.skeleton.text=fs.readFileSync(path.join(dir,'..',previous,'revision-2.json'),'utf8');
    report.setup=await load(false);
    await run('fixture.snapshot='+snapshot.toString()+';void 0');
    console.log('ready',report.setup);
    save();
    const start=performance.now();
    const base=await call(snapshot,true);
    picture('0',base.sheet);picture('0-frames',base.sprite);
    report.baseRenderMs=Math.round(performance.now()-start);
    report.setup.frames=base.frames;
    save();
    if(!live&&!previous)return;
    if(live)for(const message of [
      '这段中奖动画里钱袋弹起来有点软，奖励感不够，希望弹得更有劲，保留节奏和造型，你自己想办法优化。',
      '这版动画刚才钱袋的弹跳我认可，保持主体动作和节奏不变，背后的光芒太抢了，想让背光弱一点，你自己想办法优化。'
    ]){
      trace={message,order:report.rows.length+1,session:report.rows.length?'warm':'cold'};
      report.rows.push(trace);
      const {sprite,sheet,...timing}=await call(turn,message);
      Object.assign(trace,timing);
      console.log(trace.order,trace.answer?.slice(0,210),trace.error,trace.planMs,trace.visibleMs);
      save();
      if(!trace.copy)break;
      picture(trace.order,sheet);picture(trace.order+'-frames',sprite);
      const current=await run('fixture.api.json()');
      fs.writeFileSync(path.join(dir,'revision-'+trace.order+'.json'),JSON.stringify(current));
      trace.baseRetained=JSON.stringify(current.animations['中奖'])===JSON.stringify(base.json.animations['中奖']);
      save();
    }
    if(live){
      assert.equal(report.rows.length,2);
      const [a,b]=report.rows;
      assert.equal(a.timing?.mode,'bounce');assert.equal(b.timing?.mode,'backlight');
      assert.ok(a.baseRetained&&b.baseRetained&&a.visibleMs&&b.visibleMs);
      assert.equal(a.frames,base.frames);assert.equal(b.frames,base.frames);
      assert.equal(a.copy.name,b.copy.original);
      const one=JSON.parse(read('revision-1.json')),two=JSON.parse(read('revision-2.json'));
      assert.deepEqual(one.animations[a.copy.name],two.animations[a.copy.name]);
      assert.deepEqual(two.animations[a.copy.name].bones,two.animations[b.copy.name].bones);
      assert.deepEqual(base.json.animations['中奖'].slots,one.animations[a.copy.name].slots);
    }
    localOnly=true;
    report.memory={};
    async function say(key,message){
      const r=await call(turn,message);
      report.memory[key]={answer:r.answer,replyMs:r.replyMs};save();
      console.log(key,r.answer?.slice(0,110));assert.ok(r.answer&&!report.unexpectedRequest);
      return r.answer;
    }
    const names=await run('Object.keys(fixture.api.json().animations)');
    const first=names.at(-2),second=names.at(-1);
    if(previous){
      for(const [index,name] of ['中奖',first,second].entries()){
        await run('fixture.api.setAnim('+JSON.stringify(name)+')');
        const shot=await call(snapshot,true);
        picture(index+'-frames',shot.sprite);picture(index,shot.sheet);
      }
    }
    const percent=await run('Math.round(fixture.api.agentRatingSource().timing.bounce.peak*100)');
    const chosen=await say('approved','记住这版动画的弹跳力度');
    assert.ok(chosen.includes(percent+'%'));
    const bytes=await call(storeProject);
    fs.writeFileSync(path.join(dir,'Wallet.foart'),Buffer.from(bytes,'base64'));
    const loaded=await load(true);
    assert.equal(loaded.anim,'中奖');
    const before=await call(snapshot);
    picture('reopened',before.sheet);
    const use=await say('reuse','按工程标准复用弹跳力度');
    assert.ok(use.includes(percent+'%'));
    const after=await call(snapshot);
    const animation=await run('fixture.api.anim()');
    picture('reused',after.sheet);
    assert.notEqual(animation,'中奖');
    assert.deepEqual(after.json.animations[animation],after.json.animations[first]);
    assert.equal(hash(read('0.png')),hash(read('reopened.png')));
    assert.equal(hash(read('1.png')),hash(read('reused.png')));
    assert.notEqual(hash(read('0-frames.png')),hash(read('1-frames.png')));
    assert.notEqual(hash(read('1-frames.png')),hash(read('2-frames.png')));
    if(live)assert.deepEqual(before.json.animations[second],JSON.parse(read('revision-2.json')).animations[second]);
    const other={...project,skeleton:{...project.skeleton,text:read('skeleton.json').toString()}};
    await call(async source=>{
      await fixture.api.loadSource(source,{operation:'replace',noFolderAsk:true});
      fixture.api.setAnim('中奖');fixture.api.setTime(0);
    },other);
    const absent=await say('otherProject','按工程标准复用弹跳力度');
    assert.match(absent,/还没有记住/);
    assert.equal(await run('fixture.api.anim()'),'中奖');
    assert.deepEqual(await run('fixture.api.json().animations'),JSON.parse(read('skeleton.json')).animations);
    save();
  }finally{w.destroy()}
}
// A real private filesystem directory isolates this disposable copy. Only
// the two picker results are supplied. The editor serializes and reopens it.
async function projectDirectory(source){
  const root=await navigator.storage.getDirectory();
  const folder=await root.getDirectoryHandle('Wallet',{create:true});
  if(source){
    const file=await folder.getFileHandle('skeleton.png',{create:true});
    const stream=await file.createWritable();
    await stream.write(await (await fetch(source.images[0].dataUrl)).blob());await stream.close();
  }
  return folder;
}
async function storeProject(){
  const {api}=fixture,frame=document.querySelector('#novaflow-skeleton-editor-frame').contentWindow;
  const folder=fixture.folder;
  frame.showSaveFilePicker=()=>folder.getFileHandle('Wallet.foart',{create:true});
  frame.showDirectoryPicker=async()=>folder;
  const saved=await api.saveProjectFile({as:true,name:'Wallet'});
  if(!saved||saved.missing?.length)throw Error('Unresolved images in project file');
  const file=await (await folder.getFileHandle('Wallet.foart')).getFile();
  const url=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(file)});
  return url.split(',')[1];
}
async function init(project,model,reopen){
  const host=NovaFlowSkeletonEditor,api=await host.ready();
  const folder=window.walletFolder;
  if(reopen){
    const file=await folder.getFileHandle('Wallet.foart');
    await api.openProjectFile(await file.getFile(),file,{directory:{handle:folder}});
  }else await api.loadSource(project,{directory:{handle:folder},noFolderAsk:true});
  api.setAnim('中奖');api.setTime(0);
  const doc=document.querySelector('#novaflow-skeleton-editor-frame').contentDocument;
  const board=doc.getElementById('boardBtn');
  if(board.getAttribute('aria-pressed')!=='true')board.click();
  for(const id of ['boardW','boardH']){
    const input=doc.getElementById(id);input.value=460;input.dispatchEvent(new Event('change'));
  }
  const panel=NovaFlowXiaotaoArtAgent.panel,agent=panel.controller;
  panel.open();agent.setModel(model);await agent.refreshPricingPolicy();
  const form=document.querySelector('form.nf-xiaotao-compose');
  const input=form.querySelector('textarea'),status=document.querySelector('.nf-xiaotao-status');
  window.fixture={api,panel,agent,form,input,status,folder};
  await new Promise(r=>setTimeout(r,120));
  return {anim:api.anim(),active:host.active(),model:agent.state.modelId,form:form.offsetWidth,ready:agent.modelAvailable(model),timing:api.agentRatingSource()?.timing};
}
function snapshot(full=false){
  const {api}=fixture,scene=api.agentRatingSource().open();
  const c=document.createElement('canvas');c.width=1050;c.height=630;
  const g=c.getContext('2d');g.fillStyle='#11151d';g.fillRect(0,0,c.width,c.height);
  try{
    for(let i=0;i<15;i++){
      const at=Math.round(i*(scene.count-1)/14),x=i%5*210,y=Math.floor(i/5)*210;
      g.drawImage(scene.frame(at),x,y,210,210);g.fillStyle='white';g.font='13px sans-serif';g.fillText(String(at),x+9,y+21);
    }
    let sprite;
    if(full){
      const a=document.createElement('canvas');a.width=scene.width*5;a.height=scene.height*Math.ceil(scene.count/5);
      const brush=a.getContext('2d');
      // Composite the additive RGB over the viewing background before
      // PNG conversion drops zero-alpha colours.
      brush.fillStyle='#0c1015';brush.fillRect(0,0,a.width,a.height);
      for(let j=0;j<scene.count;j++)brush.drawImage(scene.frame(j),j%5*scene.width,Math.floor(j/5)*scene.height);
      sprite=a.toDataURL();
    }
    return {json:api.json(),sheet:c.toDataURL(),frames:scene.count,sprite};
  }finally{scene.dispose()}
}
app.whenReady().then(main).then(()=>app.quit(),e=>{console.log(e.stack?.slice(0,480));app.exit(1)});

async function turn(message){
  const {form,input,agent,status,api}=fixture;
  const before=api.anim(),prior=agent.state.messages.length;
  const method=api.agentPoseCopy?'agentPoseCopy':'agentRetimeCopy',raw=api[method];
  const result={firstMs:null,planMs:null,visibleMs:null,replyMs:null,events:[]};
  input.value=message;input.dispatchEvent(new Event('input',{bubbles:true}));
  const painted=()=>new Promise(ok=>requestAnimationFrame(()=>setTimeout(ok,0)));
  const start=performance.now(),ms=()=>Math.round(performance.now()-start);
  api[method]=function(timing){
    result.planMs=ms();result.timing=timing;
    const copy=raw.apply(this,arguments);result.appliedMs=ms();result.copy=copy;return copy;
  };
  try{
    form.requestSubmit();
    while(ms()<73000){
      await painted();
      const s=status.offsetWidth&&status.innerText.trim(),t=ms();
      if(s&&s!==result.events.at(-1)?.[1])result.events.push([t,s]);
      const answer=agent.state.messages.slice(prior).filter(m=>m.role==='assistant').at(-1)?.content||'';
      const log=document.querySelector('.nf-xiaotao-messages');
      const replied=answer&&log?.offsetWidth&&log.innerText.includes(answer.slice(0,6));
      if(result.firstMs==null&&(replied||/取样.*(?:亮度|亮区|亮部|帧差)|当前动画有.*(?:峰值为|独立背光)|动画.*关键帧.*(?:处|个)|运动变化.*帧/.test(s))){
        result.firstMs=t;result.firstText=replied?answer:s;
      }
      if(replied&&result.replyMs==null){result.replyMs=t;result.answer=answer}
      if(api.anim()!==before&&result.visibleMs==null&&NovaFlowSkeletonEditor.active()){
        const doc=document.querySelector('#novaflow-skeleton-editor-frame').contentDocument;
        if(doc.body.innerText.includes(api.anim()))result.visibleMs=t;
      }
      if(!agent.state.pending&&(replied||agent.state.error)&&(result.visibleMs||!result.copy||t-result.replyMs>1500))break;
    }
    if(result.copy){
      const {sprite,sheet,frames}=fixture.snapshot(true);
      Object.assign(result,{sprite,sheet,frames,renderedMs:ms()});
    }
    result.error=agent.state.error;
    return result;
  }finally{api[method]=raw}
}
