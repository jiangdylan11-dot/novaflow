// The node side of UI 拆图: one process per split, its answer read from a file, and a node that only reports the
// capability when everything the split needs is on disk. Python is stood in for by small node scripts here; the
// real run is tests/e2e/ui-layer-split-node.verify.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { releaseUiSplitComfyJobs, runUiLayerSplit, uiLayerSplitFiles, UI_LAYER_SPLIT_CAPABILITY, UI_LAYER_SPLIT_SCOPE } from '../worker/src/ui-layer-split-node.mjs';

const dir = await mkdtemp(join(tmpdir(), 'foart-ui-split-node-'));
test.after(() => rm(dir, { recursive: true, force: true }));
// A stand-in for "python -B -m prompt_assistant.ui_layer_split_cli": same stdin contract, behaviour from the script body.
const standIn = body => (_python, _args, options) => spawn(process.execPath, ['-e',
  "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const request=JSON.parse(s),fs=require('fs');" + body + '})'], options);
const run = (body, extra = {}) => runUiLayerSplit({ python: 'python', serviceScript: join(dir, 'prompt-assistant-service.py'), runtimeJson: join(dir, 'runtime.json'),
  payload: { visualSchema: 'nf.ui.layers.v1', regions: [{ id: 'r1' }] }, spawnProcess: standIn(body), ...extra });

test('names stay off the retired prefixes', () => {
  assert.equal(UI_LAYER_SPLIT_CAPABILITY, 'foart-ui-split-v2');
  assert.equal(UI_LAYER_SPLIT_SCOPE, 'layer-split-v1');
});

test('a finished split comes back as layers, with its stages reported on the way', async () => {
  const stages = [];
  const result = await run("console.error('progress 切出选区');console.error('noise');console.error('progress 补全背景');"
    + "fs.writeFileSync(request.result,JSON.stringify({ok:true,data:{visualSchema:'nf.ui.layers.v1',layers:[{id:'background'},{id:request.payload.regions[0].id}]}}));", { onProgress: stage => stages.push(stage) });
  assert.equal(result.ok, true);
  assert.deepEqual(result.data.layers.map(layer => layer.id), ['background', 'r1'], 'the request reached the process and its answer came back');
  assert.deepEqual(stages, ['切出选区', '补全背景']);
});

test('the reason the split gave is what the user reads', async () => {
  const result = await run("fs.writeFileSync(request.result,JSON.stringify({ok:false,error:'当前算力节点缺少拆图所需的分割模型'}));");
  assert.deepEqual([result.ok, result.errorCode], [false, 'ui-layer-split-failed']);
  assert.equal(result.error, '拆图失败：当前算力节点缺少拆图所需的分割模型');
});

test('a process that dies without an answer is a failure, not a hang or an empty success', async () => {
  const result = await run("console.error('CUDA out of memory');process.exit(3);");
  assert.equal(result.ok, false);
  assert.match(result.error, /拆图进程异常结束（3）：.*CUDA out of memory/);
  const wrong = await run("fs.writeFileSync(request.result,JSON.stringify({ok:true,data:{visualSchema:'something-else',layers:[]}}));");
  assert.equal(wrong.ok, false, 'an answer in another protocol is not accepted as layers');
});

test('cancelling and running out of time both end the process', async () => {
  let cancelled = false; setTimeout(() => { cancelled = true; }, 300);
  const started = Date.now();
  const stopped = await run('setInterval(()=>{},1000);', { isCancelled: () => cancelled });
  assert.deepEqual([stopped.ok, stopped.errorCode], [false, 'ui-layer-split-cancelled']);
  assert.ok(Date.now() - started < 5000);
  const late = await run('setInterval(()=>{},1000);', { timeoutMs: 300 });
  assert.deepEqual([late.ok, late.errorCode], [false, 'ui-layer-split-timeout']);
});

test('the capability is reported only when every piece is on disk', async () => {
  const install = join(dir, 'runtime'), models = join(dir, 'models'), scripts = join(dir, 'app');
  const runtimeJson = join(install, 'runtime.json'), python = join(install, 'engine', 'python', 'python.exe'), serviceScript = join(scripts, 'prompt-assistant-service.py');
  const probe = () => uiLayerSplitFiles({ python, serviceScript, runtimeJson });
  assert.deepEqual(probe(), { ok: false, missing: 'runtime' });
  await mkdir(join(install, 'engine', 'python'), { recursive: true });
  await writeFile(runtimeJson, '﻿' + JSON.stringify({ installPath: install, modelsPath: models }));
  assert.equal(probe().missing, 'python');
  await writeFile(python, 'x');
  assert.equal(probe().missing, 'split-script');
  await mkdir(join(scripts, 'prompt_assistant'), { recursive: true });
  await writeFile(join(scripts, 'prompt_assistant', 'ui_layer_split.py'), 'x');
  await writeFile(join(scripts, 'prompt_assistant', 'ui_layer_split_cli.py'), 'x');
  assert.equal(probe().missing, 'split-v2');
  await mkdir(join(scripts, 'prompt_assistant', 'ui_split_v2'), { recursive: true });
  for (const name of ['service.py', 'cli.py', 'coarse.py', 'fine_parts.py', 'fine_icons.py', 'sheet.py', 'shadow.py', 'vl.py']) await writeFile(join(scripts, 'prompt_assistant', 'ui_split_v2', name), 'x');
  assert.equal(probe().missing, 'psd-tools');
  await mkdir(join(install, 'engine', 'python', 'Lib', 'site-packages', 'psd_tools'), { recursive: true });
  await writeFile(join(install, 'engine', 'python', 'Lib', 'site-packages', 'psd_tools', '__init__.py'), 'x');
  assert.equal(probe().missing, 'atlas-script');
  await writeFile(join(scripts, 'prompt_assistant', 'ui_split_atlas.py'), 'x');
  assert.equal(probe().missing, 'atlas-workflow');
  await writeFile(join(scripts, 'prompt_assistant', 'ui_split_qwen21.json'), '{}');
  assert.equal(probe().missing, 'image-model');
});

const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
test('a stopped split takes its whole process tree down and clears only its own ComfyUI jobs', async () => {
  // the stand-in starts a grandchild, as service.py -> cli.py does; in a real run that one holds the graphics card
  const pidFile = join(dir, 'grandchild.pid');
  let released = null;
  const isCancelled = () => { try { return Number(readFileSync(pidFile, 'utf8')) > 0; } catch { return false; } };
  const stopped = await run("const g=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});"
    + 'fs.writeFileSync(' + JSON.stringify(pidFile) + ',String(g.pid));setInterval(()=>{},1000);',
  { isCancelled, payload: { visualSchema: 'nf.ui.layers.v1', regions: [], comfyUrl: 'http://comfy.test/' }, releaseComfy: url => { released = url; } });
  assert.deepEqual([stopped.ok, stopped.errorCode], [false, 'ui-layer-split-cancelled']);
  const grandchild = Number(readFileSync(pidFile, 'utf8'));
  for (let i = 0; i < 40 && alive(grandchild); i++) await new Promise(r => setTimeout(r, 100));
  assert.equal(alive(grandchild), false, 'the process doing the work is gone too, not only the one the node started');
  for (let i = 0; i < 20 && released === null; i++) await new Promise(r => setTimeout(r, 100));
  assert.equal(released, 'http://comfy.test/', 'the split asks ComfyUI to drop its jobs');

  const calls = [];
  const queue = { queue_running: [[1, 'run-ours', {}, { client_id: 'uisplit_ab12' }]],
    queue_pending: [[2, 'wait-ours', {}, { client_id: 'uisplit_cd34' }], [3, 'wait-other', {}, { client_id: 'art-page' }]] };
  const fetchImpl = async (url, init) => { calls.push([url, init.method, init.body || '']); return { json: async () => queue }; };
  assert.deepEqual(await releaseUiSplitComfyJobs('http://comfy.test/', { fetchImpl }), { removed: 1, interrupted: true });
  assert.deepEqual(calls, [['http://comfy.test/queue', 'GET', ''], ['http://comfy.test/queue', 'POST', '{"delete":["wait-ours"]}'],
    ['http://comfy.test/interrupt', 'POST', '{"prompt_id":"run-ours"}']], 'a waiting job of someone else stays');
  queue.queue_running = [[4, 'run-other', {}, { client_id: 'art-page' }]]; queue.queue_pending = []; calls.length = 0;
  assert.deepEqual(await releaseUiSplitComfyJobs('http://comfy.test', { fetchImpl }), { removed: 0, interrupted: false });
  assert.deepEqual(calls.map(c => c[1]), ['GET'], 'a job that is not one of the split jobs is never interrupted');
});
