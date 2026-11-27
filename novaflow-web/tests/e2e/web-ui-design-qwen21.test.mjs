// UI design on a compute node that carries Qwen-Image-2.1: the page plans a multi-reference run
// once the node reports the 2.1 files, and the worker builds one TextEncodeQwenImage21 graph with
// every reference. No GPU is used here.
import strictAssert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createWorkflowHost } from '../../worker/src/comfy/workflow-host.mjs';
import { withReferences } from '../../worker/src/worker-core.mjs';
import { detectQwenImage21 } from '../../worker/src/models/model-manager.mjs';
import { sanitizeReferences, MAX_TASK_REFERENCES } from '../../packages/shared/src/control-plane.mjs';

let checks = 0;
const assert = new Proxy(strictAssert, { get(target, key) {
  const fn = target[key];
  return typeof fn === 'function' ? (...args) => { checks += 1; return fn(...args); } : fn;
} });

// ---- worker graph -------------------------------------------------------------------------
const io = (...names) => Object.fromEntries(names.map((name) => [name, ['*']]));
const qwen21Info = {
  LoadImage: { input: { required: { image: [['x.png']] } } },
  NovaFlowGGUFBF16Loader: { input: { required: { unet_name: [['qwen-image-2.1-UC-BF16.gguf']] } } },
  UNETLoader: { input: { required: { unet_name: [['Qwen-Image-2.1-Turbo-INT8-ConvRot-comfy.safetensors']], weight_dtype: [['default', 'fp8_e4m3fn']] } } },
  CLIPLoader: { input: { required: { clip_name: [['qwen3vl_8b_bf16_heretic.safetensors']], type: [['stable_diffusion', 'qwen_image']] }, optional: { device: [['default', 'cpu']] } } },
  VAELoader: { input: { required: { vae_name: [['qwen_image_2.1_vae_bf16.safetensors']] } } },
  TextEncodeQwenImage21: { input: { required: { ...io('clip', 'prompt', 'negative_prompt'), resolution: ['INT', { default: 1024 }], images: ['COMFY_AUTOGROW_V3', {}] }, optional: io('vae') } },
  QwenImage21Cache: { input: { required: { model: ['MODEL'], device: [['auto', 'cpu']], dtype: [['default', 'int8']] } } },
  KSampler: { input: { required: { ...io('model', 'positive', 'negative', 'latent_image', 'seed', 'steps', 'cfg', 'denoise'), sampler_name: [['euler']], scheduler: [['simple']] } } },
  VAEDecode: { input: { required: io('samples', 'vae') } },
  SplitImageWithAlpha: { input: { required: io('image') } },
  ImageScale: { input: { required: { ...io('image', 'width', 'height'), upscale_method: [['lanczos']], crop: [['disabled', 'center']] } } },
  ImageScaleToTotalPixels: { input: { required: { ...io('image', 'megapixels', 'resolution_steps'), upscale_method: [['lanczos']] } } },
  ImageCrop: { input: { required: io('image', 'width', 'height', 'x', 'y') } },
  ImagePadForOutpaint: { input: { required: io('image','left','right','top','bottom','feathering') } },
  EmptyLatentImage: { input: { required: io('width', 'height', 'batch_size') } },
  VAEEncode: { input: { required: io('pixels','vae') } },
  SetLatentNoiseMask: { input: { required: io('samples','mask') } },
  SolidMask: { input: { required: io('value','width','height') } },
  MaskComposite: { input: { required: io('destination','source','x','y','operation') } },
  ImageCompositeMasked: { input: { required: io('destination','source','mask','x','y','resize_source') } },
  EmptyImage: { input: { required: io('width','height','batch_size','color') } },
  SaveImage: { input: { required: io('images', 'filename_prefix') } }
};
const rendererDir = fileURLToPath(new URL('../../worker-renderer/', import.meta.url));
const host21 = await createWorkflowHost({ rendererDir, objectInfo: qwen21Info });
const byClass = (graph, type) => Object.entries(graph).filter(([, node]) => node.class_type === type);
// Match the reference's working size for UI edits that preserve layout. Explicit relayout
// keeps the fresh-layout route; ordinary Drawing retains its original sampling behavior.
for (const [intent, preserveLayout] of [[undefined,undefined], ['redesign',false], ['iteration',undefined], ['redesign',true], ['style-transfer',true]]) {
  const graph = await host21.buildGraph({
    module: 'novaflow-brand-runtime', method: 'buildArtGenerateRunWorkflow', options: { __args: [
      'local', 'img2img', ['screen.png'], 'UI_redesign', '按新主题重新设计完整界面', '', 'test',
      [{ width: 758, height: 1640 }],
      { provider: 'local', mode: 'img2img', width: 758, height: 1640, seed: 7, localDrawEngine: 'qwen-2.1', uiPreserveLayout:preserveLayout, ...(intent ? {uiRunIntent:intent} : {}) }
    ] }
  });
  assert.equal(graph['7'].inputs.latent_image[0], preserveLayout ? '5' : intent === 'redesign' ? '6' : '5');
  assert.equal(graph['7'].class_type, 'SamplerCustom'); // every 2.1 run is Turbo since 2026-11-06
  assert.equal(graph[graph['7'].inputs.sigmas[0]].class_type, 'ManualSigmas');
  if (preserveLayout) assert.match(graph['5'].inputs.prompt, /保持布局参考图的全部区域.*网格行列及控件数量/);
  if (intent === 'redesign' || intent === 'style-transfer') assert.doesNotMatch(graph['5'].inputs.prompt, /保持图1中主体的位置/);
  else assert.match(graph['5'].inputs.prompt, /保持图1中主体的位置/);
}
const partialGraph = await host21.buildGraph({module:'novaflow-brand-runtime',method:'buildArtGenerateRunWorkflow',options:{__args:[
  'local','img2img',['screen.png'],'UI_partial','人物缩小20%，符号区上移；其余区域不变。','','test',
  [{width:758,height:1640}],{provider:'local',mode:'img2img',width:758,height:1640,seed:7,localDrawEngine:'qwen-2.1',uiPreserveLayout:true,uiLayoutMode:'partial',uiRunIntent:'redesign'}
]}});
assert.equal(partialGraph['7'].inputs.latent_image[0],'5');
assert.match(partialGraph['5'].inputs.prompt,/只调整设计指令中明确指定的区域位置、大小或数量/);
assert.doesNotMatch(partialGraph['5'].inputs.prompt,/保持布局参考图的全部区域|保持图1中主体的位置/);
const nativePrompt='编辑<image1>，人物缩小20%；<image2>只提供画风。其他区域不变。';
const nativeGraph = await host21.buildGraph({module:'novaflow-brand-runtime',method:'buildArtGenerateRunWorkflow',options:{__args:[
  'local','img2img',['screen.png','style.png'],'UI_native',nativePrompt,'','test',
  [{width:758,height:1640},{width:1024,height:1024}],{provider:'local',mode:'img2img',width:758,height:1640,seed:7,localDrawEngine:'qwen-2.1',uiPreserveLayout:true,uiLayoutMode:'partial',uiNativeEditPrompt:true}
]}});
assert.equal(nativeGraph['5'].inputs.prompt,nativePrompt,'native UI directive is not decorated with drawing rules or duplicate preservation clauses');
assert.ok(nativeGraph['5'].inputs['images.image_2']);
{
  const uiArgs = (variant) => ({ module: 'novaflow-brand-runtime', method: 'buildArtGenerateRunWorkflow', options: { __args: [
    'local', 'img2img', ['screen.png'], 'UI_accel', '按新主题重新设计完整界面', '', 'test',
    [{ width: 758, height: 1640 }],
    { provider: 'local', mode: 'img2img', width: 758, height: 1640, seed: 7, localUiEngine: 'qwen-2.1', localQwen21Variant: variant, uiPreserveLayout: true, uiRunIntent: 'style-transfer' },
    10,
    { taskProfile: 'ui-design', referenceRoles: [{ index: 0, role: 'layout' }] }
  ] } });
  const standardUi = await host21.buildGraph(uiArgs('standard'));
  assert.equal(standardUi['1'].inputs.unet_name, 'Qwen-Image-2.1-Turbo-INT8-ConvRot-comfy.safetensors'); // a saved 普通 choice runs on the one line
  assert.equal(standardUi['7'].class_type, 'SamplerCustom');
  const turboUi = await host21.buildGraph(uiArgs('turbo'));
  assert.equal(turboUi['1'].inputs.unet_name, 'Qwen-Image-2.1-Turbo-INT8-ConvRot-comfy.safetensors');
  assert.equal(turboUi['7'].class_type, 'SamplerCustom');
  assert.equal(turboUi['7'].inputs.cfg, 1);
  assert.ok(Object.values(turboUi).some((node) => node.class_type === 'ManualSigmas'));
}
// Verify final model prompt through the actual UI worker builder, not just the editor preview.
{
 const {readFileSync}=await import('node:fs'); const vm=await import('node:vm');
 const context={};vm.createContext(context);vm.runInContext(readFileSync(new URL('../../renderer/ui-design-prompt.pipeline.js',import.meta.url),'utf8'),context);
 const pipeline=context.NovaFlowUiDesignPromptPipeline;
 for(const theme of [true,false]) {
  const input={prompt:theme?'更换埃及主题，全面重设计UI，保留业务功能':'只修改按钮颜色，其他内容不变',references:[{role:'layout',dataUrl:'data:image/png;base64,x'}],generationIntent:theme?'redesign':'edit',preserveLayout:true};
  const compiled=pipeline.compileQwenPlan({prompt:input.prompt,uiPlan:{version:1,layoutReference:1,layoutMode:theme?'preserve':'partial',visualMode:theme?'theme-redesign':'partial',references:[{index:1,role:'layout'}],layoutChanges:theme?[]:['只修改按钮颜色'],preserve:['MAJOR 10,000'],grids:[]}},input);
  const request={module:'novaflow-brand-runtime',method:'buildArtGenerateRunWorkflow',options:{__args:['local','img2img',['screen.png'],'UI_intent',compiled.prompt,'','test',[{width:576,height:1250}],{provider:'local',mode:'img2img',width:576,height:1250,seed:7,localUiEngine:'qwen-2.1',uiPreserveLayout:true,uiNativeEditPrompt:true,uiLayoutMode:compiled.plan.layoutMode},10,{taskProfile:'ui-design',referenceRoles:[{index:0,role:'layout'}]}]}};
   if(!theme){await assert.rejects(()=>host21.buildGraph(request),/缺少原生选区/);continue;}
   const graph=await host21.buildGraph(request);
  assert.equal(graph['5'].inputs.prompt,compiled.prompt);
  if(theme)assert.doesNotMatch(graph['5'].inputs.prompt,/全部操作图标及功能状态逐项保留|每个盘的行列和逐格实例/);
  else assert.match(graph['5'].inputs.prompt,/全部操作图标及功能状态逐项保留/);
 }
}
// Changing UI output aspect must not silently discard the image's spatial edit input.
// Drawing's existing aspect-dependent behavior stays intact; explicit UI reflow is still fresh.
for (const [extraState, latent] of [[{uiNativeEditPrompt:true,uiPreserveLayout:true},'5'],[{uiNativeEditPrompt:true,uiPreserveLayout:false},'6'],[{},'6']]) {
 const resized = await host21.buildGraph({module:'novaflow-brand-runtime',method:'buildArtGenerateRunWorkflow',options:{__args:[
  'local','img2img',['screen.png'],'UI_resized',nativePrompt,'','test',[{width:758,height:1640}],
  {provider:'local',mode:'img2img',width:1024,height:1024,seed:7,localDrawEngine:'qwen-2.1',...extraState}
 ]}});
 assert.equal(resized['7'].inputs.latent_image[0],latent);
 if(latent==='5') {
  // The whole 758x1640 screen sits inside 1024x1024 in proportion (473x1024), the rest is pad: never stretched.
  const pad=resized[resized['5'].inputs['images.image_1'][0]],scale=resized[pad.inputs.image[0]];
  assert.equal(pad.class_type,'ImagePadForOutpaint');assert.deepEqual([pad.inputs.left,pad.inputs.right,pad.inputs.top,pad.inputs.bottom],[275,276,0,0]);
  assert.equal(scale.class_type,'ImageScale');assert.equal(scale.inputs.crop,'disabled');
  assert.equal(scale.inputs.width,473);assert.equal(scale.inputs.height,1024);
 }
}
const uiRoles = (roles) => roles.map((role, index) => ({ index, role }));
const buildUi = async (host, names, sizes, roles, extraState = {}) => JSON.parse(JSON.stringify(await host.buildGraph({
  module: 'novaflow-brand-runtime', method: 'buildArtGenerateRunWorkflow', options: { __args: [
    'local', 'img2img', names, 'Foart_UI', 'slot main screen', '', 'client', sizes,
    { provider: 'local', mode: 'img2img', width: 756, height: 1638, seed: 7, randomSeed: false, localUiEngine: 'qwen-2.1', ...extraState },
    16, { taskProfile: 'ui-design', referenceRoles: roles.map((item, index) => (typeof item === 'string' ? { index, role: item } : { index, ...item })) }
  ] }
})));

// A local change must not return a VAE reconstruction of the untouched screen.
// Keep the original as the final destination even when conditioning is neutralized.
for (const neutralizeConditioning of [false,true]) {
 const result=await host21.buildGraph({module:'novaflow-brand-runtime',method:'buildArtGenerateRunWorkflow',options:{__args:[
  'local','img2img',['screen.png'],'UI_partial_exact','只将关闭按钮改为金色，其他像素不变。','','client',[{width:512,height:512}],
  {provider:'local',mode:'img2img',width:512,height:512,seed:7,localUiEngine:'qwen-2.1',uiPreserveLayout:true,uiLayoutMode:'partial',uiRunIntent:'iteration',uiNativeEditPrompt:true},16,
  {taskProfile:'ui-design',referenceRoles:[{index:0,role:'layout',sourceId:'base'}],uiNativeEdit:{regions:[{x:.3,y:.7,width:.4,height:.12}],baseSourceId:'base',neutralizeConditioning,fillColor:0x808080}}
 ]}});
 const graph=JSON.parse(JSON.stringify(result)),output=graph[byClass(graph,'SaveImage')[0][1].inputs.images[0]];
 assert.equal(output.class_type,'ImageCompositeMasked');assert.deepEqual(output.inputs.mask,byClass(graph,'SetLatentNoiseMask')[0][1].inputs.mask);
 // The base is already at W / H, so the untouched original itself is the destination (no resample).
 const original=graph[output.inputs.destination[0]];assert.equal(original.class_type,'LoadImage');assert.equal(original.inputs.image,'screen.png');
 assert.equal(graph[output.inputs.source[0]].class_type,'SplitImageWithAlpha');assert.equal(output.inputs.resize_source,false);
 if(neutralizeConditioning)assert.notDeepEqual(output.inputs.destination,byClass(graph,'TextEncodeQwenImage21')[0][1].inputs['images.image_1']);
}

// 1 style screenshot, 8 symbols and a full-screen background: every one is a reference (10, the
// model card's limit).
const names = Array.from({ length: 10 }, (_, i) => `ui_q21_${String(i + 1).padStart(2, '0')}.png`);
const sizes = [{ width: 1920, height: 1080 }, ...Array.from({ length: 8 }, () => ({ width: 148, height: 125 })), { width: 756, height: 1638 }];
const roles = ['style', ...Array.from({ length: 9 }, () => 'content')];
const ui = await buildUi(host21, names, sizes, roles);
const encode = byClass(ui, 'TextEncodeQwenImage21');
assert.equal(encode.length, 1);
const encodeInputs = encode[0][1].inputs;
assert.equal(encodeInputs.resolution, 0);
assert.equal(encodeInputs.negative_prompt, '');
for (let i = 0; i < 10; i += 1) {
  let ref = encodeInputs[`images.image_${i + 1}`];
  if (ui[ref[0]].class_type === 'ImageScale') ref = ui[ref[0]].inputs.image;
  assert.equal(ui[ref[0]].inputs.image, names[i]);
}
assert.equal(encodeInputs['images.image_11'], undefined);
assert.equal(byClass(ui, 'TextEncodeQwenImageEditPlus').length, 0);
assert.deepEqual(byClass(ui, 'UNETLoader').map(([, node]) => node.inputs.unet_name), ['Qwen-Image-2.1-Turbo-INT8-ConvRot-comfy.safetensors']);
// The style screenshot and the background are over their 0.5 MP budget. Every reference reaches the
// encoder on the 32 grid cut around its centre, never stretched: the 148x125 symbols as 160x128.
const refScales = byClass(ui, 'ImageScale').filter(([, node]) => ui[node.inputs.image[0]].class_type === 'LoadImage');
assert.equal(refScales.length, 10);
for (const [, node] of refScales) assert.equal(node.inputs.crop, 'center');
const budgeted = refScales.filter(([, node]) => node.inputs.width * node.inputs.height > 300000);
assert.equal(budgeted.length, 2);
for (const [, node] of budgeted) {
  const { width, height } = node.inputs;
  assert.ok(width * height <= 500000 && width % 32 === 0 && height % 32 === 0, `${width}x${height}`);
}
assert.equal(refScales.filter(([, node]) => node.inputs.width === 160 && node.inputs.height === 128).length, 8);
const latent = byClass(ui, 'EmptyLatentImage')[0][1].inputs;
// 756x1638 is over the 1 MP limit: reduced in proportion, padded up to the 32 grid, the pad cut off
// again and the picture scaled back to 756x1638.
assert.ok(latent.width % 32 === 0 && latent.height % 32 === 0 && latent.width * latent.height <= 1048576, `${latent.width}x${latent.height}`);
const uiCrop = byClass(ui, 'ImageCrop')[0][1].inputs;
assert.ok(Math.abs(uiCrop.width / uiCrop.height - 756 / 1638) < 0.001 && latent.width - uiCrop.width < 32 && latent.height - uiCrop.height < 32);
const uiOut = ui[byClass(ui, 'SaveImage')[0][1].inputs.images[0]];
assert.deepEqual([uiOut.class_type, uiOut.inputs.width, uiOut.inputs.height], ['ImageScale', 756, 1638]);
// Every 2.1 run is Turbo since 2026-11-06: SamplerCustom on the eight fixed sigmas.
const sampler = byClass(ui, 'SamplerCustom')[0][1].inputs;
assert.deepEqual([sampler.noise_seed, sampler.cfg, sampler.latent_image[0]], [7, 1, byClass(ui, 'EmptyLatentImage')[0][0]]);
// A finished layout must remain at its native working resolution, rather than
// being treated like a small style sample. The panel's sampling values are real.
const preservedUi = await buildUi(host21, ['portrait.png','material.png'], [{width:576,height:1248},{width:512,height:512}], ['layout','material'], { uiPreserveLayout:true, uiNativeEditPrompt:true });
assert.equal(preservedUi['7'].inputs.latent_image[0], '5');
// The layout goes inside the picture area in proportion and the rest of the canvas is pad.
const preservedPad = preservedUi[preservedUi['5'].inputs['images.image_1'][0]], preservedCrop = byClass(preservedUi, 'ImageCrop')[0][1].inputs;
assert.equal(preservedPad.class_type, 'ImagePadForOutpaint');
assert.ok(Math.abs(preservedUi['200'].inputs.width / preservedUi['200'].inputs.height - 576 / 1248) < 0.002);
assert.ok(preservedUi['200'].inputs.width <= preservedCrop.width && preservedUi['200'].inputs.height <= preservedCrop.height);
assert.equal(preservedUi['200'].inputs.width + preservedPad.inputs.left + preservedPad.inputs.right, preservedUi['6'].inputs.width);
assert.equal(preservedUi['200'].inputs.height + preservedPad.inputs.top + preservedPad.inputs.bottom, preservedUi['6'].inputs.height);
const reflowUi = await buildUi(host21, ['portrait.png'], [{width:576,height:1248}], ['layout'], { uiPreserveLayout:true, uiLayoutMode:'reflow' });
assert.equal(reflowUi['7'].inputs.latent_image[0], '6');
// A filled negative prompt is used for real: cfg 1 would never evaluate it, so the run goes to 2.5.
const withNegative = JSON.parse(JSON.stringify(await host21.buildGraph({ module: 'novaflow-brand-runtime', method: 'buildArtGenerateRunWorkflow', options: { __args: [
  'local', 'img2img', names.slice(0, 2), 'Foart_UI', 'slot main screen', '模糊，水印', 'client', sizes.slice(0, 2),
  { provider: 'local', mode: 'img2img', width: 756, height: 1638, seed: 7, randomSeed: false, localUiEngine: 'qwen-2.1' },
  16, { taskProfile: 'ui-design', referenceRoles: [{ index: 0, role: 'style' }, { index: 1, role: 'content' }] }
] } })));
assert.equal(byClass(withNegative, 'TextEncodeQwenImage21')[0][1].inputs.negative_prompt, '模糊，水印');
// On Turbo a negative prompt alone does not raise the CFG (only a value typed on the panel does).
assert.equal(byClass(withNegative, 'SamplerCustom')[0][1].inputs.cfg, 1);
// Opaque output at the requested size.
const [splitId] = byClass(ui, 'SplitImageWithAlpha')[0];
// The alpha-free picture has its pad cut off first, then goes back up to W / H.
const finishCrop = byClass(ui, 'ImageCrop').find(([, node]) => node.inputs.image[0] === splitId)[0];
const finish = byClass(ui, 'ImageScale').find(([, node]) => node.inputs.image[0] === finishCrop)[1].inputs;
assert.deepEqual([finish.width, finish.height], [756, 1638]);
assert.equal(byClass(ui, 'SaveImage')[0][1].inputs.filename_prefix, 'Foart_UI');

// A long list of large references shares one pixel cap.
const bigNames = Array.from({ length: 10 }, (_, i) => `big_${i}.png`);
const big = await buildUi(host21, bigNames, bigNames.map(() => ({ width: 1024, height: 1024 })), bigNames.map(() => 'layout'));
const bigPixels = byClass(big, 'ImageScale').filter(([, node]) => ui && node.inputs.width !== 756).reduce((sum, [, node]) => sum + node.inputs.width * node.inputs.height, 0);
assert.ok(bigPixels <= 2000000 && bigPixels > 1500000, 'reference pixels stay near the shared cap: ' + bigPixels);

await assert.rejects(buildUi(host21, Array.from({ length: 11 }, (_, i) => `r${i}.png`), [], Array.from({ length: 11 }, () => 'reference')), /最多接收 10/);
// Iteration: the current design is sampled at the working size, outside the reference budgets.
const iteration = await buildUi(host21, ['base.png', 's1.png', 's2.png'], [{ width: 756, height: 1638 }, { width: 148, height: 125 }, { width: 148, height: 125 }],
  [{ role: 'content', treatment: 'base' }, 'content', 'content'], { uiRunIntent: 'iteration' });
const iterationEncode = byClass(iteration, 'TextEncodeQwenImage21')[0][1].inputs;
const baseScale = iteration[iterationEncode['images.image_1'][0]];
assert.equal(baseScale.class_type, 'ImagePadForOutpaint');
const baseFit = iteration[baseScale.inputs.image[0]];
const iterationLatent = byClass(iteration, 'EmptyLatentImage')[0][1].inputs, iterationCrop = byClass(iteration, 'ImageCrop')[0][1].inputs;
// The base fills the picture area in proportion (the same reduction as W / H); the pad takes it to the 32 grid.
assert.deepEqual([baseFit.inputs.width, baseFit.inputs.height], [iterationCrop.width, iterationCrop.height]);
assert.ok(Math.abs(baseFit.inputs.width / baseFit.inputs.height - 756 / 1638) < 0.001);
assert.deepEqual([baseFit.inputs.width + baseScale.inputs.left + baseScale.inputs.right, baseFit.inputs.height + baseScale.inputs.top + baseScale.inputs.bottom], [iterationLatent.width, iterationLatent.height]);
assert.ok(iterationLatent.width % 32 === 0 && iterationLatent.height % 32 === 0 && iterationLatent.width * iterationLatent.height <= 1048576);
const iterationSymbol = iteration[iterationEncode['images.image_2'][0]];
assert.deepEqual([iterationSymbol.class_type, iterationSymbol.inputs.width, iterationSymbol.inputs.height, iterationSymbol.inputs.crop], ['ImageScale', 160, 128, 'center']);

// A reference of unknown size is scaled by its real pixel count; no role goes in unbudgeted.
const unknown = await buildUi(host21, ['a.png', 'b.png'], [{ width: 0, height: 0 }, { width: 8000, height: 8000 }], ['style', 'ui_layout']);
const unknownEncode = byClass(unknown, 'TextEncodeQwenImage21')[0][1].inputs;
assert.equal(unknown[unknownEncode['images.image_1'][0]].class_type, 'ImageScaleToTotalPixels');
assert.ok(unknown[unknownEncode['images.image_1'][0]].inputs.megapixels <= 0.5);
const guideScale = unknown[unknownEncode['images.image_2'][0]];
assert.ok(guideScale.class_type === 'ImageScale' && guideScale.inputs.width * guideScale.inputs.height <= 500000);
// The requested output size is capped.
const huge = await buildUi(host21, [], [], [], { width: 100000, height: 100000 });
const hugeFinish = byClass(huge, 'ImageScale').find(([, node]) => node.inputs.image[0] === byClass(huge, 'SplitImageWithAlpha')[0][0])[1].inputs;
assert.deepEqual([hugeFinish.width, hugeFinish.height], [4096, 4096]);

// The host re-reads the node catalogue per build, so 2.1 installed while the worker runs is used.
let liveCatalogue = { LoadImage: qwen21Info.LoadImage, KSampler: qwen21Info.KSampler };
const liveHost = await createWorkflowHost({ rendererDir, comfy: { requestJson: async (_base, path) => (path === '/object_info' ? liveCatalogue : {}) } });
await assert.rejects(buildUi(liveHost, names, sizes, roles), /缺少所需的模型或节点/);
liveCatalogue = qwen21Info;
assert.equal(byClass(await buildUi(liveHost, names, sizes, roles), 'TextEncodeQwenImage21').length, 1);

// A screen with nothing connected is a text-only 2.1 run.
const textOnly = await buildUi(host21, [], [], []);
assert.equal(byClass(textOnly, 'LoadImage').length, 0);
assert.equal(Object.keys(byClass(textOnly, 'TextEncodeQwenImage21')[0][1].inputs).filter((key) => key.startsWith('images.')).length, 0);

// Drawing img2img on 2.1 with W / H on reference 1's size is an edit in place: reference 1 goes in at
// the working size, the sampler takes the encoder's own latent and the output comes back at W / H.
const buildDraw = async (names, sizes, width, height, negative = '', extraState = {}) => JSON.parse(JSON.stringify(await host21.buildGraph({ module: 'novaflow-brand-runtime', method: 'buildArtGenerateRunWorkflow', options: { __args: [
  'local', 'img2img', names, 'Foart_Art', 'recolour', negative, 'client', sizes,
  { provider: 'local', mode: 'img2img', width, height, seed: 1, randomSeed: false, localDrawEngine: 'qwen-2.1', ...extraState }, 4, {}
] } })));
const drawI2i = await buildDraw(['ref.png'], [{ width: 512, height: 720 }], 512, 720);
// Drawing runs the Turbo eight-step schedule.
assert.equal(byClass(drawI2i, 'SamplerCustom').length, 1);
const drawSaved = drawI2i[byClass(drawI2i, 'SaveImage')[0][1].inputs.images[0]];
// 512x720 is sampled as 512x736 (8 rows of pad above and below) and cut back: no resize at all.
assert.equal(drawSaved.class_type, 'ImageCrop');
assert.deepEqual([drawSaved.inputs.width, drawSaved.inputs.height, drawSaved.inputs.x, drawSaved.inputs.y], [512, 720, 0, 8]);
assert.equal(byClass(drawI2i, 'ImageScale').length, 0);
assert.equal(byClass(drawI2i, 'SamplerCustom')[0][1].inputs.cfg, 1);
const drawEncode = byClass(drawI2i, 'TextEncodeQwenImage21')[0];
assert.deepEqual(byClass(drawI2i, 'SamplerCustom')[0][1].inputs.latent_image, [drawEncode[0], 2]);
const drawFirst = drawI2i[drawEncode[1].inputs['images.image_1'][0]];
assert.deepEqual([drawFirst.class_type, drawFirst.inputs.left, drawFirst.inputs.right, drawFirst.inputs.top, drawFirst.inputs.bottom], ['ImagePadForOutpaint', 0, 0, 8, 8]);
assert.equal(drawI2i[drawFirst.inputs.image[0]].class_type, 'LoadImage');
// No node reads its own output (the old graph gave the output scale reference 1's loader id).
const reaches = (graph, from, target, seen = new Set()) => {
  if (seen.has(from)) return false;
  seen.add(from);
  return Object.values(graph[from]?.inputs || {}).some((value) => Array.isArray(value) && (String(value[0]) === target || reaches(graph, String(value[0]), target, seen)));
};
Object.keys(drawI2i).forEach((id) => assert.ok(!reaches(drawI2i, id, id), `cycle at ${id}`));
// W / H on another aspect lay the picture out anew on an empty latent of that size.
const drawRelayout = await buildDraw(['ref.png'], [{ width: 512, height: 720 }], 1024, 1024);
const relayoutLatent = byClass(drawRelayout, 'EmptyLatentImage')[0];
assert.deepEqual([relayoutLatent[1].inputs.width, relayoutLatent[1].inputs.height], [1024, 1024]);
assert.deepEqual(byClass(drawRelayout, 'SamplerCustom')[0][1].inputs.latent_image, [relayoutLatent[0], 0]);
assert.equal(drawRelayout[byClass(drawRelayout, 'SaveImage')[0][1].inputs.images[0]].class_type, 'VAEDecode');
// A large W / H is sampled at ~1.3 MP (reduced in proportion, padded to the 32 grid) and scaled up at the end.
const drawLarge = await buildDraw(['ref.png'], [{ width: 4000, height: 4000 }], 2048, 2048);
const largePad = drawLarge[byClass(drawLarge, 'TextEncodeQwenImage21')[0][1].inputs['images.image_1'][0]];
const largeFirst = (largePad.class_type === 'ImagePadForOutpaint' ? drawLarge[largePad.inputs.image[0]] : largePad).inputs;
const largeCanvas = largeFirst.width + (largePad.class_type === 'ImagePadForOutpaint' ? largePad.inputs.left + largePad.inputs.right : 0);
assert.ok(largeFirst.width === largeFirst.height && largeCanvas * largeCanvas <= 1300000 && largeCanvas % 32 === 0 && largeCanvas - largeFirst.width < 32, `${largeFirst.width} on ${largeCanvas}`);
const largeSaved = drawLarge[byClass(drawLarge, 'SaveImage')[0][1].inputs.images[0]].inputs;
assert.deepEqual([largeSaved.width, largeSaved.height], [2048, 2048]);
// Up to ten references (the model card's limit); the ones after reference 1 share 1.5 MP, 0.5 MP at
// most each.
const overflow = Array.from({ length: 11 }, (_, i) => `r${i}.png`);
await assert.rejects(buildDraw(overflow, overflow.map(() => ({ width: 1024, height: 1024 })), 1024, 1024), /本次未截断提交/);
const many = overflow.slice(0, 10);
const drawMany = await buildDraw(many, many.map(() => ({ width: 1024, height: 1024 })), 1024, 1024);
const manyEncode = byClass(drawMany, 'TextEncodeQwenImage21')[0][1].inputs;
assert.equal(Object.keys(manyEncode).filter((key) => key.startsWith('images.')).length, 10);
assert.equal(byClass(drawMany, 'LoadImage').length, 10);
const extraPixels = Array.from({ length: 9 }, (_, i) => drawMany[manyEncode[`images.image_${i + 2}`][0]].inputs)
  .map((inputs) => inputs.width * inputs.height);
assert.ok(extraPixels.every((pixels) => pixels <= 500000) && extraPixels.reduce((a, b) => a + b, 0) <= 1500000);
const fewExtra = await buildDraw(['a.png', 'b.png'], [{ width: 800, height: 600 }, { width: 400, height: 300 }], 800, 600);
// A small extra reference is under its budget: only cut to the 32 grid around its centre (the encoder would stretch it).
const fewSecond = fewExtra[byClass(fewExtra, 'TextEncodeQwenImage21')[0][1].inputs['images.image_2'][0]];
assert.deepEqual([fewSecond.class_type, fewSecond.inputs.width, fewSecond.inputs.height, fewSecond.inputs.crop], ['ImageScale', 416, 320, 'center']);
// Drawing on 2.1: only the user's own negative prompt (state.negativePrompt) counts and reaches the
// graph; the quality profile's automatic negatives in the compiled argument neither switch CFG nor go
// to 2.1.
const drawT2i = async (userNegative, compiledNegative, extraState = {}) => JSON.parse(JSON.stringify(await host21.buildGraph({ module: 'novaflow-brand-runtime', method: 'buildArtGenerateRunWorkflow', options: { __args: [
  'local', 'txt2img', [], 'Foart_Art', 'a knight', compiledNegative, 'client', [],
  { provider: 'local', mode: 'txt2img', width: 1024, height: 1024, seed: 1, randomSeed: false, localDrawEngine: 'qwen-2.1', negativePrompt: userNegative, ...extraState }, 4, {}
] } })));
const profileOnly = await drawT2i('', '错误人体，畸形手指，低完成度');
assert.equal(byClass(profileOnly, 'TextEncodeQwenImage21')[0][1].inputs.negative_prompt, '');
assert.equal(byClass(profileOnly, 'SamplerCustom')[0][1].inputs.cfg, 1);
const drawNegative = await drawT2i('blurry, extra fingers', 'blurry, extra fingers，错误人体，低完成度');
assert.equal(byClass(drawNegative, 'TextEncodeQwenImage21')[0][1].inputs.negative_prompt, 'blurry, extra fingers');
assert.equal(byClass(drawNegative, 'SamplerCustom')[0][1].inputs.cfg, 1);
// A CFG typed on the panel for this route is what the run uses (Turbo keeps its eight steps).
const drawTyped = await drawT2i('', '', { samplingOverrides: { 'qwen-2.1-turbo:txt2img': { cfg: 3 } } });
assert.equal(byClass(drawTyped, 'SamplerCustom')[0][1].inputs.cfg, 3);
// The page always sends localDrawEngine for a non-NSFW local drawing. Without it (an old cached page)
// there is no 2511 template left to fall back on: the run is refused. Asked for 2.1, a node without it
// is an error rather than a 2511 graph that keeps three references.
await assert.rejects(buildDraw(['ref.png'], [{ width: 512, height: 720 }], 512, 720, '', { localDrawEngine: '' }), /当前本地生成路线不可用/);
const noQwen21Host = await createWorkflowHost({ rendererDir, objectInfo: { LoadImage: qwen21Info.LoadImage, KSampler: qwen21Info.KSampler } });
await assert.rejects(noQwen21Host.buildGraph({ module: 'novaflow-brand-runtime', method: 'buildArtGenerateRunWorkflow', options: { __args: [
  'local', 'txt2img', [], 'Foart_Art', 'a knight', '', 'client', [],
  { provider: 'local', mode: 'txt2img', width: 1024, height: 1024, seed: 1, randomSeed: false, localDrawEngine: 'qwen-2.1' }, 4, {}
] } }), /当前算力节点无法生成/);

// Asked for 2.1 on a node without it: an error, never a 2511 graph that keeps three references.
const hostOld = await createWorkflowHost({ rendererDir, objectInfo: { LoadImage: qwen21Info.LoadImage, KSampler: qwen21Info.KSampler } });
await assert.rejects(buildUi(hostOld, names, sizes, roles), /缺少所需的模型或节点/);
// Without the engine flag (an old cached page) there is no 2511 route to run the UI on: it is refused.
await assert.rejects(buildUi(host21, names.slice(0, 3), sizes.slice(0, 3), ['style', 'content', 'ui_layout'], { localUiEngine: '' }), /当前本地生成路线不可用/);

// The worker renames all ten uploads.
const refs15 = Array.from({ length: 10 }, (_, i) => ({ name: `ui_q21_${i}.png` }));
const mapped = withReferences({ __args: ['local', 'img2img', refs15.map((r) => r.name)] }, refs15.map((_, i) => `task-${i}.png`), refs15, 'buildArtGenerateRunWorkflow');
assert.deepEqual(mapped.__args[2], refs15.map((_, i) => `task-${i}.png`));
assert.equal(MAX_TASK_REFERENCES, 20);
assert.equal(sanitizeReferences(Array.from({ length: 25 }, (_, i) => ({ name: `r${i}.png` }))).length, 20);

// ---- node probe -----------------------------------------------------------------------------
const catalogue = {
  ...qwen21Info,
  ManualSigmas: { input: { required: io('sigmas') } },
  SamplerCustom: { input: { required: io('model', 'sigmas') } },
  KSamplerSelect: { input: { required: io('sampler_name') } }
};
let served = catalogue;
const server = createServer((req, res) => {
  const node = decodeURIComponent(req.url.split('/object_info/')[1] || '');
  res.writeHead(served[node] ? 200 : 200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(served[node] ? { [node]: served[node] } : {}));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const comfy = { baseUrl: `http://127.0.0.1:${server.address().port}` };
assert.equal(await detectQwenImage21(comfy), true);
served = { ...catalogue, UNETLoader: { input: { required: { unet_name: [['flux1-dev-fp8.safetensors']], weight_dtype: [['default']] } } } };
assert.equal(await detectQwenImage21(comfy), false);
served = { ...catalogue, TextEncodeQwenImage21: undefined };
assert.equal(await detectQwenImage21(comfy), false);
server.close();

// ---- page side ------------------------------------------------------------------------------
const require = createRequire(import.meta.url);
const renderer = (name) => require(fileURLToPath(new URL(`../../renderer/${name}`, import.meta.url)));
renderer('ui-design-local.workflow.js');
renderer('ui-design-local-reference.helper.js');
renderer('ui-design-local-director.workflow.js');
renderer('ui-design-layout-guide.helper.js');
renderer('ui-design-prompt.pipeline.js');
renderer('ui-design-generate.workflow.js');
// The renderer folder is ESM-typed, so the UMD modules register on globalThis only.
const generate = globalThis.NovaFlowUiDesignGenerateWorkflow;

// One layout: the 2.1 limits whatever the node reported.
globalThis.electronAPI = { runtimeFeaturesSync: () => ({}), runtimeFeatures: async () => ({}) };
assert.equal(generate.providerCapability('local').externalReferenceLimit, 10);
globalThis.electronAPI = { runtimeFeaturesSync: () => ({ qwenImage21: true }), runtimeFeatures: async () => ({ qwenImage21: true }) };
assert.equal(generate.providerCapability('local').externalReferenceLimit, 10);
assert.equal(generate.providerCapability('local').reservedLayoutReferences, 0);
assert.equal(generate.providerCapability('local').negativePrompt, true);
assert.equal(generate.providerCapability('gpt').externalReferenceLimit, 15);

const mentions = generate.compileUiMentions('把@参考图2放在转轴里', [{ sourceId: 'a' }, { sourceId: 'b' }], { modelImageNumbers: [1, 2], imageToken: 'angle' });
assert.equal(mentions.text, '把<image2>放在转轴里');

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const runRefs = [
  { name: '风格.png', dataUrl: pixel, role: 'style', sourceId: 's', width: 1920, height: 1080 },
  ...Array.from({ length: 8 }, (_, i) => ({ name: `符号${i}.png`, dataUrl: pixel, role: 'asset', sourceId: `a${i}`, width: 148, height: 125 }))
];
const project = {
  width: 756, height: 1638, canvas: { width: 756, height: 1638 },
  blocks: [
    { id: 'top', name: '顶部信息栏', x: 0, y: 0, width: 756, height: 180, purpose: '余额与标题' },
    { id: 'reels', name: '转轴', x: 0, y: 300, width: 756, height: 900, purpose: '5列3行转轴' },
    { id: 'bottom', name: '底部操作栏', x: 0, y: 1400, width: 756, height: 238, purpose: '旋转按钮' }
  ]
};
const uploads = [];
const uploadedPixels = [];
let built = null;
const bridge = {
  detectBaseUrl: async () => 'http://runtime',
  requestJson: async (_base, path) => path === '/prompt'
    ? { ok: true, data: { prompt_id: 'p1' } }
    : { ok: true, data: { p1: { outputs: { 11: { images: [{ filename: 'ui.png' }] } } } } },
  fetchBlob: async () => ({ blob: true }),
  uploadDataUrl: async (_base, name, dataUrl) => { uploads.push(name); uploadedPixels.push(dataUrl); return { name }; },
  buildRunWorkflow: async (options) => { built = options; return { workflow: { 1: { class_type: 'SaveImage', inputs: {} } }, modelKey: 'qwen-image-2.1-ui' }; },
  validateWorkflowNodes: async () => true,
  extractFiles: (item) => (item?.outputs ? [{ filename: 'ui.png' }] : []),
  historyErrorMessage: () => '',
  readQueueState: async () => ({ empty: false, pending: 0 }),
  withTimeout: async (task) => task(),
  blobToDataUrl: async () => pixel
};
const state = { provider: 'local', width: 756, height: 1638, randomSeed: false, seed: 3, negativePrompt: '模糊，水印', promptMentionBindings: { '@参考图2': 'a0' } };
const result = await generate.run({
  bridge, project, refs: runRefs, state,
  prompt: '怪盗女神老虎机主界面，@参考图2 作为 wild 符号', negativePrompt: '模糊，水印',
  layoutGuide: { kind: 'ui-layout-guide', role: 'ui_layout', clean: true, editorSnapshot: false, name: 'guide.png', dataUrl: pixel, width: 756, height: 1638, visualEncoding: 'soft-ui-semantic-scaffold-v2', source: 'test', semantic: null },
  pollIntervalMs: 0
});
assert.equal(result.localEngine, 'qwen-2.1');
assert.equal(state.localUiEngine, 'qwen-2.1');
// The actual layout image is uploaded once, then the nine external style/assets.
assert.equal(uploads.length, 10);
assert.deepEqual(uploads, Array.from({ length: 10 }, (_, i) => `ui_q21_${String(i + 1).padStart(2, '0')}.png`));
assert.equal(built.maxReferences, 10);
// Only what the user wrote: the automatic 2511 canvas negatives would force cfg 2.5 on every run.
assert.equal(built.negativePrompt, '模糊，水印');
assert.equal(built.referenceRoles.length, 10);
assert.equal(built.referenceRoles[0].role, 'ui_layout');
assert.equal(built.referenceRoles[1].role, 'style');
assert.equal(built.referenceRoles[2].role, 'content');
assert.ok(built.prompt.includes('<image3>') && built.prompt.includes('<image10> 符号7: finished asset'));
assert.ok(built.prompt.includes('binding layout guide') && built.prompt.includes('Screen structure, top to bottom:'));
assert.ok(built.prompt.includes('wild') && !built.prompt.includes('Also avoid'));
assert.ok(!/图\d/.test(built.prompt) && built.prompt.length <= 4000);
assert.ok(built.prompt.includes('<image2> 风格: style reference') && built.prompt.includes('<image3> 符号0: finished asset'));
// Region lines carry their position; the 2511 content-lock paragraphs stay out.
assert.ok(built.prompt.includes('- 0-11% from the top: 顶部信息栏：余额与标题') && !built.prompt.includes('Content lock') && !built.prompt.includes('@参考图'));

// Side-by-side regions keep their horizontal place and name (unless the text already says it);
// the list runs top to bottom.
const sideBySide = generate.compileQwen21UiPrompt({
  project: { width: 1920, height: 1080, canvas: { width: 1920, height: 1080 } },
  semantic: { canvas: { width: 1920, height: 1080 }, regions: [
    { name: '转轴', purpose: '5列3行转轴', xNorm: 0.22, yNorm: 0.11, wNorm: 0.56, hNorm: 0.78 },
    { name: '右侧栏', xNorm: 0.79, yNorm: 0.11, wNorm: 0.21, hNorm: 0.78 },
    { name: '顶栏', purpose: '余额', xNorm: 0, yNorm: 0, wNorm: 1, hNorm: 0.1 },
    { name: '奖池', purpose: '奖池金额', xNorm: 0, yNorm: 0.11, wNorm: 0.21, hNorm: 0.78 }
  ] },
  userPrompt: '老虎机横屏主界面', references: []
});
const structureLines = sideBySide.split(String.fromCharCode(10)).filter((line) => line.startsWith('- '));
assert.deepEqual(structureLines, [
  '- 0-10% from the top: 顶栏：余额',
  '- 11-89% from the top, 0-21% from the left: 奖池金额',
  '- 11-89% from the top, 22-78% from the left: 5列3行转轴',
  '- 11-89% from the top, 79-100% from the left: 右侧栏：完成该功能区'
]);
// A long request shrinks; the keep / avoid lines at the end are never cut.
const longPrompt = generate.compileQwen21UiPrompt({
  project: { width: 756, height: 1638, canvas: { width: 756, height: 1638 } },
  semantic: { canvas: { width: 756, height: 1638 }, regions: Array.from({ length: 8 }, (_, i) => ({ name: '区' + i, purpose: '说明'.repeat(60), yNorm: i / 8, hNorm: 0.12, xNorm: 0, wNorm: 1 })) },
  userPrompt: '界面要求，'.repeat(400), negativePrompt: '模糊，水印',
  references: Array.from({ length: 10 }, (_, i) => ({ name: '一个很长的素材名称' + i + '.png', role: i % 2 ? 'style' : 'reference' }))
});
assert.ok(longPrompt.length <= 4000, 'prompt length ' + longPrompt.length);
assert.ok(!longPrompt.includes('Also avoid') && longPrompt.includes('Do not show:') && longPrompt.includes('<image10>'));
assert.ok(longPrompt.includes('- 88-100% from the top: 区7：说明'));

// Eleven connected images is one too many even on 2.1 (the model card's limit is 10).
await assert.rejects(generate.run({ bridge, project, refs: [...runRefs, ...runRefs.slice(0, 2)], state: { ...state }, prompt: 'x' }), /最多支持 10 张外部参考图，当前已连接 11 张/);
await assert.rejects(generate.run({ bridge, project, refs: [...runRefs, ...runRefs.slice(0, 1)], state: { ...state }, prompt: 'x' }), /最多支持 10 张参考图（包含布局图），当前共有 11 张/);

// Drawing controls on a 2.1 node: no Instant quality or edit strength; steps and CFG on every local
// route that samples; img2img with W / H and up to ten references; the negative prompt kept.
renderer('art-generate-model.resource.js');
const models = globalThis.NovaFlowArtGenerateModels;
globalThis.electronAPI = { runtimeFeaturesSync: () => ({ qwenImage21: true }), runtimeFeatures: async () => ({ qwenImage21: true }) };
const allFields = ['width', 'height', 'steps', 'cfg', 'seed', 'nsfwLora'];
assert.deepEqual([...models.capabilityFor('local', 'txt2img', {}).fields], allFields);
assert.deepEqual([...models.capabilityFor('local', 'img2img', {}).fields], allFields);
assert.equal(models.capabilityFor('local', 'img2img', {}).referenceLimit, 10);
assert.equal(models.capabilityFor('local', 'img2img', { nsfw: true }).referenceLimit, 3);
assert.equal(models.capabilityFor('local', 'img2img', {}).negativePrompt, true);
// On the 2.1 route the LoRA list asks for the LoRAs the node found to fit 2.1 (web-lora-qwen21 covers
// the detection); NSFW (Rapid AIO) keeps its own list.
renderer('art-generate-lora.js');
const artLora = globalThis.NovaFlowArtGenerateLora;
assert.equal(artLora.qwen21Route({ provider: 'local', mode: 'img2img' }), true);
assert.equal(artLora.qwen21Route({ provider: 'local', mode: 'img2img', nsfw: true }), false);
assert.deepEqual([...models.capabilityFor('local', 'txt2img', { nsfw: true }).fields], ['width', 'height', 'steps', 'cfg', 'seed']);
assert.deepEqual([...models.capabilityFor('local', 'img2img', { loras: [{ name: 'x' }] }).fields], allFields);
assert.deepEqual([...models.capabilityFor('local', 'img2img', { nsfw: true }).fields], ['width', 'height', 'steps', 'cfg', 'seed']);
// Route defaults: 2.1 drawing is the Turbo line (eight fixed steps, CFG 1 even with a negative) since 2026-11-06; NSFW (Rapid AIO) 6 steps, CFG 1;
// the 2511 route of a LoRA run 4 Lightning steps at CFG 1, the base 40 steps at CFG 4 with a negative.
const pick = (sampling) => sampling && [sampling.route, sampling.steps, sampling.cfg, sampling.lightning];
assert.deepEqual(pick(models.localSamplingFor({ provider: 'local' }, 'txt2img', '')), ['qwen-2.1-turbo', 8, 1, false]);
assert.deepEqual(pick(models.localSamplingFor({ provider: 'local' }, 'img2img', 'blurry')), ['qwen-2.1-turbo', 8, 1, false]);
assert.deepEqual(pick(models.localSamplingFor({ provider: 'local', nsfw: true }, 'img2img', 'blurry')), ['rapid', 6, 1, false]);
assert.deepEqual(pick(models.localSamplingFor({ provider: 'local', nsfw: true }, 'txt2img', '')), ['rapid', 6, 1, false]);
// A LoRA run stays on 2.1 there (its list offers only LoRAs made for 2.1).
const lora = { provider: 'local', loras: [{ name: 'x' }] };
assert.deepEqual(pick(models.localSamplingFor(lora, 'img2img', '')), ['qwen-2.1-turbo', 8, 1, false]);
// The 2511 route is only ever named by a run (no panel shows it): 4 Lightning steps at CFG 1, the
// base 40 steps at CFG 4 with a negative. Without the node's answer the panel still shows 2.1.
assert.deepEqual(pick(models.localSamplingFor(lora, 'img2img', '', 'standard')), ['standard', 4, 1, true]);
assert.deepEqual(pick(models.localSamplingFor(lora, 'img2img', 'blurry', 'standard')), ['standard', 40, 4, false]);
const withQwen21 = globalThis.electronAPI;
globalThis.electronAPI = { runtimeFeaturesSync: () => ({}), runtimeFeatures: async () => ({}) };
assert.deepEqual(pick(models.localSamplingFor(lora, 'txt2img', '')), ['qwen-2.1-turbo', 8, 1, false]);
assert.deepEqual(pick(models.localSamplingFor(lora, 'img2img', '')), ['qwen-2.1-turbo', 8, 1, false]);
globalThis.electronAPI = withQwen21;
assert.equal(models.localSamplingFor({ provider: 'gpt' }, 'img2img', ''), null);
// The state's own negative prompt is the default source; a run can name its route.
assert.equal(models.localSamplingFor({ provider: 'local', negativePrompt: 'blurry' }, 'txt2img').cfg, 1);
assert.equal(models.localSamplingFor({ provider: 'local' }, 'img2img', '', 'standard').route, 'standard');
// Typed values stay with their route and mode, within the route's range; typing the default or
// clearing the field follows the route again.
const typed = { provider: 'local', nsfw: true };
assert.equal(models.setLocalSamplingValue(typed, 'img2img', 'steps', '20').steps, 8);
assert.equal(models.localSamplingFor(typed, 'img2img').stepsManual, true);
assert.equal(models.localSamplingFor(typed, 'txt2img').steps, 6);
typed.nsfw = false;
// Turbo: the eight steps are fixed (typing another count is clamped back), the CFG is the user's.
assert.equal(models.localSamplingFor(typed, 'img2img').steps, 8);
models.setLocalSamplingValue(typed, 'img2img', 'cfg', '3.25');
assert.equal(models.localSamplingFor(typed, 'img2img').cfg, 3.3);
models.setLocalSamplingValue(typed, 'img2img', 'steps', '40');
assert.equal(models.localSamplingFor(typed, 'img2img').stepsManual, false);
assert.equal(models.localSamplingFor(typed, 'img2img').steps, 8);
models.setLocalSamplingValue(typed, 'img2img', 'cfg', '');
assert.equal(typed.samplingOverrides['qwen-2.1-turbo:img2img'], undefined);
typed.nsfw = true;
assert.equal(models.localSamplingFor(typed, 'img2img').steps, 8);
// On the 2511 route more than 8 steps turns the Lightning LoRA off and CFG follows to 4.
const loraTyped = { ...lora, samplingOverrides: { 'standard:img2img': { steps: 20 } } };
assert.deepEqual(pick(models.localSamplingFor(loraTyped, 'img2img', '', 'standard')), ['standard', 20, 4, false]);
// The preset on the legacy graphs: the run's sampling over the family's sampler; UI design (no
// sampling) keeps its edit-strength presets.
const presetGraph = () => ({ 1: { class_type: 'KSampler', inputs: {} }, 2: { class_type: 'PrimitiveBoolean', inputs: { value: true }, _meta: { title: 'Enable 4 Step(s) LoRA?' } } });
const presetOf = (state, negative) => {
  const sampling = models.localSamplingFor(state, 'img2img', negative, state.nsfw ? 'rapid' : 'standard');
  const graph = models.applyLocalWorkflowPreset(presetGraph(), state, 'img2img', sampling);
  return [graph[1].inputs.steps, graph[1].inputs.cfg, graph[2].inputs.value, graph[1].inputs.sampler_name];
};
assert.deepEqual(presetOf(lora, ''), [4, 1, true, 'euler']);
assert.deepEqual(presetOf(lora, 'blurry'), [40, 4, false, 'euler']);
assert.deepEqual(presetOf({ provider: 'local', nsfw: true }, 'blurry'), [6, 1, true, 'euler_ancestral']);
const uiPreset = models.applyLocalWorkflowPreset(presetGraph(), { localEditStrength: 'enhanced' }, 'img2img');
assert.deepEqual([uiPreset[1].inputs.steps, uiPreset[1].inputs.cfg, uiPreset[2].inputs.value], [12, 4, false]);
globalThis.electronAPI = { runtimeFeaturesSync: () => ({}), runtimeFeatures: async () => ({}) };
assert.ok(!models.capabilityFor('local', 'txt2img', {}).fields.includes('instantQuality'));
assert.deepEqual([...models.capabilityFor('local', 'txt2img', {}).fields], allFields);

// The prompt editor's chips show the model image each @参考图 becomes: after the guide on 2511,
// the first connected image on 2.1.
globalThis.window = globalThis;
renderer('resource-mention.tool.js');
const chip = (modelImageNumber) => globalThis.NovaFlowResourceMentionTool.compileText({
  surface: 'ui-design', text: '@参考图1',
  resources: [{ key: 'ui_reference_1', sourceId: 'a', name: 'a.png', occupied: true, kind: 'image', modelImageNumber }]
}).text;
assert.equal(chip(1), '图1');
assert.equal(chip(undefined), '图2');
// The drawing panel's slots past the fixed three are @参考图 targets too.
const artRefs = Array.from({ length: 5 }, (_, i) => ({ key: `art_reference_${i + 1}`, label: `参考图${i + 1}`, kind: 'image', occupied: true, fileName: `r${i}.png`, previewUrl: 'data:image/png;base64,AA' }));
const artCompiled = globalThis.NovaFlowResourceMentionTool.compileText({ surface: 'art-generate', text: '@参考图5 和 @参考图2', resources: artRefs });
assert.deepEqual(artCompiled.invalidTokens, []);
assert.ok(artCompiled.text.includes('5') && !artCompiled.text.includes('@参考图5'));

// Every provider requires a real layout image. Its only image is the layout,
// including an old style label; multiple explicit assets need a layout source.
const cloudCalls = [];
globalThis.electronAPI = {runtimeFeaturesSync:()=>({qwenImage21:true}),runtimeFeatures:async()=>({qwenImage21:true}),runtimeProviderUsageSettlement:'preload-price-v1',
  runningHubGptImage: async (payload) => { cloudCalls.push(payload); return { ok: true, result: { ok: true, imageDataUrl: pixel, images: [{ imageDataUrl: pixel, taskId: 'rh-ui' }], charged: 22, remaining: 78, quote: { credits: 22, perImage: 22 } } }; }};
globalThis.NovaFlowClientAuth = {createAuthorizationContext:()=>({release(){}})};
for (const provider of ['local','gpt']) {
  for (const count of [0,2]) {
    uploads.length=0;
    await assert.rejects(generate.run({bridge,project:{width:1024,height:1024,blocks:[]},refs:runRefs.slice(0,count),state:{provider,width:1024,height:1024},prompt:'简洁背包界面',pollIntervalMs:0}),count?/缺少布局图/:/必须有布局图/);
    assert.equal(uploads.length,0,provider+' missing layout must stop before uploads');
  }
  for (const count of [1,2]) {
    uploads.length=0;
    const sourceRefs=runRefs.slice(0,count).map((ref,index)=>index===0&&count>1?{...ref,role:'layout'}:ref);
    const output=await generate.run({bridge,project:{width:1024,height:1024,blocks:[]},refs:sourceRefs,state:{provider,width:1024,height:1024,gptQualityImg2img:'high',promptMentionBindings:{'@参考图1':'s'}},prompt:'按@参考图1设计背包界面',pollIntervalMs:0});
    const plan = provider === 'gpt' ? cloudCalls.at(-1) : built;
    if (provider === 'gpt') assert.equal(uploads.length, 0, 'GPT 出图不上传到 Comfy');
    else assert.equal(uploads.length,count,provider+' must not upload a phantom layout');
    assert.equal(plan.mode || output.mode,'img2img');
    assert.equal(plan.referenceRoles[0].role,'layout');
    assert.equal(output.layoutGuideSource,'none');
    assert.ok(plan.referenceRoles.every(role=>role.role!=='ui_layout'));
    assert.ok(!plan.systemPrompt?.includes('image 1 is a non-visual'));
    if(provider==='gpt') assert.equal(plan.settings.quality,'high');
    if(count) assert.ok(plan.prompt.includes(provider==='local'?'<image1>':'图1'));
  }
  uploads.length=0;uploadedPixels.length=0;
  const output=await generate.run({bridge,project,refs:[],state:{provider,width:756,height:1638},prompt:'按自建布局设计新主题组件',pollIntervalMs:0});
  const laidOut = provider === 'gpt' ? cloudCalls.at(-1) : built;
  if (provider === 'gpt') assert.equal(laidOut.images.length, 1);
  else {
    assert.equal(uploads.length,1,provider+' must upload the materialized layout guide');
    assert.ok(uploadedPixels[0].startsWith('data:image/png;base64,')&&uploadedPixels[0].length>100);
  }
  assert.equal(laidOut.mode || output.mode,'img2img');assert.equal(laidOut.referenceRoles[0].role,'ui_layout');
  assert.equal(output.layoutGuideSource,'semantic-layout-compiler');
  const currentGuide=globalThis.NovaFlowUiDesignLayoutGuide.createCleanLayoutGuide(project,{width:756,height:1638,visualEncoding:provider==='local'?'soft-ui-semantic-scaffold-v2':''});
  uploads.length=0;
  await generate.run({bridge,project,refs:[{...currentGuide,role:'layout',uiLayoutId:'connected-guide',sourceId:'g0'},runRefs[0]],layoutGuide:currentGuide,state:{provider,width:756,height:1638,promptMentionBindings:{'@参考图2':'s'}},prompt:'按布局重设组件，@参考图2只提供风格',pollIntervalMs:0});
  const connected = provider === 'gpt' ? cloudCalls.at(-1) : built;
  if (provider === 'gpt') assert.equal(connected.images.length, 2);
  else assert.equal(uploads.length,2,provider+' must upload an already connected guide only once');
  assert.equal(connected.referenceRoles[0].role,'ui_layout');
  assert.ok(connected.prompt.includes(provider==='local'?'<image2>':'图2'),provider+' must retain source numbering after guide deduplication');
}

const nativeCompilerPrompt='按<image1>的主要布局位置重设计组件构造。\n<image2>只提供材质，人物身份和金额保持。';
uploads.length=0;
await generate.run({bridge,project,refs:[{role:'layout',uiLayoutId:'native-guide',dataUrl:pixel,sourceId:'native-layout'},runRefs[0]],layoutGuide:{kind:'ui-layout-guide',role:'ui_layout',clean:true,editorSnapshot:false,dataUrl:pixel,width:756,height:1638,visualEncoding:'soft-ui-semantic-scaffold-v2',source:'native'},state:{provider:'local',width:756,height:1638,uiNativeEditPrompt:true},prompt:nativeCompilerPrompt,pollIntervalMs:0});
assert.equal(uploads.length,2);assert.equal(built.prompt,nativeCompilerPrompt,'native UI compiler output must reach generation unchanged');

// An already connected cloud guide fills the reserved layout slot. It must
// leave the complete external asset capacity available, without renumbering
// or silently discarding the last image.
for (const [provider,total] of [['gpt',16]]) {
  const guide=globalThis.NovaFlowUiDesignLayoutGuide.createCleanLayoutGuide(project,{width:756,height:1638,visualEncoding:''});
  const fullReferences=[{...guide,role:'layout',uiLayoutId:'capacity-guide',sourceId:'capacity-layout',name:'capacity-layout.png'},
    ...Array.from({length:total-1},(_,index)=>({...runRefs[0],name:`capacity-asset-${index+1}.png`,sourceId:`capacity-asset-${index+1}`}))];
  uploads.length=0;
  await generate.run({bridge,project,refs:fullReferences,layoutGuide:guide,state:{provider,width:756,height:1638,promptMentionBindings:{[`@参考图${total}`]:`capacity-asset-${total-1}`}},prompt:`按布局设计完整界面，@参考图${total}只提供风格`,pollIntervalMs:0});
  const capacity = cloudCalls.at(-1);
  assert.equal(capacity.images.length,total,provider+' must accept one connected guide plus its full external capacity');
  assert.equal(capacity.referenceRoles.length,total);
  assert.equal(capacity.referenceRoles.filter(ref=>ref.role==='ui_layout').length,1);
  assert.equal(capacity.referenceRoles[total-1].sourceId,`capacity-asset-${total-1}`);
  assert.ok(capacity.prompt.includes(`图${total}`),provider+' must retain the last source image number');
  uploads.length=0;
  await assert.rejects(generate.run({bridge,project,refs:[...fullReferences,{...runRefs[0],sourceId:'overflow',name:'overflow.png'}],layoutGuide:guide,state:{provider,width:756,height:1638},prompt:'按布局设计完整界面',pollIntervalMs:0}),new RegExp(`最多支持 ${total-1} 张外部参考图`));
  assert.equal(uploads.length,0,provider+' must reject an extra external asset before upload');
}

console.log(checks + ' passed, 0 failed: UI design on Qwen-Image-2.1 (page plan, worker graph, node probe)');

// The measured 864x1536 native exception belonged to the 普通 BF16 line, which was removed on
// 2026-11-06: on the one Turbo line that request samples at the capped working size like any other.
{
 const boundedNames=['layout.png','style-samples.png','tiger.png'];
 const boundedSizes=[{width:576,height:1250},{width:512,height:512},{width:175,height:218}];
 const boundedState={width:864,height:1536,uiPreserveLayout:true,uiLayoutMode:'preserve',uiNativeEditPrompt:true};
 const native=await buildUi(host21,boundedNames,boundedSizes,['layout','style','asset'],boundedState);
 const working=native['6'].inputs;
 assert.ok(working.width*working.height<=1048576,'global working pixel cap');
 // The canvas is the reduced picture padded to the 32 grid; the picture itself keeps the requested aspect.
 const picture=native['12'].inputs;
 assert.ok(working.width%32===0&&working.height%32===0&&working.width-picture.width<32&&working.height-picture.height<32,'padded to the 32 grid only');
 assert.ok(Math.abs(picture.width/picture.height-864/1536)<=0.002*(864/1536),'requested aspect kept');
 assert.deepEqual([native['10'].inputs.width,native['10'].inputs.height,native['10'].inputs.image],[864,1536,['12',0]]);
 assert.equal(native['7'].class_type,'SamplerCustom');
 assert.deepEqual(native['7'].inputs.latent_image,['5',2]);
 const ordinary=await buildUi(host21,boundedNames,boundedSizes,['layout','style','asset'],{...boundedState,width:1152,height:2048});
 assert.ok(ordinary['6'].inputs.width*ordinary['6'].inputs.height<=1048576,'global working pixel cap remains unchanged');
}

// Common portrait/landscape sizes under the 1 MP cap are delivered exactly: sampled on the 32 grid
// (720 -> 736, eight pixels of pad each side) and cut back, including with a fourth role reference.
{
 const names=['layout.png','style.png','material.png','tiger.png'];
 const sizes=[{width:576,height:1250},{width:512,height:512},{width:768,height:384},{width:175,height:218}];
 for(const [width,height] of [[720,1280],[1280,720]]) {
  const graph=await buildUi(host21,names,sizes,['layout','style','style','asset'],{width,height,uiPreserveLayout:true,uiLayoutMode:'preserve',uiNativeEditPrompt:true,seed:10050506,randomSeed:false});
  assert.equal(graph['6'].inputs.width,Math.ceil(width/32)*32);assert.equal(graph['6'].inputs.height,Math.ceil(height/32)*32);
  assert.deepEqual(graph['12'].inputs,{image:['9',0],width,height,x:(Math.ceil(width/32)*32-width)/2,y:(Math.ceil(height/32)*32-height)/2});
  assert.deepEqual(graph['11'].inputs.images,['12',0]);assert.equal(graph['10'],undefined);
  assert.equal(graph['7'].class_type,'SamplerCustom');assert.equal(graph['7'].inputs.cfg,1);
  assert.deepEqual(graph['7'].inputs.latent_image,['5',2]);
  assert.equal(Object.keys(graph['5'].inputs).filter(k=>k.startsWith('images.image_')).length,4);
  assert.ok(width*height<=1048576);
 }
}
console.log(checks + ' total assertions passed, including bounded 864x1536 native sampling and fit/pad.');
