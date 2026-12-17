// The browser supplies one already-rendered take. Only the worker can derive
// the two new LoadImage resources and publish a verified *full-length* copy.
import {execFile} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {promisify} from 'node:util';
import {lstat, mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {foartRuntimeRoot} from './runtime-location.mjs';

const script=fileURLToPath(new URL('./h3/phrase.py',import.meta.url));
const run=promisify(execFile);
const maxBytes=64*1024*1024;
function requireTake(condition, reason) {
  if (!condition) throw new Error('局部重拍未通过，已保留原片。'+reason);
}
async function execute(args,signal) {
  const exe=join(foartRuntimeRoot(),'engine','python','python.exe');
  try {
    const {stdout}=await run(exe,['-I','-X','utf8',script,...args],{signal,windowsHide:true,timeout:120000,maxBuffer:65536});
    return stdout.trim();
  } catch(error) {
    if(signal?.aborted) throw error;
    const reason=/ValueError: ([^\r\n]{1,100})/.exec(error.stderr||'')?.[1];
    requireTake(false,reason||'请检查算力节点的视频处理环境。');
  }
}
export async function prepareRetake({parameters:p,refs,taskDir,comfy,signal}) {
  requireTake(p.mode==='phrase_retake' && p.profile==='h3_original' && p.fps===24 &&
    Number.isSafeInteger(p.seed) && p.seed>=0 && p.steps===6 && Number.isInteger(p.phrase) &&
    p.durationSeconds===p.previous?.durationSeconds && typeof p.durationSeconds==='number' &&
    p.durationSeconds>=1 && p.durationSeconds<=10,'需要原版 H3、24 fps、6 步及原片参数。');
  requireTake(refs?.length===1 && refs[0].kind==='video' && refs[0].name===p.source &&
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
  const before=join(work,'before.json'),after=join(work,'after.json');
  await writeFile(before,JSON.stringify(p.previous));
  await writeFile(after,JSON.stringify(p.revision));
  await execute(['prepare',path,before,after,String(p.phrase),dir],signal);
  const shot=JSON.parse(await readFile(join(dir,'shot.json'),'utf8'));
  requireTake(shot.width===p.width && shot.height===p.height && shot.length>=5 && shot.length<=73,
    '分辨率发生变化或片段超出可重拍长度。');
  const images=[];
  for (const side of ['start','end']) {
    signal?.throwIfAborted();
    const name='nfweb-'+randomUUID()+'-'+side+'.png';
    await comfy.uploadImage(name,await readFile(join(dir,side+'.png')));
    images.push(name);
  }
  const options={...shot,images,profile:p.profile,steps:p.steps,seed:p.seed,
    acceleration:p.acceleration==='off'?'off':'sage',outputPrefix:'video/retake-'+randomUUID()};
  return {options,images,async finish(bytes) {
    signal?.throwIfAborted();
    const render=join(work,'segment.mp4');
    await writeFile(render,bytes,{flag:'wx'});
    const metrics=JSON.parse(await execute(['join',path,dir,render,'--match-flat'],signal));
    const result=join(dir,'review.mp4');
    requireTake(metrics.seams.length===2 && (await lstat(result)).size<=maxBytes,'局部改稿超出交付范围。');
    return {bytes:await readFile(result),metrics};
  }};
}
