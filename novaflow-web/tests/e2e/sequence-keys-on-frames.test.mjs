// 序列帧写进动画后，每个关键帧都落在时间轴的整数帧上（编辑器和 Spine 摄影表都按 30 帧/秒）：
// 不累计漂移，两张图不挤在同一帧。覆盖 Spine 序列导出、特效扫光/一个插槽逐帧、小桃加特效。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import '../../renderer/spine-sequence-atlas.js';

const FPS = 30;
const onFrame = (t) => Math.abs((t || 0) * FPS - Math.round((t || 0) * FPS)) < 0.01;
const frameOf = (t) => Math.round((t || 0) * FPS);
function assertOnFrames(keys, label) {
  let prev = -1;
  for (const k of keys) {
    assert.ok(onFrame(k.time), `${label}: ${k.time} s is between frames`);
    assert.ok(frameOf(k.time) > prev, `${label}: two keys on frame ${frameOf(k.time)}`);
    prev = frameOf(k.time);
  }
}
const blank = (seed) => { const p = new Uint8Array(8 * 8 * 4); p.set([seed * 9 % 255, 40, 90, 255], (seed % 64) * 4); return p; };
async function exportSequence(options, count) {
  const files = new Map(), writer = globalThis.NovaFlowSequenceAtlas.createWriter({ baseName: 'fx', ...options, write: async (name, data) => files.set(name, data) });
  for (let i = 0; i < count; i++) await writer.addRgba(blank(i), 8, 8);
  const result = await writer.finish();
  return JSON.parse(files.get(`${result.baseName}.json`));
}

for (const fps of [24, 25, 30, 60]) test(`Spine 3.8 sequence export at ${fps} fps keys whole 30 fps frames`, async () => {
  const json = await exportSequence({ version: '3.8', fps, loop: true }, 48);
  const keys = json.animations.animation.slots.slot.attachment;
  assertOnFrames(keys, `${fps} fps`);
  assert.equal(json.skeleton.fps, 30);
  // up to 30 fps every picture holds the same whole number of frames; faster clips keep their length
  assert.equal(frameOf(keys[keys.length - 1].time), fps <= 30 ? 48 * Math.max(1, Math.round(FPS / fps)) : Math.round(48 / fps * FPS));
  // every source picture still shows when the source is not faster than the timeline
  if (fps <= 30) assert.equal(new Set(keys.map((k) => k.name)).size, 48);
});

// 2026-11-22 Dylan: 19 张 16 帧/秒，理论 K 到 38 帧；4.1 导出没有 K 帧；没有 3.7
for (const version of ['3.7', '3.8', '4.0', '4.1', '4.2']) test(`${version}: 19 pictures at 16 fps key every 2 frames up to frame 38`, async () => {
  const json = await exportSequence({ version, fps: 16, loop: true }, 19);
  const keys = json.animations.animation.slots.slot.attachment;
  assert.deepEqual(keys.map((k) => frameOf(k.time)), Array.from({ length: 20 }, (_, i) => i * 2));
  assert.equal(json.animations.animation.attachments, undefined);
});

const editorSource = (await readFile(new URL('../../renderer/spine-skeleton-editor.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
function editorGridKeys() {
  const m = editorSource.match(/\n  function gridKeys\(keys\) \{[\s\S]*?\n  \}\n/);
  assert.ok(m, 'gridKeys is in the editor');
  return vm.runInNewContext(`const FPS = ${FPS};${m[0]};gridKeys`);
}

test('特效扫光 / 一个插槽逐帧: 时长 ÷ 张数 steps land on whole frames without drift or sharing', () => {
  const gridKeys = editorGridKeys();
  // 24 pictures over frames 0 → 60 (step 2.5 frames): the screenshot's case
  const step = 60 / 24 / FPS;
  const keys = gridKeys([{ name: null }, ...Array.from({ length: 24 }, (_, i) => ({ time: 5 / FPS + i * step, name: `p${i}` })), { time: 65 / FPS, name: null }]);
  assertOnFrames(keys, 'step 2.5');
  assert.equal(keys[0].time, undefined, 'the frame-0 key keeps no time');
  for (let i = 0; i < 24; i++) assert.ok(Math.abs(frameOf(keys[i + 1].time) - (5 + i * 2.5)) <= 0.5, `picture ${i} drifted`);
  // more pictures than frames: each still gets its own frame
  const dense = gridKeys(Array.from({ length: 12 }, (_, i) => ({ time: i * 0.6 / FPS, name: `d${i}` })));
  assertOnFrames(dense, 'step 0.6');
  // both writers go through it
  assert.match(editorSource, /row\.color = gridKeys\(keys\)/);
  assert.match(editorSource, /row\.attachment = gridKeys\(keys\)/);
});

test('小桃加特效: a squeezed loop keeps the effect pictures on whole frames', async () => {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(await readFile(new URL('../../renderer/motion-recipes.js', import.meta.url), 'utf8'), sandbox);
  const R = sandbox.NovaFlowMotionRecipes;
  const src = { skeleton: { spine: '3.8.99' }, bones: [{ name: 'root' }], slots: [], skins: [{ name: 'default', attachments: {} }],
    animations: { a: { bones: { root: { rotate: [{ time: 0, angle: 0 }, { time: 1, angle: 0 }] } } } } };
  // 7 pictures a frame apart, looping: four loops squeezed into the 1 s animation (×1.07)
  const att = {}; for (let i = 0; i < 7; i++) att[`f${i}`] = { width: 8, height: 8 };
  const fx = { id: 'test', loop: true, duration: 7 / FPS, bones: [{ name: 'root' }], slots: [{ name: 'fx', bone: 'root', attachment: 'f0' }], attachments: { fx: att },
    animation: { slots: { fx: { attachment: Array.from({ length: 7 }, (_, i) => ({ time: i / FPS, name: `f${i}` })) } } } };
  for (const time of [0, 0.51]) {
    const out = R.mergeEffect(src, fx, { anim: 'a', time, x: 0, y: 0, scale: 1, under: null });
    const row = Object.values(out.json.animations.a.slots)[0];
    assertOnFrames(row.attachment, `merge at ${time}`);
  }
});

// 2026-11-25 Dylan: 图标工程的 K 帧不在刻度上 = 11-22 之前导出的 16 帧/秒序列（每 1.875 帧一张）
test('opening an old Foart sequence project re-lays its 1/16 s keys on whole frames', () => {
  const m = editorSource.match(/\n  function relayOldSequenceKeys\(json\) \{[\s\S]*?\n  \}\n/);
  assert.ok(m, 'relayOldSequenceKeys is in the editor');
  const gridKeys = editorGridKeys();
  const relay = vm.runInNewContext(`const FPS = ${FPS};${m[0]};relayOldSequenceKeys`, { gridKeys });
  const seq = (n, fps) => [...Array.from({ length: n }, (_, i) => ({ time: i / fps, name: `p${i}` })), { time: n / fps, name: `p${n - 1}` }];
  const json = { skeleton: { hash: 'ai_seq_test', fps: 16 }, animations: {
    idle: { slots: { a: { attachment: seq(24, 16) }, b: { attachment: [{ time: 0, name: null }] } } },
    fast: { slots: { a: { attachment: seq(10, 60) } } } } };
  assert.equal(relay(json), true);
  const idle = json.animations.idle.slots.a.attachment;
  assertOnFrames(idle, '16 fps');
  assert.deepEqual(idle.map((k) => frameOf(k.time)), Array.from({ length: 25 }, (_, i) => i * 2));
  assert.equal(idle[0].time, undefined);
  assertOnFrames(json.animations.fast.slots.a.attachment, '60 fps');
  assert.equal(json.skeleton.fps, 30);
  // a Spine-made project keeps its own key times
  const spine = { skeleton: {}, animations: { a: { slots: { s: { attachment: seq(8, 16) } } } } };
  assert.equal(relay(spine), false);
  assert.equal(spine.animations.a.slots.s.attachment[1].time, 1 / 16);
  assert.match(editorSource, /Attach\.normalizeToSpine38\(json\)\n    relayOldSequenceKeys\(json\)/);
});

test('keys written at 1/15 s with three decimals stay on their own frame (0.267 is frame 8, not 9)', async () => {
  const json = { skeleton: { spine: '4.2.19' }, bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root' }],
    skins: [{ name: 'default', attachments: { s: { a: { width: 2, height: 2 }, b: { width: 2, height: 2 }, c: { width: 2, height: 2 } } } }],
    animations: { run: { slots: { s: { attachment: [{ name: null }, { time: 0.2, name: 'a' }, { time: 0.267, name: 'b' }, { time: 0.333, name: 'c' }, { time: 0.4, name: 'a' }] } } } } };
  const files = new Map(), writer = globalThis.NovaFlowSequenceAtlas.createWriter({ baseName: 'k', version: '4.2', packed: true, settings: { dedupe: false }, write: async (n, d) => files.set(n, d) });
  for (const n of ['a', 'b', 'c']) await writer.addRgba(new Uint8Array(16).fill(200), 2, 2, n);
  await writer.finish(json);
  const keys = JSON.parse(files.get('k.json')).animations.run.slots.s.attachment;
  assert.deepEqual(keys.map((k) => [k.time ?? 0, k.name]), [[0, null], [0.2, 'a'], [0.2667, 'b'], [0.3333, 'c'], [0.4, 'a']]);
});
