// 音频 (game background music loops + sound effects): the task contract, the
// worker templates and the page overlay. Runs without ComfyUI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createContext, runInContext } from 'node:vm';

import { TASK_TYPE, TASK_TYPE_WORKFLOW, TASK_TYPE_REQUIREMENTS, AUDIO_LIMITS, isKnownTaskType } from '../../packages/shared/src/protocol.mjs';
import { validateTaskParameters } from '../../packages/shared/src/control-plane.mjs';
import { findModel } from '../../packages/shared/src/model-manifest.mjs';
import { loadWorkflow, buildGraph, audioGraphExtras } from '../../worker/src/comfy/workflow-runner.mjs';
import { audioRepromptPrompt } from '../../worker/src/comfy/audio-reprompt.mjs';
import { collectOutputs } from '../../worker/src/comfy/comfy-client.mjs';
import { createDomSandbox } from '../../worker/src/comfy/dom-shim.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const WORKFLOW_DIR = ROOT + 'worker/workflows';

test('audio task types are known, audio-kind, self-hosted and name their models', () => {
  for (const type of [TASK_TYPE.AUDIO_MUSIC, TASK_TYPE.AUDIO_SFX]) {
    assert.ok(isKnownTaskType(type), type);
    const req = TASK_TYPE_REQUIREMENTS[type];
    assert.equal(req.kind, 'audio');
    assert.equal(req.billing, 'self_hosted');
    assert.ok(findModel(req.modelId), 'manifest model ' + req.modelId);
    assert.ok(findModel(req.modelId).compatible_workflows.includes(TASK_TYPE_WORKFLOW[type]));
  }
});

test('music parameters: caption, length, loop settings; references never', () => {
  const p = validateTaskParameters(TASK_TYPE.AUDIO_MUSIC, {
    prompt: 'Chiptune loop', duration_seconds: 24, bpm: 140, loop: true, crossfade_ms: 50, references: [{ name: 'x.png', bytes: 10 }]
  });
  assert.equal(p.prompt, 'Chiptune loop');
  assert.equal(p.duration_seconds, 24);
  assert.equal(p.bpm, 140);
  assert.equal(p.loop, true);
  assert.equal(p.reprompt, true);
  assert.equal(p.crossfade_ms, AUDIO_LIMITS.minCrossfadeMs, 'crossfade is clamped up');
  assert.deepEqual(p.references, []);
  assert.equal(validateTaskParameters(TASK_TYPE.AUDIO_MUSIC, { prompt: 'x', duration_seconds: 9999 }).duration_seconds, AUDIO_LIMITS.music.maxSeconds);
  assert.equal(validateTaskParameters(TASK_TYPE.AUDIO_MUSIC, { prompt: 'x', loop: false, reprompt: false }).loop, false);
  assert.equal(validateTaskParameters(TASK_TYPE.AUDIO_MUSIC, { prompt: 'x', loop: false, reprompt: false }).reprompt, false);
  assert.throws(() => validateTaskParameters(TASK_TYPE.AUDIO_MUSIC, { prompt: '' }), /description/);
});

test('effect parameters: short, never looped', () => {
  const p = validateTaskParameters(TASK_TYPE.AUDIO_SFX, { prompt: 'coin', duration_seconds: 99, loop: true, bpm: 120 });
  assert.equal(p.duration_seconds, AUDIO_LIMITS.sfx.maxSeconds);
  assert.equal(p.loop, false);
  assert.equal(p.bpm, 0);
});

test('the worker renders a loop longer than the loop and writes the length into the caption', () => {
  const music = audioGraphExtras(TASK_TYPE.AUDIO_MUSIC, { prompt: 'Chiptune loop. Length: 99 seconds', duration_seconds: 30, crossfade_ms: 800, bpm: 140, loop: true });
  assert.equal(music.generate_seconds, 33);
  assert.equal(music.caption_seconds, 33);
  assert.equal(music.caption_bpm, 140);
  assert.match(music.caption_fallback, /^Chiptune loop\. Length: 33 seconds$/);
  assert.equal(music.reprompt, true);
  assert.match(music.reprompt_prompt, /Input: Chiptune loop\nTarget audio length: 33 seconds\.\nOutput:$/);
  const straight = audioGraphExtras(TASK_TYPE.AUDIO_MUSIC, { prompt: 'x', duration_seconds: 30, loop: false });
  assert.equal(straight.generate_seconds, 30);
  const sfx = audioGraphExtras(TASK_TYPE.AUDIO_SFX, { prompt: 'coin pickup,', duration_seconds: 1, reprompt: false });
  assert.equal(sfx.generate_seconds, 2.1);
  assert.equal(sfx.caption_fallback, 'coin pickup. Length: 2 seconds');
  assert.equal(sfx.reprompt, false);
  assert.match(audioRepromptPrompt('sfx', '  打开木门  ', 3.4), /sound design expert[\s\S]*Input: 打开木门\nTarget audio length: 3 seconds\./);
});

test('both templates bind every parameter to a real node input and end in the WAV saver', async () => {
  for (const [type, kind] of [[TASK_TYPE.AUDIO_MUSIC, 'music'], [TASK_TYPE.AUDIO_SFX, 'sfx']]) {
    const template = await loadWorkflow(WORKFLOW_DIR, type);
    assert.equal(template.comfy, 'image');
    for (const [key, binding] of Object.entries(template.bindings)) {
      const node = template.graph[binding.node];
      assert.ok(node, type + ' binding ' + key + ' -> node ' + binding.node);
      assert.ok(binding.input in node.inputs, type + ' binding ' + key + ' -> ' + node.class_type + '.' + binding.input);
    }
    const classes = Object.values(template.graph).map((n) => n.class_type);
    assert.ok(classes.includes('NovaFlowSaveAudioWav'));
    assert.ok(classes.includes('NovaFlowAudioCaption'));
    assert.ok(!classes.includes('TextGenerate'), 'Flash preprocessing must finish before this generation graph');
    assert.ok(!Object.values(template.graph).some(n=>n.inputs?.clip_name === 'qwen3.5_2b_bf16.safetensors'), 'generation does not load the retired 2B assistant');
    assert.ok(classes.includes(kind === 'music' ? 'NovaFlowAudioSeamlessLoop' : 'NovaFlowAudioSfxClean'));
    const parameters = validateTaskParameters(type, { prompt: '森林关卡', duration_seconds: 30, bpm: 90 });
    const graph = buildGraph(template, parameters, audioGraphExtras(type, parameters));
    const encode = Object.values(graph).find((n) => n.class_type === 'CLIPTextEncode' && Array.isArray(n.inputs.text));
    assert.ok(encode, 'the positive text comes from the caption node');
    const caption = graph[encode.inputs.text[0]];
    assert.equal(caption.class_type, 'NovaFlowAudioCaption');
    assert.match(caption.inputs.fallback, /森林关卡\. Length: \d+ seconds$/);
    assert.deepEqual(caption.inputs.text, ['13',0]);
    assert.equal(graph['13'].inputs.value,'森林关卡');
    if (kind === 'music') {
      const loop = Object.values(graph).find((n) => n.class_type === 'NovaFlowAudioSeamlessLoop');
      assert.equal(loop.inputs.loop_seconds, 30);
      assert.equal(loop.inputs.bpm, 90);
      assert.equal(loop.inputs.enabled, true);
      assert.equal(graph['4'].inputs.seconds, 33);
    }
    const seed = Object.values(graph).find((n) => n.class_type === 'KSampler').inputs.seed;
    assert.ok(Number.isInteger(seed) && seed >= 0, 'a surprise seed is resolved on the worker');
  }
});

test('an audio output entry is collected with its caption', () => {
  const outputs = collectOutputs({ outputs: { 9: { audio: [{ filename: 'novaflow_music_00001_.wav', subfolder: 'audio', type: 'output', caption: 'Chiptune loop. Length: 33 seconds' }] } } });
  assert.deepEqual(outputs, [{ filename: 'novaflow_music_00001_.wav', subfolder: 'audio', type: 'output', nodeId: '9', caption: 'Chiptune loop. Length: 33 seconds' }]);
});

test('the overlay and the timeline editor are registered, ship without ComfyUI topology and compose English captions', async () => {
  const html = await readFile(ROOT + 'renderer/index.html', 'utf8');
  assert.ok(html.indexOf('audio-timeline.editor.js') < html.indexOf('audio-studio.tool.js'), 'the editor loads before the section');
  const editorSource = await readFile(ROOT + 'renderer/audio-timeline.editor.js', 'utf8');
  const source = await readFile(ROOT + 'renderer/audio-studio.tool.js', 'utf8');
  for (const marker of ['class_type', 'CheckpointLoaderSimple', 'KSampler', 'safetensors', 'stable_audio', 'Stable Audio']) {
    assert.ok(!source.includes(marker) && !editorSource.includes(marker), 'overlay must not mention ' + marker);
  }
  const sandbox = createDomSandbox({});
  const context = createContext(sandbox);
  runInContext(editorSource, context, { filename: 'audio-timeline.editor.js' });
  runInContext(source, context, { filename: 'audio-studio.tool.js' });
  assert.ok(sandbox.NovaFlowAudioTimeline && typeof sandbox.NovaFlowAudioTimeline.create === 'function');
  const api = sandbox.NovaFlowAudioStudio;
  assert.ok(api && typeof api.open === 'function');
  assert.equal(api.captions.translate('森林 雨 金币'), 'forest rain coin');
  assert.match(api.captions.music(), /Game background music.*seamless loop\. BPM: \d+$/);
  assert.match(api.captions.sfx(), /game sound effect, clean, no music$/);
});

test('the mixdown writer produces a 16-bit PCM WAV of the right length', () => {
  // The shim's Blob is a stub; the writer needs the real one to measure.
  const source = createDomSandbox({ Blob: globalThis.Blob });
  const context = createContext(source);
  runInContext(readFileSyncSafe(ROOT + 'renderer/audio-timeline.editor.js'), context, { filename: 'audio-timeline.editor.js' });
  const sr = 8000, n = 400;
  const left = new Float32Array(n).fill(0.5), right = new Float32Array(n).fill(-0.5);
  const fake = { numberOfChannels: 2, length: n, sampleRate: sr, getChannelData: (c) => (c === 0 ? left : right) };
  const blob = source.NovaFlowAudioTimeline.encodeWav(fake);
  assert.equal(blob.size, 44 + n * 2 * 2);
  assert.equal(blob.type, 'audio/wav');
});

import { readFileSync } from 'node:fs';
function readFileSyncSafe(path) { return readFileSync(path, 'utf8'); }

test('the cloud prompt optimizer has an audio branch: music and effect frames, one caption, no negative prompt', async () => {
  const { buildGrokPromptOptimizeRequest, isAudioPromptPayload } = await import('../../../supabase/functions/novaflow-backend/smart-ai-grok.workflow.mjs');
  assert.equal(isAudioPromptPayload({ surface: 'audio', purpose: 'audio-music' }), true);
  assert.equal(isAudioPromptPayload({ surface: 'animation', purpose: 'optimize' }), false);
  const music = buildGrokPromptOptimizeRequest({ surface: 'audio', purpose: 'audio-music', prompt: '森林关卡，竖琴和长笛', requirements: '更神秘一点', durationSeconds: 24, bpm: 96, supportsNegativePrompt: false }, 'grok-test');
  const system = music.body.input[0].content[0].text;
  const user = music.body.input[1].content[0].text;
  assert.match(system, /expert musician/);
  assert.match(system, /never add singing/);
  assert.match(user, /Input: 森林关卡，竖琴和长笛/);
  assert.match(user, /Additional request: 更神秘一点/);
  assert.match(user, /Target audio length: 24 seconds/);
  assert.match(user, /BPM: 96/);
  assert.equal(music.resultOptions.supportsNegativePrompt, false);
  assert.equal(music.inputMeta.scenario, 'audio_music');
  assert.equal(music.body.text, undefined, 'plain text answer, no JSON schema');
  const sfx = buildGrokPromptOptimizeRequest({ surface: 'audio', purpose: 'audio-sfx', prompt: '打开木门', durationSeconds: 2 }, 'grok-test');
  assert.match(sfx.body.input[0].content[0].text, /sound design expert/);
  assert.doesNotMatch(sfx.body.input[1].content[0].text, /BPM/);
  assert.equal(sfx.inputMeta.scenario, 'audio_sfx');
  assert.throws(() => buildGrokPromptOptimizeRequest({ surface: 'audio', purpose: 'audio-sfx', prompt: '' }, 'grok-test'), /描述或补充要求/);
});

test('the audio prompt has no AI 助手 button and keeps the stack-tier layout', async () => {
  const source = await readFile(new URL('../../renderer/audio-studio.tool.js', import.meta.url), 'utf8');
  assert.match(source, /nf-as-prompt:focus-within \.nf-as-prompt-head\{border-bottom-color:#1ea672\}/);
  assert.doesNotMatch(source, /el\('button', 'nf-as-prompt-ai'\)/);
  assert.doesNotMatch(source, /['"]AI 助手['"]/);
  assert.doesNotMatch(source, /\/local\/audio\/optimize-prompt/);
  assert.doesNotMatch(source, /\bcloseAssistant\b/);
  assert.doesNotMatch(source, /\bopenAssistant\b/);
  assert.match(source, /data-novaflow-layout-tier/);
  assert.doesNotMatch(source, /AI 润色/);
});


test('audio-studio never references the retired closeAssistant/assistant symbols', async () => {
  const source = await readFile(new URL('../../renderer/audio-studio.tool.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bcloseAssistant\b/);
  assert.doesNotMatch(source, /\bopenAssistant\b/);
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  assert.doesNotMatch(stripped, /(?<!\.)\bassistant\b/);
});

test('entering 视频 from another module activates without throw; reload does not duplicate the API', async () => {
  const editorSource = await readFile(ROOT + 'renderer/audio-timeline.editor.js', 'utf8');
  const source = await readFile(ROOT + 'renderer/audio-studio.tool.js', 'utf8');
  const sandbox = createDomSandbox({});
  // Simulate leaving 美工/特效: body has neither audio nor av-video class.
  sandbox.document.body.classList.remove('novaflow-primary-target-audio');
  sandbox.document.body.classList.remove('novaflow-primary-target-av-video');
  const context = createContext(sandbox);
  runInContext(editorSource, context, { filename: 'audio-timeline.editor.js' });
  runInContext(source, context, { filename: 'audio-studio.tool.js' });
  const first = sandbox.NovaFlowAudioStudio;
  assert.ok(first && typeof first.open === 'function');
  // The 视频 rail entry opens the AI sequence section (the path that used to call the removed closeAssistant).
  assert.doesNotThrow(() => first.open('video'));
  assert.equal(first.isOpen(), true);
  assert.equal(first.sub(), 'video');
  assert.equal(sandbox.document.body.classList.contains('novaflow-primary-target-av-video'), true);
  assert.doesNotThrow(() => first.close());
  assert.equal(first.isOpen(), false);
  // Re-running the overlay script must keep the same singleton (no duplicated listeners/API).
  runInContext(source, context, { filename: 'audio-studio.tool.js#reload' });
  assert.equal(sandbox.NovaFlowAudioStudio, first);
  assert.doesNotThrow(() => first.open('video'));
  assert.equal(first.sub(), 'video');
  assert.doesNotThrow(() => first.close());
});

test('agent track edits synchronize the native header controls with rendered audio state',async()=>{
  const sandbox=createDomSandbox({}),context=createContext(sandbox);
  const create=sandbox.document.createElement.bind(sandbox.document);
  sandbox.document.createElement=tag=>{const el=create(tag);el.appendChild=child=>{el.children.push(child);return child;};el.replaceChildren=(...children)=>{el.children=children;};return el;};
  runInContext(await readFile(ROOT+'renderer/audio-timeline.editor.js','utf8'),context);
  runInContext(await readFile(ROOT+'renderer/xiaotao-media-agent.js','utf8'),context);
  const host=sandbox.document.createElement('div');sandbox.document.body.appendChild(host);
  const editor=sandbox.NovaFlowAudioTimeline.create({host}),track=editor.state.tracks[0];
  sandbox.NovaFlowMediaAgent.edit(editor,{action:'track_gain',target:'audio',trackId:track.id,value:.6});
  sandbox.NovaFlowMediaAgent.edit(editor,{action:'track_solo',target:'audio',trackId:track.id,enabled:true});
  assert.equal(track.gain,.6);assert.equal(track.solo,true);
  const descendants=node=>[node,...node.children.flatMap(descendants)],headers=descendants(host).find(n=>n.className==='nf-tl-header-list');
  assert.equal(Number(descendants(headers).find(n=>n.className==='nf-tl-track-gain').value),.6);
  assert.equal(descendants(headers).find(n=>n.title==='独奏').getAttribute('aria-pressed'),'true');
});

function nativeAgentAudio({optimize,signal}={}){
 const source=readFileSyncSafe(ROOT+'renderer/audio-studio.tool.js');
 const method=source.slice(source.indexOf('    async agentGenerate(op,'),source.indexOf('    async agentExport()')).replace(/,\s*$/, '');
 const requests=[],submissions=[],state={board:'b',boards:{b:{}},music:{bpm:100,loop:true},sfx:{seconds:1,count:2,rewrite:true,category:'ui'}};
 const sandbox={state,signal,window:{electronAPI:{smartAiPromptOptimize:async p=>{requests.push(p);return optimize?optimize(p,state):{ok:true,result:{prompt:'A short clean metallic button click, no music.'}};}}},activate(){},setMode(){},syncDockValues(){},musicCaption:()=> 'Harp instrumental, seamless loop.',sfxCaption:()=> 'Original native UI click, clean, no music.',submit:async(type,kind,label,parameters)=>{submissions.push({type,kind,label,parameters});return {ok:true,resourceId:'audio-'+submissions.length,taskId:'task-'+submissions.length,name:'Sfx_'+submissions.length,seconds:1};}};
 const context=createContext(sandbox);runInContext('var ASSISTANT_AUDIO_ACTION_ENABLED=false;var textReviewEpoch=0;var nativeApi={'+method+'}',context);
 return {state,requests,submissions,run:()=>sandbox.nativeApi.agentGenerate({action:'generate_sfx',prompt:'轻微金属按钮点击',count:2},{analysisProvider:'api',signal})};
}
test('online audio compiles once with the original SFX frame, preserves Chinese display and reuses the caption for the native batch',async()=>{
 const f=nativeAgentAudio(),result=await f.run();
 assert.equal(f.requests.length,1);assert.equal(f.requests[0].purpose,'audio-sfx');assert.equal(f.requests[0].prompt,'Original native UI click, clean, no music.');
 assert.equal(f.state.sfx.text,'轻微金属按钮点击');assert.equal(f.state.sfx.rewrite,true);
 assert.equal(f.submissions.length,2);assert.ok(f.submissions.every(s=>s.parameters.reprompt===false&&s.parameters.prompt==='A short clean metallic button click, no music.'));
 assert.equal(result.resources.length,2);assert.equal(result.optimization.framework,'native-audio-sfx');
});
test('failed, cancelled or stale online audio optimization never submits generation or retries locally',async()=>{
 for(const kind of ['failed','cancelled','stale']){
  const abort=new AbortController();const f=nativeAgentAudio({signal:abort.signal,optimize:async(_p,state)=>{if(kind==='failed')return {ok:false,error:'service unavailable'};if(kind==='cancelled')abort.abort();if(kind==='stale')state.sfx.seconds=2;return {ok:true,result:{prompt:'A clean click.'}};}});
  await assert.rejects(f.run());assert.equal(f.submissions.length,0);assert.equal(f.requests.length,1);
 }
});
