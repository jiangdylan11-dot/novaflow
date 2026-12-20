// Only the worker can derive pose guides from the submitted take and
// publish a verified full-length copy.
import {execFile} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {promisify} from 'node:util';
import {lstat, mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {foartRuntimeRoot} from './runtime-location.mjs';

const script=fileURLToPath(new URL('./h3/phrase.py',import.meta.url));
const motionScript=fileURLToPath(new URL('./h3/motion_repair.py',import.meta.url));
const spinScript=fileURLToPath(new URL('./h3/spin_transition.py',import.meta.url));
const amplitudeScript=fileURLToPath(new URL('./h3/amplitude.py',import.meta.url));
const holdScript=fileURLToPath(new URL('./h3/eye_hold.py',import.meta.url));
const run=promisify(execFile);
const maxBytes=64*1024*1024;

// Keep the first render identical to normal fl2v. Only a measured mismatch
// may spend a second pass, and both passes are checked against the source.
async function prepareAmplitude({p,refs,taskDir,comfy,signal,path,work}) {
  const endpoints=refs.filter(ref=>ref.kind==='image');
  requireTake(Array.isArray(p.images) && p.images.length===2 && refs.length===endpoints.length+1 &&
    new Set(p.images).size===endpoints.length && p.images.every(name=>endpoints.some(r=>r.name===name)) &&
    p.durationSeconds===p.revision.durationSeconds && Number.isInteger(p.durationSeconds) &&
    [p.width,p.height].every(x=>Number.isInteger(x)&&x>=128&&x<=2048) &&
    p.width*p.height<=2048*1152,'需要与原片相同的首尾两张图片、时长和画幅。');
  const timing=text=>text.match(/\d+(?:\.\d+)?–\d+(?:\.\d+)?s:|\(\d+\)/g);
  const a=timing(p.previous.modelPrompt),b=timing(p.revision.modelPrompt);
  requireTake(a?.length && JSON.stringify(a)===JSON.stringify(b) &&
    p.previous.modelPrompt!==p.revision.modelPrompt,'调幅不能改变原动作的时间分段或拍号。');
  const length=5+17*Math.ceil((24*p.durationSeconds-5)/17);
  const runReview=async stage=>JSON.parse(await execute([path,work,p.amplitude,String(p.width),String(p.height),
    String(length),stage],signal,amplitudeScript));
  await runReview('source');
  const images=[],renamed=new Map(),guides=[];
  async function upload(file,ext) {
    signal?.throwIfAborted();
    const info=await lstat(file);
    requireTake(info.isFile()&&info.size>0&&info.size<=maxBytes,'调幅参考帧不可用。');
    const name='nfweb-'+randomUUID()+ext;
    await comfy.uploadImage(name,await readFile(file));
    images.push(name);
    return name;
  }
  for(const {name} of endpoints) {
    requireTake(/^[a-zA-Z0-9][\w.-]{0,150}\.(png|jpg|jpeg|webp)$/i.test(name),'参考帧名称无效。');
    renamed.set(name,await upload(join(taskDir,'input',name),name.slice(name.lastIndexOf('.'))));
  }
  const options={mode:'fl2v',profile:p.profile,prompt:p.revision.modelPrompt,images:p.images.map(n=>renamed.get(n)),
    seed:p.seed,width:p.width,height:p.height,fps:24,steps:6,length,durationSeconds:p.durationSeconds,
    acceleration:p.acceleration==='off'?'off':'sage',outputPrefix:'video/retake-'+randomUUID()};
  let attempt=0,attached=false;
  return {options,images,guideGraph(graph) {
    requireTake(!attached && guides.length && graph[5]?.class_type==='MiniMaxH3ImageToVideo' &&
      graph[5].inputs.length===length && graph[9]?.class_type==='BasicGuider' && graph[3]?.class_type==='VAELoader',
      '当前首尾帧工作流不支持姿态纠正。');
    attached=true;
    const guider=graph[9].inputs;
    for(const [k,{image,frame}] of guides.entries()) {
      requireTake(!graph[100+k]&&!graph[200+k],'工作流节点冲突。');
      graph[100+k]={class_type:'LoadImage',inputs:{image}};
      graph[200+k]={class_type:'MiniMaxH3AddGuide',inputs:{positive:guider.conditioning,
        latent:['5',1],vae:['3',0],image:[String(100+k),0],frame_idx:frame}};
      guider.conditioning=[String(200+k),0];
    }
  },async finish(bytes) {
    signal?.throwIfAborted();
    requireTake((attempt===0||attempt===1&&attached)&&bytes?.length<=maxBytes,'调幅纠正次数或文件大小超限。');
    const stage=++attempt===1?'candidate':'corrected';
    await writeFile(join(work,stage+'.mp4'),bytes,{flag:'wx'});
    const result=await runReview(stage);
    if(attempt===1 && result.frames?.length) {
      requireTake(result.frames.length<=24,'参考帧过多。');
      for(const frame of result.frames) {
        requireTake(Number.isInteger(frame)&&frame>0&&frame<length-1,'参考帧越界。');
        guides.push({frame,image:await upload(join(work,frame+'.png'),'.png')});
      }
      return {retry:{...options,outputPrefix:'video/retake-'+randomUUID()},issues:result.reason};
    }
    requireTake(result.accepted===true,result.reason||'调幅未能保留原动作节奏。');
    return {bytes:await readFile(join(work,'verified.mp4')),metrics:{attempt,amplitude:p.amplitude,...result.metrics}};
  }};
}
function requireTake(condition, reason) {
  if (!condition) throw new Error('局部重拍未通过，已保留原片。'+reason);
}
async function execute(args,signal,file=script) {
  const exe=join(foartRuntimeRoot(),'engine','python','python.exe');
  try {
    const {stdout}=await run(exe,['-I','-X','utf8',file,...args],{signal,windowsHide:true,timeout:120000,maxBuffer:65536});
    return stdout.trim();
  } catch(error) {
    if(signal?.aborted) throw error;
    const reason=/ValueError: ([^\r\n]{1,100})/.exec(error.stderr||'')?.[1];
    requireTake(false,reason||'请检查算力节点的视频处理环境。');
  }
}
export async function prepareRetake({parameters:p,refs,taskDir,comfy,signal,allowMotionRepair=false}) {
  const spin=p.spinTransition;
  const scaling=p.amplitude!==undefined;
  const fix=p.phraseCorrection;
  if(fix!==undefined)requireTake(allowMotionRepair && ['hold','redraw','restoreGaze'].includes(fix?.kind) &&
    !scaling && spin===undefined && !p.motionRepair && p.beat===undefined && !p.settleEarlier &&
    !p.loras?.length && JSON.stringify(fix).length<=1500,'仅支持已核对的单段反馈纠正。');
  if(scaling)requireTake(allowMotionRepair && ['smaller','larger'].includes(p.amplitude) &&
    spin===undefined && p.motionRepair===undefined && p.phrase===undefined && p.beat===undefined &&
    !p.settleEarlier && !p.loras?.length,'调幅纠正仅支持本机开发环境的整段改稿。');
  if (spin!==undefined) {
    requireTake(allowMotionRepair && ['entry','exit','both'].includes(spin) && !p.motionRepair &&
      p.beat===undefined && p.phrase===undefined,'旋转衔接仅支持本机开发环境自动定位，不能指定拍号或分段。');
  }
  if(p.motionRepair){
    requireTake(allowMotionRepair,'连续参考精修仅在本机开发环境可用。');
    return prepareMotionRepair({parameters:p,refs,taskDir,comfy,signal});
  }
  requireTake(p.mode==='phrase_retake' && p.profile==='h3_original' && p.fps===24 &&
    Number.isSafeInteger(p.seed) && p.seed>=0 && p.steps===6 && (scaling || spin!==undefined || Number.isInteger(p.phrase)) &&
    p.durationSeconds===p.previous?.durationSeconds && typeof p.durationSeconds==='number' &&
    p.durationSeconds>=1 && p.durationSeconds<=10,'需要原版 H3、24 fps、6 步及原片参数。');
  const sources=scaling?refs?.filter(ref=>ref.kind==='video'):refs;
  requireTake(sources?.length===1 && sources[0].kind==='video' && sources[0].name===p.source &&
    /^retake-[a-f0-9-]{36}\.mp4$/.test(p.source),'请指定当前任务的原片。');
  for (const plan of [p.previous,p.revision]) {
    requireTake(plan?.h3Mode==='first_last' && Array.isArray(plan.actingCues) &&
      plan.actingCues.length<=8 && typeof plan.modelPrompt==='string' && typeof plan.displayPrompt==='string' &&
      JSON.stringify(plan).length<=30000,'动作稿或时间标记缺失。');
  }
  const path=join(taskDir,'input',p.source);
  const file=await lstat(path);
  requireTake(file.isFile() && file.size>24 && file.size<=maxBytes,'仅支持 64 MB 内的 MP4。');
  const original=await readFile(path);
  requireTake(original.toString('ascii',4,8)==='ftyp' && createHash('sha256').update(original).digest('hex')===p.sha256,
    '原片内容发生变化。');
  const work=join(taskDir,'retake-'+randomUUID()),dir=join(work,'shot');
  await mkdir(work);
  if(scaling)return prepareAmplitude({p,refs,taskDir,comfy,signal,path,work});
  const before=join(work,'before.json'),after=join(work,'after.json');
  await writeFile(before,JSON.stringify(p.previous));
  await writeFile(after,JSON.stringify(p.revision));
  const prepare=['prepare',path,before,after,String(p.phrase),dir];
  if(p.visualRange!==undefined){
    const range=p.visualRange;
    requireTake(Array.isArray(range)&&range.length===2&&range.every(Number.isSafeInteger)&&
      range[0]>=0&&range[1]-range[0]>=4&&range[1]-range[0]<=72&&spin===undefined&&
      p.beat===undefined&&!p.settleEarlier,'局部画面边界无效。');
    prepare.push('--anchors',...range.map(String));
  }
  if(fix?.kind==='redraw'){
    requireTake(typeof fix.action==='string' && /^[a-zA-Z][a-zA-Z .,;:!?'’()–-]{32,480}$/.test(fix.action),
      '纠正动作描述无效。');
    prepare.push('--correction',fix.action);
  }
  if (p.beat!==undefined) {
    requireTake(Number.isInteger(p.beat) && p.beat>0 && p.beat<=16,'拍号无效。');
    prepare.push('--beat',String(p.beat));
  }
  const observation=spin
    ? JSON.parse(await execute([path,before,after,spin,dir],signal,spinScript))
    : null;
  if (!spin) await execute(prepare,signal);
  if(fix){
    const meta=JSON.parse(await readFile(join(dir,'source.json'),'utf8'));
    const shot=JSON.parse(await readFile(join(dir,'shot.json'),'utf8'));
    requireTake(fix.lo===meta.lo && fix.hi===meta.hi && shot.width===p.width && shot.height===p.height &&
      shot.length>=5 && shot.length<=73,'复核区间与原片不一致。');
    if(fix.kind==='hold'||fix.kind==='restoreGaze'){
      if(fix.kind==='restoreGaze')requireTake(p.visualRange&&p.phrase===1&&meta.hi<=48&&meta.hi-meta.lo<=36,
        '眼神纠正需要开场动作内可核对的前后边界。');
      const request=join(work,'hold.json');
      await writeFile(request,JSON.stringify(fix),{flag:'wx'});
      const metrics=JSON.parse(await execute([path,dir,request],signal,holdScript));
      const held=join(dir,'held.mp4');
      requireTake(metrics.total===meta.frames && metrics.changed<=(fix.kind==='restoreGaze'?35:11) && (await lstat(held)).size<=maxBytes,
        '眼部改动范围不明确。');
      return {images:[],localCopy:{metrics,bytes:await readFile(held)}};
    }
  }
  const images=[];
  async function stage(folder) {
    const shot=JSON.parse(await readFile(join(folder,'shot.json'),'utf8'));
    requireTake(shot.width===p.width && shot.height===p.height && shot.length>=5 && shot.length<=73,
      '分辨率发生变化或片段超出可重拍长度。');
    const pair=[];
    for (const side of ['start','end']) {
      signal?.throwIfAborted();
      const name='nfweb-'+randomUUID()+'-'+side+'.png';
      await comfy.uploadImage(name,await readFile(join(folder,side+'.png')));
      images.push(name);
      pair.push(name);
    }
    return {...shot,images:pair,profile:p.profile,steps:p.steps,seed:p.seed,
      acceleration:p.acceleration==='off'?'off':'sage',outputPrefix:'video/retake-'+randomUUID()};
  }
  const options=await stage(dir);
  const exit=spin==='both' ? await stage(join(dir,'exit')) : null;
  let entry;
  return {options,images,...(observation ? {observation} : {}),async finish(bytes) {
    signal?.throwIfAborted();
    const folder=entry ? join(dir,'exit') : dir;
    const input=entry ? join(dir,'review.mp4') : path;
    const render=join(folder,'segment.mp4');
    await writeFile(render,bytes,{flag:'wx'});
    const metrics=JSON.parse(await execute(['join',input,folder,render,'--match-flat',
      ...(p.settleEarlier===true?['--settle-earlier']:[])],signal));
    if (observation) {
      const [first,last]=observation.protected;
      const [lo,hi]=metrics.anchors;
      requireTake(metrics.total===observation.frames && metrics.retained===metrics.total-20 &&
        (spin==='exit' || entry ? lo===last : hi===first),'衔接重拍涉及保护段。');
      if (!entry && spin!=='exit') await execute(['check-entry',dir],signal,spinScript);
      metrics.observation=observation;
    }
    const result=join(folder,'review.mp4');
    requireTake(metrics.seams.length===2 && (await lstat(result)).size<=maxBytes,'局部改稿超出交付范围。');
    if (exit && !entry) {
      await execute(['link-exit',dir],signal,spinScript);
      entry=metrics;
      return {retry:exit};
    }
    if (entry) {
      metrics.entry=entry;
      metrics.retained-=metrics.total-entry.retained;
      metrics.changed+=entry.changed;
    }
    return {bytes:await readFile(result),metrics};
  }};
}

// Development only. The caller must opt in to a single retry on the
// owner's loopback compute node. Quality failures never publish a partial.
async function prepareMotionRepair({parameters:p,refs,taskDir,comfy,signal}) {
  const repair=p.motionRepair;
  requireTake(Array.isArray(repair.candidates) && Array.isArray(repair.hashes) &&
    new Set(repair.hashes).size===3,'请使用三条内容不同的视频。');
  const input=[p.source,...repair.candidates];
  requireTake(p.profile==='h3_original' && p.mode==='phrase_retake' && p.fps===24 && p.steps===6 &&
    Number.isSafeInteger(p.seed) && p.seed>=0 && Number.isInteger(p.width) && Number.isInteger(p.height) &&
    Math.min(p.width,p.height)>=32 && Math.max(p.width,p.height)<=2048 &&
    Number.isFinite(p.durationSeconds) && p.durationSeconds>=1 && p.durationSeconds<=10 &&
    input.length===3 && new Set(input).size===3 && refs.length===3 &&
    repair.retries===1 && ['strike','settle'].includes(repair.action) && ['left','right'].includes(repair.side) &&
    Number.isInteger(repair.first) && Number.isInteger(repair.last) &&
    repair.first>=2 && repair.last-repair.first>=5 && repair.last-repair.first<=19 &&
    typeof p.prompt==='string' && p.prompt.length>0 && p.prompt.length<=2500 &&
    repair.hashes?.length===3,'局部动作参数无效。');
  const names=[];
  for(const [i,name] of input.entries()){
    signal?.throwIfAborted();
    requireTake(typeof name==='string' && /^[a-zA-Z0-9_-]{1,160}\.mp4$/i.test(name) &&
      refs.some(r=>r.kind==='video' && r.name===name),'视频参考丢失。');
    const file=join(taskDir,'input',name);
    const stat=await lstat(file);
    requireTake(stat.isFile() && stat.size>24 && stat.size<=maxBytes,'视频文件过大。');
    const bytes=await readFile(file);
    requireTake(bytes.toString('ascii',4,8)==='ftyp' &&
      createHash('sha256').update(bytes).digest('hex')===repair.hashes[i],'提交的视频已变化。');
    names.push(file);
  }
  const work=join(taskDir,'motion-'+randomUUID());
  await mkdir(work);
  const [source,...takes]=names;
  await writeFile(join(work,'input.json'),JSON.stringify({source,takes,sha:repair.hashes[0],
    width:p.width,height:p.height,first:repair.first,last:repair.last,action:repair.action,
    side:repair.side,duration:p.durationSeconds}));
  const plan=async step=>JSON.parse(await execute([work,String(step)],signal,motionScript));
  const first=await plan('prepare');
  const images=[],videos=[];
  for(const file of ['start.png','end.png']){
    const name='nfweb-'+randomUUID()+'-'+file;
    await comfy.uploadImage(name,await readFile(join(work,'shot',file)));
    images.push(name);
  }
  for(const file of takes){
    const name='nfweb-'+randomUUID()+'.mp4';
    await comfy.uploadImage(name,await readFile(file));
    videos.push(name);
  }
  let attempt=1;
  const build=({windows})=>({mode:'r2v',profile:p.profile,width:p.width,height:p.height,fps:24,
    seed:p.seed,steps:6,length:22,acceleration:p.acceleration==='off'?'off':'sage',prompt:p.prompt,
    referenceImages:images,referenceVideos:windows.map(w=>videos[w.source]),
    motionWindows:windows.map(({start,at})=>({start,at})),
    outputPrefix:'video/repair-'+randomUUID()});
  return {options:build(first),images:[...images,...videos],async finish(bytes){
    signal?.throwIfAborted();
    const dir=join(work,'try'+attempt);
    await mkdir(dir);
    await writeFile(join(dir,'segment.mp4'),bytes,{flag:'wx'});
    const verdict=await plan(attempt);
    if(attempt===1 && verdict.retry && !verdict.accepted){
      attempt++;
      return {retry:build(verdict.retry),issues:verdict.issues};
    }
    const reasons={opposite:'另一侧抢动',eye:'眼部遮挡风险',continuity:'轮廓或亮度跳变',direction:'头身方向异常',
      effort:'发力不足或停顿',seam:'衔接不连续',settle:'重心未自然回落',restrike:'重复发力',
      noAlternative:'没有另一组可安全衔接的动作参考'};
    requireTake(verdict.accepted===true,(verdict.issues||[]).map(k=>reasons[k]||k).join('、'));
    const result=join(dir,'review.mp4');
    requireTake(verdict.metrics?.seams?.length===2 && (await lstat(result)).size<=maxBytes,'局部改稿未通过复核。');
    return {bytes:await readFile(result),metrics:{...verdict.metrics,attempt}};
  }};
}
