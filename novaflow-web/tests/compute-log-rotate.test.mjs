// 助手 logs (compute.log, runtime.err/out.log) only append; past the limit the file moves to .1 and starts fresh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import logRotate from '../worker/src/log-rotate.cjs';

const { rotateLogSync } = logRotate;

test('a log past the limit moves to .1 and replaces the older copy', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foart-log-rotate-'));
  const file = join(dir, 'runtime.err.log');
  writeFileSync(file + '.1', 'older');
  writeFileSync(file, 'x'.repeat(200));
  assert.equal(rotateLogSync(file, 100), true);
  assert.equal(existsSync(file), false);
  assert.equal(readFileSync(file + '.1', 'utf8').length, 200);
});

test('a small or missing log is left alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foart-log-rotate-'));
  const file = join(dir, 'compute.log');
  assert.equal(rotateLogSync(file, 100), false);
  writeFileSync(file, 'short');
  assert.equal(rotateLogSync(file, 100), false);
  assert.equal(readFileSync(file, 'utf8'), 'short');
});

test('the assistant rotates compute.log and the runtime logs before ComfyUI starts', () => {
  const main = readFileSync(new URL('../worker/electron/compute-main.cjs', import.meta.url), 'utf8');
  assert.match(main, /rotateLogSync\(file, COMPUTE_LOG_MAX_BYTES\)/);
  const services = readFileSync(new URL('../worker/src/runtime-services.mjs', import.meta.url), 'utf8');
  const start = services.indexOf("await script(entry, 'start')");
  const rotate = services.indexOf("['runtime.out.log', 'runtime.err.log']");
  assert.ok(rotate > 0 && rotate < start, 'runtime logs rotate right before the start script');
});
