// Run from novaflow-web with electron tests/e2e/xiaotao-art-rating.electron.cjs
const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'foart-art-rating-')));
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
 try{
  await w.loadFile(path.resolve('renderer/spine-skeleton-editor.html'));
  const run=code=>w.webContents.executeJavaScript(code);
  await run(fs.readFileSync('renderer/xiaotao-media-agent.js','utf8'));
  const result=await run(`(async()=>{
    while(!window.NovaFlowSkeletonEditorAPI)await new Promise(ok=>setTimeout(ok,30));
    const api=NovaFlowSkeletonEditorAPI,lab=__SkeletonLab,media=NovaFlowMediaAgent;
    const c=document.createElement('canvas');c.width=128;c.height=80;
    const g=c.getContext('2d');g.fillStyle='#e8b464';g.fillRect(0,0,128,80);
    const json={skeleton:{spine:'3.8.99'},bones:[{name:'root'}],slots:[{name:'body',bone:'root',attachment:'picture'}],
      skins:[{name:'default',attachments:{body:{picture:{width:128,height:80}}}}],
      animations:{idle:{bones:{root:{rotate:[{time:0,angle:0},{time:.5,angle:55},{time:1,angle:0}]}}}}};
    await api.loadSource({skeleton:{fileName:'rating.json',text:JSON.stringify(json)},images:[{fileName:'picture.png',dataUrl:c.toDataURL()}]},{operation:'append'});
    api.setAnim('idle');
    const state=()=>JSON.stringify([api.json(),lab.state.history.length,lab.state.frame,lab.state.anim]);
    const before=state(),source=api.agentRatingSource();
    const proof=await media.captureFeedbackPreview('editor',source.current,{editorSource:source,measureHighlights:true});
    const dense=await media.captureFeedbackPreview('editor',source.current,{editorSource:source,measureHighlights:true,dense:true});
    const stable=before===state()&&source.unchanged();
    const prior=JSON.stringify(api.json().animations.idle);
    const segmented=api.agentRetimeCopy({anchor:.5,at:.4});
    const keys=api.json().animations[segmented.name].bones.root.rotate;
    const timing=[source.timing.keys.includes(15),keys[1].time,keys.at(-1).time,JSON.stringify(api.json().animations.idle)===prior];
    api.undo();
    const copy=api.agentRetimeCopy({seconds:1.5});
    const retime=[api.anim()===copy.name,api.json().animations[copy.name].bones.root.rotate[1].time,
      JSON.stringify(api.json().animations.idle)===prior];
    api.undo();
    retime.push(api.anim()==='idle'&&!api.json().animations[copy.name],JSON.stringify(api.json().animations.idle)===prior);
    const audio=new AudioBuffer({length:48000,sampleRate:48000,numberOfChannels:2});
    const left=audio.getChannelData(0),right=audio.getChannelData(1);
    for(let i=0;i<left.length;i++)left[i]=right[i]=.4*Math.sin(2*Math.PI*440*i/48000);
    const report=()=>media.audioReport({buffer:audio,name:'test',loopable:true},()=>true);
    const clean=await report();
    for(let i=0;i<right.length;i++)right[i]=-left[i];
    const inverted=await report();
    left.fill(1,0,1500);
    const clipped=await report();
    return {timing,retime,stable,dense:dense.motion,count:proof.count,times:proof.times,highlights:proof.highlights,clean,inverted,clipped};
  })()`);
  assert.deepEqual(result.retime,[true,.75,true,true,true]);
  assert.deepEqual(result.timing,[true,.4,1,true]);
  assert.equal(result.stable,true);
  assert.equal(result.count,12);
  assert.ok(result.dense.count>12);
  assert.ok(result.dense.peak>0);
  assert.equal(result.times[0],0);
  assert.ok(result.times.at(-1)>.9);
  assert.ok(result.highlights[0]>0);
  assert.match(result.clean,/100 \/ 100/);
  assert.match(result.inverted,/相位/);
  assert.match(result.clipped,/过载/);
  console.log('PASS Spine sampling and AudioBuffer checks',result.times,result.highlights);
 }finally{w.destroy();}
}).then(()=>app.quit(),e=>{console.error(String(e).slice(0,460));app.exit(1)});
