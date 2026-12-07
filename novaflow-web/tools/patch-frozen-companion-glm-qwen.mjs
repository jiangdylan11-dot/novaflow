// Adds GLM-5.3 Flash and Qwen3.8 Flash to the frozen live companion entry (2.0.566, the one
// `supabase functions download novaflow-companion` returns), matching 619c4dd4 in the source:
// both ids join every hard-coded model allow-list, Qwen stops thinking with reasoning_effort
// 'none', GLM keeps its thinking switch off and gets 4000 extra max_tokens that the credit
// reservation counts too, and GLM's cached rate is 0.03. The default model is not touched.
//
//   node tools/patch-frozen-companion-glm-qwen.mjs <frozen index.ts> <patched index.ts>
//
// Every replacement must hit an exact count, and the input must be the pinned frozen entry,
// so a different entry fails instead of being half-patched.
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

export const FROZEN_INPUT_SHA='92eb5045d77c0feac8f09b72a15b9decbf423844f64b514ccc3217705db2c737';
const GLM='"glm/glm-5.3-flash"',QWEN='"qwen/qwen3.8-flash-next"',NEW=`${GLM}, ${QWEN}`;
const FOUR='"xai/grok-4.7", "openai/gpt-6.1-sol-saver", "deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite"';
const HEADROOM=`({${GLM}:4000})[String(%s||"").trim()]||0`;

export const FROZEN_EDITS=Object.freeze([
  // Thinking switch per model (must run before the flat-rate list edit, same literal).
  {name:'thinking-off',count:1,
    from:'  if (["deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite"].includes(chat.model) && (effort == null || effort === "low" || effort === "none")) chat.thinking = {type:"disabled"};',
    to:`  if (["deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite", ${GLM}].includes(chat.model) && (effort == null || effort === "low" || effort === "none")) chat.thinking = {type:"disabled"};\n  else if (chat.model === ${QWEN} && (effort == null || effort === "low" || effort === "none")) chat.reasoning_effort = "none";`},
  {name:'max-tokens-headroom',count:1,
    from:'  if (Number.isFinite(maxTokens) && maxTokens > 0) chat.max_tokens = Math.min(8192, Math.round(maxTokens));',
    to:`  if (Number.isFinite(maxTokens) && maxTokens > 0) chat.max_tokens = Math.min(8192, Math.round(maxTokens) + (${HEADROOM.replace('%s','chat.model')}));`},
  {name:'reservation-headroom',count:1,
    from:'  const outputBudget = outputTokens == null ? policy2.output_tokens : clampOnlineInt(outputTokens, 0, 1e5, policy2.output_tokens);',
    to:`  const outputBudget = (outputTokens == null ? policy2.output_tokens : clampOnlineInt(outputTokens, 0, 1e5, policy2.output_tokens)) + (${HEADROOM.replace('%s','model')});`},
  {name:'flat-rate-models',count:1,
    from:'var FLAT_RATE_MODELS = Object.freeze(["deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite"]);',
    to:`var FLAT_RATE_MODELS = Object.freeze(["deepseek/deepseek-v4.1-flash", "bytedance/doubao-seed-2.1-lite", ${NEW}]);`},
  {name:'glm-rate',count:1,
    from:'  "glm/glm-5.3-flash": Object.freeze({ input: 0.15, output: 0.5, cached: 0.024 }),',
    to:'  "glm/glm-5.3-flash": Object.freeze({ input: 0.15, output: 0.5, cached: 0.03 }),'},
  {name:'glm-rate-snapshot',count:1,from:'"glm/glm-5.3-flash": "runninghub-peak-2026-11-04"',to:'"glm/glm-5.3-flash": "runninghub-list-2026-12-07"'},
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

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const [input,output]=process.argv.slice(2);
  if(!input||!output)throw Error('usage: patch-frozen-companion-glm-qwen.mjs <frozen index.ts> <patched index.ts>');
  const raw=await readFile(input),sha=createHash('sha256').update(raw).digest('hex');
  if(sha!==FROZEN_INPUT_SHA)throw Error(`frozen entry sha ${sha} is not the pinned ${FROZEN_INPUT_SHA}`);
  const patched=patchFrozenCompanion(raw.toString('utf8'));
  await writeFile(output,patched);
  console.log(JSON.stringify({input:sha,output:createHash('sha256').update(patched).digest('hex'),bytes:Buffer.byteLength(patched)}));
}
