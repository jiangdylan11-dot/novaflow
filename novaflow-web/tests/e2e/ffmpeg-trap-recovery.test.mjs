// 帧编辑 said "RuntimeError: memory access out of bounds" in a browser alert:
// once any ffmpeg.wasm job traps, the instance is dead and every later job on
// it fails the same way. A trapping exec now drops the instance, and the frame
// decoder reads the clip again on a fresh one; when it still cannot, the error
// it returns is plain Chinese, not the WebAssembly message.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';

const source = await readFile(new URL('../../renderer/novaflow-web-capabilities.js', import.meta.url), 'utf8');

function boot(trapsLeft, { trapAlpha = false } = {}) {
  const files = new Map();
  const stats = { terminated: 0, execs: [] };
  const trap = () => { throw new Error('RuntimeError: memory access out of bounds'); };
  const ffmpeg = {
    events: {},
    on(event, cb) { this.events[event] = cb; },
    async load() { return true; },
    terminate() { stats.terminated += 1; },
    async writeFile(name, data) { files.set(name, data); return true; },
    async readFile(name) { const data = files.get(name); if (!data) throw new Error('no ' + name); return data; },
    async deleteFile(name) { files.delete(name); return true; },
    async listDir() { return [...files.keys()].map((name) => ({ name })); },
    async exec(args) {
      stats.execs.push(args);
      if (trapAlpha && args[0] === '-c:v' && args[1] === 'libvpx') trap();
      if (trapsLeft > 0) { trapsLeft -= 1; trap(); }
      if (args.length === 2) return 1;
      const pattern = args[args.length - 1];
      for (let i = 0; i < 3; i += 1) files.set(pattern.replace('%06d', String(i).padStart(6, '0')), new Uint8Array([i + 1]));
      return 0;
    }
  };
  const noop = () => {};
  const fakeElement = () => ({ style: { setProperty: noop, removeProperty: noop }, setAttribute: noop, getAttribute: () => null, addEventListener: noop, removeEventListener: noop, appendChild: noop, remove: noop, click: noop, classList: { add: noop, remove: noop, contains: () => false }, querySelector: () => null, querySelectorAll: () => [] });
  const document = Object.assign(fakeElement(), { getElementById: () => null, createElement: fakeElement, body: fakeElement(), documentElement: fakeElement(), baseURI: 'http://test.local/', readyState: 'complete' });
  const sandbox = {
    console, atob, Blob, Response, CompressionStream, DecompressionStream, URL, setTimeout, clearTimeout, setInterval, clearInterval,
    document, location: { href: 'http://test.local/', hash: '', pathname: '/', search: '' }, navigator: { userAgent: 'node' }, localStorage: { getItem: () => null, setItem: noop, removeItem: noop }, sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    fetch: async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([7, 7, 7]).buffer }),
    electronAPI: {}, NovaFlowWebRuntime: {}, NovaFlowWebFfmpeg: ffmpeg
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  sandbox.addEventListener = noop; sandbox.removeEventListener = noop;
  runInContext(source, createContext(sandbox));
  return { api: sandbox.electronAPI, stats };
}

test('a dead ffmpeg instance from an earlier job does not break 帧编辑', async () => {
  const { api, stats } = boot(1);
  const result = await api.exportDecodeVideoFrames({ sourceUrl: 'blob:x', fileName: 'Video_00635.mp4', fps: 16 });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.frames.length, 3);
  assert.equal(stats.terminated, 1, 'the trapped instance is dropped');
});

test('a trap in the alpha decoder falls back to the plain decode', async () => {
  const { api, stats } = boot(0, { trapAlpha: true });
  const result = await api.exportDecodeVideoFrames({ sourceUrl: 'blob:x', fileName: 'cut.webm', fps: 16 });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.alpha, false);
  assert.ok(stats.terminated >= 1);
  assert.notEqual(stats.execs.at(-1)[0], '-c:v', 'the last decode is the plain one');
});

test('a decoder that keeps trapping returns a plain message, not the WebAssembly error', async () => {
  const { api } = boot(99);
  const result = await api.exportDecodeVideoFrames({ sourceUrl: 'blob:x', fileName: 'Video_00635.mp4', fps: 16 });
  assert.equal(result.ok, false);
  assert.doesNotMatch(String(result.error), /RuntimeError|memory access/);
  assert.match(String(result.error), /刷新网页/);
});

test('a trap swallowed by another job (the probe) still drops the instance', async () => {
  const { api, stats } = boot(1);
  await api.aiSeqProbeVideoMeta({ bytes: new Uint8Array([1, 2]), fileName: 'a.mp4' });
  assert.equal(stats.terminated, 1);
  const result = await api.exportDecodeVideoFrames({ sourceUrl: 'blob:x', fileName: 'a.mp4', fps: 16 });
  assert.equal(result.ok, true);
});
