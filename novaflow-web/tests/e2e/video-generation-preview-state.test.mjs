import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const bundle = await readFile(new URL('../../renderer/assets/index-BbIa-2NM.js', import.meta.url), 'utf8');
const setterStart = bundle.indexOf('aiSeqJob:De,setAiSeqJob:') + 'aiSeqJob:De,setAiSeqJob:'.length;
const setterSource = bundle.slice(setterStart, bundle.indexOf(',aiSeqComfyProgress:ke', setterStart));
const runStart = bundle.indexOf('j=async nfH3SubmitOptions=>') + 2;
const runSource = bundle.slice(runStart, bundle.indexOf(',M=async e=>', runStart));

test('preview loading cannot replace an active generation job, including delayed React updates', () => {
  const Fe = { generationActive: true };
  let job = { state: 'running', message: 'sampling', promptId: 'current-task' };
  const updates = [];
  const setPreviewJob = new Function('Fe', 'Oe', `return (${setterSource})`)(Fe, update => updates.push(update));
  for (const state of ['running', 'done', 'error']) setPreviewJob({ state, message: 'preview' });
  assert.equal(updates.length, 0);
  assert.equal(job.promptId, 'current-task');
  Fe.generationActive = false;
  setPreviewJob({ state: 'done', message: 'preview loaded' });
  Fe.generationActive = true;
  assert.equal(updates.shift()(job), job);
  Fe.generationActive = false;
  setPreviewJob({ state: 'done', message: 'preview loaded' });
  job = updates.shift()(job);
  assert.equal(job.message, 'preview loaded');
});

test('a second video submit cannot replace the first run token; failed preparation releases the guard', async () => {
  let resolveCheck;
  let checks = 0;
  const jobs = [];
  const e = {
    aiSeqMode: 'minimax_h3_local', aiSeqRunTokenRef: { current: 0 },
    aiSeqComfyWsRef: { current: null }, setAiSeqComfyProgress() {},
    setAiSeqJob(job) { jobs.push(job); }
  };
  const run = new Function('e', 'O', 'fetch', 'window', `return (${runSource})`)(e, () => {
    checks++;
    return new Promise(resolve => { resolveCheck = resolve; });
  }, async () => ({}), { electronAPI: {}, NovaFlowAiSequenceBoardFps: { beginImport: () => ({}) } }); // board fps import ticket (ai-sequence-board-fps)
  const first = run();
  await new Promise(resolve => setImmediate(resolve));
  await run();
  assert.equal(checks, 1);
  assert.equal(e.aiSeqRunTokenRef.current, 1);
  assert.equal(e.aiSeqRunTokenRef.generationActive, true);
  resolveCheck({ ok: false, message: 'runtime unavailable' });
  await first;
  assert.equal(e.aiSeqRunTokenRef.generationActive, false);
  assert.equal(jobs.at(-1).state, 'error');
  const retry = run();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(checks, 2);
  assert.equal(e.aiSeqRunTokenRef.current, 2);
  resolveCheck({ ok: false });
  await retry;
  assert.equal(e.aiSeqRunTokenRef.generationActive, false);
});
test('video batch runs sequentially, varies seeds, stops on cancellation or failure and rejects invalid counts',async()=>{
  const seed=runSource.slice(runSource.indexOf('let d=(()=>{if(!e.aiSeqRandomSeedEnabled)'),runSource.indexOf('let g=nfH3Mode?'))
  assert.match(seed,/nfBatchSeeds/)
  // Exercise the shipped batch controller and seed selection with a simulated generation boundary.
  const source=runSource.slice(0,runSource.indexOf('  async function nfGenerateOne'))+
    'async function nfGenerateOne(e,options,nfBatchSeeds){e.aiSeqRunTokenRef.current++;'+seed+'await generate(e,d)}}'
  async function simulate(count,action,random=false){
    const jobs=[],seeds=[],display=[]
    const context={aiSeqMode:'minimax_h3_local',aiSeqRunTokenRef:{current:0},
      aiSeqSeedInput:'2147483647',aiSeqRandomSeedEnabled:random,clampInt:n=>n,
      setAiSeqSeedInput:n=>display.push(n),setAiSeqJob:j=>jobs.push(j)}
    let active=0
    const generate=async(e,seed)=>{
      assert.equal(++active,1)
      seeds.push(seed)
      await Promise.resolve()
      active--
      if(seeds.length===2&&action==='cancel'){e.aiSeqRunTokenRef.current++;return}
      if(seeds.length===2&&action==='error'){e.setAiSeqJob({state:'error',message:'failed'});return}
      e.setAiSeqJob({state:'done',promptId:'item-'+seed,message:'done'})
    }
    const run=new Function('e','generate','crypto','return ('+source+')')(context,generate,{getRandomValues:a=>a.fill(99)})
    await run({count})
    assert.equal(context.aiSeqRunTokenRef.generationActive,false)
    return {seeds,jobs,display}
  }
  const ok=await simulate(3)
  assert.deepEqual(ok.seeds,[2147483647,0,1])
  assert.deepEqual(ok.display,['2147483647'])
  assert.deepEqual(ok.jobs.map(j=>j.state),['running','running','done'])
  assert.match(ok.jobs.at(-1).message,/3 条/)
  assert.equal((await simulate(4,'cancel')).seeds.length,2)
  const failed=await simulate(3,'error')
  assert.equal(failed.seeds.length,2)
  assert.equal(failed.jobs.at(-1).state,'error')
  assert.equal((await simulate(11)).seeds.length,0)
  assert.equal(new Set((await simulate(10,'',true)).seeds).size,10)
})
