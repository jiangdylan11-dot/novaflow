import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {holdFraming} from '../../packages/shared/src/xiaotao-video-framework-v3.mjs';
const require=createRequire(import.meta.url);
require('../../renderer/h3-prompt-format.js');
const format=globalThis.NovaFlowH3PromptFormat;

test('a complaint that the camera moved, or a size kept as the picture, locks the camera; a camera request does not',()=>{
  for(const words of ['镜头推近了，猴子要和原图一样大、位置不动','画面放大了','镜头全程固定不动，不推近也不拉远','镜头动了，别动','背景纯蓝'])
    assert.equal(format.liveCameraLocked({intent:words}),true,words);
  for(const words of ['镜头慢慢推近猴子的脸','最后镜头拉远','来个特写'])
    assert.equal(format.liveCameraLocked({intent:words}),false,words);
});

const model='For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.\n\nintegrated_multimodal_description: [Shot 1] 3D CG, a monkey stands on a plain electric blue #0041FF backdrop. The camera holds a static shot. At 0.30 seconds he lifts the idol.\n\noverall_soundscape: A creak.\n\nnon_diegetic_music: A flute.';
const display='【参考帧对齐】\n@参考图 是视频第 0.00 秒的起始画面，完整参考。\n\n【画面与动作】\n【镜头 1】3D CG，猴子站在纯蓝背景前。镜头保持固定。0.30 秒时他举起金像。\n\n【环境声音】\n一声轻响。';
const intent=(extra={})=>({h3Mode:'image_video',prompt:'用这张图做施法动作，背景保持纯蓝',images:[{key:'first_frame'}],...extra});

test('a locked image clip states the kept size and place and the backdrop colour to the last frame, in positive words',()=>{
  const held=holdFraming(intent(),model,display);
  assert.match(held.model,/The camera holds a static shot, and the subject keeps the size and place it has in <Picture 1>\. The whole backdrop is one flat, evenly lit electric blue \(#0041FF, the exact colour of <Picture 1>\) from the first frame to the last\./);
  assert.match(held.display,/镜头固定，主体保持参考图中的大小和位置。整个背景从第一帧到最后一帧都保持同一种均匀的 #0041FF。0\.30 秒/);
  assert.doesNotMatch(held.model,/\bno (?:zoom|push|vignette)|never darker/i);
});

test('a camera request keeps the writer text unchanged',()=>{
  const held=holdFraming(intent({prompt:'镜头慢慢推近猴子的脸'}),model,display);
  assert.equal(held.model,model);assert.equal(held.display,display);
});

test('a camera clause can share a sentence with the entire performance in both languages',()=>{
  const request=intent({h3Mode:'first_last',prompt:'12拍的breaking地板舞蹈，4秒。',images:[{},{}]});
  const action='The camera holds a static shot as the dancer bends at 0.25 seconds, sweeps low and rises on beat 12.';
  const zh='镜头保持固定机位，小鸡在第1拍压低重心，第2-4拍右腿贴地划弧，第12拍站直。';
  const result=holdFraming(request,model.replace('The camera holds a static shot.',action),display.replace('镜头保持固定。',zh));
  assert.ok(result.model.includes(action));
  assert.ok(result.display.includes(zh));
  const again=holdFraming(request,result.model,result.display);
  assert.equal(again.model.split('keeping the framing').length,2);
  assert.equal(again.display.split('保持参考图的取景').length,2);
  assert.ok(again.model.includes(action));
  assert.ok(again.display.includes(zh));
});

test('without a camera sentence the hold is added to the end of the description and the action section',()=>{
  const held=holdFraming(intent(),model.replace(' The camera holds a static shot.',''),display.replace('镜头保持固定。',''));
  assert.match(held.model,/he lifts the idol\. The camera holds a static shot, and the subject keeps/);
  assert.match(held.display,/他举起金像。镜头固定，主体保持参考图中的大小和位置。/);
});

test('a flat plate without a hex colour never adds ambient movement, while a living scene keeps it',()=>{
  const image=model.replace('plain electric blue #0041FF backdrop','solid bright green background');
  const request=intent({prompt:'保留原图纯色背景，角色原地庆祝'});
  const held=holdFraming(request,image,display);
  assert.doesNotMatch(held.model,/scene around it/);
  assert.doesNotMatch(held.display,/周围环境照常运动/);
  assert.deepEqual(holdFraming(request,held.model,held.display),held);
  const live=holdFraming(intent({prompt:'岸边等候，水面波动'}),image.replace('solid bright green background','river bank'),display);
  assert.match(live.model,/scene around it/);
});

test('a revision of a finished prompt keeps the camera locked: its 【镜头 1】 marker and 全景镜头框住 ask no move',()=>{
  assert.equal(format.liveCameraLocked({intent:'【镜头 1】3D CG，全景镜头框住一只猴子。镜头固定。\n背景变暗了，其他不变'}),true);
  assert.equal(format.liveCameraLocked({intent:'【镜头 1】猴子。\n【镜头 2】切到近景'}),false);
});

test('a list of what the backdrop must not do is dropped from both texts',()=>{
  const held=holdFraming(intent({prompt:'【镜头 1】全景镜头框住猴子',requirements:'背景变暗了，其他不变'}),
    model.replace('#0041FF backdrop.','#0041FF backdrop. The backdrop stays bright, with no vignette and never darker.'),
    display.replace('镜头保持固定。','镜头保持固定。整个背景保持纯蓝，不压暗、不变色、不出现渐变或暗角。'));
  assert.doesNotMatch(held.model,/no vignette|never darker/);
  assert.doesNotMatch(held.display,/不压暗|暗角/);
  assert.match(held.model,/The backdrop stays bright\./);
  assert.match(held.display,/整个背景保持纯蓝。/);
});

test('a finished prompt sent back for a revision: its shot size words ask no camera move, a real camera request still does',()=>{
  const source='【参考帧对齐】\n@首帧 对齐视频第 0.00 秒。\n\n【画面与动作】\n【镜头 1】3D CG，全景镜头中，一只猴子站在蓝色背景前。镜头固定。\n\n【背景音乐】\n手鼓。';
  assert.equal(format.liveCameraLocked({intent:source+'\n动作再大一点'}),true);
  assert.equal(format.liveCameraLocked({intent:source+'\n镜头慢慢推近'}),false);
  assert.equal(format.liveCameraLocked({intent:'用全景镜头拍一只猴子'}),false);
});

test('first and last frames also keep the subject size and place',()=>{
  const held=holdFraming(intent({h3Mode:'first_last',images:[{},{}]}),model,display);
  assert.match(held.model,/keeps the size and place it has in <Picture 1>/);
  assert.match(held.display,/主体保持参考图中的大小和位置/);
});

test('a revision whose source already holds the backdrop keeps one hold sentence; looking at the camera asks no move',()=>{
  const twiceZh=display.replace('镜头保持固定。','镜头保持固定。整个背景从第一帧到最后一帧都保持同一种均匀的 #0041FF。');
  const twiceEn=model.replace('The camera holds a static shot.','The camera holds a static shot. The whole backdrop is one flat, evenly lit electric blue (#0041FF, the exact colour of <Picture 1>) from the first frame to the last.');
  const held=holdFraming(intent(),twiceEn,twiceZh);
  assert.equal(held.display.split('整个背景从第一帧到最后一帧').length,2);
  assert.equal(held.model.split('The whole backdrop is one flat').length,2);
  assert.equal(format.liveCameraLocked({intent:'她开心地跟镜头打招呼，眼睛直视镜头'}),true);
  assert.equal(format.liveCameraLocked({intent:'看镜头，然后镜头拉远'}),false);
});
