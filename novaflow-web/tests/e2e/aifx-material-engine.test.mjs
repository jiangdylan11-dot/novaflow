// AIFX material recognition: one model picker shared with 小桃 (same list), local by
// default and free; an online model reads through 小桃's online operation, quoted by the
// real estimate and charged by real usage. The two never fall back to each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createContext, runInContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { STYLE_OUTPUT_TOKENS } from '../../packages/shared/src/xiaotao-style-framework-v3.mjs';
import { XIAOTAO_ONLINE_MODEL_IDS } from '../../packages/shared/src/xiaotao-online-models.mjs';

const require = createRequire(import.meta.url);
const { MATERIAL_FIELDS, parseAifxMaterialText } = require('../../admin/admin-server/aifx-material.js');
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const runtimeSource = readFileSync(fileURLToPath(new URL('../../renderer/aifx-repaint-runtime.js', import.meta.url)), 'utf8');
const webRuntimeSource = readFileSync(fileURLToPath(new URL('../../renderer/novaflow-web-runtime.js', import.meta.url)), 'utf8');
const agentSource = readFileSync(fileURLToPath(new URL('../../renderer/xiaotao-art-agent.js', import.meta.url)), 'utf8');
const companionSource = readFileSync(fileURLToPath(new URL('../../supabase/functions/novaflow-companion/index.ts', import.meta.url)), 'utf8');
const frameworkSource = readFileSync(fileURLToPath(new URL('../../packages/shared/src/xiaotao-style-framework-v3.mjs', import.meta.url)), 'utf8');
const materialSource = readFileSync(fileURLToPath(new URL('../../admin/admin-server/aifx-material.js', import.meta.url)), 'utf8');
const LOCAL_MATERIAL = { name: 'GLOWING PETAL', material: 'made of petals. NO METAL.', elements: 'made of petals.', colours: 'yellow, red', breakup: 'It SHEDS petals.' };

function page({ withState = false, stored = {} } = {}) {
  const storage = new Map(Object.entries(stored));
  const calls = { local: [], online: [], cloud: [] };
  class Node {
    constructor(tag = 'div') {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.style = { setProperty() {}, cssText: '' };
      this.attributes = {};
      this.classList = { contains: () => false, add() {}, remove() {} };
      this.dataset = {};
      this.hidden = false;
    }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return this.attributes[name]; }
    appendChild(child) { this.children.push(child); return child; }
    addEventListener() {}
    querySelector() { return null; }
    querySelectorAll() { return []; }
    closest() { return null; }
    contains() { return false; }
    getBoundingClientRect() { return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }; }
  }
  const document = {
    readyState: 'complete',
    head: new Node('head'),
    body: new Node('body'),
    documentElement: new Node('html'),
    addEventListener() {},
    removeEventListener() {},
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement(tag) {
      const node = new Node(tag);
      if (tag === 'canvas') {
        node.getContext = () => ({ fillStyle: '', fillRect() {}, drawImage() {} });
        node.toDataURL = () => 'data:image/jpeg;base64,QQ==';
      }
      return node;
    },
  };
  const context = {
    console, setTimeout, clearTimeout, clearInterval, URL,
    setInterval: (fn, ms) => { const handle = setInterval(fn, ms); handle.unref?.(); return handle; }, Blob, performance, Math, JSON, Promise, AbortController,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
    document,
    electronAPI: {
      async promptAssistantDescribeArtStyle(payload) {
        if (payload.assistantProvider !== 'local') {
          calls.online.push(payload);
          return context.onlineReply ? context.onlineReply(payload) : { ok: false, error: 'unexpected online call' };
        }
        calls.local.push(payload);
        return context.localReply ? context.localReply(payload) : { ok: true, material: { ...LOCAL_MATERIAL } };
      },
      async smartAiImageReverse(payload) {
        calls.cloud.push(payload);
        return context.cloudReply ? context.cloudReply(payload) : { ok: false, error: 'unexpected cloud call' };
      },
    },
    crypto: globalThis.crypto,
    NovaFlowXiaotaoArtAgent: {
      MODEL_PICKER_GROUPS: [{ key: 'local', ids: ['qwen3.5-9b-heretic'] }, { key: 'online', ids: [...XIAOTAO_ONLINE_MODEL_IDS] }],
      panel: { controller: {
        estimates: [],
        pricingPolicyKey: () => 'sha256:policy',
        styleReadAvailable: (id) => id !== 'openai/gpt-6.2-sol-saver',
        operationEstimate(input) { this.estimates.push(input); return { credits: 0.4213 }; },
        refreshPricingPolicy: async () => null,
        prefetchPricingPolicy() {},
        businessModelSnapshot: () => ({ provider: 'api', modelId: 'xai/grok-4.7', epoch: 7 }),
        onlineBusinessUi: (modelId) => ({ fromPanel: modelId, confirmImageUpload: async () => true, onPricingQuote() {}, confirmPricingQuote: async () => true, onBillingNotice: () => true }),
      } },
    },
    NovaFlowFeatureCreditPrices: {
      settlementText: (quota) => {
        const charged = quota?.charged_credits ?? quota?.settled_credits;
        if (charged == null || Number(charged) <= 0) return '';
        return `实扣 ${charged} 积分，剩余 ${quota.balance_after}`;
      },
    },
  };
  context.window = context;
  context.globalThis = context;
  const source = withState ? runtimeSource.replace('  window.NovaFlowAifxMvp = {', '  window.__aifxState = state; window.NovaFlowAifxMvp = {') : runtimeSource;
  runInContext(source, createContext(context), { filename: 'aifx-repaint-runtime.js' });
  return { context, calls, storage, api: context.NovaFlowAifxMvp };
}

const image = { naturalWidth: 320, naturalHeight: 180 };
const ONLINE = 'deepseek/deepseek-v4.1-flash-1214';
const onlineMaterial = { name: 'CLOUD PETAL', material: 'soft petals', elements: 'petals', colours: 'red', breakup: 'sheds' };

test('the picker starts on the local model, reads for free and never goes online', async () => {
  const p = page();
  assert.equal(p.api.materialModel(), 'qwen3.5-9b-heretic');
  assert.equal(p.api.materialCreditText(), '');
  const blob = {};
  const first = await p.api.recognizeMaterial(blob, image);
  const second = await p.api.recognizeMaterial(blob, image);
  assert.equal(p.calls.local.length, 1);
  assert.equal(p.calls.local[0].purpose, 'aifx-material');
  assert.equal(p.calls.online.length, 0);
  assert.equal(first.read.material, LOCAL_MATERIAL.material);
  assert.equal(second.read.material, LOCAL_MATERIAL.material);
  assert.equal(first.model, 'qwen3.5-9b-heretic');
});

test('an online model shows the real estimate and reads through the online operation', async () => {
  const p = page();
  const controller = p.context.NovaFlowXiaotaoArtAgent.panel.controller;
  let quoteLine = '';
  p.context.onlineReply = async (payload) => {
    payload.onPricingQuote({ requestId: payload.requestId, estimatedCredits: 0.5 });
    assert.equal(await payload.confirmPricingQuote({}), true);
    assert.equal(await payload.confirmImageUpload({ count: 1 }), true);
    assert.equal(payload.onBillingNotice({ requestId: payload.requestId, submitted: true }), true);
    quoteLine = p.api.materialCreditText();
    return { ok: true, material: { ...onlineMaterial }, model: ONLINE, quota: { status: 'settled', settled_credits: 0.37, quote_estimated_credits: 0.5 } };
  };
  assert.equal(p.api.setMaterialModel(ONLINE), true);
  assert.equal(p.api.materialModel(), ONLINE);
  assert.equal(p.api.materialCreditText(), '本次预估 0.42 积分，按实际用量结算');
  const asked = controller.estimates.at(-1);
  assert.equal(asked.modelId, ONLINE);
  assert.equal(asked.outputTokens, STYLE_OUTPUT_TOKENS['aifx-material']);
  assert.equal(asked.images.length, 1);
  const found = await p.api.recognizeMaterial({}, image);
  assert.equal(p.calls.local.length, 0);
  assert.equal(p.calls.online.length, 1);
  const sent = p.calls.online[0];
  assert.equal(sent.assistantSelectionScope, 'aifx-material');
  assert.equal(sent.assistantProvider, 'api');
  assert.equal(sent.assistantModelId, ONLINE);
  assert.equal(sent.assistantSelectionEpoch, p.context.FoartAifxMaterialModel.businessModelSnapshot().epoch);
  assert.equal(sent.purpose, 'aifx-material');
  assert.equal(found.read.material, 'soft petals');
  assert.equal(found.quota.settled_credits, 0.37);
  assert.equal(found.model, ONLINE);
  assert.match(quoteLine, /本次预估 0\.42 积分/);
});

test('a model without image reading says so instead of a price', () => {
  const p = page();
  p.api.setMaterialModel('openai/gpt-6.2-sol-saver');
  assert.equal(p.api.materialCreditText(), '该模型暂未开通图片材质识别，请换一个模型');
  assert.equal(p.api.setMaterialModel('other/model'), false);
  assert.equal(p.api.materialModel(), 'openai/gpt-6.2-sol-saver');
});

test('an online failure keeps its message and does not call the local describer', async () => {
  const p = page();
  p.context.onlineReply = () => ({ ok: false, error: '积分不足' });
  p.api.setMaterialModel(ONLINE);
  const found = await p.api.recognizeMaterial({}, image);
  assert.equal(found.read, null);
  assert.equal(found.quota, null);
  assert.match(found.error, /积分不足/);
  assert.equal(p.calls.online.length, 1);
  assert.equal(p.calls.local.length, 0);
});

test('a local failure does not go online', async () => {
  const p = page();
  p.context.localReply = () => ({ ok: false, error: '本地 Flash 模型不可用', errorCode: 'flash-model-missing' });
  const found = await p.api.recognizeMaterial({}, image);
  assert.equal(found.read, null);
  // The reason is said in full, not swapped for a generic line.
  assert.equal(found.error, '本地材质识别失败：本地 Flash 模型不可用');
  assert.equal(p.calls.local.length, 1);
  assert.equal(p.calls.online.length, 0);
});

test('both channels normalize the same material fields', () => {
  const parsed = parseAifxMaterialText('```json\n' + JSON.stringify({ ...LOCAL_MATERIAL, extra: 'ignore' }) + '\n```');
  assert.deepEqual(Object.keys(parsed).sort(), [...MATERIAL_FIELDS].sort());
  assert.deepEqual(Object.keys(LOCAL_MATERIAL).sort(), [...MATERIAL_FIELDS].sort());
  assert.equal(parsed.material, LOCAL_MATERIAL.material);
  assert.equal(parseAifxMaterialText('{"name":"X"}'), null);
});

test('switching the model drops the cached read and asks the new model', async () => {
  const p = page();
  p.context.onlineReply = () => ({ ok: true, material: { ...LOCAL_MATERIAL, material: 'online glass' }, quota: { status: 'settled', settled_credits: 1 } });
  const blob = {};
  await p.api.recognizeMaterial(blob, image);
  await p.api.recognizeMaterial(blob, image);
  assert.equal(p.calls.local.length, 1);
  const before = p.context.FoartAifxMaterialModel.businessModelSnapshot().epoch;
  p.api.setMaterialModel(ONLINE);
  assert.equal(p.context.FoartAifxMaterialModel.businessModelSnapshot().epoch, before + 1);
  const again = await p.api.recognizeMaterial(blob, image);
  assert.equal(p.calls.local.length, 1);
  assert.equal(p.calls.online.length, 1);
  assert.equal(again.read.material, 'online glass');
  p.api.setMaterialModel('qwen3.5-9b-heretic');
  await p.api.recognizeMaterial(blob, image);
  assert.equal(p.calls.local.length, 2);
});

test('the choice is not stored, and the old 本地/云端 key is cleared', () => {
  const p = page({ stored: { 'novaflow.aifx.material.engine.v1': 'grok' } });
  assert.equal(p.api.materialModel(), 'qwen3.5-9b-heretic');
  assert.deepEqual([...p.storage.keys()], []);
  p.api.setMaterialModel(ONLINE);
  assert.deepEqual([...p.storage.keys()], []);
});

test('a run from the 小桃 panel reads online with its model under 小桃\'s choice, once, and leaves the picker alone', async () => {
  const p = page({ withState: true });
  p.context.onlineReply = () => ({ ok: true, material: { ...LOCAL_MATERIAL } });
  p.context.NovaFlowAifxRestyleWorkflow = { getPreset: () => null, splitSupplement: () => ({ additions: '', spread: '', colour: null }), referenceMaterial: () => 'read' };
  Object.assign(p.context, { addEventListener() {}, removeEventListener() {} });
  p.context.NovaFlowAifxRestyleClient = { ensureRuntime: async () => { throw new Error('stop here'); } };
  const blob = {};
  Object.assign(p.context.__aifxState, { source: {}, references: [{ blob, image, fileName: 'reference.jpg' }] });
  await assert.rejects(p.api.runProductionPipeline({ model: 'xai/grok-4.7' }), /stop here/);
  assert.equal(p.calls.online.length, 1);
  assert.equal(p.calls.online[0].assistantSelectionScope, 'xiaotao');
  assert.equal(p.calls.online[0].assistantModelId, 'xai/grok-4.7');
  assert.equal(p.calls.online[0].assistantSelectionEpoch, 7);
  assert.equal(p.calls.online[0].fromPanel, 'xai/grok-4.7');
  assert.equal(p.calls.local.length, 0);
  assert.equal(p.api.materialModel(), 'qwen3.5-9b-heretic');
  await assert.rejects(p.api.runProductionPipeline({ model: 'xai/grok-4.7' }), /stop here/);
  assert.equal(p.calls.online.length, 1);
  await assert.rejects(p.api.runProductionPipeline(), /stop here/);
  assert.equal(p.calls.online.length, 1);
  assert.equal(p.calls.local.length, 1);
});

test('the old radio, fixed price and fixed cloud model are gone; the picker is 小桃\'s', () => {
  assert.doesNotMatch(runtimeSource, /data-aifx-material-engine-value|type="radio" name="aifx-material-engine"/);
  assert.doesNotMatch(runtimeSource, /smartAiImageReverse|本次将扣|CLOUD_MATERIAL_MODEL|deepseek|'grok'|云端/);
  assert.doesNotMatch(runtimeSource, /localStorage\.setItem\([^)]*material/);
  // Panel order (Dylan, 2026-11-26, like 视频): the left column is three plain rows (模板制作 / 模板库 / 风格库); the dock under
  // the board has the model picker, 数量 and 生成特效, then the 参考图 upload box, then the sentence.
  const order = ['data-action="open-style-library"', 'class="aifx-dock"', 'data-aifx-material-model', 'data-action="candidates"', 'data-action="generate"', 'data-action="pick-style"', 'data-action="prompt-supplement"']
    .map((marker) => runtimeSource.indexOf(marker));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), String(order));
  assert.match(runtimeSource, /nf-upload-dropzone--small aifx-reference-zone/);
  assert.match(runtimeSource, /agent\.createModelPicker\(document/);
  assert.match(runtimeSource, /agent\.modelOptionInfo\(/);
  assert.match(agentSource, /const picker=createModelPicker\(doc,/);
  assert.match(agentSource, /root\.NovaFlowXiaotaoArtAgent = \{MODEL_PICKER_GROUPS, modelOptionInfo, onlineGroupLabel, createModelPicker,/);
});

test('the estimate uses the server\'s own material prompt size and answer budget', () => {
  const text = (name) => {
    const line = frameworkSource.split('\n').find((row) => row.startsWith('const ' + name + ' = '));
    return JSON.parse(line.slice(line.indexOf('= ') + 2).replace(/;\s*$/, ''));
  };
  const chars = text('EFFECT_MATERIAL_SYSTEM_TEXT').length + text('EFFECT_MATERIAL_QUESTION').length;
  assert.match(runtimeSource, new RegExp('const MATERIAL_PROMPT_CHARS = ' + chars + '\\b'));
  assert.match(runtimeSource, new RegExp('const MATERIAL_OUTPUT_TOKENS = ' + STYLE_OUTPUT_TOKENS['aifx-material'] + '\\b'));
});

test('the page runtime takes the 特效 choice only for one online material read', () => {
  assert.match(webRuntimeSource, /payload\.assistantSelectionScope === 'aifx-material'[\s\S]{0,700}action !== 'describe-art-style' \|\| payload\.purpose !== 'aifx-material' \|\| selected\?\.provider !== 'api'[\s\S]{0,400}return selectedOnlineStyleAnalysis\(payload,selected,owner\)/);
  assert.match(webRuntimeSource, /selectionOwner=\(\)=>scope==='aifx-material'\?root\.FoartAifxMaterialModel:root\.NovaFlowXiaotaoArtAgent\?\.panel\?\.controller/);
  assert.match(webRuntimeSource, /payload\.isInputCurrent\(\)===true&&selectionOwner\(\)===controller&&/);
  assert.match(companionSource, /styleEnabled:v3Capabilities\?\.vision===true,styleVisionModels:v3Capabilities\?\.vision===true\?\[\.\.\.XIAOTAO_VISION_MODEL_IDS\]:\[\]/);
});

test('the supplement stays local whatever model reads the picture', async () => {
  const p = page();
  p.api.setMaterialModel(ONLINE);
  const translated = await p.api.translateSupplement('下缘不断滴落融水');
  assert.equal(p.calls.online.length, 0);
  assert.equal(p.calls.local.length, 1);
  assert.equal(p.calls.local[0].purpose, 'aifx-supplement');
  assert.equal(translated, '');
});

test('the material prompt has no secret', () => {
  assert.doesNotMatch(materialSource, /sk-[A-Za-z0-9]{8,}|api[_-]?key\s*[:=]\s*['"][^'"]+['"]/i);
  assert.doesNotMatch(materialSource, /require\(|from ['"]/);
});

// 风格参考 takes several pictures (Dylan, Nov 4): each is read, the reads blend into one material;
// one picture that cannot be read sends them all to H3 as pictures instead.
async function runTwoReferences(localReply, { preset = null, supplement = '' } = {}) {
  const p = page({ withState: true });
  if (localReply) p.context.localReply = localReply;
  const captured = {};
  p.context.NovaFlowAifxRestyleWorkflow = {
    getPreset: (id) => (preset && id === preset.id ? preset : null),
    splitSupplement: (text) => ({ additions: text, spread: '', colour: null }),
    referenceMaterial: (reads) => { captured.reads = reads; return 'blended'; },
    defaultStrengthFor: () => 20,
    buildWorkflow: (options) => { captured.options = options; throw new Error('stop here'); },
  };
  Object.assign(p.context, { addEventListener() {}, removeEventListener() {} });
  p.context.NovaFlowAifxRestyleClient = { ensureRuntime: async () => true, uploadFile: async (blob, name) => 'up-' + name };
  Object.assign(p.context.__aifxState, {
    source: { blob: {}, fileName: 'clip.mp4', width: 512, height: 512, duration: 1 },
    references: [{ blob: {}, image, fileName: 'a.png', accent: '#ff0000' }, { blob: {}, image, fileName: 'b.png', accent: '#00ff00' }],
    presets: preset ? [preset.id] : [],
    supplement,
  });
  await assert.rejects(p.api.runProductionPipeline(), /stop here/);
  return { p, captured };
}

test('two references are both read and blended into one material, no picture sent', async () => {
  const { p, captured } = await runTwoReferences();
  assert.equal(p.calls.local.length, 2);
  assert.equal(captured.reads.length, 2);
  assert.deepEqual([...captured.options.referenceImages], []);
  assert.equal(captured.options.attribute.material, 'blended');
  assert.equal(captured.options.tint, '#ff0000');
});

test('when one reference cannot be read, every reference goes to H3 as a picture, in order', async () => {
  let n = 0;
  const { captured } = await runTwoReferences(() => (n++ === 0 ? { ok: true, material: { ...LOCAL_MATERIAL } } : { ok: false }));
  assert.equal(captured.reads, undefined);
  assert.deepEqual([...captured.options.referenceImages], ['up-a.png', 'up-b.png']);
});

test('the reference box takes several files and each picture has its own remove', () => {
  assert.match(runtimeSource, /data-style-input type="file" multiple accept="image\/\*"/);
  assert.match(runtimeSource, /aifx-material-remove/);
  assert.doesNotMatch(runtimeSource, /state\.reference\b/);
});

const FIRE = { id: 'fire', label: '火焰', name: 'FIRE', material: 'made of blazing flame.', breakup: 'It bursts.', accent: '#ff6600' };

test('a 风格库 pick and uploaded pictures are blended together, the pick first and painting the init', async () => {
  const { captured } = await runTwoReferences(null, { preset: FIRE });
  assert.equal(captured.reads.length, 3);
  assert.equal(captured.reads[0].name, 'FIRE');
  assert.equal(captured.reads[0].elements, 'made of blazing flame.');
  assert.equal(captured.options.tint, '#ff6600');
  assert.match(captured.options.attribute.name, /^FIRE AND /);
});

test('@参考图N in 提示词补充 names that source on the board', async () => {
  const { captured } = await runTwoReferences(null, { preset: FIRE, supplement: 'add sparks of @参考图1 and @参考图3' });
  assert.equal(captured.options.supplementEnglish, 'add sparks of the fire material and the glowing petal material');
  let n = 0;
  const pictures = await runTwoReferences(() => (n++ === 0 ? { ok: true, material: { ...LOCAL_MATERIAL } } : { ok: false }), { supplement: 'add @参考图2' });
  assert.equal(pictures.captured.options.supplementEnglish, 'add the material of <Picture 2>');
});

// Live 2.0.548: the local 9B gave REFMARK1X back as REMARK1X and the whole run was refused.
test('a misspelled @参考图 placeholder from the translation still names its source', async () => {
  const reply = (payload) => payload.purpose === 'aifx-supplement'
    ? { ok: true, supplement: 'water splash style as in REMARK1X image' }
    : { ok: true, material: { ...LOCAL_MATERIAL } };
  const { captured } = await runTwoReferences(reply, { preset: FIRE, supplement: '水花風格如@参考图1圖片樣式' });
  assert.equal(captured.options.supplementEnglish, 'water splash style as in the fire material image');
});

test('an @参考图N with nothing behind it stops the run before anything is read', async () => {
  const p = page({ withState: true });
  p.context.NovaFlowAifxRestyleWorkflow = { getPreset: () => null, splitSupplement: (text) => ({ additions: text, spread: '', colour: null }) };
  p.context.NovaFlowAifxRestyleClient = { ensureRuntime: async () => true };
  Object.assign(p.context, { addEventListener() {}, removeEventListener() {} });
  Object.assign(p.context.__aifxState, { source: {}, references: [{ blob: {}, image, fileName: 'a.png' }], supplement: '用 @参考图3' });
  await assert.rejects(p.api.runProductionPipeline(), /@参考图3 没有对应/);
  assert.equal(p.calls.local.length, 0);
});

test('one material board: 风格库 pick and uploads side by side, no note, renamed picker', () => {
  // 2026-11-26: the picker reads the reference pictures, so it is labelled 识图模型.
  assert.match(runtimeSource, /<div class="aifx-material-engine-label"[^>]*>识图模型<\/div>/);
  assert.doesNotMatch(runtimeSource, />材质识别</);
  assert.match(runtimeSource, /data-material-board/);
  assert.doesNotMatch(runtimeSource, /风格让位|已让位给参考图|data-action="clear-style"|aifx-current-card/);
  // 2026-11-26: the template upload box became 上传资源 on the 资源列表; it also takes one picture now.
  assert.match(runtimeSource, /title="一张图、一段黑底特效动画（MP4 \/ WebM \/ GIF）或一组 PNG 序列帧；也可以直接拖进来">上传资源</);
  assert.doesNotMatch(runtimeSource, /data-template-help/);
});

// Dylan, 2026-11-05: 风格库应该能多样添加 - a second pick joins the first instead of replacing it.
test('several 风格库 picks are all materials: nothing read, nothing sent as a picture', async () => {
  const p = page({ withState: true });
  const ICE = { id: 'ice', label: '冰霜', name: 'ICE', material: 'made of cracked ice.', breakup: '', accent: '#9fe3f5' };
  const presets = { fire: FIRE, ice: ICE };
  const captured = {};
  p.context.NovaFlowAifxRestyleWorkflow = {
    getPreset: (id) => presets[id] || null,
    splitSupplement: (text) => ({ additions: text, spread: '', colour: null }),
    referenceMaterial: (reads) => { captured.reads = reads; return 'blended'; },
    defaultStrengthFor: (id) => { captured.strengthFor = id; return 20; },
    buildWorkflow: (options) => { captured.options = options; throw new Error('stop here'); },
  };
  Object.assign(p.context, { addEventListener() {}, removeEventListener() {} });
  p.context.NovaFlowAifxRestyleClient = { ensureRuntime: async () => true, uploadFile: async (blob, name) => 'up-' + name };
  Object.assign(p.context.__aifxState, { source: { blob: {}, fileName: 'clip.mp4', width: 512, height: 512, duration: 1 }, presets: ['fire', 'ice'] });
  await assert.rejects(p.api.runProductionPipeline(), /stop here/);
  assert.equal(p.calls.local.length, 0);
  assert.deepEqual([...captured.reads].map((read) => read.name), ['FIRE', 'ICE']);
  assert.equal(captured.options.attribute.name, 'FIRE AND ICE');
  assert.equal(captured.options.tint, '#ff6600');
  assert.deepEqual([...captured.options.referenceImages], []);
  assert.equal(captured.strengthFor, '');
  assert.match(runtimeSource, /togglePreset\(preset\.id\)/);
  assert.doesNotMatch(runtimeSource, /state\.attribute\b/);
});

// 2026-11-28: the local reads go to a node's local 9B as a scoped business task (the old unscoped
// call landed on the retired prompt-assistant route and failed at once), and a failure is said in full.
test('local reads name the local 9B, and a failed translation says why', async () => {
  const p = page();
  await p.api.recognizeMaterial({}, image);
  assert.equal(p.calls.local[0].assistantSelectionScope, 'aifx-material');
  assert.equal(p.calls.local[0].assistantModelId, 'qwen3.5-9b-heretic');
  p.context.localReply = () => ({ ok: false, errorCode: 'qwen-business-text-only', error: '算力节点上的 Foart 助手版本较旧' });
  assert.equal(await p.api.translateSupplement('下缘不断滴落融水'), '');
  assert.equal(p.calls.local.at(-1).assistantSelectionScope, 'aifx-material');
  assert.equal(p.calls.local.at(-1).assistantProvider, 'local');
  // 2026-11-30: a description that could not be translated stops the run with the reason (it used to go to the model as Chinese)
  assert.match(runtimeSource, /const why = \(english \? '翻译丢了 @参考图' : supplementFailure/);
  assert.match(runtimeSource, /特效描述没能翻成英文，这次没有生成。原因：/);
  assert.match(runtimeSource, /showNotice\(runNotices\.join\('；'\) \+ '。' \+ \(why\.length \? '原因：'/);
});

test('the page runtime sends 特效 local reads to the pooled Qwen business route', () => {
  assert.match(webRuntimeSource, /payload\.assistantSelectionScope === 'aifx-material' && payload\.assistantProvider === 'local'\) return aifxLocalRead\(action,payload\)/);
  assert.match(webRuntimeSource, /const \{assistantSelectionScope,\.\.\.request\}=payload;[\s\S]{0,200}const result=await localPromptAssistant\(action,request\);/);
  assert.match(webRuntimeSource, /result\.errorCode==='qwen-business-text-only'[\s\S]{0,120}请更新 Foart 助手/);
});
