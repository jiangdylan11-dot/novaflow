// Fixed start-up shell of the installed Foart assistant. It never changes after install:
// everything it starts can be replaced by a signed app update (compute-updater.cjs), this file can not.
// It picks the newest verified update in <userData>/app-layers, or the copy that came with the installer.
// An update that does not reach "confirmed" within three starts is marked bad and the previous one runs.
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

// Raised only when an update needs something this shell cannot give (Electron, installer, this file).
const SHELL_VERSION = 1;
// Ed25519 public key; the private key exists only on the release machine.
const PUBLIC_KEY = crypto.createPublicKey({ key: Buffer.from('MCowBQYDK2VwAyEAe/UwYvJJRmN+M6B/lKSVw4BF02riCqjCeC/ZT3qs1jQ=', 'base64'), format: 'der', type: 'spki' });
const MAX_ATTEMPTS = 3;
const layersDir = path.join(app.getPath('appData'), 'Foart Compute', 'app-layers');
const stateFile = path.join(layersDir, 'state.json');

const versionParts = value => String(value || '').split('.').map(part => Number.parseInt(part, 10) || 0);
function compareVersions(a, b) {
  const x = versionParts(a), y = versionParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
function bootLog(message) {
  try { fs.mkdirSync(layersDir, { recursive: true }); fs.appendFileSync(path.join(layersDir, 'boot.log'), new Date().toISOString() + ' ' + message + '\n'); } catch { /* logging is best effort */ }
}
function readState() {
  try { const value = JSON.parse(fs.readFileSync(stateFile, 'utf8')); return value && typeof value === 'object' ? value : {}; }
  catch { return {}; }
}
function writeState(value) {
  fs.mkdirSync(layersDir, { recursive: true });
  fs.writeFileSync(stateFile + '.tmp', JSON.stringify(value, null, 2));
  fs.renameSync(stateFile + '.tmp', stateFile);
}
// The manifest is trusted only with a valid signature; files only with the hash the manifest names.
function verifyManifest(bytes, signature) {
  if (!crypto.verify(null, Buffer.from(bytes), PUBLIC_KEY, Buffer.from(String(signature || '').trim(), 'base64'))) throw new Error('更新清单签名无效');
  const manifest = JSON.parse(Buffer.from(bytes).toString('utf8'));
  if (!manifest || typeof manifest.version !== 'string' || !manifest.files || typeof manifest.files !== 'object') throw new Error('更新清单格式无效');
  for (const name of Object.keys(manifest.files)) {
    // Paths mirror the installed resources folder: app/... is the app, the rest sits beside it.
    if (!/^[A-Za-z0-9_\-][A-Za-z0-9._\-\/]*$/.test(name) || name.split('/').some(part => !part || part === '.' || part === '..') || /^layer\.(json|sig)$/.test(name)) throw new Error('更新清单含非法路径：' + name);
  }
  return manifest;
}
function verifyLayer(dir) {
  const manifest = verifyManifest(fs.readFileSync(path.join(dir, 'layer.json')), fs.readFileSync(path.join(dir, 'layer.sig'), 'utf8'));
  if (Number(manifest.minShell || 1) > SHELL_VERSION) throw new Error('更新需要重新安装 Foart');
  for (const [name, sha256] of Object.entries(manifest.files)) {
    const digest = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex');
    if (digest !== sha256) throw new Error('更新文件校验失败：' + name);
  }
  return manifest;
}

function pickLayer() {
  const state = readState();
  for (let guard = 0; guard < 3 && state.current; guard += 1) {
    const version = state.current;
    const dir = path.join(layersDir, version);
    let problem = '';
    if (compareVersions(version, app.getVersion()) <= 0) problem = '安装包版本更新';
    else if ((state.bad || []).includes(version)) problem = '已标记为失败';
    else if (state.pending === version && Number(state.attempts || 0) >= MAX_ATTEMPTS) problem = '连续 ' + MAX_ATTEMPTS + ' 次未能启动';
    if (!problem) {
      try { verifyLayer(dir); }
      catch (error) { problem = String(error.message || error); }
    }
    if (!problem) {
      if (state.pending === version) { state.attempts = Number(state.attempts || 0) + 1; writeState(state); }
      return { version, dir };
    }
    bootLog('不使用更新 ' + version + '：' + problem);
    if (problem !== '安装包版本更新') state.bad = [...new Set([...(state.bad || []), version])].slice(-20);
    state.current = state.previous && state.previous !== version ? state.previous : null;
    state.previous = null; state.pending = null; state.attempts = 0;
    writeState(state);
  }
  return null;
}

let layer = null;
if (app.isPackaged) {
  try { layer = pickLayer(); }
  catch (error) { bootLog('选择更新失败：' + String(error.message || error)); layer = null; }
}
globalThis.__foartBoot = Object.freeze({
  shellVersion: SHELL_VERSION,
  installedVersion: app.getVersion(),
  version: layer ? layer.version : app.getVersion(),
  layersDir, stateFile, compareVersions, verifyManifest, verifyLayer, readState, writeState, log: bootLog,
  // Called by the running app once it has proven itself (connected, or alive for a while).
  confirm() {
    if (!layer) return;
    const state = readState();
    if (state.current !== layer.version || state.pending !== layer.version) return;
    state.pending = null; state.attempts = 0; writeState(state);
    bootLog('更新 ' + layer.version + ' 已确认可用');
  }
});
if (layer) {
  process.env.FOART_APP_RESOURCES = layer.dir;
  bootLog('启动更新 ' + layer.version);
  try { require(path.join(layer.dir, 'app', 'electron', 'compute-main.cjs')); }
  catch (error) {
    // A broken update must not leave the user without an assistant: drop it and start again on the previous copy.
    bootLog('更新 ' + layer.version + ' 启动出错：' + String(error && error.stack || error));
    const state = readState();
    state.bad = [...new Set([...(state.bad || []), layer.version])].slice(-20);
    if (state.current === layer.version) { state.current = state.previous || null; state.previous = null; state.pending = null; state.attempts = 0; }
    writeState(state);
    app.relaunch(); app.exit(0);
  }
} else {
  require('./compute-main.cjs');
}
