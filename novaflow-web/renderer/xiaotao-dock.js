// 小桃 docked on the right (prototype): the chat lives in a column of the site shell beside the editor frame, so the
// editor really gets narrower (its own resize, no overlap) instead of being covered. Drag the column's left edge to
// resize, × collapses it to a narrow strip, the robot in the strip opens it again. Open/collapsed is remembered per
// context; the 动画 editor starts collapsed so its timeline and property panels are not squeezed.
(function (root) {
  'use strict';
  const KEY = 'foart.xiaotao.dock.v1', STRIP = 44, MIN = 280, DEFAULT = 320;
  let shell = null;
  try {if (root.parent && root.parent !== root && root.parent.document.getElementById('foart-editor-host')) shell = root.parent;} catch {}
  if (!shell) return; // a standalone editor keeps the floating robot

  const read = () => {try {return JSON.parse(root.localStorage.getItem(KEY) || 'null') || {};} catch {return {};}};
  const write = value => {try {root.localStorage.setItem(KEY, JSON.stringify(value));} catch {}};
  const saved = read();
  const state = {width:Number(saved.width) || DEFAULT, open:{main:saved.open?.main !== false, animation:saved.open?.animation === true}};
  const maxWidth = () => Math.max(MIN, Math.min(600, Math.round(shell.innerWidth * 0.45)));
  const clamp = width => Math.max(MIN, Math.min(maxWidth(), Math.round(width)));

  const CSS = `
#foart-xiaotao-dock{position:fixed;top:0;right:0;bottom:0;z-index:31;width:var(--fxd-width,${DEFAULT}px);background:#1e1e1e;border-left:1px solid #333;box-sizing:border-box}
#foart-editor-host[hidden]~#foart-xiaotao-dock{display:none}
#foart-editor-host[style*="visibility: hidden"]~#foart-xiaotao-dock{visibility:hidden}
#foart-xiaotao-dock[data-state="collapsed"]{width:${STRIP}px}
#foart-xiaotao-dock .fxd-resizer{position:absolute;left:-4px;top:0;bottom:0;width:8px;z-index:3;cursor:col-resize}
#foart-xiaotao-dock .fxd-resizer:hover,#foart-xiaotao-dock[data-resizing] .fxd-resizer{background:linear-gradient(90deg,transparent 3px,#4a4a4a 3px,#4a4a4a 5px,transparent 5px)}
#foart-xiaotao-dock[data-state="collapsed"] .fxd-resizer{display:none}
#foart-xiaotao-dock[data-resizing]{user-select:none}
#foart-xiaotao-dock #nf-xiaotao-art-root{position:absolute!important;inset:0!important;z-index:1!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-panel{position:absolute!important;inset:0!important;left:0!important;top:0!important;right:0!important;bottom:0!important;width:auto!important;height:auto!important;max-height:none!important;transform:none!important;border:0!important;border-radius:0!important;box-shadow:none!important;background:#1e1e1e!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-greeting{display:none!important}
#foart-xiaotao-dock :focus,#foart-xiaotao-dock :focus-visible{outline:none!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-header .nf-xiaotao-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:28px;height:28px;padding:0;border:0;border-radius:6px;background:transparent;color:#bdbdbd}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-header .nf-xiaotao-icon:hover{background:#2e2e2e;color:#eeeeee}
#foart-xiaotao-dock[data-state="open"] #nf-xiaotao-art-root .nf-xiaotao-robot{display:none!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot{position:absolute!important;left:4px!important;top:10px!important;right:auto!important;bottom:auto!important;transform:none!important;width:36px!important;height:auto!important;padding:4px 0 6px!important;gap:2px!important;border-color:#3a3a3a!important;background:#262626!important;box-shadow:none!important;cursor:pointer!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot:hover{background:#303030!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot svg{width:26px!important;height:26px!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot-label{writing-mode:vertical-rl;letter-spacing:2px;font-size:11px;font-weight:500;line-height:1}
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
    sdoc.getElementById('foart-xiaotao-dock')?.remove();
    const dock = sdoc.createElement('aside'); dock.id = 'foart-xiaotao-dock';
    const resizer = sdoc.createElement('div'); resizer.className = 'fxd-resizer'; resizer.title = '拖动调整宽度';
    dock.append(resizer, host); // the chat keeps its own handlers; only its place on screen moves
    editorHost.after(dock);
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
    root.addEventListener('pagehide', () => {dock.remove(); editorHost.style.right = '';});
    return true;
  }
  const start = () => {if (!install()) root.setTimeout(start, 200);};
  start();
})(window);
