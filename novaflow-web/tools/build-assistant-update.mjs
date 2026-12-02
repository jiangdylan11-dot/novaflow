// Signed app update for the installed Foart assistant (worker/electron/compute-updater.cjs fetches it).
// The file set is read from worker/electron-builder-compute.json, so an update carries exactly what the
// installer carries, minus the parts only a reinstall can change (Electron itself, vendor/cloudflared.exe).
// Output, served by the site: <out>/manifest.json, <out>/manifest.sig, <out>/<version>/app.bin
//
//   node tools/build-assistant-update.mjs [--key=<private key .pem>] [--out=web-dist/assistant-update] [--only-machines=foart-PC1,foart-PC2]
//
// The private key (--key, else FOART_ASSISTANT_UPDATE_KEY, else admin/.secrets/assistant-update-private.pem)
// never goes into Git or a package; its public half is fixed in worker/electron/compute-boot.cjs.
// Losing the key means every machine needs one more reinstall. Users still click 更新 in the assistant
// before an update runs; this only publishes it.
import { readFile, writeFile, readdir, stat, rm, mkdir, mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, dirname, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { RELEASE_VERSION } from '../packages/shared/src/release.mjs';
import { prepareComputeRenderer } from './prepare-compute-renderer.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = join(ROOT, 'worker');
export const KEY_FILE = process.env.FOART_ASSISTANT_UPDATE_KEY ? resolve(process.env.FOART_ASSISTANT_UPDATE_KEY) : join(ROOT, 'admin/.secrets/assistant-update-private.pem');
// Raise together with SHELL_VERSION in compute-boot.cjs when an update needs a reinstall.
const MIN_SHELL = 1;
// Binaries that stay with the installer; the app keeps reading them from the install folder.
const SKIP_RESOURCES = new Set(['vendor']);

const toPosix = value => value.split(sep).join('/');
function globRegex(pattern) {
  let out = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') { out += '(?:.*/)?'; i += 2; } else { out += '.*'; i += 1; }
    } else if (c === '*') out += '[^/]*';
    else out += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + out + '$');
}
async function walk(dir, base = dir, found = []) {
  if (!existsSync(dir)) return found;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, base, found);
    else if (entry.isFile()) found.push(toPosix(relative(base, full)));
  }
  return found;
}
function select(names, patterns) {
  const include = patterns.filter(p => !p.startsWith('!')).map(globRegex);
  const exclude = patterns.filter(p => p.startsWith('!')).map(p => globRegex(p.slice(1)));
  return names.filter(name => include.some(r => r.test(name)) && !exclude.some(r => r.test(name)));
}

export function publicKeyOfBoot(source) {
  const hit = /Buffer\.from\('([A-Za-z0-9+/=]+)', 'base64'\), format: 'der', type: 'spki'/.exec(source);
  if (!hit) throw new Error('compute-boot.cjs 中找不到更新公钥');
  return hit[1];
}

export async function collectAssistantFiles({ rendererDir }) {
  const config = JSON.parse(await readFile(join(WORKER, 'electron-builder-compute.json'), 'utf8'));
  const files = new Map();
  const add = async (name, path) => {
    if (files.has(name)) throw new Error('更新包文件重复：' + name);
    files.set(name, await readFile(path));
  };
  // App files: the same top-level folders the builder walks, filtered by its own patterns.
  const roots = [...new Set(config.files.filter(p => !p.startsWith('!')).map(p => p.split('/')[0]))];
  for (const root of roots) {
    const full = join(WORKER, root);
    if (!existsSync(full)) continue;
    const names = (await stat(full)).isFile() ? [root] : (await walk(full)).map(name => root + '/' + name);
    for (const name of select(names, config.files)) if (name !== 'package.json') await add('app/' + name, join(WORKER, name));
  }
  const pkg = JSON.parse(await readFile(join(WORKER, 'package.json'), 'utf8'));
  files.set('app/package.json', Buffer.from(JSON.stringify({ ...pkg, ...config.extraMetadata, version: RELEASE_VERSION }, null, 2) + '\n'));
  for (const entry of config.extraResources) {
    if (SKIP_RESOURCES.has(entry.to)) continue;
    const from = entry.from === '../compute-renderer' ? rendererDir : resolve(WORKER, entry.from);
    if ((await stat(from)).isFile()) { await add(entry.to, from); continue; }
    for (const name of select(await walk(from), entry.filter || ['**/*'])) await add(entry.to + '/' + name, join(from, name));
  }
  return files;
}

export async function buildAssistantUpdate({ out = join(ROOT, 'web-dist/assistant-update'), onlyMachines = [], keyFile = KEY_FILE } = {}) {
  if (!existsSync(keyFile)) throw new Error('缺少助手更新私钥 ' + keyFile + '，不能发布助手更新');
  const privateKey = createPrivateKey(await readFile(keyFile));
  const derived = createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).toString('base64');
  if (derived !== publicKeyOfBoot(await readFile(join(WORKER, 'electron/compute-boot.cjs'), 'utf8'))) throw new Error('私钥与 compute-boot.cjs 中的公钥不配对');

  const rendererDir = await mkdtemp(join(tmpdir(), 'foart-compute-renderer-'));
  try {
    await prepareComputeRenderer({ outputDir: rendererDir });
    const files = await collectAssistantFiles({ rendererDir });
    for (const required of ['app/electron/compute-main.cjs', 'app/electron/compute-updater.cjs', 'app/src/compute-assistant.mjs', 'compute-renderer/compute-manifest.json']) {
      if (!files.has(required)) throw new Error('更新包缺少 ' + required);
    }
    const sorted = [...files.keys()].sort();
    const bundle = gzipSync(Buffer.from(JSON.stringify({ version: RELEASE_VERSION, files: Object.fromEntries(sorted.map(name => [name, files.get(name).toString('base64')])) })), { level: 9 });
    const manifest = {
      version: RELEASE_VERSION, minShell: MIN_SHELL, createdAt: new Date().toISOString(),
      bundle: RELEASE_VERSION + '/app.bin', bundleSha256: createHash('sha256').update(bundle).digest('hex'), bundleBytes: bundle.length,
      ...(onlyMachines.length ? { onlyMachines } : {}),
      files: Object.fromEntries(sorted.map(name => [name, createHash('sha256').update(files.get(name)).digest('hex')]))
    };
    const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 1) + '\n');
    await rm(out, { recursive: true, force: true });
    await mkdir(join(out, RELEASE_VERSION), { recursive: true });
    await writeFile(join(out, RELEASE_VERSION, 'app.bin'), bundle);
    await writeFile(join(out, 'manifest.json'), manifestBytes);
    await writeFile(join(out, 'manifest.sig'), sign(null, manifestBytes, privateKey).toString('base64') + '\n');
    return { out, version: RELEASE_VERSION, files: sorted.length, bundleBytes: bundle.length, onlyMachines };
  } finally { await rm(rendererDir, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = name => process.argv.find(value => value.startsWith('--' + name + '='))?.slice(name.length + 3);
  const result = await buildAssistantUpdate({
    keyFile: arg('key') ? resolve(arg('key')) : undefined,
    out: arg('out') ? resolve(arg('out')) : undefined,
    onlyMachines: (arg('only-machines') || '').split(',').map(value => value.trim()).filter(Boolean)
  });
  console.log(JSON.stringify(result));
}
