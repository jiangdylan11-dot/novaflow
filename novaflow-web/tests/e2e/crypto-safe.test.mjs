// Plain-http pages (a LAN address, an old browser) have no crypto.randomUUID
// and no crypto.subtle; 桃子 submits failed with "crypto.randomUUID is not a
// function". foart-crypto-safe.js fills both and loads first on every page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import nodeCrypto from 'node:crypto';

const ROOT = new URL('../../renderer/', import.meta.url);
const source = readFileSync(new URL('foart-crypto-safe.js', ROOT), 'utf8');
const run = crypto => {
  const ctx = { crypto, Math, Uint8Array, Uint32Array, DataView, ArrayBuffer, Promise, Error, String, Array, Object };
  ctx.globalThis = ctx;
  vm.runInNewContext(source, ctx);
  return ctx;
};

test('insecure page gets a v4 randomUUID', () => {
  const crypto = { getRandomValues: a => nodeCrypto.getRandomValues(a) };
  const ctx = run(crypto);
  const ids = new Set(Array.from({ length: 500 }, () => crypto.randomUUID()));
  assert.equal(ids.size, 500);
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(ctx.FoartSafeUUID(), /^[0-9a-f-]{36}$/);
});

test('insecure page gets a correct SHA-256 digest', async () => {
  const crypto = { getRandomValues: a => nodeCrypto.getRandomValues(a) };
  run(crypto);
  for (const n of [0, 3, 55, 56, 63, 64, 65, 1000, 70000]) {
    const bytes = nodeCrypto.randomBytes(n);
    const got = Buffer.from(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))).toString('hex');
    assert.equal(got, nodeCrypto.createHash('sha256').update(bytes).digest('hex'), `length ${n}`);
  }
  const buf = await crypto.subtle.digest({ name: 'SHA-256' }, new TextEncoder().encode('abc').buffer);
  assert.equal(Buffer.from(buf).toString('hex'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('secure browser keeps its own crypto', () => {
  const real = { randomUUID: () => 'native', subtle: { digest: () => 'native' }, getRandomValues() {} };
  run(real);
  assert.equal(real.randomUUID(), 'native');
  assert.equal(real.subtle.digest(), 'native');
});

test('every page loads the shim before its own scripts', () => {
  const index = readFileSync(new URL('index.html', ROOT), 'utf8');
  assert.ok(index.indexOf('foart-crypto-safe.js') > 0 && index.indexOf('foart-crypto-safe.js') < index.indexOf('<script src="./soft-round-brush.js'));
  const home = readFileSync(new URL('home-shell.html', ROOT), 'utf8');
  assert.ok(home.indexOf('foart-crypto-safe.js') > 0 && home.indexOf('foart-crypto-safe.js') < home.indexOf('novaflow-web-runtime.js'));
  const spine = readFileSync(new URL('spine-skeleton-editor.html', ROOT), 'utf8');
  assert.match(spine, /var need = \['foart-crypto-safe\.js',/);
});
