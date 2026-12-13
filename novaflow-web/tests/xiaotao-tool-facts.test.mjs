import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

// "怎么把视频压缩小一点？" is answered by the turn reading; it must know Foart's own tools (工具 → MP4 压缩), not only HandBrake.
test('问「怎么做」的回答带着桃子的功能目录', async()=>{
  const agent=await readFile(new URL('../renderer/xiaotao-art-agent.js',import.meta.url),'utf8');
  assert.match(agent,/buildQuestion\(\{[^\n]*facts:\[[^\]]*toolFacts\(\)/);
  const box={};vm.runInNewContext(await readFile(new URL('../renderer/foart-tool-contract.js',import.meta.url),'utf8'),{window:box,globalThis:box});
  const list=box.NovaFlowFoartToolContract.XIAOTAO_SKILL_CATALOGUE;
  assert.ok(list.some(item=>/MP4 压缩/.test(item.description)));
  assert.ok(!list.some(item=>item.id==='core'));
  const reader=await readFile(new URL('../renderer/xiaotao-intent-reader.js',import.meta.url),'utf8');
  assert.match(reader,/String\(facts\)\.slice\(0, 2400\)/);
});
