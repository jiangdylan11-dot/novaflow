// 视频抠图 AI抠图 (user 2026-12-07): 去底/羽化/修边 and 保留投影 work whether 光效透明保留 is on or off.
// - 光效 on: the sliders tune the subject and its shadow; glow away from the subject is left as it was.
// - 光效 off: the dark shadow on the screen outside the AI mask is added back, black, and can be brushed away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

function loadMatting() {
  const module = { exports: {} };
  const context = createContext({ module, exports: module.exports, Uint8ClampedArray, Uint8Array, Int32Array, Float32Array, Float64Array, Uint32Array, Map, WeakMap, Set, Math, console, performance, Promise });
  runInContext('(function(module,exports){' + read('renderer/ai-sequence-green-screen-matting.js') + '\n})(module,module.exports)', context);
  return module.exports;
}

function scene(W, H, screen, paint) {
  const data = new Uint8ClampedArray(W * H * 4), mask = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const got = paint(x, y) || { rgb: screen, m: 0 };
    data.set([...got.rgb, 255], (y * W + x) * 4); mask[y * W + x] = got.m;
  }
  return { frame: { width: W, height: H, data }, mask };
}

const mix = (a, b, t) => a.map((v, k) => Math.round(v + (b[k] - v) * t));

test('光效 on: the sliders change the subject edge but leave glow away from the subject as it was', () => {
  const W = 200, H = 200, SCREEN = [2, 238, 54], GLOW = [255, 236, 150];
  const s = scene(W, H, SCREEN, (x, y) => {
    if (x >= 80 && x < 120 && y >= 80 && y < 120) return { rgb: [190, 120, 90], m: 255 };
    const d = Math.max(Math.abs(x - 100), Math.abs(y - 100)) - 20;
    if (d > 0 && d < 50) return { rgb: mix(GLOW, SCREEN, d / 50), m: 0 };
  });
  const lib = loadMatting();
  const base = { enabled: true, preserveShadow: true, cleanEdges: true, edgeDecolor: true, subjectMask: { data: s.mask, width: W, height: H }, requireSubjectMask: true };
  const plain = lib.matte(s.frame, base);
  const tuned = lib.matte(s.frame, { ...base, keyTune: { floor: 60, feather: 3, trim: -2 } });
  let glow = 0, changed = 0;
  for (let p = 0; p < W * H; p++) {
    const x = p % W, y = (p / W) | 0, d = Math.max(Math.abs(x - 100), Math.abs(y - 100)) - 20;
    if (d > 14 && d < 40 && plain.alpha[p]) { glow++; assert.equal(tuned.alpha[p], plain.alpha[p], 'glow at ' + x + ',' + y); }
    if (d >= -3 && d <= 3 && tuned.alpha[p] !== plain.alpha[p]) changed++;
  }
  assert.ok(glow > 1000, 'the glow is kept in the first place: ' + glow);
  assert.ok(changed > 0, 'the sliders reach the subject edge');
});

test('光效 off: the shadow outside the AI mask comes back black, and erasing it removes it', () => {
  const W = 200, H = 200, SCREEN = [0, 59, 243], SHADOW = [10, 13, 49];
  const s = scene(W, H, SCREEN, (x, y) => {
    if (x >= 80 && x < 120 && y >= 40 && y < 140) return { rgb: [200, 180, 170], m: 255 };
    if (x >= 60 && x < 140 && y >= 140 && y < 160) return { rgb: SHADOW, m: 0 };
  });
  const lib = loadMatting();
  const alpha = new Uint8ClampedArray(s.mask);
  const got = lib.shadowUnderMask(s.frame, alpha, { subjectMask: { data: s.mask, width: W, height: H } });
  assert.ok(got, 'blue screen found');
  const p = 150 * W + 100;
  assert.ok(got.alpha[p] >= 180 && got.shadow[p] === got.alpha[p], 'shadow added: ' + got.alpha[p]);
  assert.equal(got.alpha[20 * W + 20], 0, 'bare screen stays clear');
  assert.equal(got.alpha[90 * W + 100], 255, 'subject kept');
  const out = lib.decolorFrame(s.frame, got.alpha, { subjectMask: { data: s.mask, width: W, height: H }, edgeDecolor: true, shadow: got.shadow });
  const data = out.data || out;
  assert.deepEqual([...data.slice(p * 4, p * 4 + 3)], [0, 0, 0], 'shadow is black');
  assert.equal(data[p * 4 + 3], got.alpha[p]);
  const erased = new Uint8ClampedArray(got.alpha); erased[p] = 0;
  const out2 = lib.decolorFrame(s.frame, erased, { subjectMask: { data: s.mask, width: W, height: H }, edgeDecolor: true, shadow: got.shadow });
  assert.equal((out2.data || out2)[p * 4 + 3], 0, 'erased shadow stays erased');
  const thinned = new Uint8ClampedArray(got.alpha); for (let q = 0; q < thinned.length; q++) if (got.shadow[q]) thinned[q] >>= 1;
  const out3 = lib.decolorFrame(s.frame, thinned, { subjectMask: { data: s.mask, width: W, height: H }, edgeDecolor: true, shadow: got.shadow });
  const d3 = out3.data || out3;
  assert.deepEqual([...d3.slice(p * 4, p * 4 + 4)], [0, 0, 0, got.alpha[p] >> 1], '修边/羽化 thin the shadow, it stays black');
});

test('光效 off: a faint, grainy shadow tail comes back whole, not in specks (蓝胜利 tail shadow)', () => {
  const W = 240, H = 200, SCREEN = [0, 59, 243];
  let seed = 7; const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const s = scene(W, H, SCREEN, (x, y) => {
    if (x >= 100 && x < 140 && y >= 20 && y < 100) return { rgb: [200, 180, 170], m: 255 };
    const grain = Math.round((rand() - .5) * 24);
    if (x >= 40 && x < 200 && y >= 120 && y < 180) return { rgb: [0, 57, Math.round(243 * .97) + grain], m: 0 };
    return { rgb: [0, 59, 243 + Math.min(0, grain)], m: 0 };
  });
  const got = loadMatting().shadowUnderMask(s.frame, new Uint8ClampedArray(s.mask), { subjectMask: { data: s.mask, width: W, height: H } });
  assert.ok(got, 'shadow found');
  let holes = 0, inside = 0;
  for (let y = 130; y < 170; y++) for (let x = 50; x < 190; x++) { inside++; if (!got.alpha[y * W + x]) holes++; }
  assert.equal(holes, 0, holes + ' of ' + inside + ' tail pixels dropped');
});

test('the bundle shows the sliders with 光效 on and keeps the shadow with it off', () => {
  const bundle = read('renderer/assets/index-BbIa-2NM.js');
  assert.ok(bundle.includes('keyTune:{floor:nfKeyFloor,feather:nfKeyFeather,trim:Be}'), 'sliders reach both ways');
  assert.ok(bundle.includes('(!nfGreenScreen||R===`ai`&&nfCutoutMode!==`key`)&&(0,X.jsxs)(`div`'), 'sliders shown with 光效 on');
  assert.ok(bundle.includes('nfPreserveShadow&&R===`ai`&&!nfGreenScreen&&nfCutoutMode!==`key`&&nfSubjectMask&&(nfShadow=window.NovaFlowGreenScreenMatting?.shadowUnderMask?.(t,b,'), '保留投影 with 光效 off');
  assert.ok(read('renderer/ai-sequence-cutout-pipeline.js').includes('options.prewarm||tuned||'), 'tuned frames are not served from prewarm');
  // 光效透明保留 starts off on every AI抠图 open (user 2026-12-07), not remembered; 色键 still turns it on.
  assert.ok(bundle.includes('[nfGreenScreen,nfSetGreenScreen]=(0,_.useState)(!1)') && !bundle.includes('nf_green_screen_light_preserve'), '光效 default off, not stored');
  assert.ok(bundle.includes('{mode===`key`?nfGreenScreen||nfSetGreenScreen(!0):nfSetGreenScreen(!1);'), 'AI抠图 opens with 光效 off');
});
