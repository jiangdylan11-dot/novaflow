// Adds Qwen3.8 Flash to the frozen live companion entry (2.0.568, the one
// `supabase functions download novaflow-companion` returns), matching the source model list:
// the id joins every hard-coded model allow-list and Qwen stops thinking with reasoning_effort
// 'none' (it ignores thinking:disabled). Its rate is already in the frozen entry. GLM was tried
// and left out (Dylan, 2026-12-07). The server default model is not touched: the default the
// person sees is picked by the web page (DeepSeek); the server fallback stays Grok as in source.
//
//   node tools/patch-frozen-companion-glm-qwen.mjs <frozen index.ts> <patched index.ts>
//   node tools/patch-frozen-companion-glm-qwen.mjs --remove <live index.ts> <unpatched index.ts>
//
// --remove takes Qwen3.8 Flash back out of the live entry (Dylan, 2026-12-08): every edit is
// undone at the same exact count, in reverse order, and no model list or thinking switch may
// still offer Qwen3.8 (its price snapshot line stays, as it was before the patch).
// It does not pin a sha, because the live entry it starts from is whatever release last shipped.
//
// Every replacement must hit an exact count, and the input must be the pinned frozen entry,
// so a different entry fails instead of being half-patched.
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

export const FROZEN_INPUT_SHA='61d71d2aa4ca7dd1bb5024d9a1910c2823ffbf4caa2ed9a1397e8813f9f79a0c';
const QWEN='"qwen/qwen3.8-flash-next"',NEW=QWEN;
const FOUR='"xai/grok-4.7", "openai/gpt-6.1-sol-saver", "deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite"';

export const FROZEN_EDITS=Object.freeze([
  // Thinking switch per model (must run before the flat-rate list edit, same literal).
  {name:'thinking-off',count:1,
    from:'  if (["deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite"].includes(chat.model) && (effort == null || effort === "low" || effort === "none")) chat.thinking = {type:"disabled"};',
    to:`  if (["deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite"].includes(chat.model) && (effort == null || effort === "low" || effort === "none")) chat.thinking = {type:"disabled"};\n  else if (chat.model === ${QWEN} && (effort == null || effort === "low" || effort === "none")) chat.reasoning_effort = "none";`},
  {name:'flat-rate-models',count:1,
    from:'var FLAT_RATE_MODELS = Object.freeze(["deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite"]);',
    to:`var FLAT_RATE_MODELS = Object.freeze(["deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite", ${NEW}]);`},
  {name:'model-allow-lists',count:14,from:`[${FOUR}]`,to:`[${FOUR}, ${NEW}]`},
  {name:'ui-draft-models',count:1,
    from:'["qwen3.5-9b-heretic", "deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite", "xai/grok-4.7", "openai/gpt-6.1-sol-saver"]',
    to:`["qwen3.5-9b-heretic", "deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite", "xai/grok-4.7", "openai/gpt-6.1-sol-saver", ${NEW}]`},
  {name:'style-vision-models',count:1,
    from:'["deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite", "xai/grok-4.7", "openai/gpt-6.1-sol-saver"] : []',
    to:`["deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite", "xai/grok-4.7", "openai/gpt-6.1-sol-saver", ${NEW}] : []`},
]);

export function patchFrozenCompanion(text){
  let out=String(text);
  for(const edit of FROZEN_EDITS){
    const found=out.split(edit.from).length-1;
    if(found!==edit.count)throw Error(`${edit.name}: expected ${edit.count}, found ${found}`);
    out=out.split(edit.from).join(edit.to);
  }
  return out;
}

export function unpatchFrozenCompanion(text){
  let out=String(text);
  for(const edit of [...FROZEN_EDITS].reverse()){
    const found=out.split(edit.to).length-1;
    if(found!==edit.count)throw Error(`${edit.name}: expected ${edit.count} patched, found ${found}`);
    out=out.split(edit.to).join(edit.from);
  }
  // The price snapshot names Qwen3.8 on its own (it was there before the patch); only a model
  // list ending in it or its thinking switch would still offer it.
  if(/"qwen\/qwen3\.8-flash-next"\s*\]|chat\.model === "qwen\/qwen3\.8-flash-next"/.test(out))throw Error('Qwen3.8 Flash is still offered after the reverse edits');
  return out;
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const remove=process.argv.includes('--remove');
  const [input,output]=process.argv.slice(2).filter(arg=>arg!=='--remove');
  if(!input||!output)throw Error('usage: patch-frozen-companion-glm-qwen.mjs [--remove] <input index.ts> <output index.ts>');
  const raw=await readFile(input),sha=createHash('sha256').update(raw).digest('hex');
  if(!remove&&sha!==FROZEN_INPUT_SHA)throw Error(`frozen entry sha ${sha} is not the pinned ${FROZEN_INPUT_SHA}`);
  const patched=remove?unpatchFrozenCompanion(raw.toString('utf8')):patchFrozenCompanion(raw.toString('utf8'));
  await writeFile(output,patched);
  console.log(JSON.stringify({input:sha,output:createHash('sha256').update(patched).digest('hex'),bytes:Buffer.byteLength(patched)}));
}
