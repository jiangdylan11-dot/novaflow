// Manual check that 中止 really stops a 界面拆分 on the node and the next one starts at once (GPU, ~5 min):
//   npm run sync:runtime
//   node novaflow-web/tests/e2e/ui-split-abort-chain.verify.mjs <first.png> <second.png> <out dir>
// The built web runtime → a local control plane → a real worker from source with the production prompt assistant.
// The first split is stopped while it runs; the check is that its processes and ComfyUI jobs are gone within
// seconds, and that the second split is taken by the node straight away (no 排队中 behind a cancelled job).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import { startLocalControlPlane } from '../../control-local/src/server.mjs';
import { createWorker } from '../../worker/src/worker-core.mjs';
import { createPromptAssistant } from '../../worker/src/prompt-assistant.mjs';
import { createDomSandbox } from '../../worker/src/comfy/dom-shim.mjs';
import { approveComputeWorker } from '../helpers.mjs';

const [firstFile, secondFile, out] = process.argv.slice(2);
assert.ok(firstFile && secondFile && out, 'usage: <first.png> <second.png> <out dir>');
const root = fileURLToPath(new URL('../../', import.meta.url));
const comfyUrl = process.env.FOART_VERIFY_COMFY_URL || 'http://127.0.0.1:8188';
const comfyQueue = async () => (await fetch(comfyUrl + '/queue')).json();
const q0 = await comfyQueue();
assert.equal(q0.queue_running.length + q0.queue_pending.length, 0, 'the image service is busy; run this when the node is idle');
await mkdir(join(out, 'layers'), { recursive: true });
const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
const events = [];
const note = (event, data) => { events.push({ event, data, t: Date.now() }); if (/fail|split|claim: took|cancel/i.test(event)) console.log(at(), '[node]', event, JSON.stringify(data ?? {}).slice(0, 200)); };
const waitEvent = async (test, ms) => { const end = Date.now() + ms; for (;;) { const hit = events.find(test); if (hit) return hit; if (Date.now() > end) return null; await new Promise(r => setTimeout(r, 200)); } };
const splitProcesses = () => {
  const text = execFileSync('powershell', ['-NoProfile', '-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | ? { $_.CommandLine -match 'ui_layer_split_cli|ui_split_v2' } | % { $_.ProcessId }"], { encoding: 'utf8' });
  return text.split(/\s+/).filter(Boolean);
};
const ourComfyJobs = async () => { const q = await comfyQueue(); return [...q.queue_running, ...q.queue_pending].filter(item => String(item[3]?.client_id || '').startsWith('uisplit_')).length; };

const control = await startLocalControlPlane({ port: 0 });
const post = async (path, body) => (await fetch(control.url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const login = await post('/dev/login', { email: 'ui-split-abort@foart.local', balance: 1000 });
const code = await post('/dev/registration-code', { email: 'ui-split-abort@foart.local' });
const runtimeJson = process.env.FOART_VERIFY_RUNTIME_JSON || 'C:/ProgramData/Foart/AI-Runtime/runtime.json';
const modelsRoot = JSON.parse((await readFile(runtimeJson, 'utf8')).replace(/^﻿/, '')).modelsPath;
let assistant = null;
const worker = createWorker({ controlUrl: control.url, dataDir: join(out, 'worker'), configPath: join(out, 'identity.json'),
  workflowDir: join(root, 'worker/workflows'), rendererDir: join(root, 'worker-renderer'), tunnel: false, modelsRoot, comfyImageUrl: comfyUrl, comfyVideoUrl: comfyUrl,
  registrationCode: code.registration_code, gatewayPort: 0, gatewayHost: '127.0.0.1', pollIntervalMs: 500, promptAssistant: () => assistant, logger: note });
assistant = createPromptAssistant({ worker, comfyUrls: [comfyUrl], logger: note });
let exit = 0;
try {
  await worker.start();
  await approveComputeWorker(control.db, worker.getState().workerId);
  await worker.heartbeat?.();
  const sandbox = createDomSandbox({ fetch, Response, Request, Blob, FormData, setTimeout, clearTimeout,
    HTMLButtonElement: class {}, HTMLInputElement: class {}, HTMLTextAreaElement: class {}, HTMLSelectElement: class {},
    NOVAFLOW_WEB_CONFIG: { controlUrl: control.url } });
  runInContext(await readFile(join(root, 'web-dist/novaflow-web-runtime.js'), 'utf8'), createContext(sandbox));
  sandbox.NovaFlowWebRuntime.setSession(login.session);
  const api = sandbox.electronAPI;
  const split = async (file, requestId) => api.promptAssistantReverseImagePrompt({ surface: 'ui-design', purpose: 'ui-layer-split', visualSchema: 'nf.ui.layers.v1', mode: 'coarse-v2', requestId,
    images: [{ name: 'ui.png', role: 'source', dataUrl: 'data:image/png;base64,' + (await readFile(file)).toString('base64') }] });

  // 1. The first split starts and is stopped while its passes run on the graphics card.
  const firstId = 'abort-first-' + Date.now();
  const first = split(firstFile, firstId);
  const running = await waitEvent(e => e.event === 'ui layer split', 120000);
  assert.ok(running, 'the first split started on the node');
  await new Promise(r => setTimeout(r, 25000));
  const before = { processes: splitProcesses().length, comfyJobs: await ourComfyJobs() };
  console.log(at(), 'while running:', JSON.stringify(before));
  assert.ok(before.processes > 0, 'the split processes are running before the stop');
  const stopAt = Date.now();
  const cancelled = await api.promptAssistantCancelRequest({ requestId: firstId });
  console.log(at(), 'cancel answered', JSON.stringify(cancelled));
  const firstResult = await first;
  const pageFreed = (Date.now() - stopAt) / 1000;
  console.log(at(), 'page got its answer after', pageFreed, 's:', JSON.stringify({ ok: firstResult?.ok, error: firstResult?.error }));
  assert.equal(firstResult?.ok, false, 'the stopped split brings no layers');
  const nodeFreed = await waitEvent(e => e.event === 'task failed' && e.t >= stopAt, 20000);
  assert.ok(nodeFreed, 'the node let go of the cancelled task within 20 s');
  console.log(at(), 'node let go after', (nodeFreed.t - stopAt) / 1000, 's');
  await new Promise(r => setTimeout(r, 2500));
  const after = { processes: splitProcesses().length, comfyJobs: await ourComfyJobs() };
  console.log(at(), 'after the stop:', JSON.stringify(after));
  assert.deepEqual(after, { processes: 0, comfyJobs: 0 }, 'no split process and no split job left on ComfyUI');
  assert.ok(!events.some(e => e.event === 'ui layer split completed' && e.t >= stopAt), 'the cancelled split did not run to its end');

  // 2. A new split right away is taken by the node at once and finishes.
  const secondAt = Date.now();
  const second = split(secondFile, 'abort-second-' + Date.now());
  const taken = await waitEvent(e => /^claim: took task/.test(e.event) && e.t >= secondAt, 30000);
  assert.ok(taken, 'the node took the second split');
  console.log(at(), 'second split taken after', (taken.t - secondAt) / 1000, 's');
  assert.ok(taken.t - secondAt < 15000, 'the second split did not wait behind the cancelled one');
  const result = await second;
  const data = result?.data || result || {};
  assert.equal(result?.ok !== false, true, String(result?.error || ''));
  assert.equal(data.visualSchema, 'nf.ui.layers.v1');
  let z = 0;
  for (const layer of data.layers) await writeFile(join(out, 'layers', String(z++).padStart(2, '0') + '_' + (layer.group || 'layer') + '.png'), Buffer.from(layer.dataUrl.split(',')[1], 'base64'));
  console.log(at(), 'second split: ' + data.layers.length + ' layers in ' + Math.round((Date.now() - secondAt) / 1000) + ' s → ' + join(out, 'layers'));
} catch (error) { exit = 1; console.log('ABORT CHAIN FAILED', String(error?.stack || error).slice(0, 1500)); }
finally { try { await worker.stop?.(); } catch { /* down */ } try { await assistant?.stop?.(); } catch { /* down */ } try { control.server?.close(); } catch { /* closed */ } setTimeout(() => process.exit(exit), 500); }
