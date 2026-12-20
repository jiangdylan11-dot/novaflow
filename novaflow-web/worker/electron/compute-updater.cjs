// Signed app updates for the installed assistant. Only works under compute-boot.cjs, which holds the
// public key and decides at start which copy runs; this file only downloads, verifies and stages.
// Flow: signed manifest -> bundle with the hash the manifest names -> every file checked against the
// manifest -> staged as <app-layers>/<version> -> the user clicks 更新 -> switched over when no task runs.
// Nothing new ever runs without that click: staging does not touch state.json, only apply() does.
const path = require('node:path');
const fs = require('node:fs');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const UPDATE_BASE = 'https://foart.net/assistant-update/';
const FIRST_CHECK_MS = 5 * 1000;
const SHOW_CHECK_INTERVAL_MS = 30 * 1000;
const CHECK_EVERY_MS = 3 * 60 * 60 * 1000;
const IDLE_POLL_MS = 30 * 1000;
const CONFIRM_AFTER_MS = 10 * 60 * 1000;

async function fetchBytes(url, timeoutMs = 120000) {
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error('下载失败 ' + response.status + '：' + url);
  return Buffer.from(await response.arrayBuffer());
}

function createUpdater({ log = () => {}, isIdle = () => false, restart = async () => {}, workerName = '', onChange = () => {}, idlePollMs = IDLE_POLL_MS } = {}) {
  const boot = globalThis.__foartBoot;
  let status = { state: boot ? 'idle' : 'off', version: boot?.version || '', available: '', error: '' };
  // checking holds the running check, so apply() can wait for it instead of switching to an older copy.
  let staged = null, checking = null, timers = [];
  const set = patch => { status = { ...status, ...patch }; onChange(status); };

  async function stage(manifestBytes, signature, manifest) {
    const dir = path.join(boot.layersDir, manifest.version);
    try { boot.verifyLayer(dir); return dir; } catch { /* not staged yet, or damaged: fetch again */ }
    const bundle = await fetchBytes(new URL(manifest.bundle, UPDATE_BASE).href, 10 * 60 * 1000);
    if (crypto.createHash('sha256').update(bundle).digest('hex') !== manifest.bundleSha256) throw new Error('更新包校验失败');
    const content = JSON.parse(zlib.gunzipSync(bundle).toString('utf8'));
    const names = Object.keys(manifest.files);
    if (content.version !== manifest.version || Object.keys(content.files || {}).length !== names.length) throw new Error('更新包与清单不一致');
    const temp = dir + '.part';
    fs.rmSync(temp, { recursive: true, force: true });
    for (const name of names) {
      const data = Buffer.from(String(content.files[name] ?? ''), 'base64');
      if (crypto.createHash('sha256').update(data).digest('hex') !== manifest.files[name]) throw new Error('更新文件校验失败：' + name);
      const target = path.join(temp, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
    }
    fs.writeFileSync(path.join(temp, 'layer.json'), manifestBytes);
    fs.writeFileSync(path.join(temp, 'layer.sig'), signature);
    boot.verifyLayer(temp);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(temp, dir);
    return dir;
  }

  function prune(keep) {
    try {
      for (const entry of fs.readdirSync(boot.layersDir, { withFileTypes: true })) {
        if (entry.isDirectory() && !keep.includes(entry.name)) fs.rmSync(path.join(boot.layersDir, entry.name), { recursive: true, force: true });
      }
    } catch { /* cleanup is best effort */ }
  }

  // Keeps checking after something is staged: a newer release replaces the staged copy, so one click
  // always lands on the newest verified version. Staging never switches anything.
  let lastCheck = -Infinity;
  function checkOnShow() {
    if (Date.now() - lastCheck < SHOW_CHECK_INTERVAL_MS) return checking || Promise.resolve();
    return check();
  }
  function check() {
    if (!boot || status.state === 'waiting' || status.state === 'restarting') return Promise.resolve();
    if (!checking) {
      lastCheck = Date.now();
      checking = runCheck().finally(() => { checking = null; });
    }
    return checking;
  }
  async function runCheck() {
    try {
      const [manifestBytes, signatureBytes] = await Promise.all([fetchBytes(UPDATE_BASE + 'manifest.json', 30000), fetchBytes(UPDATE_BASE + 'manifest.sig', 30000)]);
      const signature = signatureBytes.toString('utf8');
      const manifest = boot.verifyManifest(manifestBytes, signature);
      const state = boot.readState();
      if (boot.compareVersions(manifest.version, boot.version) <= 0) { if (!staged) set({ state: 'idle', available: '', error: '' }); return; }
      if (staged && boot.compareVersions(manifest.version, staged) <= 0) return;
      if ((state.bad || []).includes(manifest.version)) { if (!staged) set({ state: 'idle', available: manifest.version, error: '该更新曾启动失败，等待下一版' }); return; }
      if (Array.isArray(manifest.onlyMachines) && manifest.onlyMachines.length && !manifest.onlyMachines.includes(workerName)) return;
      if (Number(manifest.minShell || 1) > boot.shellVersion) { set({ state: 'reinstall', available: manifest.version, error: '' }); staged = null; log('新版 ' + manifest.version + ' 需要重新安装 Foart'); return; }
      const older = staged;
      if (!older) set({ state: 'downloading', available: manifest.version, error: '' });
      log('正在下载更新 ' + manifest.version);
      await stage(manifestBytes, signature, manifest);
      staged = manifest.version;
      // The superseded staged copy goes; the running copy and its fallback stay.
      if (older) prune([staged, state.current, state.previous].filter(Boolean));
      set({ state: 'ready', available: staged, error: '' });
      log('新版 ' + manifest.version + ' 已下载并校验，点「更新」后切换');
    } catch (error) {
      // A failed check keeps an already verified staged copy offered.
      set(staged ? { state: 'ready', available: staged, error: '' } : { state: 'idle', error: String(error.message || error) });
      log('检查更新失败', { error: String(error.message || error) });
    }
  }

  // Two idle readings 30 s apart, so a task that was just claimed is not cut off.
  function waitForIdle() {
    let idleOnce = false;
    const timer = setInterval(async () => {
      if (!isIdle()) { idleOnce = false; return; }
      if (!idleOnce) { idleOnce = true; return; }
      clearInterval(timer);
      const state = boot.readState();
      const previous = state.pending ? (state.previous || null) : (state.current || null);
      boot.writeState({ ...state, current: staged, previous, pending: staged, attempts: 0 });
      prune([staged, previous].filter(Boolean));
      set({ state: 'restarting' });
      log('切换到更新 ' + staged);
      try { await restart(); } catch (error) { log('切换更新失败', { error: String(error.message || error) }); }
    }, idlePollMs);
    timer.unref?.();
    timers.push(timer);
  }

  function start() {
    if (!boot) return;
    timers.push(setTimeout(() => boot.confirm(), CONFIRM_AFTER_MS));
    timers.push(setTimeout(() => void checkOnShow(), FIRST_CHECK_MS));
    timers.push(setInterval(() => void check(), CHECK_EVERY_MS + Math.floor(Math.random() * 10 * 60 * 1000)));
    for (const timer of timers) timer.unref?.();
  }
  function stop() { for (const timer of timers) { clearTimeout(timer); clearInterval(timer); } timers = []; }
  // The user's click in the assistant window; the only way a staged update gets switched in.
  let applying = false;
  async function apply() {
    if (!boot || !staged || status.state !== 'ready' || applying) throw new Error('没有可更新的新版');
    applying = true;
    try {
      // Ask once more right at the click, so a release that came out after staging is the one switched in.
      await check();
      if (!staged || status.state !== 'ready') throw new Error('没有可更新的新版');
    } finally { applying = false; }
    set({ state: 'waiting' });
    log('已确认更新到 ' + staged + '，当前任务结束后切换');
    waitForIdle();
  }
  return { start, stop, check, checkOnShow, apply, confirm: () => boot?.confirm(), getState: () => status };
}

module.exports = { createUpdater, UPDATE_BASE };
