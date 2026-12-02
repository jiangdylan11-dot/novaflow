// 提示词助手 on the compute machine.
//
// The desktop client starts prompt-assistant-service.py beside ComfyUI's own
// Python and talks to it over stdin/stdout, one JSON line per request. The
// browser and desktop use the same CPU protocol process. Production inference
// is delegated to the shared Flash session; the process does not load weights.
//
// Production uses the shared, owned Flash brain. PE and the old NF4 path stay
// in this file until phase E, but they start only when
// NOVAFLOW_LEGACY_PROMPT_ASSISTANT=1 is set for diagnostics. A missing Flash
// model returns flash-model-missing and does not spawn prompt-assistant-service.py.
//
// The model shares the GPU with the drawing runtime, so a request follows the
// desktop's order: refuse while a task runs, ask ComfyUI to unload, run the
// script, then stop it again so the next 绘图 has its memory back.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { planNaturalUiDraft } from './complete-ui-draft.mjs';
import { planNativeUiDraft } from './native-ui-draft.mjs';
import { planUiCatalog, cpuCatalog, probeUiCatalogCpu } from './ui-catalog-planner.mjs';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStrataPromptAssistant, strataConfigPath as defaultStrataConfigPath, readStrataConfig } from './strata-prompt-assistant.mjs';
import { createQwenPrivateInferenceBridge } from './qwen-private-inference-bridge.mjs';
import { foartRuntimeJsonPath } from './runtime-location.mjs';
import { uiLayerSplitFiles, runUiLayerSplit } from './ui-layer-split-node.mjs';

export const MODEL_TYPE = 'qwen3_vl_8b_abliterated_nf4';
export const MODEL_DIR = 'Huihui-Qwen3-VL-8B-Instruct-Abliterated';
export const CACHE_DIR = MODEL_DIR + '-novaflow-bnb-nf4-v1';
// The cache folder's own marks, as prompt_assistant/qwen3_vl_adapter.py writes them.
const CACHE_MANIFEST = 'novaflow_nf4_cache.json';
const CACHE_SCHEMA = 'nf.qwen3-vl.bnb-nf4-cache.v1';
const CACHE_INVALID_MARKER = '.novaflow-cache-invalid.json';
export const MODEL_MISSING_ERROR = '未配置千问 3 提示词模型：请把 NF4 缓存文件夹放到模型目录的 prompt_assistant\\cache\\' + CACHE_DIR
  + '，或把原始模型文件夹放到 prompt_assistant\\' + MODEL_DIR;
const H3_REVERSE_PURPOSES = ['minimax-h3-i2v-reverse', 'minimax-h3-fl2v-reverse'];
const START_TIMEOUT_MS = 12000;
const STOP_TIMEOUT_MS = 5000;

function runtimeJsonDefault() {
  return foartRuntimeJsonPath();
}

/** The script that does the inference, shipped with the desktop client and copied beside this app. */
export function serviceScriptPath() {
  const candidates = [
    join(process.env.FOART_APP_RESOURCES || process.resourcesPath || '', 'desktop-license', 'prompt-assistant-service.py'),
    fileURLToPath(new URL('../../../particle-editor-desktop/prompt-assistant-service.py', import.meta.url))
  ];
  return candidates.find(path => path && existsSync(path)) || candidates[0];
}

function readRuntime(path) {
  try {
    const data = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
    return { installPath: resolve(String(data.installPath || dirname(path))), modelsPath: String(data.modelsPath || '').trim() };
  } catch {
    return { installPath: dirname(path), modelsPath: '' };
  }
}

function isFile(path) { try { return Boolean(path) && statSync(path).isFile(); } catch { return false; } }
function isDir(path) { try { return Boolean(path) && statSync(path).isDirectory(); } catch { return false; } }
const readJson = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const isQwen3Config = config => Array.isArray(config?.architectures) && config.architectures.includes('Qwen3VLForConditionalGeneration');

/** model.safetensors, or every shard model.safetensors.index.json names, inside the folder. */
function hasWeights(folder) {
  if (existsSync(join(folder, 'model.safetensors'))) return true;
  const indexPath = join(folder, 'model.safetensors.index.json');
  if (!existsSync(indexPath)) return false;
  const shards = Array.from(new Set(Object.values(readJson(indexPath)?.weight_map || {}))).map(name => String(name || '').trim()).filter(Boolean);
  return shards.length > 0 && shards.every(name => {
    const full = resolve(folder, name);
    const rel = relative(resolve(folder), full);
    return rel && !rel.startsWith('..') && !isAbsolute(rel) && isFile(full);
  });
}

/** The raw Huihui-Qwen3-VL-8B folder: what the NF4 cache is built from. */
function isReverseModelDir(candidate) {
  try {
    if (!isDir(candidate)) return false;
    for (const name of ['config.json', 'tokenizer_config.json', 'preprocessor_config.json']) {
      if (!existsSync(join(candidate, name))) return false;
    }
    return isQwen3Config(readJson(join(candidate, 'config.json'))) && hasWeights(candidate);
  } catch {
    return false;
  }
}

/**
 * The NF4 cache folder the script loads the model from. The structure only:
 * whether it still matches this machine's torch / transformers / bitsandbytes
 * is the script's call when it loads it.
 */
export function isReverseCacheDir(candidate) {
  try {
    if (!isDir(candidate) || existsSync(join(candidate, CACHE_INVALID_MARKER))) return false;
    if (readJson(join(candidate, CACHE_MANIFEST))?.schema !== CACHE_SCHEMA) return false;
    const config = readJson(join(candidate, 'config.json'));
    if (!isQwen3Config(config) || config?.quantization_config?.quant_method !== 'bitsandbytes') return false;
    const has = name => isFile(join(candidate, name));
    if (!has('tokenizer.json') && !has('tokenizer_config.json')) return false;
    if (!has('processor_config.json') && !has('preprocessor_config.json')) return false;
    if (!has('chat_template.jinja') && !(has('tokenizer_config.json') && readJson(join(candidate, 'tokenizer_config.json'))?.chat_template)) return false;
    return hasWeights(candidate);
  } catch {
    return false;
  }
}

function sanitizeFileName(value, fallback = 'image.png') {
  const name = String(value || '').replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, '_').trim().slice(0, 120);
  return name && name !== '.' && name !== '..' ? name : fallback;
}

function failureMetadata(value) {
  const direct = value && typeof value === 'object' ? value : {};
  const nested = direct.failure && typeof direct.failure === 'object' ? direct.failure : {};
  const source = { ...direct, ...nested };
  const clean = (field, max) => String(source[field] || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  const metadata = {};
  for (const [field, max] of [['errorCode', 80], ['message', 240], ['reverseProvider', 120], ['providerFailureCode', 80], ['requestedVisualSchema', 40], ['failureCategory', 48], ['failureClass', 80], ['generationGate', 32]]) {
    const text = clean(field, max);
    if (text) metadata[field] = text;
  }
  const leaf = clean('validationLeaf', 80);
  if (['visual-semantics', 'visual-person-count', 'visual-body-exposure', 'visual-age', 'visual-interaction', 'visual-signals', 'visual-fact-classification'].includes(leaf)) metadata.validationLeaf = leaf;
  for (const field of ['retryable', 'retryAttempted', 'legacyFallbackSuppressed', 'sensitivePromptBlocked']) {
    if (typeof source[field] === 'boolean') metadata[field] = source[field];
  }
  if (Number.isFinite(Number(source.retryCount))) metadata.retryCount = Math.max(0, Math.min(2, Math.trunc(Number(source.retryCount))));
  const inference = source.localInference;
  if(['strata','qwen-cpu'].includes(inference?.analysisBackend) && Array.isArray(inference.requests) && inference.requests.length<=128) {
    const requests=inference.requests.filter(item=>item && Number.isFinite(item.requestMs) && item.requestMs>=0).map(item=>({
      requestId:String(item.requestId || '').slice(0,240),model:String(item.model || '').slice(0,2000),requestMs:item.requestMs,
      finishReason:String(item.finishReason || '').slice(0,40),status:item.status==='completed'?'completed':'error',
      imageCount:Math.max(0,Math.min(16,Number(item.imageCount) || 0)),
      ...(item.usage && typeof item.usage==='object'?{usage:item.usage}:{})
    }));
    metadata.localInference={analysisBackend:inference.analysisBackend,scope:'python-business-request',inferencePerformed:requests.length>0,
      requestCount:requests.length,requestMs:requests.reduce((sum,item)=>sum+item.requestMs,0),requests};
  }
  return metadata;
}

function failureCodes(result) {
  const codes = [];
  const push = value => { const code = String(value || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 120); if (code) codes.push(code); };
  const collect = source => {
    if (!source || typeof source !== 'object') return;
    push(source.errorCode); push(source.providerFailureCode); push(source.failureClass);
    if (source.failure && typeof source.failure === 'object') collect(source.failure);
    if (source.data && typeof source.data === 'object') collect(source.data);
  };
  collect(result);
  return codes;
}

const CACHE_PREPARATION_CODES = ['cache-preparation-required', 'cache-invalid-rebuild-required'];
// Some feature paths wrap the adapter error into their own message; the code still shows in the text.
const isCachePreparationFailure = result => failureCodes(result).some(code => CACHE_PREPARATION_CODES.includes(code))
  || (result?.ok === false && CACHE_PREPARATION_CODES.some(code => String(result?.error || '').includes(code)));

// ---------------------------------------------------------------- payloads
// The same limits the desktop's IPC handlers apply before the script sees a
// request; a browser talks to the script only through these.

function h3ReferenceFrames(value, requirements = '') {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 36) throw new Error('H3 参考画面数量无效');
  const labels = new Set((requirements.match(/^Available resource labels:[^\n]*/im)?.[0] || '').match(/<(?:Picture|Video) [1-9]\d*>/g) || []);
  const seen = new Map();
  let bytes = 0;
  return value.map(item => {
    const label = String(item?.label || '');
    const dataUrl = String(item?.dataUrl || '');
    if (!labels.has(label) || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) throw new Error('H3 参考画面与素材不匹配');
    bytes += dataUrl.length;
    if (dataUrl.length > 2500000 || bytes > 16000000) throw new Error('H3 参考画面过大');
    if (label.startsWith('<Picture')) {
      if (seen.has(label)) throw new Error('H3 参考图重复');
      seen.set(label, 0);
      return { label, dataUrl };
    }
    const timeSeconds = Number(item?.timeSeconds);
    const previous = seen.get(label);
    if (!Number.isFinite(timeSeconds) || timeSeconds < 0 || timeSeconds > 15 || (previous != null && timeSeconds <= previous)) throw new Error('H3 参考视频帧时间无效');
    seen.set(label, timeSeconds);
    return { label, dataUrl, timeSeconds };
  });
}

function expectedRect(value) {
  if (!value || typeof value !== 'object') return null;
  const box = ['xNorm', 'yNorm', 'wNorm', 'hNorm'].map(key => Number(value[key]));
  const [x, y, w, h] = box;
  if (!box.every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.0001 || y + h > 1.0001) return null;
  const round = n => Math.round(n * 10000) / 10000;
  return { xNorm: round(x), yNorm: round(y), wNorm: round(w), hNorm: round(h) };
}

function mandatoryChecklist(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.slice(0, 48).map(item => {
    if (!item || typeof item !== 'object') return null;
    const checklistToken = String(item.checklistToken || '').trim();
    const semanticToken = String(item.semanticToken || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(semanticToken)) return null;
    if (!/^region-[1-9]\d{0,2}:[a-z0-9][a-z0-9-]{0,63}$/.test(checklistToken)) return null;
    if (!checklistToken.endsWith(':' + semanticToken) || seen.has(checklistToken)) return null;
    seen.add(checklistToken);
    const rect = expectedRect(item.expectedRect);
    return {
      checklistToken,
      regionId: String(item.regionId || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120),
      kind: String(item.kind || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '').slice(0, 48),
      semanticToken,
      ...(rect ? { expectedRect: rect } : {})
    };
  }).filter(Boolean);
}

export function normalizeOptimizeRequest(payload = {}) {
  const prompt = String(payload.prompt || '');
  const negativePrompt = String(payload.negativePrompt || '');
  const surface = String(payload.surface || '').trim().slice(0, 80);
  const purpose = String(payload.purpose || '').trim().slice(0, 80);
  const usesUiQwen = surface === 'ui-design' && payload.targetEngine === 'qwen-2.1';
  const usesH3 = purpose.toLowerCase().replace(/_/g, '-') === 'minimax-h3-prompt-enhance';
  // H3 requirements carry the whole source prompt, the labels and then the
  // user's own request last; the script takes up to 48000, so a shorter cut
  // here would drop exactly that request.
  const requirements = String(payload.requirements || '').trim().slice(0, usesH3 ? 48000 : usesUiQwen ? 4000 : 2000);
  const currentPrompt = String(payload.currentPrompt ?? payload.current_prompt ?? prompt).trim().slice(0, 20000);
  const h3Mode = String(payload.h3Mode ?? payload.h3_mode ?? '').trim().slice(0, 80);
  const h3Duration = payload.durationSeconds ?? payload.duration_seconds ?? payload.duration;
  const h3VisualSchema = String(payload.visualSchema ?? payload.visual_schema ?? '').trim().slice(0, 80);
  const requestedSchema = String(payload.promptSchema ?? payload.prompt_schema ?? '').trim();
  const nativeContract=payload.promptContract==='qwen21-native-rewrite-v3';
  if(payload.promptContract!==undefined && (!nativeContract || (payload.assistantSelectionScope!==undefined && payload.assistantSelectionScope!=='xiaotao') ||
    payload.assistantProvider!=='local' || payload.assistantModelId!=='qwen3.5-9b-heretic' || surface!=='art' || purpose!=='optimize' ||
    payload.targetEngine!=='qwen-2.1' || payload.qwenPromptMode!=='txt2img' || payload.nsfw===true || !currentPrompt || negativePrompt.length>12000))
    throw new Error('本地 Qwen 原生提示词优化范围无效');
  const promptSchema = surface === 'art' && purpose === 'optimize' && Boolean(currentPrompt) && requestedSchema === 'nf.art.prompt.v1' ? requestedSchema : '';
  const requestedDetail = String(payload.promptDetailMode ?? payload.prompt_detail_mode ?? '').trim();
  const promptDetailMode = promptSchema === 'nf.art.prompt.v1' && requestedDetail === 'simple-structured-v1'
    && currentPrompt.length <= 120 && !/[\r\n]/u.test(currentPrompt)
    && !/__NOVAFLOW_[A-Z0-9_:-]+__/iu.test(currentPrompt)
    && !/@(?:参考图[1-9][0-9]*|视频参考|声音参考)/u.test(currentPrompt)
    && !/\[[^\]\r\n]{1,32}\]|【[^】\r\n]{1,32}】/u.test(currentPrompt)
    ? requestedDetail : '';
  const ordinaryArtPatch = purpose === 'optimize' && Boolean(currentPrompt) && ['', 'art', 'drawing', 'image'].includes(surface.toLowerCase());
  const policy = payload.contentPolicy && typeof payload.contentPolicy === 'object' && !Array.isArray(payload.contentPolicy) ? payload.contentPolicy : null;
  return {
    timeoutMs: usesH3 || (ordinaryArtPatch && !promptSchema) ? 900000 : 300000,
    request: {
      prompt, negativePrompt,
      supportsNegativePrompt: payload.supportsNegativePrompt !== false,
      nsfw: payload.nsfw === true,
      requirements, surface, purpose, provider: 'local', currentPrompt,
      ...(surface==='art' && payload.targetEngine==='qwen-2.1' ? {targetEngine:'qwen-2.1',qwenPromptMode:payload.qwenPromptMode==='img2img'?'img2img':'txt2img'} : {}),
      ...(surface==='art' && payload.targetEngine==='qwen-2.1' && payload.agentModelLanguage==='en' ? {agentModelLanguage:'en'} : {}),
      ...(nativeContract ? {promptContract:'qwen21-native-rewrite-v3'} : {}),
      ...(usesUiQwen ? { targetEngine:'qwen-2.1', supportsNegativePrompt:payload.supportsNegativePrompt !== false, uiDesignIntent:payload.uiDesignIntent, uiPreserveLayout:payload.uiPreserveLayout } : {}),
      ...(usesH3 ? { h3ReferenceFrames: h3ReferenceFrames(payload.h3ReferenceFrames, requirements) } : {}),
      ...(usesH3 && payload.h3Reverse === true ? { h3Reverse: true } : {}),
      ...(usesH3 && payload.agentCompileForGeneration === true ? { agentCompileForGeneration: true } : {}),
      ...(usesH3 && h3Mode ? { h3Mode } : {}),
      ...(usesH3 && h3Duration !== undefined && h3Duration !== null && h3Duration !== '' ? { durationSeconds: h3Duration } : {}),
      ...(usesH3 && h3VisualSchema ? { visualSchema: h3VisualSchema } : {}),
      // As for reverse: with a policy the script checks the user's words for minors before writing.
      ...(usesH3 && policy ? { contentPolicy: { sensitiveVisualAnalysis: policy.sensitiveVisualAnalysis === true, allSubjectsConfirmedAdult: policy.allSubjectsConfirmedAdult === true } } : {}),
      ...(promptSchema ? { promptSchema } : {}),
      ...(promptDetailMode ? { promptDetailMode } : {})
    }
  };
}

// 美工 反推 sends '用户提示词：…\n用户补充要求：…'; past the cap the prompt is
// shortened, never the 补充要求 after it.
function keepSupplement(text, cap) {
  if (text.length <= cap) return text;
  const at = text.lastIndexOf('\n用户补充要求');
  const tail = at > 0 ? text.slice(at) : '';
  return tail && tail.length < cap ? text.slice(0, cap - tail.length) + tail : text.slice(0, cap);
}

const PE_MODEL_FILE = 'qwen3.5_9b_qwen_image_2.1_pe_i2i.int8_convrot.safetensors';
function usesUiLayerSplitMode(payload) { return payload?.mode === 'coarse-v2' || payload?.mode === 'fine-v2' ? payload.mode : ''; }
export function normalizeReverseRequest(payload = {}) {
  const surface = String(payload.surface || '').trim().slice(0, 80);
  const purpose = String(payload.purpose || '').trim().slice(0, 80);
  const normalizedPurpose = purpose.toLowerCase().replace(/_/g, '-');
  const usesUiQwen = surface === 'ui-design' && payload.targetEngine === 'qwen-2.1';
  const usesH3 = H3_REVERSE_PURPOSES.includes(normalizedPurpose);
  const requirements = usesH3 ? String(payload.requirements || '').trim().slice(0, 12000) : keepSupplement(String(payload.requirements || '').trim(), usesUiQwen ? 4000 : 2000);
  const currentPrompt = String(payload.currentPrompt ?? payload.current_prompt ?? payload.prompt ?? '').trim().slice(0, 20000);
  const language = String(payload.preferredOutputLanguage || '').trim().toLowerCase();
  const preferredOutputLanguage = usesH3 ? (language === 'en' ? 'en' : language === 'zh-cn' ? 'zh-CN' : '') : '';
  const checklist = mandatoryChecklist(payload.mandatoryChecklist);
  const images = Array.isArray(payload.images) ? payload.images.map((item, index) => ({
    name: sanitizeFileName(item?.name, 'reference_' + (index + 1) + '.png'),
    slotType: String(item?.slotType || item?.role || '').slice(0, 80),
    role: String(item?.role || item?.slotType || '').slice(0, 80),
    label: String(item?.label || '').slice(0, 80),
    dataUrl: String(item?.dataUrl || '')
  })).filter(item => item.dataUrl) : [];
  if (Array.isArray(payload.images) && images.length !== payload.images.length) throw new Error('参考图数据无效，本次未截断提交');
  const visualSchema = String(payload.visualSchema || '').trim().slice(0, 80);
  if (usesH3 && visualSchema !== 'nf.h3.visual.v1') throw new Error('MiniMax H3 reverse requires visualSchema nf.h3.visual.v1');
  if (usesH3 && (typeof payload.userPrompt !== 'string' || typeof payload.userRequirements !== 'string')) throw new Error('MiniMax H3 reverse requires explicit userPrompt and userRequirements fields');
  const policy = payload.contentPolicy && typeof payload.contentPolicy === 'object' ? payload.contentPolicy : {};
  const usesUiSplit = purpose === 'ui-layer-proposal' && surface === 'ui-design';
  if (usesUiSplit && (images.length !== 1 || visualSchema !== 'nf.ui.split.v1')) throw new Error('UI 拆图需一张原图及有效识别协议');
  const usesUiLayerSplit = purpose === 'ui-layer-split' && surface === 'ui-design';
  // 粗拆 / 细拆 (ui_split_v2) need no confirmed boxes: the screen alone, or the screen plus the picked layers
  const uiSplitMode = usesUiLayerSplitMode(payload);
  if (usesUiLayerSplit && uiSplitMode && (images.length !== 1 || visualSchema !== 'nf.ui.layers.v1')) throw new Error('UI 拆图需一张原图');
  const uiSplitPick = usesUiLayerSplit && uiSplitMode === 'fine-v2' ? (Array.isArray(payload.pick) ? payload.pick : []).slice(0, 60).map(item => ({
    name: String(item?.name || '').slice(0, 120), group: String(item?.group || '').slice(0, 60), x: Math.round(Number(item?.x) || 0), y: Math.round(Number(item?.y) || 0),
    dataUrl: String(item?.dataUrl || '') })).filter(item => /^data:image\/(png|webp|jpeg);base64,/.test(item.dataUrl)) : [];
  if (usesUiLayerSplit && uiSplitMode === 'fine-v2' && !uiSplitPick.length) throw new Error('请先点选要做对象拆分的图层');
  if (usesUiLayerSplit && !uiSplitMode && (images.length !== 1 || visualSchema !== 'nf.ui.layers.v1' || !Array.isArray(payload.regions) || !payload.regions.length || payload.regions.length > 160)) throw new Error('UI 拆图需一张原图及确认过的区域');
  const uiLayerRegions = usesUiLayerSplit && !uiSplitMode ? payload.regions.map((region, index) => ({
    id: String(region?.id || 'region_' + (index + 1)).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80),
    name: String(region?.name || '').slice(0, 120),
    kind: String(region?.kind || '').slice(0, 20),
    box: Array.isArray(region?.box) ? region.box.slice(0, 4).map(Number) : [],
    parentId: String(region?.parentId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80),
    text: String(region?.text || '').slice(0, 200)
  })) : [];
  if (uiLayerRegions.some(region => region.box.length !== 4 || region.box.some(n => !Number.isFinite(n) || n < 0 || n > 1000))) throw new Error('UI 拆图区域坐标无效');
  const usesVisualV2 = purpose === 'static-image-reverse' && images.length === 1 && visualSchema === 'nf.visual.v2';
  return {
    usesVisualV2,
    timeoutMs: usesH3 ? 180000 * Math.max(1, images.length) : usesUiLayerSplit ? 1200000 : 300000,
    request: {
      images, requirements, surface, purpose, provider: 'local', currentPrompt,
      ...(usesUiQwen ? { targetEngine:'qwen-2.1', supportsNegativePrompt:payload.supportsNegativePrompt !== false, uiDesignIntent:payload.uiDesignIntent, uiPreserveLayout:payload.uiPreserveLayout } : {}),
      ...(usesH3 ? { userPrompt: payload.userPrompt.trim().slice(0, 20000), userRequirements: payload.userRequirements.trim().slice(0, 12000), h3Mode: payload.h3Mode, durationSeconds: payload.durationSeconds } : {}),
      ...(preferredOutputLanguage ? { preferredOutputLanguage } : {}),
      mandatoryChecklist: checklist,
      mandatoryChecklistTokens: checklist.map(item => item.checklistToken),
      ...(usesH3 ? { visualSchema, contentPolicy: { sensitiveVisualAnalysis: policy.sensitiveVisualAnalysis === true, allSubjectsConfirmedAdult: policy.allSubjectsConfirmedAdult === true } } : {}),
      ...(usesVisualV2 ? { visualSchema, nsfw: payload.nsfw === true } : {}),
      ...(usesUiLayerSplit ? { visualSchema, targetEngine: 'ui-layer-split', regions: uiLayerRegions, ...(uiSplitMode ? { mode: uiSplitMode, pick: uiSplitPick } : {}) } : {}),
      ...(usesUiSplit ? { visualSchema, targetEngine: 'ui-split', ...(payload.uiSplitScope === 'children' ? { uiSplitScope: 'children', uiSplitGroupName: String(payload.uiSplitGroupName || '').slice(0, 120) } : {}) } : {})
    }
  };
}

// ---------------------------------------------------------------- ComfyUI
async function inspectQueue(baseUrl, timeoutMs = 2500) {
  try {
    const res = await fetch(baseUrl + '/queue', { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { ok: false, state: 'indeterminate', error: 'HTTP ' + res.status };
    const data = await res.json();
    if (!Array.isArray(data?.queue_running) || !Array.isArray(data?.queue_pending)) return { ok: false, state: 'indeterminate', error: 'invalid_queue_shape' };
    const running = data.queue_running.length, pending = data.queue_pending.length;
    return { ok: true, state: running + pending > 0 ? 'busy' : 'idle', running, pending };
  } catch (error) {
    // Nothing listening: the drawing runtime is off and owes us no memory.
    const code = String(error?.cause?.code || error?.code || '');
    if (code === 'ECONNREFUSED' || code === 'ENOTFOUND') return { ok: true, state: 'no-listener' };
    return { ok: false, state: 'indeterminate', error: String(error?.name === 'TimeoutError' ? 'timeout' : error?.message || error) };
  }
}

async function freeMemory(baseUrl, timeoutMs = 15000) {
  const post = async path => {
    try {
      const res = await fetch(baseUrl + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ unload_models: true, free_memory: true }), signal: AbortSignal.timeout(timeoutMs) });
      return { ok: res.ok, status: res.status };
    } catch (error) { return { ok: false, error: String(error?.message || error) }; }
  };
  const first = await post('/free');
  return first.status === 404 ? post('/api/free') : first;
}

// Only the verified Qwen private Python bridge receives this narrow OS/runtime
// environment. Do not pass API credentials, proxy credentials or arbitrary
// interpreter settings from the worker environment to its child process.
const QWEN_PYTHON_ENV_KEYS = new Set([
  'PATH','PATHEXT','SYSTEMROOT','WINDIR','COMSPEC','TEMP','TMP',
  'USERPROFILE','HOMEDRIVE','HOMEPATH','HOME','APPDATA','LOCALAPPDATA','PROGRAMDATA',
  'CUDA_PATH','CUDA_VISIBLE_DEVICES','CUDA_DEVICE_ORDER','CUDA_MODULE_LOADING','CUDA_CACHE_PATH',
  'NVIDIA_VISIBLE_DEVICES','LD_LIBRARY_PATH','LANG','LC_ALL'
]);
export function qwenBusinessPythonEnvironment(source = {}, overrides = {}) {
  const result = {};
  for (const entries of [source || {}, overrides || {}]) {
    for (const [key, value] of Object.entries(entries)) {
      const normalized = key.toUpperCase();
      if (QWEN_PYTHON_ENV_KEYS.has(normalized) && typeof value === 'string') result[normalized] = value;
    }
  }
  return result;
}

export function createPromptAssistant({ worker, comfyUrls = [], logger, pythonPath, serviceScript, runtimeJsonPath, modelPath, cachePath, env, analysisBackend, strataConfigPath: suppliedStrataConfigPath, communityCpuTrialForDevelopment = false, qwenBusinessBridge = false, qwenBusinessTextOnly = false, qwenRotationCandidateEnabled = false, qwenPlanEnabled = false, qwenPlanVerificationEnabled = false, qwenImageEditEnabled = false, qwenSession = undefined, qwenBusinessReady: suppliedQwenBusinessReady = null } = {}) {
  const candidateConfigPath = suppliedStrataConfigPath || defaultStrataConfigPath(runtimeJsonPath || process.env.NOVAFLOW_RUNTIME_JSON);
  const candidateConfig = readStrataConfig(candidateConfigPath);
  const log = logger || (() => {});
  const requestedBackend = String(analysisBackend || process.env.NOVAFLOW_PROMPT_ASSISTANT_BACKEND || 'strata').trim().toLowerCase() || 'strata';
  const legacyDiagnostics = process.env.NOVAFLOW_LEGACY_PROMPT_ASSISTANT === '1';
  // Product calls are Flash/Strata even if a caller or the environment still
  // says pe or the old VLM. The diagnostic flag is the only way to start PE.
  const selectedBackend = requestedBackend !== 'strata' && legacyDiagnostics ? requestedBackend : 'strata';
  if (requestedBackend !== 'strata' && !legacyDiagnostics) {
    log('ignored non-strata prompt assistant backend; production stays on Flash', { requested: requestedBackend });
  }
  // The Python process retains the task protocols and CPU compilers. When
  // Flash is selected it is a client of an already-owned session, never a
  // fallback that loads PE weights on its own.
  analysisBackend = selectedBackend;
  let flashSession = null, qwenBridge = null;
  let proc = null, startPromise = null, stopPromise = null, lease = null;
  let nextId = 1, buffer = '', stderrTail = [], pending = new Map();
  let lastError = '', lastWarning = '';
  // The pool task the worker is running for us: its own currentTaskId, not a drawing holding the GPU.
  let ownTaskId = '';
  let taskIsCancelled = () => false;

  function config() {
    const runtimeJson = runtimeJsonPath || process.env.NOVAFLOW_RUNTIME_JSON || runtimeJsonDefault();
    const runtime = readRuntime(runtimeJson);
    const script = serviceScript || serviceScriptPath();
    const python = pythonPath || process.env.NOVAFLOW_PROMPT_ASSISTANT_PYTHON
      || [join(runtime.installPath, 'engine', 'python', 'python.exe')].find(existsSync) || 'python';
    if (analysisBackend === 'strata') {
      if(flashSession?.identity?.id==='qwen35-heretic') {
        const file=flashSession.identity.path || '',modelExists=isFile(file),serviceExists=isFile(script);
        return {modelType:'qwen35_heretic_local',modelPath:file,modelFolderReady:modelExists,cachePath:'',cacheReady:false,
          modelExists,serviceScript:script,serviceExists,pythonPath:python,comfyRoot:process.env.NOVAFLOW_COMFY_ROOT || join(runtime.installPath,'engine','ComfyUI'),
          runtimeJsonPath:runtimeJson,enabled:modelExists&&serviceExists,runtimeStatus:lease?'推理中':modelExists?'模型可用':'未配置模型',
          error:!serviceExists?'Prompt Assistant 服务脚本不存在':modelExists?lastError:'Qwen 本地模型尚未安装完整'};
      }
      const files = candidateConfig?.modelFiles || [];
      const file = typeof files[0] === 'string' ? files[0] : files[0]?.path || '';
      const modelExists = files.length > 0 && files.every(item => isFile(typeof item === 'string' ? item : item.path));
      const serviceExists = isFile(script);
      return { modelType:'swift15_qwen38_flash_next_iq2_xs', modelPath:file, modelFolderReady:modelExists,
        cachePath:'', cacheReady:false, modelExists, serviceScript:script, serviceExists, pythonPath:python,
        comfyRoot:process.env.NOVAFLOW_COMFY_ROOT || join(runtime.installPath,'engine','ComfyUI'), runtimeJsonPath:runtimeJson,
        enabled:modelExists && serviceExists, runtimeStatus:lease?'推理中':modelExists?'模型可用':'未配置模型',
        error:!serviceExists?'Prompt Assistant 服务脚本不存在':modelExists?lastError:'Flash 本地模型尚未安装完整' };
    }
    if(analysisBackend==='pe'){
      const file=modelPath||join(runtime.modelsPath||'', 'text_encoders', PE_MODEL_FILE);
      const modelExists=isFile(file),serviceExists=isFile(script);
      return {modelType:'qwen35_pe_i2i',modelPath:file,modelFolderReady:modelExists,cachePath:'',cacheReady:false,modelExists,serviceScript:script,serviceExists,pythonPath:python,comfyRoot:process.env.NOVAFLOW_COMFY_ROOT||join(runtime.installPath,'engine','ComfyUI'),runtimeJsonPath:runtimeJson,enabled:modelExists&&serviceExists,runtimeStatus:lease?'推理中':modelExists?'模型可用':'未配置模型',error:!serviceExists?'Prompt Assistant 服务脚本不存在':modelExists?lastError:'缺少绘图/UI 共用的本地 PE 模型：'+PE_MODEL_FILE};
    }
    // Retained for explicit legacy diagnostics, never an automatic fallback.
    const folders = [modelPath, process.env.NOVAFLOW_PROMPT_ASSISTANT_REVERSE_MODEL_PATH,
      runtime.modelsPath && join(runtime.modelsPath, 'prompt_assistant', MODEL_DIR), runtime.modelsPath && join(runtime.modelsPath, 'vlm', MODEL_DIR)].filter(Boolean);
    const folder = folders.find(isReverseModelDir) || folders[0] || '';
    const cache = cachePath || process.env.NOVAFLOW_PROMPT_ASSISTANT_REVERSE_CACHE_PATH
      || (runtime.modelsPath ? join(runtime.modelsPath, 'prompt_assistant', 'cache', CACHE_DIR) : join(dirname(folder || script), '.novaflow-cache', CACHE_DIR));
    const modelFolderReady = isReverseModelDir(folder), cacheReady = isReverseCacheDir(cache);
    const modelExists = modelFolderReady || cacheReady, serviceExists = isFile(script);
    return {
      modelType: MODEL_TYPE, modelPath: folder, modelFolderReady, cachePath: cache, cacheReady, modelExists,
      serviceScript: script, serviceExists, pythonPath: python,
      comfyRoot: process.env.NOVAFLOW_COMFY_ROOT || join(runtime.installPath, 'engine', 'ComfyUI'), runtimeJsonPath: runtimeJson,
      enabled: modelExists && serviceExists,
      runtimeStatus: lease ? '推理中' : modelExists ? '模型可用' : '未配置模型',
      error: !serviceExists ? 'Prompt Assistant 服务脚本不存在' : modelExists ? lastError : MODEL_MISSING_ERROR
    };
  }

  const publicConfig = cfg => ({
    modelType: cfg.modelType, modelPath: cfg.modelPath, modelFolderReady: cfg.modelFolderReady,
    cachePath: cfg.cachePath, cacheReady: cfg.cacheReady, enabled: cfg.enabled, runtimeStatus: cfg.runtimeStatus
  });

  function rejectPending(message) {
    const items = pending; pending = new Map();
    for (const item of items.values()) { clearTimeout(item.timer); item.reject(new Error(message)); }
  }

  function onStdout(text) {
    buffer += text;
    if(buffer.length>72*1024*1024){lastError='本地推理通信超过上限';void stop();return;}
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) {
        try {
          const message = JSON.parse(line);
          if(message?.type==='qwen-infer-v1') {
            const owner=proc, session=flashSession;
            if(!qwenBridge && owner && session?.identity?.id==='qwen35-heretic')qwenBridge=createQwenPrivateInferenceBridge({session,
              isCurrent:id=>proc===owner && flashSession===session && pending.has(id) && Boolean(lease),
              write:value=>owner.stdin.write(JSON.stringify(value)+'\n')});
            if(!qwenBridge){lastError='本地推理通道未授权';void stop();return;}
            void qwenBridge(message).catch(()=>{lastError='本地推理通道身份无效';void stop();});
            index=buffer.indexOf('\n');continue;
          }
          if (message && message.id !== undefined && pending.has(message.id)) {
            const item = pending.get(message.id);
            pending.delete(message.id);
            clearTimeout(item.timer);
            if (message.ok) item.resolve(message.data);
            else item.reject(Object.assign(new Error(message.error || message.message || 'Prompt Assistant 推理失败'), failureMetadata(message)));
          }
        } catch (error) { lastError = 'Prompt Assistant 输出解析失败：' + String(error?.message || error); }
      }
      index = buffer.indexOf('\n');
    }
  }

  function ensureProcess(cfg) {
    if (proc && !proc.killed) return Promise.resolve(proc);
    if (startPromise) return startPromise;
    startPromise = new Promise((resolvePromise, rejectPromise) => {
      let settled = false, startupFailure = null, startupBuffer = '';
      const settle = (error, child) => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (error) { startPromise = null; rejectPromise(error); } else resolvePromise(child);
      };
      const child = spawn(cfg.pythonPath, [cfg.serviceScript], {
        cwd: dirname(cfg.serviceScript), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...(flashSession?.identity?.id==='qwen35-heretic' ? qwenBusinessPythonEnvironment(process.env, env) : {...process.env, ...(env || {})}), PYTHONIOENCODING: 'utf-8',
          NOVAFLOW_RUNTIME_JSON: cfg.runtimeJsonPath, NOVAFLOW_COMFY_ROOT: cfg.comfyRoot,
          NOVAFLOW_PROMPT_ASSISTANT_COMFY_URL: String(comfyUrls[0]||'http://127.0.0.1:8188').replace(/\/+$/,''),
          NOVAFLOW_PROMPT_ASSISTANT_REVERSE_MODEL_PATH: cfg.modelPath,
          NOVAFLOW_PROMPT_ASSISTANT_REVERSE_MODEL_TYPE: cfg.modelType,
          NOVAFLOW_PROMPT_ASSISTANT_REVERSE_CACHE_PATH: cfg.cachePath,
          NOVAFLOW_PROMPT_ASSISTANT_REVERSE_REQUIRE_CACHE: ['qwen35_pe_i2i','swift15_qwen38_flash_next_iq2_xs','qwen35_heretic_local'].includes(cfg.modelType)?'0':'1',
          ...(analysisBackend === 'strata' ? {
            NOVAFLOW_PROMPT_ASSISTANT_BACKEND:'strata',
            ...(flashSession?.identity?.id==='qwen35-heretic'?{NOVAFLOW_QWEN_STDIO_BRIDGE:'v1'}:{NOVAFLOW_QWEN_STDIO_BRIDGE:''}),
            NOVAFLOW_FLASH_BASE_URL:flashSession?.identity?.id==='qwen35-heretic'?'':candidateConfig?.baseUrl || 'http://127.0.0.1:8198',
            NOVAFLOW_FLASH_MODEL_ID:flashSession?.identity?.id || '',
            NOVAFLOW_FLASH_MAX_TOKENS:String(flashSession?.identity?.id==='qwen35-heretic'?4096:candidateConfig?.maxTokens || 4096),
            NOVAFLOW_FLASH_REASONING_EFFORT:flashSession?.identity?.id==='qwen35-heretic'?'none':flashSession?.requestPolicy?.reasoningEffort || candidateConfig?.reasoningEffort || 'low',
            NOVAFLOW_FLASH_REASONING_BUDGET_TOKENS:String(flashSession?.identity?.id==='qwen35-heretic'?0:flashSession?.requestPolicy?.reasoningBudgetTokens ?? candidateConfig?.reasoningBudgetTokens ?? 1024)
          } : {})
        }
      });
      proc = child; buffer = ''; stderrTail = [];
      // A pipe chunk can end inside a multi-byte character; the decoders keep
      // the tail so no Chinese in an answer turns into U+FFFD here.
      const stdoutDecoder = new StringDecoder('utf8'), stderrDecoder = new StringDecoder('utf8');
      child.stdout.on('data', chunk => {
        const text = stdoutDecoder.write(chunk);
        if (!settled) {
          startupBuffer += text;
          const lines = startupBuffer.split(/\r?\n/); startupBuffer = lines.pop() || '';
          for (const line of lines) {
            let startup = null;
            try { startup = JSON.parse(line.trim()); } catch { continue; }
            if (startup?.type === 'ready') { settle(null, child); break; }
            if (startup?.type === 'startup-error') {
              startupFailure = Object.assign(new Error(startup.error || 'Prompt Assistant 启动失败'), { errorCode: String(startup.errorCode || 'prompt-assistant-startup-error').slice(0, 80), failureCategory: 'resource_busy', retryable: true });
              settle(startupFailure); break;
            }
          }
        }
        onStdout(text);
      });
      child.stderr.on('data', chunk => {
        for (const line of stderrDecoder.write(chunk).split(/\r?\n/)) { const clean = line.trim(); if (clean) stderrTail.push(clean); }
        if (stderrTail.length > 40) stderrTail = stderrTail.slice(-40);
      });
      child.stdin.on('error', error => {
        if (proc !== child) return;
        lastError = 'Prompt Assistant 请求管道已断开：' + String(error?.message || error);
        rejectPending(lastError); settle(error); stop();
      });
      child.once('error', error => { if (proc !== child) return; lastError = String(error?.message || error); proc = null; rejectPending(lastError); settle(error); });
      child.once('exit', (code, signal) => {
        if (proc && proc !== child) return;
        const intentional = child.__intentionalStop === true;
        const detail = stderrTail.slice(-6).join('\n');
        const message = 'Prompt Assistant 服务已退出（code=' + (code ?? '') + ', signal=' + (signal || '') + (detail ? '）：' + detail : '）');
        // A stop we asked for is not a failure; the request's own outcome stays reported.
        if (!intentional) lastError = message;
        proc = null; startPromise = null;
        if (!intentional) rejectPending(message);
        if (settled) return;
        if (startupFailure) settle(startupFailure);
        else if (Number(code) === 73) settle(Object.assign(new Error('Prompt Assistant 本地模型正在另一个 Foart 实例中使用，请等待当前任务完成后重试'), { errorCode: 'prompt-assistant-already-running', failureCategory: 'resource_busy', retryable: true }));
        else settle(new Error(intentional ? 'Prompt Assistant 服务已关闭' : message));
      });
      const timer = setTimeout(() => settle(new Error('Prompt Assistant 服务启动超时')), START_TIMEOUT_MS);
    });
    return startPromise;
  }

  function stop() {
    const child = proc;
    proc = null; startPromise = null; buffer = ''; qwenBridge=null;
    if (!child) return stopPromise || Promise.resolve('not-running');
    const exited = new Promise(resolvePromise => {
      const timer = setTimeout(() => resolvePromise('stop-timeout'), STOP_TIMEOUT_MS);
      timer.unref?.();
      child.once('exit', () => { clearTimeout(timer); resolvePromise('stopped'); });
    });
    stopPromise = exited;
    void exited.finally(() => { if (stopPromise === exited) stopPromise = null; });
    child.__intentionalStop = true;
    try { child.stdin?.write(JSON.stringify({ command: 'shutdown' }) + '\n'); } catch { /* already gone */ }
    try { if (!child.killed) child.kill(); } catch { /* already gone */ }
    rejectPending('Prompt Assistant 服务已关闭');
    return exited;
  }

  function send(child, command, payload, timeoutMs) {
    const id = nextId++;
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => { pending.delete(id); stop(); rejectPromise(new Error('Prompt Assistant 推理超时')); }, Math.max(10000, Number(timeoutMs) || 300000));
      pending.set(id, { resolve: resolvePromise, reject: rejectPromise, timer });
      const failWrite = error => {
        if (!error || !pending.has(id)) return;
        clearTimeout(pending.get(id).timer); pending.delete(id);
        rejectPromise(new Error('Prompt Assistant 请求发送失败：' + String(error.message || error)));
      };
      try { child.stdin.write(JSON.stringify({ id, command, ...payload }) + '\n', failWrite); } catch (error) { failWrite(error); }
    });
  }

  /** Make room on the GPU: nothing may be drawing, and ComfyUI unloads what it holds. */
  async function releaseRuntimes() {
    const state = worker?.getState?.() || {};
    if (state.currentTaskId && state.currentTaskId !== ownTaskId) return { ok: false, state: 'runtime-generation-busy', errorCode: 'runtime-generation-busy', error: '绘图模型正在生成或排队，请等待绘图完成后再优化提示词' };
    let released = false;
    for (const url of new Set(comfyUrls)) {
      const queue = await inspectQueue(url);
      if (queue.state === 'no-listener') continue;
      if (!queue.ok) return { ok: false, state: 'runtime-queue-indeterminate', errorCode: 'runtime-queue-indeterminate', error: '无法确认绘图队列状态，请稍后重试' };
      if (queue.state === 'busy') return { ok: false, state: 'runtime-generation-busy', errorCode: 'runtime-generation-busy', running: queue.running, pending: queue.pending, error: '绘图模型正在生成或排队，请等待绘图完成后再优化提示词' };
      if (!(await freeMemory(url)).ok) return { ok: false, state: 'runtime-memory-release-failed', errorCode: 'runtime-memory-release-failed', error: '绘图模型显存释放失败，请稍后重试' };
      const verified = await inspectQueue(url);
      if (!verified.ok || verified.state !== 'idle') return { ok: false, state: 'runtime-post-release-queue-not-idle', errorCode: 'runtime-post-release-queue-not-idle', error: '释放绘图模型后队列状态发生变化，请等待绘图完成后重试' };
      released = true;
    }
    return { ok: true, state: released ? 'runtime-memory-released' : 'runtime-unavailable-independent', released };
  }

  /**
   * One request, the desktop way: the lease keeps requests serial, the runtime
   * hands over the GPU first, and the script is stopped again afterwards so
   * the next 绘图 finds its memory free.
   */
  async function request(command, payload, timeoutMs) {
    const cfg = config();
    // Strata inference without an owned Flash session must not start the
    // Python service. UI CPU compilers do not come through this function.
      if (analysisBackend === 'strata' && !flashSession && ['optimizePrompt', 'reverseImagePrompt', 'describeArtStyle','qwenImageEdit'].includes(command)) {
      return { ...publicConfig(cfg), ok: false, error: '本地 Flash 模型不可用，请安装本地 Flash 模型后重试', errorCode: 'flash-model-missing' };
    }
    if (!cfg.enabled) return { ...publicConfig(cfg), ok: false, error: cfg.error };
    if (lease) return { ...publicConfig(cfg), ok: false, runtimeStatus: '推理中', error: 'Prompt Assistant 正在处理另一项任务，请等待完成后重试', errorCode: 'prompt-assistant-busy', failureCategory: 'resource_busy', retryable: true };
    lease = { command, startedAt: Date.now() };
    let result, started = false;
    try {
      const handoff = analysisBackend === 'strata' ? { ok:Boolean(flashSession), error:'Flash 会话尚未取得模型身份和资源租约', errorCode:'flash-session-required' } : await releaseRuntimes();
      if (!handoff.ok) {
        log('prompt-assistant blocked', { command, state: handoff.state });
        return { ...publicConfig(cfg), ok: false, runtimeStatus: handoff.state === 'runtime-generation-busy' ? '绘图生成中' : '显存交接失败', error: handoff.error, errorCode: handoff.errorCode, retryable: true, resourceHandoff: handoff };
      }
      started = true;
      const child = await ensureProcess(cfg);
      const data = await send(child, command, payload, timeoutMs);
      lastError = '';
      lastWarning = data?.reverseFallbackReason ? '图片反推已回退到 ' + String(data?.reverseProvider || 'legacy') + '：' + String(data.reverseFallbackReason) : '';
      log('prompt-assistant done', { command, ms: Date.now() - lease.startedAt });
      result = { ...publicConfig(cfg), ok: true, runtimeStatus: '模型可用', warning: lastWarning, data };
    } catch (error) {
      lastError = String(error?.message || error);
      log('prompt-assistant failed', { command, error: lastError });
      result = { ...publicConfig(cfg), ok: false, runtimeStatus: '推理失败', error: lastError, ...failureMetadata(error) };
    } finally {
      if(started&&cfg.modelType==='qwen35_pe_i2i'){
        const released=await releaseRuntimes();
        if(!released.ok)result={...publicConfig(cfg),ok:false,error:released.error,errorCode:released.errorCode||'pe-memory-handoff-failed'};
      }
      const stopped = started ? await stop().catch(() => 'stop-error') : 'not-running';
      lease = null;
      if (stopped === 'stop-timeout' || stopped === 'stop-error') {
        result = { ...publicConfig(cfg), ok: false, runtimeStatus: '模型释放失败', error: 'Prompt Assistant 推理已结束，但模型进程未能确认退出，请重试', errorCode: stopped === 'stop-timeout' ? 'prompt-assistant-stop-timeout' : 'prompt-assistant-stop-failed', failureCategory: 'resource_cleanup', retryable: true };
      }
    }
    return result;
  }

  /** A machine with only the raw model folder builds the NF4 copy once on disk, then retries. */
  async function requestWithCache(command, payload, timeoutMs) {
    const result = await request(command, payload, timeoutMs);
    if (analysisBackend==='strata'||config().modelType==='qwen35_pe_i2i'||!isCachePreparationFailure(result)) return result;
    const prepared = await request('prepareReverseCache', {}, 900000);
    if (prepared?.ok !== true) return { ...prepared, ok: false, runtimeStatus: '模型准备失败', error: '千问 3 提示词模型的 NF4 磁盘缓存准备失败，请重试', errorCode: String(prepared?.errorCode || 'reverse-cache-prepare-failed'), failureCategory: 'model_preparation', retryable: true };
    return request(command, payload, timeoutMs);
  }

  const invalid = error => ({ ok: false, error: String(error?.message || error), errorCode: 'invalid-request' });

  const api = {
    async runWithFlashSession(session, method, payload, context = {}) {
      if (analysisBackend !== 'strata' || !session?.identity?.id || typeof session.infer !== 'function') return invalid(new Error('缺少已验证的 Flash 会话'));
      if (flashSession || lease) return {ok:false,error:'本地 AI 正在处理另一项任务',errorCode:'prompt-assistant-busy'};
      // The agent already supplies the task and the original H3 protocol. Avoid
      // spending another 1024 reasoning tokens per optimization/translation;
      // keep the same writer, translator and validators.
      flashSession = payload?.agentCompileForGeneration === true || payload?.promptContract==='qwen21-native-rewrite-v3'
        ? {...session,requestPolicy:{reasoningEffort:'none',reasoningBudgetTokens:0}} : session;
      try {
        return context.taskId ? await api.runForTask(context.taskId,method,payload,context) : await api[method](payload);
      } finally { await stop(); flashSession = null; }
    },
    get running() { return Boolean(proc); },
    get busy() { return Boolean(lease); },
    /** One request on behalf of a prompt_assistant pool task (worker-core). */
    async runForTask(taskId, method, payload, context = {}) {
      if (!['optimizePrompt', 'reverseImagePrompt', 'describeArtStyle', 'uiDesignCpu','qwenImageEdit'].includes(String(method))) return invalid(new Error('未知的提示词助手操作'));
      if(method==='qwenImageEdit' && (context.imageEditActor?.scope!=='qwen21-local-image-edit-v1' || context.imageEditActor?.taskId!==taskId || typeof context.imageEditPhaseVerifier!=='function' || typeof context.isCancelled!=='function'))
        return invalid(new Error('参考图编辑缺少本人节点任务绑定'));
      ownTaskId = String(taskId || '');
      taskIsCancelled = typeof context.isCancelled === 'function' ? context.isCancelled : () => false;
      try { return await api[method](payload); }
      finally { ownTaskId = ''; taskIsCancelled = () => false; }
    },
    status() {
      const cfg = config();
      return { ok: true, ...publicConfig(cfg), error: cfg.error, warning: lastWarning };
    },
    async optimizePrompt(payload) {
      let normalized;
      try { normalized = normalizeOptimizeRequest(payload); } catch (error) { return invalid(error); }
      return requestWithCache('optimizePrompt', normalized.request, normalized.timeoutMs);
    },
    async qwenImageEdit(payload) {
      if(!flashSession)return invalid(new Error('参考图编辑缺少本地模型租约'));
      return request('qwenImageEdit',payload,900000);
    },
    async probeUiCpu() { const cfg=config(); if(!isFile(cfg.pythonPath) || !isFile(cfg.serviceScript)) return false; return probeUiCatalogCpu({python:cfg.pythonPath,serviceScript:cfg.serviceScript}); },
    async uiPeSource(payload,context={}) {
      if(payload?.surface!=='ui-design' || payload?.uiPlanner!=='native-catalog-v3' || payload?.uiAnalysisStage!=='source-only' || payload?.targetEngine!=='qwen-2.1' || payload?.uiDesignIntent!=='redesign' || payload?.uiPreserveLayout!==true) return invalid(new Error('Invalid UI PE source-only scope'));
      if(lease) return {ok:false,errorCode:'prompt-assistant-busy',error:'UI analysis is busy'};
      lease={command:'uiPeSource',startedAt:Date.now()};
      try {
        const cfg=config(),base=String(comfyUrls[0]||'').replace(/\/+$/,'');
        if(!base || !await probeUiCatalogCpu({python:cfg.pythonPath,serviceScript:cfg.serviceScript})) throw Error('UI CPU or local Comfy runtime unavailable');
        const data=await planNativeUiDraft({baseUrl:base,payload,isCancelled:()=>Boolean(context.isCancelled?.()),cpu:value=>cpuCatalog({python:cfg.pythonPath,serviceScript:cfg.serviceScript},value)});
        return {ok:true,data};
      } catch(error) {return {ok:false,errorCode:'ui-pe-source-failed',error:String(error?.message||error)};}
      finally {lease=null;}
    },
    async uiDesignCpu(payload) {
      if (payload?.surface !== 'ui-design' || !['grok-vision-job','compile-grok-vision','native-ui-cloud','native-ui-compile'].includes(payload?.action)) return invalid(new Error('未知的 UI CPU 操作'));
      try {
        const cfg=config();
        return {ok:true,data:await cpuCatalog({python:cfg.pythonPath,serviceScript:cfg.serviceScript},payload)};
      } catch(error) {return {ok:false,error:String(error?.message||error),errorCode:'ui-design-cpu-failed'};}
    },
    // UI 拆图: cut the confirmed boxes into complete layers. No brain model is involved, so this does not need a
    // Flash session; the image service hands its memory over first because SAM3 loads in the split's own process.
    probeUiLayerSplit() { const cfg = config(); return uiLayerSplitFiles({ python: cfg.pythonPath, serviceScript: cfg.serviceScript, runtimeJson: cfg.runtimeJsonPath }); },
    // options.isCancelled: a direct call (本机) is stopped by its request id; a pool task by its task (runForTask).
    async uiLayerSplit(payload, options = {}) {
      let normalized;
      try { normalized = normalizeReverseRequest(payload); } catch (error) { return invalid(error); }
      if (lease) return { ok: false, error: 'AI 助手正在处理另一项任务，请等待完成后重试', errorCode: 'prompt-assistant-busy', retryable: true };
      lease = { command: 'uiLayerSplit', startedAt: Date.now() };
      try {
        const cfg = config();
        const files = uiLayerSplitFiles({ python: cfg.pythonPath, serviceScript: cfg.serviceScript, runtimeJson: cfg.runtimeJsonPath });
        if (!files.ok) return { ok: false, error: '当前算力节点缺少拆图所需的组件', errorCode: 'ui-layer-split-unavailable', missing: files.missing };
        const handoff = await releaseRuntimes();
        if (!handoff.ok) return { ok: false, error: handoff.error, errorCode: handoff.errorCode, retryable: true };
        const { images, visualSchema, regions, requirements, mode, pick } = normalized.request;
        const started = Date.now();
        const result = await runUiLayerSplit({ python: cfg.pythonPath, serviceScript: cfg.serviceScript, runtimeJson: cfg.runtimeJsonPath,
          payload: { visualSchema, images, regions, requirements, ...(mode ? { mode, pick } : {}), ...(comfyUrls[0] ? { comfyUrl: String(comfyUrls[0]).replace(/\/+$/, '') } : {}) },
          isCancelled: () => taskIsCancelled() || options.isCancelled?.() === true, onProgress: stage => log('ui layer split', { stage }) });
        log(result.ok ? 'ui layer split completed' : 'ui layer split failed', { ms: Date.now() - started, regions: regions.length, ...(result.ok ? { layers: result.data.layers.length } : { error: result.error }) });
        return result;
      } finally { lease = null; }
    },
    async reverseImagePrompt(payload) {
      if (payload?.purpose === 'ui-layer-split' && payload?.surface === 'ui-design') return api.uiLayerSplit(payload);
      if(payload?.uiPlanner==='grok-vision-cpu-v1') {
        if(payload.surface!=='ui-design')return invalid(new Error('UI CPU 请求范围无效'));
        if(payload.action==='capabilities')return {ok:true,data:{protocol:'nf.ui.grok-cpu.v1',cpuOnly:true,localCompletePlanner:'native-catalog-v3',nativeCatalogProtocol:'flat-native-v3',sourceContract:'observed-rows-v2'}};
        return api.uiDesignCpu(payload);
      }
      // UI PE uses the already-installed runtime model, not the unrelated NF4 assistant.
      if (['structure-catalog-v1','complete-catalog-v2','native-catalog-v3'].includes(payload?.uiPlanner)) {
        if (payload.surface !== 'ui-design' || payload.targetEngine !== 'qwen-2.1' || payload.uiDesignIntent !== 'redesign' || payload.uiPreserveLayout !== true) return invalid(new Error('UI 结构编译请求范围无效'));
        if (lease) return { ok:false, error:'AI 助手正在处理另一项任务，请等待完成后重试', errorCode:'prompt-assistant-busy' };
        lease = { command:'uiStructureCatalog', startedAt:Date.now() };
        try {
          const handoff = analysisBackend === 'strata' ? {ok:Boolean(flashSession),error:'Flash 会话尚未加载'} : await releaseRuntimes();
          if (!handoff.ok) return { ok:false, error:handoff.error, errorCode:handoff.errorCode };
          const cfg = config();
          const data = await (['complete-catalog-v2','native-catalog-v3'].includes(payload.uiPlanner)?planNativeUiDraft:planUiCatalog)({ baseUrl:comfyUrls[0], payload, isCancelled: () => taskIsCancelled(), ...(flashSession ? {infer:flashSession.infer,model:flashSession.identity.id} : {}), cpu: value => cpuCatalog({ python:cfg.pythonPath, serviceScript:cfg.serviceScript }, value) });
          return { ok:true, data };
        } catch (error) { return { ok:false, error:'UI 识别/设计已失败：'+String(error?.message || error)+(String(error?.message||error).includes('未提交')?'':'；本次未提交生图'), errorCode:'ui-catalog-failed', ...(error.uiCatalogDiagnostics ? {uiCatalogDiagnostics:error.uiCatalogDiagnostics} : {}) }; }
        finally { lease = null; }
      }
      let normalized;
      try { normalized = normalizeReverseRequest(payload); } catch (error) { return invalid(error); }
      return requestWithCache('reverseImagePrompt', normalized.request, normalized.timeoutMs);
    },
    async describeArtStyle(payload) {
      // AI 特效 reads its 参考图 as a material entry, and has its 提示词补充 translated, through this same
      // call, so the action list, the protocol and the control plane stay as they are; everything else
      // still gets the style sentence.
      if (payload?.purpose === 'aifx-supplement') {
        const supplement = String(payload?.supplement || '').trim().slice(0, 400);
        if (!supplement) return invalid(new Error('没有要翻译的提示词补充'));
        const result = await requestWithCache('describeArtStyle', { purpose: 'aifx-supplement', supplement }, 120000);
        return result?.ok ? { ok: true, supplement: String(result.data?.supplement || '').slice(0, 600), model: String(result.data?.model || ''),localInference:result.data?.localInference } : result;
      }
      const dataUrl = String(payload?.dataUrl || '');
      if (!dataUrl.startsWith('data:image/')) return invalid(new Error('请先选择可分析的图片'));
      const material = payload?.purpose === 'aifx-material';
      const result = await requestWithCache('describeArtStyle', {
        images: [{ name: sanitizeFileName(payload?.name, 'scene.png'), dataUrl }],
        ...(material ? { purpose: 'aifx-material' } : {})
      }, 240000);
      if (!result?.ok) return result;
      if (material) {
        const entry = result.data?.material || {};
        return {
          ok: true,
          material: {
            name: String(entry.name || '').slice(0, 60),
            material: String(entry.material || '').slice(0, 1000),
            elements: String(entry.elements || '').slice(0, 600),
            colours: String(entry.colours || '').slice(0, 160),
            breakup: String(entry.breakup || '').slice(0, 300)
          },
          model: String(result.data?.model || ''),localInference:result.data?.localInference
        };
      }
      return { ok: true, style: String(result.data?.style || '').slice(0, 400), model: String(result.data?.model || ''),localInference:result.data?.localInference };
    },
    /** The assistant window's 释放显存 button: the same GPU hand-over, with no request behind it. */
    releaseRuntimes,
    stop
  };
  // Pin all bytes except Python's equivalent CRLF/LF source line endings.
  // Derive these hashes from the packaged source after CRLF -> LF conversion;
  // BOM, lone CR, whitespace and every other byte remain security-relevant.
  const expectedBridgeService='25458740c225875750c83b6e19cca944cb29699b80e013383b49a0b4c89a09b1';
  const expectedBridgeAdapter='ecb801bcf473bfd36f291a32fe882d586e2c9d0450d0c25a6981381f62f06014';
  const fileDigest=file=>{
    const input=readFileSync(file), normalized=Buffer.allocUnsafe(input.length);let used=0;
    for(let i=0;i<input.length;i++)if(input[i]!==13 || input[i+1]!==10)normalized[used++]=input[i];
    return createHash('sha256').update(normalized.subarray(0,used)).digest('hex');
  };
  const qwenBusinessReady = suppliedQwenBusinessReady || (() => {
    try { const cfg=config(),adapter=join(dirname(cfg.serviceScript),'prompt_assistant','flash_adapter.py');
      // All modules imported at service startup must be packaged alongside the
      // bridge. A missing dependency must never advertise a usable node.
      const pythonModules=['__init__.py','h3_prompt_enhance.py','art_prompt_contract.py',
        'qwen3_vl_adapter.py','qwen21_prompt_policy.py','pe_adapter.py','visual_contract.py'];
      const moduleDir=dirname(adapter);
      return isFile(cfg.pythonPath) && isFile(cfg.serviceScript) && isFile(adapter)
        && pythonModules.every(name=>isFile(join(moduleDir,name)))
        && fileDigest(cfg.serviceScript)===expectedBridgeService && fileDigest(adapter)===expectedBridgeAdapter;
    } catch { return false; }
  });
  // The opt-in contract is advertised only when the packaged policy itself is
  // the exact version understood by this worker and its service bridge.
  const qwenNativeReady = () => {
    try {
      const cfg=config(), moduleDir=join(dirname(cfg.serviceScript),'prompt_assistant');
      return qwenBusinessReady()===true && fileDigest(cfg.serviceScript)===expectedBridgeService
        && fileDigest(join(moduleDir,'flash_adapter.py'))===expectedBridgeAdapter
        && fileDigest(join(moduleDir,'qwen21_prompt_policy.py'))==='9646f627a48c07066989d6086f2904c7ac469c89e8f60826240df61fc4379b4b'
        && fileDigest(fileURLToPath(new URL('./local-model-selection.mjs',import.meta.url)))==='4304643062482d01a0046544a610c1bd373cda43ec3dd7b8fac592b86289a365';
    } catch { return false; }
  };
  const qwenImageReady=()=>{try{return qwenNativeReady()===true && fileDigest(join(dirname(config().serviceScript),'prompt_assistant','qwen21_image_edit.py'))==='8798c6f3830a0597fb6d16ce2c5e341e0a925bd4e69a68eed666fa147cf15f2f';}catch{return false;}};
  return selectedBackend === 'strata' ? createStrataPromptAssistant({ worker, comfyUrls, configPath: candidateConfigPath,
    normalizeOptimizeRequest, normalizeReverseRequest, legacyApi: api, logger, qwenBusinessBridge, qwenBusinessTextOnly, qwenSession, qwenBusinessReady, qwenNativeReady,qwenImageReady,
    communityCpuTrialForDevelopment: communityCpuTrialForDevelopment===true,
    qwenRotationCandidateEnabled: qwenRotationCandidateEnabled===true,
    qwenPlanEnabled: qwenPlanEnabled===true, qwenPlanVerificationEnabled: qwenPlanVerificationEnabled===true,qwenImageEditEnabled:qwenImageEditEnabled===true }) : api;
}
