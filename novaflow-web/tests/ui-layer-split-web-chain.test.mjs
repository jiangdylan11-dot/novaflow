// 拆图 (粗拆 / 细拆) on the website: a node that reported the v2 capability gets the request as its own kind of task.
// Paid UI recognition stays paused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';
import { createControlPlane, validateTaskParameters } from '../packages/shared/src/control-plane.mjs';
import { validatePromptAssistantModelRoute, UI_LAYER_SPLIT_CAPABILITY, UI_LAYER_SPLIT_SCOPE, UI_CPU_CAPABILITY } from '../worker/src/worker-core.mjs';
import { normalizeReverseRequest } from '../worker/src/prompt-assistant.mjs';

const runtime = await readFile(new URL('../renderer/novaflow-web-runtime.js', import.meta.url), 'utf8');
const begin = runtime.indexOf('  async function localPromptAssistant('), end = runtime.indexOf('  async function pooledPromptStatus(', begin);
assert.ok(begin > 0 && end > begin);
const userId = '22222222-2222-4222-8222-222222222222', secret = 'synthetic-session-secret';
const encoded = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
const headers = { authorization: 'Bearer nfs_' + encoded + '.' + createHmac('sha256', secret).update(encoded).digest('base64url') };
const splitRequest = { surface: 'ui-design', purpose: 'ui-layer-split', visualSchema: 'nf.ui.layers.v1',
  images: [{ name: 'ui.png', role: 'source', dataUrl: 'data:image/png;base64,AAAA' }], regions: [{ id: 'r1', name: 'coin', kind: 'object', box: [10, 10, 200, 200], parentId: '' }] };
const layers = { visualSchema: 'nf.ui.layers.v1', width: 10, height: 10, layers: [{ id: 'background', group: 'background' }, { id: 'r1', group: 'element' }] };

// The page's own code against the real control plane; only the database and the network are stand-ins.
function harness({ nodes = 0, reply = { ok: true, data: layers } } = {}) {
  const created = [], counted = []; let upload;
  const store = { getUserById: async () => ({ id: userId, status: 'active', plan: 'pro' }), getWorkerById: async () => null,
    countCapableWorkers: async model => { counted.push(model); return model === UI_LAYER_SPLIT_CAPABILITY ? nodes : 0; },
    createTask: async entry => { created.push(entry); return { id: 'test-task', user_id: userId, task_type: entry.taskType, model_id: entry.modelId, input_manifest: entry.inputManifest, status: 'queued' }; } };
  const plane = createControlPlane({ store, secrets: { sessionSecret: secret } });
  const ctx = { root: { setTimeout, clearTimeout, crypto: globalThis.crypto }, TextEncoder, TextDecoder, Map, Set, Date, Error, JSON, String, Object, AbortController,
    QWEN_ROTATION_CANDIDATE_RELEASE_ENABLED: false, computeNode: null, computeNodeEpoch: 0, pooledPromptRequests: new Map(), pooledConversationNodes: new Map(), tasks: new Map(),
    PROMPT_ASSISTANT_TIMEOUT_MS: 1000, PROMPT_ASSISTANT_REFUSAL: '提示词助手在 Web 版通过智能 AI 提供', taskMode: () => 'shared',
    control: async (method, path, body) => { const r = await plane.handle({ method, path: path.split('?')[0], headers, query: {}, body }); if (r.status !== 200) throw Error(r.body.error); return r.body; },
    putTaskInput: async (_id, _file, bytes) => { upload = JSON.parse(new TextDecoder().decode(bytes)); }, waitForTaskEnd: async () => ({}),
    fetchTaskOutput: async () => new TextEncoder().encode(JSON.stringify(reply)) };
  createContext(ctx); runInContext(runtime.slice(begin, end) + '\nglobalThis.run=localPromptAssistant;', ctx);
  return { run: ctx.run, created, counted, getUpload: () => upload };
}

const coarseRequest = { surface: 'ui-design', purpose: 'ui-layer-split', visualSchema: 'nf.ui.layers.v1', mode: 'coarse-v2', images: splitRequest.images };
const fineRequest = { ...coarseRequest, mode: 'fine-v2', pick: [{ name: '按钮', group: '界面', x: 12, y: 30, dataUrl: 'data:image/png;base64,AAAA' }] };

test('a node that reported the capability gets 粗拆 and 细拆 as its own task', async () => {
  for (const request of [coarseRequest, fineRequest]) {
    const h = harness({ nodes: 1 }), result = await h.run('reverse-image-prompt', request);
    assert.equal(result.ok, true);
    assert.equal(result.data.visualSchema, 'nf.ui.layers.v1');
    assert.equal(h.created.length, 1);
    const entry = h.created[0], params = entry.inputManifest.parameters;
    assert.equal(entry.taskType, 'prompt_assistant');
    assert.equal(entry.modelId, UI_LAYER_SPLIT_CAPABILITY, 'only a node that reported the capability is given the task');
    assert.equal(params.ui_scope, UI_LAYER_SPLIT_SCOPE);
    assert.equal(h.getUpload().mode, request.mode, 'the button that was pressed reaches the node');
    assert.deepEqual(h.getUpload().pick, request.pick);
    const task = { model_id: entry.modelId, parameters: params };
    assert.doesNotThrow(() => validatePromptAssistantModelRoute(task, h.getUpload()));
    assert.throws(() => validatePromptAssistantModelRoute({ model_id: UI_CPU_CAPABILITY, parameters: params }, h.getUpload()));
  }
});

test('the node reads the two buttons without confirmed boxes and refuses 细拆 with nothing picked', () => {
  const coarse = normalizeReverseRequest(coarseRequest).request;
  assert.equal(coarse.mode, 'coarse-v2');
  const fine = normalizeReverseRequest(fineRequest).request;
  assert.equal(fine.mode, 'fine-v2');
  assert.deepEqual(fine.pick, fineRequest.pick);
  assert.throws(() => normalizeReverseRequest({ ...fineRequest, pick: [] }), /点选/);
  assert.throws(() => normalizeReverseRequest({ ...fineRequest, pick: [{ name: 'x', x: 0, y: 0, dataUrl: 'file:///c:/a.png' }] }), /点选/);
  assert.throws(() => normalizeReverseRequest({ ...coarseRequest, mode: 'other' }), /确认过的区域/, 'anything else is still the old boxed request');
});

test('the server names the capability itself and refuses a caller that tries to', () => {
  const refs = [{ name: 'request.json', kind: 'json', bytes: 10 }];
  const clean = validateTaskParameters('prompt_assistant', { action: 'reverse-image-prompt', ui_scope: UI_LAYER_SPLIT_SCOPE, references: refs });
  assert.equal(clean.model_id, UI_LAYER_SPLIT_CAPABILITY);
  assert.equal(UI_LAYER_SPLIT_CAPABILITY, 'foart-ui-split-v2', 'a node still on the old split is never asked');
  assert.throws(() => validateTaskParameters('prompt_assistant', { action: 'reverse-image-prompt', ui_scope: UI_LAYER_SPLIT_SCOPE, model_id: 'qwen3.5-9b-heretic', references: refs }));
  assert.throws(() => validateTaskParameters('prompt_assistant', { action: 'optimize-prompt', ui_scope: UI_LAYER_SPLIT_SCOPE, references: refs }));
});

test('with no node able to take it, the page gets a marked refusal and creates no task', async () => {
  const h = harness({ nodes: 0 }), result = await h.run('reverse-image-prompt', coarseRequest);
  assert.equal(result.ok, false);
  assert.equal(result.errorCode, 'ui-split-node-unavailable');
  assert.equal(h.created.length, 0);
  assert.ok(h.counted.includes(UI_LAYER_SPLIT_CAPABILITY), 'the page asked the server how many nodes can split');
});

test('paid UI recognition stays paused', async () => {
  const plane = createControlPlane({ store: {}, secrets: { sessionSecret: secret } });
  const result = await plane.handle({ method: 'POST', path: '/api/web/companion/operation/prepare', headers, body: { intent: { mode: 'style-analysis', kind: 'ui-layers' } } });
  assert.equal(result.status, 503);
  assert.equal(result.body.code, 'ui-split-paused');
});

test('other prompt requests keep their own refusal', async () => {
  const result = await harness({ nodes: 1 }).run('reverse-image-prompt', { surface: 'art', images: splitRequest.images });
  assert.equal(result.ok, false);
  assert.equal(result.errorCode, undefined);
  assert.match(result.error, /提示词助手在 Web 版通过智能 AI 提供/);
});
