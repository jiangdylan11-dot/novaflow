// Manual check on a machine with the Foart runtime and its image service (minutes on the GPU; not part of the suite):
//   node novaflow-web/tests/e2e/ui-split-v2-node.verify.mjs <image.png> <out dir> [name fragments of layers to 细拆, comma separated]
// Runs the node's own path for the 拆图 panel's two buttons (prompt-assistant.mjs → ui_layer_split_cli.py → ui_split_v2):
// 粗拆 on the screen, then 细拆 on some of the layers it returned.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createPromptAssistant } from '../../worker/src/prompt-assistant.mjs';

const [imageFile, out, wanted = ''] = process.argv.slice(2);
assert.ok(imageFile && out, 'usage: <image.png> <out dir> [layer names]');
const comfyUrl = process.env.FOART_VERIFY_COMFY_URL || 'http://127.0.0.1:8188';
const assistant = createPromptAssistant({ comfyUrls: [comfyUrl], logger: (message, meta) => console.log('[node]', message, JSON.stringify(meta || {})) });
const dataUrl = 'data:image/png;base64,' + (await readFile(imageFile)).toString('base64');
const ask = async (mode, extra) => {
  const started = Date.now();
  const result = await assistant.reverseImagePrompt({ surface: 'ui-design', purpose: 'ui-layer-split', visualSchema: 'nf.ui.layers.v1', mode, images: [{ name: 'ui.png', role: 'source', dataUrl }], ...extra });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.data.visualSchema, 'nf.ui.layers.v1');
  console.log(mode + ': ' + result.data.layers.length + ' layers in ' + Math.round((Date.now() - started) / 1000) + ' s');
  return result.data;
};
const save = async (folder, layers) => {
  await mkdir(folder, { recursive: true });
  for (const [z, layer] of layers.entries()) await writeFile(join(folder, String(z).padStart(2, '0') + '_' + (layer.group || 'root') + '_' + layer.name.replace(/[\\/:*?"<>|]/g, '_') + '.png'), Buffer.from(layer.dataUrl.split(',')[1], 'base64'));
  await writeFile(join(folder, 'layers.json'), JSON.stringify(layers.map(({ dataUrl: _omit, ...rest }) => rest), null, 1));
};
const refused = await assistant.reverseImagePrompt({ surface: 'ui-design', purpose: 'ui-layer-split', visualSchema: 'nf.ui.layers.v1', mode: 'fine-v2', images: [{ name: 'ui.png', role: 'source', dataUrl }], pick: [] });
assert.equal(refused.ok, false, '细拆 without picked layers is refused before any work');
// FOART_VERIFY_REUSE=1 keeps the 粗拆 a previous run saved in <out dir>/coarse, to try other picks without the three minutes
const kept = process.env.FOART_VERIFY_REUSE === '1' ? await readFile(join(out, 'coarse', 'layers.full.json'), 'utf8').then(JSON.parse, () => null) : null;
const coarse = kept || await ask('coarse-v2');
assert.ok(coarse.layers.length >= 5, 'the screen came apart into layers');
await save(join(out, 'coarse'), coarse.layers);
await writeFile(join(out, 'coarse', 'layers.full.json'), JSON.stringify(coarse));
const names = wanted.split(',').map(s => s.trim()).filter(Boolean);
const pick = (names.length ? coarse.layers.filter(layer => names.some(n => layer.name.includes(n))) : ['转轴素材', '界面'].map(group => coarse.layers.find(layer => layer.group === group)).filter(Boolean))
  .map(({ name, group, x, y, dataUrl }) => ({ name, group, x, y, dataUrl }));
assert.ok(pick.length, 'something to 细拆');
console.log('细拆 picks: ' + pick.map(p => p.group + '/' + p.name).join(', '));
const fine = await ask('fine-v2', { pick });
assert.ok(fine.layers.every(layer => Array.isArray(layer.source) && layer.source.every(i => i >= 0 && i < pick.length)), 'every fine layer says which picked layer it came from');
await save(join(out, 'fine'), fine.layers);
console.log('ok → ' + out);
