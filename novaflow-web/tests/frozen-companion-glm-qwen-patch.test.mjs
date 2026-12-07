// The frozen live companion (2.0.568) predates the shared model list, so Qwen goes in by an
// exact-count text patch (GLM was left out). These checks run the patched lines themselves.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FROZEN_EDITS,patchFrozenCompanion,unpatchFrozenCompanion} from '../tools/patch-frozen-companion-glm-qwen.mjs';

const QWEN='qwen/qwen3.8-flash-next',DEEPSEEK='deepseek/deepseek-v4.1-flash',DOUBAO='bytedance/doubao-seed-2.1-lite';
const edit=name=>FROZEN_EDITS.find(item=>item.name===name);
const fixture=()=>FROZEN_EDITS.map(item=>Array(item.count).fill(item.from).join('\n')).join('\n');

test('frozen patch adds Qwen to every allow-list and nothing for GLM', () => {
  const body=patchFrozenCompanion(fixture());
  assert.equal(body.split(`"bytedance/doubao-seed-2.1-lite", "${QWEN}"]`).length-1,14+1,'allow-lists and flat-rate list');
  assert.equal(body.split(`"openai/gpt-6.1-sol-saver", "${QWEN}"]`).length-1,2,'ui-draft and style-vision lists');
  assert.ok(!body.includes('glm/'),'GLM is not offered');
});

test('frozen patch turns Qwen thinking off and leaves the others as they were', () => {
  const lines=edit('thinking-off').to+'\n  else if (["low", "medium", "high", "xhigh"].includes(effort)) chat.reasoning_effort = effort;';
  const convert=new Function('chat','effort',lines+'\nreturn chat;');
  assert.deepEqual(convert({model:QWEN},null),{model:QWEN,reasoning_effort:'none'});
  assert.deepEqual(convert({model:QWEN},'low'),{model:QWEN,reasoning_effort:'none'});
  assert.equal(convert({model:QWEN},'high').reasoning_effort,'high');
  assert.deepEqual(convert({model:DEEPSEEK},null),{model:DEEPSEEK,thinking:{type:'disabled'}});
  assert.deepEqual(convert({model:DOUBAO},'low'),{model:DOUBAO,thinking:{type:'disabled'}});
});

test('frozen patch refuses an entry that does not match exactly', () => {
  assert.throws(()=>patchFrozenCompanion(fixture().replace(edit('thinking-off').from,'')),/thinking-off: expected 1, found 0/);
  assert.throws(()=>patchFrozenCompanion(fixture()+'\n'+edit('flat-rate-models').from),/flat-rate-models: expected 1, found 2/);
});

test('--remove takes Qwen back out of the live entry exactly, and refuses a half-patched one', () => {
  const original=fixture();
  assert.equal(unpatchFrozenCompanion(patchFrozenCompanion(original)),original);
  assert.ok(!unpatchFrozenCompanion(patchFrozenCompanion(original)).includes(QWEN));
  assert.throws(()=>unpatchFrozenCompanion(original),/style-vision-models: expected 1 patched, found 0/);
  assert.throws(()=>unpatchFrozenCompanion(patchFrozenCompanion(original)+`\nconst x=["${QWEN}"];`),/still offered/);
  // The frozen price snapshot already named Qwen before the patch; that line stays and is fine.
  const snapshot=`\nvar SNAPSHOTS = {"${QWEN}": "runninghub-2026-11-04"};`;
  assert.equal(unpatchFrozenCompanion(patchFrozenCompanion(original+snapshot)),original+snapshot);
});
