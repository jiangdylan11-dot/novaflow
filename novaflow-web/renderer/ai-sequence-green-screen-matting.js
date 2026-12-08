(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.NovaFlowGreenScreenMatting = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  const workerUrl = typeof document !== 'undefined' && document.currentScript?.src
    ? new URL('ai-sequence-matting-worker.js' + new URL(document.currentScript.src).search, document.currentScript.src).href : null;
  const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
  const smooth = (lo, hi, x) => { const t = clamp((x - lo) / (hi - lo)); return t * t * (3 - 2 * t); };
  // Light hue bins: 12 bins over the two non-key channels (which is larger, and their ratio), each
  // learning the key/strongest-non-key ratio of the light where it is opaque and shows its own key.
  const hueIndex = (f0, f1) => (f0 >= f1 ? 0 : 6) + Math.round(Math.min(f0, f1) / Math.max(f0, f1, .001) * 5);
  const newHueBins = () => Array.from({ length: 12 }, () => ({ count: 0, own: 0, ownMax: 0, ownRatio: 0 }));
  const addHueSample = (bins, c0, c1, keyValue, own) => {
    const hue = bins[hueIndex(c0, c1)];
    hue.count++; hue.own += own; hue.ownMax = Math.max(hue.ownMax, own); hue.ownRatio += own * keyValue / Math.max(c0, c1, .001);
  };

  function screenKind(rgb) {
    const [r, g, b] = rgb;
    if (g > 70 && g - Math.max(r, b) > 55) return "green";
    if (b > 70 && b - Math.max(r, g) > 55) return "blue";
    if (Math.max(r, g, b) < 65 && Math.max(r, g, b) - Math.min(r, g, b) < 24) return "black";
    if (Math.min(r, g, b) > 205 && Math.max(r, g, b) - Math.min(r, g, b) < 35) return "white";
    return null;
  }

  function detectScreen(frame) {
    const { width: w, height: h, data } = frame || {};
    if (!data || !(w > 8 && h > 8)) return null;
    const samples = [], step = Math.max(1, Math.floor(Math.min(w, h) / 80));
    let count = 0;
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
      if (x > w * .06 && x < w * .94 && y > h * .06 && y < h * .94) continue;
      const i = (y * w + x) * 4;
      count++;
      if (data[i + 3] < 250) continue;
      samples.push([data[i], data[i + 1], data[i + 2]]);
    }
    if (samples.length < count * .8) return null;
    const rgb = [0, 1, 2].map(c => samples.map(v => v[c]).sort((a, b) => a - b)[Math.floor(samples.length / 2)]);
    const kind = screenKind(rgb);
    if (!kind) return null;
    const close = samples.filter(v => Math.max(...v.map((n, c) => Math.abs(n - rgb[c]))) <= 14).length;
    // A light burst can reach the border in a few video frames. Require a
    // two-thirds consensus so those frames keep the same screen treatment.
    if (close < samples.length * (2 / 3)) return null;
    return { rgb, kind, confidence: close / count };
  }

  function chromaScreenRows(frame, screen) {
    const { width: w, height: h, data } = frame;
    const bg = screen.rgb.map(v => v / 255), key = bg.indexOf(Math.max(...bg));
    const other = [0, 1, 2].filter(c => c !== key), rows = new Float32Array(h * 3);
    const band = Math.max(1, Math.floor(w / 18));
    // Generated clips can have a padded canvas whose green differs from the
    // actual video rectangle. Learn that change from both image borders on
    // each row, never from the subject or the light surrounding it.
    const both = [], lefts = [], rights = [], diffs = new Float32Array(h);
    for (let y = 0; y < h; y++) {
      const samples = [[], [], []];
      for (let j = 0; j < 16; j++) for (const x of [Math.floor(j * band / 16), w - 1 - Math.floor(j * band / 16)]) {
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) samples[c].push(data[i + c] / 255);
      }
      both.push(samples.map(v => [...v].sort((a, b) => a - b)).map(v => (v[15] + v[16]) / 2));
      const side = s => samples.map(v => { const part = v.filter((_, k) => k % 2 === s).sort((a, b) => a - b); return (part[7] + part[8]) / 2; });
      lefts.push(side(0)); rights.push(side(1)); diffs[y] = lefts[y][key] - rights[y][key];
    }
    // A cast shadow reaching one border darkened that side's samples, and with them the whole row's
    // screen: the shadow came out lighter along those rows, a horizontal streak (user, 2026-11-21).
    // Taking the other border instead painted a grey band across a screen that is brighter on one
    // side, and cut the shadow straight at the border (绿胜利, 2026-11-23). The usual left/right
    // difference of this screen is learnt from the rows nobody covers; a row that departs from it
    // has its darker side rebuilt from the other side and the nearest clean row's difference.
    const sorted = [...diffs].sort((a, b) => a - b), usual = sorted[Math.floor(h / 2)];
    const clean = y => Math.abs(diffs[y] - usual) <= .03;
    for (let y = 0; y < h; y++) {
      let b = both[y];
      if (!clean(y)) {
        let ref = -1;
        for (let d = 1; d < h && ref < 0; d++) { if (y - d >= 0 && clean(y - d)) ref = y - d; else if (y + d < h && clean(y + d)) ref = y + d; }
        if (ref >= 0) {
          const shadowLeft = diffs[y] < usual, lit = shadowLeft ? rights[y] : lefts[y];
          const offset = [0, 1, 2].map(c => lefts[ref][c] - rights[ref][c]);
          const rebuilt = lit.map((v, c) => shadowLeft ? v + offset[c] : v - offset[c]);
          b = lit.map((v, c) => (v + rebuilt[c]) / 2);
        }
      }
      const valid = Math.max(...b.map((v, c) => Math.abs(v - bg[c]))) < .16
        && b[key] - Math.max(...other.map(c => b[c])) > .5 * (bg[key] - Math.max(...other.map(c => bg[c])));
      rows.set(valid ? b : bg, y * 3);
    }
    return rows;
  }

  // RGB alone cannot distinguish a dim solid on black from translucent light.
  // Preserve the AI subject including its antialiased edge; eroding this mask
  // would unmult the solid outline into a bright translucent rim.
  function subjectOpacity(mask, width, height) {
    const data = mask?.data, mw = Number(mask?.width), mh = Number(mask?.height);
    if (!data || !(mw > 0 && mh > 0) || data.length !== mw * mh) return null;
    // A segmentation model can also mark isolated codec specks or particles as
    // solid objects. Keep substantial connected subjects; small detached light
    // components use the soft color solution instead of acquiring opaque dots.
    const labels = new Int32Array(data.length), queue = new Int32Array(data.length), areas = [0];
    let largest = 0;
    for (let start = 0; start < data.length; start++) {
      if (labels[start] || data[start] < 10) continue;
      const id = areas.length;
      let head = 0, tail = 1; queue[0] = start; labels[start] = id;
      while (head < tail) {
        const p = queue[head++], x = p % mw, y = Math.floor(p / mw);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || nx >= mw || ny < 0 || ny >= mh) continue;
          const next = ny * mw + nx;
          if (labels[next] || data[next] < 10) continue;
          labels[next] = id; queue[tail++] = next;
        }
      }
      areas.push(tail); largest = Math.max(largest, tail);
    }
    const minimum = Math.min(largest, Math.max(8, largest * .002));
    const valueAt = p => labels[p] && areas[labels[p]] >= minimum ? data[p] : 0;
    const values = new Float32Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const sx = clamp((x + .5) * mw / width - .5, 0, mw - 1), sy = clamp((y + .5) * mh / height - .5, 0, mh - 1);
      const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(mw - 1, x0 + 1), y1 = Math.min(mh - 1, y0 + 1);
      const dx = sx - x0, dy = sy - y0;
      values[y * width + x] = clamp(((valueAt(y0 * mw + x0) * (1 - dx) + valueAt(y0 * mw + x1) * dx) * (1 - dy)
        + (valueAt(y1 * mw + x0) * (1 - dx) + valueAt(y1 * mw + x1) * dx) * dy) / 255);
    }
    return values;
  }

  function matteNeutral(frame, screen, options) {
    const { width, height, data } = frame, out = new Uint8ClampedArray(data.length);
    const bg = screen.rgb.map(x => x / 255), alpha = new Uint8ClampedArray(width * height);
    const core = subjectOpacity(options.subjectMask, width, height);
    // 半透明材质 on black: the mask also covers light (a fading ring, a fading coin), whose dark
    // pixels it would make opaque black. On, only bright mask pixels stay solid; dark ones keep
    // the light solution below.
    const lightOnBlack = !!options.sheerMaterial && screen.kind === "black";
    for (let p = 0, i = 0; p < alpha.length; p++, i += 4) {
      let a = 0, distance = 0;
      // C = a F + (1-a) B, with every foreground channel constrained to [0,1].
      // Minimum feasible opacity is max(R,G,B) on black and 1-min(R,G,B)
      // on white. Measured, slightly off-neutral screens use the same formula.
      for (let c = 0; c < 3; c++) {
        const value = data[i + c] / 255, delta = value - bg[c];
        a = Math.max(a, screen.kind === "black"
          ? Math.max(0, delta) / Math.max(.1, 1 - bg[c])
          : Math.max(0, -delta) / Math.max(.1, bg[c]));
        distance = Math.max(distance, Math.abs(delta));
      }
      a = clamp(a);
      const keep = (core?.[p] || 0) * (lightOnBlack ? smooth(.45, .75, a) : 1);
      a = Math.max(a, keep);
      const gate = keep + (1 - keep) * smooth(4 / 255, 10 / 255, distance);
      alpha[p] = out[i + 3] = Math.round(a * gate * data[i + 3]);
      if (a < 1 / 255 || out[i + 3] === 0) continue;
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(clamp((data[i + c] / 255 - (1 - a) * bg[c]) / a) * 255);
    }
    return { width, height, data: out, alpha, screen, subjectProtected: !!core };
  }

  // 色键抠图 (no AI mask): a frame whose border a burst covers falls back to the clip's screen
  // (detectSequenceScreen), a clip with no plain screen stays as it is, and three sliders shared
  // with AI抠图's mask mode adjust the result: 去底 clears faint leftovers (0-100), 修边 shrinks
  // (-) or grows (+) the edge in pixels like the AI 修边, 羽化 softens it (0-10 px). 0 = unchanged.
  function matte(frame, options = {}) {
    return subjectOverLight(frame, matteLight(frame, options), options);
  }

  function matteLight(frame, options) {
    const result = matteScreen(frame, options) || (options.keepUndetected ? untouched(frame) : null);
    if (result && options.subjectMask?.data) dropScreenTint(frame, result, options);
    if (!result || !options.keyTune) return result;
    const keep = options.subjectMask?.data ? untunedPixels(frame, result, options) : null;
    if (!keep) return tuneResult(result, options.keyTune);
    const data = new Uint8ClampedArray(result.data), alpha = new Uint8ClampedArray(result.alpha);
    tuneResult(result, options.keyTune);
    for (let p = 0, i = 0; p < alpha.length; p++, i += 4) if (keep[p]) {
      result.alpha[p] = alpha[p]; for (let c = 0; c < 4; c++) result.data[i + c] = data[i + c];
    }
    return result;
  }

  // 光效透明保留 on, green/blue screen (user 2026-12-08): what he did by hand, saving 光效 off and
  // 光效 on and stacking off over on in 视频编辑, done per frame. The subject is the 光效 off cut
  // (the AI mask with 光效关's 去底/羽化/修边 and edge clean-up); the light around it, and its shadow
  // (taken once, from the 光效 on matte), stay translucent from under it. Only where the mask holds
  // the screen itself (a glass orb or a gap the mask took in) does the 光效 on cut show through:
  // there 光效关 left a green patch.
  function subjectOverLight(frame, result, options) {
    const kind = result?.screen?.kind, given = options.subjectMask;
    if (!result || options.lightOnly || kind !== "green" && kind !== "blue" || !given?.data || !result.screen.rgb) return result;
    const { width: w, height: h, data } = frame, n = w * h;
    const mw = Number(given.width), mh = Number(given.height);
    if (!(mw > 0 && mh > 0) || given.data.length !== mw * mh || result.alpha.length !== n) return result;
    // The preview works on scaled frames while the mask stays full size: read it at the frame's
    // size (skipping it left the preview on the plain 光效 on matte, user 2026-12-08).
    let alpha = mw === w && mh === h ? new Uint8ClampedArray(given.data) : new Uint8ClampedArray(n);
    if (mw !== w || mh !== h) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = clamp((x + .5) * mw / w - .5, 0, mw - 1), sy = clamp((y + .5) * mh / h - .5, 0, mh - 1);
      const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(mw - 1, x0 + 1), y1 = Math.min(mh - 1, y0 + 1), dx = sx - x0, dy = sy - y0;
      alpha[y * w + x] = Math.round((given.data[y0 * mw + x0] * (1 - dx) + given.data[y0 * mw + x1] * dx) * (1 - dy) + (given.data[y1 * mw + x0] * (1 - dx) + given.data[y1 * mw + x1] * dx) * dy);
    }
    // 保留投影 off: the mask can hold the shadow on the floor; 光效 off takes it out the same way.
    if (options.preserveShadow === false) alpha = removeShadowAlpha(frame, alpha, { preserveShadow: false, subjectMask: given, screen: result.screen }) || alpha;
    const tune = options.keyTune || {};
    if (Number(tune.trim)) alpha = trimEdge(alpha, null, w, h, Number(tune.trim)).alpha;
    alpha = tuneMask(alpha, w, h, tune);
    const top = decolorFrame(frame, alpha, { ...options, edgeDecolor: true, screen: result.screen, shadow: null }).data;
    const S = result.screen.rgb, out = result.data, under = result.alpha;
    const key = kind === "blue" ? 2 : 1, o2 = key === 1 ? 2 : 1, bgDiff = Math.max(1, S[key] - Math.max(S[0], S[o2]));
    // The mask is often a little under full inside the subject (.6-.9 at a feather's root, a lollipop
    // stripe). 光效 off leaves that see-through, and where the 光效 on cut had keyed the same pixel
    // nothing covered it: the backdrop showed through as grey patches (user 2026-12-08). Away from
    // the outline, a pixel the mask counts as subject and that is not the screen is solid.
    const open = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (alpha[p] < 26) open[p] = 1;
    const inward = nearestSeeds(open, w, h).distance, band = Math.max(3, Math.round(Math.min(w, h) / 200));
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      let own = top[i + 3] / 255;
      if (!options.sheerMaterial && inward[p] > band && alpha[p] >= 102) {
        const far = Math.max(Math.abs(data[i] - S[0]), Math.abs(data[i + 1] - S[1]), Math.abs(data[i + 2] - S[2]));
        const solid = smooth(.4, .7, alpha[p] / 255) * smooth(SCREEN_NEAR, SCREEN_FAR, far);
        if (solid > own) { own = solid; top[i + 3] = Math.round(solid * 255); }
      }
      // The outline of the 光效 off cut keeps a little screen spill (a green rim the 光效 on matte
      // does not have, user 2026-12-08): there the screen's channel is held to the other two.
      if (inward[p] <= band + 1 && own > 0) {
        const cap = Math.max(top[i], top[i + o2]);
        if (top[i + key] > cap) top[i + key] = cap;
      }
      let aT = own;
      if (aT <= 0) continue;
      if (options.sheerMaterial) {
        // 半透明材质: the subject has see-through parts (a glass orb shows the screen tinted and
        // bent, far from its exact colour). Whatever leans to the screen's hue is the 光效 on cut.
        aT *= 1 - smooth(.1, .3, (data[i + key] - Math.max(data[i], data[i + o2])) / bgDiff);
      } else {
        // The screen itself: within a few levels of it on every channel, and keyed by the 光效 on
        // cut. A green part of the subject (a lollipop stripe, a jade medallion) is farther off.
        const far = Math.max(Math.abs(data[i] - S[0]), Math.abs(data[i + 1] - S[1]), Math.abs(data[i + 2] - S[2]));
        aT *= 1 - (1 - smooth(SCREEN_NEAR, SCREEN_FAR, far)) * (1 - smooth(.25, .5, under[p] / 255));
      }
      if (aT <= 0) continue;
      // Not a plain over: both cuts hold the same edge coverage, and stacking them thickened the
      // outline. The light adds only the opacity the subject does not already give.
      const a = Math.max(aT, under[p] / 255), aB = a - aT;
      // Where the 光效 on cut kept white or grey material solid and only took a little screen cast
      // out of it (pale cloth gone greenish), that colour stands; on a coloured part (mint, jade)
      // the change is damage.
      if (under[p] >= 250 && out[i + key] <= data[i + key] && data[i + key] - out[i + key] <= 40
        && Math.min(data[i], data[i + o2]) >= .85 * Math.max(data[i], data[i + o2], 1)
        && Math.abs(out[i] - data[i]) <= 6 && Math.abs(out[i + o2] - data[i + o2]) <= 6) { out[i + 3] = under[p] = 255; continue; }
      // Inside the subject the mask is often a little under full (.8-.9), and the opacity the 光效 on
      // cut adds there came in its colour, which on the subject is the damage (grey/olive patches on a
      // lollipop's green stripe and at a feather's root, user 2026-12-08). There it takes the
      // subject's colour; outside the subject, and where the subject was cut as screen or glass,
      // it stays the light's.
      const sub = smooth(.3, .7, alpha[p] / 255) * (aT / own);
      for (let c = 0; c < 3; c++) out[i + c] = Math.round((top[i + c] * aT + (out[i + c] * (1 - sub) + top[i + c] * sub) * aB) / a);
      under[p] = out[i + 3] = Math.round(a * 255);
    }
    return result;
  }
  const SCREEN_NEAR = 24, SCREEN_FAR = 48;

  // A faint haze round the subject that is only the screen a little lighter and nearer the next hue
  // (a green screen gone cyan by a pale ring, DivinePower's staff; user 2026-12-07 「青色这个是脏的」)
  // is not light: a light lifts the far channel too (red, for green and blue screens alike). Only
  // the faint part away from any substantial glow goes; a real cyan glow has a strong core nearby.
  function dropScreenTint(frame, result, options) {
    const kind = result.screen?.kind;
    if (kind !== "green" && kind !== "blue" || !result.screen.rgb) return result;
    const { width: w, height: h, data } = frame, n = w * h;
    const mask = subjectOpacity(options.subjectMask, w, h);
    if (!mask) return result;
    const S = result.screen.rgb, key = kind === "green" ? 1 : 2, near = kind === "green" ? 2 : 1, far = 0, FAINT = 96;
    // A cool cast shadow also lifts blue, but it darkens the screen channel; the haze keeps it.
    // A real glow reaches out from its bright part without a break: whatever lit pixels outside the
    // subject connect to a strong one belong to it (the cyan glow round green_win's gem).
    const lit = new Uint8Array(n), queue = new Int32Array(n); let tail = 0;
    // Seeds are strong light of that same tint (a cyan glow): a pale rim light beside the haze lifts
    // red as well and does not vouch for it.
    const tint = (i) => { const ln = data[i + near] - S[near], lf = data[i + far] - S[far]; return ln > 0 && lf < .35 * ln && data[i + key] >= S[key] - 12; };
    for (let p = 0; p < n; p++) if (mask[p] < .1 && result.alpha[p] >= 96 && tint(p * 4)) { lit[p] = 1; queue[tail++] = p; }
    for (let k = 0; k < tail; k++) {
      const p = queue[k], x = p % w, y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy, q = yy * w + xx;
        if (xx >= 0 && xx < w && yy >= 0 && yy < h && !lit[q] && mask[q] < .1 && result.alpha[q] > 0) { lit[q] = 1; queue[tail++] = q; }
      }
    }
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      const a = result.alpha[p];
      if (!a || a >= FAINT || mask[p] >= .1 || lit[p]) continue;
      if (!tint(i)) continue;
      result.alpha[p] = 0; result.data[i] = result.data[i + 1] = result.data[i + 2] = result.data[i + 3] = 0;
    }
    return result;
  }

  // AI抠图 with 光效透明保留 on takes the same 去底/羽化/修边 as 光效 off (user 2026-12-07), on the
  // subject and its shadow: a glow is a field of faint pixels and the sliders would thin, soften and
  // shrink it as if it were the edge. Outside the mask, the glow (near a substantial light, or
  // farther from the subject than any slider reaches, and not dark like a shadow) keeps the matte.
  function untunedPixels(frame, result, options) {
    const { width: w, height: h } = frame, n = w * h;
    const mask = subjectOpacity(options.subjectMask, w, h);
    if (!mask) return null;
    const kind = result.screen?.kind, keep = new Uint8Array(n), solid = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (mask[p] >= .5) solid[p] = 1;
    const reach = nearestSeeds(solid, w, h).distance;
    const zone = kind === "green" || kind === "blue"
      ? lightZone(frame.data, mask, result.alpha, result.screen.rgb, 0, kind === "blue" ? 1 : 2, w, h) : null;
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      if (solid[p] || !result.alpha[p]) continue;
      if (Math.max(result.data[i], result.data[i + 1], result.data[i + 2]) <= 64) continue;
      if ((zone && zone[p]) || reach[p] > 12) keep[p] = 1;
    }
    return keep;
  }

  // 保留投影 with 光效透明保留 off (user 2026-12-07): the cut is the AI mask, which holds the subject
  // and not its shadow on the floor, so the shadow was always gone. Outside the mask a pixel that
  // darkens the screen without adding light of its own is shade: black, as opaque as the share of
  // the screen's light it blocks (the rule the 光效 on matte uses for a shadow). Returns the alpha
  // with the shadow added and the shadow's own opacity (for decolorFrame's colour), or null.
  function shadowUnderMask(frame, alpha, options = {}) {
    const { width: w, height: h, data } = frame || {};
    if (!data || !alpha || alpha.length !== w * h) return null;
    const screen = options.screen || detectScreen(frame), kind = screen && (screen.kind || screenKind(screen.rgb));
    if (kind !== "green" && kind !== "blue") return null;
    const mask = subjectOpacity(options.subjectMask, w, h);
    if (!mask) return null;
    const rows = chromaScreenRows(frame, screen), key = kind === "blue" ? 2 : 1, c0 = 0, c1 = key === 1 ? 2 : 1;
    // Read over a few pixels: the video's grain made a per-pixel reading ragged and broken at the
    // shadow's faint edge, where the 光效 on matte has it smooth.
    const n = w * h, stride = w + 1, sumA = new Float64Array(stride * (h + 1)), sumE = new Float64Array(stride * (h + 1)), sumW = new Float64Array(stride * (h + 1));
    for (let y = 0; y < h; y++) {
      let ra = 0, re = 0, rw = 0;
      const B = rows.subarray(y * 3, y * 3 + 3);
      for (let x = 0; x < w; x++) {
        const p = y * w + x, i = p * 4;
        if (mask[p] < .5) {
          ra += clamp(1 - data[i + key] / 255 / Math.max(.1, B[key]));
          re += Math.max(data[i + c0] / 255 - B[c0], data[i + c1] / 255 - B[c1]); rw++;
        }
        const k = (y + 1) * stride + x + 1, u = y * stride + x + 1;
        sumA[k] = ra + sumA[u]; sumE[k] = re + sumE[u]; sumW[k] = rw + sumW[u];
      }
    }
    const r = Math.max(2, Math.round(Math.min(w, h) / 300)), R = r * 4;
    const box = (s, x0, y0, x1, y1) => s[y1 * stride + x1] - s[y0 * stride + x1] - s[y1 * stride + x0] + s[y0 * stride + x0];
    const out = new Uint8ClampedArray(alpha), shadow = new Uint8ClampedArray(n);
    let any = false;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (mask[p] >= .5) continue;
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      const count = box(sumW, x0, y0, x1, y1);
      if (!count) continue;
      const absorb = box(sumA, x0, y0, x1, y1) / count;
      // Whether this is shade at all is read over a wider area, so the faint tail of a shadow is
      // kept or dropped as a whole, not in specks where the grain crosses the line.
      const X0 = Math.max(0, x - R), X1 = Math.min(w, x + R + 1), Y0 = Math.max(0, y - R), Y1 = Math.min(h, y + R + 1), wide = box(sumW, X0, Y0, X1, Y1);
      const area = box(sumA, X0, Y0, X1, Y1) / wide, glow = box(sumE, X0, Y0, X1, Y1) / wide;
      const s = Math.round(Math.max(0, absorb) * smooth(.012, .04, area) * (1 - smooth(0, .04, glow - area * .5)) * 255);
      if (s <= out[p]) continue;
      out[p] = shadow[p] = s; any = true;
    }
    return any ? { alpha: out, shadow } : null;
  }

  function untouched(frame) {
    const data = new Uint8ClampedArray(frame.data), alpha = new Uint8ClampedArray(frame.width * frame.height);
    for (let p = 0; p < alpha.length; p++) alpha[p] = data[p * 4 + 3];
    return { width: frame.width, height: frame.height, data, alpha, screen: null };
  }

  const floorAlpha = (value, floor) => Math.round(clamp((value / 255 - floor * .5) / (1 - floor * .5)) * 255);

  // One 3x3 min (shrink) or max (grow) pass. Growing copies the colour of the neighbour that
  // gives the alpha, so new edge pixels carry the subject's colour, not the cleared black.
  function morphPass(alpha, rgb, w, h, grow) {
    const nextAlpha = new Uint8ClampedArray(alpha.length), nextRgb = rgb && new Uint8ClampedArray(rgb.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      let best = alpha[p], from = p;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
        const q = yy * w + xx;
        if (grow ? alpha[q] > best : alpha[q] < best) { best = alpha[q]; from = grow ? q : from; }
      }
      nextAlpha[p] = best;
      if (nextRgb) for (let c = 0; c < 3; c++) nextRgb[p * 3 + c] = rgb[from * 3 + c];
    }
    return { alpha: nextAlpha, rgb: nextRgb };
  }

  // Whole pixels, then the fraction as an eased blend with one more pass (the AI 修边's rule).
  function trimEdge(alpha, rgb, w, h, amount) {
    const size = Math.min(10, Math.abs(Number(amount) || 0)), whole = Math.floor(size), grow = amount > 0;
    let cur = { alpha, rgb };
    for (let n = 0; n < whole; n++) cur = morphPass(cur.alpha, cur.rgb, w, h, grow);
    const part = 1 - (1 - (size - whole)) ** 2;
    if (part < 1e-6) return cur;
    const next = morphPass(cur.alpha, cur.rgb, w, h, grow), out = new Uint8ClampedArray(alpha.length), outRgb = rgb && new Uint8ClampedArray(rgb.length);
    for (let p = 0; p < out.length; p++) {
      const a0 = cur.alpha[p] * (1 - part), a1 = next.alpha[p] * part;
      out[p] = Math.round(a0 + a1);
      if (outRgb) for (let c = 0; c < 3; c++) outRgb[p * 3 + c] = Math.round((cur.rgb[p * 3 + c] * a0 + next.rgb[p * 3 + c] * a1) / Math.max(1e-6, a0 + a1));
    }
    return { alpha: out, rgb: outRgb };
  }

  // Softens the outline only: the subject's footprint (alpha > 8) is blurred (two box passes per
  // axis, close to a gaussian) and the alpha fades over the last few pixels inside it. Inside
  // detail and colour stay as they are; blurring a glow's alpha would blur the glow itself.
  function featherEdge(alpha, rgb, w, h, radius) {
    const r = Math.round(Math.min(10, Math.max(0, Number(radius) || 0)));
    if (!r) return { alpha, rgb };
    let buf = new Float32Array(w * h), tmp = new Float32Array(w * h);
    for (let p = 0; p < buf.length; p++) buf[p] = alpha[p] > 8 ? 1 : 0;
    const pass = (src, dst, horizontal) => {
      const outer = horizontal ? h : w, inner = horizontal ? w : h, span = 2 * r + 1;
      for (let o = 0; o < outer; o++) {
        const at = i => horizontal ? o * w + i : i * w + o;
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += src[at(Math.min(inner - 1, Math.max(0, i)))];
        for (let i = 0; i < inner; i++) {
          dst[at(i)] = sum / span;
          sum += src[at(Math.min(inner - 1, i + r + 1))] - src[at(Math.max(0, i - r))];
        }
      }
    };
    for (let k = 0; k < 2; k++) { pass(buf, tmp, true); pass(tmp, buf, false); }
    const out = new Uint8ClampedArray(alpha.length);
    for (let p = 0; p < out.length; p++) out[p] = Math.round(alpha[p] * clamp(2 * buf[p] - .5));
    return { alpha: out, rgb };
  }

  function tuneResult(result, tune) {
    const floor = clamp(Number(tune.floor) / 100 || 0), trim = Number(tune.trim) || 0, feather = Number(tune.feather) || 0;
    if (!floor && !trim && !feather) return result;
    const { width: w, height: h, data } = result, rgb = new Uint8ClampedArray(w * h * 3);
    let alpha = result.alpha;
    if (floor) alpha = alpha.map(value => floorAlpha(value, floor));
    for (let p = 0; p < alpha.length; p++) for (let c = 0; c < 3; c++) rgb[p * 3 + c] = data[p * 4 + c];
    let cur = trim ? trimEdge(alpha, rgb, w, h, trim) : { alpha, rgb };
    if (feather) cur = featherEdge(cur.alpha, cur.rgb, w, h, feather);
    for (let p = 0, i = 0; p < cur.alpha.length; p++, i += 4) {
      result.alpha[p] = data[i + 3] = cur.alpha[p];
      for (let c = 0; c < 3; c++) data[i + c] = cur.alpha[p] ? cur.rgb[p * 3 + c] : 0;
    }
    return result;
  }

  // AI抠图 with 光效透明保留 off works on the AI mask alone (colour is the source): the same
  // 去底 and 羽化 on the mask; its 修边 stays the bundle's own.
  function tuneMask(mask, width, height, tune = {}) {
    const floor = clamp(Number(tune.floor) / 100 || 0);
    let alpha = floor ? Uint8ClampedArray.from(mask, value => floorAlpha(value, floor)) : new Uint8ClampedArray(mask);
    if (Number(tune.feather) > 0) alpha = featherEdge(alpha, null, width, height, tune.feather).alpha;
    return alpha;
  }

  // The screen most frames agree on (kind by majority, colour by per-channel median).
  function detectSequenceScreen(frames) {
    const list = Array.from(frames || []).filter(Boolean), step = Math.max(1, Math.floor(list.length / 24)), byKind = new Map();
    for (let i = 0; i < list.length; i += step) {
      const screen = detectScreen(list[i]);
      if (screen) byKind.set(screen.kind, [...(byKind.get(screen.kind) || []), screen.rgb]);
    }
    const [kind, colours] = [...byKind].sort((a, b) => b[1].length - a[1].length)[0] || [];
    if (!kind) return null;
    const rgb = [0, 1, 2].map(c => colours.map(v => v[c]).sort((a, b) => a - b)[Math.floor(colours.length / 2)]);
    return { rgb, kind };
  }

  function matteScreen(frame, options) {
    const detected = options.screen || detectScreen(frame) || options.fallbackScreen;
    if (!detected) return null;
    const kind = detected.kind || screenKind(detected.rgb);
    if (!kind) return null;
    const screen = { ...detected, kind };
    // 边缘净化 is a post-pass on the chroma result; off, every byte is unchanged.
    const polish = r => options.cleanEdges ? cleanEdges(frame, r, options) : r;
    // The same frame without the AI mask (what 色键抠图 gives), for light the mask covers.
    const plainOf = () => matteScreen(frame, { ...options, screen, subjectMask: null, requireSubjectMask: false, cleanEdges: false, edgeDecolor: false, preserveShadow: true });
    if ((kind === "black" || kind === "white") && options.requireSubjectMask && !options.subjectMask?.data) return null;
    if (kind === "black" || kind === "white") return finishShadow(frame, matteNeutral(frame, screen, options), options);
    if (kind === "green") {
      const refined = refineChromaMaterial(frame, matteGreen(frame, { ...options, screen }), options);
      const before = options.cleanEdges && refined ? { data: new Uint8ClampedArray(refined.data), alpha: new Uint8ClampedArray(refined.alpha) } : null;
      return dropSpecks(frame, finishShadow(frame, rimFollowsMask(frame, decolorEdges(frame, lightThroughSubject(frame, solidLitSubject(frame, subjectByMask(frame, polish(refined), options, before), options, before), options, plainOf, before), options), options), options), options);
    }
    // Reuse the validated chroma/glow solution with blue and green exchanged.
    const swapped = new Uint8ClampedArray(frame.data);
    for (let i = 0; i < swapped.length; i += 4) [swapped[i + 1], swapped[i + 2]] = [swapped[i + 2], swapped[i + 1]];
    // ImageData dimensions are prototype accessors in Chromium, so spreading
    // it drops width/height and produces an empty blue-screen alpha plane.
    const result = matteGreen({ width: frame.width, height: frame.height, data: swapped }, { ...options, screen: { ...screen, rgb: [screen.rgb[0], screen.rgb[2], screen.rgb[1]] } });
    for (let i = 0; i < result.data.length; i += 4) [result.data[i + 1], result.data[i + 2]] = [result.data[i + 2], result.data[i + 1]];
    result.screen = screen;
    const refined = refineChromaMaterial(frame, result, options);
    const before = options.cleanEdges && refined ? { data: new Uint8ClampedArray(refined.data), alpha: new Uint8ClampedArray(refined.alpha) } : null;
    return dropSpecks(frame, finishShadow(frame, rimFollowsMask(frame, decolorEdges(frame, lightThroughSubject(frame, solidLitSubject(frame, subjectByMask(frame, polish(refined), options, before), options, before), options, plainOf, before), options), options), options), options);
  }

  function nearestSeeds(seeds, w, h) {
    const owner = new Int32Array(w * h), distance = new Float32Array(w * h);
    owner.fill(-1); distance.fill(1e6);
    for (let p = 0; p < owner.length; p++) if (seeds[p]) { owner[p] = p; distance[p] = 0; }
    const visit = (p, q, step) => { const d = distance[q] + step; if (d < distance[p]) { distance[p] = d; owner[p] = owner[q]; } };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (!distance[p]) continue;
      if (x) visit(p, p - 1, 1);
      if (y) { visit(p, p - w, 1); if (x) visit(p, p - w - 1, 1.414); if (x + 1 < w) visit(p, p - w + 1, 1.414); }
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const p = y * w + x;
      if (!distance[p]) continue;
      if (x + 1 < w) visit(p, p + 1, 1);
      if (y + 1 < h) { visit(p, p + w, 1); if (x) visit(p, p + w - 1, 1.414); if (x + 1 < w) visit(p, p + w + 1, 1.414); }
    }
    return { owner, distance };
  }

  const sequenceMaterials = new WeakMap();
  const preparedFrameReaders = new WeakMap();
  function referenceFrameIndices(frames) {
    const indices=[...frames.keys()].sort((a,b)=>a-b),step=Math.max(1,Math.floor(indices.length/16));
    return indices.filter((_,index)=>index%step===0);
  }
  function prepareSequenceReference(sequence) {
    if(!referenceFrameIndices(sequence.frames).every(index=>sequence.masks.has(index)))throw Error('Sequence reference masks are incomplete');
    const profile=sequenceMaterial(sequence);
    sequenceMaterials.set(sequence.frames,{maskCount:sequence.frames.size,profile});
    return profile;
  }
  function registerPreparedFrame(frame,reader) {
    preparedFrameReaders.set(frame.data,reader);
    return ()=>{if(preparedFrameReaders.get(frame.data)===reader)preparedFrameReaders.delete(frame.data);};
  }
  function samplePlane(data, w, h, x, y, channels, channel) {
    x = clamp(x, 0, w - 1); y = clamp(y, 0, h - 1);
    const ix = Math.floor(x), iy = Math.floor(y), jx = Math.min(ix + 1, w - 1), jy = Math.min(iy + 1, h - 1), fx = x - ix, fy = y - iy;
    return (data[(iy * w + ix) * channels + channel] * (1 - fx) + data[(iy * w + jx) * channels + channel] * fx) * (1 - fy)
      + (data[(jy * w + ix) * channels + channel] * (1 - fx) + data[(jy * w + jx) * channels + channel] * fx) * fy;
  }
  // The clip owns the reference, so seeking, replay and export use the same
  // material. Never make a preview depend on whichever frame ran previously.
  function sequenceMaterial(sequence) {
    const frames = sequence?.frames, masks = sequence?.masks;
    if (!frames?.size || !masks?.size || frames.size < 2) return null;
    const cached = sequenceMaterials.get(frames);
    if (cached && cached.maskCount === masks.size) return cached.profile;
    const entries = [...frames.entries()].sort((a, b) => a[0] - b[0]), candidates = [];
    const mw = sequence.maskWidth, mh = sequence.maskHeight;
    if (!(mw > 0 && mh > 0)) return null;
    // The light's hue is learned once for the clip (bright emission outside the subject in the
    // sampled frames): per-frame learning made a glow gold on bright frames and yellow-green or
    // dark on the frames with too little opaque light to learn from.
    const lightHue = newHueBins(); let lightSamples = 0;
    for (let j = 0; j < entries.length; j += Math.max(1, Math.floor(entries.length / 16))) {
      const [index, entry] = entries[j], f = entry.frame, mask = masks.get(index), screen = detectScreen(f);
      if (!f?.data || !mask || !screen || !['green', 'blue'].includes(screen.kind)) continue;
      const w = Math.min(270, f.width), h = Math.round(f.height * w / f.width), key = screen.kind === 'green' ? 1 : 2, other = key === 1 ? 2 : 1;
      const rgb = new Float32Array(w * h * 3), coverage = new Float32Array(w * h), hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
      let light = 0, pale = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const p = y * w + x, sx = (x + .5) * f.width / w - .5, sy = (y + .5) * f.height / h - .5;
        for (let c = 0; c < 3; c++) rgb[p * 3 + c] = samplePlane(f.data, f.width, f.height, sx, sy, 4, c) / 255;
        const m = coverage[p] = samplePlane(mask, mw, mh, (x + .5) * mw / w - .5, (y + .5) * mh / h - .5, 1, 0) / 255;
        const r = rgb[p * 3], g = rgb[p * 3 + key], b = rgb[p * 3 + other], low = Math.min(r, g, b), high = Math.max(r, g, b);
        if (m < .05) {
          light += Math.max(0, r - screen.rgb[0] / 255, b - screen.rgb[other] / 255) ** 2;
          if (Math.max(r - screen.rgb[0] / 255, b - screen.rgb[other] / 255) > .16 && Math.max(r, b) >= .75) {
            addHueSample(lightHue, r, b, g, g < .98 ? smooth(.03, .07, g - screen.rgb[key] / 255) : 0); lightSamples++;
          }
        }
        if (m > .99 && low > .65 && high > .78 && high - low < .25 && g - (r + b) / 2 < .01) {
          pale++; for (let c = 0; c < 3; c++) hist[c][Math.round(rgb[p * 3 + c] * 255)]++;
        }
      }
      if (pale < 12) continue;
      const palette = hist.map(a => { let sum = 0; for (let v = 0; v < 256; v++) { sum += a[v]; if (sum >= pale / 2) return v / 255; } return 1; });
      candidates.push({index, frame:f, screen, w, h, rgb, coverage, palette, score:light / (w * h), key, other});
    }
    // Prefer an early frame among similarly unlit candidates. A few codec
    // pixels must not make the reference change to an unrelated later pose.
    const minimum = Math.min(...candidates.map(c => c.score));
    const ref = candidates.find(c => c.score <= minimum * 1.15 + .0001);
    let profile = null;
    if (ref) {
      const support = new Float32Array(ref.w * ref.h), seeds = new Uint8Array(support.length), F = ref.palette;
      for (let p = 0; p < support.length; p++) {
        const r = ref.rgb[p * 3], g = ref.rgb[p * 3 + ref.key], b = ref.rgb[p * 3 + ref.other];
        const similarity = Math.abs(r * F[ref.other] - b * F[0]) / Math.max(.02, Math.hypot(r,b) * Math.hypot(F[0],F[ref.other]));
        const a = (r / F[0] + Math.max(0, b - ref.screen.rgb[ref.other]/255) / Math.max(.1,F[ref.other]-ref.screen.rgb[ref.other]/255)) / 2;
        support[p] = smooth(.4,.9,ref.coverage[p]) * smooth(.035,.12,g - (r+b)*F[ref.key]/Math.max(.1,F[0]+F[ref.other]))
          * (1-smooth(.12,.3,similarity)) * smooth(.10,.23,Math.min(r,b)) * (1-smooth(.82,.98,a));
        if (support[p] > .2) seeds[p] = 1;
      }
      profile = {...ref, support, distance:nearestSeeds(seeds,ref.w,ref.h).distance, rows:chromaScreenRows(ref.frame,ref.screen)};
    }
    if (lightSamples) profile = {...(profile || {}), lightHue};
    sequenceMaterials.set(frames, {maskCount:masks.size, profile});
    return profile;
  }

  function materialMotion(frame, coverage, ref) {
    if (!ref || frame.width !== ref.frame.width || frame.height !== ref.frame.height) return null;
    const {w,h,key,other}=ref, step=5, gw=Math.ceil((w-1)/step)+1, gh=Math.ceil((h-1)/step)+1;
    const field=new Float32Array(gw*gh*3), sparkle=new Float32Array(gw*gh), current=new Float32Array(w*h*3), mask=new Float32Array(w*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const p=y*w+x,sx=(x+.5)*frame.width/w-.5,sy=(y+.5)*frame.height/h-.5;
      for(let c=0;c<3;c++)current[p*3+c]=samplePlane(frame.data,frame.width,frame.height,sx,sy,4,c)/255;
      mask[p]=samplePlane(coverage,frame.width,frame.height,sx,sy,1,0);
    }
    const offsets=[-4,-2,0,2,4],radius=10,delta0=new Float64Array(25),delta1=new Float64Array(25);
    for(let gy=0;gy<gh;gy++)for(let gx=0;gx<gw;gx++){
      const x=Math.min(w-1,gx*step),y=Math.min(h-1,gy*step),p=y*w+x,fi=(gy*gw+gx)*3;
      if(x<radius+5||y<radius+5||x>=w-radius-5||y>=h-radius-5||mask[p]<.3||ref.distance[p]>radius)continue;
      let best=Infinity,bx=0,by=0,lastSparkle=0;
      const cost=(dx,dy)=>{
        if(ref.support[(y+dy)*w+x+dx]<.04)return Infinity;
        let s0=0,s1=0,sq=0,md=0,k=0;
        for(const oy of offsets)for(const ox of offsets){
          const a=(y+oy)*w+x+ox,b=(y+dy+oy)*w+x+dx+ox;
          const d0=current[a*3]-ref.rgb[b*3],d1=current[a*3+other]-ref.rgb[b*3+other];
          s0+=d0;s1+=d1;sq+=d0*d0+d1*d1;delta0[k]=d0;delta1[k++]=d1;md+=(mask[a]-ref.coverage[b])**2;
        }
        // Estimate the shared lighting change robustly: a few animated
        // sparks are photometric outliers, not displacement of the fabric.
        const mean0=s0/25,mean1=s1/25;let weightSum=0,robust0=0,robust1=0,peaks=0;
        const peak=k=>smooth(.05,.16,delta0[k]-mean0+delta1[k]-mean1)*smooth(-.03,.005,Math.min(delta0[k]-mean0,delta1[k]-mean1));
        for(let k=0;k<25;k++){
          const hot=peak(k),weight=1-hot*(1-1/(1+((delta0[k]-mean0)**2+(delta1[k]-mean1)**2)/.0025));
          peaks+=hot;
          robust0+=delta0[k]*weight;robust1+=delta1[k]*weight;weightSum+=weight;
        }
        robust0/=weightSum;robust1/=weightSum;let error=0;
        for(let k=0;k<25;k++){
          const e=(delta0[k]-robust0)**2+(delta1[k]-robust1)**2,hot=peak(k);
          error+=e*(1-hot)+Math.min(e,.0036)*hot;
        }
        // Broad changing light and real folds keep the ordinary matcher.
        // Downweight only sparse positive peaks, never dark material edges.
        lastSparkle=smooth(.1,1,peaks)*(1-smooth(3,7,peaks))*(1-smooth(.025,.08,Math.max(robust0,robust1)));
        const ordinary=Math.max(0,sq/25-mean0*mean0-mean1*mean1);
        return ordinary*(1-lastSparkle)+error/25*lastSparkle+md*.02/25+(dx*dx+dy*dy)*.00003;
      };
      for(let dy=-radius;dy<=radius;dy+=2)for(let dx=-radius;dx<=radius;dx+=2){const c=cost(dx,dy);if(c<best){best=c;bx=dx;by=dy;}}
      const cx=bx,cy=by;for(let dy=cy-1;dy<=cy+1;dy++)for(let dx=cx-1;dx<=cx+1;dx++){const c=cost(dx,dy);if(c<best){best=c;bx=dx;by=dy;}}
      // Refine a well-defined match continuously. One low-resolution pixel
      // can span four source pixels; rounding the match made translucent
      // folds jump when their best match crossed a pixel boundary.
      const fractional=(lo,hi)=>{
        const curvature=lo+hi-2*best;
        return Number.isFinite(curvature)&&curvature>1e-8 ? clamp((lo-hi)/(2*curvature),-.5,.5) : 0;
      };
      const fx=fractional(cost(bx-1,by),cost(bx+1,by)),fy=fractional(cost(bx,by-1),cost(bx,by+1));
      cost(bx,by);sparkle[gy*gw+gx]=lastSparkle;
      field[fi]=(bx+fx)*frame.width/w;field[fi+1]=(by+fy)*frame.height/h;field[fi+2]=1-smooth(.0015,.012,best);
    }
    // A passing sparkle can pull one patch away from the surrounding fold.
    // Stabilize only interior matches; leave unsupported/occluded boundaries
    // alone and never mix pixels or light between successive video frames.
    const stable=new Float32Array(field);
    for(let gy=1;gy<gh-1;gy++)for(let gx=1;gx<gw-1;gx++){
      const i=(gy*gw+gx)*3;
      if(field[i+2]<.5||sparkle[gy*gw+gx]<.01)continue;
      let sx=0,sy=0,sum=0,count=0;
      for(let oy=-1;oy<=1;oy++)for(let ox=-1;ox<=1;ox++){
        const j=((gy+oy)*gw+gx+ox)*3;
        if(field[j+2]<.5)continue;
        const weight=field[j+2]/(1+ox*ox+oy*oy);
        sx+=field[j]*weight;sy+=field[j+1]*weight;sum+=weight;count++;
      }
      if(count>=7){const mix=.75*sparkle[gy*gw+gx];stable[i]=field[i]*(1-mix)+sx/sum*mix;stable[i+1]=field[i+1]*(1-mix)+sy/sum*mix;}
    }
    return {data:stable,w:gw,h:gh,step,scaleX:w/frame.width,scaleY:h/frame.height};
  }

  // Segmentation supplies material support, not the opacity of translucent
  // fabric or light. Infer pale material from visible cloth, and distinguish
  // screen absorption from emission before straight-alpha normalization.
  function refineChromaMaterial(frame, result, options) {
    const mask = options.subjectMask, mw = Number(mask?.width), mh = Number(mask?.height);
    if (!mask?.data || mask.data.length !== mw * mh || !mw || !mh) return result;
    const { width: w, height: h, data } = frame, n = w * h, out = result.data;
    const key = result.screen.kind === "blue" ? 2 : 1, c0 = 0, c1 = key === 1 ? 2 : 1;
    const rows = chromaScreenRows(frame, result.screen), coverage = new Float32Array(n);
    const solid = new Uint8Array(n), pale = new Uint8Array(n), lights = new Uint8Array(n), translucent = new Uint8Array(n);
    // What the chroma pass kept opaque on the mask's word is never refitted as fabric or contour
    // either (the fabric pass turned a kept veil hem teal).
    const kept = result.kept && result.kept.length === n ? result.kept : new Uint8Array(n);
    const population = new Uint32Array(h), hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    let count = 0, paleCount = 0, translucentCount = 0;
    if (mw === w && mh === h) {
      for (let y=0,p=0;y<h;y++) for (let x=0;x<w;x++,p++) {
        coverage[p] = mask.data[p] / 255;
        if (coverage[p] > .9) { population[y]++; count++; }
      }
    } else for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x, sx = clamp((x + .5) * mw / w - .5, 0, mw - 1), sy = clamp((y + .5) * mh / h - .5, 0, mh - 1);
      const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(mw - 1, x0 + 1), y1 = Math.min(mh - 1, y0 + 1), dx = sx - x0, dy = sy - y0;
      coverage[p] = ((mask.data[y0 * mw + x0] * (1 - dx) + mask.data[y0 * mw + x1] * dx) * (1 - dy)
        + (mask.data[y1 * mw + x0] * (1 - dx) + mask.data[y1 * mw + x1] * dx) * dy) / 255;
      if (coverage[p] > .9) { population[y]++; count++; }
    }
    if (!count) return result;
    const candidateReference = options.sequenceProfile || sequenceMaterial(options.sequence);
    const reference = candidateReference?.frame && candidateReference.screen.kind === result.screen.kind ? candidateReference : null, motion = materialMotion(frame, coverage, reference);
    const sequenceHue = candidateReference?.lightHue || null;
    let acc = 0, y0 = 0, y1 = h - 1;
    for (let y = 0; y < h; y++) { acc += population[y]; if (acc < count * .02) y0 = y; if (acc >= count * .98) { y1 = y; break; } }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x, i = p * 4, r = data[i + c0] / 255, b = data[i + c1] / 255, g = data[i + key] / 255;
      const high = Math.max(r, g, b), low = Math.min(r, g, b), m = coverage[p];
      const eroded = x > 2 && x < w - 3 && y > 2 && y < h - 3 && m > .985
        && coverage[p - 2] > .98 && coverage[p + 2] > .98 && coverage[p - w * 2] > .98 && coverage[p + w * 2] > .98;
      // A key-leaning colour the chroma pass kept opaque inside the mask core is the subject's own
      // material (purple scroll, teal collar); it is body, not something to refit or recolour.
      const keptByMask = g - Math.max(r, b) < .45 * (rows[y * 3 + key] - Math.max(rows[y * 3 + c0], rows[y * 3 + c1]));
      if (eroded && result.alpha[p] > 250 && (g - (r + b) / 2 < .015 || keptByMask) && !(low < .2 && g > .5)) solid[p] = 1;
      if (solid[p] && low > .65 && high > .78 && high - low < .25 && g - (r + b) / 2 < .01) {
        pale[p] = 1; paleCount++; for (let c = 0; c < 3; c++) hist[c][data[i + c]]++;
      }
      const radius = Math.max(3, Math.round(Math.min(w, h) / 100));
      // Translucent fabric shows the screen through it, so the chroma pass left it partly
      // transparent; an opaque key-leaning pixel (lilac parchment) is not fabric evidence.
      if (x > radius && x < w - radius && y > radius && y < h - radius && m > .9 && g - Math.max(r, b) > .10 && result.alpha[p] < 250
        && Math.min(r, b) > .1 && Math.min(r, b) / Math.max(r, b, .01) > .6
        && coverage[p - radius] > .85 && coverage[p + radius] > .85 && coverage[p - w * radius] > .85 && coverage[p + w * radius] > .85) {
        translucent[p] = 1; translucentCount++;
      }
      const bg = rows[y * 3 + key], absorb = clamp(1 - g / Math.max(bg, .1));
      const emit = Math.max(r - rows[y * 3 + c0], b - rows[y * 3 + c1]);
      if (m < .15 && emit > .16 && emit > absorb + .035) lights[p] = 1;
    }
    // A light effect outside the subject: thousands of strongly opaque emitting pixels (DivinePower
    // 7k-62k), against at most ~100 stray ones (feather tips the mask missed) in a plain clip.
    let litPixels = 0; for (let p = 0; p < n; p++) if (lights[p] && result.alpha[p] >= 128) litPixels++;
    const litFrame = litPixels >= Math.max(200, n * .0002);
    // Pixels within a few pixels of the AI subject are its contour (fur, a frame's edge), not shadow.
    const nearR = Math.max(3, Math.round(Math.min(w, h) / 200)), nearStride = w + 1, nearSum = new Int32Array(nearStride * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += coverage[y * w + x] > .02 ? 1 : 0; nearSum[(y + 1) * nearStride + x + 1] = row + nearSum[y * nearStride + x + 1]; } }
    const nearSubject = (x, y) => { const x0 = Math.max(0, x - nearR), x1 = Math.min(w, x + nearR + 1), y0 = Math.max(0, y - nearR), y1 = Math.min(h, y + nearR + 1);
      return nearSum[y1 * nearStride + x1] - nearSum[y0 * nearStride + x1] - nearSum[y1 * nearStride + x0] + nearSum[y0 * nearStride + x0] > 0; };
    const body = nearestSeeds(solid, w, h), fabric = paleCount && translucentCount > 8 ? nearestSeeds(pale, w, h) : null;
    const fabricSupport = fabric ? nearestSeeds(translucent, w, h) : null;
    const tintStride=w+1,tintIntegral=new Float32Array((w+1)*(h+1));
    for(let y=0;y<h;y++){
      let sum=0;for(let x=0;x<w;x++){
        const p=y*w+x,i=p*4,r=data[i]/255,g=data[i+key]/255,b=data[i+c1]/255;
        sum+=(out[i+3]>20&&g-(r+b)*.5>.025&&b>g*.55&&r<b*.85)?1:0;
        tintIntegral[(y+1)*tintStride+x+1]=sum+tintIntegral[y*tintStride+x+1];
      }
    }
    // Require a spatially broad emission outside the subject. A narrow screen
    // fringe may share a glow hue, but is not evidence for restoring it.
    const emission = new Uint8Array(n), emissionSeeds = new Uint8Array(n);
    const emissionRadius = Math.max(3, Math.round(Math.min(w,h)*.008));
    for(let p=0;p<n;p++){
      const i=p*4,row=Math.floor(p/w)*3;
      if(coverage[p]<.005 && result.alpha[p]>12 && data[i+key]/255>=rows[row+key]-.003
        && Math.max(data[i+c0]/255-rows[row+c0],data[i+c1]/255-rows[row+c1])>.10)emission[p]=1;
    }
    for(let y=emissionRadius;y<h-emissionRadius;y++)for(let x=emissionRadius;x<w-emissionRadius;x++){
      const p=y*w+x,r=emissionRadius;
      if(body.distance[p]>=24 && emission[p] && emission[p-r] && emission[p+r]
        && emission[p-r*w] && emission[p+r*w])emissionSeeds[p]=1;
    }
    const externalEmission=nearestSeeds(emissionSeeds,w,h);
    const lightBins = new Map();
    // Where a light is opaque outside the subject its key channel is the light's real hue. Faint
    // parts of the same light (same non-key hue) keep the screen's key channel as their own colour
    // after unassociation, so a gold glow came out yellow-green over any other backdrop. Learn the
    // key/non-key ratio per non-key hue from opaque emission; the faint pixels are capped to it.
    const hueBins = newHueBins(), hueMinimum = Math.max(40, n * .0001);
    for (let p = 0; p < n; p++) if (lights[p] && body.distance[p] > Math.max(5, Math.min(w, h) * .012)) {
      const i = p * 4, maximum = Math.max(out[i], out[i + 1], out[i + 2], 1), rgb = [out[i] / maximum, out[i + 1] / maximum, out[i + 2] / maximum];
      const id = rgb.reduce((v, c) => v * 6 + Math.round(c * 5), 0), bin = lightBins.get(id) || { count: 0, sum: [0, 0, 0] };
      bin.count++; for (let c = 0; c < 3; c++) bin.sum[c] += rgb[c];
      if (result.alpha[p] >= 230 && Math.max(out[i + c0], out[i + c1]) >= 32) {
        const hue = hueBins[hueIndex(out[i + c0], out[i + c1])];
        // A light added on top of the screen (sparkles, particles) leaves the key channel at the
        // screen's level, so the measured ratio would be the screen's green; only a light whose
        // key channel clearly exceeds the screen shows its own hue. Otherwise the key channel is
        // unknowable and the mean of the two non-key channels stands in for it.
        const row = Math.floor(p / w) * 3, own = data[i + key] < 250 ? smooth(.03, .07, data[i + key] / 255 - rows[row + key]) : 0;
        addHueSample(hueBins, out[i + c0], out[i + c1], out[i + key], own);
      }
      // For a calibrated shadow, estimate the separate light directly from
      // the source over its measured screen, before spill normalisation.
      const row=Math.floor(p/w)*3,opacity=Math.max(.005,...[c0,c1].map(c=>clamp((data[i+c]/255-rows[row+c])/Math.max(.1,1-rows[row+c]))));
      const tx=(p%w+.5)*(reference?.w||1)/w-.5,ty=(Math.floor(p/w)+.5)*(reference?.h||1)/h-.5;
      const referenceRgb=reference?[0,1,2].map(c=>samplePlane(reference.rgb,reference.w,reference.h,tx,ty,3,c)):null;
      const onShadow=referenceRgb&&referenceRgb[key]>Math.max(referenceRgb[c0],referenceRgb[c1])+.10&&referenceRgb[key]<reference.screen.rgb[key]/255*.965;
      bin.shadowSum ||= [0,0,0];bin.shadowCount ||= 0;
      if(!onShadow){bin.shadowCount++;for(let c=0;c<3;c++)bin.shadowSum[c]+=clamp((data[i+c]/255-(1-opacity)*rows[row+c])/opacity);}
      lightBins.set(id, bin);
    }
    const peakLightCount = Math.max(0, ...[...lightBins.values()].map(bin => bin.count));
    const selectedLights=[...lightBins.values()].filter(bin => bin.count >= Math.max(3, n * .000003, peakLightCount * .025)).filter(bin=>Math.max(...bin.sum)/bin.count>.9);
    const lightColors=selectedLights.map(bin=>bin.sum.map(v=>v/bin.count)),shadowLightColors=selectedLights.map(bin=>bin.shadowCount>=3?bin.shadowSum.map(v=>v/bin.shadowCount):null);
    // Learn a possible cast in the generated shadow from darkened screen
    // samples. This is a measured color, not a rule tied to gold/cyan effects.
    const shadowHist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    let shadowSamples = 0;
    for (let y = Math.floor(y0 + (y1 - y0) * .60); y < h; y++) {
      const B = rows.subarray(y * 3, y * 3 + 3);
      for (let x = 0; x < w; x++) {
      const p = y * w + x, i = p * 4, shade = 1 - data[i + key] / 255 / Math.max(.1, B[key]);
      if (coverage[p] > .01 || shade < .08 || shade > .65) continue;
      const u0 = Math.max(0, data[i + c0] / 255 - (1 - shade) * B[c0]), u1 = Math.max(0, data[i + c1] / 255 - (1 - shade) * B[c1]);
      if (Math.min(u0, u1) > .035 || Math.max(u0, u1) > .28 || Math.max(u0, u1) / shade > .85) continue;
      shadowSamples++; shadowHist[c0][Math.round(clamp(u0 / shade) * 255)]++; shadowHist[c1][Math.round(clamp(u1 / shade) * 255)]++;
      }
    }
    const shadowCast = [0, 0, 0];
    if (shadowSamples > 30) for (const c of [c0, c1]) {
      let sum = 0; for (let v = 0; v < 256; v++) { sum += shadowHist[c][v]; if (sum >= shadowSamples / 2) { shadowCast[c] = v / 255; break; } }
    }
    // Calibrate only absorption already present outside the reference subject.
    // Spatially measured shadow contamination is not a new emission colour.
    let shadowReference = reference?.shadowReference;
    if(reference && !shadowReference){
      const rw=reference.w,rh=reference.h,field=new Float32Array(rw*rh*4);
      // Each reference sample participates in 25 neighboring windows. Compute
      // its classification once, then retain the original summation order.
      const valid=new Uint8Array(rw*rh),shades=new Float64Array(rw*rh),u0s=new Float64Array(rw*rh),u1s=new Float64Array(rw*rh);
      for(let ry=0;ry<rh;ry++){
        const sy=(ry+.5)*h/rh-.5,B=[0,1,2].map(c=>samplePlane(reference.rows,1,h,0,sy,3,c));
        for(let rx=0;rx<rw;rx++){
          const p=ry*rw+rx;if(reference.coverage[p]>.01)continue;
          const C=reference.rgb.subarray(p*3,p*3+3),shade=clamp(1-C[key]/Math.max(.1,B[key]));
          if(shade<.035||shade>.65||Math.min(C[c0],C[c1])>.12||Math.max(C[c0],C[c1])>.38)continue;
          valid[p]=1;shades[p]=shade;u0s[p]=Math.max(0,C[c0]-(1-shade)*B[c0]);u1s[p]=Math.max(0,C[c1]-(1-shade)*B[c1]);
        }
      }
      for(let ry=2;ry<rh-2;ry++)for(let rx=2;rx<rw-2;rx++){
        let count=0,shadeSum=0,u0=0,u1=0;
        for(let oy=-2;oy<=2;oy++)for(let ox=-2;ox<=2;ox++){
          const p=(ry+oy)*rw+rx+ox;if(!valid[p])continue;
          count++;shadeSum+=shades[p];u0+=u0s[p];u1+=u1s[p];
        }
        if(count>=12){const i=(ry*rw+rx)*4;field[i+c0]=u0/shadeSum;field[i+c1]=u1/shadeSum;field[i+3]=smooth(.035,.10,shadeSum/count)*smooth(11,22,count);}
      }
      // Fill only a narrow unsupported boundary from neighbouring measured
      // shadow samples. Current-frame subject/absorption gates still apply.
      const seeds=new Uint8Array(rw*rh);for(let p=0;p<seeds.length;p++)if(field[p*4+3]>.98)seeds[p]=1;
      const near=nearestSeeds(seeds,rw,rh),filled=new Float32Array(field);
      for(let p=0;p<seeds.length;p++){
        const q=near.owner[p],d=near.distance[p];if(q<0||d>=8)continue;
        const support=1-smooth(2,8,d);if(support<=field[p*4+3])continue;
        for(let c=0;c<3;c++)filled[p*4+c]=field[q*4+c];filled[p*4+3]=support;
      }
      shadowReference=reference.shadowReference={data:filled,w:rw,h:rh};
    }
    const lightConfidence = (premul, exact = false) => {
      if (!lightColors.length) return 0;
      const maximum = Math.max(premul[0], premul[1], premul[2], .005);
      const r = premul[0] / maximum, g = premul[1] / maximum, b = premul[2] / maximum;
      let difference = 3;
      for (const color of lightColors) {
        const dr=r-color[0],dg=g-color[1],db=b-color[2];
        if (Math.max(Math.abs(dr),Math.abs(dg),Math.abs(db)) >= difference) continue;
        difference = Math.min(difference, Math.hypot(dr,dg,db));
      }
      return 1 - smooth(exact ? .08 : .2, exact ? .16 : .45, difference);
    };
    const palette = reference?.palette || hist.map(histogram => { let sum = 0; for (let v = 0; v < 256; v++) { sum += histogram[v]; if (sum >= paleCount / 2) return v / 255; } return .9; });
    let fabricPixels = 0, shadowPixels = 0, edgePixels = 0;
    // These scratch colors never escape a pixel iteration. Reuse them instead
    // of allocating colors and a closure millions of times per full-size frame.
    const C = [0, 0, 0], B = [0, 0, 0], P = [0, 0, 0];
    const shadowMix = [0, 0, 0], D = [0, 0, 0], S = [0, 0, 0], ep = [0, 0, 0];
    let a = 0;
    const combine = (opacity, premul, weight) => { a = a * (1 - weight) + opacity * weight; for (let c = 0; c < 3; c++) P[c] = P[c] * (1 - weight) + premul[c] * weight; };
    const groundStart = y0 + .42 * (y1 - y0), groundEnd = y0 + .64 * (y1 - y0);
    // Faint light is told from the screen by how much more it emits than it absorbs. Per pixel that
    // margin jumps between the video's compression blocks, so a glow was capped in some blocks and
    // not in the next: orange and gold squares in the pharaoh card's halo (user 2026-12-06, 不柔和).
    // The decision reads the margin over a small neighbourhood and fades in instead of switching.
    const gateR = Math.max(3, Math.round(Math.min(w, h) / 150)), gateStride = w + 1, gateSum = new Float64Array(gateStride * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        row += Math.max(data[i + c0] / 255 - rows[y * 3 + c0], data[i + c1] / 255 - rows[y * 3 + c1]) - clamp(1 - data[i + key] / 255 / Math.max(.1, rows[y * 3 + key]));
        gateSum[(y + 1) * gateStride + x + 1] = row + gateSum[y * gateStride + x + 1];
      }
    }
    const lightMargin = (x, y) => { const x0 = Math.max(0, x - gateR), x1 = Math.min(w, x + gateR + 1), y0 = Math.max(0, y - gateR), y1 = Math.min(h, y + gateR + 1);
      return (gateSum[y1 * gateStride + x1] - gateSum[y0 * gateStride + x1] - gateSum[y1 * gateStride + x0] + gateSum[y0 * gateStride + x0]) / ((x1 - x0) * (y1 - y0)); };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x, i = p * 4, m = coverage[p];
      if (!out[i + 3] && data[i + key] >= rows[y * 3 + key] * 255 - .25
        && Math.abs(data[i + c0] - rows[y * 3 + c0] * 255) < 4 && Math.abs(data[i + c1] - rows[y * 3 + c1] * 255) < 4) {
        out[i] = out[i + 1] = out[i + 2] = 0; continue;
      }
      // Light the mask happens to cover (a glowing ball at the subject's feet): bright, leaning to
      // the key, and of a hue that is seen as light outside the subject. It is handled as that
      // light below instead of staying an opaque screen-coloured blob.
      const peak = Math.max(data[i], data[i + 1], data[i + 2]);
      const coveredLight = m >= .15 && lightColors.length > 0 && out[i + 3] > 128 && peak > 153
        && Math.min(data[i], data[i + 1], data[i + 2]) < peak * .5 && data[i + key] > Math.max(data[i + c0], data[i + c1]) + 10
        && lightConfidence([out[i], out[i + 1], out[i + 2]]) > .5;
      if (!coveredLight && (kept[p] || (solid[p] && (!fabricSupport || fabricSupport.distance[p] >= Math.min(w, h) * .10)))) continue;
      a = out[i + 3] / 255;
      for (let c = 0; c < 3; c++) { C[c] = data[i + c] / 255; B[c] = rows[y * 3 + c]; P[c] = out[i + c] / 255 * a; }
      let materialWeight = 0;
      // White/lilac fabric is recognized by nearby opaque pale material and
      // agreement of the two non-key channels. No position or effect hue list.
      if (fabric && m > .06 && fabric.distance[p] < Math.min(w, h) * .24) {
        const F = palette;
        const d0 = F[c0] - B[c0], d1 = F[c1] - B[c1], u0 = C[c0] - B[c0], u1 = C[c1] - B[c1];
        const af = clamp((u0 * d0 + u1 * d1) / Math.max(.01, d0 * d0 + d1 * d1));
        const mismatch = Math.abs(u0 * d1 - u1 * d0) / Math.max(.01, Math.hypot(u0, u1) * Math.hypot(d0, d1));
        const cast = C[key] - (C[c0] + C[c1]) * F[key] / Math.max(.1, F[c0] + F[c1]);
        materialWeight = smooth(.06, .65, m) * smooth(.005, .06, cast) * (1 - smooth(.12, .40, mismatch))
          * (1 - smooth(Math.min(w, h) * .14, Math.min(w, h) * .24, fabric.distance[p]));
        materialWeight *= 1 - smooth(Math.min(w, h) * .035, Math.min(w, h) * .10, fabricSupport.distance[p]);
        if (Math.min(C[c0], C[c1]) < .05) materialWeight = 0;
        if (materialWeight > 0) {
          const fa = Math.min(af, m / .25), fp = F.map(v => v * fa);
          fp[c0]=clamp(C[c0]-(1-fa)*B[c0]);fp[c1]=clamp(C[c1]-(1-fa)*B[c1]);
          fp[key]=(fp[c0]+fp[c1])*F[key]/Math.max(.1,F[c0]+F[c1]);
          combine(fa, fp, materialWeight); if (materialWeight > .5) fabricPixels++;
        }
      }
      // A solid contour can occlude the reference fold. If this frame has no
      // evidence of translucent material here, keep that solid's own color
      // and alpha; surrounding patch agreement must not transplant the fold.
      // Preserve the existing reconstruction wherever material was detected.
      if (motion && m > .15 && (!solid[p] || materialWeight > .01)) {
        const mx=((x+.5)*motion.scaleX-.5)/motion.step,my=((y+.5)*motion.scaleY-.5)/motion.step;
        const confidence=samplePlane(motion.data,motion.w,motion.h,mx,my,3,2);
        if(confidence>.01){
          const rx=x+samplePlane(motion.data,motion.w,motion.h,mx,my,3,0),ry=y+samplePlane(motion.data,motion.w,motion.h,mx,my,3,1);
          const support=samplePlane(reference.support,reference.w,reference.h,(rx+.5)*motion.scaleX-.5,(ry+.5)*motion.scaleY-.5,1,0);
          const C0=[0,1,2].map(c=>samplePlane(reference.frame.data,w,h,rx,ry,4,c)/255),B0=[0,1,2].map(c=>samplePlane(reference.rows,1,h,0,ry,3,c));
          const F=palette,d0=F[c0]-B0[c0],d1=F[c1]-B0[c1];
          const baseAlpha=clamp(((C0[c0]-B0[c0])*d0+(C0[c1]-B0[c1])*d1)/Math.max(.01,d0*d0+d1*d1));
          const delta=C.map((v,c)=>v-C0[c]-(1-baseAlpha)*(B[c]-B0[c]));
          const strength=Math.max(0,delta[c0],delta[c1]),lightWeight=smooth(.012,.045,strength);
          // Only a measured change from the motion-matched unlit material
          // may borrow a light colour. The old per-frame colour guess also
          // recoloured unchanged cloth when an unrelated light appeared.
          if(strength>.012&&lightColors.length){
            const e0=Math.max(0,delta[c0]),e1=Math.max(0,delta[c1]);let sum=0,green=0;
            for(const color of lightColors){
              const distance=Math.abs(e0*color[c1]-e1*color[c0])/Math.max(.001,Math.hypot(e0,e1)*Math.hypot(color[c0],color[c1]));
              const weight=Math.exp(-distance*distance/.018),s=(e0*color[c0]+e1*color[c1])/Math.max(.01,color[c0]**2+color[c1]**2);
              sum+=weight;green+=weight*s*color[key];
            }
            const neutral=(e0+e1)*F[key]/Math.max(.1,F[c0]+F[c1]);
            delta[key]=(green+neutral*.08)/(sum+.08);
          }
          const fp=F.map(v=>v*baseAlpha);
          fp[c0]=clamp(C0[c0]-(1-baseAlpha)*B0[c0]);fp[c1]=clamp(C0[c1]-(1-baseAlpha)*B0[c1]);
          fp[key]=(fp[c0]+fp[c1])*F[key]/Math.max(.1,F[c0]+F[c1]);
          for(let c=0;c<3;c++)fp[c]=clamp(fp[c]+Math.max(0,delta[c])*lightWeight);
          const weight=confidence*support*smooth(.15,.8,m)*(1-smooth(.08,.22,-Math.min(delta[c0],delta[c1])))
            * (solid[p] ? smooth(.01,.06,materialWeight) : 1);
          if(weight>.01){combine(Math.max(baseAlpha,...fp),fp,weight);materialWeight=Math.max(materialWeight,weight);}
        }
      }
      // Re-estimate a narrow solid contour from adjacent foreground. This is
      // separate from fabric so a thin skirt is never eroded as an opaque edge.
      const q = body.owner[p], d = body.distance[p];
      // The two contour refits below re-estimate a solid's outline from the nearest solid colour. Deep
      // inside the AI subject there is no outline: a teal stripe next to gold read as gold mixed with
      // screen and came out as scattered 80-90% transparent specks. They only run near the mask edge.
      const inside = x > 3 && x < w - 4 && y > 3 && y < h - 4 && m > .985 && coverage[p - 3] > .98 && coverage[p + 3] > .98 && coverage[p - w * 3] > .98 && coverage[p + w * 3] > .98;
      // A measured external light that adds non-key energy without absorbing
      // the screen is emission, even beside a warm solid. Decide before any
      // contour fit can erase/recolour that evidence. Dark screen spill keeps
      // the existing cleanup, as do pixels protected by the subject mask.
      const emissionOwner=externalEmission.owner[p],emissionDistance=externalEmission.distance[p];
      let localEmission=0;
      if(q>=0 && d>0 && d<24 && m<.025 && a>0 && emissionOwner>=0 && emissionDistance<60){
        const j=emissionOwner*4,scale=Math.max(out[j],out[j+1],out[j+2],1),peak=Math.max(P[0],P[1],P[2],.005);
        localEmission=(1-smooth(36,60,emissionDistance))*(1-smooth(.08,.16,
          Math.hypot(P[0]/peak-out[j]/scale,P[1]/peak-out[j+1]/scale,P[2]/peak-out[j+2]/scale)));
      }
      const contourLight = localEmission>0 && q >= 0 && d > 0 && d < 24 && m < .025 && a > 0
        ? lightConfidence(P, true) * smooth(.03, .10, Math.max(C[c0]-B[c0],C[c1]-B[c1]))
          * (1-smooth(.005,.035,clamp(1-C[key]/Math.max(.1,B[key])))) * (1-smooth(.005,.025,m))*localEmission : 0;
      // Both refits read a key-leaning outline as the solid mixed with screen. A mix can never be
      // brighter than both of them in a non-key channel: such a pixel is a rim light on the
      // outline (the pale backlit edge of an arm), and recolouring it as the solid made it a soft
      // yellow fringe where 光效 off keeps a crisp light edge.
      const rimLit = q >= 0 && d > 0 && d < 18 && !inside ? 1 - smooth(.03, .07, Math.max(C[c0] - Math.max(data[q * 4 + c0] / 255, B[c0]), C[c1] - Math.max(data[q * 4 + c1] / 255, B[c1]))) : 1;
      if (q >= 0 && d > 0 && d < 9 && m > .01 && materialWeight < .2 && !inside) {
        const F = C.map((_, c) => data[q * 4 + c] / 255), delta = F.map((v, c) => v - B[c]);
        const fit = clamp(C.reduce((sum, v, c) => sum + (v - B[c]) * delta[c], 0) / Math.max(.01, delta.reduce((sum, v) => sum + v * v, 0)));
        const residual = Math.hypot(...C.map((v, c) => v - F[c] * fit - B[c] * (1 - fit)));
        const cast = C[key] - (C[c0] + C[c1]) * F[key] / Math.max(.08, F[c0] + F[c1]);
        const weight = (1 - smooth(.055, .18, residual)) * (1 - smooth(5, 9, d)) * smooth(.005, .045, cast) * (1-contourLight) * rimLit;
        if (weight > 0) { combine(fit, F.map(v => v * fit), weight); if (weight > .5) edgePixels++; }
      }
      // Generated rim contamination can include the neighbouring chroma
      // channel, so an RGB line fit alone rejects it. Use the uncontaminated
      // red channel only in a narrow solid contour. Broad coloured emission
      // has spatial support and must keep its original light solution.
      if(q>=0&&d>0&&d<18&&a>.005&&materialWeight<.2&&!inside){
        const F=[data[q*4]/255,data[q*4+1]/255,data[q*4+2]/255];
        const cast=C[key]-(C[c0]+C[c1])*F[key]/Math.max(.1,F[c0]+F[c1]);
        const radius=Math.max(4,Math.round(Math.min(w,h)/90)),x0=Math.max(0,x-radius),x1=Math.min(w,x+radius+1),y0=Math.max(0,y-radius),y1=Math.min(h,y+radius+1);
        const density=(tintIntegral[y1*tintStride+x1]-tintIntegral[y1*tintStride+x0]-tintIntegral[y0*tintStride+x1]+tintIntegral[y0*tintStride+x0])/((x1-x0)*(y1-y0));
        const redFit=clamp((C[0]-B[0])/Math.max(.1,F[0]-B[0]));
        const weight=smooth(.025,.11,cast)*(1-smooth(7,18,d))*(1-smooth(.22,.44,density))*smooth(.16,.4,F[0]-B[0])
          *(1-smooth(.02,.12,C[0]-C[c1]))*(1-smooth(1.05,1.35,redFit/Math.max(.01,a)))*(1-contourLight)*rimLit;
        if(weight>.01){const fit=Math.min(a,redFit);combine(fit,F.map(v=>v*fit),weight);edgePixels++;}
      }
      // Background-colored fringe immediately outside a solid is not a new
      // luminous outline. Retain hues actually observed in separate emission.
      if (m < .15 && d < 24 && q >= 0 && a > 0) {
        const F = P.map(v => v / Math.max(.005, a));
        const cast = F[key] - (F[c0] + F[c1]) * .5;
        const weight = smooth(.04, .2, cast) * (1 - smooth(.01, .15, m)) * (1 - smooth(10, 24, d)) * (1 - lightConfidence(P)) * (1-contourLight);
        if (weight > 0) combine(0, [0, 0, 0], weight);
      }
      // Neutral absorption retains the broad shadow opacity. Its tiny colored
      // residue must not be normalized into bright cyan/green RGB. Protect
      // observed emission near the same hue, including dim parts of a glow.
      if (m < .3 && y > groundStart) {
        const shade = clamp(1 - C[key] / Math.max(.1, B[key]));
        const dominance = (C[key] - Math.max(C[c0], C[c1])) / Math.max(.1, B[key] - Math.max(B[c0], B[c1]));
        const ground = smooth(groundStart, groundEnd, y);
        const rx=(x+.5)*(shadowReference?.w||1)/w-.5,ry=(y+.5)*(shadowReference?.h||1)/h-.5;
          const calibration=shadowReference ? samplePlane(shadowReference.data,shadowReference.w,shadowReference.h,rx,ry,4,3)*(1-smooth(.005,.025,m)) : 0;
          let weight = smooth(.005, .03, shade) * (calibration+(1-calibration)*smooth(.15, .4, dominance)) * (1 - smooth(.025, .22, m)) * ground;
        if (weight > 0) {
          for (let c = 0; c < 3; c++) {
            const v = shadowCast[c];
            shadowMix[c] = v*(1-calibration)+(shadowReference?samplePlane(shadowReference.data,shadowReference.w,shadowReference.h,rx,ry,4,c):v)*calibration;
            D[c] = C[c] - B[c]; S[c] = shadowMix[c] - B[c]; ep[c] = 0;
          }
          const ss = S[0]*S[0] + S[1]*S[1] + S[2]*S[2];
          let sa = clamp((D[0]*S[0] + D[1]*S[1] + D[2]*S[2]) / Math.max(.01, ss));
          let best = Math.hypot(D[0]-sa*S[0], D[1]-sa*S[1], D[2]-sa*S[2]);
          // Keep the same least-squares fit and operation order, without
          // allocating color/map/reduce arrays for every light at every pixel.
          const ds = D[0] * S[0] + D[1] * S[1] + D[2] * S[2];
          for (let j=0;j<lightColors.length;j++) {
            const color = lightColors[j], shadow = shadowLightColors[j];
            const r = color[0]*(1-calibration)+(shadow?.[0]??color[0])*calibration;
            const g = color[1]*(1-calibration)+(shadow?.[1]??color[1])*calibration;
            const b = color[2]*(1-calibration)+(shadow?.[2]??color[2])*calibration;
            const ll = r*r + g*g + b*b, sl = r*S[0] + g*S[1] + b*S[2];
            const dl = D[0]*r + D[1]*g + D[2]*b, det = ss * ll - sl * sl;
            if (det < .01) continue;
            let s = clamp((ds * ll - dl * sl) / det), e = clamp((dl * ss - ds * sl) / det);
            if(!shadow&&calibration>0){e*=1-calibration;s=clamp((ds-e*sl)/Math.max(.01,ss));}
            const er = D[0]-s*S[0]-e*r, eg = D[1]-s*S[1]-e*g, eb = D[2]-s*S[2]-e*b;
            // A vector's length cannot be smaller than any component. Reject
            // candidates that cannot beat the current fit before the costly
            // hypot, retaining the original norm and strict winning comparison.
            if (Math.max(Math.abs(er), Math.abs(eg), Math.abs(eb)) >= best) continue;
            const error = Math.hypot(er, eg, eb);
            if (error < best) { best = error; sa = s; ep[0] = r*e; ep[1] = g*e; ep[2] = b*e; }
          }
          weight *= 1 - smooth(.055, .14, best);
          // Faint true emission without absorption keeps its original solution.
          weight *= smooth(.006, .025, sa);
          weight *= calibration + (1-calibration)*smooth(.005, .055, sa - Math.max(...ep) * 1.2);
          const observedEmission = Math.max(0, C[c0] - B[c0], C[c1] - B[c1]);
          weight *= 1 - (1-calibration)*lightConfidence(P, true) * (1 - smooth(.85, 1.35, shade / Math.max(.005, observedEmission)));
          if (weight > 0) { combine(Math.max(sa, ...ep) * smooth(.003, .015, sa), ep, weight); if (weight > .5) shadowPixels++; }
        }
      }
      // Faint emission of a hue that is opaque elsewhere: cap its key channel to that hue.
      if ((m < .15 || coveredLight) && a > .004) {
        const f0 = P[c0] / a, f1 = P[c1] / a, fmax = Math.max(f0, f1);
        const emitC = Math.max(C[c0] - B[c0], C[c1] - B[c1]), absorbC = clamp(1 - C[key] / Math.max(.1, B[key]));
        const lit = fmax > .05 && emitC > absorbC ? smooth(.015, .055, Math.min(emitC - absorbC + .02, lightMargin(x, y))) : 0;
        if (lit > 0) {
          const a0 = a, q0 = P[0], q1 = P[1], q2 = P[2];
          // A light outside the subject: over green, an opaque yellow object and a translucent
          // orange light are the same pixel, and dominance-based opacity picked the object, so a
          // ray came out nearly opaque and darkened any brighter backdrop into an olive smear.
          // Take the least opacity that carries the non-key energy (the light at full brightness).
          const light = clamp(Math.max((C[c0] - B[c0]) / Math.max(.1, 1 - B[c0]), (C[c1] - B[c1]) / Math.max(.1, 1 - B[c1])));
          // Faded in: where the chroma opacity already carries the light (light ≈ a) its colour stays.
          // A hard switch here recoloured a glow block by block, gold where the two agreed to the last
          // digit and orange where they differed by a rounding step (the pharaoh card's halo).
          const take = smooth(.003, .03, a - light);
          if (take > 0) { a += (light - a) * take; for (const c of [c0, c1, key]) P[c] += (clamp(C[c] - (1 - a) * B[c]) - P[c]) * take; }
          // The key channel: the hue of the light where it is opaque, learned for the clip (or,
          // without a clip profile, for this frame). Only samples showing the light's own key above
          // the screen count, and a measured hue that is itself nearly the screen's (key >= .9 of
          // the strongest other channel) is the screen bleeding into the light, not a colour to
          // reproduce. Where no hue is measured the residual key stays, as the chroma pass left it:
          // the mean of the non-key channels standing in for sparkles added on top of the screen
          // turned Athena's yellow sparkles orange (user, 2026-10-14; 色键 and the pre-10/12 matte
          // keep the source's yellow). Only light the mask covers (coveredLight, the gold ball at
          // her feet that came out a green blob) still takes that mean.
          const bins = sequenceHue || hueBins, minimum = sequenceHue ? 40 : hueMinimum;
          const index = hueIndex(f0, f1), hue = bins[index], level = index % 6, side = index - level;
          const near = level > 0 && bins[side + level - 1].count > hue.count ? bins[side + level - 1]
            : level < 5 && bins[side + level + 1].count > hue.count ? bins[side + level + 1] : hue;
          const chosen = hue.count >= minimum ? hue : near;
          const measured = chosen.ownMax >= .9 ? chosen.ownRatio / chosen.own : 1;
          const ratio = chosen.count >= minimum && measured <= .9 ? measured
            : coveredLight ? (f0 + f1) / (2 * fmax) : -1;
          if (ratio >= 0) P[key] = Math.min(C[key], ratio * Math.max(P[c0], P[c1]));
          if (lit < 1) { a = a0 + (a - a0) * lit; P[0] = q0 + (P[0] - q0) * lit; P[1] = q1 + (P[1] - q1) * lit; P[2] = q2 + (P[2] - q2) * lit; }
        } else if (m < .15 && absorbC > emitC) {
          // A dark halo or shadow outside the subject: the residual key channel is the screen's
          // share nobody can measure, and unassociated it painted the halo olive. A shadow is dark
          // and neutral; the key channel never exceeds the mean of the other two. Rendered shadows are
          // cool-tinted, so the other two carry a blue (or red) residue too: wherever the ground-shadow
          // fit did not take over (outside the reference frame's shadow), the shadow came out blue
          // in the outline of another pose, and the residue left parts of it lighter than a dark
          // backdrop, as if hollowed out (user, 2026-11-21). A shadow only takes light away: translucent
          // shade is black, as opaque as the share of the screen's light it blocks. A nearly opaque
          // dark pixel the mask missed, and the subject's own rim just outside the mask (fur, the edge
          // of green leaves), keep their colour. A frame with a light effect is left as it was: the
          // dark haze between its sparkles is part of the light.
          P[key] = Math.min(P[key], a * (f0 + f1) / 2);
          // Next to the subject, a pixel darker in some channel than both the subject beside it and
          // the screen is no mix of the two: it is the contact shadow under a hand on the floor, and
          // taken for the hand's rim it came out a faint brown line, a pale gap between hand and
          // shadow (红施法, user 2026-12-06).
          let neutral = litFrame ? 0 : 1 - smooth(.5, .85, a);
          if (neutral > 0 && nearSubject(x, y)) {
            let darker = 0;
            if (q >= 0 && m < .1) for (let c = 0; c < 3; c++) darker = Math.max(darker, Math.min(data[q * 4 + c] / 255, B[c]) - C[c]);
            neutral *= smooth(.04, .09, darker);
          }
          if (neutral > 0) { a += (absorbC - a) * neutral; for (const c of [c0, c1, key]) P[c] *= 1 - neutral; }
        }
      }
      result.alpha[p] = out[i + 3] = Math.round(clamp(a) * 255);
      for (let c = 0; c < 3; c++) out[i + c] = a > .5 / 255 ? Math.round(clamp(P[c] / a) * 255) : 0;
    }
    result.materialStats = { fabricPixels, shadowPixels, edgePixels, shadowCast, lightColorCount: lightColors.length, referenceFrame:reference?.index ?? null };
    return result;
  }

  // A shadow darkens the measured screen. Real emission adds non-key energy;
  // an AI foreground matte protects cloth, dark material and their soft edges.
  // Run before manual edits so a restore stroke can override the automatic mask.
  function removeShadowAlpha(frame, alpha, options = {}) {
    if (options.preserveShadow !== false) return alpha;
    const { width: w, height: h, data } = frame || {};
    if (!data || !alpha || alpha.length !== w * h) return alpha;
    const screen = options.screen || detectScreen(frame);
    if (!screen || (screen.kind || screenKind(screen.rgb)) === "black") return alpha;
    const bg = screen.rgb.map(v => v / 255), key = bg.indexOf(Math.max(...bg));
    const other = [0, 1, 2].filter(c => c !== key), chroma = bg[key] - Math.max(...other.map(c => bg[c])) > .2;
    const mask = options.subjectMask, mw = Number(mask?.width), mh = Number(mask?.height);
    const hasMask = !!mask?.data && mw > 0 && mh > 0 && mask.data.length === mw * mh;
    // On white, RGB cannot distinguish a gray solid from an equally gray shadow.
    if (!chroma && !hasMask) return alpha;
    const protectedAlpha = new Float32Array(alpha.length), rows = new Float32Array(h);
    let count = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      let value = alpha[p] / 255;
      if (hasMask) {
        const sx = clamp((x + .5) * mw / w - .5, 0, mw - 1), sy = clamp((y + .5) * mh / h - .5, 0, mh - 1);
        const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(mw - 1, x0 + 1), y1 = Math.min(mh - 1, y0 + 1), dx = sx - x0, dy = sy - y0;
        value = ((mask.data[y0 * mw + x0] * (1 - dx) + mask.data[y0 * mw + x1] * dx) * (1 - dy)
          + (mask.data[y1 * mw + x0] * (1 - dx) + mask.data[y1 * mw + x1] * dx) * dy) / 255;
      }
      protectedAlpha[p] = hasMask ? smooth(.015, .12, value) : smooth(.45, .85, value);
      if (value > .85) { rows[y]++; count++; }
    }
    if (!count) return alpha;
    let accumulated = 0, y0 = 0, y1 = h - 1;
    for (let y = 0; y < h; y++) { accumulated += rows[y]; if (accumulated <= count * .02) y0 = y; if (accumulated >= count * .98) { y1 = y; break; } }
    const out = new Uint8ClampedArray(alpha), rowBg = new Float32Array(h * 3);
    const footprint = new Uint8Array(alpha.length), queue = new Int32Array(alpha.length);
    const foreground = options.foregroundData?.length === data.length ? options.foregroundData : null;
    let tail = 0;
    for (let y = 0; y < h; y++) {
      const samples = [[], [], []], band = Math.max(1, Math.floor(w / 18));
      for (let j = 0; j < 6; j++) for (const x of [Math.floor(j * band / 6), w - 1 - Math.floor(j * band / 6)]) {
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) samples[c].push(data[i + c] / 255);
      }
      const b = samples.map(v => v.sort((a, b) => a - b)[6]);
      const valid = Math.max(...b.map((v, c) => Math.abs(v - bg[c]))) < .16 && (!chroma || b[key] - Math.max(...other.map(c => b[c])) > .5 * (bg[key] - Math.max(...other.map(c => bg[c]))));
      rowBg.set(valid ? b : bg, y * 3);
    }
    for (let y = 0; y < h; y++) {
      const ground = smooth(y0 + .45 * (y1 - y0), y0 + .65 * (y1 - y0), y);
      if (!ground) continue;
      const B = rowBg.subarray(y * 3, y * 3 + 3), norm = B[0] ** 2 + B[1] ** 2 + B[2] ** 2;
      for (let x = 0; x < w; x++) {
        const p = y * w + x, i = p * 4;
        if (!alpha[p] || protectedAlpha[p] >= 1) continue;
        const C = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
        const transmission = clamp((C[0] * B[0] + C[1] * B[1] + C[2] * B[2]) / Math.max(norm, 1e-6));
        const residual = Math.max(...C.map((v, c) => Math.abs(v - transmission * B[c])));
        const shade = 1 - transmission;
        // Compare chromatic residual to the amount of darkening. An absolute
        // RGB tolerance alone would mistake very faint colored light for shade.
        let weight = (1 - smooth(.02, .065, residual)) * (1 - smooth(.10, .30, residual / Math.max(shade, .005))) * smooth(.003, .018, shade);
        if (chroma) {
          const absorb = clamp((B[key] - C[key]) / Math.max(B[key], .1));
          const emit = Math.max(...other.map(c => Math.max(0, (C[c] - B[c]) / Math.max(1 - B[c], .1))));
          const dominance = (C[key] - Math.max(...other.map(c => C[c]))) / Math.max(.1, B[key] - Math.max(...other.map(c => B[c])));
          weight = Math.max(weight, smooth(.003, .025, absorb - emit) * smooth(.18, .45, dominance) * smooth(.003, .02, absorb));
        }
        // Confidence locates a shadow; it is not its remaining opacity. Scaling
        // alpha by confidence leaves a ring around every low-confidence fringe.
        // Grow the identified footprint through faint/compressed dark pixels,
        // stopping at foreground material or non-key emission.
        const darkForeground = foreground && Math.max(foreground[i], foreground[i + 1], foreground[i + 2]) < 80;
        const screenDominant = chroma && C[key] - Math.max(...other.map(c => C[c])) > .12;
        const fringe = hasMask && darkForeground && screenDominant && shade > .003;
        if (weight > .02 || fringe) {
          footprint[p] = 1;
          if (ground > .5 && (weight > .65 || fringe && shade > .08)) {
            footprint[p] = 2;
            queue[tail++] = p;
          }
        }
      }
    }
    // Eight-connected growth also clears thin diagonal edges without dilating
    // into the protected subject. No fixed crop or effect hue is used.
    for (let head = 0; head < tail; head++) {
      const p = queue[head], x = p % w, y = Math.floor(p / w);
      out[p] = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const next = ny * w + nx;
        if (footprint[next] !== 1) continue;
        footprint[next] = 2;
        queue[tail++] = next;
      }
    }
    return out;
  }

  // 边缘净化. Runs after the chroma matte, before shadow removal, only when
  // options.cleanEdges is set; off, the result is byte-identical.
  //
  // What it fixes (measured on an upscaled green-screen clip): contour pixels
  // whose source mixes screen and foreground get a reduced alpha but keep a
  // premultiplied colour that was not reduced in step, so colour/alpha
  // overshoots into a bright screen complement (yellow on green). Around the
  // subject, codec ringing and foreground bleed leave faint pale pixels that
  // the glow path turns into cyan/pink haze. Interior pixels, the real shadow,
  // emission with spatial support and the subject mask are never touched.
  function cleanEdges(frame, result, options) {
    const { width: w, height: h, data: src } = frame, out = result.data, alpha = result.alpha, n = w * h;
    const mask = options.subjectMask?.data;
    if (!mask || mask.length !== n || !result?.screen) return result;
    const screen = result.screen, key = screen.kind === "blue" ? 2 : screen.kind === "green" ? 1 : -1;
    if (key < 0) return result;
    const c0 = 0, c1 = key === 1 ? 2 : 1;
    const B = [screen.rgb[0] / 255, screen.rgb[1] / 255, screen.rgb[2] / 255];
    const band = Math.max(3, Math.round(Math.min(w, h) / 300));
    const srcCast = p => { const i = p * 4; return (src[i + key] - Math.max(src[i + c0], src[i + c1])) / 255; };
    // Browsers decode colour at half resolution, so along an edge the source alternates between
    // screen-tinted and subject-coloured pixels. Deciding per pixel alternated with it (recoloured,
    // kept pale, recoloured...), a dotted, pitted outline; edge decisions read the 3x3 mean instead.
    const castMean = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x; let t = 0;
      for (let oy = -w; oy <= w; oy += w) t += srcCast(p + oy - 1) + srcCast(p + oy) + srcCast(p + oy + 1);
      castMean[p] = t / 9;
    }
    // With 保留投影 on, the matte has already turned a cast shadow outside the subject into dark,
    // partly transparent pixels. Rendered shadows carry a cool fill (green 210 -> 152, blue 13 -> 62)
    // that read here as foreground bleed, so the shadow was cut off along the subject. Pixels the
    // matte made dark where the screen is darkened are marked before anything changes and left alone:
    // not deleted, not tightened and not recoloured (recolouring painted the shadow touching the
    // subject in skin and dress colour, a pale rim). Faint cyan haze stays bright and is still cleaned.
    const shadow = new Uint8Array(n);
    if (options.preserveShadow !== false) for (let p = 0, i = 0; p < n; p++, i += 4) {
      if (mask[p] >= 24 || !alpha[p] || Math.max(out[i], out[i + 1], out[i + 2]) > 80) continue;
      // A deep shadow is too dark to lean far in absolute terms (blue 49 over 13, the contact shadow
      // under a hand, 红施法): there the key channel's share of the pixel says it.
      const lean = srcCast(p) * 255;
      if (1 - src[i + key] / 255 / Math.max(.1, B[key]) > .03 && (lean > .15 * 255 || (src[i + key] < B[key] * 255 * .6 && lean > .4 * src[i + key]))) shadow[p] = 1;
    }
    const shadowLike = p => shadow[p] === 1;
    // Interior seeds: opaque, inside the mask, not screen-cast, eroded twice so
    // the contour ring never contributes to the reference colour.
    const seeds = new Uint8Array(n), inner = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (alpha[p] < 250 || mask[p] < 240) continue;
      if (alpha[p - 1] < 250 || alpha[p + 1] < 250 || alpha[p - w] < 250 || alpha[p + w] < 250) continue;
      // Not clearly screen-tinted. A dark subject (black fur) sits around G = B, so requiring the key
      // channel to be 2 % lower left whole stretches without a reference; their contour was then
      // cleaned in some rows and not in others.
      if (srcCast(p) > .02) continue;
      seeds[p] = 1;
    }
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (seeds[p] && seeds[p - 1] && seeds[p + 1] && seeds[p - w] && seeds[p + w]) inner[p] = 1;
    }
    const near = nearestSeeds(inner, w, h);
    // Distance to the outside of the subject mask: the band hugs the contour,
    // so interior detail (glowing eyes, patterns) is never in it.
    const outside = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (mask[p] < 128) outside[p] = 1;
    const toOutside = nearestSeeds(outside, w, h).distance;
    // Integral images of interior colour, for a small local reference window.
    const stride = w + 1, sum = [new Float64Array(stride * (h + 1)), new Float64Array(stride * (h + 1)), new Float64Array(stride * (h + 1))], cnt = new Float64Array(stride * (h + 1));
    for (let y = 0; y < h; y++) {
      let r = 0, g = 0, b = 0, c = 0;
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (inner[p]) { r += src[p * 4]; g += src[p * 4 + 1]; b += src[p * 4 + 2]; c++; }
        const k = (y + 1) * stride + x + 1, u = y * stride + x + 1;
        sum[0][k] = r + sum[0][u]; sum[1][k] = g + sum[1][u]; sum[2][k] = b + sum[2][u]; cnt[k] = c + cnt[u];
      }
    }
    const localColor = (x, y, F, r) => {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      const box = a => a[y1 * stride + x1] - a[y0 * stride + x1] - a[y1 * stride + x0] + a[y0 * stride + x0];
      const c = box(cnt); if (c < 1) return false;
      F[0] = box(sum[0]) / c / 255; F[1] = box(sum[1]) / c / 255; F[2] = box(sum[2]) / c / 255; return true;
    };
    // Emission support: real light extends well past the contour and adds to
    // the screen; an upscaler halo, codec ringing or a half-masked foreground
    // part does not. The emission exemption needs enough such pixels nearby.
    const outerLight = new Uint8Array(n);
    for (let p = 0; p < n; p++) {
      if (mask[p] >= 8 || near.distance[p] <= band * 3) continue;
      const i = p * 4;
      if (src[i + key] / 255 >= B[key] * .9 && Math.max(src[i + c0] / 255 - B[c0], src[i + c1] / 255 - B[c1]) > .14) outerLight[p] = 1;
    }
    const lightIntegral = new Float64Array(stride * (h + 1));
    for (let y = 0; y < h; y++) { let acc = 0; for (let x = 0; x < w; x++) { acc += outerLight[y * w + x]; lightIntegral[(y + 1) * stride + x + 1] = acc + lightIntegral[y * stride + x + 1]; } }
    const lightSupport = (x, y) => {
      const R = band * 4, x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
      const c = lightIntegral[y1 * stride + x1] - lightIntegral[y0 * stride + x1] - lightIntegral[y1 * stride + x0] + lightIntegral[y0 * stride + x0];
      return smooth(6, 30, c);
    };
    const F = [0, 0, 0], O = [0, 0, 0], C = [0, 0, 0], D = [0, 0, 0], T = [0, 0, 0];
    // Recolouring is decided from the contour's 5x5 neighbourhood, not per pixel: a rim light the
    // subject really has and screen contamination can look alike pixel by pixel, and per-pixel
    // decisions kept some and replaced others, a patchy, pitted outline. A stretch of contour is
    // now either kept or cleaned as a whole.
    const scores = new Float32Array(n).fill(-1), targets = new Float32Array(n * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x, d = near.distance[p];
      if (d <= 0 || d > band * 8) continue;
      const a = alpha[p]; if (!a) continue;
      const i = p * 4;
      // Faint pixels outside the mask whose source is the screen with a little
      // non-key lift (ringing), or with foreground colour bled into it: neither
      // is content, and a shadow never lifts the non-key channels.
      const bleed = Math.max(src[i + c0] / 255 - B[c0], src[i + c1] / 255 - B[c1]) >= .12;
      if (mask[p] < 24 && ((a < 110 && src[i + key] >= B[key] * 255 * .88) || (a < 160 && bleed)) && lightSupport(x, y) < .5 && !shadowLike(p)) {
        alpha[p] = out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0; continue;
      }
      if (d > band + 3 || toOutside[p] > band + 2 || shadowLike(p)) continue;
      // Opaque, mask-confirmed pixels whose source is clearly not screen-cast are content: they vote
      // "keep" and change only with the stretch of contour around them.
      const content = a === 255 && mask[p] >= 250 && castMean[p] <= -.02;
      // Screen noise: faint pixel outside the mask whose source is the screen itself.
      const srcDist = Math.max(Math.abs(src[i] / 255 - B[0]), Math.abs(src[i + 1] / 255 - B[1]), Math.abs(src[i + 2] / 255 - B[2]));
      if (mask[p] < 8 && a < 20 && srcDist < .07 && !shadowLike(p)) {
        alpha[p] = out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0; continue;
      }
      // Reference colour: the interior right behind this edge pixel (3x3 around
      // the nearest interior pixel), never brighter than that pixel itself, so a
      // dark outline stays dark instead of borrowing a wider, lighter average.
      const q = near.owner[p]; if (q < 0) continue;
      const qr = src[q * 4] / 255, qg = src[q * 4 + 1] / 255, qb = src[q * 4 + 2] / 255;
      if (!localColor(q % w, (q / w) | 0, F, 1) || F[0] + F[1] + F[2] > qr + qg + qb) { F[0] = qr; F[1] = qg; F[2] = qb; }
      O[0] = out[i] / 255; O[1] = out[i + 1] / 255; O[2] = out[i + 2] / 255;
      // Overshoot: output brighter than the interior reference, or tinted toward
      // the screen (key channel high relative to the stronger other channel).
      const lumaO = (O[0] + O[1] + O[2]) / 3, lumaF = (F[0] + F[1] + F[2]) / 3;
      const bright = smooth(.06, .22, lumaO - lumaF);
      const tint = smooth(.08, .25, O[key] / Math.max(O[c0], O[c1], .01) - F[key] / Math.max(F[c0], F[c1], .01));
      // The source must show the screen mixed in, or sit on the mask boundary.
      const evidence = Math.max(smooth(-.06, .02, castMean[p]), 1 - smooth(60, 240, mask[p]));
      // Non-key energy beyond a plain screen/interior mix is emission; it is
      // kept only where real light has spatial support.
      C[0] = src[i] / 255; C[1] = src[i + 1] / 255; C[2] = src[i + 2] / 255;
      D[0] = F[0] - B[0]; D[1] = F[1] - B[1]; D[2] = F[2] - B[2];
      const dd = D[0] * D[0] + D[1] * D[1] + D[2] * D[2];
      const t = dd > .01 ? clamp(((C[0] - B[0]) * D[0] + (C[1] - B[1]) * D[1] + (C[2] - B[2]) * D[2]) / dd) : 0;
      const emission = Math.max(C[c0] - B[c0] - t * D[c0], C[c1] - B[c1] - t * D[c1]);
      // A semi-transparent contour pixel's own colour is the foreground at the
      // edge; its unassociated colour is noise amplified by the small alpha.
      const mixed = Math.max(smooth(-.08, 0, castMean[p]), 1 - smooth(120, 250, mask[p]));
      const semi = 1 - smooth(230, 250, a);
      scores[p] = content ? 0 : Math.max(Math.max(bright, tint) * evidence, semi * mixed) * (1 - smooth(.12, .25, emission) * lightSupport(x, y));
      // Opaque pixels keep a real rim light: when the next pixel inward is also
      // brighter than the reference, add that brightness equally to the
      // reference colour (pale, not saturated). A single pale edge pixel is an
      // upscaler halo and takes the reference colour.
      T[0] = F[0]; T[1] = F[1]; T[2] = F[2];
      if (a >= 230) {
        const qx = q % w, qy = (q / w) | 0, np = (y + Math.sign(qy - y)) * w + x + Math.sign(qx - x), ni = np * 4;
        if (np !== p && mask[np] >= 250 && alpha[np] >= 250) {
          const rim = smooth(.03, .08, (src[ni] + src[ni + 1] + src[ni + 2]) / 765 - lumaF);
          const lift = clamp(lumaO - lumaF, 0, .45) * rim * (1 - smooth(-.06, .02, castMean[p]));
          T[0] = clamp(F[0] + lift); T[1] = clamp(F[1] + lift); T[2] = clamp(F[2] + lift);
        }
      }
      targets[p * 3] = T[0]; targets[p * 3 + 1] = T[1]; targets[p * 3 + 2] = T[2];
    }
    const decided = new Float32Array(n);
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const p = y * w + x; if (scores[p] < 0) continue;
      let total = 0, count = 0;
      for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) { const v = scores[p + oy * w + ox]; if (v >= 0) { total += v; count++; } }
      // A half-recoloured pixel leaves a faint tinted line, so the ramp stays steep.
      decided[p] = smooth(.12, .4, total / count);
    }
    for (let p = 0; p < n; p++) {
      const score = decided[p]; if (score < .05) continue;
      const i = p * 4;
      for (let c = 0; c < 3; c++) out[i + c] = Math.round((out[i + c] / 255 * (1 - score) + targets[p * 3 + c] * score) * 255);
    }
    // Tighten: smooth alpha along the contour band (3x3), then steepen the
    // ramp, so a blurred transition becomes a smooth anti-aliased edge instead
    // of exposing the mask's pixel stair-steps. Pixels outside the band keep
    // their bytes.
    const copy = new Uint8ClampedArray(alpha);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x, d = near.distance[p];
      if (d <= 0 || d > band + 3 || toOutside[p] > band + 2 || shadowLike(p)) continue;
      let total = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) total += copy[p + oy * w + ox];
      const a2 = Math.round(smooth(.34, .66, total / 9 / 255) * 255), a = alpha[p], i = p * 4;
      // Never thin what the AI mask calls subject: on thin or soft parts (a staff ring, hair tips,
      // fur) the 3x3 average falls under the ramp and the edge came out notched.
      if (a2 === a || (a2 < a && mask[p] >= 128)) continue;
      if (a2 === 0) { alpha[p] = out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0; continue; }
      if (a === 0) { const q = near.owner[p]; if (q >= 0) { out[i] = src[q * 4]; out[i + 1] = src[q * 4 + 1]; out[i + 2] = src[q * 4 + 2]; } }
      alpha[p] = out[i + 3] = a2;
    }
    return result;
  }

  // 光效透明保留 keeps LIGHT transparent; the subject itself is cut like 光效透明保留 off: its
  // opacity is the AI mask and its colours are its own. The chroma/glow solution at the contour
  // normalised every mixed edge pixel to full brightness (a pale halo on dark backgrounds),
  // unmixed it into a cyan/white fringe and keyed green parts of the subject (a jade medallion,
  // green leaves) grey. At the edge only the screen's own channel is pulled down, so the
  // background spill goes and the subject's hue stays. Away from the mask (light, sparkles, cast shadows)
  // the chroma solution is unchanged; 半透明材质 keeps the old chroma subject for sheer material.
  function subjectByMask(frame, result, options, before = null) {
    if (!result || options.sheerMaterial || !options.subjectMask?.data) return result;
    const { width, height, data } = frame;
    const mask = subjectOpacity(options.subjectMask, width, height);
    const screen = result.screen?.rgb;
    if (!mask || !screen) return result;
    const key = result.screen.kind === "blue" ? 2 : 1, o1 = 0, o2 = key === 1 ? 2 : 1;
    const bgDiff = Math.max(.1, (screen[key] - Math.max(screen[o1], screen[o2])) / 255);
    for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
      const m = mask[p], w = smooth(.1, .5, m) * (1 - smooth(.85, .98, m));
      // 边缘净化 cleans what is not subject: on the subject the result from before the clean-up
      // stands, so the clean-up cannot recolour fur or edges.
      if (before && m >= .1) {
        result.alpha[p] = before.alpha[p];
        result.data[i] = before.data[i]; result.data[i + 1] = before.data[i + 1]; result.data[i + 2] = before.data[i + 2]; result.data[i + 3] = before.data[i + 3];
      }
      if (w <= 0) continue;
      // The mask's soft edge rarely sits exactly on the pixel's real coverage. Where the pixel is
      // still mostly screen, its plain chroma opacity is lower than the mask and wins, so neither
      // a green rim nor a dark outline of unmixed screen is left; subject colours take the mask.
      const others = Math.max(data[i + o1], data[i + o2]) / 255, own = data[i + key] / 255;
      const sa = Math.min(m, clamp(1 - Math.max(0, own - others) / bgDiff));
      const oa = result.alpha[p] / 255;
      // Light touching the subject (a glow around the fingers) is more opaque in the glow solution
      // than the mask allows; pulling it down to the mask cut dark notches into the glow.
      if (oa >= sa) continue;
      const a = w * sa + (1 - w) * oa;
      result.alpha[p] = result.data[i + 3] = Math.round(a * 255);
      if (a < 1 / 255) { result.data[i] = result.data[i + 1] = result.data[i + 2] = 0; continue; }
      // The screen is taken out at that opacity and its channel held to the other two: the spill
      // goes, the subject's hue stays.
      const f = [0, 1, 2].map((c) => clamp((data[i + c] / 255 - (1 - sa) * screen[c] / 255) / Math.max(sa, 1e-3)));
      f[key] = Math.min(f[key], Math.max(f[o1], f[o2]));
      for (let c = 0; c < 3; c++) {
        const v = f[c];
        result.data[i + c] = Math.round(clamp((w * sa * v + (1 - w) * oa * result.data[i + c] / 255) / a) * 255);
      }
    }
    return result;
  }

  // A lit, saturated part of the subject (a glowing gem in the hands) has the colour of the light
  // around it, so the covered-light handling made it translucent and recoloured it towards the
  // screen's complement (user: 主体被挖了). Light effects the mask covers (a ball of light in
  // front of the legs, a trail crossing the arm) are the same pixels; no colour or region
  // statistic separated the two on the test clips. What does: around a glowing object there is
  // only a soft halo (never above ~.7 opacity outside the mask, 18 px at most above .5), while a
  // frame with light effects has hundreds to thousands of strongly opaque light pixels outside
  // the subject. Without such light in the frame, the confident subject that came out
  // translucent or recoloured is put back as 光效透明保留 off cuts it (the mask's opacity, the
  // frame's colours). Sheer white/grey material (a veil) is never touched.
  function solidLitSubject(frame, result, options, before = null) {
    if (!result || options.sheerMaterial || !options.subjectMask?.data || !result.screen?.rgb) return result;
    const { width: w, height: h, data } = frame, n = w * h;
    const mask = subjectOpacity(options.subjectMask, w, h);
    if (!mask) return result;
    const screen = result.screen.rgb, key = result.screen.kind === "blue" ? 2 : 1, o1 = 0, o2 = key === 1 ? 2 : 1;
    const outside = (before || result).alpha, limit = Math.max(60, n * 6e-5);
    let strong = 0;
    for (let p = 0, i = 0; p < n && strong < limit; p++, i += 4) {
      if (mask[p] < .1 && outside[p] >= 128 && Math.max(data[i + o1] - screen[o1], data[i + o2] - screen[o2]) >= 40) strong++;
    }
    if (strong >= limit) return result;
    const part = new Uint8Array(n), pale = [];
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      if (mask[p] < .98) continue;
      const n1 = data[i + o1], n2 = data[i + o2];
      if (Math.max(n1 - screen[o1], n2 - screen[o2]) < 60) {
        // The jade's dark engraved lines: far darker than the screen, still leaning to its hue. Only
        // where they join the jade (below), else dark fur with screen spill would turn green.
        if (data[i + key] <= screen[key] * .75 && data[i + key] - Math.max(n1, n2) >= 20) pale.push(p);
        continue;
      }
      // Only pale material (a white veil) is left alone; a jade medallion's darker red and blue are
      // close too, but it is solid: it came out greyed/translucent as covered light and 修复 could not
      // fix it (user 2026-11-21). Sheer material needs 半透明材质 on, which skips this pass entirely.
      if (Math.min(n1, n2) >= .6 * Math.max(n1, n2, 1) && Math.min(n1, n2) >= 150) { pale.push(p); continue; }
      if (data[i + key] - Math.max(n1, n2) >= 30) part[p] = 1;
      if (result.alpha[p] >= 215 && Math.abs(result.data[i + key] - data[i + key]) <= (part[p] ? 15 : 40)) continue;
      result.alpha[p] = result.data[i + 3] = Math.round(mask[p] * 255);
      result.data[i] = data[i]; result.data[i + 1] = data[i + 1]; result.data[i + 2] = data[i + 2];
    }
    // …except the pale highlights of such a part: a pale facet leaning well to the key colour right
    // beside solid pixels of the key's own hue is the gem's own shine, not a veil (the jade medallion on
    // 蓝胜利's head came out with a grey ring, user 2026-12-06). A broad pale facet (the lion face on
    // that medallion) is reached through the shine it joins, not only within a few pixels of the jade.
    if (pale.length) {
      const shine = new Uint8Array(n), queue = [];
      for (const p of pale) { const i = p * 4, lean = data[i + key] - Math.max(data[i + o1], data[i + o2]); if (lean >= (Math.min(data[i + o1], data[i + o2]) >= 150 ? 30 : 20)) shine[p] = 1; }
      const joins = (p) => { const x = p % w, y = (p - x) / w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && xx < w && yy >= 0 && yy < h && part[yy * w + xx]) return true; }
        return false; };
      for (const p of pale) if (shine[p] && joins(p)) { shine[p] = 2; queue.push(p); }
      for (let k = 0; k < queue.length; k++) {
        const p = queue[k], x = p % w, y = (p - x) / w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy, q = yy * w + xx;
          if (xx >= 0 && xx < w && yy >= 0 && yy < h && shine[q] === 1) { shine[q] = 2; queue.push(q); } }
      }
      for (const p of queue) {
        const i = p * 4;
        if (result.alpha[p] >= 215 && Math.abs(result.data[i + key] - data[i + key]) <= 15) continue;
        result.alpha[p] = result.data[i + 3] = Math.round(mask[p] * 255);
        result.data[i] = data[i]; result.data[i + 1] = data[i + 1]; result.data[i + 2] = data[i + 2];
      }
    }
    return result;
  }

  // A glow that touches the subject (a gem held up in the hands). The glow outside the AI mask
  // stays whole: 边缘净化 does not thin it and the mask-aware refinement does not grey it right
  // at the subject. The subject is never treated as light: making a gem or the screen between
  // the arms follow the glow hollowed the subject (user: 主体被挖了). Frames with no
  // substantial glow outside the mask are untouched.
  function lightThroughSubject(frame, result, options, plainOf, before = null) {
    if (!result || options.sheerMaterial || !options.subjectMask?.data || !result.screen?.rgb) return result;
    const { width: w, height: h, data } = frame, n = w * h;
    const mask = subjectOpacity(options.subjectMask, w, h);
    if (!mask) return result;
    const screen = result.screen.rgb, key = result.screen.kind === "blue" ? 2 : 1, o1 = 0, o2 = key === 1 ? 2 : 1;
    const bgDiff = Math.max(.1, (screen[key] - Math.max(screen[o1], screen[o2])) / 255);
    // Light adds to the non-key channels without darkening the screen; a cast shadow darkens it
    // (and is often cool-tinted), so it is not glow.
    const emits = (i) => { const e = Math.max(data[i + o1] - screen[o1], data[i + o2] - screen[o2]) / 255;
      return e > 10 / 255 && e > .9 * Math.max(0, 1 - data[i + key] / Math.max(26, screen[key])); };
    // Substantial glow outside the mask: survives a 3 px erosion (a 1-2 px fringe does not).
    const stride = w + 1, glow = new Uint8Array(n), sum = new Int32Array(stride * (h + 1));
    const integrate = (src) => { for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += src[y * w + x]; sum[(y + 1) * stride + x + 1] = row + sum[y * stride + x + 1]; } } };
    const box = (x, y, r) => { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      return [sum[y1 * stride + x1] - sum[y0 * stride + x1] - sum[y1 * stride + x0] + sum[y0 * stride + x0], (x1 - x0) * (y1 - y0)]; };
    let any = 0;
    for (let p = 0, i = 0; p < n; p++, i += 4) if (mask[p] < .1 && (before || result).alpha[p] >= 6 && emits(i)) { glow[p] = (before || result).alpha[p] >= 20 ? 1 : 2; any++; }
    if (any < 40) return result;
    const strong = new Uint8Array(n); for (let p = 0; p < n; p++) strong[p] = glow[p] === 1 ? 1 : 0;
    integrate(strong);
    const core = new Uint8Array(n); let cores = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [c, area] = box(x, y, 3); if (c === area) { core[y * w + x] = 1; cores++; } }
    if (cores < 20) return result;
    integrate(core);
    // The glow's faint rim belongs to it: everything lit within reach of its thick part.
    const reach = Math.max(12, Math.round(Math.min(w, h) / 20));
    result.lightCore = { core, reach };
    const lit = new Uint8Array(n), queue = new Int32Array(n); let tail = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = y * w + x; if (glow[p] && box(x, y, reach)[0] > 0) { lit[p] = 1; queue[tail++] = p; } }
    const seeds = tail;
    const take = (from, p) => { const i = p * 4; result.alpha[p] = from.alpha[p];
      result.data[i] = from.data[i]; result.data[i + 1] = from.data[i + 1]; result.data[i + 2] = from.data[i + 2]; result.data[i + 3] = from.data[i + 3]; };
    // The glow outside the mask as it was before 边缘净化 thinned it.
    if (before) for (let k = 0; k < seeds; k++) take(before, queue[k]);
    const plain = plainOf();
    if (!plain) return result;
    // Screen the mask covers next to a glow (the gap between the raised hands under the gem) is
    // lit by the glow, so it is no longer "nearly the screen itself" and stayed an opaque block of
    // screen colour. The plain chroma solution tells it from the gem: lit screen comes out below
    // ~.3 opacity there, the gem's facets above ~.45. Only that low end follows the plain solution.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x; if (mask[p] < .5 || !(box(x, y, reach * 2)[0] > 0)) continue;
      const pa = plain.alpha[p] / 255, g = 1 - smooth(.28, .45, pa), ra = result.alpha[p] / 255;
      if (g <= 0 || pa >= ra) continue;
      const i = p * 4, na = g * pa + (1 - g) * ra;
      for (let c = 0; c < 3; c++) result.data[i + c] = na > 1 / 255 ? Math.round(clamp((g * pa * plain.data[i + c] + (1 - g) * ra * result.data[i + c]) / na, 0, 255)) : 0;
      result.alpha[p] = result.data[i + 3] = Math.round(na * 255);
    }
    // Right at the subject the mask-aware refinement thins and greys the glow (a dark ring around
    // the hands): within a few pixels of the mask the glow keeps the plain solution's opacity.
    const near = new Int32Array(stride * (h + 1)), R = Math.max(6, Math.round(Math.min(w, h) / 80));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += mask[y * w + x] >= .1 ? 1 : 0; near[(y + 1) * stride + x + 1] = row + near[y * stride + x + 1]; } }
    // Not where the plain solution left the frame's own colour, screen and all (it took the glow
    // round the pharaoh card, Video_20261012_024, for a shadow: since 24ede56d that made a rough
    // opaque band, olive over the green screen, where 10-14 had a soft glow). A glow the cut left
    // thin by the hand (green_win) still takes the plain solution.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (mask[p] >= .1 || plain.alpha[p] <= result.alpha[p] || !emits(p * 4) || !(box(x, y, reach)[0] > 0)) continue;
      const i = p * 4;
      const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
      if (!(near[y1 * stride + x1] - near[y0 * stride + x1] - near[y1 * stride + x0] + near[y0 * stride + x0] > 0)) continue;
      // The glow is light added over the screen: its opacity is how far it lifts the screen towards
      // white, its colour what it adds, without the screen's own tint (no white gap between card and
      // glow, no olive band). Where the plain solution read the frame as an object instead (an olive,
      // too opaque line along the pharaoh card's edge, a ragged grey outline over white) it is not
      // taken either; the plain solution stays only where the light reading leaves nothing (a cool
      // glow the cut left thin by the hand, green_win).
      {
        let a = 0;
        // Read from the two channels the screen is dark in: a lift of the key channel alone is the
        // screen's own unevenness, and its colour is dropped below, so it left a dark teal blotch
        // with no light in it round the hands under the gem (green_win, user 2026-12-07).
        for (const c of [o1, o2]) a = Math.max(a, (data[i + c] - screen[c]) / Math.max(1, 255 - screen[c]));
        const na = Math.round(clamp(a, 0, 1) * 255);
        // …and only when the plain solution there is light itself: where it read the screen beside
        // the hand as a dark teal object it made rough dark blotches round the gem (green_win, user
        // 2026-12-07 「光效那么脏」).
        if (na <= result.alpha[p]) { if (na > 0) continue; if (Math.max(plain.data[i], plain.data[i + 1], plain.data[i + 2]) >= 150) take(plain, p); continue; }
        const col = [0, 0, 0];
        for (let c = 0; c < 3; c++) col[c] = clamp(screen[c] + (data[i + c] - screen[c]) * 255 / na, 0, 255);
        col[key] = Math.min(col[key], Math.max(col[o1], col[o2]));
        result.data[i] = Math.round(col[0]); result.data[i + 1] = Math.round(col[1]); result.data[i + 2] = Math.round(col[2]);
        result.alpha[p] = result.data[i + 3] = na;
      }
    }
    return result;
  }

  // Where a frame's light effect is: strong glow outside the mask (lifting the screen by 40+ on a
  // non-key channel, at least half opaque) and everything within a short reach of it. null when the
  // frame has none to speak of. The outline away from the light is cleaned as in a frame without
  // one (光效 on left the whole outline yellow and soft when anything glowed, user 2026-12-06).
  function lightZone(src, mask, alpha, rgb, o1, o2, w, h) {
    const n = w * h, limit = Math.max(60, n * 6e-5), strong = new Uint8Array(n);
    let count = 0;
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      if (mask[p] < .1 && alpha[p] >= 128 && Math.max(src[i + o1] - rgb[o1], src[i + o2] - rgb[o2]) >= 40) { strong[p] = 1; count++; }
    }
    if (count < limit) return null;
    const distance = nearestSeeds(strong, w, h).distance, reach = Math.max(10, Math.round(Math.min(w, h) / 40));
    const zone = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (distance[p] <= reach) zone[p] = 1;
    return zone;
  }

  // 边缘去色 (default on in AI抠图, 光效 on and off): the subject's soft rim (fine fur outside the AI
  // mask) keeps the screen's colour mixed in, a yellow-green fringe over any other backdrop. Each rim
  // pixel takes the hue of the nearest solid subject colour at its own brightness (white fur ->
  // a pale fur rim; a jade medallion keeps a green rim). Only colour changes, never opacity. Pixels near a
  // substantial light effect outside the subject are left as they are (a glow's colour is the light's own).
  function decolorEdgePixels(frame, data, alpha, screen, options) {
    const { width: w, height: h } = frame, src = frame.data, n = w * h;
    const mask = subjectOpacity(options.subjectMask, w, h);
    if (!mask || !screen?.rgb) return false;
    const kind = screen.kind || screenKind(screen.rgb);
    if (kind !== "green" && kind !== "blue") return false;
    const key = kind === "blue" ? 2 : 1, o1 = 0, o2 = key === 1 ? 2 : 1, rgb = screen.rgb;
    const light = lightZone(src, mask, alpha, rgb, o1, o2, w, h);
    const seeds = new Uint8Array(n);
    let any = 0;
    // Reference colours from a few pixels inside the subject: its outermost solid pixels still carry
    // the screen's spill and would hand it back to the rim.
    const outside = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (mask[p] < .98) outside[p] = 1;
    const depth = nearestSeeds(outside, w, h).distance, inset = Math.max(3, Math.round(Math.min(w, h) / 250));
    for (let p = 0; p < n; p++) if (mask[p] >= .98 && alpha[p] >= 250 && depth[p] >= inset) { seeds[p] = 1; any++; }
    if (!any) return false;
    const near = nearestSeeds(seeds, w, h), reach = options.reach ?? Math.max(8, Math.round(Math.min(w, h) / 50));
    // The background around the subject (reached from the frame border), so the rim is the outline
    // only: a blue gem the mask is unsure about, held inside the subject, is not rim.
    const background = new Uint8Array(n), stack = [];
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    while (stack.length) {
      const p = stack.pop();
      if (background[p] || mask[p] >= .5) continue;
      background[p] = 1;
      const x = p % w;
      if (x > 0) stack.push(p - 1); if (x < w - 1) stack.push(p + 1); if (p >= w) stack.push(p - w); if (p < n - w) stack.push(p + w);
    }
    const fromBackground = nearestSeeds(background, w, h).distance, ring = Math.max(2, Math.round(Math.min(w, h) / 400));
    let changed = false;
    const lum = (j) => .299 * data[j] + .587 * data[j + 1] + .114 * data[j + 2];
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      // The rim is everything between the solid inside and the outside: the soft fringe beyond the
      // mask and the mask's own outermost pixels, which in browser-decoded frames are opaque and still
      // half screen (a green outline round the dark hands, user 2026-11-21).
      if (!alpha[p] || seeds[p] || near.distance[p] > reach || (light && light[p])) continue;
      if (mask[p] >= .5 ? fromBackground[p] > ring : !background[p]) continue;
      // Only screen colour goes: the pixel leans further to the key than the subject next to it
      // does. A rim light or a different colour that does not lean to the screen stays.
      const q = near.owner[p] * 4, top = Math.max(data[i + o1], data[i + o2]), refTop = Math.max(data[q + o1], data[q + o2]);
      // A pixel that does not lean to the screen itself (a pale leaf next to gold) is left alone.
      let weight = smooth(4, 24, (data[i + key] - top) - (data[q + key] - refTop)) * smooth(-4, 12, data[i + key] - top);
      if (weight <= 0) continue;
      // …and never on light: a mix of that subject colour and the screen is no brighter than the
      // brighter of the two, while a glow round a gem held up, or the gem's own facets, is (the first
      // version painted the glow beside the hands brown, green_win 2026-11-21).
      const srcLum = (.299 * src[i] + .587 * src[i + 1] + .114 * src[i + 2]) / 255;
      const mixTop = Math.max(.299 * src[q] + .587 * src[q + 1] + .114 * src[q + 2], .299 * rgb[0] + .587 * rgb[1] + .114 * rgb[2]) / 255;
      weight *= 1 - smooth(.03, .1, srcLum - mixTop);
      if (weight <= 0) continue;
      // It takes the hue of that subject colour at its own brightness (holding the key channel down
      // alone left a yellow/orange fringe on light fur).
      const own = lum(i), ref = lum(q);
      for (let c = 0; c < 3; c++) {
        const target = ref >= 16 ? data[q + c] * own / ref : own;
        data[i + c] += (target - data[i + c]) * weight;
      }
      changed = true;
    }
    return changed;
  }

  // Screen left inside the AI cut (part of 边缘去色): the mask is a coarse 1024² guess, so it covers
  // small gaps the screen shows through (between horn and head, under an arm) and keeps the outline's
  // screen mix opaque. On a plain screen every such pixel is a mix of the screen and the subject
  // colour next to it, so its coverage is where it sits on the line from the screen to that colour
  // (sheep chef 2026-12-06: AI抠图 left green in the gaps, 色键 did not). Only pixels that lean to
  // the screen more than the subject next to them change, so a green skirt or a jade part stays.
  function unmixScreenPixels(frame, data, alpha, screen, options) {
    const { width: w, height: h } = frame, src = frame.data, n = w * h;
    const kind = screen?.rgb && (screen.kind || screenKind(screen.rgb));
    if (kind !== "green" && kind !== "blue") return false;
    const mask = subjectOpacity(options.subjectMask, w, h);
    if (!mask) return false;
    const key = kind === "blue" ? 2 : 1, o1 = 0, o2 = key === 1 ? 2 : 1, B = screen.rgb;
    // Near a light effect outside the subject the light handling decides.
    const light = lightZone(src, mask, alpha, B, o1, o2, w, h);
    const lean = i => src[i + key] - Math.max(src[i + o1], src[i + o2]);
    const bLean = B[key] - Math.max(B[o1], B[o2]);
    // Distance from the screen's hue: the non-key channels against the key (a shade of the screen,
    // a gap in shadow, keeps the ratio).
    const hueGap = i => {
      const k = Math.max(1, src[i + key]), bk = Math.max(1, B[key]);
      return Math.hypot(src[i + o1] / k - B[o1] / bk, src[i + o2] / k - B[o2] / bk);
    };
    // The screen itself showing through: its hue and about its brightness. A blue gem facet on a
    // blue screen is darker or lighter than the screen by a quarter or more, a gap even in shade is not.
    const screenLike = new Uint8Array(n), open = new Uint8Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      if (lean(i) >= Math.max(30, bLean * .45) && hueGap(i) < .1 && Math.abs(src[i + key] - B[key]) <= B[key] * .25) screenLike[p] = 1;
      if (mask[p] < .5) open[p] = 1;
    }
    // Inside the cut, a gap is a small patch of the screen or of pixels leaning hard to it (a horn's
    // hole too small to hold one pure screen pixel, sheep chef frame 11). A larger patch of that
    // colour is the subject's own: a blue gem on a blue screen (green_win 1.3 s, 878 px against 40
    // for the hole) keeps its colour and opacity.
    const hard = new Uint8Array(n), gap = new Uint8Array(n), stack = [], cap = Math.max(64, n * 1.2e-4);
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      if (mask[p] >= .5 && (screenLike[p] || (lean(i) >= bLean * .6 && Math.abs(src[i + key] - B[key]) <= B[key] * .25))) hard[p] = 1;
    }
    // The pixels leaning to the screen at all, in connected pieces: a gap's hard core sits in a
    // thin ring of them, a gem's bright facet in a whole face shading off to it (green_win frame 2).
    const loose = new Int32Array(n), looseSize = [0];
    for (let p = 0, i = 0; p < n; p++, i += 4) if (mask[p] >= .5 && lean(i) >= bLean * .3) loose[p] = -1;
    for (let start = 0; start < n; start++) {
      if (loose[start] !== -1) continue;
      const id = looseSize.length;
      let size = 1;
      loose[start] = id; stack.push(start);
      while (stack.length) {
        const p = stack.pop(), x = p % w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const q = p + dy * w + dx;
          if ((dx || dy) && x + dx >= 0 && x + dx < w && q >= 0 && q < n && loose[q] === -1) { loose[q] = id; size++; stack.push(q); }
        }
      }
      looseSize.push(size);
    }
    // Where the AI is sure of the subject, a patch is a gap only if it is the colour round it mixed
    // with the screen by about half or more: a sheep's horn hole is 0.56-0.82 of the screen over
    // the fur round it, a gem's bright facet 0.19-0.26 over the facets round it (green_win frames
    // 1, 2, 4, which a ratio of piece sizes did not tell apart).
    const screenShare = patch => {
      let sure = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
      for (const p of patch) { sure += mask[p]; const x = p % w, y = (p - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      if (sure / patch.length < .95) return 1;
      const inPatch = new Set(patch), ring = [[], [], []];
      for (let y = Math.max(0, y0 - 3); y <= Math.min(h - 1, y1 + 3); y++) for (let x = Math.max(0, x0 - 3); x <= Math.min(w - 1, x1 + 3); x++) {
        let d = 4;
        for (let dy = -3; dy <= 3 && d > 1; dy++) for (let dx = -3; dx <= 3; dx++) {
          const yy = y + dy, xx = x + dx;
          if (yy >= 0 && yy < h && xx >= 0 && xx < w && inPatch.has(yy * w + xx)) d = Math.min(d, Math.max(Math.abs(dx), Math.abs(dy)));
        }
        if (d >= 2 && d <= 3) for (let c = 0; c < 3; c++) ring[c].push(src[(y * w + x) * 4 + c]);
      }
      if (!ring[0].length) return 1;
      const median = list => list.sort((a, b) => a - b)[list.length >> 1];
      const R = ring.map(median), v = [B[0] - R[0], B[1] - R[1], B[2] - R[2]], vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
      if (vv < 400) return 1;
      const shares = patch.map(p => clamp(((src[p * 4] - R[0]) * v[0] + (src[p * 4 + 1] - R[1]) * v[1] + (src[p * 4 + 2] - R[2]) * v[2]) / vv));
      return median(shares);
    };
    for (let start = 0; start < n; start++) {
      if (hard[start] !== 1) continue;
      const patch = [start];
      hard[start] = 2; stack.push(start);
      while (stack.length) {
        const p = stack.pop(), x = p % w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const q = p + dy * w + dx;
          if ((dx || dy) && x + dx >= 0 && x + dx < w && q >= 0 && q < n && hard[q] === 1) { hard[q] = 2; stack.push(q); patch.push(q); }
        }
      }
      // A speck of a few pixels is a gap only if it shows the screen itself (a gem's own dark facet
      // edge is not).
      // (a gap's ring is a few times its core: 1.3 to 5.4 measured; the gem facet's face 12 times)
      const own = patch.length > cap || looseSize[loose[start]] > Math.min(cap * 3, patch.length * 8)
        || (patch.length >= 12 && screenShare(patch) < .45);
      if (!own && (patch.length >= 12 || patch.some(p => screenLike[p]))) for (const p of patch) open[p] = gap[p] = 1;
      else if (own) for (const p of patch) screenLike[p] = 0;
    }
    for (let p = 0; p < n; p++) if (screenLike[p]) open[p] = 1;
    // Only the outline and the pixels round a gap are unmixed: inside the cut a colour that leans
    // to the screen is the subject's own (a jade part, a gem).
    const fromOpen = nearestSeeds(open, w, h).distance, ring = Math.max(3, Math.round(Math.min(w, h) / 300));
    const outside = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (mask[p] < .98 || open[p]) outside[p] = 1;
    const depth = nearestSeeds(outside, w, h).distance, inset = Math.max(3, Math.round(Math.min(w, h) / 250));
    const seeds = new Uint8Array(n);
    let any = 0;
    for (let p = 0; p < n; p++) if (!outside[p] && alpha[p] >= 250 && depth[p] >= inset) { seeds[p] = 1; any++; }
    if (!any) return false;
    const near = nearestSeeds(seeds, w, h), reach = Math.max(8, Math.round(Math.min(w, h) / 50));
    const lum = i => .299 * src[i] + .587 * src[i + 1] + .114 * src[i + 2];
    // The brightest subject colour around each pixel (tiles of the reach): a mix of the subject and
    // the screen is no brighter than that or the screen, light (a gem's glow) is.
    const tw = Math.ceil(w / reach), th = Math.ceil(h / reach), tile = new Float32Array(tw * th);
    for (let p = 0; p < n; p++) if (seeds[p]) { const t = Math.floor(Math.floor(p / w) / reach) * tw + Math.floor((p % w) / reach); tile[t] = Math.max(tile[t], lum(p * 4)); }
    const brightest = (x, y) => {
      const tx = Math.floor(x / reach), ty = Math.floor(y / reach);
      let best = 0;
      for (let yy = Math.max(0, ty - 1); yy <= Math.min(th - 1, ty + 1); yy++) for (let xx = Math.max(0, tx - 1); xx <= Math.min(tw - 1, tx + 1); xx++) best = Math.max(best, tile[yy * tw + xx]);
      return best;
    };
    const floor = options.unmixMaskFloor ?? 0, lumB = .299 * B[0] + .587 * B[1] + .114 * B[2];
    let changed = false;
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      if (!alpha[p] || seeds[p] || mask[p] < floor || (mask[p] >= .9 && fromOpen[p] > ring) || (light && light[p])) continue;
      // A thin part with no solid inside near it (a knife's tip) is unmixed as a plain key would.
      const lone = near.distance[p] > reach;
      if (lone && mask[p] < .5) continue;
      const q = lone ? -1 : near.owner[p] * 4, qLean = lone ? 0 : lean(q);
      let weight = smooth(4, 24, lean(i) - qLean) * smooth(-4, 12, lean(i));
      if (weight <= 0) continue;
      weight *= 1 - smooth(.03, .1, (lum(i) - Math.max(brightest(p % w, Math.floor(p / w)), lumB)) / 255);
      if (weight <= 0) continue;
      // How much screen is mixed in: the key lean above the subject's (a lean mixes linearly; a
      // deep red next to it is not taken as the subject colour of a pale rim), or all of it where
      // the pixel is the screen itself.
      const fLean = clamp(qLean, -40, bLean - 30), share = clamp((lean(i) - fLean) / (bLean - fLean));
      const a = 1 - share, target = screenLike[p] || gap[p] ? 0 : Math.min(alpha[p], a * 255);
      alpha[p] = Math.round(alpha[p] + (target - alpha[p]) * weight);
      // The subject's own colour: the screen taken out (the subject colour itself when there is too
      // little of it to unmix), its key never above its other channels by more than the subject's.
      const u = smooth(.15, .35, a), colour = [0, 0, 0];
      for (let c = 0; c < 3; c++) colour[c] = a > .01 ? clamp((src[i + c] - share * B[c]) / a, 0, 255) : lone ? 0 : src[q + c];
      colour[key] = Math.min(colour[key], Math.max(colour[o1], colour[o2]) + Math.max(0, fLean));
      for (let c = 0; c < 3; c++) data[i + c] += (lone ? colour[c] : colour[c] * u + src[q + c] * (1 - u)) * weight - data[i + c] * weight;
      data[i + 3] = alpha[p];
      changed = true;
    }
    return changed;
  }

  function decolorEdges(frame, result, options) {
    if (!result || !options.edgeDecolor || !options.subjectMask?.data) return result;
    unmixScreenPixels(frame, result.data, result.alpha, result.screen, { ...options, unmixMaskFloor: .1 });
    decolorEdgePixels(frame, result.data, result.alpha, result.screen, options);
    return result;
  }

  // 光效 off: the frame's own colours under the AI cut. Straight RGBA with the rim decoloured; every
  // soft pixel counts as rim there (a cast shadow kept by the mask was dark green as well).
  // 半透明材质 with 光效透明保留 off: inside the AI cut, a pixel that leans to the screen is a sheer
  // material (gauze, thin cloth, glass) with the screen behind it, as the chroma key reads it with 光效
  // on: its opacity is how far it is from the screen's lean, its colour the material with the screen
  // taken out (DivinePower's skirt showed the green through, 2026-12-07). A green or jade part of the
  // subject goes see-through too, which is why it is a switch.
  function sheerUnderMask(frame, out, alpha, screen, options) {
    const kind = screen?.rgb && (screen.kind || screenKind(screen.rgb));
    if (kind !== "green" && kind !== "blue") return alpha;
    const { width: w, height: h } = frame, src = frame.data, n = w * h;
    const mask = subjectOpacity(options.subjectMask, w, h);
    if (!mask) return alpha;
    const key = kind === "blue" ? 2 : 1, o1 = 0, o2 = key === 1 ? 2 : 1, B = screen.rgb;
    const bLean = B[key] - Math.max(B[o1], B[o2]);
    if (bLean < 30) return alpha;
    const next = new Uint8ClampedArray(alpha), restore = options.brushRestore;
    const shares = new Float32Array(n), pales = new Float32Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      // The cut's soft outline too (a skirt hem the mask only half covers kept its green); the cast
      // shadow outside the mask is 保留投影's.
      // Only where the screen's channel is above the lowest and near the top (a lavender cloth over the
      // screen comes out cyan or pale blue): gold and skin have red on top, a blue cloth blue far above.
      if (!alpha[p] || mask[p] < .02) continue;
      const lo = Math.min(src[i + o1], src[i + o2]), hi = Math.max(src[i + o1], src[i + o2]);
      if (src[i + key] <= lo || src[i + key] < src[i + o1] || src[i + key] < src[i + o2] - 30) continue;
      // The screen's share, read against each other channel: a lavender cloth's own blue hides the
      // screen from a reading against the larger one (it left the cloth cyan, and a faint green
      // where the cloth thins out).
      let share = 0;
      for (const o of [o1, o2]) if (B[key] - B[o] >= 20) share = Math.max(share, (src[i + key] - src[i + o]) / (B[key] - B[o]));
      if (share < .06) continue;
      // A sheer cloth over the screen keeps its own light in the channels the screen lacks (DivinePower's
      // skirt: red 0.4-0.9 of green); the subject's own green (a jade frame, the monkey's medallion, a
      // gem) has little (0-0.3) and stays solid.
      shares[p] = share;
      pales[p] = smooth(.35, .5, lo / Math.max(1, src[i + key]));
    }
    // Connected pieces of candidate pixels picked by `inside`, with what borders them in the cut.
    const label = new Uint8Array(n), stack = [];
    const pieces = (inside, visit) => {
      label.fill(0);
      for (let start = 0; start < n; start++) {
        if (label[start] || !inside(start)) continue;
        const patch = [start], ring = [];
        label[start] = 1; stack.push(start);
        while (stack.length) {
          const p = stack.pop(), x = p % w;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const q = p + dy * w + dx;
            if (!(dx || dy) || x + dx < 0 || x + dx >= w || q < 0 || q >= n || label[q] === 1) continue;
            if (inside(q)) { label[q] = 1; stack.push(q); patch.push(q); continue; }
            if (label[q] === 2 || mask[q] < .02) continue;
            label[q] = 2; ring.push(q);
          }
        }
        for (const q of ring) label[q] = 0;
        visit(patch, ring);
      }
    };
    // Where the cloth is thinnest the screen shows almost pure (green spots under DivinePower's skirt):
    // a patch of strong green the cloth surrounds is the screen too. One the gold or fur round it holds
    // (the medallion, the jade frame) is the subject's.
    const solid = new Uint8Array(n);
    pieces(p => shares[p] > 0 && pales[p] < 1, (patch, ring) => {
      let cloth = 0;
      for (const q of ring) if (shares[q] && pales[q] >= 1) cloth++;
      // DivinePower's spots are all cloth round (419 to 6, 116 to 0); the medallion and the jade frame
      // touch their pale rims but as much else (427 to 391, at most 3 to 1).
      if (cloth >= 8 * (ring.length - cloth)) for (const p of patch) { pales[p] = 1; solid[p] = 2; }
      else for (const p of patch) solid[p] = 1;
    });
    // And the other way: a pale piece the subject's own green holds (the medallion's light facets) is
    // the subject's too.
    pieces(p => shares[p] > 0 && pales[p] > 0 && !solid[p], (patch, ring) => {
      let held = 0;
      for (const q of ring) if (solid[q] === 1) held++;
      if (held * 2 >= ring.length) for (const p of patch) pales[p] = 0;
    });
    // The cut's soft outline (fur, hair) is 边缘去色's: unmixing it here left the monkey's tail and cheek
    // ragged. Only a screen patch the cloth surrounds reaches into it.
    for (let p = 0; p < n; p++) if (mask[p] < .9 && solid[p] !== 2) pales[p] = 0;
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      // A 修复 stroke wins: it puts back what the pass would take (the medallion's facets).
      const pale = pales[p] * (1 - (restore && restore.length === n ? restore[p] : 0));
      if (!shares[p] || pale <= 0) continue;
      const share = shares[p] * pale;
      const a = clamp(1 - share);
      if (a < .04) { next[p] = 0; out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0; continue; }
      next[p] = Math.min(alpha[p], Math.round(a * 255));
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(Math.max(0, Math.min(255, (src[i + c] - (1 - a) * B[c]) / a)));
      // What is left of the screen in the material (the key above the others) goes too.
      out[i + key] = Math.round(out[i + key] + (Math.min(out[i + key], Math.max(out[i + o1], out[i + o2])) - out[i + key]) * pale);
      out[i + 3] = Math.min(out[i + 3], next[p]);
    }
    return next;
  }

  function decolorFrame(frame, alpha, options = {}) {
    const given = alpha;
    const out = new Uint8ClampedArray(frame.data);
    for (let p = 0, i = 3; p < alpha.length; p++, i += 4) out[i] = alpha[p];
    const screen = options.screen || detectScreen(frame);
    if (screen && options.edgeDecolor !== false) {
      // The screen in the cut's gaps and outline goes first (it lowers opacity, in the copy only).
      const cut = new Uint8ClampedArray(alpha);
      unmixScreenPixels(frame, out, cut, screen, options);
      alpha = cut;
      decolorEdgePixels(frame, out, alpha, screen, { reach: Infinity, ...options });
    }
    if (screen && options.sheerMaterial) alpha = sheerUnderMask(frame, out, alpha, screen, options);
    // The shadow 保留投影 adds outside the mask (shadowUnderMask) is black shade, as opaque as what
    // 去底/羽化/修边 and the brushes left of it (an 擦除 stroke takes it away). Thinned by the sliders
    // it stays black: the frame's own colour there is the screen, which came out as streaks.
    const shade = options.shadow;
    if (shade && shade.length === alpha.length) for (let p = 0, i = 0; p < shade.length; p++, i += 4) {
      if (shade[p] > 0 && shade[p] >= out[i + 3]) { out[i] = out[i + 1] = out[i + 2] = 0; out[i + 3] = Math.min(shade[p], given[p]); }
    }
    const brush = options.brushDecolor;
    if (screen && brush && brush.length === alpha.length) {
      const key = (screen.kind || screenKind(screen.rgb)) === "blue" ? 2 : 1, o1 = 0, o2 = key === 1 ? 2 : 1;
      for (let p = 0, i = 0; p < brush.length; p++, i += 4) if (brush[p] > 0) despillPixel(out, i, key, o1, o2, brush[p]);
    }
    // 修复 strokes bring the frame's own colour back (undoing the edge clean-up there too).
    const restore = options.brushRestore;
    if (restore && restore.length === alpha.length) {
      for (let p = 0, i = 0; p < restore.length; p++, i += 4) {
        const s = restore[p];
        if (s > 0) for (let c = 0; c < 3; c++) out[i + c] = Math.round(out[i + c] * (1 - s) + frame.data[i + c] * s);
      }
    }
    return typeof ImageData === "function" ? new ImageData(out, frame.width, frame.height) : { width: frame.width, height: frame.height, data: out };
  }

  // The outline away from any light effect is cut as 光效透明保留 off cuts it: the AI mask's
  // opacity and 光效关's colour. There the chroma solution read the screen mixed into a lit rim as
  // light of its own (a soft yellow fringe beyond the mask, 绿胜利) and, just inside the mask, took the
  // screen's bounce out of the outline as if it were see-through: a ragged, part-transparent edge of
  // pink and orange dots where 光效 off is round and clean (蓝胜利's hands, user 2026-12-06). Outside
  // the mask a pixel that came out dark (a cast shadow or the subject's reflection touching it) stays:
  // cutting that to the mask left a white ring between 红施法's hands and their shadow. Within reach
  // of a substantial glow the glow handling stands.
  function rimFollowsMask(frame, result, options) {
    if (!result) return result;
    const light = result.lightCore; delete result.lightCore;
    if (options.sheerMaterial || !options.subjectMask?.data || !result.screen?.rgb) return result;
    const { width: w, height: h, data } = frame, n = w * h;
    const mask = subjectOpacity(options.subjectMask, w, h);
    if (!mask) return result;
    const screen = result.screen.rgb, key = result.screen.kind === "blue" ? 2 : 1, o1 = 0, o2 = key === 1 ? 2 : 1;
    const solid = new Uint8Array(n), open = new Uint8Array(n), plain = new Uint8ClampedArray(n);
    for (let p = 0; p < n; p++) { if (mask[p] >= .5) solid[p] = 1; else open[p] = 1; plain[p] = Math.round(mask[p] * 255); }
    const band = Math.max(3, Math.round(Math.min(w, h) / 200));
    const toSubject = nearestSeeds(solid, w, h).distance, toOpen = nearestSeeds(open, w, h).distance;
    let near = null, stride = w + 1, R = 0;
    if (light) {
      near = new Int32Array(stride * (h + 1)); R = light.reach;
      for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += light.core[y * w + x]; near[(y + 1) * stride + x + 1] = row + near[y * stride + x + 1]; } }
    }
    let off = null;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x, i = p * 4, inside = solid[p] === 1;
      if (inside ? toOpen[p] > band : toSubject[p] > band) continue;
      if (!inside) {
        if (result.alpha[p] <= plain[p]) continue;
        if (Math.max(data[i + o1] - screen[o1], data[i + o2] - screen[o2]) <= 10) continue;
        if (Math.max(result.data[i], result.data[i + 1], result.data[i + 2]) <= 64) continue;
      }
      if (near) {
        const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
        if (near[y1 * stride + x1] - near[y0 * stride + x1] - near[y1 * stride + x0] + near[y0 * stride + x0] > 0) continue;
      }
      // 光效关 with its edge clean-up, whichever way the (hidden, always on) 边缘去色 switch is set.
      off ||= decolorFrame(frame, plain, { ...options, edgeDecolor: true, screen: result.screen }).data;
      if (inside && result.alpha[p] >= off[i + 3] && Math.abs(result.data[i] - off[i]) + Math.abs(result.data[i + 1] - off[i + 1]) + Math.abs(result.data[i + 2] - off[i + 2]) <= 24) continue;
      const a = inside ? off[i + 3] : Math.min(off[i + 3], plain[p]);
      result.alpha[p] = result.data[i + 3] = a;
      for (let c = 0; c < 3; c++) result.data[i + c] = a ? off[i + c] : 0;
    }
    return result;
  }

  // Specks of screen noise far from everything (codec grain a shade off the screen colour): each
  // came out a faint, fully saturated dot, a dusting over a dark backdrop with 光效 on (蓝胜利,
  // user 2026-12-06). A small patch outside the AI cut that never gets past faint is dropped; a
  // sparkle is bright somewhere, and a glow's faint rim belongs to a large patch.
  function dropSpecks(frame, result, options) {
    if (!result || !options.subjectMask?.data) return result;
    const { width: w, height: h } = frame, n = w * h, alpha = result.alpha;
    const mask = subjectOpacity(options.subjectMask, w, h);
    if (!mask) return result;
    const cap = Math.max(40, Math.round(n * 4e-5)), seen = new Uint8Array(n), patch = [];
    for (let s = 0; s < n; s++) {
      if (seen[s] || !alpha[s] || mask[s] >= .1) continue;
      patch.length = 0; patch.push(s); seen[s] = 1;
      let top = 0, big = false;
      for (let k = 0; k < patch.length; k++) {
        const p = patch[k], x = p % w;
        top = Math.max(top, alpha[p]);
        if (patch.length > cap) { big = true; }
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, q = p + dy * w + dx;
          if ((!dx && !dy) || xx < 0 || xx >= w || q < 0 || q >= n || seen[q] || !alpha[q]) continue;
          if (mask[q] >= .1) { big = true; continue; }
          seen[q] = 1; patch.push(q);
        }
      }
      if (big || top >= 24) continue;
      for (const p of patch) { alpha[p] = 0; const i = p * 4; result.data[i] = result.data[i + 1] = result.data[i + 2] = result.data[i + 3] = 0; }
    }
    return result;
  }

  function finishShadow(frame, result, options) {
    if (options.preserveShadow !== false) return result;
    const alpha = removeShadowAlpha(frame, result.alpha, { ...options, screen: result.screen, foregroundData: result.data });
    if (alpha === result.alpha) return result;
    result.shadowRestoreData = new Uint8ClampedArray(result.data);
    result.alpha = alpha;
    for (let p = 0, i = 0; p < alpha.length; p++, i += 4) {
      result.data[i + 3] = alpha[p];
      if (!alpha[p]) result.data[i] = result.data[i + 1] = result.data[i + 2] = 0;
    }
    return result;
  }

  function matteGreen(frame, options = {}) {
    const screen = options.screen || detectScreen(frame);
    if (!screen) return null;
    const { width, height, data } = frame, out = new Uint8ClampedArray(data.length);
    const rowBackground = chromaScreenRows(frame, screen);
    const alpha = new Uint8ClampedArray(width * height);
    const normalizeGlow = options.normalizeGlow !== false;
    const cyanField = normalizeGlow ? new Float32Array(width * height) : null;
    const stride = width + 1;
    const cyanRadius = Math.max(2, Math.round(Math.min(width, height) / 147));
    const cyanIntegral = normalizeGlow ? new Float32Array(stride * (height + 1)) : null;
    // Inside the AI subject a cool blue/teal or a dark green-tinted shade is the subject's own colour
    // (a collar, armour, black fur), not glow over the screen: treating it as glow made it
    // semi-transparent and washed out.
    const subjectCore = subjectOpacity(options.subjectMask, width, height);
    const kept = subjectCore ? new Uint8Array(width * height) : null;
    if (normalizeGlow) for (let y = 0; y < height; y++) {
      let row = 0;
      for (let x = 0; x < width; x++) {
        const p = y * width + x, i = p * 4;
        const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
        const weight = smooth(.05, .25, b - r) * smooth(.5, .85, g / Math.max(.001, b))
          * (1 - smooth(.35, .65, r / Math.max(.001, g, b)));
        cyanField[p] = weight;
        row += weight;
        cyanIntegral[(y + 1) * stride + x + 1] = row + cyanIntegral[y * stride + x + 1];
      }
    }
    for (let p = 0, i = 0; p < alpha.length; p++, i += 4) {
      const row = Math.floor(p / width) * 3;
      const br = rowBackground[row], bg = rowBackground[row + 1], bb = rowBackground[row + 2];
      const bgDiff = Math.max(.1, bg - Math.max(br, bb));
      const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
      const dominance = g - Math.max(r, b);
      // A cyan glow can cross G=B while its opacity remains continuous. Treating
      // that crossing as an opaque object creates a dark, hard cyan contour.
      // Preserve opaque neutral/warm/purple material; continue unassociation
      // smoothly through the low-red cyan part of the glow and protect its
      // bright, less saturated core.
      let cyanGlow = cyanField?.[p] || 0;
      if (cyanGlow > 0) {
        // Require surrounding cyan light, so isolated cool shadow/compression
        // pixels inside the opaque character do not acquire transparency.
        const x = p % width, y = Math.floor(p / width);
        const radius = cyanRadius;
        const x0 = Math.max(0, x - radius), x1 = Math.min(width, x + radius + 1);
        const y0 = Math.max(0, y - radius), y1 = Math.min(height, y + radius + 1);
        const sum = cyanIntegral[y1 * stride + x1] - cyanIntegral[y0 * stride + x1]
          - cyanIntegral[y1 * stride + x0] + cyanIntegral[y0 * stride + x0];
        cyanGlow *= smooth(.08, .4, sum / ((x1 - x0) * (y1 - y0)));
        if (subjectCore) cyanGlow *= 1 - smooth(.6, .95, subjectCore[p]);
      }
      if (dominance <= 0 && (cyanGlow <= 0 || !normalizeGlow)) {
        out[i] = data[i]; out[i + 1] = data[i + 1]; out[i + 2] = data[i + 2];
        alpha[p] = out[i + 3] = data[i + 3];
        continue;
      }
      let a = clamp(1 - dominance / bgDiff);
      // The screen is estimated from opaque border pixels. Suppress only the
      // small compression residual around that screen, retaining faint glow.
      a *= smooth(.004, .025, a);
      let pr = clamp(r - (1 - a) * br), pg = clamp(g - (1 - a) * bg), pb = clamp(b - (1 - a) * bb);
      if (normalizeGlow) {
        const glowAlpha = Math.max(pr, pg, pb);
        // Light is bright: a dim green-tinted pixel inside the subject is its own shade, while bright
        // energy the mask happens to cover keeps its glow transparency.
        const solid = subjectCore ? smooth(.6, .95, subjectCore[p]) * (1 - smooth(.45, .75, Math.max(r, g, b))) : 0;
        // A cast shadow darkens the screen and adds no light of its own. Glow handling sets opacity from
        // the light a pixel adds, so a shadow's near-black residue became ~3% opacity, unmultiplied to
        // white: the shadow vanished or turned into a pale ghost wherever the ground-shadow pass does
        // not look (an ear's shadow on the wall). Shadows keep their plain chroma opacity, as with
        // 光效透明保留 off; light, which never darkens the screen, is unchanged.
        const absorb = clamp(1 - g / Math.max(.1, bg)), emit = Math.max(r - br, b - bb);
        const shadow = smooth(.04, .12, absorb) * (1 - smooth(.5, .9, emit / Math.max(.01, absorb)));
        const blend = Math.max(smooth(0, .08, dominance), cyanGlow) * (1 - solid) * (1 - shadow);
        a = a * (1 - blend) + Math.min(a, glowAlpha) * blend;
      }
      // The AI mask decides what is subject. Inside its confirmed core a blue-leaning purple, the
      // cool side of white fur, lilac parchment or a teal collar is the subject's own colour, not
      // screen mixed in: keying it there turned a purple scroll pink and punched holes into a
      // panda's face. Only a pixel that is nearly the screen itself (a gap the mask missed) still
      // keys; a kept pixel keeps its colour, no screen is subtracted from it. With 半透明材质 on
      // the whole subject keeps the chroma solution, as before this protection existed: a sheer
      // veil (the same pixel as the shaded side of white fur) and glass showing the screen
      // through it (a staff's orb) stay translucent and lose the screen's colour. Protecting only
      // pale material there left the orb's green opaque.
      // A green part of the subject (a jade medallion, green leaves) leans to the key as much as a
      // gap does, but a gap shows the screen itself: only colour near the measured screen keys.
      const nearScreen = 1 - smooth(.1, .2, Math.max(Math.abs(r - br), Math.max(0, bg - g), Math.abs(b - bb)));
      const keep = subjectCore && !options.sheerMaterial ? smooth(.6, .95, subjectCore[p]) * (1 - smooth(.45, .7, dominance / bgDiff) * nearScreen) : 0;
      if (kept && keep > .5) kept[p] = 1;
      if (keep > a) {
        a = keep;
        pr = clamp(r - (1 - a) * br); pg = clamp(g - (1 - a) * bg); pb = clamp(b - (1 - a) * bb);
      }
      // A kept pixel of white/grey material that still leans to the key is screen showing through
      // or spilling onto it: take that cast out of its colour, the more the stronger the lean.
      // Coloured material (purple, teal) is not touched, its key channel is its own.
      if (keep > 0) {
        const cast = Math.max(0, g - Math.max(r, b));
        const spill = keep * smooth(.6, .85, Math.min(r, b) / Math.max(r, b, .001)) * smooth(.02, .08, cast / bgDiff);
        if (spill > 0) pg = clamp(pg - cast * spill);
      }
      // Unassociation amplifies tiny codec fluctuations into colored specks.
      // Fade only pixels still close to the measured screen in all channels;
      // blue/cyan emission departs from that screen color and stays intact.
      const distance = Math.max(Math.abs(r - br), Math.max(0, bg - g), Math.abs(b - bb));
      const screenNoiseGate = smooth(5 / 255, 12 / 255, distance);
      const sourceAlpha = data[i + 3] / 255;
      alpha[p] = Math.round(a * sourceAlpha * screenNoiseGate * 255);
      out[i + 3] = alpha[p];
      if (a < 1 / 255) continue;
      out[i] = Math.round(clamp(pr / a) * 255);
      out[i + 1] = Math.round(clamp(pg / a) * 255);
      out[i + 2] = Math.round(clamp(pb / a) * 255);
    }
    return { width, height, data: out, alpha, screen, kept };
  }

  // 去色 strokes share the brush overlay as pure green painted behind the grey erase/restore marks:
  // the green share of a pixel is the 去色 strength, the rest keeps its grey meaning.
  function brushShare(overlay, i) {
    const k = Math.max(0, overlay[i + 1] - Math.max(overlay[i], overlay[i + 2])) / 255;
    return k > 0 ? { k, value: Math.min(1, (overlay[i] + overlay[i + 2]) / 510 / Math.max(.001, 1 - k)) } : { k: 0, value: (overlay[i] + overlay[i + 1] + overlay[i + 2]) / 765 };
  }
  // Screen colour out of one pixel, its brightness kept (the edge-decolour rule without a reference).
  function despillPixel(data, i, key, o1, o2, strength) {
    const top = Math.max(data[i + o1], data[i + o2]), excess = data[i + key] - top;
    if (excess <= 0 || strength <= 0) return;
    const cut = excess * Math.min(1, strength), lift = cut * (key === 1 ? .587 : .114);
    data[i + key] = data[i + key] - cut + lift; data[i + o1] += lift; data[i + o2] += lift;
  }

  function applyBrush(result, overlay, original) {
    if (!overlay || overlay.length !== result.data.length) return result;
    const key = result.screen?.kind === "blue" ? 2 : 1, o1 = 0, o2 = key === 1 ? 2 : 1;
    for (let p = 0, i = 0; p < result.alpha.length; p++, i += 4) {
      const covered = overlay[i + 3] / 255;
      if (!covered) continue;
      const { k, value } = brushShare(overlay, i), coverage = covered * (1 - k);
      const old = result.alpha[p];
      const next = value < .5 ? old * (1 - (1 - 2 * value) * coverage) : Math.max(old, (2 * value - 1) * coverage * 255);
      result.alpha[p] = result.data[i + 3] = Math.round(clamp(next, 0, 255));
      // A restore stroke brings the source back: the colour follows the
      // alpha it adds. A pixel the matte left semi-transparent (a glow on a
      // matching screen) carries the matte's unassociated colour, which is
      // not what the user sees under the brush; mix the source colour in by
      // how much of the remaining transparency the stroke fills: a full
      // restore is the source colour, a light touch barely tints.
      // A restore stroke also takes back what the matte did to the colour of an opaque part of the
      // subject (a medallion recoloured as light): the stroke's strength brings the source colour
      // back, even where the opacity did not change (user, 2026-11-21: 修复 did nothing there).
      if (value > .5 && original) {
        const share = Math.max(clamp((next - old) / Math.max(1, 255 - old)), clamp((2 * value - 1) * coverage));
        for (let c = 0; c < 3; c++) result.data[i + c] = Math.round(result.data[i + c] * (1 - share) + original[i + c] * share);
      }
      if (k > 0) despillPixel(result.data, i, key, o1, o2, k * covered);
    }
    return result;
  }

  function render(frame, options) {
    return renderMatte(frame, options, options?.enabled ? matte(frame, options) : null);
  }

  function renderMatte(frame, options, prepared) {
    if (!options?.enabled) return null;
    const result = prepared;
    if (!result) return null;
    const { width, height } = frame, rgba = options.rgbaCanvas, mask = options.maskCanvas;
    const color = rgba.getContext("2d", { willReadFrequently: true });
    for (const edit of [options.globalEdit, options.frameEdit]) {
      if (!edit) continue;
      color.clearRect(0, 0, width, height); color.filter = "none";
      color.drawImage(edit, 0, 0, width, height);
      applyBrush(result, color.getImageData(0, 0, width, height).data, result.shadowRestoreData || frame.data);
    }
    color.clearRect(0, 0, width, height);
    color.putImageData(new ImageData(result.data, width, height), 0, 0);
    const maskPixels = new Uint8ClampedArray(result.data.length);
    for (let p = 0, i = 0; p < result.alpha.length; p++, i += 4) {
      maskPixels[i] = maskPixels[i + 1] = maskPixels[i + 2] = 255;
      maskPixels[i + 3] = result.alpha[p];
    }
    mask.getContext("2d").putImageData(new ImageData(maskPixels, width, height), 0, 0);
    return { maskCanvas: mask, rgbaCanvas: rgba, finalAlpha: result.alpha, screen: result.screen, materialStats: result.materialStats, ...(options.prewarm ? {rawPixels:result.data} : {}) };
  }

  // Send immutable pixel snapshots, not canvases or the entire decoded clip.
  // Each worker retains only the selected sequence reference and one active frame.
  const workerSlots = [], workerQueue = [], profileIds = new WeakMap();
  let profileSerial = 0, taskSerial = 0, workerDisabled = false, idleTimer = null;
  function parallelism(width,height) {
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
    // Estimate 64 bytes/pixel for masks, distance fields, input and result;
    // larger clips reduce concurrency instead of multiplying memory unchecked.
    return Math.max(1,Math.min(8,Math.floor(cores/4),Math.floor(1024*1024*1024/Math.max(1,width*height*64))));
  }
  const workerMetrics = {completed:0, failed:0, computeMs:0, maxActive:0,prewarmHits:0};
  function workerStats() { return {...workerMetrics, workers:workerSlots.length, queued:workerQueue.length}; }
  function disableWorkers(error) {
    workerDisabled = true;
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    for (const slot of workerSlots) { slot.worker.terminate(); slot.task?.reject(error); }
    workerSlots.length = 0;
    for (const task of workerQueue.splice(0)) task.reject(error);
  }
  function pumpWorkers() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    for (const slot of workerSlots) {
      if (slot.task || !workerQueue.length) continue;
      if (workerSlots.filter(s=>s.task).length >= parallelism(workerQueue[0].frame.width,workerQueue[0].frame.height)) break;
      const task = workerQueue.shift(); slot.task = task;
      try {
        if (slot.profileId !== task.profileId) {
          slot.worker.postMessage({type:'profile', profile:task.profile}); slot.profileId = task.profileId;
        }
        slot.worker.postMessage({type:'matte', id:task.id, frame:task.frame, options:task.options}, task.buffers);
        workerMetrics.maxActive = Math.max(workerMetrics.maxActive, workerSlots.filter(s => s.task).length);
      } catch (error) { disableWorkers(error); return; }
    }
    if (!workerQueue.length && workerSlots.every(s=>!s.task)) idleTimer=setTimeout(()=>{
      for (const slot of workerSlots) slot.worker.terminate();
      workerSlots.length=0;idleTimer=null;
    },30000);
  }
  async function renderAsync(frame, options) {
    if (!options?.enabled) return null;
    if(!options.prewarm){const original=options.preparedFrame?.width===frame.width&&options.preparedFrame?.height===frame.height?options.preparedFrame:frame;const reader=preparedFrameReaders.get(original.data);if(reader){const hit=await reader(options);if(hit){workerMetrics.prewarmHits++;return hit;}}}
    if (!workerUrl || workerDisabled || typeof Worker !== 'function') return render(frame, options);
    if (workerSlots.length < parallelism(frame.width,frame.height)) {
      try {
        const count = parallelism(frame.width,frame.height);
        for (let i=workerSlots.length;i<count;i++) {
          const slot = {worker:new Worker(workerUrl), task:null, profileId:null};
          slot.worker.onmessage = ({data}) => {
            const task = slot.task;
            if (!task || data.id !== task.id) return;
            slot.task = null;
            if (data.error) { workerMetrics.failed++; task.reject(new Error(data.error)); }
            else { workerMetrics.completed++; workerMetrics.computeMs += data.ms || 0; task.resolve(data.result); }
            pumpWorkers();
          };
          slot.worker.onerror = event => { event.preventDefault(); disableWorkers(new Error(event.message || 'Matting worker unavailable')); };
          workerSlots.push(slot);
        }
      } catch (error) { disableWorkers(error); return render(frame, options); }
    }
    const profile = options.sequenceProfile !== undefined ? options.sequenceProfile : sequenceMaterial(options.sequence);
    if (profile && !profileIds.has(profile)) profileIds.set(profile, ++profileSerial);
    const pixels = new Uint8ClampedArray(frame.data), mask = options.subjectMask;
    const maskData = mask?.data ? new Uint8ClampedArray(mask.data) : null;
    const result = await new Promise((resolve,reject) => {
      workerQueue.push({id:++taskSerial, profile, profileId:profile ? profileIds.get(profile) : 0,
        frame:{data:pixels,width:frame.width,height:frame.height},
        options:{preserveShadow:options.preserveShadow,cleanEdges:!!options.cleanEdges,sheerMaterial:!!options.sheerMaterial,edgeDecolor:!!options.edgeDecolor,normalizeGlow:options.normalizeGlow,screen:options.screen,
          fallbackScreen:options.fallbackScreen,keepUndetected:!!options.keepUndetected,keyTune:options.keyTune || null,
          requireSubjectMask:options.requireSubjectMask,subjectMask:maskData ? {data:maskData,width:mask.width,height:mask.height} : null},
        buffers:maskData ? [pixels.buffer,maskData.buffer] : [pixels.buffer],resolve,reject});
      pumpWorkers();
    }).catch(error => {
      if (!workerDisabled) throw error;
      return matte(frame, options);
    });
    return renderMatte(frame, options, result);
  }

  // Keep exact full-size RGBA between preview and save, compressed rather than
  // retaining gigabytes of uncompressed frames. This cache belongs to one dock.
  function createFrameCache({maxBytes = 192 * 1024 * 1024, maxFrames = 300} = {}) {
    if (typeof CompressionStream !== 'function' || typeof DecompressionStream !== 'function') return null;
    const entries = new Map(); let bytes = 0, epoch = 0;
    const drop = key => { const entry = entries.get(key); if (entry) { bytes -= entry.blob.size; entries.delete(key); } };
    return {
      get epoch() { return epoch; },
      stats() { return {bytes, frames:entries.size, maxBytes, epoch}; },
      delete(key) { drop(key); },
      clear() { entries.clear(); bytes = 0; epoch++; },
      invalidateFrame(index) {
        // Reject stale pending writes while retaining the other decoded frames.
        epoch++;
        for (const [key, entry] of entries) if (entry.meta.decodedFrameIndex === index || entry.meta.cacheFrameIndex === index) drop(key);
      },
      async get(key) {
        const entry = entries.get(key), version = epoch;
        if (!entry) return null;
        try {
          const data = new Uint8ClampedArray(await new Response(entry.blob.stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
          if (epoch !== version || entries.get(key) !== entry) return null;
          if (data.length !== entry.meta.width * entry.meta.height * 4) { drop(key); return null; }
          entries.delete(key); entries.set(key, entry);
          return {...entry.meta, imageData:new ImageData(data,entry.meta.width,entry.meta.height), cacheHit:true};
        } catch { if (entries.get(key) === entry) drop(key); return null; }
      },
      async put(key, frame, version = epoch) {
        if (version !== epoch || !frame?.imageData?.data || frame.imageData.data.length !== frame.width * frame.height * 4) return false;
        try {
          const blob = await new Response(new Blob([frame.imageData.data]).stream().pipeThrough(new CompressionStream('deflate'))).blob();
          if (version !== epoch || blob.size > maxBytes) return false;
          const {imageData, drawCanvas, ...meta} = frame;
          drop(key);
          while(entries.size && (bytes + blob.size > maxBytes || entries.size >= maxFrames)) drop(entries.keys().next().value);
          entries.set(key,{blob,meta}); bytes += blob.size; return true;
        } catch { return false; }
      }
    };
  }
  let rawCalibration;
  function rawEncodeCalibration() {
    // Canvas PNG and getImageData use slightly different unpremultiplication
    // rounding. Capture the current renderer's PNG mapping once (64K pixels),
    // so raw video saves retain the previous PNG path's exact colors.
    return rawCalibration ||= (async()=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
      const data=new Uint8ClampedArray(256*256*4);
      for(let alpha=0;alpha<256;alpha++)for(let value=0;value<256;value++){
        const i=(alpha*256+value)*4;data[i]=data[i+1]=data[i+2]=value;data[i+3]=alpha;
      }
      canvas.getContext('2d').putImageData(new ImageData(data,256,256),0,0);
      const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('PNG calibration failed')),'image/png'));
      return new Uint8Array(await blob.arrayBuffer());
    })().catch(error=>{rawCalibration=null;throw error;});
  }
  return { detectScreen, detectSequenceScreen, matte, decolorFrame, tuneMask, removeShadowAlpha, shadowUnderMask, applyBrush, render, renderAsync, workerStats, parallelism, createFrameCache,referenceFrameIndices,prepareSequenceReference,registerPreparedFrame,rawEncodeCalibration };
});
