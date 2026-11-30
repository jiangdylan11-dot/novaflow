/*
 * Baseline JPEG encoder with full-resolution colour (4:4:4). The browser's canvas encoder halves the
 * colour resolution (4:2:0), which smears thin bright colour (candy stripes, sparks) on 叠加 atlas pages.
 * await NovaFlowJpeg444.encode(rgb or rgba bytes, width, height, quality 1-100, checkpoint?) -> Uint8Array (a .jpg file);
 * checkpoint (async) is awaited between bands of 8 rows so a big page does not hold the page up.
 * Standard IJG quantisation and Huffman tables, AAN float DCT.
 */
(function (root) {
  'use strict';
  const ZIGZAG = [0, 1, 5, 6, 14, 15, 27, 28, 2, 4, 7, 13, 16, 26, 29, 42, 3, 8, 12, 17, 25, 30, 41, 43, 9, 11, 18, 24, 31, 40, 44, 53,
    10, 19, 23, 32, 39, 45, 52, 54, 20, 22, 33, 38, 46, 51, 55, 60, 21, 34, 37, 47, 50, 56, 59, 61, 35, 36, 48, 49, 57, 58, 62, 63];
  const LUM_Q = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
  const CHR_Q = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99];
  // Annex K Huffman tables: counts per code length 1..16, then the symbols
  const DC_LUM = [[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
  const DC_CHR = [[0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
  const AC_LUM = [[0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d], [
    0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
    0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
    0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
    0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
    0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6,
    0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
    0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa]];
  const AC_CHR = [[0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77], [
    0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91,
    0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0, 0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
    0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
    0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
    0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4,
    0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
    0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa]];
  const AAN = [1, 1.387039845, 1.306562965, 1.175875602, 1, 0.785694958, 0.541196100, 0.275899379];

  function codes([counts, symbols]) {
    const table = new Map(); let code = 0, k = 0;
    for (let len = 1; len <= 16; len++) { for (let i = 0; i < counts[len - 1]; i++) table.set(symbols[k++], [code++, len]); code <<= 1; }
    return table;
  }
  const HUFF = { dcL: codes(DC_LUM), dcC: codes(DC_CHR), acL: codes(AC_LUM), acC: codes(AC_CHR) };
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

  async function encode(pixels, width, height, quality = 95, checkpoint = null) {
    const channels = pixels.length === width * height * 3 ? 3 : 4;
    const qL = scaled(LUM_Q, quality), qC = scaled(CHR_Q, quality), dL = divisors(qL), dC = divisors(qC);
    let out = new Uint8Array(Math.max(4096, width * height)), n = 0;
    const byte = (b) => { if (n >= out.length) { const g = new Uint8Array(out.length * 2); g.set(out); out = g; } out[n++] = b; };
    const word = (w) => { byte(w >> 8 & 255); byte(w & 255); };
    let acc = 0, bits = 0;
    const put = ([code, len]) => {
      acc = (acc << len) | code; bits += len;
      while (bits >= 8) { const b = (acc >> (bits - 8)) & 255; byte(b); if (b === 255) byte(0); bits -= 8; acc &= (1 << bits) - 1; }
    };
    const category = (v) => { let a = v < 0 ? -v : v, c = 0; while (a) { c++; a >>= 1; } return c; };
    const value = (v, c) => [v < 0 ? v + (1 << c) - 1 : v, c];
    // headers
    word(0xffd8);
    word(0xffe0); word(16); [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0].forEach(byte);
    word(0xffdb); word(132); byte(0); for (let i = 0; i < 64; i++) byte(qL[ZIGZAG.indexOf(i)]); byte(1); for (let i = 0; i < 64; i++) byte(qC[ZIGZAG.indexOf(i)]);
    word(0xffc0); word(17); byte(8); word(height); word(width); byte(3);
    [[1, 0x11, 0], [2, 0x11, 1], [3, 0x11, 1]].forEach(([id, s, t]) => { byte(id); byte(s); byte(t); });
    word(0xffc4); word(2 + [DC_LUM, AC_LUM, DC_CHR, AC_CHR].reduce((s, [c, v]) => s + 17 + v.length, 0));
    [[0x00, DC_LUM], [0x10, AC_LUM], [0x01, DC_CHR], [0x11, AC_CHR]].forEach(([cls, [c, v]]) => { byte(cls); c.forEach(byte); v.forEach(byte); });
    word(0xffda); word(12); byte(3); byte(1); byte(0x00); byte(2); byte(0x11); byte(3); byte(0x11); byte(0); byte(63); byte(0);
    // data
    const Y = new Float64Array(64), U = new Float64Array(64), V = new Float64Array(64), zz = new Int32Array(64);
    const prev = [0, 0, 0];
    const block = (d, div, dc, ac, ci) => {
      fdct(d);
      for (let i = 0; i < 64; i++) zz[ZIGZAG[i]] = Math.round(d[i] * div[i]);
      const diff = zz[0] - prev[ci]; prev[ci] = zz[0];
      const c = category(diff); put(dc.get(c)); if (c) put(value(diff, c));
      let run = 0;
      for (let i = 1; i < 64; i++) {
        const v = zz[i];
        if (!v) { run++; continue; }
        while (run > 15) { put(ac.get(0xf0)); run -= 16; }
        const s = category(v); put(ac.get((run << 4) | s)); put(value(v, s)); run = 0;
      }
      if (run) put(ac.get(0x00));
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
      block(Y, dL, HUFF.dcL, HUFF.acL, 0); block(U, dC, HUFF.dcC, HUFF.acC, 1); block(V, dC, HUFF.dcC, HUFF.acC, 2);
    } }
    if (bits) put([(1 << (8 - bits)) - 1, 8 - bits]);
    word(0xffd9);
    return out.slice(0, n);
  }
  root.NovaFlowJpeg444 = Object.freeze({ encode });
})(globalThis);
