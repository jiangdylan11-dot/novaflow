import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeXiaotaoV3VideoIntent, inspectXiaotaoV3VideoReply } from '../packages/shared/src/xiaotao-video-framework-v3.mjs';
import { responsesToChatCompletions } from '../packages/shared/src/runninghub-llm.mjs';
import { xiaotaoVideoResponseFormat } from '../packages/shared/src/xiaotao-video-response-format.mjs';

const one='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aS0AAAAASUVORK5CYII=';
const two='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==';
const input=()=>({mode:'video-rewrite',requestId:'request-v1',h3Mode:'first_last',durationSeconds:2,prompt:'角色静静思考',requirements:'',references:[{key:'first_frame',kind:'image',sourceId:'first-1'},{key:'last_frame',kind:'image',sourceId:'last-2'}],images:[{key:'first_frame',dataUrl:one},{key:'last_frame',dataUrl:two}]});

test('H3 first-last vision is explicitly enabled and sends two ordered real image parts',()=>{
  const request=input();assert.throws(()=>canonicalizeXiaotaoV3VideoIntent(request));
  const result=canonicalizeXiaotaoV3VideoIntent(request,{visionEnabled:true});
  assert.equal(result.compiled.imageCount,2);assert.equal(result.compiled.textOnly,false);
  const parts=result.compiled.input.at(-1).content;
  assert.deepEqual(parts.filter(x=>x.type==='input_image').map(x=>x.image_url),[one,two]);
  assert.match(result.compiled.systemText,/first frame.*second.*last frame/i);
  assert.doesNotMatch(result.compiled.systemText,/no reference media has been analysed/i);
  const wire=responsesToChatCompletions({input:result.compiled.input,max_output_tokens:1200},'xai/grok-4.7');
  assert.equal(wire.model,'xai/grok-4.7');
  assert.deepEqual(wire.messages.at(-1).content.filter(x=>x.type==='image_url').map(x=>x.image_url.url),[one,two]);
  assert.match(JSON.stringify(wire.messages.at(-1).content),/First frame image.*Last frame image/);
});
test('H3 image video sends its one opening frame and refuses a second image',()=>{
  const request=()=>({...input(),h3Mode:'image_video',references:[{key:'first_frame',kind:'image',sourceId:'first-1'}],images:[{key:'first_frame',dataUrl:one}]});
  assert.throws(()=>canonicalizeXiaotaoV3VideoIntent(request()));
  const result=canonicalizeXiaotaoV3VideoIntent(request(),{visionEnabled:true});
  assert.equal(result.compiled.imageCount,1);assert.equal(result.compiled.textOnly,false);
  assert.deepEqual(result.compiled.input.at(-1).content.filter(x=>x.type==='input_image').map(x=>x.image_url),[one]);
  assert.match(result.compiled.systemText,/opening frame/i);
  assert.doesNotMatch(JSON.stringify(result.compiled.input.at(-1).content),/Last frame image/);
  assert.throws(()=>canonicalizeXiaotaoV3VideoIntent({...request(),images:[{key:'first_frame',dataUrl:one},{key:'last_frame',dataUrl:two}]},{visionEnabled:true}));
});
test('the signed hash binds image bytes and their roles',()=>{
  const original=input(),changed=input();changed.images[0].dataUrl=two;
  assert.notEqual(canonicalizeXiaotaoV3VideoIntent(original,{visionEnabled:true}).intentHash,canonicalizeXiaotaoV3VideoIntent(changed,{visionEnabled:true}).intentHash);
  const swapped=input();[swapped.images[0].dataUrl,swapped.images[1].dataUrl]=[two,one];
  assert.notEqual(canonicalizeXiaotaoV3VideoIntent(original,{visionEnabled:true}).intentHash,canonicalizeXiaotaoV3VideoIntent(swapped,{visionEnabled:true}).intentHash);
});
test('reject missing, duplicate, invalid or unsupported reference media before a provider call',()=>{
  for(const mutate of [r=>r.images.pop(),r=>r.images[1].key='first_frame',r=>r.images[0].dataUrl='https://example.test/private.png',r=>r.h3Mode='text_video',r=>r.images[0].dataUrl='data:image/png;base64,aGVsbG8=']) {
    const r=input();mutate(r);assert.throws(()=>canonicalizeXiaotaoV3VideoIntent(r,{visionEnabled:true}));
  }
});
test('bilingual timed motion, expression and follow-through reach the shot in order',()=>{
  const r=input();r.prompt='角色跟随音乐点头';
  const {intent,intentHash,compiled}=canonicalizeXiaotaoV3VideoIntent(r,{visionEnabled:true});
  const schema=xiaotaoVideoResponseFormat(r.h3Mode,compiled.timedPerformance).schema;
  const visual='integrated_multimodal_description';
  assert.deepEqual(schema.properties.modelPrompt.properties[visual].properties.phrases.items.required,['movement','accent','expression','response']);
  const half=(opening,movement,expression,response,ending)=>({[visual]:{opening,phrases:[{movement,accent:'',expression,response}],ending},overall_soundscape:'N/A',non_diegetic_music:'N/A'});
  const pair={
    modelPrompt:half('[Shot 1] 3D CG, the girl in <Picture 1> listens.','She nods to the beat.','Her eyes narrow.','Her ribbon trails.','She returns to the pose in <Picture 2>.'),
    displayPrompt:half('[Shot 1] 三维 CG，<Picture 1> 中的女孩倾听音乐。','她跟着节奏点头。','双眼微眯。','发带随后落下。','她回到 <Picture 2> 的姿势。')
  };
  pair.modelPrompt[visual].phrases[0].accent='Her chin rebounds.';
  pair.displayPrompt[visual].phrases[0].accent='下巴回弹。';
  const inspect=()=>inspectXiaotaoV3VideoReply({intent,intentHash,reply:JSON.stringify(pair)});
  const result=inspect();
  assert.match(result.modelPrompt,/nods to the beat.*chin rebounds.*eyes narrow.*ribbon trails/);
  assert.match(result.displayPrompt,/点头.*下巴回弹.*微眯.*发带随后落下/);
  assert.doesNotMatch(result.modelPrompt,/phrases|movement":/);
  const phrase=pair.displayPrompt[visual].phrases[0];
  pair.displayPrompt[visual].phrases.push(phrase);
  assert.throws(inspect,/逐段对应/);
  pair.displayPrompt[visual].phrases.pop();
  phrase.response={};
  assert.throws(inspect,/单行完整描述/);
  assert.equal(canonicalizeXiaotaoV3VideoIntent({...r,requirements:'只改眼神'},{visionEnabled:true}).compiled.timedPerformance,false);
});
test('vision reply still must pass the original H3 structured bilingual validator',()=>{
  const r=input();r.prompt='<Picture 1> 中的女孩睁开眼睛，最后停在 <Picture 2>';
  const prepared=canonicalizeXiaotaoV3VideoIntent(r,{visionEnabled:true});
  const fields=(n,s)=>`integrated_multimodal_description: ${n}\n\noverall_soundscape: ${s}\n\nnon_diegetic_music: N/A`;
  const answer=JSON.stringify({modelPrompt:fields('[Shot 1] 3D CG, the girl shown in <Picture 1> sits with her eyes closed. The camera holds a static shot as she opens her eyes, then closes them again and settles into the pose of <Picture 2>.','A soft breeze moves through the room.'),displayPrompt:fields('[Shot 1] 三维 CG，<Picture 1> 中的女孩闭眼坐着。镜头固定，她睁开眼睛，随后又闭上，落定在 <Picture 2> 的姿态。','微风轻轻吹过房间。')});
  const result=inspectXiaotaoV3VideoReply({intent:r,intentHash:prepared.intentHash,reply:answer});
  assert.equal(result.textOnly,false);assert.equal(result.h3Mode,'first_last');assert.equal(result.durationSeconds,2);
  assert.match(result.displayPrompt,/@首帧/);assert.match(result.displayPrompt,/@尾帧/);
  assert.match(result.modelPrompt,/Picture 1/);assert.match(result.modelPrompt,/Picture 2/);
  assert.throws(()=>inspectXiaotaoV3VideoReply({intent:{...r,images:[{...r.images[0],dataUrl:two},r.images[1]]},intentHash:prepared.intentHash,reply:answer}));
});
test('a draft is not sent back for halves written in each other\'s place, or for emphasis quotes that differ by translation',()=>{
  const r=input();r.prompt='<Picture 1> 中的女孩睁开眼睛，最后停在 <Picture 2>';
  const prepared=canonicalizeXiaotaoV3VideoIntent(r,{visionEnabled:true});
  // The language of each half is the last thing the model reads.
  assert.match(prepared.compiled.userText,/modelPrompt is written entirely in ENGLISH prose[\s\S]*never for emphasis\.$/);
  const fields=(n,s)=>`integrated_multimodal_description: ${n}\n\noverall_soundscape: ${s}\n\nnon_diegetic_music: N/A`;
  const english=fields('[Shot 1] 3D CG, the girl shown in <Picture 1> sits with her eyes closed. The camera holds a static shot as she opens her eyes with a "bouncy" little nod, then closes them again and settles into the pose of <Picture 2>.','A soft breeze moves through the room.');
  const chinese=fields('[Shot 1] 三维 CG，<Picture 1> 中的女孩闭眼坐着。镜头固定，她睁开眼睛，带着“Q弹”的小幅点头，随后又闭上，落定在 <Picture 2> 的姿态。','微风轻轻吹过房间。');
  for(const answer of [{modelPrompt:english,displayPrompt:chinese},{modelPrompt:chinese,displayPrompt:english}]){
    const result=inspectXiaotaoV3VideoReply({intent:r,intentHash:prepared.intentHash,reply:JSON.stringify(answer)});
    assert.match(result.modelPrompt,/The camera holds a static shot/);assert.match(result.displayPrompt,/镜头固定/);
  }
  // Chinese in both halves is still not a usable model prompt.
  assert.throws(()=>inspectXiaotaoV3VideoReply({intent:r,intentHash:prepared.intentHash,reply:JSON.stringify({modelPrompt:chinese,displayPrompt:chinese})}),/英文正文/);
});
