// An attribute written again with the value it already had must not start a full spec pass:
// those writes were most of the passes on a page switch and kept an idle page busy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../renderer/novaflow-brand-runtime.js', import.meta.url), 'utf8');

test('the spec observer asks for old values and ignores writes that change nothing', () => {
  const handler = source.slice(source.indexOf('function handleNovaflowSpecMutations(records)'), source.indexOf('function installNovaflowReferenceSpecObserver()'));
  assert.match(handler, /NOVAFLOW_SPEC_STATE_ATTRIBUTES\.has\(record\.attributeName\)\) \{[\s\S]*?if \(record\.oldValue === record\.target\.getAttribute\(record\.attributeName\)\) continue;\s*fullPass = true;/);
  const install = source.slice(source.indexOf('function installNovaflowReferenceSpecObserver()'), source.indexOf('function installNovaflowReferenceSpecObserver()') + 900);
  assert.match(install, /attributes: true,\s*attributeOldValue: true,/);
});

test('a real change, a new node and a style drift still reach the handler as before', () => {
  const handler = source.slice(source.indexOf('function handleNovaflowSpecMutations(records)'), source.indexOf('function installNovaflowReferenceSpecObserver()'));
  assert.match(handler, /isNovaflowSpecRelevantAddition\(added\)\) \{ fullPass = true; break; \}/);
  assert.match(handler, /record\.attributeName === "style"[\s\S]*?touched\.add\(record\.target\)/);
});
