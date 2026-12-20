// Hot update of the installed assistant: compute-boot.cjs picks a signed, verified copy or falls back,
// compute-updater.cjs only stages what the signed manifest names. Electron is replaced by a stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, copyFile, readFile, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import Module from 'node:module';
import { publicKeyOfBoot, collectAssistantFiles } from '../../tools/build-assistant-update.mjs';

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const BOOT_SOURCE = readFileSync(join(ROOT, 'worker/electron/compute-boot.cjs'), 'utf8');
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const TEST_KEY = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

let app;
const originalLoad = Module._load;
Module._load = function (request, ...rest) { return request === 'electron' ? { app } : originalLoad.call(this, request, ...rest); };

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'foart-hot-update-'));
  const electronDir = join(dir, 'install/resources/app/electron');
  await mkdir(electronDir, { recursive: true });
  // The real boot, with the test key in place of the release key.
  await writeFile(join(electronDir, 'compute-boot.cjs'), BOOT_SOURCE.replace(publicKeyOfBoot(BOOT_SOURCE), TEST_KEY));
  await writeFile(join(electronDir, 'compute-main.cjs'), 'globalThis.__ran = "installed";');
  await copyFile(join(ROOT, 'worker/electron/compute-updater.cjs'), join(electronDir, 'compute-updater.cjs'));
  app = { isPackaged: true, getVersion: () => '2.0.500', getPath: () => join(dir, 'appData'), relaunched: 0, exited: 0,
    relaunch() { this.relaunched += 1; }, exit() { this.exited += 1; } };
  return { dir, electronDir, layers: join(dir, 'appData/Foart Compute/app-layers') };
}
function boot(electronDir) {
  for (const key of Object.keys(require.cache)) if (key.startsWith(dirname(electronDir)) || key.includes('app-layers')) delete require.cache[key];
  delete globalThis.__ran; delete globalThis.__foartBoot; delete process.env.FOART_APP_RESOURCES;
  require(join(electronDir, 'compute-boot.cjs'));
  return globalThis.__ran;
}
function release(version, files, extra = {}) {
  const names = Object.keys(files).sort();
  const bundle = gzipSync(Buffer.from(JSON.stringify({ version, files: Object.fromEntries(names.map(n => [n, Buffer.from(files[n]).toString('base64')])) })));
  const manifest = { version, minShell: 1, bundle: version + '/app.bin', bundleSha256: createHash('sha256').update(bundle).digest('hex'),
    files: Object.fromEntries(names.map(n => [n, createHash('sha256').update(files[n]).digest('hex')])), ...extra };
  const bytes = Buffer.from(JSON.stringify(manifest));
  return { bytes, sig: sign(null, bytes, privateKey).toString('base64'), bundle };
}
function serve(published) {
  globalThis.fetch = async url => {
    const name = String(url).replace('https://foart.net/assistant-update/', '');
    const body = name === 'manifest.json' ? published.bytes : name === 'manifest.sig' ? Buffer.from(published.sig) : name.endsWith('/app.bin') ? published.bundle : null;
    return body ? new Response(body) : new Response('missing', { status: 404 });
  };
}
async function updateTo(electronDir, published, { idle = () => true } = {}) {
  serve(published);
  const { createUpdater } = require(join(electronDir, 'compute-updater.cjs'));
  let restarted = 0;
  const updater = createUpdater({ isIdle: idle, idlePollMs: 5, restart: async () => { restarted += 1; } });
  await updater.check();
  return { updater, restarted: () => restarted };
}
const LAYER_MAIN = { 'app/electron/compute-main.cjs': 'globalThis.__ran = "layer:" + require("../src/v.cjs") + ":" + process.env.FOART_APP_RESOURCES.length;', 'app/src/v.cjs': 'module.exports = "2.0.501";' };

test('no update yet runs the installed copy', async () => {
  const { dir, electronDir } = await fixture();
  assert.equal(boot(electronDir), 'installed');
  assert.equal(globalThis.__foartBoot.version, '2.0.500');
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('reopening the assistant discovers a new release without restarting or repeatedly fetching', async t => {
  const { dir, electronDir } = await fixture();
  try {
    boot(electronDir);
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const { updater, restarted } = await updateTo(electronDir, release('2.0.500', LAYER_MAIN));
    serve(release('2.0.501', LAYER_MAIN));
    await updater.checkOnShow();
    assert.equal(updater.getState().state, 'idle');
    now += 30000;
    await updater.checkOnShow();
    assert.equal(updater.getState().state, 'ready');
    assert.equal(updater.getState().available, '2.0.501');
    assert.equal(restarted(), 0);
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 10 }); }
});

test('a signed newer update is staged, switched in only after the user clicks and no task runs, confirmed, and survives restarts', async () => {
  const { dir, electronDir, layers } = await fixture();
  boot(electronDir);
  let idle = true;
  const { updater, restarted } = await updateTo(electronDir, release('2.0.501', LAYER_MAIN), { idle: () => idle });
  assert.equal(updater.getState().state, 'ready');
  assert.ok(existsSync(join(layers, '2.0.501/layer.sig')));
  // Downloaded and verified, idle, yet nothing switches and the next start still runs the installed copy.
  await new Promise(done => setTimeout(done, 60));
  assert.equal(restarted(), 0);
  assert.equal(globalThis.__foartBoot.readState().current, undefined);
  assert.equal(boot(electronDir), 'installed');
  const { createUpdater } = require(join(electronDir, 'compute-updater.cjs'));
  await assert.rejects(createUpdater({}).apply(), /没有可更新的新版/);
  // The click: a running task still holds the switch; two idle readings in a row release it.
  idle = false;
  await updater.apply();
  assert.equal(updater.getState().state, 'waiting');
  await new Promise(done => setTimeout(done, 60));
  assert.equal(restarted(), 0);
  assert.equal(globalThis.__foartBoot.readState().current, undefined);
  idle = true;
  await new Promise(done => setTimeout(done, 60));
  assert.equal(restarted(), 1);
  assert.deepEqual(globalThis.__foartBoot.readState(), { current: '2.0.501', previous: null, pending: '2.0.501', attempts: 0 });
  assert.match(boot(electronDir), /^layer:2\.0\.501:\d+$/);
  assert.equal(globalThis.__foartBoot.version, '2.0.501');
  globalThis.__foartBoot.confirm();
  for (let i = 0; i < 5; i += 1) assert.match(boot(electronDir), /^layer:/);
  updater.stop();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('a release that comes out after one is staged replaces it, so one click lands on the newest', async () => {
  const { dir, electronDir, layers } = await fixture();
  boot(electronDir);
  const v = version => ({ ...LAYER_MAIN, 'app/src/v.cjs': 'module.exports = "' + version + '";' });
  const { updater, restarted } = await updateTo(electronDir, release('2.0.544', v('2.0.544')));
  assert.equal(updater.getState().available, '2.0.544');
  // A regular check after a newer release: the staged copy is replaced, the old one removed.
  serve(release('2.0.547', v('2.0.547')));
  await updater.check();
  assert.deepEqual([updater.getState().state, updater.getState().available], ['ready', '2.0.547']);
  assert.ok(!existsSync(join(layers, '2.0.544')));
  // A release between the last check and the click: the click itself fetches it first.
  serve(release('2.0.548', v('2.0.548')));
  await updater.apply();
  await new Promise(done => setTimeout(done, 60));
  assert.equal(restarted(), 1);
  assert.equal(globalThis.__foartBoot.readState().current, '2.0.548');
  assert.equal(boot(electronDir).split(':')[1], '2.0.548');
  // Unreachable site at the click: the verified staged copy is still used; nothing switches without a click.
  const { updater: second, restarted: again } = await updateTo(electronDir, release('2.0.549', v('2.0.549')));
  globalThis.fetch = async () => { throw new Error('offline'); };
  await second.check();
  assert.deepEqual([second.getState().state, second.getState().available, again()], ['ready', '2.0.549', 0]);
  await second.apply();
  await new Promise(done => setTimeout(done, 60));
  assert.equal(again(), 1);
  assert.equal(globalThis.__foartBoot.readState().current, '2.0.549');
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('unsigned, tampered or older updates are refused', async () => {
  const { dir, electronDir, layers } = await fixture();
  boot(electronDir);
  const forged = release('2.0.502', LAYER_MAIN); forged.sig = sign(null, forged.bytes, generateKeyPairSync('ed25519').privateKey).toString('base64');
  assert.equal((await updateTo(electronDir, forged)).updater.getState().state, 'idle');
  assert.ok(!existsSync(join(layers, '2.0.502')));
  const swapped = release('2.0.503', LAYER_MAIN); swapped.bundle = release('2.0.503', { ...LAYER_MAIN, 'app/src/v.cjs': 'module.exports = "evil";' }).bundle;
  assert.match((await updateTo(electronDir, swapped)).updater.getState().error, /校验失败/);
  assert.equal((await updateTo(electronDir, release('2.0.499', LAYER_MAIN))).updater.getState().available, '');
  const reinstall = await updateTo(electronDir, release('2.0.504', LAYER_MAIN, { minShell: 2 }));
  assert.equal(reinstall.updater.getState().state, 'reinstall');
  // A staged file changed on disk afterwards is caught at start, and the installed copy runs.
  await updateTo(electronDir, release('2.0.505', LAYER_MAIN));
  await writeFile(join(layers, '2.0.505/app/src/v.cjs'), 'module.exports = "edited";');
  globalThis.__foartBoot.writeState({ current: '2.0.505', pending: null });
  assert.equal(boot(electronDir), 'installed');
  assert.deepEqual(globalThis.__foartBoot.readState().bad, ['2.0.505']);
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('an update that never confirms or throws at start goes back to the previous copy', async () => {
  const { dir, electronDir } = await fixture();
  boot(electronDir);
  await updateTo(electronDir, release('2.0.501', LAYER_MAIN));
  await updateTo(electronDir, release('2.0.502', { ...LAYER_MAIN, 'app/src/v.cjs': 'module.exports = "2.0.502";' }));
  globalThis.__foartBoot.writeState({ current: '2.0.502', previous: '2.0.501', pending: '2.0.502', attempts: 0 });
  for (let i = 0; i < 3; i += 1) assert.match(boot(electronDir), /^layer:2\.0\.502:/);
  assert.match(boot(electronDir), /^layer:2\.0\.501:/);
  assert.deepEqual(globalThis.__foartBoot.readState().bad, ['2.0.502']);
  // Throwing while loading: marked bad, previous copy, relaunch.
  await updateTo(electronDir, release('2.0.506', { 'app/electron/compute-main.cjs': 'throw new Error("boom")' }));
  globalThis.__foartBoot.writeState({ ...globalThis.__foartBoot.readState(), current: '2.0.506', previous: '2.0.501', pending: '2.0.506', attempts: 0 });
  boot(electronDir);
  assert.equal(app.relaunched, 1);
  assert.equal(globalThis.__foartBoot.readState().current, '2.0.501');
  // A newer installer wins over an older update.
  app.getVersion = () => '2.0.600';
  assert.equal(boot(electronDir), 'installed');
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('the release file set matches the installer and resolves its own imports', async () => {
  const files = await collectAssistantFiles({ rendererDir: join(ROOT, 'compute-renderer') });
  for (const name of ['app/electron/compute-main.cjs', 'app/electron/compute-updater.cjs', 'app/electron/compute-boot.cjs', 'app/src/compute-assistant.mjs',
    'packages/shared/src/protocol.mjs', 'desktop-license/prompt-assistant-service.py', 'lora-catalogs/qwen-lora-catalog.cjs', 'matting/matting-runner.py']) assert.ok(files.has(name), name);
  assert.ok(![...files.keys()].some(name => name.startsWith('vendor/') || name.endsWith('.map') || name.includes('.secrets')));
  // Every relative import inside app/ lands on a file the update carries.
  for (const [name, data] of files) {
    if (!/\.(mjs|cjs)$/.test(name) || !name.startsWith('app/')) continue;
    for (const hit of data.toString('utf8').matchAll(/(?:from\s+|import\(\s*|require\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const target = join(dirname(name), hit[1]).split('\\').join('/');
      assert.ok(files.has(target) || files.has(target + '.js') || files.has(target + '.mjs'), name + ' -> ' + hit[1]);
    }
  }
});
