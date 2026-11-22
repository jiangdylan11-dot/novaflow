// The old 粒子 page is still mounted under the AI 特效 overlay (hidden since b6b09a1), and its
// Ctrl+Z / Ctrl+Y handler sits on window in the capture phase: whenever its own history had a
// step, it undid that invisible step and stopped the key, so the tool the user was really in
// (a brush stroke in 视频抠图, 美工, …) did not get its Ctrl+Z until that hidden history ran dry
// (user 2026-11-22: "ctrl+z 为什么一定要先点一下其他UI才能作用").
// The handler now only acts while the particle page itself is what is on screen.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BEFORE = 't=t=>{if(!t.ctrlKey&&!t.metaKey||e())return;let n=String(t.key||``).toLowerCase(),r=n===`y`||n===`z`&&t.shiftKey,i=n===`z`&&!t.shiftKey;!i&&!r||(i?f():p())&&(t.preventDefault(),t.stopPropagation())}';
const AFTER = 't=t=>{if(!t.ctrlKey&&!t.metaKey||e()||!document.body.classList.contains(`novaflow-primary-target-particle`)||document.getElementById(`novaflow-aifx-mvp`))return;let n=String(t.key||``).toLowerCase(),r=n===`y`||n===`z`&&t.shiftKey,i=n===`z`&&!t.shiftKey;!i&&!r||(i?f():p())&&(t.preventDefault(),t.stopPropagation())}';

export function patchParticleUndoScope(source) {
  if (source.includes(AFTER)) return source;
  const count = source.split(BEFORE).length - 1;
  if (count !== 1) throw new Error(`particle undo handler: expected 1 match, found ${count}`);
  return source.replace(BEFORE, () => AFTER);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = new URL('../novaflow-web/renderer/assets/index-BbIa-2NM.js', import.meta.url);
  const before = fs.readFileSync(file, 'utf8');
  const after = patchParticleUndoScope(before);
  if (after !== before) fs.writeFileSync(file, after, 'utf8');
  console.log(after === before ? 'already patched' : 'patched');
}
