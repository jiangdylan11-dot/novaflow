// One list of 小桃 online brains: every server allowlist, the browser copies
// and the material route accept exactly these ids, and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {XIAOTAO_ONLINE_MODEL_IDS,XIAOTAO_FLAT_RATE_MODEL_IDS,xiaotaoOnlineModel} from '../packages/shared/src/xiaotao-online-models.mjs';
import {responsesToChatCompletions} from '../packages/shared/src/runninghub-llm.mjs';
import {hasXiaotaoModelRate,xiaotaoModelRatePolicy} from '../packages/shared/src/xiaotao-model-rates.mjs';
import {companionPricingPolicy} from '../packages/shared/src/companion-pricing.mjs';

const root=new URL('../',import.meta.url);
const QWEN='qwen/qwen3.8-flash-next',GLM='glm/glm-5.3-flash',DEEPSEEK='deepseek/deepseek-v4.1-flash-1214',DOUBAO='bytedance/doubao-seed-2.1-lite';

test('online brains are DeepSeek, Doubao, Grok and GPT; Qwen3.8 Flash and GLM are not offered (Dylan, 2026-12-08)', () => {
  assert.deepEqual([...XIAOTAO_ONLINE_MODEL_IDS].sort(),[DEEPSEEK,DOUBAO,'openai/gpt-6.2-sol-saver','xai/grok-4.7'].sort());
  assert.deepEqual([...XIAOTAO_FLAT_RATE_MODEL_IDS].sort(),[DEEPSEEK,DOUBAO].sort());
  for(const id of XIAOTAO_FLAT_RATE_MODEL_IDS)assert.equal(hasXiaotaoModelRate(id),true,id);
  const policy=xiaotaoModelRatePolicy();
  for(const id of XIAOTAO_FLAT_RATE_MODEL_IDS)assert.ok(policy[id].input>0&&policy[id].output>0&&policy[id].cached>=0,id);
  assert.equal(xiaotaoOnlineModel(GLM),null);
  assert.equal(xiaotaoOnlineModel(QWEN),null);
});

test('no source keeps its own hand-written online model list', () => {
  const files=execFileSync('git',['ls-files','packages/shared/src','renderer','supabase/functions/novaflow-companion'],{cwd:root,encoding:'utf8'}).split('\n')
    .filter(name=>/\.(mjs|js|ts)$/.test(name)&&!name.includes('backend-legacy-')&&name!=='packages/shared/src/xiaotao-online-models.mjs');
  for(const name of files){
    const source=readFileSync(new URL(name,root),'utf8').replace(/\/\/ BEGIN GENERATED xiaotao-online-models[\s\S]*?\/\/ END GENERATED xiaotao-online-models/g,'');
    assert.doesNotMatch(source,/\[\s*'xai\/grok-4\.7'\s*,\s*'openai\/gpt-6\.2-sol-saver'\s*,\s*'deepseek/,name);
    assert.doesNotMatch(source,/GLM 已移除|RETIRED_GLM/,name);
  }
});

test('browser copies are generated from the shared list and in sync', () => {
  execFileSync(process.execPath,['tools/sync-xiaotao-online-models.mjs','--check'],{cwd:root});
  const context={};context.window=context;
  runInNewContext(readFileSync(new URL('renderer/feature-credit-prices.js',root),'utf8'),context);
  const source=readFileSync(new URL('renderer/xiaotao-art-agent.js',root),'utf8');
  for(const id of XIAOTAO_ONLINE_MODEL_IDS)assert.ok(source.includes(JSON.stringify(id)),id);
});

test('cloud material recognition accepts every online brain', () => {
  const {AIFX_MATERIAL_MODELS}=createRequire(import.meta.url)('../admin/admin-server/aifx-material.js');
  assert.deepEqual([...AIFX_MATERIAL_MODELS].sort(),[...XIAOTAO_ONLINE_MODEL_IDS].sort());
});

test('DeepSeek and Doubao turn thinking off for ordinary calls; Grok sends no thinking switch', () => {
  const body={input:[{role:'user',content:[{type:'input_text',text:'hi'}]}]};
  assert.deepEqual(responsesToChatCompletions(body,DEEPSEEK).thinking,{type:'disabled'});
  assert.deepEqual(responsesToChatCompletions(body,DOUBAO).thinking,{type:'disabled'});
  assert.equal(responsesToChatCompletions({...body,max_output_tokens:3000},DEEPSEEK).max_tokens,3000);
  const grok=responsesToChatCompletions(body,'xai/grok-4.7');
  assert.equal(grok.thinking,undefined);assert.equal(grok.enable_thinking,undefined);
  assert.equal(Object.isFrozen(xiaotaoOnlineModel(DEEPSEEK).thinkingOff),true);
});

test('Qwen3.8 Flash is not offered even when the server config still grants it', async () => {
  const base={apiKey:'fixture',model:'xai/grok-4.7',pricingSnapshotReady:true,configRevision:'1'};
  const granted=await companionPricingPolicy({...base,operationTextChatV3:true,creditConfig:{xiaotao_online:{enabled_models:[QWEN,GLM]}}});
  const available=id=>granted.models.find(row=>row.id===id)?.available;
  assert.equal(available(QWEN),undefined);assert.equal(available(GLM),undefined);
});
