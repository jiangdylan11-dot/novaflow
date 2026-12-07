// The frozen live companion (2.0.566) predates the shared model list, so GLM / Qwen go in by
// an exact-count text patch. These checks run the patched lines themselves.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FROZEN_EDITS,patchFrozenCompanion} from '../tools/patch-frozen-companion-glm-qwen.mjs';

const GLM='glm/glm-5.3-flash',QWEN='qwen/qwen3.8-flash-next',DEEPSEEK='deepseek/deepseek-v4.1-flash';
const edit=name=>FROZEN_EDITS.find(item=>item.name===name).from;
const fixture=()=>FROZEN_EDITS.map(item=>Array(item.count).fill(item.from).join('\n')).join('\n');

function patchedConverter(){
  const body=patchFrozenCompanion(fixture());
  const pick=from=>body.split('\n').filter(line=>FROZEN_EDITS.find(item=>item.from===from).to.split('\n').includes(line)).join('\n');
  const chatLines=pick(edit('max-tokens-headroom'))+'\n'+pick(edit('thinking-off'))+'\n  else if (["low", "medium", "high", "xhigh"].includes(effort)) chat.reasoning_effort = effort;';
  const convert=new Function('chat','maxTokens','effort',chatLines+'\nreturn chat;');
  const budget=new Function('model','outputTokens','policy2','clampOnlineInt',pick(edit('reservation-headroom'))+'\nreturn outputBudget;');
  return {body,convert,budget};
}

test('frozen patch adds both models to every allow-list and keeps the default', () => {
  const body=patchFrozenCompanion(fixture());
  assert.equal(body.split(`"${GLM}", "${QWEN}"]`).length-1,14+1+1+1,'allow-lists, flat-rate, ui-draft and style-vision lists');
  assert.match(body,/"glm\/glm-5\.3-flash": Object\.freeze\(\{ input: 0\.15, output: 0\.5, cached: 0\.03 \}\)/);
  assert.ok(!body.includes('DEFAULT_'),'the default model is not part of the patch');
});

test('frozen patch turns thinking off per model and gives GLM reserved headroom', () => {
  const {convert,budget}=patchedConverter();
  assert.equal(convert({model:QWEN},3000,null).reasoning_effort,'none');
  assert.equal(convert({model:QWEN},3000,'high').reasoning_effort,'high');
  assert.deepEqual(convert({model:GLM},3000,'low').thinking,{type:'disabled'});
  assert.equal(convert({model:GLM},3000,null).max_tokens,7000);
  assert.equal(convert({model:GLM},6000,null).max_tokens,8192);
  assert.equal(convert({model:DEEPSEEK},3000,null).max_tokens,3000);
  assert.deepEqual(convert({model:DEEPSEEK},3000,null).thinking,{type:'disabled'});
  const policy2={output_tokens:2048},clamp=value=>value;
  assert.equal(budget(GLM,3000,policy2,clamp),7000);
  assert.equal(budget(` ${GLM} `,null,policy2,clamp),6048);
  assert.equal(budget(QWEN,3000,policy2,clamp),3000);
});

test('frozen patch refuses an entry that does not match exactly', () => {
  assert.throws(()=>patchFrozenCompanion(fixture().replace(edit('glm-rate'),'')),/glm-rate: expected 1, found 0/);
  assert.throws(()=>patchFrozenCompanion(fixture()+'\n'+edit('flat-rate-models')),/flat-rate-models: expected 1, found 2/);
});
