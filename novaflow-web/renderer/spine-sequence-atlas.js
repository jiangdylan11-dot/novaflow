/* Streaming atlas packing shared by sequence exporters. No editor state is changed. */
(function (root) {
  'use strict';
  // Alpha threshold 2 like Spine's packer: cutout exports carry alpha 1-2 noise over the whole background, which
  // would otherwise stretch a 350px sprite's trim box to the full frame.
  const defaults = Object.freeze({ maxWidth: 2048, maxHeight: 2048, trim: true, alphaThreshold: 2,
    paddingX: 2, paddingY: 2, duplicatePadding: true, bleed: true, premultiplyAlpha: true, dedupe: true, scale: 100 });
  const integer = (value, fallback, min, max) => Math.max(min, Math.min(max, Math.round(Number.isFinite(Number(value)) ? Number(value) : fallback)));
  function normalizeSettings(input = {}) {
    return { maxWidth: integer(input.maxWidth, 2048, 64, 4096), maxHeight: integer(input.maxHeight, 2048, 64, 4096),
      trim: input.trim !== false, alphaThreshold: integer(input.alphaThreshold, 2, 0, 254),
      paddingX: integer(input.paddingX, 2, 0, 32), paddingY: integer(input.paddingY, 2, 0, 32),
      duplicatePadding: input.duplicatePadding !== false, bleed: input.bleed !== false, premultiplyAlpha: input.premultiplyAlpha !== false, dedupe: input.dedupe !== false, scale: integer(input.scale, 100, 10, 100) };
  }
  // 预乘 is on by default (user 2026-11-30: 预乘默认开启才对). Saved 图集打包设置 from before carry the old default
  // (off); they are switched on once per browser, after which an unticked box is the user's own choice.
  try {
    const store = root.localStorage, KEY = 'novaflow.sequenceAtlas.settings.v1', DONE = 'novaflow.sequenceAtlas.pmaDefaultOn';
    if (store && !store.getItem(DONE)) {
      const saved = store.getItem(KEY);
      if (saved) { const o = JSON.parse(saved); if (o && o.premultiplyAlpha === false) { o.premultiplyAlpha = true; store.setItem(KEY, JSON.stringify(o)); } }
      store.setItem(DONE, '1');
    }
  } catch { /* storage blocked */ }
  function safeName(value) {
    let name = String(value || '').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '_').replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[. ]+$/g, '').trim().slice(0, 80) || 'sequence';
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = '_' + name;
    return name;
  }
  const frameName = (base, index) => `${base}_${String(index).padStart(4, '0')}`;
  // Identical frames (a pause held for a few frames) share one atlas region; the timeline holds it instead.
  function pixelKey(rgba, width, height) {
    let crc = 0xffffffff, fnv = 0x811c9dc5;
    for (let i = 0; i < rgba.length; i++) { crc = crcTable[(crc ^ rgba[i]) & 255] ^ (crc >>> 8); fnv = Math.imul(fnv ^ rgba[i], 16777619); }
    return `${width}x${height}:${(crc ^ 0xffffffff) >>> 0}:${fnv >>> 0}`;
  }
  // Frames that went through a lossy clip (帧编辑 → mp4/webm → export) come back with codec noise: a held copy differs
  // from the frame before it by a few levels everywhere and nowhere by much, while real motion moves thousands of
  // pixels by more than 24 levels. Measured on x264 crf 18 and VP9 alpha crf 30: copies max 13, mean < 0.6, no pixel > 24.
  // Canvas getImageData hands back straight alpha, so a fringe pixel with alpha 1 or 2 carries unpremultiplied RGB that
  // jumps anywhere between 0 and 255 from one copy to the next: differences are weighed by alpha, i.e. as rendered.
  // Any weighed byte further than 24 apart is a real change; the mean (2 levels per channel over covered pixels) guards
  // against noise that is everywhere. Real copies of real footage measure about 0.1; a slight move measures well above 2.
  function nearlyIdentical(a, b) {
    if (a.length !== b.length) return false;
    let sum = 0, covered = 0, far = 0;
    for (let i = 0; i < a.length; i += 4) {
      const alpha = Math.max(a[i + 3], b[i + 3]);
      if (!alpha) continue;
      const da = Math.abs(a[i + 3] - b[i + 3]);
      const dr = Math.abs(a[i] - b[i]) * alpha, dg = Math.abs(a[i + 1] - b[i + 1]) * alpha, db = Math.abs(a[i + 2] - b[i + 2]) * alpha;
      if (da > 24 || dr > 6120 || dg > 6120 || db > 6120) far++;
      sum += da + (dr + dg + db) / 255; covered++;
    }
    // The mean is taken over the pixels the sprite covers, so a slight move of a small sprite cannot hide in a large blank frame.
    // Codec specks and a settling tail (at most 1 pixel in 200, measured 0.34% on a real clip's last frames) do not make
    // a new picture; any real move changes 1% to 40% of the covered pixels.
    return far <= covered * 0.005 && sum <= covered * 8;
  }
  // Look-alike frames anywhere in the clip (a loop's last frames back at its first pose, a pose the motion returns to):
  // compared on a coarse premultiplied thumbnail, so AI flicker in fine texture averages out while any change of pose
  // or shape still moves whole cells. Measured on 864x1184 AI clips (2026-11-22, Dylan: 0、37、38 肉眼基本一样): look-alike
  // pairs (a loop's end vs its start, a held mouth) have 0–5% of cells off by more than 16 levels and at most 0.3% off by
  // more than 48; real steps have 5–55% off, and a small but real change (a blink, a turned hand) puts 1% or more of the
  // cells over 48 even when the rest of the picture holds still.
  function thumbnail(rgba, width, height) {
    const k = Math.max(1, Math.floor(Math.min(width, height) / 128)), w = Math.floor(width / k), h = Math.floor(height / k), out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let yy = y * k; yy < y * k + k; yy++) for (let xx = x * k; xx < x * k + k; xx++) {
        const i = (yy * width + xx) * 4, alpha = rgba[i + 3];
        r += rgba[i] * alpha; g += rgba[i + 1] * alpha; b += rgba[i + 2] * alpha; a += alpha;
      }
      const n = k * k, o = (y * w + x) * 4;
      out[o] = r / n / 255; out[o + 1] = g / n / 255; out[o + 2] = b / n / 255; out[o + 3] = a / n;
    }
    return out;
  }
  function lookAlike(a, b) {
    if (a.length !== b.length) return Infinity;
    let covered = 0, off = 0, big = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (Math.max(a[i + 3], b[i + 3]) <= 8) continue;
      covered++;
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3]));
      if (d > 16) off++;
      if (d > 48) big++;
    }
    if (!covered) return 0;
    return big > covered * 0.005 ? Infinity : off / covered;
  }
  const LOOK_ALIKE = 0.05;
  // A key is dropped when it shows the same region as the key before it; the last key always stays so the duration is unchanged.
  const collapseKeys = (keys, same) => keys.filter((key, i) => i === 0 || i === keys.length - 1 || !same(key, keys[i - 1]));
  // Spine's dopesheet and the Foart editor step at 30 frames a second: every key lands on one of those frames.
  // A key moves to the first frame at or after its moment (what the 30 fps timeline shows then);
  // two keys on the same frame cannot both show, so the later one stays.
  const GRID = 30;
  const onGrid = time => Math.round(Math.round((Number(time) || 0) * GRID) / GRID * 1e4) / 1e4;
  const nextFrame = time => Math.round(Math.max(0, Math.ceil((Number(time) || 0) * GRID - 0.02)) / GRID * 1e4) / 1e4;
  const snapKeys = keys => keys.reduce((out, key) => {
    const item = { ...key, time: nextFrame(key.time) };
    if (out.length && out[out.length - 1].time === item.time) out[out.length - 1] = item; else out.push(item);
    return out;
  }, []);
  // Rewrite a native Sequence timeline over the logical frames into hold keys on the unique regions.
  function holdSequence(keys, members) {
    const start = members[0].index, out = [];
    keys.forEach((key, k) => {
      const delay = Number(key.delay) || 0, next = keys[k + 1]?.time ?? Infinity, from = Math.max(0, Math.round(Number(key.index) || 0));
      if (!(key.mode === 'loop' || key.mode === 'once') || !(delay > 0) || members.length < 2) { out.push({ ...key, mode: 'hold', index: members[Math.min(from, members.length - 1)].index - start }); return; }
      for (let j = 0; key.mode === 'loop' && next !== Infinity ? key.time + j * delay < next : j < members.length - from; j++) {
        const time = Math.round((key.time + j * delay) * 1e6) / 1e6; if (time >= next) break;
        out.push({ time, mode: 'hold', index: members[(from + j) % members.length].index - start, delay });
      }
    });
    return collapseKeys(snapKeys(out), (a, b) => a.index === b.index);
  }
  // Atlas scale (Spine packer 缩放): box-filter downscale in premultiplied space so edges keep their colour.
  // Only the atlas pixels shrink; the skeleton attachments keep the source size and stretch the smaller region.
  function resample(rgba, width, height, percent) {
    const w = Math.max(1, Math.round(width * percent / 100)), h = Math.max(1, Math.round(height * percent / 100)), out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      const y0 = Math.floor(y * height / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * height / h));
      for (let x = 0; x < w; x++) {
        const x0 = Math.floor(x * width / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * width / w));
        let r = 0, g = 0, b = 0, a = 0, n = 0;
        for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) {
          const i = (sy * width + sx) * 4, alpha = rgba[i + 3];
          r += rgba[i] * alpha; g += rgba[i + 1] * alpha; b += rgba[i + 2] * alpha; a += alpha; n++;
        }
        if (!a) continue;
        const o = (y * w + x) * 4;
        out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); out[o + 3] = Math.round(a / n);
      }
    }
    return { rgba: out, width: w, height: h };
  }
  function trimBounds(rgba, width, height, settings) {
    if (!settings.trim) return { x: 0, y: 0, width, height, blank: false };
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] <= settings.alphaThreshold) continue;
      left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
    }
    return right < 0 ? { x: 0, y: 0, width: 1, height: 1, blank: true }
      : { x: left, y: top, width: right - left + 1, height: bottom - top + 1, blank: false };
  }
  // MaxRects, without rotation. Keep only one page of pixel data resident.
  function place(free, width, height) {
    let best = null, score = Infinity;
    for (const rect of free) {
      if (width > rect.width || height > rect.height) continue;
      const next = Math.min(rect.width - width, rect.height - height) * 8192 + Math.max(rect.width - width, rect.height - height);
      if (next < score) { best = { x: rect.x, y: rect.y, width, height }; score = next; }
    }
    if (!best) return null;
    const split = [];
    for (const rect of free) {
      if (best.x >= rect.x + rect.width || best.x + width <= rect.x || best.y >= rect.y + rect.height || best.y + height <= rect.y) { split.push(rect); continue; }
      if (best.x > rect.x) split.push({ ...rect, width: best.x - rect.x });
      if (best.x + width < rect.x + rect.width) split.push({ ...rect, x: best.x + width, width: rect.x + rect.width - best.x - width });
      if (best.y > rect.y) split.push({ ...rect, height: best.y - rect.y });
      if (best.y + height < rect.y + rect.height) split.push({ ...rect, y: best.y + height, height: rect.y + rect.height - best.y - height });
    }
    free.length = 0;
    split.forEach((rect, i) => {
      if (!split.some((other, j) => j !== i && (j < i || other.x !== rect.x || other.y !== rect.y || other.width !== rect.width || other.height !== rect.height) &&
        rect.x >= other.x && rect.y >= other.y && rect.x + rect.width <= other.x + other.width && rect.y + rect.height <= other.y + other.height)) free.push(rect);
    });
    return best;
  }
  function bleedPixels(pixels, width, height) {
    let known = new Uint8Array(width * height);
    for (let i = 0; i < known.length; i++) known[i] = pixels[i * 4 + 3] > 0 ? 1 : 0;
    for (let pass = 0; pass < 2; pass++) {
      const next = known.slice();
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (known[i]) continue;
        const neighbors = [x > 0 ? i - 1 : -1, x + 1 < width ? i + 1 : -1, y > 0 ? i - width : -1, y + 1 < height ? i + width : -1];
        const source = neighbors.find(n => n >= 0 && known[n]);
        if (source === undefined) continue;
        pixels[i * 4] = pixels[source * 4]; pixels[i * 4 + 1] = pixels[source * 4 + 1]; pixels[i * 4 + 2] = pixels[source * 4 + 2]; next[i] = 1;
      }
      known = next;
    }
  }
  // Async writer paths must yield a macrotask: awaiting an already-resolved
  // promise alone keeps the browser in the microtask queue and cannot paint.
  function createCooperator(signal, isDisposed = () => false) {
    const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
    let last = now();
    return async function checkpoint(force = false) {
      if (signal?.aborted || isDisposed()) throw new DOMException('Export cancelled', 'AbortError');
      if (force || now() - last >= 12) {
        await new Promise(resolve => setTimeout(resolve, 0));
        last = now();
        if (signal?.aborted || isDisposed()) throw new DOMException('Export cancelled', 'AbortError');
      }
    };
  }
  async function resampleResponsive(rgba, width, height, percent, checkpoint) {
    const w = Math.max(1, Math.round(width * percent / 100)), h = Math.max(1, Math.round(height * percent / 100)), out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      if ((y & 15) === 0) await checkpoint();
      const y0 = Math.floor(y * height / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * height / h));
      for (let x = 0; x < w; x++) {
        const x0 = Math.floor(x * width / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * width / w));
        let r = 0, g = 0, b = 0, a = 0, n = 0;
        for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) {
          const i = (sy * width + sx) * 4, alpha = rgba[i + 3];
          r += rgba[i] * alpha; g += rgba[i + 1] * alpha; b += rgba[i + 2] * alpha; a += alpha; n++;
        }
        if (!a) continue;
        const o = (y * w + x) * 4;
        out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); out[o + 3] = Math.round(a / n);
      }
    }
    return { rgba: out, width: w, height: h };
  }
  async function trimBoundsResponsive(rgba, width, height, settings, checkpoint) {
    if (!settings.trim) return { x: 0, y: 0, width, height, blank: false };
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) {
      if ((y & 15) === 0) await checkpoint();
      for (let x = 0; x < width; x++) {
        if (rgba[(y * width + x) * 4 + 3] <= settings.alphaThreshold) continue;
        left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
      }
    }
    return right < 0 ? { x: 0, y: 0, width: 1, height: 1, blank: true }
      : { x: left, y: top, width: right - left + 1, height: bottom - top + 1, blank: false };
  }
  async function bleedPixelsResponsive(pixels, width, height, checkpoint) {
    let known = new Uint8Array(width * height);
    for (let i = 0; i < known.length; i++) {
      if ((i & 65535) === 0) await checkpoint();
      known[i] = pixels[i * 4 + 3] > 0 ? 1 : 0;
    }
    for (let pass = 0; pass < 2; pass++) {
      const next = known.slice();
      for (let y = 0; y < height; y++) {
        if ((y & 15) === 0) await checkpoint();
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          if (known[i]) continue;
          let source = -1;
          if (x > 0 && known[i - 1]) source = i - 1;
          else if (x + 1 < width && known[i + 1]) source = i + 1;
          else if (y > 0 && known[i - width]) source = i - width;
          else if (y + 1 < height && known[i + width]) source = i + width;
          if (source < 0) continue;
          pixels[i * 4] = pixels[source * 4]; pixels[i * 4 + 1] = pixels[source * 4 + 1]; pixels[i * 4 + 2] = pixels[source * 4 + 2]; next[i] = 1;
        }
      }
      known = next;
    }
  }
  async function placeResponsive(free, width, height, checkpoint) {
    let best = null, score = Infinity;
    for (let i = 0; i < free.length; i++) {
      if ((i & 255) === 0) await checkpoint();
      const rect = free[i];
      if (width > rect.width || height > rect.height) continue;
      const next = Math.min(rect.width - width, rect.height - height) * 8192 + Math.max(rect.width - width, rect.height - height);
      if (next < score) { best = { x: rect.x, y: rect.y, width, height }; score = next; }
    }
    if (!best) return null;
    const split = [];
    for (let i = 0; i < free.length; i++) {
      if ((i & 255) === 0) await checkpoint();
      const rect = free[i];
      if (best.x >= rect.x + rect.width || best.x + width <= rect.x || best.y >= rect.y + rect.height || best.y + height <= rect.y) { split.push(rect); continue; }
      if (best.x > rect.x) split.push({ ...rect, width: best.x - rect.x });
      if (best.x + width < rect.x + rect.width) split.push({ ...rect, x: best.x + width, width: rect.x + rect.width - best.x - width });
      if (best.y > rect.y) split.push({ ...rect, height: best.y - rect.y });
      if (best.y + height < rect.y + rect.height) split.push({ ...rect, y: best.y + height, height: rect.y + rect.height - best.y - height });
    }
    free.length = 0;
    for (let i = 0; i < split.length; i++) {
      if ((i & 15) === 0) await checkpoint();
      const rect = split[i];
      if (!split.some((other, j) => j !== i && (j < i || other.x !== rect.x || other.y !== rect.y || other.width !== rect.width || other.height !== rect.height) &&
        rect.x >= other.x && rect.y >= other.y && rect.x + rect.width <= other.x + other.width && rect.y + rect.height <= other.y + other.height)) free.push(rect);
    }
    return best;
  }
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0;
  });
  function chunk(type, data) {
    const result = new Uint8Array(data.length + 12), view = new DataView(result.buffer);
    view.setUint32(0, data.length); result.set(new TextEncoder().encode(type), 4); result.set(data, 8);
    let crc = 0xffffffff; for (let i = 4; i < result.length - 4; i++) crc = crcTable[(crc ^ result[i]) & 255] ^ (crc >>> 8);
    view.setUint32(result.length - 4, (crc ^ 0xffffffff) >>> 0); return result;
  }
  // Encode RGBA bytes directly: canvas PNG export would round premultiplied RGB.
  async function encodePng(rgba, width, height, premultiplyAlpha = false, checkpoint = createCooperator()) {
    if (typeof CompressionStream !== 'function') throw new Error('当前浏览器不支持 PNG 图集编码，请更新浏览器后重试');
    const rows = new Uint8Array((width * 4 + 1) * height);
    for (let y = 0; y < height; y++) {
      if ((y & 15) === 0) await checkpoint();
      const target = y * (width * 4 + 1) + 1;
      rows.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), target);
      if (premultiplyAlpha) for (let x = 0; x < width; x++) {
        const i = target + x * 4, alpha = rows[i + 3];
        for (let channel = 0; channel < 3; channel++) rows[i + channel] = Math.round(rows[i + channel] * alpha / 255);
      }
    }
    const compressed = new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    await checkpoint();
    const header = new Uint8Array(13), view = new DataView(header.buffer);
    view.setUint32(0, width); view.setUint32(4, height); header[8] = 8; header[9] = 6;
    const chunkResponsive = async (type, data) => {
      const result = new Uint8Array(data.length + 12), view = new DataView(result.buffer);
      view.setUint32(0, data.length); result.set(new TextEncoder().encode(type), 4); result.set(data, 8);
      let crc = 0xffffffff;
      for (let i = 4; i < result.length - 4; i++) {
        if ((i & 65535) === 0) await checkpoint();
        crc = crcTable[(crc ^ result[i]) & 255] ^ (crc >>> 8);
      }
      view.setUint32(result.length - 4, (crc ^ 0xffffffff) >>> 0); return result;
    };
    return new Uint8Array(await new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), await chunkResponsive('IHDR', header), await chunkResponsive('IDAT', compressed), await chunkResponsive('IEND', new Uint8Array())]).arrayBuffer());
  }
  async function encodeWebp(rgba, width, height, quality) {
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : null;
    if (!canvas) throw new Error('当前环境不能写 WebP 图集');
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height), 0, 0);
    const q = Math.min(1, Math.max(.5, Number(quality) || .88));
    const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type: 'image/webp', quality: q }) : await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(Error('WebP 图集编码失败')), 'image/webp', q));
    if (blob.type !== 'image/webp') throw new Error('当前浏览器不能写 WebP 图集');
    return new Uint8Array(await blob.arrayBuffer());
  }
  // A 叠加 (additive) page: the pictures laid over black (colour × alpha), opaque. Additive blending adds the
  // colour times its alpha, which is exactly this colour at alpha 1, so the page shows the same in Spine.
  // Full-resolution colour (4:4:4, renderer/jpeg-encode-444.js): the canvas encoder's 4:2:0 smears thin bright colour.
  // Quality 30 at 4:4:4 (user 2026-12-01: 肉眼看不出区别的情况下越小越好): on 灵猴 win it is the size of his own
  // hand-compressed page (139 vs 137 KB) with a little less error than that page, which he could not tell apart.
  const JPEG_QUALITY = 30;
  async function encodeJpeg(rgba, width, height, quality = JPEG_QUALITY, checkpoint = createCooperator()) {
    const J = root.NovaFlowJpeg444;
    if (!J) throw new Error('JPG 编码器没有加载');
    const black = new Uint8Array(width * height * 3);
    for (let i = 0, o = 0; i < rgba.length; i += 4, o += 3) {
      if ((i & 262143) === 0) await checkpoint();
      const a = rgba[i + 3];
      black[o] = Math.round(rgba[i] * a / 255); black[o + 1] = Math.round(rgba[i + 1] * a / 255); black[o + 2] = Math.round(rgba[i + 2] * a / 255);
    }
    return J.encode(black, width, height, quality, checkpoint);
  }
  function makeAtlas(pages, settings, version = '4.1') {
    return pages.map(page => [page.fileName, `size: ${page.width},${page.height}`, 'format: RGBA8888', 'filter: Linear,Linear', 'repeat: none',
      ...(String(version).startsWith('3.') ? [] : [`pma: ${page.format === 'jpg' ? false : settings.premultiplyAlpha}`]), ...page.regions.flatMap(region => [region.name, '  rotate: false', `  xy: ${region.x}, ${region.y}`,
        `  size: ${region.width}, ${region.height}`, `  orig: ${region.originalWidth}, ${region.originalHeight}`,
        `  offset: ${region.offsetX}, ${region.offsetY}`, '  index: -1']), ''].join('\n')).join('\n');
  }
  function makeSkeleton({ baseName, version = '4.1', frames, fps = 30, duration, loop = true, packed = false }) {
    const versions = { '3.7': '3.7.94', '3.8': '3.8.99', '4.0': '4.0.64', '4.1': '4.1.24', '4.2': '4.2.19' };
    const key = String(version).slice(0, 3);
    if (!versions[key]) throw new Error('不支持的 Spine 导出版本');
    const first = frames[0], last = frames[frames.length - 1], unique = frames.filter(frame => frame.unique !== false), native = false /* every version keys its pictures (2026-11-22 Dylan: 4.1 导出没有 K 帧) */, attachment = native ? `${baseName}_seq` : first.region;
    const attachments = native ? { [attachment]: { width: first.originalWidth, height: first.originalHeight, path: `${baseName}_`, sequence: { count: unique.length, start: 0, digits: 4, setup: 0 } } }
      : Object.fromEntries(unique.map(frame => [frame.region, { width: frame.originalWidth, height: frame.originalHeight }]));
    // The clip is laid on the 30 fps grid. Up to 30 fps every picture holds the same whole number of frames
    // (16 fps → 2 each: 19 pictures run to frame 38); a faster source shows the picture playing at each frame.
    const step = fps <= GRID ? Math.max(1, Math.round(GRID / fps)) : 0;
    const ticks = step ? frames.length * step : Math.max(1, Math.round(Math.max(0.001, Number(duration) || frames.length / fps) * GRID)), seconds = onGrid(ticks / GRID);
    const pictureAt = tick => step ? Math.floor(tick / step) : Math.floor(tick * fps / GRID + 1e-6);
    const timeline = collapseKeys(Array.from({ length: ticks }, (_, tick) => ({ time: onGrid(tick / GRID), name: frames[Math.min(frames.length - 1, pictureAt(tick))].region }))
      .concat(loop ? [{ time: seconds, name: first.region }] : []), (a, b) => a.name === b.name);
    const sequence = [{ time: 0, mode: loop ? 'loop' : 'once', index: 0, delay: 1 / fps }, { time: seconds, mode: 'hold', index: loop ? 0 : frames.length - 1, delay: 1 / fps }];
    return { skeleton: { spine: versions[key], fps: GRID, x: 0, y: 0, width: first.originalWidth, height: first.originalHeight, images: packed ? './' : 'images/', audio: '' },
      bones: [{ name: 'root' }, { name: 'bone', parent: 'root' }], slots: [{ name: 'slot', bone: 'bone', attachment, color: 'ffffffff' }],
      skins: key === '3.7' ? { default: { slot: attachments } } : [{ name: 'default', attachments: { slot: attachments } }], animations: { animation: native
        ? { attachments: { default: { slot: { [attachment]: { sequence: unique.length === frames.length ? sequence : holdSequence(sequence, frames) } } } } }
        : { slots: { slot: { attachment: timeline } } } } };
  }
  // keepSize: an authored skeleton (the editor's export) keeps each attachment's own width / height - that is the size
  // it shows at; the picture may be stored smaller (a big glow or background packed at 1/10) and Spine stretches it.
  function normalizeSkeleton(json, frames, packed, keepSize = false) {
    const sized = (a) => keepSize && Number(a.width) > 0 && Number(a.height) > 0;
    const skeleton = typeof json === 'string' ? JSON.parse(json) : JSON.parse(JSON.stringify(json));
    skeleton.skeleton = { ...skeleton.skeleton, fps: GRID, images: packed ? './' : 'images/' };
    if (!Array.isArray(skeleton.skins)) skeleton.skins = Object.entries(skeleton.skins || {}).map(([name, attachments]) => ({ name, attachments }));
    const byName = new Map(frames.map(frame => [frame.name, frame])), sequences = new Map(), regionOf = new Map();
    for (const skin of skeleton.skins) for (const [slotName, slot] of Object.entries(skin.attachments || {})) for (const [name, attachment] of Object.entries(slot)) {
      const path = attachment.path || name;
      if (attachment.sequence) {
        const members = frames.filter(frame => frame.prefix === path), unique = members.filter(frame => frame.unique !== false);
        if (!members.length) continue;
        if (!sized(attachment)) { attachment.width = members[0].originalWidth; attachment.height = members[0].originalHeight; }
        if (unique.length !== members.length) { attachment.sequence.count = unique.length; sequences.set(`${skin.name}/${slotName}/${name}`, members); }
      } else {
        const frame = byName.get(path);
        if (!frame) continue;
        if (!sized(attachment)) { attachment.width = frame.originalWidth; attachment.height = frame.originalHeight; }
        if (frame.region !== path) attachment.path = frame.region;
        regionOf.set(`${slotName}/${name}`, frame.region);
      }
    }
    for (const animation of Object.values(skeleton.animations || {})) {
      // video boards key their pictures at the clip's own rate (1/16 s, 1/23.976 s…): laid on whole frames here
      for (const [slotName, slot] of Object.entries(animation.slots || {})) if (Array.isArray(slot.attachment))
        slot.attachment = collapseKeys(snapKeys(slot.attachment), (a, b) => (regionOf.get(`${slotName}/${a.name}`) ?? a.name) === (regionOf.get(`${slotName}/${b.name}`) ?? b.name));
      for (const [skinName, skin] of Object.entries(animation.attachments || {})) for (const [slotName, slot] of Object.entries(skin || {})) for (const [name, timeline] of Object.entries(slot || {})) {
        const members = sequences.get(`${skinName}/${slotName}/${name}`);
        if (members && Array.isArray(timeline.sequence)) timeline.sequence = holdSequence(timeline.sequence, members);
        else if (Array.isArray(timeline.sequence)) timeline.sequence = snapKeys(timeline.sequence);
      }
    }
    return skeleton;
  }
  function createFileWriter({ api, dir, handle, signal }) {
    const checkCancelled = () => { if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError'); };
    return async (relativeName, data) => {
      checkCancelled();
      const parts = relativeName.split('/');
      if (parts.some(part => !part || part === '.' || part === '..' || /[\\]/.test(part))) throw new Error('导出路径无效');
      const fileName = parts.pop();
      if (api?.writeBinaryFile && dir) {
        const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
        checkCancelled();
        const target = [String(dir).replace(/[\\/]+$/, ''), ...parts].join('/');
        const result = await api.writeBinaryFile({ dir: target, fileName, bytes, spineSequenceNamed: true });
        checkCancelled();
        if (result?.canceled) throw new Error('已取消文件保存');
        if (!result || result.ok === false) throw new Error(String(result?.error || '文件写入失败'));
        return;
      }
      if (!handle) throw new Error('未选择导出目录');
      let folder = handle;
      for (const part of parts) { folder = await folder.getDirectoryHandle(part, { create: true }); checkCancelled(); }
      const target = await folder.getFileHandle(fileName, { create: true });
      checkCancelled();
      const writable = await target.createWritable();
      try {
        checkCancelled();
        await writable.write(data);
        checkCancelled();
        await writable.close();
        checkCancelled();
      } catch (error) { try { await writable.abort(); } catch {} throw error; }
    };
  }
  function createWriter(options) {
    const settings = normalizeSettings(options.settings), baseName = options.exactBaseName ? String(options.baseName) : safeName(options.baseName), packed = options.packed === true;
    const frames = [], pages = [], names = new Set(), seen = new Map(), counters = new Map(), thumbs = [];
    let pixels = null, free = [], regions = [], usedWidth = 0, usedHeight = 0, finished = false, disposed = false, busy = false, previous = null;
    // group: Spine's folder packing - pictures of one folder share pages, a new folder starts a new page
    let group = null, pageJpg = false, pageRaw = false;
    const checkpoint = createCooperator(options.signal, () => disposed);
    // Unique frames are numbered consecutively per name prefix so native Sequences stay contiguous after duplicates drop out.
    function describe(name, rgba, width, height, sourceWidth, sourceHeight) {
      const match = /^(.*?)(\d+)$/.exec(name), prefix = match ? match[1] : name;
      const key = settings.dedupe ? `${prefix}|${pixelKey(rgba, width, height)}` : null;
      const thumb = key ? thumbnail(rgba, width, height) : null;
      let twin = key && (seen.get(key) || (previous && previous.frame.prefix === prefix && previous.width === width && previous.height === height && nearlyIdentical(rgba, previous.rgba) ? previous.frame : null));
      if (key && !twin) {
        let best = LOOK_ALIKE;
        for (const kept of thumbs) if (kept.frame.prefix === prefix && kept.width === width && kept.height === height) {
          const off = lookAlike(thumb, kept.thumb);
          if (off <= best) { best = off; twin = kept.frame; }
        }
      }
      if (twin) return { name, originalWidth: sourceWidth, originalHeight: sourceHeight, prefix, index: twin.index, region: twin.region, unique: false };
      const index = counters.has(prefix) ? counters.get(prefix) : match ? Number(match[2]) : 0;
      counters.set(prefix, index + 1);
      const frame = { name, originalWidth: sourceWidth, originalHeight: sourceHeight, prefix, index, region: match && key ? prefix + String(index).padStart(match[2].length, '0') : name, unique: true };
      if (key) { seen.set(key, frame); previous = { frame, rgba: Uint8Array.from(rgba), width, height }; thumbs.push({ frame, thumb, width, height }); }
      return frame;
    }
    const px = Math.ceil(settings.paddingX / 2), py = Math.ceil(settings.paddingY / 2);
    async function flush() {
      if (!regions.length) return;
      const rgba = new Uint8Array(usedWidth * usedHeight * 4);
      for (let y = 0; y < usedHeight; y++) { if ((y & 15) === 0) await checkpoint(); rgba.set(pixels.subarray(y * settings.maxWidth * 4, (y * settings.maxWidth + usedWidth) * 4), y * usedWidth * 4); }
      // pageFormat 'webp': smaller pages for game runtimes (Spine's own editor cannot open them); needs a canvas
      const webp = !pageJpg && !pageRaw && options.pageFormat === 'webp' && !settings.premultiplyAlpha;
      const fileName = `${baseName}${pages.length ? '_' + (pages.length + 1) : ''}.${pageJpg ? 'jpg' : webp ? 'webp' : 'png'}`;
      const png = pageJpg ? await (options.encodeJpeg || encodeJpeg)(rgba, usedWidth, usedHeight, options.jpegQuality || JPEG_QUALITY, checkpoint)
        : webp ? await encodeWebp(rgba, usedWidth, usedHeight, options.pageQuality) : await encodePng(rgba, usedWidth, usedHeight, settings.premultiplyAlpha, checkpoint);
      await checkpoint();
      await options.write(fileName, png);
      pages.push({ fileName, width: usedWidth, height: usedHeight, regions, ...(pageJpg ? { format: 'jpg' } : pageRaw ? { format: 'raw' } : {}) });
      pixels = null; free = []; regions = []; usedWidth = usedHeight = 0;
    }
    function newPage() {
      pixels = new Uint8Array(settings.maxWidth * settings.maxHeight * 4);
      free = [{ x: 0, y: 0, width: settings.maxWidth, height: settings.maxHeight }];
    }
    // keepWhitespace: images drawn by meshes keep their full size. A mesh's UVs span the whole
    // original picture, so a trimmed region would make the viewer sample neighbouring atlas pictures.
    // format 'jpg': the picture goes on black-backed JPG pages (叠加 slots' pictures), never sharing a page with PNG ones.
    // format 'raw' (单独图集, user 2026-12-05): its own PNG pages at full size - not scaled by 打包设置, and the export
    // keeps them lossless (no JPG, no lossy WEBP) - for the few pictures that break under compression.
    async function addRgba(rgba, width, height, name = frameName(baseName, frames.length), { keepWhitespace = false, group: pictureGroup = null, format = null } = {}) {
      if (busy) throw new Error('Atlas writer is already processing an image');
      busy = true;
      try {
      await checkpoint();
      if (finished) throw new Error('导出已结束');
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || rgba.length !== width * height * 4) throw new Error('序列帧像素尺寸无效');
      if (names.has(name)) throw new Error('序列帧名称重复：' + name);
      const sourceWidth = width, sourceHeight = height;
      if (packed && settings.scale < 100 && format !== 'raw') ({ rgba, width, height } = await resampleResponsive(rgba, width, height, settings.scale, checkpoint));
      const frame = describe(name, rgba, width, height, sourceWidth, sourceHeight);
      const bounds = packed && !keepWhitespace ? await trimBoundsResponsive(rgba, width, height, settings, checkpoint) : { x: 0, y: 0, width, height, blank: false };
      if (!frame.unique) {
        // Same pixels as an earlier frame of this sequence: no region, no file; the skeleton holds the earlier one.
      } else if (!packed) {
        const png = await encodePng(rgba, width, height, false, checkpoint);
        await checkpoint();
        await options.write(`images/${frame.region}.png`, png);
      } else {
        const paddedWidth = bounds.width + px * 2, paddedHeight = bounds.height + py * 2;
        if (paddedWidth > settings.maxWidth || paddedHeight > settings.maxHeight) throw new Error(`图片「${name}」需要 ${paddedWidth}×${paddedHeight}（含间距），超出图集尺寸 ${settings.maxWidth}×${settings.maxHeight}，请增大图集或减小导出缩放`);
        const jpg = format === 'jpg', raw = format === 'raw', pageGroup = jpg ? `jpg|${pictureGroup ?? ''}` : raw ? `raw|${pictureGroup ?? ''}` : pictureGroup;
        if (pageGroup !== group) { await flush(); group = pageGroup; pageJpg = jpg; pageRaw = raw; }
        if (!pixels) newPage();
        let placement = await placeResponsive(free, paddedWidth, paddedHeight, checkpoint);
        if (!placement) { await flush(); newPage(); placement = await placeResponsive(free, paddedWidth, paddedHeight, checkpoint); }
        const cropped = new Uint8Array(bounds.width * bounds.height * 4);
        if (!bounds.blank) for (let y = 0; y < bounds.height; y++) { if ((y & 15) === 0) await checkpoint(); cropped.set(rgba.subarray(((bounds.y + y) * width + bounds.x) * 4, ((bounds.y + y) * width + bounds.x + bounds.width) * 4), y * bounds.width * 4); }
        if (settings.bleed && !settings.premultiplyAlpha && !jpg) await bleedPixelsResponsive(cropped, bounds.width, bounds.height, checkpoint);
        const x = placement.x + px, y = placement.y + py;
        for (let row = 0; row < bounds.height; row++) {
          if ((row & 15) === 0) await checkpoint();
          const from = row * bounds.width * 4, to = ((y + row) * settings.maxWidth + x) * 4;
          pixels.set(cropped.subarray(from, from + bounds.width * 4), to);
          if (settings.duplicatePadding) for (let edge = 1; edge <= px; edge++) {
            pixels.set(cropped.subarray(from, from + 4), to - edge * 4);
            pixels.set(cropped.subarray(from + (bounds.width - 1) * 4, from + bounds.width * 4), to + (bounds.width - 1 + edge) * 4);
          }
        }
        if (settings.duplicatePadding) for (let edge = 1; edge <= py; edge++) {
          const first = (y * settings.maxWidth + x - px) * 4, last = ((y + bounds.height - 1) * settings.maxWidth + x - px) * 4, length = paddedWidth * 4;
          pixels.set(pixels.subarray(first, first + length), first - edge * settings.maxWidth * 4);
          pixels.set(pixels.subarray(last, last + length), last + edge * settings.maxWidth * 4);
        }
        regions.push({ name: frame.region, originalWidth: width, originalHeight: height, x, y, width: bounds.width, height: bounds.height, offsetX: bounds.x, offsetY: height - bounds.y - bounds.height });
        usedWidth = Math.max(usedWidth, placement.x + paddedWidth); usedHeight = Math.max(usedHeight, placement.y + paddedHeight);
      }
      names.add(name); frames.push(frame);
      options.onProgress?.({ frames: frames.length, pages: pages.length + (regions.length ? 1 : 0) });
      await checkpoint();
      } catch (error) {
        if (error?.name === 'AbortError') { disposed = true; finished = true; pixels = null; free = []; regions = []; previous = null; }
        throw error;
      } finally { busy = false; }
    }
    async function addCanvas(canvas, name) {
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('无法读取序列帧画布');
      await addRgba(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, name);
    }
    async function addPng(bytes, name) {
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      try {
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('无法读取序列帧图片'); ctx.drawImage(image, 0, 0); await addCanvas(canvas, name); canvas.width = canvas.height = 1;
      } finally { image.close(); }
    }
    async function finish(json) {
      if (busy) throw new Error('Atlas writer is already processing an image');
      busy = true;
      try {
      await checkpoint();
      if (finished || (!frames.length && !(json && (typeof json === 'string' || json.bones?.length)))) throw new Error('没有可导出的序列帧');
      if (packed) { await flush(); await checkpoint(); await options.write(`${baseName}.atlas`, makeAtlas(pages, settings, options.version)); }
      const skeleton = json ? normalizeSkeleton(json, frames, packed, options.keepAttachmentSize === true) : makeSkeleton({ ...options, baseName, frames, packed });
      // Normalization uses the editor's array skins internally; restore the 3.7 wire format last.
      if (String(skeleton.skeleton?.spine).startsWith('3.7') && Array.isArray(skeleton.skins))
        skeleton.skins = Object.fromEntries(skeleton.skins.map(skin => [skin.name, skin.attachments || {}]));
      if (options.skel) {
        // .skel: the same skeleton as Spine 3.8 binary (renderer/spine-binary-write.js)
        const B = globalThis.NovaFlowSpineBinary;
        if (!B || typeof B.write !== 'function') throw new Error('二进制写入器没有加载');
        const encoded = B.write(skeleton, options.version); await checkpoint(); await options.write(`${baseName}.skel`, encoded);
      } else { const encoded = JSON.stringify(skeleton); await checkpoint(); await options.write(`${baseName}.json`, encoded); }
      await checkpoint();
      finished = true;
      return { frames: frames.length, regions: frames.filter(frame => frame.unique).length, pages: pages.length, packed, baseName, rawPages: pages.filter(page => page.format === 'raw').map(page => page.fileName) };
      } catch (error) {
        if (error?.name === 'AbortError') { disposed = true; finished = true; pixels = null; free = []; regions = []; previous = null; }
        throw error;
      } finally { busy = false; }
    }
    return { addRgba, addCanvas, addPng, finish, dispose() { disposed = true; pixels = null; free = []; regions = []; previous = null; finished = true; } };
  }
  root.NovaFlowSequenceAtlas = Object.freeze({ defaults, normalizeSettings, safeName, resample, trimBounds, encodePng, encodeJpeg, makeAtlas, makeSkeleton, createFileWriter, createWriter });
})(globalThis);
