// Run from novaflow-web with electron tests/e2e/xiaotao-visual-edit.electron.cjs
const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'foart-art-rating-')));
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
 try{
  const run=s=>w.webContents.executeJavaScript(s);
  await w.loadURL('data:text/html,<html><body></body></html>');
  // Seed an isolated renderer with a deterministic two-colour clip. Exercise
  // the native board component rather than duplicating its drawing math.
  const script=fs.readFileSync('renderer/aifx-repaint-runtime.js','utf8');
  await run(script.replace('  window.NovaFlowAifxMvp = {','  window.fixture = state; window.NovaFlowAifxMvp = {'));
  await run(fs.readFileSync('renderer/xiaotao-media-agent.js','utf8'));
  const result=await run(`(async()=>{
    const fx=NovaFlowAifxMvp,media=NovaFlowMediaAgent,state=window.fixture;
    await fx.open();
    const frame=color=>{const c=document.createElement('canvas');c.width=c.height=96;
      const g=c.getContext('2d');g.fillStyle=color;g.fillRect(0,0,96,96);return c};
    const blue=frame('#000040'),blank=frame('#000000'),red=frame('#600000');
    const frames=Array.from({length:24},(_,i)=>i===5?red:blank);
    const candidate={frames,place:{x:0,y:0,w:1,h:1},view:{x:0,y:0,w:1,h:1},id:'test'};
    Object.assign(state,{candidates:[candidate],selectedCandidate:0,result:{frames},resultFrames:frames,sourceFrames:[blue,blue],
      motion:{offset:0},previewMode:'compare',boardView:'effect',playhead:2});
    const pick=()=>media.editorRatingSource('effects',{composite:true});
    const sample=(s,i)=>Array.from(s.open().frame(i).getContext('2d').getImageData(224,224,1,1).data);
    const before=pick(),start=sample(before,5);
    const delta=fx.agentShiftEffect(2);
    const after=pick(),a=sample(after,5),b=sample(after,7);
    const proof=await media.captureFeedbackPreview('editor',after.current,{editorSource:after,dense:true,timeline:true});
    const playback=[state.playhead,state.boardView];
    let blocked=false;
    try{fx.agentShiftEffect(23)}catch{blocked=true}
    state.motion=null;state.icon={image:blue,w:96,h:96};
    const icon=pick(),overlay=sample(icon,5);
    state.icon={image:red,w:96,h:96};
    return {start,a,b,overlay,delta,peak:proof.motion.overlay,playback,blocked,old:before.current(),stable:after.current(),icon:icon.current(),count:proof.count};
  })()`);
  assert.deepEqual(result.start,[96,0,64,255]);
  assert.deepEqual(result.a,[0,0,64,255]);
  assert.deepEqual(result.b,result.start);
  assert.deepEqual(result.overlay,result.start);
  assert.deepEqual(result.playback,[2,'effect']);
  assert.equal(result.delta.to,2);
  assert.equal(result.blocked,true);
  assert.equal(result.old||result.stable||result.icon,false);
  assert.equal(result.count,12);
  assert.equal(result.peak.frame,7);
  assert.equal(result.peak.middle,100);
  // Keep the same local movie used for the commercial direction review.
  const movie=fs.readFileSync('renderer/aifx-styles/fire.mp4','base64');
  const motion=await run(`(async()=>{
    const blob=await (await fetch('data:video/mp4;base64,${movie}')).blob();
    window.NovaFlowAiSequenceAssetBridge={resolveVideoResource:async resourceId=>({resourceId,blob})};
    const proof=await NovaFlowMediaAgent.captureFeedbackPreview('fire',()=>true,{timeline:true,dense:true,measureHighlights:true});
    return proof.motion;
  })()`);
  assert.equal(motion.count,23);
  assert.ok(motion.axis);
  const positions=Array.from(motion.bands.matchAll(/(\d+)%/g),m=>Number(m[1]));
  assert.equal(positions.length,4);
  assert.ok(positions[0]<positions[1]&&positions[2]>positions[3],motion.bands);
  console.log('PASS movement in the fire clip',motion.bands);
  console.log('PASS effect offset, overlay, source identity and read-only timeline',result);
 }finally{w.destroy()}
}).then(()=>app.quit(),e=>{console.log(e.stack.slice(0,420));app.exit(1)});
