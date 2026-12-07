// 视频抠图 AI抠图 半透明材质 with 光效透明保留 off (2026-12-07): it used to do nothing there (the
// switch only reached the chroma matte), so DivinePower's sheer skirt kept the green screen behind
// it. Now a pixel inside the cut that leans to the screen is sheer: see-through by how much screen
// is in it, with the screen taken out of its colour.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = rel => readFileSync(join(ROOT, rel), 'utf8');

function loadMatting() {
  const module = { exports: {} };
  const context = createContext({ module, exports: module.exports, Uint8ClampedArray, Uint8Array, Int32Array, Float32Array, Float64Array, Uint32Array, Map, WeakMap, Set, Math, console, performance, Promise });
  runInContext('(function(module,exports){' + read('renderer/ai-sequence-green-screen-matting.js') + '\n})(module,module.exports)', context);
  return module.exports;
}

const W = 96, H = 96, SCREEN = [20, 200, 40], CLOTH = [235, 230, 240], SKIN = [230, 170, 140], GOLD = [214, 168, 60], JADE = [30, 170, 70], FUR = [229, 208, 169];
function frame() {
  const data = new Uint8ClampedArray(W * H * 4), mask = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let rgb = SCREEN;
    if (x >= 20 && x < 76 && y >= 16 && y < 80) {
      mask[y * W + x] = 255;
      // Left half skin, right half a sheer cloth: half cloth, half the screen behind it.
      // A jade medallion in the skin (the subject's own green) and a strip of warm fur.
      if (x >= 22 && x < 33 && y >= 50 && y < 76) { data.set([...JADE, 255], (y * W + x) * 4); continue; }
      if (x >= 34 && x < 48 && y >= 70) { data.set([...FUR, 255], (y * W + x) * 4); continue; }
      rgb = x < 34 ? SKIN : x < 48 ? GOLD : CLOTH.map((c, k) => Math.round(c * .5 + SCREEN[k] * .5));
    }
    data.set([...rgb, 255], (y * W + x) * 4);
  }
  return { frame: { width: W, height: H, data }, mask };
}

test('半透明材质 with 光效 off: the sheer cloth lets the background through, the skin stays solid', () => {
  const api = loadMatting(), { frame: f, mask } = frame(), opts = { subjectMask: { data: mask, width: W, height: H }, edgeDecolor: true };
  const plain = api.decolorFrame(f, new Uint8ClampedArray(mask), opts);
  const sheer = api.decolorFrame(f, new Uint8ClampedArray(mask), { ...opts, sheerMaterial: true });
  const at = (img, x, y) => Array.from(img.data.slice((y * W + x) * 4, (y * W + x) * 4 + 4));
  assert.equal(at(plain, 62, 48)[3], 255, 'off: the cloth is opaque, screen and all');
  const cloth = at(sheer, 62, 48);
  assert.ok(cloth[3] > 100 && cloth[3] < 160, 'on: the cloth is about half see-through: ' + cloth);
  assert.ok(cloth[1] <= Math.max(cloth[0], cloth[2]), 'no green left in the cloth: ' + cloth);
  assert.ok(Math.min(cloth[0], cloth[1], cloth[2]) > 190, 'the cloth is pale again: ' + cloth);
  assert.deepEqual(at(sheer, 26, 48), [...SKIN, 255], 'skin unchanged');
  assert.deepEqual(at(sheer, 40, 48), [...GOLD, 255], 'gold unchanged (green above blue, but not the top channel)');
  assert.deepEqual(at(sheer, 28, 64), at(plain, 28, 64), 'the subject\'s own green comes out as with the switch off');
  assert.equal(at(sheer, 28, 64)[3], 255, 'and solid');
  // 修复 over the cloth brings it back whole: the pass leaves brushed pixels alone.
  const restore = new Float32Array(W * H); restore[48 * W + 62] = 1;
  const fixed = api.decolorFrame(f, new Uint8ClampedArray(mask), { ...opts, sheerMaterial: true, brushRestore: restore });
  assert.deepEqual(at(fixed, 62, 48), at(plain, 62, 48).map((v, k) => k < 3 ? f.data[(48 * W + 62) * 4 + k] : v), '修复 wins over 半透明材质');
  assert.deepEqual(at(sheer, 40, 74), [...FUR, 255], 'warm fur (red on top, green above blue) unchanged');
});

test('the bundle hands 半透明材质 to the 光效-off colour pass', () => {
  const bundle = read('renderer/assets/index-BbIa-2NM.js');
  assert.ok(bundle.includes('decolorFrame(t,b,{subjectMask:nfSubjectMask,edgeDecolor:nfEdgeDecolor,sheerMaterial:nfSheer,'));
  assert.ok(bundle.includes('(nfEdgeDecolor&&nfSubjectMask||nfSheer&&nfSubjectMask||nfDec||nfRes||nfShadow)&&window.NovaFlowGr'));
});
