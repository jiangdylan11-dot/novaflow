// 视频抠图 AI抠图 with 光效透明保留 on (user 2026-12-06, 绿胜利 / 蓝胜利 / 红施法):
// - faint specks of screen noise far from the subject came out as a dusting of saturated dots;
// - the pale shine of a jade medallion was greyed as if it were a white veil;
// - the outline away from any light kept a soft fringe beyond the AI mask (光效 off is clean);
// - the dark contact shadow under a hand was taken for the hand's rim, a pale gap between them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createContext, runInContext } from 'node:vm';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LIB = process.env.MATTING_LIB || join(ROOT, 'renderer/ai-sequence-green-screen-matting.js');

function loadMatting() {
  const module = { exports: {} };
  const context = createContext({ module, exports: module.exports, Uint8ClampedArray, Uint8Array, Int32Array, Float32Array, Float64Array, Uint32Array, Map, WeakMap, Set, Math, console, performance, Promise });
  runInContext('(function(module,exports){' + readFileSync(LIB, 'utf8') + '\n})(module,module.exports)', context);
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

const run = (W, H, s, extra = {}) => loadMatting().matte(s.frame, { enabled: true, preserveShadow: true, cleanEdges: true, edgeDecolor: true, subjectMask: { data: s.mask, width: W, height: H }, requireSubjectMask: true, ...extra });

test('faint screen-noise specks far from the subject are dropped, the subject stays', () => {
  const W = 160, H = 160, SCREEN = [2, 238, 54];
  const specks = [[20, 20], [130, 25], [140, 140], [15, 120], [100, 12]];
  const s = scene(W, H, SCREEN, (x, y) => {
    if (x >= 60 && x < 100 && y >= 50 && y < 120) return { rgb: [200, 190, 185], m: 255 };
    if (specks.some(([sx, sy]) => Math.abs(x - sx) <= 1 && Math.abs(y - sy) <= 1)) return { rgb: [3, 236, 58], m: 0 };
  });
  const r = run(W, H, s);
  for (const [sx, sy] of specks) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) assert.equal(r.alpha[(sy + dy) * W + sx + dx], 0, 'speck at ' + sx + ',' + sy);
  assert.equal(r.alpha[80 * W + 80], 255, 'subject kept');
});

test('a jade medallion keeps the green of its pale shine', () => {
  const W = 160, H = 160, SCREEN = [2, 238, 54], JADE = [76, 151, 98], SHINE = [198, 243, 197];
  const s = scene(W, H, SCREEN, (x, y) => {
    const d = Math.hypot(x - 80, y - 80);
    if (d < 16) return { rgb: (x >= 75 && x < 78 && y >= 70 && y < 90) ? SHINE : JADE, m: 255 };
    if (x >= 40 && x < 120 && y >= 40 && y < 130) return { rgb: [210, 200, 196], m: 255 };
  });
  const r = run(W, H, s);
  const i = (80 * W + 76) * 4;
  assert.ok(r.data[i + 1] - Math.max(r.data[i], r.data[i + 2]) >= 30, 'shine stays green: ' + [...r.data.slice(i, i + 4)]);
});

test('the contact shadow under a dark hand meets the hand, no gap between them', () => {
  const W = 200, H = 200, SCREEN = [0, 59, 243], HAND = [80, 60, 70], SHADOW = [10, 13, 49];
  const s = scene(W, H, SCREEN, (x, y) => {
    if (x >= 70 && x < 130 && y >= 40 && y < 110) return { rgb: HAND, m: 255 };
    if (x >= 60 && x < 140 && y >= 110 && y < 116) return { rgb: SHADOW, m: 0 };
    if (x >= 50 && x < 150 && y >= 116 && y < 160) return { rgb: [5, 25, 120], m: 0 };
  });
  const r = run(W, H, s);
  for (let x = 75; x < 125; x += 5) {
    const a = r.alpha[112 * W + x];
    assert.ok(a >= 150, 'contact shadow opaque at x=' + x + ': ' + a);
  }
});

test('a pale rim light on the outline stays pale, not recoloured as the body (绿胜利 arm)', () => {
  const W = 200, H = 200, SCREEN = [0, 60, 240], BODY = [220, 150, 60], RIM = [239, 236, 214];
  const s = scene(W, H, SCREEN, (x, y) => {
    if (x >= 60 && x < 120 && y >= 40 && y < 160) return { rgb: BODY, m: 255 };
    if (x >= 120 && x < 122 && y >= 40 && y < 160) return { rgb: RIM, m: x === 120 ? 240 : 200 };
  });
  const r = run(W, H, s);
  for (let y = 60; y < 140; y += 10) {
    const i = (y * W + 120) * 4;
    assert.ok(r.data[i + 2] >= 180, 'rim keeps its pale light at y=' + y + ': ' + [...r.data.slice(i, i + 4)]);
  }
});

test('a broad pale facet of a jade medallion keeps its green, not only its rim', () => {
  const W = 200, H = 200, SCREEN = [2, 238, 54], JADE = [107, 190, 152], FACET = [173, 232, 183];
  const s = scene(W, H, SCREEN, (x, y) => {
    const d = Math.hypot(x - 100, y - 100);
    if (d < 30) return { rgb: Math.abs(x - 100) < 12 && Math.abs(y - 100) < 12 ? FACET : JADE, m: 255 };
    if (x >= 50 && x < 150 && y >= 50 && y < 170) return { rgb: [210, 200, 196], m: 255 };
  });
  const r = run(W, H, s);
  const i = (100 * W + 100) * 4;
  assert.ok(r.data[i + 1] - Math.max(r.data[i], r.data[i + 2]) >= 35, 'facet centre stays mint: ' + [...r.data.slice(i, i + 4)]);
});

test('the outline inside the mask comes out as 光效 off has it, no see-through pink dots (蓝胜利 hands)', () => {
  const W = 200, H = 200, SCREEN = [2, 238, 54], HAND = [100, 80, 130], BOUNCE = [88, 97, 98];
  const s = scene(W, H, SCREEN, (x, y) => {
    if (x >= 70 && x < 128 && y >= 40 && y < 160) return { rgb: HAND, m: 255 };
    if (x >= 128 && x < 130 && y >= 40 && y < 160) return { rgb: BOUNCE, m: 250 };
  });
  const r = run(W, H, s), off = loadMatting().decolorFrame(s.frame, s.mask, { subjectMask: { data: s.mask, width: W, height: H }, edgeDecolor: true }).data;
  for (let y = 60; y < 140; y += 10) for (const x of [127, 128, 129]) {
    const i = (y * W + x) * 4;
    for (let c = 0; c < 4; c++) assert.ok(Math.abs(r.data[i + c] - off[i + c]) <= 8, 'outline as 光效 off at ' + x + ',' + y + ': ' + [...r.data.slice(i, i + 4)] + ' vs ' + [...off.slice(i, i + 4)]);
  }
});

test('光效 on: the glow round a gem held in the hands has no dark teal blotches (green_win, real frame)', () => {
  // A 240 px crop of green_win frame 19: RGBA then the AI mask. Before the fix 126 pixels outside the
  // mask came out as dark teal glow (opaque, no light in it); the plain glow is light.
  const raw = gunzipSync(readFileSync(join(ROOT, 'tests/e2e/fixtures/green-win-gem-240.rgba-mask.gz')));
  const W = 240, H = 240, data = new Uint8ClampedArray(raw.subarray(0, W * H * 4)), mask = new Uint8ClampedArray(raw.subarray(W * H * 4));
  const r = loadMatting().matte({ width: W, height: H, data }, { enabled: true, preserveShadow: true, cleanEdges: true, edgeDecolor: true, subjectMask: { data: mask, width: W, height: H }, requireSubjectMask: true });
  let blotch = 0;
  for (let p = 0; p < W * H; p++) { const i = p * 4; if (mask[p] < 26 && r.alpha[p] >= 40 && Math.max(r.data[i], r.data[i + 1], r.data[i + 2]) < 150) blotch++; }
  assert.ok(blotch <= 60, blotch + ' dark teal glow pixels round the gem');
});

test('光效 on: the green screen gone cyan round a pale ring is not kept as a teal haze (DivinePower staff, real frame)', () => {
  // A 240x300 crop of DivinePower frame 3 round the staff's ring: RGBA then the AI mask. Before the fix
  // 389 pixels round the ring came out teal (the screen lifted in blue only, no light); now about 270.
  const raw = gunzipSync(readFileSync(join(ROOT, 'tests/e2e/fixtures/divine-power-staff-240x300.rgba-mask.gz')));
  const W = 240, H = 300, data = new Uint8ClampedArray(raw.subarray(0, W * H * 4)), mask = new Uint8ClampedArray(raw.subarray(W * H * 4));
  const r = loadMatting().matte({ width: W, height: H, data }, { enabled: true, preserveShadow: true, cleanEdges: true, edgeDecolor: true, subjectMask: { data: mask, width: W, height: H }, requireSubjectMask: true });
  let teal = 0;
  for (let p = 0; p < W * H; p++) { const i = p * 4; if (mask[p] < 26 && r.alpha[p] > 25 && r.data[i + 2] - r.data[i] > 25 && r.data[i + 1] - r.data[i] > 25) teal++; }
  assert.ok(teal <= 320, teal + ' teal haze pixels round the ring');
});
