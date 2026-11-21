// 小桃 docked on the right (prototype): the chat lives in a column of the site shell beside the editor frame, so the
// editor really gets narrower (its own resize, no overlap) instead of being covered. Drag the column's left edge to
// resize, × collapses it to a narrow strip, the robot in the strip opens it again. Open/collapsed is remembered per
// context; the 动画 editor starts collapsed so its timeline and property panels are not squeezed.
(function (root) {
  'use strict';
  const KEY = 'foart.xiaotao.dock.v1', STRIP = 54, MIN = 280, DEFAULT = 320;
  let shell = null;
  try {if (root.parent && root.parent !== root && root.parent.document.getElementById('foart-editor-host')) shell = root.parent;} catch {}
  if (!shell) return; // a standalone editor keeps the floating robot

  const read = () => {try {return JSON.parse(root.localStorage.getItem(KEY) || 'null') || {};} catch {return {};}};
  const write = value => {try {root.localStorage.setItem(KEY, JSON.stringify(value));} catch {}};
  const saved = read();
  const state = {width:Number(saved.width) || DEFAULT, open:{main:saved.open?.main !== false, animation:saved.open?.animation === true}};
  const maxWidth = () => Math.max(MIN, Math.min(600, Math.round(shell.innerWidth * 0.45)));
  const clamp = width => Math.max(MIN, Math.min(maxWidth(), Math.round(width)));

  // Same look as the editor's own panels: the top bar runs on above it, the chat is a #161616 card with 12px
  // corners standing 8px under the bar and 10px off the edges, on the page's #242424 ground.
  const CSS = `
#foart-xiaotao-dock{position:fixed;top:0;right:0;bottom:0;z-index:31;width:var(--fxd-width,${DEFAULT}px);background:linear-gradient(#101113 0 54px,#242424 54px);box-sizing:border-box}
#foart-editor-host[hidden]~#foart-xiaotao-dock{display:none}
#foart-editor-host[style*="visibility: hidden"]~#foart-xiaotao-dock{visibility:hidden}
#foart-xiaotao-dock .fxd-resizer{position:absolute;left:-7px;top:62px;bottom:10px;width:10px;z-index:3;cursor:col-resize}
#foart-xiaotao-dock .fxd-resizer::after{content:'';position:absolute;left:1px;top:50%;width:3px;height:28px;margin-top:-14px;border-radius:2px;background:#444444}
#foart-xiaotao-dock .fxd-resizer:hover::after,#foart-xiaotao-dock[data-resizing] .fxd-resizer::after{background:#6a6a6a}
#foart-xiaotao-dock[data-state="collapsed"] .fxd-resizer{display:none}
#foart-xiaotao-dock[data-resizing]{user-select:none}
#foart-xiaotao-dock #nf-xiaotao-art-root{position:absolute!important;inset:62px 10px 10px 0!important;z-index:1!important;border-radius:12px;background:#161616;font-size:13px}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-panel{position:absolute!important;inset:0!important;left:0!important;top:0!important;right:0!important;bottom:0!important;width:auto!important;height:auto!important;max-height:none!important;transform:none!important;border:1px solid transparent!important;border-radius:12px!important;box-shadow:none!important;background:#161616!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-header{box-sizing:border-box;flex:0 0 57px;height:57px;padding:10px 8px 10px 12px;border-bottom:1px solid #2b2b2b;cursor:default}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-title{gap:8px}
#foart-xiaotao-dock #nf-xiaotao-art-root .fxd-avatar{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:26px;height:26px;border-radius:50%;background:#242424;color:#c7c7c7}
#foart-xiaotao-dock #nf-xiaotao-art-root .fxd-avatar svg{width:20px;height:20px;display:block}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-model-trigger>.nf-xiaotao-model-note,#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-model-trigger .nf-xiaotao-model-sizer .nf-xiaotao-model-note{display:none!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-header strong{font-size:13px;font-weight:600;color:#e8eaed}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-messages{padding:12px}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-assistant{position:relative;margin-left:34px;max-width:calc(100% - 34px);border-color:#2b2b2b;background:#1d1d1d}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-assistant::before{content:'';position:absolute;left:-35px;top:0;width:26px;height:26px;border-radius:50%;background:#242424 var(--fxd-avatar) center/20px 20px no-repeat}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-status{color:#9c9c9c;padding:0 12px 6px}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-compose{border-top:1px solid #2b2b2b;padding:10px 10px 10px}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-input-box{border-color:#2f2f2f;background:#1d1d1d}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-brains{border-color:#2f2f2f;background:#1d1d1d}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-greeting{display:none!important}
#foart-xiaotao-runtime{position:fixed;top:0;right:20px;height:54px;z-index:32;display:flex;align-items:center}
#foart-editor-host[hidden]~#foart-xiaotao-runtime{display:none}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-memory-check{display:none!important}
#foart-xiaotao-dock :focus,#foart-xiaotao-dock :focus-visible{outline:none!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-header .nf-xiaotao-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:28px;height:28px;padding:0;border:0;border-radius:7px;background:transparent;color:#9c9c9c}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-header .nf-xiaotao-icon:hover{background:#242424;color:#e8eaed}
#foart-xiaotao-dock[data-state="open"] #nf-xiaotao-art-root .nf-xiaotao-robot{display:none!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot{position:absolute!important;inset:0!important;left:0!important;top:0!important;right:0!important;bottom:0!important;transform:none!important;width:100%!important;height:100%!important;padding:0!important;gap:6px!important;display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;border:0!important;border-radius:12px!important;background:transparent!important;color:#9c9c9c!important;box-shadow:none!important;cursor:pointer!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot:hover{background:#1b1b1b!important;color:#e8eaed!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot svg{width:22px!important;height:22px!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot-label{font-size:11px;font-weight:500;line-height:1;color:inherit}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot-state{display:none!important}
`;

  function install() {
    const host = root.document.getElementById('nf-xiaotao-art-root'), api = root.NovaFlowXiaotaoArtAgent?.panel;
    const panel = host?.querySelector('.nf-xiaotao-panel');
    if (!host || !api || !panel) return false;
    const sdoc = shell.document, editorHost = sdoc.getElementById('foart-editor-host');
    // The chat's own rules (and the @ mention editor's) come along from the editor's stylesheets.
    if (!sdoc.getElementById('foart-xiaotao-dock-css')) {
      const wanted = /nf-xiaotao|nf-resource-mention/, rules = [];
      for (const sheet of root.document.styleSheets) {try {for (const rule of sheet.cssRules) if (wanted.test(rule.cssText)) rules.push(rule.cssText);} catch {}}
      const style = sdoc.createElement('style'); style.id = 'foart-xiaotao-dock-css'; style.textContent = rules.join('\n'); sdoc.head.append(style);
    }
    if (!sdoc.getElementById('foart-xiaotao-dock-style')) {const style = sdoc.createElement('style'); style.id = 'foart-xiaotao-dock-style'; style.textContent = CSS; sdoc.head.append(style);}
    sdoc.getElementById('foart-xiaotao-dock')?.remove(); sdoc.getElementById('foart-xiaotao-runtime')?.remove();
    const dock = sdoc.createElement('aside'); dock.id = 'foart-xiaotao-dock';
    const resizer = sdoc.createElement('div'); resizer.className = 'fxd-resizer'; resizer.title = '拖动调整宽度';
    dock.append(resizer, host); // the chat keeps its own handlers; only its place on screen moves
    editorHost.after(dock);
    // 桃子's avatar: one plain peach, readable at 20 px. It replaces the robot in the strip, the title and the replies.
    const PEACH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7.2C7.6 4.9 3 8 3.5 13c.4 4.4 4 7.5 8.5 7.5s8.1-3.1 8.5-7.5C21 8 16.4 4.9 12 7.2z" fill="#F2A37F"/><path d="M12 7.6c-1.5 3-1.5 7.6 0 11.4" fill="none" stroke="#D7795A" stroke-width="1.5" stroke-linecap="round"/><path d="M12.4 7.1c.5-2.8 2.9-4.3 5.8-4-.6 2.8-2.9 4.2-5.8 4z" fill="#1EA672"/></svg>';
    const peach = () => {const box = root.document.createElement('span'); box.innerHTML = PEACH; return box.firstChild;};
    const robotIcon = host.querySelector('.nf-xiaotao-robot svg'); if (robotIcon) robotIcon.replaceWith(peach());
    const titleBox = panel.querySelector('.nf-xiaotao-title');
    if (titleBox && !titleBox.querySelector('.fxd-avatar')) {const avatar = root.document.createElement('span'); avatar.className = 'fxd-avatar'; avatar.append(peach()); titleBox.prepend(avatar);}
    dock.style.setProperty('--fxd-avatar', 'url("data:image/svg+xml,' + encodeURIComponent(PEACH.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')) + '")');
    // 记忆 sits with 上传 and 新对话 under the input box
    const memory = panel.querySelector('.nf-xiaotao-memory-control'), newChat = panel.querySelector('.nf-xiaotao-compose-actions button[title^="新对话"]');
    if (memory && newChat) newChat.after(memory);
    const closeButton = panel.querySelector('.nf-xiaotao-header .nf-xiaotao-icon');
    if (closeButton) {closeButton.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M14.5 4.5v15M8 10l2 2-2 2"/></svg>'; closeButton.title = '收起'; closeButton.setAttribute('aria-label', '收起对话');}

    const context = () => {
      const active = root.document.querySelector('[data-novaflow-primary-entry="1"][data-novaflow-primary-active="1"]');
      return (active?.getAttribute('data-novaflow-primary-label') || '') === '动画' ? 'animation' : 'main';
    };
    let current = context(), applying = false;
    function layout() {
      const open = !panel.hidden, width = open ? clamp(state.width) : STRIP;
      dock.dataset.state = open ? 'open' : 'collapsed';
      dock.style.setProperty('--fxd-width', width + 'px');
      if (editorHost.style.right !== width + 'px') editorHost.style.right = width + 'px';
    }
    function setOpen(open) {
      if (open === !panel.hidden) return layout();
      applying = true;
      const focused = root.document.activeElement;
      if (open) api.open(); else api.close();
      if (open && focused && focused !== root.document.body) try {focused.focus({preventScroll:true});} catch {} // a context switch must not steal typing
      applying = false; layout();
    }
    new root.MutationObserver(() => {
      if (!applying) {state.open[current] = !panel.hidden; write(state);}
      layout();
    }).observe(panel, {attributes:true, attributeFilter:['hidden']});
    setOpen(state.open[current]);
    root.setInterval(() => {const next = context(); if (next !== current) {current = next; setOpen(state.open[current]);}}, 300);
    shell.addEventListener('resize', layout);

    // 算力节点 stays put: the editor frame changes width with the chat, so its top-bar chip is shown from here, at
    // the screen's right edge. The original stays in the editor (hidden) and gets every click.
    const RUNTIME = 'novaflow-topbar-ai-runtime-status';
    const hide = root.document.createElement('style'); hide.textContent = '#' + RUNTIME + '{visibility:hidden!important}'; root.document.head.append(hide);
    const runtime = sdoc.createElement('div'); runtime.id = 'foart-xiaotao-runtime';
    runtime.style.font = root.getComputedStyle(root.document.querySelector('.nf-topbar') || root.document.body).font;
    editorHost.after(runtime);
    let source = null, sourceWatch = null;
    const copy = () => {if (source && runtime.innerHTML !== source.innerHTML) runtime.innerHTML = source.innerHTML;};
    const bind = () => {
      const next = root.document.getElementById(RUNTIME);
      if (next === source) return;
      sourceWatch?.disconnect(); source = next; runtime.replaceChildren();
      if (!source) return;
      sourceWatch = new root.MutationObserver(copy); sourceWatch.observe(source, {subtree:true, childList:true, attributes:true, characterData:true}); copy();
    };
    // the chip's own rules are added by its script, often after the chat is docked
    let chipRules = false;
    const loadRules = () => {
      let rules = sdoc.getElementById('foart-xiaotao-runtime-css'); if (!rules) {rules = sdoc.createElement('style'); rules.id = 'foart-xiaotao-runtime-css'; sdoc.head.append(rules);}
      const found = []; for (const sheet of root.document.styleSheets) {try {for (const rule of sheet.cssRules) if (/novaflow-web-compute-node-chip|novaflow-topbar-ai-runtime/.test(rule.cssText) && !/visibility:\s*hidden/.test(rule.cssText)) found.push(rule.cssText);} catch {}}
      rules.textContent = found.join('\n'); chipRules = found.some(text => text.startsWith('#novaflow-web-compute-node-chip'));
    };
    const watchRuntime = () => {bind(); if (!chipRules) loadRules();};
    watchRuntime(); root.setInterval(watchRuntime, 1000);
    runtime.addEventListener('click', event => {
      if (!source) return;
      const path = []; for (let n = event.target; n && n !== runtime; n = n.parentElement) path.unshift([...n.parentElement.children].indexOf(n));
      let target = source; for (const i of path) target = target?.children[i];
      target?.click();
    });

    resizer.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault(); resizer.setPointerCapture(event.pointerId); dock.setAttribute('data-resizing', '1');
      const startX = event.clientX, startWidth = dock.getBoundingClientRect().width;
      let frame = 0, next = startWidth;
      const move = moved => {next = clamp(startWidth + startX - moved.clientX); if (!frame) frame = shell.requestAnimationFrame(() => {frame = 0; state.width = next; layout();});};
      const end = () => {resizer.removeEventListener('pointermove', move); resizer.removeEventListener('pointerup', end); resizer.removeEventListener('pointercancel', end); dock.removeAttribute('data-resizing'); state.width = next; write(state); layout();};
      resizer.addEventListener('pointermove', move); resizer.addEventListener('pointerup', end); resizer.addEventListener('pointercancel', end);
    });
    resizer.addEventListener('dblclick', () => {state.width = DEFAULT; write(state); layout();});
    root.addEventListener('pagehide', () => {dock.remove(); sdoc.getElementById('foart-xiaotao-runtime')?.remove(); editorHost.style.right = '';});
    return true;
  }
  const start = () => {if (!install()) root.setTimeout(start, 200);};
  start();
})(window);
