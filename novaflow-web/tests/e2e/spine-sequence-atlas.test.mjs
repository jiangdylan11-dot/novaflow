import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import vm from 'node:vm';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import '../../renderer/spine-sequence-atlas.js';
const pack = globalThis.NovaFlowSequenceAtlas;
const frame = (w, h, x, y, color = [180, 90, 30, 128]) => {
  const pixels = new Uint8Array(w * h * 4);
  if (x >= 0) pixels.set(color, (y * w + x) * 4);
  return pixels;
};
function png(bytes) {
  const buffer = Buffer.from(bytes), width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20), chunks = [];
  assert.equal(buffer.subarray(1, 4).toString(), 'PNG');
  for (let i = 8; i < buffer.length;) {
    const size = buffer.readUInt32BE(i), name = buffer.subarray(i + 4, i + 8).toString();
    if (name === 'IDAT') chunks.push(buffer.subarray(i + 8, i + 8 + size));
    i += 12 + size;
  }
  const rows = inflateSync(Buffer.concat(chunks)), rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) { assert.equal(rows[y * (width * 4 + 1)], 0); rgba.set(rows.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4); }
  return { width, height, rgba };
}
async function output(options, frames) {
  const files = new Map(), writer = pack.createWriter({ ...options, write: async (name, data) => files.set(name, data) });
  for (const f of frames) await writer.addRgba(...f);
  const result = await writer.finish(options.json);
  return { files, result, json: JSON.parse(files.get(`${result.baseName}.json`)) };
}
async function runtime(version, atlasText, files) {
  const context = vm.createContext({ console, navigator: { userAgent: 'node' } });
  vm.runInContext(await readFile(new URL(`../../renderer/vendor/spine/spine-webgl-${version}.js`, import.meta.url), 'utf8'), context);
  const spine = context.spine;
  const atlas = new spine.TextureAtlas(atlasText, path => { const image = png(files.get(path)); return new spine.FakeTexture(image); });
  return { spine, atlas };
}

test('default exports only named JSON and original rectangular images, including blank frames', async () => {
  const rgba = frame(17, 9, 3, 5);
  const { files, json } = await output({ baseName: '三角烟雾', version: '3.8', fps: 12 }, [[rgba, 17, 9], [frame(17, 9, -1), 17, 9]]);
  assert.deepEqual([...files.keys()], ['images/三角烟雾_0000.png', 'images/三角烟雾_0001.png', '三角烟雾.json']);
  assert.deepEqual(png(files.get('images/三角烟雾_0000.png')).rgba, rgba);
  assert.equal(json.skins[0].attachments.slot['三角烟雾_0000'].height, 9);
  assert.equal(json.skeleton.images, 'images/');
  // 12 fps on the 30 fps timeline: the second picture starts at 1/12 s and first shows on frame 3
  assert.equal(json.animations.animation.slots.slot.attachment[1].time, 0.1);
});

test('trim offsets reconstruct every pixel and the official 3.8 runtime keeps world positions', async () => {
  const sources = [[frame(17, 9, 3, 5), 17, 9], [frame(17, 9, 12, 2, [50, 80, 100, 200]), 17, 9], [frame(17, 9, -1), 17, 9]];
  const { files, json } = await output({ baseName: 'smoke', version: '3.8', fps: 10, packed: true, settings: { maxWidth: 64, maxHeight: 64, premultiplyAlpha: false } }, sources);
  assert.equal([...files.keys()].some(name => name.startsWith('images/')), false);
  const { spine, atlas } = await runtime('3.8', files.get('smoke.atlas'), files);
  for (let i = 0; i < sources.length; i++) {
    const region = atlas.findRegion(`smoke_000${i}`), page = png(files.get(region.page.name)), reconstructed = new Uint8Array(17 * 9 * 4);
    for (let y = 0; y < region.height; y++) for (let x = 0; x < region.width; x++) {
      const target = ((9 - region.offsetY - region.height + y) * 17 + region.offsetX + x) * 4;
      reconstructed.set(page.rgba.subarray(((region.y + y) * page.width + region.x + x) * 4, ((region.y + y) * page.width + region.x + x) * 4 + 4), target);
    }
    assert.deepEqual(reconstructed, sources[i][0]);
  }
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(json), skeleton = new spine.Skeleton(data), state = new spine.AnimationState(new spine.AnimationStateData(data));
  state.setAnimation(0, 'animation', false); state.update(0.11); state.apply(skeleton); skeleton.updateWorldTransform();
  const attachment = skeleton.slots[0].getAttachment();
  assert.equal(attachment.name, 'smoke_0001'); assert.equal(attachment.width, 17); assert.equal(attachment.height, 9);
  assert.equal(attachment.region.offsetX, 12); assert.equal(attachment.region.offsetY, 6);
});

test('multiple pages never overlap, fit bounds and parse in official 4.0 runtime', async () => {
  const sources = Array.from({ length: 70 }, (_, i) => { const w = 9 + i % 18, h = 8 + i % 13; const rgba = new Uint8Array(w * h * 4).fill(255); return [rgba, w, h]; });
  const { files, result, json } = await output({ baseName: 'multi', version: '4.0', packed: true, settings: { maxWidth: 64, maxHeight: 64, trim: false } }, sources);
  assert(result.pages > 1);
  const { spine, atlas } = await runtime('4.0', files.get('multi.atlas'), files);
  assert.equal(atlas.regions.length, 70);
  for (let i = 0; i < atlas.regions.length; i++) {
    const a = atlas.regions[i]; assert(a.x >= 1 && a.y >= 1); assert(a.x + a.width < a.page.width); assert(a.y + a.height < a.page.height); assert(a.page.width <= 64 && a.page.height <= 64);
    for (const b of atlas.regions.slice(i + 1)) if (a.page === b.page) assert(a.x + a.width + 1 <= b.x - 1 || b.x + b.width + 1 <= a.x - 1 || a.y + a.height + 1 <= b.y - 1 || b.y + b.height + 1 <= a.y - 1);
  }
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(json);
  assert.equal(data.skins[0].getAttachments().length, 70);
});

test('PMA is encoded into bytes exactly once and declares the matching atlas flag', async () => {
  const { files } = await output({ baseName: 'pma', version: '4.2', packed: true, settings: { premultiplyAlpha: true } }, [[frame(1, 1, 0, 0), 1, 1]]);
  const rgba = png(files.get('pma.png')).rgba;
  assert.deepEqual([...rgba.subarray(0, 4)], [90, 45, 15, 128]);
  assert.match(files.get('pma.atlas'), /pma: true/);
});

test('native Sequence references and AI multi-board timings survive packing', async () => {
  // 4.1 / 4.2 key every picture like 3.x (2026-11-22 Dylan: 4.1 导出没有 K 帧)
  for (const version of ['4.1', '4.2']) {
    const { json, files } = await output({ baseName: 'native', version, packed: true, loop: false }, [[frame(3, 7, 1, 2), 3, 7], [frame(3, 7, -1), 3, 7]]);
    assert.deepEqual(json.animations.animation.slots.slot.attachment.map(key => key.name), ['native_0000', 'native_0001']);
    assert.equal(json.animations.animation.attachments, undefined);
    assert.match(files.get('native.atlas'), /native_0001/);
  }
  const original = { skeleton: { spine: '3.8.99' }, skins: { default: { a: { first: { path: 'board_1_0000', width: 100, height: 100 } } } }, animations: { custom: { slots: { a: { attachment: [{ time: 0.123, name: 'first' }] } } } } };
  const { json } = await output({ baseName: 'boards', version: '3.8', packed: true, json: original }, [[frame(5, 9, 1, 2), 5, 9, 'board_1_0000']]);
  // the board's key at 0.123 s shows from the next whole 30 fps frame (4)
  assert.deepEqual(json.animations, { custom: { slots: { a: { attachment: [{ time: 0.1333, name: 'first' }] } } } }); assert.equal(json.skins[0].attachments.a.first.height, 9); assert.equal(json.skeleton.images, './');
});

test('oversized frames, duplicates and failed disk writes cannot report success', async () => {
  const writer = pack.createWriter({ baseName: 'limit', packed: true, settings: { maxWidth: 64, maxHeight: 64, trim: false }, write: async () => {} });
  await assert.rejects(writer.addRgba(frame(64, 64, 0, 0), 64, 64), /超出图集尺寸/);
  await writer.addRgba(frame(3, 3, 0, 0), 3, 3, 'duplicate'); await assert.rejects(writer.addRgba(frame(3, 3, 0, 0), 3, 3, 'duplicate'), /重复/);
  const write = pack.createFileWriter({ api: { writeBinaryFile: async () => ({ ok: false, error: 'disk full' }) }, dir: 'D:/test' });
  await assert.rejects(write('test.json', '{}'), /disk full/); await assert.rejects(write('../test.png', new Uint8Array()), /路径无效/);
});

test('loaded particle action uses actual rendered frames; ordinary PNG stays separate', async () => {
  const html = await readFile(new URL('../../renderer/index.html', import.meta.url), 'utf8'), path = html.match(/src="\.\/(assets\/index-[^"]+\.js)\?/)[1], bundle = await readFile(new URL(`../../renderer/${path}`, import.meta.url), 'utf8');
  const start = bundle.indexOf('Ms=async(') + 3, end = bundle.indexOf('},Ns=async', start) + 1;
  for (const mode of ['packed', 'loose', 'plain']) {
    const saved = new Map(); let steps = 0;
    const context2d = { clearRect() {}, drawImage() {}, getImageData: (_, __, w, h) => ({ data: frame(w, h, steps % w, 2) }) };
    const context = vm.createContext({ window: { NovaFlowSequenceAtlas: pack, electronAPI: { writeBinaryFile: async p => { saved.set(`${p.dir}/${p.fileName}`, p.bytes); if (mode !== 'plain') assert.equal(p.spineSequenceNamed, true); return { ok: true }; } } }, document: { createElement: () => ({ getContext: () => context2d }) }, TextEncoder, Blob,
      Ds: async () => 'original-name', As: async () => [], fi: class { setSprites() {} reset() {} step() { steps++; } }, js: async () => new Blob(['ordinary']), console });
    const action = vm.runInContext(`(${bundle.slice(start, end)})`, context);
    await action({ activeConfig: { systemName: 'edited', loopAnimation: false }, seqFps: 10, seqDurationSec: 0.2, seqW: 17, seqH: 25, seqScalePct: 100, seqExportSpineProject: mode !== 'plain', seqSpineVer: '3.8', exportBaseName: '用户命名', atlasPack: mode === 'packed', makeExportBaseName: x => x, getSystemSpriteDataUrlsForExport: () => [], framesOutDir: 'out/images', spineOutDir: 'out' });
    assert.equal(steps, 2);
    if (mode === 'plain') { assert.equal(saved.size, 3); assert([...saved.keys()].every(path => path.includes('frames_original-name_'))); }
    else { const json = JSON.parse(new TextDecoder().decode(saved.get('out/用户命名.json'))); assert.equal(json.skeleton.height, 25); assert.equal(saved.has('out/用户命名.atlas'), mode === 'packed'); assert.equal(json.skins[0].attachments.slot['用户命名_0000'].width, 17); }
  }
  const ni = bundle.slice(bundle.indexOf('ni=async n=>'), bundle.indexOf('},ri=', bundle.indexOf('ni=async n=>')));
  assert.equal((ni.match(/await nfSequenceWriter.addCanvas\(U,/g) || []).length, 3); assert.match(ni, /k&&!n\?\.noSpine\?window.NovaFlowSequenceAtlas/); assert.match(ni, /nfSequenceWriter.finish\(C\)/);
  const brand = await readFile(new URL('../../renderer/novaflow-brand-runtime.js', import.meta.url), 'utf8');
  const guard = brand.slice(brand.indexOf('async function prepareNovaflowWriteBinaryPayloadForManualExport'), brand.indexOf('async function prepareNovaflowWriteBinaryPayloadForManualExport') + 180);
  assert.match(guard, /if \(payload\?\.spineSequenceNamed === true\) return payload/);
});

test('loaded AI cutout action exports the edited alpha frames and preserves the raw video writer', async () => {
  const bundle = await readFile(new URL('../../renderer/assets/index-BbIa-2NM.js', import.meta.url), 'utf8');
  const start = bundle.indexOf('ni=async n=>') + 3, end = bundle.indexOf('},ri=', start) + 1;
  for (const mode of ['packed', 'loose', 'video']) {
    const saved = new Map(), rawFrames = [], rgba = frame(17, 25, 3, 5), media = { currentTime: 0, videoWidth: 17, videoHeight: 25, duration: 0.2, pause() {} };
    const document = { createElement: () => {
      const canvas = { width: 1, height: 1 }; let data;
      canvas.getContext = () => ({ clearRect() {}, drawImage(image) { if (image.rgba) data = image.rgba; }, putImageData(image) { data = image.data; }, getImageData: () => ({ data: data || new Uint8Array(canvas.width * canvas.height * 4) }) });
      return canvas;
    } };
    const ref = current => ({ current }), api = { pickDirectory: async () => ({ dir: 'AI' }), writeBinaryFile: async p => { saved.set(`${p.dir}/${p.fileName}`.replaceAll('\\', '/'), p.bytes); return { ok: true }; } };
    const context = vm.createContext({ console, CustomEvent, setTimeout, clearTimeout, window: { dispatchEvent() {} }, document, Blob, TextEncoder, CompressionStream, Response,
      createImageBitmap: async blob => ({ ...png(new Uint8Array(await blob.arrayBuffer())), close() {} }), HTMLImageElement: class {},
      e: { sourceFps: 10 }, t: ref(media), l: 10, N: true, V: true, M: api, k: true, A: '3.8', w: 10, E: 10, T: false, R: 'ai', ce: null, nfGreenScreen: false,
      c: 100, o: 17, s: 25, r: 'edited.png', a: 0.2, u: false, d: 0, f: 1,
      G: ref({ fps: 10, times: [0, 0.1] }), U: ref(new Map()), En: ref(false), Sn: ref(0), ln: ref({ token: 0 }), Yn() {}, nfPauseCutoutPlayback() {},
      nfCreateCutoutExportReader: async media => ({ media, release() {} }), Rt: async () => {}, wt: async () => {},
      rr: async () => ({ width: 17, height: 25, imageData: { data: rgba } }),
      It: async canvas => new Blob([await pack.encodePng(canvas.getContext().getImageData().data, canvas.width, canvas.height)]),
      Z: (value, min, max) => Math.max(min, Math.min(max, value)), Q: value => Math.max(0, Math.min(1, value)),
      yr: '', Zt: ref(new Map()), ye: '#00ff00', _e: [], De: 0, ke: 1, je: 0, Ne: 0, Y: 0, Be: 0, Ie: 0, Re: 1, Kt: ref(null), Ut: new Map(), alert(message) { throw new Error(message); }
    });
    vm.runInContext(await readFile(new URL('../../renderer/spine-sequence-atlas.js', import.meta.url), 'utf8'), context);
    context.window.NovaFlowSequenceAtlas = context.NovaFlowSequenceAtlas;
    const action = vm.runInContext(`(${bundle.slice(start, end)})`, context);
    const result = await action({ baseName: 'AI烟雾', atlasPack: mode === 'packed', silent: true, throwOnError: true, ...(mode === 'video' ? { noSpine: true, rawDir: true, rawFrameWriter: async payload => rawFrames.push(payload) } : {}) });
    assert.equal(result.height, 25);
    if (mode === 'video') { assert.equal(saved.size, 0); assert.equal(rawFrames.length, 2); assert.deepEqual(rawFrames[0].bytes, rgba); }
    else {
      assert.equal(saved.has('AI/Foart/AI烟雾.atlas'), mode === 'packed');
      const json = JSON.parse(new TextDecoder().decode(saved.get('AI/Foart/AI烟雾.json')));
      assert.equal(json.skins[0].attachments.slot_1['AI烟雾_0000'].height, 25);
      if (mode === 'loose') assert.deepEqual(png(saved.get('AI/Foart/images/AI烟雾_0000.png')).rgba, rgba);
      else { const { atlas } = await runtime('3.8', new TextDecoder().decode(saved.get('AI/Foart/AI烟雾.atlas')), new Map([...saved].map(([name, bytes]) => [name.split('/').pop(), bytes]))); assert.equal(atlas.regions[0].offsetX, 3); assert.equal(atlas.regions[0].offsetY, 19); }
    }
  }
});

test('loaded export dialog keeps hook order and shows packing controls only under the Spine switch', async () => {
  const bundle = await readFile(new URL('../../renderer/assets/index-BbIa-2NM.js', import.meta.url), 'utf8');
  const start = bundle.indexOf('function Ei(e){let{exportTab'), end = bundle.indexOf('function ', start + 15);
  const props = { setSeqExportMode() {}, setVideoExportMode() {}, exportName: 'test', seqSpineVer: '4.1' };
  let hooks = 0;
  const context = vm.createContext({ _: { useState: () => { hooks++; return [false, () => {}]; }, useEffect: () => { hooks++; } }, X: { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }), Fragment: 'fragment' }, window: { NovaFlowSequenceAtlasUI: { controls: (_, props) => ({ packingControls: props }) } }, mn: 'scale', hn: 'toggle', gn: 'label', yn: 'select' });
  const component = vm.runInContext(`(${bundle.slice(start, end)})`, context);
  assert.equal(component(props), null); assert.equal(hooks, 2);
  for (const enabled of [false, true]) {
    hooks = 0; const tree = component({ ...props, exportTab: 'seq', seqExportSpineProject: enabled });
    assert.equal(hooks, 2); const matches = [];
    (function walk(node) { if (!node || typeof node !== 'object') return; if (node.packingControls) matches.push(node.packingControls); Object.values(node).forEach(value => { if (Array.isArray(value)) value.forEach(walk); else walk(value); }); })(tree);
    assert.equal(matches.length, enabled ? 1 : 0); if (enabled) assert.equal(matches[0].packed, false);
  }
});

// Optional official npm runtime fixtures, outside shipped application assets.
// Frames A A A B B C at 10 fps: a pause held for several frames packs once and the timeline holds it.
const held = () => { const a = frame(17, 9, 3, 5), b = frame(17, 9, 12, 2, [50, 80, 100, 200]), c = frame(17, 9, -1); return [a, a, a, b, b, c].map(rgba => [rgba, 17, 9]); };
const expectedAt = [[0.05, 0], [0.25, 0], [0.35, 1], [0.52, 2]];

test('held frames pack once and the 3.8 slot timeline keeps the earlier attachment', async () => {
  const { files, result, json } = await output({ baseName: 'hold', version: '3.8', fps: 10, packed: true, settings: { maxWidth: 64, maxHeight: 64 } }, held());
  assert.equal(result.frames, 6); assert.equal(result.regions, 3);
  assert.deepEqual(Object.keys(json.skins[0].attachments.slot), ['hold_0000', 'hold_0001', 'hold_0002']);
  assert.deepEqual(json.animations.animation.slots.slot.attachment, [{ time: 0, name: 'hold_0000' }, { time: 0.3, name: 'hold_0001' }, { time: 0.5, name: 'hold_0002' }, { time: 0.6, name: 'hold_0000' }]);
  const { spine, atlas } = await runtime('3.8', files.get('hold.atlas'), files);
  assert.equal(atlas.regions.length, 3);
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(json);
  assert(Math.abs(data.animations[0].duration - 0.6) < 1e-6);
  for (const [time, index] of expectedAt) {
    const skeleton = new spine.Skeleton(data), state = new spine.AnimationState(new spine.AnimationStateData(data));
    state.setAnimation(0, 'animation', false); state.update(time); state.apply(skeleton);
    assert.equal(skeleton.slots[0].getAttachment().name, `hold_000${index}`, `t=${time}`);
  }
  const loose = await output({ baseName: 'hold', version: '3.8', fps: 10 }, held());
  assert.deepEqual([...loose.files.keys()], ['images/hold_0000.png', 'images/hold_0001.png', 'images/hold_0002.png', 'hold.json']);
  // picture exports (粒子 / 骨骼动画) still turn merging off themselves
  const off = await output({ baseName: 'hold', version: '3.8', fps: 10, packed: true, settings: { dedupe: false } }, held());
  assert.equal(off.result.regions, 6); assert.equal(off.json.animations.animation.slots.slot.attachment.length, 7);
});

test('sequence exports merge held frames even when an old saved setting turned it off', async () => {
  const store = { 'novaflow-sequence-atlas-settings': JSON.stringify({ dedupe: false, scale: 50 }) };
  const sandbox = { localStorage: { getItem: (k) => store[k] ?? Object.values(store)[0] }, NovaFlowSequenceAtlas: pack };
  sandbox.globalThis = sandbox; sandbox.window = sandbox; sandbox.self = sandbox;
  vm.runInContext(await readFile(new URL('../../renderer/spine-sequence-atlas-ui.js', import.meta.url), 'utf8'), vm.createContext(sandbox));
  const settings = sandbox.NovaFlowSequenceAtlasUI.readSettings();
  assert.equal(settings.dedupe, true); assert.equal(settings.scale, 50);
});

test('a loop that comes back to its first pose reuses the first picture; a moved pose never does', async () => {
  // 2026-11-22 Dylan: 0、37、38 在我肉眼里看基本是一样的
  const W = 256, H = 256;
  const pose = (cx, noise) => { const px = new Uint8Array(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x - cx, y - 128) < 60) px.set([200 + ((x * 7 + y * 13 + noise) % 9), 120, 60, 255], (y * W + x) * 4); return px; };
  const clip = [pose(100, 0), pose(116, 1), pose(132, 2), pose(116, 3), pose(100, 4)];   // out and back; the way back repeats the poses with new flicker
  const { result, json } = await output({ baseName: 'loop', version: '3.8', fps: 10 }, clip.map(px => [px, W, H]));
  assert.equal(result.regions, 3);
  assert.deepEqual(json.animations.animation.slots.slot.attachment.map(k => k.name), ['loop_0000', 'loop_0001', 'loop_0002', 'loop_0001', 'loop_0000', 'loop_0000']);
});

test('merged frames hold the picture on screen: the animation keeps the video frame count', async () => {
  // 2026-11-22 Dylan: 动画 K 帧数量是不能变的，去除同样帧的前提是表现的动画和去除之前是一样的
  const W = 256, H = 256;
  const pose = (cx) => { const px = new Uint8Array(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x - cx, y - 128) < 60) px.set([200 + ((x * 7 + y * 13) % 9), 120, 60, 255], (y * W + x) * 4); return px; };
  const flicker = (px) => px.map((v, i) => (i % 4 === 3 || !px[i - (i % 4) + 3]) ? v : Math.max(0, Math.min(255, v + ((((i >> 2) % W) + Math.floor((i >> 2) / W)) % 2 ? 40 : -40))));
  const a = pose(100), b = pose(140);
  const { result, json } = await output({ baseName: 'fl', version: '3.8', fps: 15, loop: false }, [[a, W, H], [flicker(a), W, H], [Uint8Array.from(a), W, H], [b, W, H], [flicker(b), W, H]]);
  assert.equal(result.regions, 2);
  const keys = json.animations.animation.slots.slot.attachment;
  assert.deepEqual(keys.map(k => [Math.round((k.time || 0) * 30), k.name]), [[0, 'fl_0000'], [6, 'fl_0001'], [9, 'fl_0001']]);   // 5 frames × 2 = 10 frames long, as before merging
});

test('a held frame with a few codec specks still merges; a 1% change stays its own picture', async () => {
  const size = 40, base = new Uint8Array(size * size * 4).fill(200);
  const specks = Uint8Array.from(base); for (let i = 0; i < 7; i++) specks.set([0, 0, 0, 255], (i * 211 % (size * size)) * 4);   // 7 of 1600 pixels = 0.44%
  const moved = Uint8Array.from(base); for (let i = 0; i < 17; i++) moved.set([0, 0, 0, 255], (i * 97 % (size * size)) * 4);     // 17 pixels = 1.06%
  const { result } = await output({ baseName: 'specks', version: '3.8', fps: 30 }, [[base, size, size], [specks, size, size], [moved, size, size]]);
  assert.equal(result.regions, 2);
});

test('AI multi-board JSON: aliased 3.8 attachments and a shortened 4.1 Sequence still play every logical frame', async () => {
  const names = i => `board_1_${String(i).padStart(4, '0')}`;
  const frames38 = held().map((f, i) => [...f, names(i)]);
  const original = { skeleton: { spine: '3.8.99' }, bones: [{ name: 'root' }], slots: [{ name: 'slot_1', bone: 'root', attachment: names(0) }], skins: { default: { slot_1: Object.fromEntries(frames38.map(f => [f[3], { width: 1, height: 1 }])) } },
    animations: { animation_1: { slots: { slot_1: { attachment: frames38.map((f, i) => ({ time: i / 10, name: f[3] })) } } } } };
  const { files, json } = await output({ baseName: 'boards', version: '3.8', packed: true, json: original }, frames38);
  assert.equal(json.skins[0].attachments.slot_1[names(2)].path, names(0)); assert.equal(json.skins[0].attachments.slot_1[names(0)].path, undefined);
  assert.deepEqual(json.animations.animation_1.slots.slot_1.attachment.map(key => key.time), [0, 0.3, 0.5]);
  const { spine, atlas } = await runtime('3.8', files.get('boards.atlas'), files);
  assert.equal(atlas.regions.length, 3);
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(json);
  for (const [time, index] of expectedAt) {
    const skeleton = new spine.Skeleton(data), state = new spine.AnimationState(new spine.AnimationStateData(data));
    state.setAnimation(0, 'animation_1', false); state.update(time); state.apply(skeleton);
    assert.equal(skeleton.slots[0].getAttachment().region.name, names(index), `t=${time}`);
  }
  const native = { skeleton: { spine: '4.1.24' }, bones: [{ name: 'root' }], slots: [{ name: 'slot_1', bone: 'root', attachment: 'board_1_seq' }],
    skins: [{ name: 'default', attachments: { slot_1: { board_1_seq: { width: 1, height: 1, path: 'board_1_', sequence: { count: 6, start: 0, digits: 4, setup: 0 } } } } }],
    animations: { animation_1: { attachments: { default: { slot_1: { board_1_seq: { sequence: [{ time: 0, mode: 'loop', index: 0, delay: 0.1 }, { time: 0.5, mode: 'hold', index: 0, delay: 0.1 }] } } } } } } };
  const packed41 = await output({ baseName: 'boards', version: '4.1', packed: true, json: native }, frames38);
  assert.equal(packed41.json.skins[0].attachments.slot_1.board_1_seq.sequence.count, 3);
  assert.deepEqual(packed41.json.animations.animation_1.attachments.default.slot_1.board_1_seq.sequence, [{ time: 0, mode: 'hold', index: 0, delay: 0.1 }, { time: 0.3, mode: 'hold', index: 1, delay: 0.1 }, { time: 0.5, mode: 'hold', index: 0, delay: 0.1 }]);
  assert.equal(packed41.result.regions, 3); assert.match(packed41.files.get('boards.atlas'), /board_1_0002/); assert.doesNotMatch(packed41.files.get('boards.atlas'), /board_1_0003/);
});

const fixtureRuntime = async file => {
  const sandbox = { console, TextDecoder, TextEncoder, Math, Float32Array, Int16Array, Uint16Array, Uint8Array, DataView, Map, Set, Error, setTimeout, atob, btoa };
  sandbox.globalThis = sandbox; sandbox.window = sandbox;
  vm.runInContext(await readFile(new URL(`../fixtures/spine-runtimes/${file}`, import.meta.url), 'utf8') + ';this.__spine = spine', vm.createContext(sandbox));
  return sandbox.__spine;
};
for (const [version, file] of [['4.1', 'spine-core-4.1.24.js'], ['4.2', 'spine-core-4.2.120.js']]) {
  test(`spine-core ${version} plays the keyed held frames at the right times`, async () => {
    const spine = await fixtureRuntime(file);
    const { files, json, result } = await output({ baseName: 'hold', version, packed: true, fps: 10, loop: false }, held());
    assert.equal(result.regions, 3);
    assert.deepEqual(json.animations.animation.slots.slot.attachment.map(key => key.time), [0, 0.3, 0.5, 0.5667]);
    const atlas = new spine.TextureAtlas(files.get('hold.atlas'));
    for (const page of atlas.pages) page.setTexture(new spine.FakeTexture(png(files.get(page.name))));
    const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(json);
    for (const [time, index] of expectedAt) {
      const skeleton = new spine.Skeleton(data), state = new spine.AnimationState(new spine.AnimationStateData(data));
      state.setAnimation(0, 'animation', false); state.update(time); state.apply(skeleton);
      assert.equal(skeleton.slots[0].getAttachment().region.name, `hold_000${index}`, `t=${time}`);
    }
  });
}

test('held copies that came back through a lossy clip still merge; a small real change never does', async () => {
  const base = new Uint8Array(64 * 64 * 4); for (let i = 0; i < base.length; i++) base[i] = (i * 7919) % 251;
  // Codec noise: a few levels on a minority of bytes, as measured after x264 / VP9 decoding.
  let seed = 1; const noise = (amount) => base.map(v => { seed = (seed * 48271) % 2147483647; if (seed % 4) return v; const d = (seed % (2 * amount + 1)) - amount; return Math.max(0, Math.min(255, v + d)); });
  const blink = base.slice(); for (let y = 20; y < 32; y++) for (let x = 20; x < 32; x++) { const i = (y * 64 + x) * 4; blink[i] = Math.min(255, blink[i] + 60); blink[i + 1] = Math.max(0, blink[i + 1] - 60); }
  // A fringe pixel (alpha 2) whose unpremultiplied RGB flips between 0 and 255 is invisible and never a change.
  const fringe = noise(13); for (let x = 0; x < 64; x++) { const i = x * 4; fringe[i] = 255 - base[i]; fringe[i + 1] = 255 - base[i + 1]; fringe[i + 2] = 255 - base[i + 2]; fringe[i + 3] = 2; base[i + 3] = 1; }
  const { result, json } = await output({ baseName: 'clip', version: '3.8', fps: 10, packed: true }, [[base, 64, 64], [noise(13), 64, 64], [fringe, 64, 64], [blink, 64, 64], [noise(13), 64, 64]]);
  // the last copy comes back to the first picture (not just the one before it); the blink stays its own picture
  assert.equal(result.regions, 2);
  assert.deepEqual(json.animations.animation.slots.slot.attachment.map(key => key.name), ['clip_0000', 'clip_0001', 'clip_0000', 'clip_0000']);
});

test('atlas scale shrinks the packed pixels only; attachments keep the source size and the 3.8 runtime maps the region', async () => {
  const rgba = new Uint8Array(40 * 20 * 4);
  for (let y = 4; y < 12; y++) for (let x = 8; x < 24; x++) rgba.set([200, 100, 50, 255], (y * 40 + x) * 4);
  const { files, json } = await output({ baseName: 'half', version: '3.8', fps: 10, packed: true, settings: { scale: 50 } }, [[rgba, 40, 20]]);
  const { spine, atlas } = await runtime('3.8', files.get('half.atlas'), files);
  const region = atlas.findRegion('half_0000'), page = png(files.get('half.png'));
  assert.deepEqual([region.originalWidth, region.originalHeight, region.width, region.height, region.offsetX, region.offsetY], [20, 10, 8, 4, 4, 4]);
  assert.deepEqual([...page.rgba.subarray(((region.y + 1) * page.width + region.x + 1) * 4, ((region.y + 1) * page.width + region.x + 1) * 4 + 4)], [200, 100, 50, 255]);
  assert.deepEqual([json.skins[0].attachments.slot.half_0000.width, json.skins[0].attachments.slot.half_0000.height, json.skeleton.width], [40, 20, 40]);
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(json), attachment = data.defaultSkin.getAttachment(0, 'half_0000');
  assert.equal(attachment.width, 40); assert.equal(attachment.region.originalWidth, 20);
  // Hidden-but-on packer options stay on.
  assert.equal(pack.normalizeSettings({}).duplicatePadding, true); assert.equal(pack.normalizeSettings({}).bleed, true);
  const ui = await readFile(new URL('../../renderer/spine-sequence-atlas-ui.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ui, /toggle\('(duplicatePadding|bleed)'/); assert.match(ui, /number\('scale'/);
});

test('mesh pictures keep their whitespace so mesh UVs never reach neighbouring atlas pictures', async () => {
  const { files } = await output({ baseName: 'mesh', version: '3.7', packed: true, json: { skeleton: { spine: '3.7.94' }, bones: [{ name: 'root' }], slots: [], skins: [] } },
    [[frame(20, 30, 10, 15), 20, 30, 'card', { keepWhitespace: true }], [frame(20, 30, 10, 15), 20, 30, 'icon']]);
  const atlas = String(files.get('mesh.atlas'));
  assert.match(atlas, /card\n  rotate: false\n  xy: \d+, \d+\n  size: 20, 30\n  orig: 20, 30\n  offset: 0, 0/);
  assert.match(atlas, /icon\n  rotate: false\n  xy: \d+, \d+\n  size: 1, 1\n  orig: 20, 30/);
});

test('文件夹 packing: each picture folder gets its own pages, the 4.2 runtime reads them', async () => {
  const pic = (name, group) => [frame(20, 20, 10, 10), 20, 20, name, { group }];
  // callers sort by folder; a folder never shares a page with another even when it would fit
  const pictures = [pic('a1', 'blue/images'), pic('a2', 'blue/images'), pic('b1', '资料'), pic('b2', '资料'), pic('c1', '')];
  const json = { skeleton: { spine: '4.2.19' }, bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'a1' }],
    skins: [{ name: 'default', attachments: { s: Object.fromEntries(pictures.map(([, , , n]) => [n, { width: 20, height: 20 }])) } }], animations: {} };
  const { files } = await output({ baseName: 'f', version: '4.2', packed: true, json, settings: { maxWidth: 256, maxHeight: 256, dedupe: false } }, pictures);
  const atlas = String(files.get('f.atlas'));
  const pages = atlas.split(/\n(?=[^\s].*\.png\n)/).map((block) => ({ page: block.trim().split('\n')[0], regions: [...block.matchAll(/^(\w\d)$/gm)].map((m) => m[1]) }));
  assert.deepEqual(pages, [{ page: 'f.png', regions: ['a1', 'a2'] }, { page: 'f_2.png', regions: ['b1', 'b2'] }, { page: 'f_3.png', regions: ['c1'] }]);
  const sandbox = { console, TextDecoder, TextEncoder, Math, Float32Array, Int16Array, Uint16Array, Uint8Array, DataView, Map, Set, Error, setTimeout };
  sandbox.globalThis = sandbox; sandbox.window = sandbox;
  vm.runInContext(await readFile(new URL('../fixtures/spine-runtimes/spine-core-4.2.120.js', import.meta.url), 'utf8') + '\n;this.__spine = spine', vm.createContext(sandbox));
  const spine = sandbox.__spine, read = new spine.TextureAtlas(atlas);
  assert.deepEqual([...read.pages.map((p) => p.name)], ['f.png', 'f_2.png', 'f_3.png']);
  assert.equal(read.findRegion('b2').page.name, 'f_2.png');
});

test('叠加 pictures go on their own black-backed JPG pages (pma false), the 4.2 runtime reads both kinds', async () => {
  const pic = (name, format) => [frame(20, 20, 10, 10, [200, 100, 50, 128]), 20, 20, name, { format }];
  const pictures = [pic('n1', null), pic('n2', null), pic('g1', 'jpg'), pic('g2', 'jpg')];
  const json = { skeleton: { spine: '4.2.19' }, bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'n1' }],
    skins: [{ name: 'default', attachments: { s: Object.fromEntries(pictures.map(([, , , n]) => [n, { width: 20, height: 20 }])) } }], animations: {} };
  const seen = [];
  const encodeJpeg = async (rgba, w, h) => { seen.push({ w, h, alpha: rgba[3 + 4 * (Math.floor(h / 2) * w + Math.floor(w / 2))] }); return new Uint8Array([0xff, 0xd8, 0xff, 0xd9]); };
  const { files } = await output({ baseName: 'b', version: '4.2', packed: true, json, encodeJpeg, settings: { maxWidth: 256, maxHeight: 256, dedupe: false, premultiplyAlpha: true } }, pictures);
  const atlas = String(files.get('b.atlas'));
  const pages = atlas.split(/\n(?=[^\s].*\.(?:png|jpg)\n)/).map((block) => ({ page: block.trim().split('\n')[0], pma: /pma: (\w+)/.exec(block)[1], regions: [...block.matchAll(/^(\w\d)$/gm)].map((m) => m[1]) }));
  assert.deepEqual(pages, [{ page: 'b.png', pma: 'true', regions: ['n1', 'n2'] }, { page: 'b_2.jpg', pma: 'false', regions: ['g1', 'g2'] }]);
  assert.equal(seen.length, 1);
  assert.deepEqual([...files.keys()].filter((n) => /\.(png|jpg)$/.test(n)), ['b.png', 'b_2.jpg']);
  const sandbox = { console, TextDecoder, TextEncoder, Math, Float32Array, Int16Array, Uint16Array, Uint8Array, DataView, Map, Set, Error, setTimeout };
  sandbox.globalThis = sandbox; sandbox.window = sandbox;
  vm.runInContext(await readFile(new URL('../fixtures/spine-runtimes/spine-core-4.2.120.js', import.meta.url), 'utf8') + '\n;this.__spine = spine', vm.createContext(sandbox));
  const read = new sandbox.__spine.TextureAtlas(atlas);
  assert.equal(read.findRegion('g2').page.name, 'b_2.jpg');
  assert.equal(read.findRegion('g2').page.pma, false);
  assert.equal(read.findRegion('n1').page.pma, true);
});

test('keepAttachmentSize: a picture stored at 1/10 keeps the attachment size it shows at; without it the picture size wins', async () => {
  const json = () => ({ skeleton: { spine: '4.2.19' }, bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'dark' }],
    skins: [{ name: 'default', attachments: { s: { dark: { width: 756, height: 1638 }, glow: { type: 'mesh', width: 400, height: 300, uvs: [], triangles: [], vertices: [], hull: 0 }, fresh: {} } } }], animations: {} });
  const pics = [[frame(76, 164, 3, 3), 76, 164, 'dark'], [frame(40, 30, 3, 3), 40, 30, 'glow', { keepWhitespace: true }], [frame(20, 10, 3, 3), 20, 10, 'fresh']];
  const kept = (await output({ baseName: 'k', version: '4.2', packed: true, json: json(), keepAttachmentSize: true, settings: { dedupe: false } }, pics)).json.skins[0].attachments.s;
  assert.deepEqual([kept.dark.width, kept.dark.height, kept.glow.width, kept.glow.height, kept.fresh.width, kept.fresh.height], [756, 1638, 400, 300, 20, 10]);
  const old = (await output({ baseName: 'k', version: '4.2', packed: true, json: json(), settings: { dedupe: false } }, pics)).json.skins[0].attachments.s;
  assert.deepEqual([old.dark.width, old.dark.height], [76, 164]);
});

test('预乘 is on by default; an explicit false still packs straight pages', () => {
  assert.equal(pack.defaults.premultiplyAlpha, true);
  assert.equal(pack.normalizeSettings({}).premultiplyAlpha, true);
  assert.equal(pack.normalizeSettings({ premultiplyAlpha: false }).premultiplyAlpha, false);
});

test('单独图集: picked pictures get their own full-size PNG page next to the scaled and JPG pages, listed as rawPages', async () => {
  const pic = (name, format) => [frame(40, 40, 20, 20, [200, 100, 50, 128]), 40, 40, name, { format }];
  const pictures = [pic('n1', null), pic('g1', 'jpg'), pic('r1', 'raw'), pic('r2', 'raw')];
  const json = { skeleton: { spine: '4.2.19' }, bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'n1' }],
    skins: [{ name: 'default', attachments: { s: Object.fromEntries(pictures.map(([, , , n]) => [n, { width: 40, height: 40 }])) } }], animations: {} };
  const encodeJpeg = async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const { files, result } = await output({ baseName: 'r', version: '4.2', packed: true, json, encodeJpeg, keepAttachmentSize: true, settings: { maxWidth: 256, maxHeight: 256, dedupe: false, trim: false, scale: 50 } }, pictures);
  assert.deepEqual([...files.keys()].filter((n) => /\.(png|jpg)$/.test(n)), ['r.png', 'r_2.jpg', 'r_3.png']);
  assert.deepEqual(result.rawPages, ['r_3.png']);
  const atlas = String(files.get('r.atlas'));
  const block = atlas.slice(atlas.indexOf('r_3.png'));
  assert.match(block, /r1\n {2}rotate: false\n {2}xy: \d+, \d+\n {2}size: 40, 40/);
  assert.match(atlas.slice(0, atlas.indexOf('r_2.jpg')), /n1\n {2}rotate: false\n {2}xy: \d+, \d+\n {2}size: 20, 20/);
  assert.equal(png(files.get('r_3.png')).width >= 80, true);
});
