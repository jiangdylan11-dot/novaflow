// From novaflow-web, run with electron tests/e2e/xiaotao-effect-dynamics.electron.cjs
// Use the actual renderer, WebCodecs and local fire clip in an isolated session.
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),os=require('os'),assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'peach-fx-')));
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,offscreen:true}});
try{
const run=s=>w.webContents.executeJavaScript(s);
const page=path.join(app.getPath('userData'),'test.html');
fs.writeFileSync(page,'<!doctype html><html><body></body></html>');
await w.loadFile(page);
const inject=name=>run(fs.readFileSync('renderer/'+name+'.js','utf8'));
await inject('aifx-template-maker.mp4');
await inject('aifx-restyle-client');

const script=fs.readFileSync('renderer/aifx-repaint-runtime.js','utf8');
await run(script.replace('  window.NovaFlowAifxMvp = {','  window.fixture = state; window.NovaFlowAifxMvp = {'));
await inject('xiaotao-media-agent');

// Decode the same source used for commercial motion reviews.
const movie=fs.readFileSync('renderer/aifx-styles/fire.mp4','base64');
const data=await run(`(async()=>{
  const fx=NovaFlowAifxMvp,state=window.fixture,media=NovaFlowMediaAgent;
  await fx.open();
  window.decode=async url=>{
    const v=document.createElement('video');
    await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=()=>no(Error("decode"));v.src=url;});
    const frames=[];
    for(let i=0;i<Math.round(v.duration*24);i++){
      await new Promise((ok,no)=>{v.onseeked=ok;v.onerror=no;v.currentTime=(i+.35)/24});
      const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;
      c.getContext('2d',{willReadFrequently:true}).drawImage(v,0,0);frames.push(c);
    }
    return {frames,duration:v.duration}
  };
  const url='data:video/mp4;base64,${movie}';
  const {frames,duration}=await decode(url);
  const candidate={frames,result:{frames,videos:[url]},blend:'additive',seed:10,place:{x:0,y:0,w:1,h:1},view:{x:0,y:0,w:1,h:1}};
  const resource={id:'original',kind:'video',name:'火焰.mp4',thumb:document.createElement('canvas')};
  Object.assign(state,{activeResource:resource.id,resources:[resource],candidates:[candidate],selectedCandidate:0,result:candidate.result,resultFrames:frames,sourceFrames:[],
    motion:null,icon:null,previewMode:'compare',boardView:'effect',playhead:2});
  const before=media.editorRatingSource('effects');
  const proof=await media.captureFeedbackPreview('editor',before.current,{editorSource:before,timeline:true,dense:true,measureHighlights:true});
  window.sample={fx,state,media,candidate,before,duration,frames};
  return {timing:before.timing,duration,...proof,summary:media.motionText(proof.motion)}
})()`);

// Reopen the MP4 bytes that the export API actually returns.
const verify=async edit=>run(`(async()=>{
 const {fx,state,media,candidate,before,frames}=window.sample;
 const edit=${JSON.stringify(edit)};
 const result=await fx.agentShapeEffect(edit,before.current);
 const fresh=media.editorRatingSource('effects');
 const pair=media.editorRatingSource('effects',{revision:{before:before.key,after:fresh.key,zone:edit.zone}});
 if(!pair?.previous||pair.previous.open().frame(edit.frame)!==frames[edit.frame]||
    pair.open().frame(edit.frame)===frames[edit.frame])throw Error('Incorrect comparison pair');
 const sampleLayer=editorSource=>media.captureFeedbackPreview('editor',pair.current,{editorSource,timeline:true,dense:true,measureHighlights:true});
 const revised=await sampleLayer(pair),prior=await sampleLayer(pair.previous);
 if(revised.focus.zone!==8||prior.focus.zone!==8||revised.focus.means[3]<=prior.focus.means[3]+3||
    revised.focus.means[1]!==prior.focus.means[1])throw Error('Mismatched region or sample clock');
 const original=state.candidates.shift();state.selectedCandidate--;
 if(pair.current()||pair.previous.open())throw Error('Detached original is still available');
 state.candidates.unshift(original);state.selectedCandidate++;
 const next=fx.getState().generatedFrames;
 const [file]=await fx.agentFiles('video');
 const link=URL.createObjectURL(file.blob);
 const decoded=await decode(link);URL.revokeObjectURL(link);
 const data=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data;
 const measure=(c,z)=>{
   const a=data(c);let n=0,sum=0;
   for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
     if(z&&z!==1+3*Math.floor(3*y/c.height)+Math.floor(3*x/c.width))continue;
     const p=(x+y*c.width)*4;
     sum+=a[p]*.2126+a[p+1]*.7152+a[p+2]*.0722;n++;
   }
   return Number((sum/n).toFixed(3))
 }
 const i=edit.frame,z=edit.zone;
 // The software H.264 path can shift the entire region, even on
 // untouched frames. Compare against the same codec without any grading.
 const controlBytes=await NovaFlowFxMp4.encode({width:240,height:240,count:frames.length,fps:24,frameAt:j=>data(frames[j])});
 const controlLink=URL.createObjectURL(new Blob([controlBytes],{type:'video/mp4'}));
 const control=await decode(controlLink);URL.revokeObjectURL(controlLink);
 const stats=frames.map((c,j)=>[measure(c,z),measure(next[j],z),measure(decoded.frames[j],z),measure(control.frames[j],z)]);
 const changes=frames.flatMap((c,j)=>c===next[j]?[]:[j]);
 const unchangedOutside=[frames[i],next[i]].map(frame=>{
   const a=data(frame);
   return a.slice(0,candidate.frames[i].width*4*48);
 });
 const topUntouched=unchangedOutside[0].every((v,i)=>v===unchangedOutside[1][i]);
 const title=state.refs.resourcesList.querySelector('[data-res-kind="layer"][data-active="1"] .aifx-res-name')?.textContent;
 const sequence=await fx.agentFiles('seq');
 const rgba=await fx.exportRgbaFrames();
 return {result,duration:decoded.duration,count:decoded.frames.length,unchanged:frames===candidate.frames&&frames[i]===candidate.frames[i],same:before.current(),current:fresh.current(),playhead:state.playhead,changes,stats,topUntouched,title,sequence:sequence.length,rgba:rgba.length};
})()`);
assert.equal(data.timing.frames,39);
assert.equal(data.lightMap.length,12);
assert.match(data.lightMap[3],/中下/);
const edit={mode:'pulse',frame:10,radius:2,zone:8,percent:30};
const check=await verify(edit);
assert.deepEqual(check.changes,[8,9,10,11,12]);
assert.equal(check.result.index,2);
assert.match(check.title,/火焰_特效2.*局部增强/);
assert.equal(check.duration,data.duration);
assert.equal(check.count,39);
assert.equal(check.rgba,39);
assert.ok(check.sequence>12);
assert.ok(check.unchanged&&check.topUntouched&&!check.same&&check.current);
assert.equal(check.playhead,2);
const [initial,adjusted,encoded,control]=check.stats[10];
assert.ok(adjusted>initial+3&&encoded>control+3);
assert.ok(Math.abs((encoded-control)-(adjusted-initial))<1);
assert.ok(Math.abs(check.stats[6][3]-check.stats[6][2])<1);
assert.ok(Math.abs(encoded-adjusted)<2&&Math.abs(check.stats[6][0]-check.stats[6][2])<2);
const end=await run(`(async()=>{
 const {fx,state}=window.sample,now=state.candidates[1];
 const tail={mode:'tail',frame:20,percent:65};
 let blocked=0;
 for(const attempt of [{...tail,frame:38},{...tail,zone:6},{mode:'pulse',frame:1,radius:0,percent:10}]){
   try{await fx.agentShapeEffect(attempt,()=>true)}catch{blocked++}
 }
 now.looped=true;
 const unavailable=!fx.effectDynamics();
 now.looped=false;
 let calls=0;
 try{await fx.agentShapeEffect(tail,()=>++calls<6)}catch{blocked++}
 const kept=state.candidates.length===2&&state.selectedCandidate===1&&state.resultFrames===now.frames;
 const result=await fx.agentShapeEffect(tail,()=>true);
 const lum=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.reduce((n,v,i)=>n+(i%4===3?0:v),0);
 const source=state.resultFrames;
 const contrast=await fx.agentShapeEffect({mode:'accent',frame:10,radius:3,zone:8,percent:30},()=>true);
 const output=state.resultFrames;
 return {result,kept,unavailable,blocked,same:source[20]===now.frames[20],ratio:lum(source[33])/lum(now.frames[33]),
   accent:contrast.changed===8&&source[4]===output[4]&&source[13]===output[13]&&
     lum(output[7])<lum(source[7])&&lum(output[10])>lum(source[10])};
})()`);
assert.equal(end.blocked,4);
assert.ok(end.unavailable&&end.kept&&end.same&&end.ratio<0.7);
assert.equal(end.result.index,3);
assert.equal(end.accent,true);
const impact=await run(`(async()=>{
 const {fx,state,media,candidate,frames,before}=window.sample;
 Object.assign(state,{selectedCandidate:0,result:candidate.result,resultFrames:frames,playhead:15});
 const burst={mode:'burst',frame:10,percent:96},quench={mode:'quench',frame:21,radius:7};
 let rejected=0;
 for(const edit of [{...burst,frame:4},{...burst,frame:28},{...burst,percent:101},{...burst,zone:1},
  {...quench,frame:32},{...quench,radius:2},{...quench,percent:30}]){
   try{await fx.agentShapeEffect(edit,before.current)}catch{rejected++}
 }
 await fx.agentShapeEffect(burst,before.current);
 const first=media.editorRatingSource('effects'),sparks=state.resultFrames,focus=state.playhead;
 const pair=media.editorRatingSource('effects',{revision:{before:before.key,after:first.key}});
 state.playhead=27;
 const located=fx.agentShowEffectChange(pair);
 const selected=state.playhead;
 const select=async i=>{
   state.refs.resourcesList.querySelectorAll('[data-res-kind="layer"]')[i].click();
   await new Promise(resolve=>setTimeout(resolve,0));
   if(state.selectedCandidate!==i||state.playhead!==selected)throw Error('Frame changed across revisions');
 };
 await select(0);await select(state.candidates.length-1);
 const at=canvas=>canvas.getContext('2d').getImageData(0,0,240,240).data;
 const changed=(x,y)=>{const a=at(x),b=at(y);let n=0;
   for(let j=0;j<a.length;j+=4)if(Math.abs(a[j]-b[j])>32)n++;
   return n;
 };
 const energy=c=>at(c).reduce((n,v,i)=>n+(i%4===3?0:v),0);
 await fx.agentShapeEffect(quench,first.current);
 const stale=fx.agentShowEffectChange(pair),output=state.resultFrames;
 const [file]=await fx.agentFiles('video'),link=URL.createObjectURL(file.blob);
 const decoded=await decode(link);URL.revokeObjectURL(link);
 return {rejected,focus,selected,located,stale,tail:state.playhead,unchanged:sparks.slice(0,22).every((c,i)=>output[i]===c),
   before:sparks[4]===frames[4]&&sparks[22]===frames[22],duration:decoded.duration,
   dim:energy(decoded.frames[8])/energy(frames[8]),visible:changed(frames[15],decoded.frames[15]),
   debris:changed(sparks[25],decoded.frames[25]),dark:output.slice(28).every(c=>energy(c)===0),
   final:energy(decoded.frames[29])/energy(frames[29])};
})()`);
assert.equal(impact.rejected,7);
assert.equal(impact.focus,12);
assert.equal(impact.tail,26);
assert.equal(impact.located.at,28);
assert.ok(!impact.located.here&&!impact.located.subtle&&impact.located.best>=6&&impact.located.best<=22);
assert.equal(impact.selected+1,impact.located.best);
assert.equal(impact.stale,null);
assert.equal(impact.duration,data.duration);
assert.ok(impact.unchanged&&impact.before&&impact.dark&&impact.final<.03,JSON.stringify(impact));
assert.ok(impact.visible>1500&&impact.debris>500&&impact.dim<.55,JSON.stringify(impact));
console.log('PASS native burst and quench',impact);

console.log('PASS native fire clip, bounded pulse, original, PNG, MP4 decode, stale edit and tail',initial,adjusted,encoded);
 }finally{w.destroy()} }).then(()=>app.quit(),e=>{console.log(e.stack?.slice(0,540));app.exit(1)});
