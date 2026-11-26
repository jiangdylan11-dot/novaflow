import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const runtime = readFileSync(new URL('../../renderer/novaflow-brand-runtime.js', import.meta.url), 'utf8');
const theme = readFileSync(new URL('../../renderer/novaflow-ui-theme.css', import.meta.url), 'utf8');
const audio = readFileSync(new URL('../../renderer/audio-studio.tool.js', import.meta.url), 'utf8');

test('image and UI prompt boxes share a full-width row instead of a fixed reference column', () => {
  assert.match(runtime, /data-novaflow-art-generate-prompt-row/);
  assert.match(runtime, /className: "novaflow-art-generate-prompt-row"/);
  assert.doesNotMatch(runtime, /416px minmax\(0, 1fr\) minmax\(0, 1fr\)/);
  assert.match(runtime, /repeat\(auto-fit, minmax\(min\(100%, 280px\), 1fr\)\)/);
  assert.match(theme, /\.novaflow-art-generate-prompt-row/);
  assert.match(theme, /grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 280px\), 1fr\)\) !important/);
  assert.doesNotMatch(theme, /grid-template-columns: none !important/);
  const promptRule = theme.slice(theme.indexOf('.novaflow-art-generate-prompt {'));
  assert.match(promptRule.slice(0, 400), /width: 100% !important/);
});

test('animation, storyboard and audio prompt fields are not capped below the panel', () => {
  assert.match(runtime, /\[data-novaflow-ai-prompt-grid="1"\],\s*\n\s*body\.novaflow-ai-animation-section-layers \[data-novaflow-ai-prompt-column="1"\] \{\s*\n\s*width: 100% !important;/);
  assert.match(runtime, /\[data-novaflow-ai-storyboard-prompt-frame="1"\] textarea[\s\S]{0,220}width: 100% !important/);
  assert.match(audio, /\.nf-as-prompt\{[^}]*width:100%/);
  assert.match(audio, /\.nf-as-prompt textarea\{[^}]*width:100%/);
});

test('every prompt box takes one look from the theme: 美工 is the reference', () => {
  const at = theme.indexOf('/* 2.7 One prompt box.');
  assert.ok(at > 0);
  const block = theme.slice(at, theme.indexOf('/* 2.8 One scrollbar'));
  // one named list of boxes, no positional guessing: 美工, 视频 / 多参, 特效, 音频
  const boxes = ':is(#novaflow-art-generate-workspace [data-novaflow-art-generate-prompt-frame], [data-novaflow-art-generate-prompt-frame], [data-novaflow-ai-prompt-frame], .aifx-dock-prompt, .nf-as-prompt)';
  assert.ok(block.includes(`html body ${boxes} {`));
  assert.match(block, /background: #202020 !important;[\s\S]{0,80}border: 1px solid #353535 !important;\s+border-radius: 8px !important/);
  assert.ok(block.includes(`html body ${boxes} > :first-child {`));
  assert.match(block, /border-bottom: 1px solid rgba\(255, 255, 255, 0\.08\) !important/);
  // typing shows the green line under the header on all of them
  assert.ok(block.includes(`html body ${boxes}:focus-within > :first-child {`));
  assert.match(block, /:focus-within > :first-child \{\s+border-bottom: 1px solid var\(--nf-focus\) !important/);
  assert.match(block, /font-family: "Segoe UI", "Microsoft YaHei", sans-serif !important/);
  assert.match(block, /::placeholder,[\s\S]{0,400}color: rgba\(154, 160, 168, 0\.74\) !important/);
  // the 7px rect-radius pass leaves prompt boxes alone
  const skip = runtime.slice(runtime.indexOf('function shouldSkipNovaflowRectRadius('), runtime.indexOf('function isNovaflowTopOnlyRectRadius('));
  for (const name of ['"[data-novaflow-art-generate-prompt-frame]"', '"[data-novaflow-ai-prompt-frame]"', '".aifx-dock-prompt"', '".nf-as-prompt"']) assert.ok(skip.includes(name), name);
});
