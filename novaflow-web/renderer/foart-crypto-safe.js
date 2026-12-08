// crypto.randomUUID and crypto.subtle exist only in secure contexts (https or
// localhost) and newer browsers. Opened over plain http (a LAN address, an old
// browser) every submit that names its request with randomUUID failed with
// "crypto.randomUUID is not a function". Load this first on every page: it only
// fills what is missing and leaves a working browser untouched.
(function (root) {
  'use strict';
  const c = root.crypto || root.msCrypto;
  if (!c) return;
  const bytes = n => {
    const out = new Uint8Array(n);
    if (typeof c.getRandomValues === 'function') {
      try { c.getRandomValues(out); return out; } catch {}
    }
    for (let i = 0; i < n; i += 1) out[i] = Math.floor(Math.random() * 256);
    return out;
  };
  const uuid = () => {
    const b = bytes(16);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
  const define = (target, key, value) => {
    try { Object.defineProperty(target, key, { value, configurable: true, writable: true }); } catch {}
    return target[key] === value;
  };
  if (typeof c.randomUUID !== 'function') define(c, 'randomUUID', uuid);
  root.FoartSafeUUID = () => (typeof c.randomUUID === 'function' ? c.randomUUID() : uuid());

  if (c.subtle && typeof c.subtle.digest === 'function') return;
  // Only SHA-256 is used by the page (upload and binding fingerprints).
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);
  const sha256 = input => {
    const len = input.length, total = ((len + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(total);
    m.set(input); m[len] = 0x80;
    const bits = len * 8, view = new DataView(m.buffer);
    view.setUint32(total - 8, Math.floor(bits / 0x100000000));
    view.setUint32(total - 4, bits >>> 0);
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const W = new Uint32Array(64);
    const r = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < total; o += 64) {
      for (let i = 0; i < 16; i += 1) W[i] = view.getUint32(o + i * 4);
      for (let i = 16; i < 64; i += 1) {
        const a = W[i - 15], b = W[i - 2];
        W[i] = (W[i - 16] + (r(a, 7) ^ r(a, 18) ^ (a >>> 3)) + W[i - 7] + (r(b, 17) ^ r(b, 19) ^ (b >>> 10))) >>> 0;
      }
      let [a, b, cc, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i += 1) {
        const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & cc) ^ (b & cc))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = cc; cc = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] += a; H[1] += b; H[2] += cc; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
    }
    const out = new Uint8Array(32), ov = new DataView(out.buffer);
    for (let i = 0; i < 8; i += 1) ov.setUint32(i * 4, H[i]);
    return out.buffer;
  };
  const view = data => data instanceof ArrayBuffer ? new Uint8Array(data)
    : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;
  const subtle = {
    digest(algorithm, data) {
      const name = String(typeof algorithm === 'string' ? algorithm : algorithm?.name || '').toUpperCase();
      const input = view(data);
      if (name !== 'SHA-256' || !input) return Promise.reject(new Error('当前浏览器只支持 SHA-256 摘要'));
      return Promise.resolve(sha256(input));
    }
  };
  define(c, 'subtle', subtle);
})(typeof globalThis !== 'undefined' ? globalThis : window);
