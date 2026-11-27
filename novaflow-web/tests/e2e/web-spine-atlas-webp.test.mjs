// SPINE 图集转换 in the browser.
//
// 工具 → SPINE 图集转换 calls electronAPI.convertSpineAtlasWebp with the atlas
// text and the PNG pages, and shows what comes back. The desktop answers it
// with sharp and ffmpeg; the Web answer lives in novaflow-web-capabilities.js
// and runs the vendored libwebp (vendor/webp). This drives that answer the way
// the panel does and holds it to the desktop's contract: the same result
// shape, the same atlas rewriting, alpha within one level after a lossy page,
// a black margin after a PMA page.
//
// The WebAssembly codec is the real one, loaded from vendor/webp as the page
// loads it; only the JPG encoder (a canvas in the browser) is a stub that
// records what it was handed.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import { createContext, runInContext } from 'node:vm';

const source = await readFile(new URL('../../renderer/novaflow-web-capabilities.js', import.meta.url), 'utf8');
const vendor = new URL('../../renderer/vendor/webp/', import.meta.url);
const encoder = await (await import(new URL('webp_enc.js', vendor))).default({ noInitialRun: true, wasmBinary: await readFile(new URL('webp_enc.wasm', vendor)) });
const decoder = await (await import(new URL('webp_dec.js', vendor))).default({ noInitialRun: true, wasmBinary: await readFile(new URL('webp_dec.wasm', vendor)) });

let checks = 0;
const equal = (a, b, what) => { assert.deepEqual(a, b, what); checks += 1; };
const ok = (value, what) => { assert.ok(value, what); checks += 1; };

// The page's typed arrays come from the vm realm; the codec's embind checks
// `instanceof Uint8Array` against this realm's, so hand it copies made here.
const jpegCalls = [];
const codec = {
  encode: async (rgba, width, height, options) => {
    const out = encoder.encode(Uint8Array.from(rgba), width, height, options);
    if (!out) throw new Error('encode failed');
    return new Uint8Array(out);
  },
  decode: async (bytes) => {
    const image = decoder.decode(Uint8Array.from(bytes));
    if (!image) throw new Error('decode failed');
    return { width: image.width, height: image.height, data: new Uint8Array(image.data) };
  },
  encodeJpeg: async (rgb, width, height, quality) => {
    jpegCalls.push({ rgb: Uint8Array.from(rgb), width, height, quality });
    return Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0x00, 0xff, 0xd9);
  }
};
const decodeWebp = (bytes) => codec.decode(bytes);

function boot(webpCodec = codec) {
  const sandbox = {
    console, atob, Blob, Response, CompressionStream, DecompressionStream, URL,
    electronAPI: {}, NovaFlowWebWebpCodec: webpCodec
  };
  sandbox.window = sandbox;
  runInContext(source, createContext(sandbox));
  return sandbox.electronAPI;
}

// ---------------------------------------------------------------- fixtures
const CRC = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(bytes) {
  let c = -1;
  for (const byte of bytes) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** A PNG with every scanline stored unfiltered. */
function makePng({ width, height, bitDepth = 8, colorType = 6, raw, extra = [] }) {
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  const stride = Math.ceil((width * channels * bitDepth) / 8);
  const filtered = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    filtered[y * (stride + 1)] = 0;
    Buffer.from(raw.subarray(y * stride, (y + 1) * stride)).copy(filtered, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...extra.map(([type, data]) => chunk(type, data)),
    chunk('IDAT', deflateSync(filtered, { level: 6 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/**
 * A straight-alpha page the way a packer with bleed writes it: an opaque
 * coloured disc, a soft edge, and colour left under the transparent margin.
 */
function straightPage(size) {
  const raw = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot(x - c, y - c) / (size / 2);
      const o = (y * size + x) * 4;
      raw[o] = 220; raw[o + 1] = 60 + ((x * 7) % 90); raw[o + 2] = 30 + ((y * 5) % 60);
      raw[o + 3] = d < 0.55 ? 255 : d < 0.8 ? Math.round(255 * (0.8 - d) / 0.25) : 0;
    }
  }
  return raw;
}
function premultiply(raw) {
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 4) {
    const a = raw[i + 3];
    out[i] = Math.round((raw[i] * a) / 255);
    out[i + 1] = Math.round((raw[i + 1] * a) / 255);
    out[i + 2] = Math.round((raw[i + 2] * a) / 255);
    out[i + 3] = a;
  }
  return out;
}

const MODERN_ATLAS = '\nfx.png\nsize: 32,32\nfilter: Linear,Linear\npma: true\nregion\n  bounds: 0,0,32,32\n';
const MODERN_ATLAS_UNMARKED = '\nfx.png\nsize: 32,32\nfilter: Linear,Linear\nregion\n  bounds: 0,0,32,32\n';
const LEGACY_ATLAS = '\nfx.png\nsize: 32, 32\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\nregion\n  rotate: false\n  xy: 0, 0\n  size: 32, 32\n  orig: 32, 32\n  offset: 0, 0\n  index: -1\n';

const SIZE = 32;
const straightRaw = straightPage(SIZE);
const pmaRaw = premultiply(straightRaw);
const straightPng = makePng({ width: SIZE, height: SIZE, raw: straightRaw });
const pmaPng = makePng({ width: SIZE, height: SIZE, raw: pmaRaw });

const api = boot();
ok(typeof api.convertSpineAtlasWebp === 'function', 'the Web build answers convertSpineAtlasWebp');

const convert = (payload) => api.convertSpineAtlasWebp(payload);
const image = (png, extra) => ({ fileName: 'fx.png', bytes: Array.from(png), outputFormat: 'webp', alphaMode: 'pma', ...extra });
const isWebp = (bytes) => bytes.length > 12 && Buffer.from(bytes.subarray(0, 4)).toString('latin1') === 'RIFF' && Buffer.from(bytes.subarray(8, 12)).toString('latin1') === 'WEBP';

// ------------------------------------------------ a straight page, lossy
{
  const result = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(straightPng, { alphaMode: 'straight' })], options: { preset: 'compact' } });
  equal(result.ok, true, 'a straight page converts: ' + result.error);
  equal(result.images.length, 1, 'one page out');
  const page = result.images[0];
  equal([page.sourceName, page.fileName, page.format], ['fx.png', 'fx.webp', 'webp'], 'named like the desktop would');
  equal([page.encoding, page.quality], ['spine', 80], 'the panel\'s fixed setting is Q80');
  ok(page.alphaQuality === 80 || page.alphaQuality === 100, 'alpha is 96 levels, or exact when that moved a sample too far');
  equal([page.alphaVerified, page.rgbaVerified, page.sourceAlphaMode, page.pma], [true, false, 'straight', false], 'alpha was read back and checked');
  ok(isWebp(page.bytes), 'the bytes are a WebP container');
  equal(page.size, page.bytes.length, 'size is the byte count');
  equal([page.width, page.height], [SIZE, SIZE], 'dimensions reported');
  const back = await decodeWebp(page.bytes);
  let alphaMismatch = 0;
  for (let i = 3; i < straightRaw.length; i += 4) if (Math.abs(back.data[i] - straightRaw[i]) > 1) alphaMismatch += 1;
  equal(alphaMismatch, 0, 'every alpha sample of the lossy page is within one level');
  equal(result.atlases.length, 1, 'one atlas out');
  equal(result.atlases[0].fileName, 'fx.atlas', 'the atlas keeps its name');
  ok(result.atlases[0].text.includes('\nfx.webp\n'), 'the page line names the WebP');
  ok(!result.atlases[0].text.includes('fx.png'), 'and no longer the PNG');
  ok(result.atlases[0].text.includes('pma: false'), 'a page declared straight has its pma flag rewritten to false');
  equal(result.atlas, result.atlases[0], 'result.atlas is the first atlas, as on the desktop');
  // Objects cross the vm realm boundary with their own prototypes; compare the data.
  equal(JSON.parse(JSON.stringify(result.atlases[0].replacements)), [{ oldName: 'fx.png', nextName: 'fx.webp' }], 'the replacement is reported');

  const clarity = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(straightPng, { alphaMode: 'straight' })], options: { preset: 'clarity' } });
  const small = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(straightPng, { alphaMode: 'straight' })], options: { preset: 'small' } });
  equal([clarity.images[0].quality, small.images[0].quality], [95, 70], '画质优先 is Q95, 更小体积 is Q70');
  ok(small.images[0].size <= clarity.images[0].size, '更小体积 is not larger than 画质优先');
}

// ------------------------------------------------ a PMA page, lossy with exact
{
  const result = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(pmaPng)], options: { preset: 'compact' } });
  equal(result.ok, true, 'a PMA page converts: ' + result.error);
  const page = result.images[0];
  equal([page.encoding, page.quality, page.rgbaVerified, page.alphaVerified, page.transparentRgbVerified, page.pma, page.sourceAlphaMode], ['pma-compatible', 80, false, true, true, true, 'pma'], 'a PMA page is written lossy at Q80 and its margin verified');
  const back = await decodeWebp(page.bytes);
  let alphaMismatch = 0;
  let spill = 0;
  for (let i = 0; i < pmaRaw.length; i += 4) {
    if (Math.abs(back.data[i + 3] - pmaRaw[i + 3]) > 1) alphaMismatch += 1;
    if (pmaRaw[i + 3] === 0) spill = Math.max(spill, back.data[i], back.data[i + 1], back.data[i + 2]);
  }
  equal(alphaMismatch, 0, 'every alpha sample of the PMA page is within one level');
  ok(spill <= 48, 'no transparent pixel rises more than 48 above black (got ' + spill + ')');
  ok(result.atlases[0].text.includes('pma: true'), 'the atlas keeps pma: true');
  ok(!result.warnings.some((w) => /无损/.test(w)), 'and nothing warns about lossless: ' + JSON.stringify(result.warnings));

  const lossless = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(pmaPng)], options: { lossless: true } });
  equal(lossless.images[0].encoding, 'pma-lossless', 'options.lossless still keeps a PMA page exact');
  equal(Buffer.compare(Buffer.from((await decodeWebp(lossless.images[0].bytes)).data), Buffer.from(pmaRaw)), 0, 'every RGBA byte survives the lossless page');
  ok(page.size < lossless.images[0].size, 'the lossy PMA page is smaller than the lossless one');

  // A page declared PMA but carrying colour above its alpha still goes lossy, with a warning.
  const over = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(straightPng)], options: { preset: 'compact' } });
  equal(over.ok, true, 'a mis-declared page still converts');
  ok(over.warnings.some((w) => /超出 Alpha/.test(w)), 'with a warning about colour above alpha: ' + JSON.stringify(over.warnings));
  equal([over.images[0].encoding, over.images[0].quality], ['pma-compatible', 80], 'and is never written lossless');
}

// ------------------------------------------------ the PMA ladder
{
  // A codec whose lossy output lifts one transparent pixel by (135 - quality):
  // Q80 (55) and Q85 (50) are over the limit, Q90 (45) is the first under it.
  const spilling = {
    ...codec,
    encode: async (rgba, width, height, options) => {
      if (options.lossless) return codec.encode(rgba, width, height, options);
      const out = await codec.encode(rgba, width, height, options);
      return Uint8Array.from([...out, 0xee, options.quality]); // tag, read back by decode below
    },
    decode: async (bytes) => {
      const tagged = bytes[bytes.length - 2] === 0xee;
      const image = await codec.decode(tagged ? bytes.subarray(0, bytes.length - 2) : bytes);
      if (tagged) for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3] === 0) { image.data[i] = 135 - bytes[bytes.length - 1]; break; }
      return image;
    }
  };
  const api = boot(spilling);
  const climbed = await api.convertSpineAtlasWebp({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(pmaPng)], options: { preset: 'compact' } });
  equal(climbed.ok, true, 'the ladder converts: ' + climbed.error);
  equal([climbed.images[0].encoding, climbed.images[0].quality, climbed.images[0].transparentRgbVerified], ['pma-compatible', 90, true], 'Q80 and Q85 spill past 48, Q90 (spill 45) ships');
  ok(climbed.warnings.some((w) => /Q80.*Q90/.test(w)), 'and the warning names both: ' + JSON.stringify(climbed.warnings));

  // Nothing passes: the cleanest attempt ships, never lossless.
  const hopeless = { ...spilling, decode: async (bytes) => { const image = await spilling.decode(bytes); if (bytes[bytes.length - 2] === 0xee) for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3] === 0) { image.data[i] = 200 - bytes[bytes.length - 1]; break; } return image; } };
  const kept = await boot(hopeless).convertSpineAtlasWebp({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(pmaPng)], options: { preset: 'compact' } });
  // Spill here is 200 - quality: 120 / 115 / 110 / 105. Q90 is within 6 levels of the lowest, Q85 is not.
  equal([kept.images[0].encoding, kept.images[0].quality, kept.images[0].transparentRgbVerified], ['pma-compatible', 90, false], 'all four spill; the cheapest rung within 6 levels of the lowest ships and says the margin is unverified');
  ok(kept.warnings.some((w) => /均超过 48（最低 105 级）.*已取 Q90（110 级）/.test(w)), 'with a warning: ' + JSON.stringify(kept.warnings));

  // A glow page: the peak does not follow quality at all (灵猴 icon_blue_x3: 58 / 59 / 55). Climbing buys nothing, Q80 ships.
  const flat = { ...spilling, decode: async (bytes) => { const image = await spilling.decode(bytes); if (bytes[bytes.length - 2] === 0xee) for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3] === 0) { image.data[i] = 55 + (bytes[bytes.length - 1] === 95 ? 0 : 3); break; } return image; } };
  const glow = await boot(flat).convertSpineAtlasWebp({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(pmaPng)], options: { preset: 'compact' } });
  equal([glow.images[0].quality, glow.images[0].transparentRgbVerified], [80, false], 'a peak that stays put from Q80 to Q95 ships at Q80, not Q95');
  ok(glow.warnings.some((w) => /升档没有明显改善，已取 Q80/.test(w)), 'and says why: ' + JSON.stringify(glow.warnings));

  // A codec whose reduced alpha lands two levels off: the page is encoded again with alpha exact.
  const drifting = { ...codec, decode: async (bytes) => { const image = await codec.decode(bytes.subarray(0, bytes.length - 1)); if (bytes[bytes.length - 1] === 80) for (let i = 3; i < image.data.length; i += 4) if (image.data[i] > 2 && image.data[i] < 250) { image.data[i] -= 2; break; } return image; },
    encode: async (rgba, width, height, options) => Uint8Array.from([...(await codec.encode(rgba, width, height, options)), options.lossless ? 100 : options.alpha_quality]) };
  const exact = await boot(drifting).convertSpineAtlasWebp({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(pmaPng)], options: { preset: 'compact' } });
  equal([exact.ok, exact.images[0].alphaQuality, exact.images[0].alphaVerified], [true, 100, true], 'alpha that drifts past one level falls back to exact alpha: ' + exact.error);
}

// ------------------------------------------------ 压缩强度: fewer alpha levels, colour untouched
{
  // A bigger page with a long soft edge, so the alpha plane has many levels to give up.
  const BIG = 96;
  const bigPma = premultiply(straightPage(BIG));
  const bigPng = makePng({ width: BIG, height: BIG, raw: bigPma });
  const bigAtlas = MODERN_ATLAS.replace('size: 32,32', `size: ${BIG},${BIG}`);
  const run = (strength, alphaMode = 'pma', png = bigPng) => convert({ atlases: [{ fileName: 'fx.atlas', text: bigAtlas }], images: [image(png, { alphaMode })], options: { preset: 'compact', strength } });
  const none = await run(0);
  const def = await run(80);
  const max = await run(100);
  const absent = await convert({ atlases: [{ fileName: 'fx.atlas', text: bigAtlas }], images: [image(bigPng)], options: { preset: 'compact' } });
  equal([def.images[0].alphaQuality, max.images[0].alphaQuality], [72, 70], 'strength 80 / 100 is alpha_quality 72 / 70');
  // 0 is the old setting: 96 levels within one level, else exact alpha (this soft edge drifts two).
  ok([80, 100].includes(none.images[0].alphaQuality) && absent.images[0].alphaQuality === none.images[0].alphaQuality, 'strength 0, and no strength, keep the old alpha setting');
  equal([def.images[0].quality, max.images[0].quality, def.images[0].encoding], [none.images[0].quality, none.images[0].quality, 'pma-compatible'], 'colour quality does not follow the slider');
  ok(def.images[0].size <= none.images[0].size && max.images[0].size <= def.images[0].size, `stronger is not larger (${none.images[0].size} / ${def.images[0].size} / ${max.images[0].size})`);
  const backs = await Promise.all([none, def, max].map((result) => decodeWebp(result.images[0].bytes)));
  for (const [index, back] of backs.entries()) {
    let spill = 0;
    let lit = 0;
    let drift = 0;
    let below = 0;
    for (let i = 0; i < bigPma.length; i += 4) {
      if (bigPma[i + 3] === 0) { spill = Math.max(spill, back.data[i], back.data[i + 1], back.data[i + 2]); if (back.data[i + 3]) lit += 1; }
      drift = Math.max(drift, Math.abs(back.data[i + 3] - bigPma[i + 3]));
      if (back.data[i + 3] < bigPma[i + 3]) below += 1;
    }
    ok(spill <= 48 && lit === 0, `strength ${[0, 80, 100][index]}: the margin stays black and transparent (spill ${spill}, lit ${lit})`);
    ok(drift <= [none.images[0].alphaQuality === 100 ? 0 : 1, 9, 17][index], `strength ${[0, 80, 100][index]}: alpha within one level step (drift ${drift})`);
    // Coarser alpha is rounded up: no sample more transparent than the source, so no colour above its alpha (no glow).
    if (index > 0) equal(below, 0, `strength ${[0, 80, 100][index]}: alpha never drops under the source`);
  }
  const straight = await run(80, 'straight', makePng({ width: BIG, height: BIG, raw: straightPage(BIG) }));
  equal([straight.ok, straight.images[0].encoding, straight.images[0].alphaQuality], [true, 'spine', 72], 'a straight page takes the same alpha step: ' + straight.error);

  // 中止: asked before the first page, nothing is encoded.
  let encodes = 0;
  const counting = { ...codec, encode: async (...args) => { encodes += 1; return codec.encode(...args); } };
  const stopped = await boot(counting).convertSpineAtlasWebp({ atlases: [{ fileName: 'fx.atlas', text: bigAtlas }], images: [image(bigPng)], options: { preset: 'compact', strength: 80 }, shouldStop: () => true });
  equal([stopped.ok, stopped.stopped, encodes], [false, true, 0], '中止 stops before the next encode');
  const progress = [];
  await convert({ atlases: [{ fileName: 'fx.atlas', text: bigAtlas }], images: [image(bigPng)], options: { preset: 'compact' }, onProgress: (step) => progress.push(`${step.index + 1}/${step.total} ${step.name}`) });
  equal(progress, ['1/1 fx.png'], 'progress names each page');

  // An earlier result dragged back in (atlas + .webp): only the alpha plane is rebuilt.
  const webpAtlas = none.atlases[0].text;
  ok(webpAtlas.includes('\nfx.webp\n'), 'the first pass names fx.webp');
  const earlier = none.images[0].bytes;
  const again = (strength, bytes = earlier) => convert({ atlases: [{ fileName: 'fx.atlas', text: webpAtlas }], images: [{ fileName: 'fx.webp', bytes: Array.from(bytes), outputFormat: 'jpg', alphaMode: 'pma' }], options: { preset: 'compact', strength } });
  const re = await again(100);
  equal([re.ok, re.images.length, re.images[0].fileName, re.images[0].format], [true, 1, 'fx.webp', 'webp'], 'a WebP page converts again and stays fx.webp (JPG is not offered for it): ' + re.error);
  ok(['webp-alpha', 'webp-kept'].includes(re.images[0].encoding), 'alpha rebuilt, or the file kept: ' + re.images[0].encoding);
  equal(re.atlases[0].text, webpAtlas, 'the atlas text is unchanged (same page name, pma untouched)');
  ok(re.images[0].size <= earlier.length, 'never larger than what came in');
  const was = await decodeWebp(earlier);
  const now = await decodeWebp(re.images[0].bytes);
  let rgbMoved = 0;
  let thinner = 0;
  for (let i = 0; i < was.data.length; i += 4) {
    if (was.data[i] !== now.data[i] || was.data[i + 1] !== now.data[i + 1] || was.data[i + 2] !== now.data[i + 2]) rgbMoved += 1;
    if (now.data[i + 3] < was.data[i + 3]) thinner += 1;
  }
  equal([rgbMoved, thinner], [0, 0], 'colour is byte-identical and no pixel got more transparent');
  if (re.images[0].encoding === 'webp-alpha') ok(re.images[0].size < earlier.length && re.images[0].alphaQuality === 70, 'smaller, at 16 alpha levels');
  const zero = await again(0);
  equal([zero.images[0].encoding, Buffer.compare(Buffer.from(zero.images[0].bytes), Buffer.from(earlier))], ['webp-kept', 0], 'strength 0 keeps the WebP as it is');
  const losslessWebp = await codec.encode(bigPma, BIG, BIG, { quality: 100, target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0, filter_type: 1, partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0, alpha_compression: 1, alpha_filtering: 1, alpha_quality: 100, lossless: 1, exact: 1, image_hint: 0, emulate_jpeg_size: 0, thread_level: 0, low_memory: 0, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0 });
  const fromLossless = await again(100, losslessWebp);
  equal([fromLossless.ok, fromLossless.images[0].encoding], [true, 'pma-compatible'], 'a lossless WebP holds exact pixels and takes the PNG path: ' + fromLossless.error);
  const bad = await again(100, Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13));
  ok(!bad.ok && /不是有效的 WebP/.test(bad.error), 'a broken .webp says so: ' + bad.error);

  // A page written at a much higher colour quality (the old Q95 glow pages) gets its colour re-encoded too;
  // the Q80 page above keeps its colour bytes, because a second pass would gain next to nothing.
  const NOISY = 160;
  const noisyRaw = straightPage(NOISY);
  for (let i = 0; i < noisyRaw.length; i += 4) { noisyRaw[i] = (i * 37) % 251; noisyRaw[i + 1] = (i * 91) % 239; noisyRaw[i + 2] = (i * 53) % 241; }
  const noisyPma = premultiply(noisyRaw);
  const noisyAtlas = MODERN_ATLAS.replace('size: 32,32', `size: ${NOISY},${NOISY}`);
  const rich = await convert({ atlases: [{ fileName: 'fx.atlas', text: noisyAtlas }], images: [image(makePng({ width: NOISY, height: NOISY, raw: noisyPma }))], options: { preset: 'clarity', strength: 100 } });
  equal(rich.images[0].quality >= 95, true, 'the first pass is a Q95 page');
  const recoloured = await convert({ atlases: [{ fileName: 'fx.atlas', text: rich.atlases[0].text }], images: [{ fileName: 'fx.webp', bytes: Array.from(rich.images[0].bytes), outputFormat: 'webp', alphaMode: 'pma' }], options: { preset: 'compact', strength: 100 } });
  equal([recoloured.ok, recoloured.images[0].encoding, recoloured.images[0].quality <= 95, recoloured.images[0].size <= rich.images[0].size * 0.8], [true, 'pma-compatible', true, true], `a Q95 WebP page is re-encoded through the colour path (${rich.images[0].size} -> ${recoloured.images[0].size}): ` + recoloured.error);
  ok(recoloured.warnings.some((w) => /颜色档位偏高/.test(w)) && !recoloured.warnings.some((w) => /超出 Alpha/.test(w)), 'and says so, without calling its own ringing a straight page: ' + JSON.stringify(recoloured.warnings));
  ok(['webp-alpha', 'webp-kept'].includes(re.images[0].encoding), 'while the Q80 page kept its colour bytes: ' + re.images[0].encoding);

  // A JPG page from an earlier conversion rides along unchanged; the slider does not touch it.
  const jpgBytes = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2, 3, 0xff, 0xd9);
  const jpgAtlas = webpAtlas.replace('fx.webp', 'fx.jpg');
  const mixed = await convert({ atlases: [{ fileName: 'fx.atlas', text: jpgAtlas }], images: [{ fileName: 'fx.jpg', bytes: Array.from(jpgBytes), outputFormat: 'webp', alphaMode: 'pma' }], options: { preset: 'compact', strength: 100 } });
  equal([mixed.ok, mixed.images[0].fileName, mixed.images[0].format, mixed.images[0].encoding, Buffer.compare(Buffer.from(mixed.images[0].bytes), Buffer.from(jpgBytes))], [true, 'fx.jpg', 'jpg', 'jpg-kept', 0], 'a JPG page is kept byte for byte: ' + mixed.error);
  equal(mixed.atlases[0].text, jpgAtlas, 'and its atlas line is unchanged');
}

// ------------------------------------------------ legacy atlas, unmarked pages, auto
{
  const legacy = await convert({ atlases: [{ fileName: 'fx.atlas', text: LEGACY_ATLAS }], images: [image(pmaPng)], options: { preset: 'compact' } });
  equal(legacy.ok, true, 'a Spine 3.x atlas converts: ' + legacy.error);
  ok(!legacy.atlases[0].text.includes('pma:'), 'no pma line is added to a 3.x atlas');
  ok(legacy.warnings.some((w) => /3\.x/.test(w)), 'and the warning explains why');
  ok(legacy.atlases[0].text.includes('\nfx.webp\n'), 'the 3.x page line names the WebP');

  const modernUnmarked = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS_UNMARKED }], images: [image(pmaPng)], options: { preset: 'compact' } });
  ok(modernUnmarked.atlases[0].text.includes('pma: true'), 'a 4.x atlas without the flag gets pma: true when the page is declared PMA');

  const auto = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS_UNMARKED }], images: [image(pmaPng, { alphaMode: 'auto' })], options: { preset: 'compact' } });
  equal([auto.images[0].encoding, auto.images[0].sourceAlphaMode], ['rgba-lossless', 'unknown'], 'auto on an unmarked page keeps RGBA exactly');
  ok(auto.warnings.some((w) => /未标记/.test(w)), 'and says the atlas did not mark it');
  ok(!auto.atlases[0].text.includes('pma:'), 'auto never invents a flag');

  const autoMarked = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(pmaPng, { alphaMode: 'auto' })], options: { preset: 'compact' } });
  equal(autoMarked.images[0].encoding, 'pma-compatible', 'auto follows the atlas flag');

  const lossless = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(straightPng, { alphaMode: 'straight' })], options: { lossless: true } });
  equal(lossless.images[0].encoding, 'lossless', 'options.lossless asks for exact output of a straight page too');
}

// ------------------------------------------------ JPG
{
  jpegCalls.length = 0;
  const pma = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(pmaPng, { outputFormat: 'jpg' })], options: { preset: 'compact' } });
  equal(pma.ok, true, 'a PMA page becomes JPG: ' + pma.error);
  equal([pma.images[0].fileName, pma.images[0].format, pma.images[0].encoding, pma.images[0].quality], ['fx.jpg', 'jpg', 'jpg', 80], 'named .jpg, at the preset quality');
  equal(jpegCalls.length, 1, 'the JPG encoder ran once');
  equal([jpegCalls[0].width, jpegCalls[0].height, jpegCalls[0].quality], [SIZE, SIZE, 80], 'with the page size and quality');
  let rgbKept = true;
  for (let i = 0; i < pmaRaw.length; i += 4) {
    if (jpegCalls[0].rgb[i] !== pmaRaw[i] || jpegCalls[0].rgb[i + 1] !== pmaRaw[i + 1] || jpegCalls[0].rgb[i + 2] !== pmaRaw[i + 2] || jpegCalls[0].rgb[i + 3] !== 255) rgbKept = false;
  }
  ok(rgbKept, 'a PMA page keeps its RGB (already composited over black) and drops alpha');
  ok(pma.atlases[0].text.includes('\nfx.jpg\n') && pma.atlases[0].text.includes('pma: false'), 'the atlas names the JPG and turns pma off');
  ok(pma.warnings.some((w) => /JPG/.test(w) && /黑底/.test(w)), 'and warns about the black background');

  jpegCalls.length = 0;
  const straight = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(straightPng, { outputFormat: 'jpg', alphaMode: 'straight' })], options: { preset: 'small' } });
  equal(straight.ok, true, 'a straight page becomes JPG');
  let flattened = true;
  for (let i = 0; i < straightRaw.length; i += 4) {
    const a = straightRaw[i + 3];
    if (jpegCalls[0].rgb[i] !== Math.round((straightRaw[i] * a) / 255) || jpegCalls[0].rgb[i + 2] !== Math.round((straightRaw[i + 2] * a) / 255)) flattened = false;
  }
  ok(flattened, 'a straight page is multiplied down onto black first');
  equal(straight.images[0].quality, 70, '更小体积 is JPG quality 70');
}

// ------------------------------------------------ PNG flavours reach the encoder as RGBA
{
  // A palette page with a transparent entry, as an older packer might write.
  const palette = Buffer.from([0, 0, 0, 200, 40, 10, 10, 200, 40]);
  const trns = Buffer.from([0, 255, 128]);
  const indices = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < indices.length; i += 1) indices[i] = i % 3;
  const palettePng = makePng({ width: SIZE, height: SIZE, colorType: 3, raw: indices, extra: [['PLTE', palette], ['tRNS', trns]] });
  const result = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(palettePng, { alphaMode: 'auto' })], options: { lossless: true } }); // lossless: this checks the PNG decoder, byte for byte
  equal(result.ok, true, 'a palette PNG converts: ' + result.error);
  const back = await decodeWebp(result.images[0].bytes);
  const expected = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < indices.length; i += 1) {
    const p = indices[i] * 3;
    expected[i * 4] = palette[p]; expected[i * 4 + 1] = palette[p + 1]; expected[i * 4 + 2] = palette[p + 2]; expected[i * 4 + 3] = trns[indices[i]];
  }
  equal(Buffer.compare(Buffer.from(back.data), Buffer.from(expected)), 0, 'palette and tRNS expand to the right RGBA');

  // Greyscale with alpha, 16-bit: the high byte is what the page keeps.
  const ga16 = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i += 1) { ga16[i * 4] = i % 256; ga16[i * 4 + 1] = 0x7f; ga16[i * 4 + 2] = 255 - (i % 256); ga16[i * 4 + 3] = 0x01; }
  const gaPng = makePng({ width: SIZE, height: SIZE, colorType: 4, bitDepth: 16, raw: ga16 });
  const grey = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(gaPng, { alphaMode: 'auto' })], options: { lossless: true } });
  equal(grey.ok, true, 'a 16-bit grey+alpha PNG converts: ' + grey.error);
  const greyBack = await decodeWebp(grey.images[0].bytes);
  let greyOk = true;
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    const g = i % 256;
    if (greyBack.data[i * 4] !== g || greyBack.data[i * 4 + 1] !== g || greyBack.data[i * 4 + 2] !== g || greyBack.data[i * 4 + 3] !== 255 - g) greyOk = false;
  }
  ok(greyOk, 'grey and alpha land in RGBA at 8 bits');

  // Bytes as a Uint8Array are taken as they are.
  const typed = await convert({ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [{ fileName: 'fx.png', bytes: new Uint8Array(pmaPng), outputFormat: 'webp', alphaMode: 'pma' }], options: { preset: 'compact' } });
  equal(typed.ok, true, 'a typed array of bytes is accepted');
}

// ------------------------------------------------ several pages, several atlases
{
  const two = '\nfx.png\nsize: 32,32\nfilter: Linear,Linear\npma: true\nregion\n  bounds: 0,0,32,32\n\nfx2.png\nsize: 32,32\nfilter: Linear,Linear\npma: true\nother\n  bounds: 0,0,32,32\n';
  const result = await convert({
    atlases: [{ fileName: 'a.atlas', text: two }, { fileName: 'b.atlas', text: MODERN_ATLAS }],
    images: [image(pmaPng), image(straightPng, { fileName: 'fx2.png', alphaMode: 'straight' }), image(pmaPng, { fileName: 'unused.png' })],
    options: { preset: 'compact' }
  });
  equal(result.ok, true, 'two atlases and three pages convert: ' + result.error);
  equal(Array.from(result.images, (p) => p.fileName), ['fx.webp', 'fx2.webp'], 'only pages an atlas references come back');
  equal(Array.from(result.atlases, (a) => a.fileName), ['a.atlas', 'b.atlas'], 'both atlases come back');
  ok(result.atlases[0].text.includes('\nfx.webp\n') && result.atlases[0].text.includes('\nfx2.webp\n'), 'both pages of the first atlas are renamed');
  ok(/fx2\.webp\nsize: 32,32\nfilter: Linear,Linear\npma: false\n/.test(result.atlases[0].text), 'the straight page has its flag rewritten and the PMA page keeps its own');
}

// ------------------------------------------------ refusals say what is wrong
{
  const cases = [
    [{ atlases: [], images: [image(pmaPng)] }, /缺少 atlas/, 'no atlas'],
    [{ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [] }, /至少上传 1 张/, 'no page'],
    [{ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS.replace('fx.png', 'other.png') }], images: [image(pmaPng)] }, /未匹配到/, 'an atlas naming another page'],
    [{ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(pmaPng), image(pmaPng)] }, /文件名重复/, 'the same page twice'],
    [{ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS_UNMARKED }], images: [image(pmaPng, { outputFormat: 'jpg', alphaMode: 'auto' })] }, /转 JPG 前请选择/, 'JPG without knowing the alpha'],
    [{ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(pmaPng)], options: { preset: 'huge' } }, /压缩档位无效/, 'an unknown preset'],
    [{ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [image(pmaPng, { alphaMode: 'maybe' })] }, /Alpha 设置无效/, 'an unknown alpha mode'],
    [{ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS }], images: [{ fileName: 'fx.png', bytes: Array.from(Buffer.from('not a png')), alphaMode: 'pma' }] }, /PNG 解码失败/, 'bytes that are not a PNG'],
    [{ atlases: [{ fileName: 'fx.atlas', text: MODERN_ATLAS + '\nfx.png\nsize: 32,32\npma: false\nregion\n  bounds: 0,0,32,32\n' }], images: [image(pmaPng, { alphaMode: 'auto' })] }, /PMA 标记冲突/, 'pages that disagree about PMA under auto']
  ];
  for (const [payload, pattern, what] of cases) {
    const refused = await convert(payload);
    equal(refused.ok, false, what + ' is refused');
    ok(pattern.test(refused.error), what + ' says why: ' + refused.error);
  }
  const thrown = await convert(null);
  equal(thrown.ok, false, 'a missing payload is refused, not thrown');
}

// ------------------------------------------------ a shipped atlas page, end to end
{
  const png = await readFile(new URL('../../renderer/templates/vfx/slash_basic_builtin/source/frame_001.png', import.meta.url));
  // The frame is a straight-alpha PNG (colour under its margin), so it is declared so.
  const atlas = '\nframe_001.png\nsize: 8,8\nfilter: Linear,Linear\npma: false\nslash\n  bounds: 0,0,8,8\n';
  const result = await convert({ atlases: [{ fileName: 'slash.atlas', text: atlas }], images: [{ fileName: 'frame_001.png', bytes: Array.from(png), outputFormat: 'webp', alphaMode: 'straight' }], options: { preset: 'compact' } });
  equal(result.ok, true, 'a shipped template frame converts: ' + result.error);
  equal([result.images[0].encoding, result.images[0].quality, result.images[0].alphaVerified], ['spine', 80, true], 'lossy at Q80, alpha read back and checked');
  ok(result.images[0].size < png.length, 'the WebP is smaller than the PNG (' + result.images[0].size + ' < ' + png.length + ')');
}

console.log(checks + ' passed, 0 failed: SPINE 图集转换 converts atlas pages to WebP/JPG in the browser');
