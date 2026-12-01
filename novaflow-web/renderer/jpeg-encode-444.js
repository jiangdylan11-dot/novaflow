/*
 * Baseline JPEG encoder with full-resolution colour (4:4:4). The browser's canvas encoder halves the
 * colour resolution (4:2:0), which smears thin bright colour (candy stripes, sparks) on 叠加 atlas pages.
 * await NovaFlowJpeg444.encode(rgb or rgba bytes, width, height, quality 1-100, checkpoint?) -> Uint8Array (a .jpg file);
 * checkpoint (async) is awaited between bands of 8 rows so a big page does not hold the page up.
 * Standard IJG quantisation, Huffman tables built per picture, AAN float DCT.
 */
(function (root) {
  'use strict';
  const ZIGZAG = [0, 1, 5, 6, 14, 15, 27, 28, 2, 4, 7, 13, 16, 26, 29, 42, 3, 8, 12, 17, 25, 30, 41, 43, 9, 11, 18, 24, 31, 40, 44, 53,
    10, 19, 23, 32, 39, 45, 52, 54, 20, 22, 33, 38, 46, 51, 55, 60, 21, 34, 37, 47, 50, 56, 59, 61, 35, 36, 48, 49, 57, 58, 62, 63];
  const LUM_Q = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
  const CHR_Q = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99];
  const AAN = [1, 1.387039845, 1.306562965, 1.175875602, 1, 0.785694958, 0.541196100, 0.275899379];

  function codes([counts, symbols]) {
    const table = new Map(); let code = 0, k = 0;
    for (let len = 1; len <= 16; len++) { for (let i = 0; i < counts[len - 1]; i++) table.set(symbols[k++], [code++, len]); code <<= 1; }
    return table;
  }
  function scaled(base, quality) {
    const q = Math.max(1, Math.min(100, Math.round(quality))), s = q < 50 ? 5000 / q : 200 - q * 2;
    return base.map((v) => Math.max(1, Math.min(255, Math.floor((v * s + 50) / 100))));
  }
  // divisors per natural-order index, folding in the AAN scale factors
  const divisors = (table) => { const out = new Float64Array(64); for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) out[r * 8 + c] = 1 / (table[r * 8 + c] * AAN[r] * AAN[c] * 8); return out; };

  function fdct(d) {
    for (let p = 0; p < 64; p += 8) rows(d, p, 1);
    for (let p = 0; p < 8; p++) rows(d, p, 8);
  }
  function rows(d, o, s) {
    const t0 = d[o] + d[o + 7 * s], t7 = d[o] - d[o + 7 * s], t1 = d[o + s] + d[o + 6 * s], t6 = d[o + s] - d[o + 6 * s];
    const t2 = d[o + 2 * s] + d[o + 5 * s], t5 = d[o + 2 * s] - d[o + 5 * s], t3 = d[o + 3 * s] + d[o + 4 * s], t4 = d[o + 3 * s] - d[o + 4 * s];
    let t10 = t0 + t3; const t13 = t0 - t3; let t11 = t1 + t2; const t12 = t1 - t2;
    d[o] = t10 + t11; d[o + 4 * s] = t10 - t11;
    const z1 = (t12 + t13) * 0.707106781; d[o + 2 * s] = t13 + z1; d[o + 6 * s] = t13 - z1;
    t10 = t4 + t5; t11 = t5 + t6; const t12b = t6 + t7;
    const z5 = (t10 - t12b) * 0.382683433, z2 = 0.541196100 * t10 + z5, z4 = 1.306562965 * t12b + z5, z3 = t11 * 0.707106781;
    const z11 = t7 + z3, z13 = t7 - z3;
    d[o + 5 * s] = z13 + z2; d[o + 3 * s] = z13 - z2; d[o + s] = z11 + z4; d[o + 7 * s] = z11 - z4;
  }

  // Huffman tables built for this picture's own symbols (JPEG Annex K.2): the standard tables cost about a tenth more
  function optimalTable(freq) {
    const f = Float64Array.from(freq.concat([1])), size = new Int32Array(257), others = new Int32Array(257).fill(-1);
    for (;;) {
      let v1 = -1, v2 = -1;
      for (let i = 0; i < 257; i++) if (f[i] > 0 && (v1 < 0 || f[i] <= f[v1])) v1 = i;
      for (let i = 0; i < 257; i++) if (f[i] > 0 && i !== v1 && (v2 < 0 || f[i] <= f[v2])) v2 = i;
      if (v2 < 0) break;
      f[v1] += f[v2]; f[v2] = 0;
      size[v1]++; while (others[v1] >= 0) { v1 = others[v1]; size[v1]++; }
      others[v1] = v2;
      size[v2]++; while (others[v2] >= 0) { v2 = others[v2]; size[v2]++; }
    }
    const bits = new Int32Array(33);
    for (let i = 0; i < 257; i++) if (size[i]) bits[size[i]]++;
    for (let i = 32; i > 16; i--) while (bits[i] > 0) { let j = i - 2; while (bits[j] === 0) j--; bits[i] -= 2; bits[i - 1]++; bits[j + 1] += 2; bits[j]--; }
    let top = 16; while (bits[top] === 0) top--; bits[top]--;
    const symbols = [];
    for (let len = 1; len <= 32; len++) for (let v = 0; v < 256; v++) if (size[v] === len) symbols.push(v);
    return [Array.from(bits.subarray(1, 17)), symbols];
  }

  async function encode(pixels, width, height, quality = 80, checkpoint = null) {
    const channels = pixels.length === width * height * 3 ? 3 : 4;
    const qL = scaled(LUM_Q, quality), qC = scaled(CHR_Q, quality), dL = divisors(qL), dC = divisors(qC);
    const category = (v) => { let a = v < 0 ? -v : v, c = 0; while (a) { c++; a >>= 1; } return c; };
    // pass 1: transform and quantise every block, count the symbols each table will code
    const bw = Math.ceil(width / 8), bh = Math.ceil(height / 8), coeffs = new Int16Array(bw * bh * 3 * 64);
    const freq = { dcL: new Array(256).fill(0), acL: new Array(256).fill(0), dcC: new Array(256).fill(0), acC: new Array(256).fill(0) };
    const Y = new Float64Array(64), U = new Float64Array(64), V = new Float64Array(64);
    const prev = [0, 0, 0];
    let at = 0;
    const quantise = (d, div, ci, dc, ac) => {
      fdct(d);
      const o = at; at += 64;
      for (let i = 0; i < 64; i++) coeffs[o + ZIGZAG[i]] = Math.round(d[i] * div[i]);
      dc[category(coeffs[o] - prev[ci])]++; prev[ci] = coeffs[o];
      let run = 0;
      for (let i = 1; i < 64; i++) {
        const v = coeffs[o + i];
        if (!v) { run++; continue; }
        while (run > 15) { ac[0xf0]++; run -= 16; }
        ac[(run << 4) | category(v)]++; run = 0;
      }
      if (run) ac[0]++;
    };
    for (let by = 0; by < height; by += 8) { if (checkpoint) await checkpoint(); for (let bx = 0; bx < width; bx += 8) {
      for (let r = 0; r < 8; r++) {
        const y = Math.min(height - 1, by + r);
        for (let c = 0; c < 8; c++) {
          const x = Math.min(width - 1, bx + c), i = (y * width + x) * channels, R = pixels[i], G = pixels[i + 1], B = pixels[i + 2], k = r * 8 + c;
          Y[k] = 0.299 * R + 0.587 * G + 0.114 * B - 128;
          U[k] = -0.168736 * R - 0.331264 * G + 0.5 * B;
          V[k] = 0.5 * R - 0.418688 * G - 0.081312 * B;
        }
      }
      quantise(Y, dL, 0, freq.dcL, freq.acL); quantise(U, dC, 1, freq.dcC, freq.acC); quantise(V, dC, 2, freq.dcC, freq.acC);
    } }
    const tables = { dcL: optimalTable(freq.dcL), acL: optimalTable(freq.acL), dcC: optimalTable(freq.dcC), acC: optimalTable(freq.acC) };
    const huff = { dcL: codes(tables.dcL), acL: codes(tables.acL), dcC: codes(tables.dcC), acC: codes(tables.acC) };
    // pass 2: write
    let out = new Uint8Array(Math.max(4096, width * height)), n = 0;
    const byte = (b) => { if (n >= out.length) { const g = new Uint8Array(out.length * 2); g.set(out); out = g; } out[n++] = b; };
    const word = (w) => { byte(w >> 8 & 255); byte(w & 255); };
    let acc = 0, bits = 0;
    const put = (code, len) => {
      acc = (acc << len) | code; bits += len;
      while (bits >= 8) { const b = (acc >> (bits - 8)) & 255; byte(b); if (b === 255) byte(0); bits -= 8; acc &= (1 << bits) - 1; }
    };
    const sym = (table, s) => { const [code, len] = table.get(s); put(code, len); };
    const val = (v, c) => put(v < 0 ? v + (1 << c) - 1 : v, c);
    word(0xffd8);
    word(0xffe0); word(16); [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0].forEach(byte);
    word(0xffdb); word(132); byte(0); for (let i = 0; i < 64; i++) byte(qL[ZIGZAG.indexOf(i)]); byte(1); for (let i = 0; i < 64; i++) byte(qC[ZIGZAG.indexOf(i)]);
    word(0xffc0); word(17); byte(8); word(height); word(width); byte(3);
    [[1, 0x11, 0], [2, 0x11, 1], [3, 0x11, 1]].forEach(([id, s, t]) => { byte(id); byte(s); byte(t); });
    const order = [[0x00, tables.dcL], [0x10, tables.acL], [0x01, tables.dcC], [0x11, tables.acC]];
    word(0xffc4); word(2 + order.reduce((t, [, [, v]]) => t + 17 + v.length, 0));
    order.forEach(([cls, [c, v]]) => { byte(cls); c.forEach(byte); v.forEach(byte); });
    word(0xffda); word(12); byte(3); byte(1); byte(0x00); byte(2); byte(0x11); byte(3); byte(0x11); byte(0); byte(63); byte(0);
    prev[0] = prev[1] = prev[2] = 0;
    const blocks = bw * bh * 3;
    for (let b = 0; b < blocks; b++) {
      if (checkpoint && b % (bw * 24) === 0) await checkpoint();
      const ci = b % 3, o = b * 64, dc = ci ? huff.dcC : huff.dcL, ac = ci ? huff.acC : huff.acL;
      const diff = coeffs[o] - prev[ci]; prev[ci] = coeffs[o];
      const c = category(diff); sym(dc, c); if (c) val(diff, c);
      let run = 0;
      for (let i = 1; i < 64; i++) {
        const v = coeffs[o + i];
        if (!v) { run++; continue; }
        while (run > 15) { sym(ac, 0xf0); run -= 16; }
        const s = category(v); sym(ac, (run << 4) | s); val(v, s); run = 0;
      }
      if (run) sym(ac, 0x00);
    }
    if (bits) put((1 << (8 - bits)) - 1, 8 - bits);
    word(0xffd9);
    return out.slice(0, n);
  }
  root.NovaFlowJpeg444 = Object.freeze({ encode });
})(globalThis);
