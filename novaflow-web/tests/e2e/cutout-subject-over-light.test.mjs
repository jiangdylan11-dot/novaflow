// 视频抠图 光效透明保留 on (Dylan 2026-12-08): he saved 光效 on and 光效 off and stacked off over on
// in 视频编辑, because 光效 on wore holes in the subject in frames with a real light effect. The cut
// now does that per frame: the subject is the 光效 off cut, the light around it stays translucent,
// and only the screen itself inside the mask (a gap, a glass orb) is keyed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const module = { exports: {} };
runInContext('(function(module,exports){' + readFileSync(join(ROOT, 'renderer/ai-sequence-green-screen-matting.js'), 'utf8') + '\n})(module,module.exports)',
  createContext({ module, exports: module.exports, Uint8ClampedArray, Uint8Array, Int32Array, Float32Array, Float64Array, Uint32Array, Map, WeakMap, Math, console, performance, Promise }));
const api = module.exports;

const W = 128, H = 128, SCREEN = [16, 245, 20], BODY = [200, 120, 90], MINT = [170, 228, 120], GLOW = [230, 250, 120];
function clip() {
  const data = new Uint8ClampedArray(W * H * 4), mask = new Uint8ClampedArray(W * H);
  const put = (x, y, rgb) => { const i = (y * W + x) * 4; data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, SCREEN);
  // A strong light effect outside the subject (a trail), so the frame counts as a light frame.
  for (let y = 4; y < 30; y++) for (let x = 4; x < 124; x++) put(x, y, GLOW);
  // The subject: a body with a pale green-leaning part (a penguin's mint belly) and a screen gap
  // the mask took in.
  for (let y = 48; y < 120; y++) for (let x = 32; x < 96; x++) {
    const mint = x >= 44 && x < 60 && y >= 60 && y < 100, gap = x >= 72 && x < 84 && y >= 70 && y < 90;
    put(x, y, gap ? SCREEN : mint ? MINT : BODY); mask[y * W + x] = 255;
  }
  return { frame: { width: W, height: H, data }, mask };
}
const at = (r, x, y) => { const i = (y * W + x) * 4; return [r.data[i], r.data[i + 1], r.data[i + 2], r.alpha[y * W + x]]; };
const cut = (extra = {}) => { const c = clip(); return api.matte(c.frame, { preserveShadow: true, edgeDecolor: true, subjectMask: { data: c.mask, width: W, height: H }, requireSubjectMask: true, ...extra }); };

test('the subject is whole and keeps its own colour in a light frame', () => {
  const r = cut();
  const [rr, g, b, a] = at(r, 52, 80);
  assert.equal(a, 255, 'mint part opaque');
  assert.ok(Math.abs(rr - MINT[0]) <= 4 && Math.abs(g - MINT[1]) <= 4 && Math.abs(b - MINT[2]) <= 4, `mint colour ${[rr, g, b]}`);
  assert.equal(at(r, 40, 110)[3], 255, 'body opaque');
});

test('the screen the mask took in is keyed', () => {
  assert.ok(at(cut(), 78, 80)[3] < 40, 'gap transparent');
});

test('the light outside the subject stays translucent', () => {
  const a = at(cut(), 64, 16)[3];
  assert.ok(a > 0 && a < 255, `glow alpha ${a}`);
});

test('半透明材质 keys screen-tinted glass inside the mask', () => {
  const c = clip(), tint = [70, 215, 40];
  for (let y = 100; y < 112; y++) for (let x = 64; x < 80; x++) { const i = (y * W + x) * 4; c.frame.data[i] = tint[0]; c.frame.data[i + 1] = tint[1]; c.frame.data[i + 2] = tint[2]; }
  const opt = { preserveShadow: true, edgeDecolor: true, subjectMask: { data: c.mask, width: W, height: H }, requireSubjectMask: true };
  const sheer = api.matte({ ...c.frame, data: new Uint8ClampedArray(c.frame.data) }, { ...opt, sheerMaterial: true });
  const plain = api.matte({ ...c.frame, data: new Uint8ClampedArray(c.frame.data) }, opt);
  assert.ok(at(sheer, 72, 106)[3] < 200, `glass see-through with 半透明材质 ${at(sheer, 72, 106)[3]}`);
  assert.equal(at(plain, 72, 106)[3], 255, 'a green part of the subject stays solid without it');
});

test('lightOnly keeps the plain 光效 on matte (特效 sets)', () => {
  const r = cut({ lightOnly: true }), merged = cut();
  assert.ok(at(r, 52, 80)[3] <= at(merged, 52, 80)[3]);
});

test('a scaled preview frame with the full-size mask still gets the subject cut', () => {
  const c = clip(), w = W / 2, h = H / 2, small = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) small[(y * w + x) * 4 + k] = c.frame.data[((y * 2) * W + x * 2) * 4 + k];
  const r = api.matte({ width: w, height: h, data: small }, { preserveShadow: true, edgeDecolor: true, subjectMask: { data: c.mask, width: W, height: H }, requireSubjectMask: true });
  const i = (40 * w + 26) * 4;
  assert.equal(r.alpha[40 * w + 26], 255, 'mint part opaque in the preview');
  assert.ok(Math.abs(r.data[i + 1] - MINT[1]) <= 4, `mint colour ${[r.data[i], r.data[i + 1], r.data[i + 2]]}`);
});

test('a subject the mask holds a little under full is solid, not see-through', () => {
  const c = clip(); const soft = c.mask.map(v => Math.round(v * .8));
  const r = api.matte(c.frame, { preserveShadow: true, edgeDecolor: true, subjectMask: { data: soft, width: W, height: H }, requireSubjectMask: true });
  assert.equal(at(r, 52, 80)[3], 255, 'mint part solid');
  assert.equal(at(r, 40, 110)[3], 255, 'body solid');
  assert.ok(at(r, 78, 80)[3] < 40, 'the screen gap is still keyed');
});
