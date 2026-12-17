// Run from novaflow-web with the repository Electron binary. With no --live
// this checks local readiness only. --simple measures a non-billable edit.
// --baseline selects the Git renderer before the targeted latency changes.
// --series --count=2 --impact=open leaves timing and strength to the model.
// --impact=exact uses explicit targets instead. Both check a local complaint
// afterwards, with a hard cap of two network turns including failures.
// All timed turns enter through the actual panel form. No account or Foart
// settlement is exercised. The live model is contacted directly from main.
// Use --live only for an authorised RunningHub run. Each turn may cost credits.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url'),{execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const dir=path.resolve('.artifacts/peach-visual-timing-20261218');
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'peach-timing-'));
app.setPath('userData',scratch);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
for(const sw of ['disable-renderer-backgrounding','disable-background-timer-throttling','disable-backgrounding-occluded-windows'])app.commandLine.appendSwitch(sw);
const args=process.argv.slice(2);
const live=args.includes('--live'),baseline=args.includes('--baseline'),series=args.includes('--series');
const count=Number(args.find(s=>s.startsWith('--count='))?.slice(8)||1);
const quick=args.includes('--simple');
const impact=args.find(s=>s.startsWith('--impact='))?.slice(9);
if(impact!=null)assert.ok(series&&count===2&&!quick&&!baseline&&['exact','open'].includes(impact));
const id=args.find(s=>s.startsWith('--id='))?.slice(5)||String(Date.now());
assert.ok(!(series&&quick)&&!(quick&&live)&&Number.isSafeInteger(count)&&count>0&&count<=(series?3:5)&&/^[a-z0-9_-]{1,36}$/i.test(id));
const model='bytedance/doubao-seed-2.1-lite',ref='6f38dbed';
const read=name=>execFileSync('git',['show',ref+':novaflow-web/renderer/'+name],{maxBuffer:16e6,windowsHide:true});
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const msg='这个技能特效上次只提亮还是没劲，整段都很亮，斩击瞬间看不出明显的爆发，你自己想办法优化，保留月牙轮廓。';
const revisions=impact==='open'?[
  '这版技能特效上次只调亮没感觉，想要那种刀口一甩火星迸发的劲儿，保留月牙轮廓，你自己想办法优化。',
  '这版特效刚才的爆发我认可，保留起手和爆发，后面的余焰有点拖，想让它碎开熄灭得干脆点，你自己想办法优化。'
]:impact==='exact'?[
  '这个技能特效上次几乎没看到变化，保留月牙轮廓，先压暗蓄力再让火星从亮边迸发，爆发放在第11帧，强度96%，你自己想办法优化。',
  '这版特效刚才的爆发我认可，保留起手和爆发，从第22帧后让尾焰碎开，7帧内完全熄灭，你自己想办法优化。'
]:[msg,'这版特效刚才的爆发我认可，保留起手和爆发，后面有点拖泥带水，你自己想办法优化。','这版特效尾巴最后那点余光还是有点抢，你自己想办法优化。'];
const src=name=>import(pathToFileURL(path.resolve('packages/shared/src/'+name+'.mjs')).href);
const preload=path.join(scratch,'bridge.cjs');
fs.writeFileSync(preload,"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('testPort',{policy:()=>ipcRenderer.invoke('timing:policy'),submit:p=>ipcRenderer.invoke('timing:chat',p)});");
fs.writeFileSync(path.join(scratch,'board.html'),'<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#181818}</style><body></body>');
async function main(){
  const {companionInput}=await src('companion-chat');
  const {readRunningHubLlmConfig,postRunningHubResponses}=await src('runninghub-llm');
  const {companionPricingPolicy,COMPANION_OUTPUT_TOKENS}=await src('companion-pricing');
  const cfg={...readRunningHubLlmConfig(process.env),model};
  if(!cfg.apiKey||cfg.baseUrl!=='https://llm.runninghub.ai/v1')throw Error('No local RunningHub configuration');
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,id+'.json');
  if(fs.existsSync(file))throw Error('Refusing to overwrite previous timings');
  const w=new BrowserWindow({show:false,width:1450,height:950,webPreferences:{preload,offscreen:true,contextIsolation:true,backgroundThrottling:false,sandbox:true}});
  w.webContents.setFrameRate(60);
  let paints=0;
  w.webContents.on('paint',()=>{paints++});
  const run=s=>w.webContents.executeJavaScript(s);
  let trace,requests=0,localOnly=false;
  // Direct transport. This test has no website session, Foart balance or remote
  // project. Use the real pricing schema only to expose the selected model.
  ipcMain.handle('timing:policy',async()=>companionPricingPolicy({...cfg,configRevision:'1',
    pricingSnapshotReady:true,operationTextChatV3:true,operationVisionChatV3:true,
    creditConfig:{xiaotao_online:{enabled_models:[model]}}}));
  ipcMain.handle('timing:chat',async(e,p)=>{
    if(localOnly){trace.called=true;throw Error('Local comparison must not call the model')}
    if(quick||!live||e.sender!==w.webContents||p.mode!=='chat'||p.modelId!==model||p.images?.length!==1||
        !p.images[0].dataUrl.startsWith('data:image/jpeg;base64,')||!trace||trace.called||++requests>count)
      throw Error('Out of benchmark scope');
    trace.called=true;
    const {input}=companionInput(p);
    trace.promptSha=hash(p.message);trace.inputChars=p.message.length;trace.prompt=p.message;
    trace.imageSha=hash(p.images[0].dataUrl);trace.model=p.modelId;
    const t=performance.now();
    try{
      const result=await postRunningHubResponses({body:{model,input,temperature:.4,reasoning:{effort:'low'},max_output_tokens:COMPANION_OUTPUT_TOKENS},
        config:cfg,timeoutMs:60000,maxRetries:0,includeBillingIntegrity:true});
      trace.networkMs=Math.round(performance.now()-t);
      if(result.data.model!==model||result.data.status!=='completed'||result.data.finish_reason==='length')throw Error('Incomplete answer');
      const reply=result.data.output.flatMap(r=>r.content||[]).map(r=>r.text||'').join('');
      trace.responseChars=reply.length;trace.reply=reply;
      return {ok:true,data:{reply}};
    }catch(error){trace.networkMs=Math.round(performance.now()-t);trace.upstreamError=error.status||error.name;return {ok:false};}
  });
  try{
    const boot=performance.now();
    await w.loadFile(path.join(scratch,'board.html'));
    await w.webContents.insertCSS(read('xiaotao-art-agent.css').toString());
    await run("window.electronAPI={captureFoartSessionGuard:()=>()=>document.body.isConnected&&!!window.testPort,companionPricing:async()=>({ok:true,policy:await testPort.policy()}),artAgentChat:async p=>{if(p.imageSessionGuard&&!p.imageSessionGuard())throw Error('stale');return testPort.submit(JSON.parse(JSON.stringify(p)))}};void 0");
    const files=['aifx-template-maker.mp4','aifx-restyle-client','aifx-repaint-runtime','xiaotao-media-agent','xiaotao-prompt-source','xiaotao-upload','xiaotao-intent-reader','xiaotao-art-agent'];
    const sources={};
    for(const name of files){
      let code=baseline?read(name+'.js').toString():fs.readFileSync(path.join('renderer',name+'.js'),'utf8');
      sources[name]=hash(code);
      if(name==='aifx-repaint-runtime')code=code.replace('  window.NovaFlowAifxMvp = {','  window.timingFixture=state; window.NovaFlowAifxMvp = {');
      await run(code+'\n;void 0;\n//# sourceURL='+name+'.js');
    }
    const movie=read('aifx-styles/fire.mp4');
    const setup=await run('('+initBoard.toString()+')('+JSON.stringify(model)+','+JSON.stringify(movie.toString('base64'))+')');
    const frames=await run("(async()=>{let a=performance.now();const times=[];for(let i=0;i<5;i++){await new Promise(r=>requestAnimationFrame(r));const b=performance.now();times.push(Math.round(b-a));a=b}return times})()");
    Object.assign(setup,{raf:frames,paints});
    console.log('ready',setup);
    if(paints<1||frames.some(n=>n>120))throw Error('Offscreen renderer not painting at the expected rate');
    const report={id,model,ref:baseline?ref:'working renderer',baseline,series,quick,impact,video:hash(movie),sources,startupMs:Math.round(performance.now()-boot),setup,rows:[]};
    assert.equal(setup.model,model);
    assert.ok(setup.available&&setup.visible&&setup.encode&&setup.timing?.count===39);
    if(!live&&!quick)return;
    if(series){
      // Use one isolated, file-backed local project for the whole sequence.
      // No Foart account identity, project preference or credit is supplied.
      const manifest={projectId:crypto.randomUUID(),label:'火焰斩击',source:hash(movie)};
      fs.writeFileSync(path.join(dir,id+'-project.json'),JSON.stringify(manifest),{flag:'wx'});
      report.localProject=manifest;
      await run("window.localProject="+JSON.stringify(manifest)+";window.__NovaFlowArtGenerate={captureContext:()=>({projectId:localProject.projectId})};void 0");
    }
    for(let i=0;i<count;i++){
      if(series&&i>0&&!report.rows.at(-1)?.exportMs)break;
      trace={order:i+1,session:i?'warm':'cold'};
      const message=quick?'当前视频特效延后 2 帧':series?revisions[i]:msg;
      trace.message=message;
      const response=await run('('+measureTurn.toString()+')('+JSON.stringify(message)+','+(i>0&&!series)+','+quick+')');
      const {mp4,...data}=response;
      Object.assign(trace,data);
      if(mp4){const bytes=Buffer.from(mp4,'base64');trace.mp4Sha=hash(bytes);fs.writeFileSync(path.join(dir,id+'-'+(i+1)+'.mp4'),bytes,{flag:'wx'});}
      report.rows.push(trace);
      fs.writeFileSync(file,JSON.stringify(report,null,2));
      console.log(JSON.stringify({...trace,reply:undefined,proof:undefined,prompt:undefined,answer:trace.answer?.slice(0,48),firstText:trace.firstText?.slice(0,52)}));
    }
    if(impact){
      const [initial,follow]=report.rows;
      assert.equal(initial.edit?.mode,'burst');
      assert.equal(follow?.edit?.mode,'quench');
      assert.equal(initial.projectId,follow.projectId);
      assert.equal(initial.proof.resultHash,follow.proof.initialHash);
      assert.ok(initial.proof.originalRetained&&follow.proof.originalRetained);
      assert.ok(follow.proof.pixelChanges.length&&follow.proof.pixelChanges.every(n=>n>initial.edit.frame+12));
      if(impact==='exact'){
        assert.deepEqual([initial.edit.frame,initial.edit.percent,follow.edit.frame,follow.edit.radius],[10,96,21,7]);
        assert.ok(initial.proof.pixelChanges.includes(16));
      }
      // Simulate only the user's choice of playhead. Any attempted extra
      // model call is refused by the existing per-turn transport guard.
      await run('fixture.state.playhead=15');
      trace={};localOnly=true;
      const local=await run('('+measureTurn.toString()+')("没看到任何变化",false,false)');
      report.local={attempted:!!trace.called,answer:local.answer,visibleMs:local.replyMs,
        frame:await run('fixture.state.playhead+1'),candidates:local.candidates};
      fs.writeFileSync(file,JSON.stringify(report,null,2));
      console.log('local',report.local);
      assert.ok(!report.local.attempted&&local.candidates===follow.candidates);
      assert.match(local.answer,/已停在两版特效层差异最大/);
      assert.ok(follow.proof.pixelChanges.includes(report.local.frame));
    }
  }finally{w.destroy()}
}
app.whenReady().then(main).then(()=>app.quit(),e=>{console.log(String(e.stack||e).slice(0,600));app.exit(1)});

async function initBoard(model,base64){
  const fx=NovaFlowAifxMvp,state=window.timingFixture;
  await fx.open();
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  async function decode(url){
    const v=document.createElement('video');
    await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=()=>no(Error('decode'));v.src=url;});
    const frames=[];
    for(let i=0;i<Math.round(v.duration*24);i++){
      await new Promise((ok,no)=>{v.onseeked=ok;v.onerror=no;v.currentTime=(i+.35)/24});
      const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;
      c.getContext('2d',{willReadFrequently:true}).drawImage(v,0,0);frames.push(c);
    }
    return {frames,duration:v.duration};
  }
  const url='data:video/mp4;base64,'+base64;
  const {frames,duration}=await decode(url);
  const panel=NovaFlowXiaotaoArtAgent.panel,agent=panel.controller;
  const candidate={frames,result:{frames,videos:[url]},blend:'additive',seed:10,place:{x:0,y:0,w:1,h:1},view:{x:0,y:0,w:1,h:1}};
  const form=document.querySelector('form.nf-xiaotao-compose'),input=form.querySelector('textarea'),status=document.querySelector('.nf-xiaotao-status');
  async function reset(){
    agent.reset();
    const resource={id:'original',kind:'video',name:'火焰.mp4',thumb:document.createElement('canvas')};
    Object.assign(state,{activeResource:resource.id,resources:[resource],candidates:[candidate],selectedCandidate:0,
      result:candidate.result,resultFrames:frames,sourceFrames:[],motion:null,icon:null,previewMode:'compare',boardView:'effect',playhead:7});
    panel.open();agent.setModel(model);await agent.refreshPricingPolicy();
    await wait(90);
  }
  window.fixture={reset,fx,state,frames,decode,agent,form,input,status,wait};
  await reset();
  const data=await NovaFlowFxMp4.supported(240,240,24);
  return {model:agent.state.modelId,available:agent.modelAvailable(model),duration,frames:frames.length,
    width:form.offsetWidth,visible:!input.disabled&&form.offsetHeight>0,status:status.innerText,
    timing:fx.effectDynamics(),source:NovaFlowMediaAgent.editorRatingSource('effects')?.name,encode:data};
}

async function measureTurn(message,reset=true,quick=false){
  const {fx,state,frames,decode,agent,form,input,status,wait}=window.fixture;
  if(reset)await fixture.reset();
  if(!form.offsetWidth||input.disabled)throw Error('Panel not ready');
  if(quick){state.motion={offset:0};state.sourceFrames=frames;}
  const initial=state.resultFrames,original=state.selectedCandidate,prior=agent.state.messages.length;
  const result={events:[],uiMs:null,firstMs:null,planMs:null,visibleMs:null,exportMs:null};
  const visible=el=>el?.getClientRects().length&&el.offsetWidth>0&&el.offsetHeight>0;
  let done=false,submitted=false,confirmed=false,firstText='',lastEvent='',mp4='',output=null;
  const time=()=>Math.round(performance.now()-start);
  const afterFrame=()=>new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));
  input.value=message;input.dispatchEvent(new Event('input',{bubbles:true}));
  const name=quick?'agentShiftEffect':'agentShapeEffect';
  const native=fx[name];
  fx[name]=function(...args){result.applyMs=time();if(!quick)result.edit=args[0];return native.apply(this,args)};
  const start=performance.now();
  form.requestSubmit();result.syncMs=time();
  do{
    await afterFrame();
    const t=time();
    const s=visible(status)?status.innerText.trim():'';
    const rows=agent.state.messages.slice(prior);
    const answer=rows.filter(r=>r.role==='assistant').at(-1)?.content||'';
    const log=document.querySelector('.nf-xiaotao-messages');
    const rendered=visible(log)&&!!answer&&log.innerText.includes(answer.slice(0,6));
    if((s||rendered||input.disabled)&&result.uiMs===null)result.uiMs=t;
    if(s&&lastEvent!==s){
      result.events.push([t,s]);lastEvent=s;
    }
    // Never count generic waiting text or receipt of network bytes as feedback.
    if(result.firstMs===null&&(/取样.*(?:亮度|亮区|亮部|帧差)|(?:亮区|亮部|亮度).*\d+%/.test(s)||rendered)){
      result.firstMs=t;firstText=rendered?answer:s;
    }
    if(result.planMs===null&&(/(?:第\s*\d+\s*帧|选中.*区域)/.test(s)&&/增强|减弱|压暗|提亮/.test(s)||rendered&&/压暗|提亮|增强|衰减|优化空间/.test(answer)))result.planMs=t;
    if(!submitted&&state.selectedCandidate!==original&&state.resultFrames!==initial){
      const selected=state.refs.resourcesList.querySelector('[data-res-kind="layer"][data-active="1"] .aifx-res-name');
      if(visible(selected)&&visible(state.refs.root)&&selected.textContent.includes('特效')){
        submitted=true;result.visibleMs=t;result.label=selected.innerText;
        output=state.resultFrames;
        const [file]=await fx.agentFiles('video');
        if(!file?.blob?.size)throw Error('Empty file');
        result.exportMs=time();
        const dataUrl=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file.blob);});
        mp4=dataUrl.split(',')[1];
      }
    }
    if(rendered||agent.state.error){
      if(result.replyMs==null)result.replyMs=t;
      result.answer=answer;result.error=agent.state.error;
      if(!agent.state.pending&&!agent.state.applying&&!agent.state.generating)confirmed=true;
    }
    done=confirmed&&(submitted||(!agent.state.pending&&t>result.replyMs+180));
  }while(!done&&time()<72000);
  fx[name]=native;
  if(quick){result.offset=state.motion?.offset;if(result.offset===2&&confirmed)result.visibleMs=result.replyMs;}
  if(!confirmed)result.error=result.error||'No rendered reply before deadline';
  result.firstText=firstText;
  if(mp4){
    const video=await decode('data:video/mp4;base64,'+mp4);
    const at=(f)=>f.getContext('2d').getImageData(0,0,f.width,f.height).data;
    function mean(f){
      const p=at(f);let n=0;
      for(let j=160;j<240;j++)for(let i=80;i<160;i++){const k=(j*240+i)*4;n+=(p[k]*54+p[k+1]*183+p[k+2]*19)/256;}
      return Math.round(n/640)/10;
    }
    const signature=list=>list.map(mean);
    function compare(before,after){
      return before.flatMap((f,i)=>{
        const a=at(f),b=at(after[i]);return a.some((n,j)=>n!==b[j])?[i+1]:[];
      });
    }
    const hashFrames=async list=>{
      const bytes=new Uint8Array(list.length*240*240*4);list.forEach((f,i)=>bytes.set(at(f),i*240*240*4));
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
    };
    // Region is determined by the operation. Also retain the same lower
    // middle reference readings across all runs, even if the model moves it.
    const region=(f,zone)=>{
      const a=at(f);let sum=0,n=0;
      for(let y=0;y<240;y++)for(let x=0;x<240;x++){
        if(zone&&Math.floor(y/80)*3+Math.floor(x/80)+1!==zone)continue;
        const i=(y*240+x)*4;
        sum+=54*a[i]+183*a[i+1]+19*a[i+2];n++;
      }
      return Math.round(sum/n/25.6)/10;
    };
    const originalFrames=state.candidates[0].frames;
    const metrics=sequence=>sequence.map(f=>region(f,result.edit?.zone));
    const focus={initial:metrics(initial),edited:metrics(output),encoded:metrics(video.frames)};
    const changed=(a,b)=>a.flatMap((f,i)=>f===b[i]?[]:[i+1]);
    result.proof={focus,initialHash:await hashFrames(initial),resultHash:await hashFrames(output),originalHash:await hashFrames(originalFrames),
      pixelChanges:compare(initial,output),count:video.frames.length,duration:video.duration,source:signature(originalFrames),edit:signature(output),
      decoded:signature(video.frames),changed:changed(initial,output),fromOriginal:changed(originalFrames,output),
      originalRetained:originalFrames===frames&&state.candidates[original].frames===initial};
    result.mp4=mp4;
  }
  result.projectId=window.localProject?.projectId;result.activeResource=state.activeResource;
  result.selected=agent.state.modelId;result.candidates=state.candidates.length;
  return result;
}
