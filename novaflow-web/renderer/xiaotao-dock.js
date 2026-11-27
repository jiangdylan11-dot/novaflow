// 小桃 docked on the right (prototype): the chat lives in a column of the site shell beside the editor frame, so the
// editor really gets narrower (its own resize, no overlap) instead of being covered. Drag the column's left edge to
// resize, × collapses it to a narrow strip, the robot in the strip opens it again. Open/collapsed is remembered per
// context; the 动画 editor starts open on every page load (Dylan 2026-11-26: 进入动画桃子默认展开), a fold there lasts
// for the visit only.
(function (root) {
  'use strict';
  const KEY = 'foart.xiaotao.dock.v1', STRIP = 54, MIN = 280, DEFAULT = 320;
  let shell = null;
  try {if (root.parent && root.parent !== root && root.parent.document.getElementById('foart-editor-host')) shell = root.parent;} catch {}
  if (!shell) return; // a standalone editor keeps the floating robot

  const read = () => {try {return JSON.parse(root.localStorage.getItem(KEY) || 'null') || {};} catch {return {};}};
  const write = value => {try {root.localStorage.setItem(KEY, JSON.stringify(value));} catch {}};
  const saved = read();
  const state = {width:Number(saved.width) || DEFAULT, open:{main:saved.open?.main !== false, animation:true}};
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
#foart-xiaotao-dock #nf-xiaotao-art-root .fxd-avatar{display:block;flex:0 0 auto;width:30px;height:30px;object-fit:contain}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot .fxd-avatar{width:34px;height:34px}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-model-trigger>.nf-xiaotao-model-note,#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-model-trigger .nf-xiaotao-model-sizer .nf-xiaotao-model-note{display:none!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-header strong{font-size:13px;font-weight:600;color:#e8eaed}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-messages{padding:12px}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-assistant{position:relative;margin-left:34px;max-width:calc(100% - 34px);border-color:#2b2b2b;background:#1d1d1d}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-assistant::before{content:'';position:absolute;left:-35px;top:0;width:30px;height:30px;background:var(--fxd-avatar) center/contain no-repeat}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-status{color:#9c9c9c;padding:0 12px 6px}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-compose{border-top:1px solid #2b2b2b;padding:10px 10px 10px}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-input-box{border-color:#2f2f2f;background:#1d1d1d}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-brains{border-color:#2f2f2f;background:#1d1d1d}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-greeting{display:none!important}
#foart-xiaotao-runtime{position:fixed;top:0;right:20px;height:54px;z-index:32;display:flex;align-items:center}
#foart-editor-host[hidden]~#foart-xiaotao-runtime{display:none}
#foart-xiaotao-dock:not([data-booting]){transition:background-color 140ms linear}
#foart-xiaotao-dock:not([data-booting])>*,#foart-xiaotao-runtime:not([data-booting]){transition:opacity 140ms linear}
#foart-xiaotao-dock[data-booting]{background:#0b0d10}
#foart-xiaotao-dock[data-booting]>*,#foart-xiaotao-runtime[data-booting]{opacity:0;pointer-events:none}
.fxd-shade{position:fixed;z-index:33;display:none}
.fxd-shade[data-on]{display:block}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-memory-check{display:none!important}
#foart-xiaotao-dock :focus,#foart-xiaotao-dock :focus-visible{outline:none!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-header .nf-xiaotao-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:28px;height:28px;padding:0;border:0;border-radius:7px;background:transparent;color:#9c9c9c}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-header .nf-xiaotao-icon:hover{background:#242424;color:#e8eaed}
#foart-xiaotao-dock[data-state="open"] #nf-xiaotao-art-root .nf-xiaotao-robot{display:none!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot{position:absolute!important;inset:0!important;left:0!important;top:0!important;right:0!important;bottom:0!important;transform:none!important;width:100%!important;height:100%!important;padding:0!important;gap:6px!important;display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;border:0!important;border-radius:12px!important;background:transparent!important;color:#9c9c9c!important;box-shadow:none!important;cursor:pointer!important}
#foart-xiaotao-dock #nf-xiaotao-art-root .nf-xiaotao-robot:hover{background:#1b1b1b!important;color:#e8eaed!important}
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
    sdoc.getElementById('foart-xiaotao-dock')?.remove(); sdoc.getElementById('foart-xiaotao-runtime')?.remove(); for (const node of sdoc.querySelectorAll('.fxd-shade')) node.remove();
    const loading = root.document.body.classList.contains('novaflow-boot-splash-active');
    const dock = sdoc.createElement('aside'); dock.id = 'foart-xiaotao-dock'; if (loading) dock.setAttribute('data-booting', '');
    const resizer = sdoc.createElement('div'); resizer.className = 'fxd-resizer'; resizer.title = '拖动调整宽度';
    dock.append(resizer, host); // the chat keeps its own handlers; only its place on screen moves
    editorHost.after(dock);
    // 桃子's avatar (Dylan's peach with headphones, transparent): the strip, the title and every reply use it.
    const AVATAR = new URL('xiaotao-avatar.png?v=2', root.location.href).href;
    const avatarImage = () => {const image = root.document.createElement('img'); image.className = 'fxd-avatar'; image.src = AVATAR; image.alt = ''; image.draggable = false; return image;};
    const robotIcon = host.querySelector('.nf-xiaotao-robot svg'); if (robotIcon) robotIcon.replaceWith(avatarImage());
    const titleBox = panel.querySelector('.nf-xiaotao-title');
    if (titleBox && !titleBox.querySelector('.fxd-avatar')) titleBox.prepend(avatarImage());
    dock.style.setProperty('--fxd-avatar', 'url("' + AVATAR + '")');
    // 记忆 sits with 上传 and 新对话 under the input box
    const memory = panel.querySelector('.nf-xiaotao-memory-control'), newChat = panel.querySelector('.nf-xiaotao-compose-actions button[title^="新对话"]');
    if (memory && newChat) newChat.after(memory);
    const closeButton = panel.querySelector('.nf-xiaotao-header .nf-xiaotao-icon');
    if (closeButton) {closeButton.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M14.5 4.5v15M8 10l2 2-2 2"/></svg>'; closeButton.title = '收起'; closeButton.setAttribute('aria-label', '收起对话');}

    const context = () => {
      const active = root.document.querySelector('[data-novaflow-primary-entry="1"][data-novaflow-primary-active="1"]');
      if (active) return (active.getAttribute('data-novaflow-primary-label') || '') === '动画' ? 'animation' : 'main';
      // nothing active yet (the editor is still loading): the section named in the address decides, so the
      // 动画 editor never shows the chat open for a moment and then closes it
      let surface = ''; try {surface = new URL(shell.location.href).searchParams.get('surface') || '';} catch {}
      return surface === 'animation' ? 'animation' : 'main';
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
    const syncContext = () => {const next = context(); if (next !== current) {current = next; setOpen(state.open[current]);}};
    root.setInterval(syncContext, 300);
    shell.addEventListener('resize', layout);

    const bootStyle = root.document.createElement('style'); root.document.head.append(bootStyle);
    const booting = () => root.document.body.classList.contains('novaflow-boot-splash-active');
    // 算力节点 stays put: the editor frame changes width with the chat, so its top-bar chip is shown from here, at
    // the screen's right edge. The original stays in the editor (hidden) and gets every click.
    const RUNTIME = 'novaflow-topbar-ai-runtime-status';
    const hide = root.document.createElement('style'); hide.textContent = '#' + RUNTIME + '{visibility:hidden!important}'; root.document.head.append(hide);
    const runtime = sdoc.createElement('div'); runtime.id = 'foart-xiaotao-runtime'; if (loading) runtime.setAttribute('data-booting', '');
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
    const watchRuntime = () => {bind(); if (!chipRules && !booting() && root.document.getElementById('novaflow-web-compute-node-style')) {loadRules(); chipRules = true;}};
    watchRuntime(); root.setInterval(watchRuntime, 1000);

    // An editor dialog's (or dropdown's) dimming mask covers only the editor frame; the same shade goes over 桃子 and
    // the chip. The two halves must read as one mask: the shade follows the mask in the very frame it appears, fades
    // or goes away (a change in the editor is answered at once, not on a timer), at the mask's own colour × opacity.
    const dockShade = sdoc.createElement('div'), chipShade = sdoc.createElement('div');
    dockShade.className = chipShade.className = 'fxd-shade';
    sdoc.body.append(dockShade, chipShade);
    const overFixedLayer = node => {for (let up = node.parentElement || node.getRootNode().host; up && up !== root.document.body; up = up.parentElement || up.getRootNode().host) if (root.getComputedStyle(up).position === 'fixed') return true; return false;};
    // what the mask really paints: its colour's alpha times every opacity it sits under (a fading mask)
    const painted = (color, node, own = 1) => {
      const rgba = color.match(/[\d.]+/g); if (!rgba || rgba.length < 3) return '';
      let alpha = (rgba.length > 3 ? Number(rgba[3]) : 1) * own;
      for (let up = node; up && up !== root.document.documentElement; up = up.parentElement || up.getRootNode().host) alpha *= Number(root.getComputedStyle(up).opacity) || 0;
      return alpha > 0.001 ? 'rgba(' + rgba[0] + ', ' + rgba[1] + ', ' + rgba[2] + ', ' + Math.min(1, alpha).toFixed(4) + ')' : '';
    };
    const maskColor = () => {
      const view = root, w = view.innerWidth, h = view.innerHeight;
      for (const dialog of root.document.querySelectorAll('dialog')) {let modal = false; try {modal = dialog.matches(':modal');} catch {} if (modal) {const backdrop = view.getComputedStyle(dialog, '::backdrop'); if (backdrop.backgroundColor && !/^rgba\(0, 0, 0, 0\)$|transparent/.test(backdrop.backgroundColor)) return painted(backdrop.backgroundColor, root.document.body, Number(backdrop.opacity) || 0);}}
      const stack = (x, y) => root.document.elementsFromPoint(x, y).flatMap(node => node.shadowRoot ? [...node.shadowRoot.elementsFromPoint(x, y), node] : [node]);
      // what is under three points, plus every visible layer directly on the page and what it holds: a mask that
      // lets clicks through (pointer-events:none) is never under a point, but it still dims the editor
      const layers = [];
      for (const top of root.document.body.children) {
        if (top.hidden || /^(SCRIPT|STYLE|LINK|INPUT|IFRAME)$/.test(top.tagName) || top.id === 'root') continue;
        const inner = top.shadowRoot ? [...top.shadowRoot.children] : [];
        for (const layer of [top, ...inner]) {
          if (root.getComputedStyle(layer).position !== 'fixed' || layer.hidden) continue;
          layers.push(layer, ...[...layer.children].slice(0, 12));
        }
      }
      const points = [[2, h - 2], [w - 2, h - 2], [w >> 1, 2]].flatMap(([x, y]) => stack(x, y));
      for (const node of new Set([...points, ...layers])) {
        if (node === root.document.documentElement || node === root.document.body || node.id === 'root') continue;
        const style = view.getComputedStyle(node); if (style.visibility === 'hidden' || style.display === 'none') continue;
        try {if (node.checkVisibility && !node.checkVisibility({checkOpacity:true, checkVisibilityCSS:true})) continue;} catch {}
        // a mask is fixed itself, or laid over a fixed layer (the 排队中 dialog: an absolute mask in a fixed box)
        if (style.position !== 'fixed' && !(style.position === 'absolute' && overFixedLayer(node))) continue;
        const box = node.getBoundingClientRect(); if (box.width < w * 0.95 || box.height < h * 0.95) continue;
        const rgba = style.backgroundColor.match(/[\d.]+/g); if (!rgba || rgba.length < 4 || Number(rgba[3]) < 0.2 || Number(rgba[3]) >= 1) continue;
        return painted(style.backgroundColor, node);
      }
      return '';
    };
    let shown = '';
    const shade = () => {
      let color = ''; try {color = editorHost.hidden || booting() ? '' : maskColor();} catch {}
      if (color) {
        const d = dock.getBoundingClientRect(), c = runtime.getBoundingClientRect();
        const box = [d.left, d.width, c.left >= d.left, c.left, c.top, c.width, c.height].join();
        if (color + box === shown) return true;
        Object.assign(dockShade.style, {background:color, left:d.left + 'px', top:'0px', width:d.width + 'px', height:'100%'});
        Object.assign(chipShade.style, {background:color, display:c.left >= d.left ? 'none' : '', left:c.left + 'px', top:c.top + 'px', width:c.width + 'px', height:c.height + 'px'});
        if (!shown) for (const node of [dockShade, chipShade]) node.setAttribute('data-on', '');
        shown = color + box; return true;
      }
      if (shown) {for (const node of [dockShade, chipShade]) node.removeAttribute('data-on'); shown = '';}
      return false;
    };
    // Checked as soon as the editor's page changes (still before that change is painted), and on every frame while
    // a mask is up so a fade or the close is followed frame by frame. Only the shell's two shades are ever written
    // here, never the editor's document, so nothing in the editor is woken by it.
    let checked = false, dirty = false, frame = 0;
    const tick = () => {frame = 0; checked = false; if (dirty || shown) run();};
    const next = () => {if (!frame) frame = root.requestAnimationFrame(tick);};
    const run = () => {dirty = false; checked = true; if (shade()) next();};
    const poke = () => {if (checked) {dirty = true; next();} else run();};
    // shadow roots too: 仓库 draws its mask inside one
    const watcher = new root.MutationObserver(poke), watched = new WeakSet();
    const watch = node => {if (watched.has(node)) return; watched.add(node); watcher.observe(node, {subtree:true, childList:true, attributes:true, attributeFilter:['class', 'style', 'hidden', 'open']});};
    const watchShadows = () => {for (const node of root.document.querySelectorAll('*')) if (node.shadowRoot) watch(node.shadowRoot);};
    watch(root.document.documentElement); watchShadows();
    for (const type of ['transitionrun', 'transitionend', 'animationstart', 'animationend']) root.document.addEventListener(type, poke, true);
    shell.addEventListener('resize', poke);
    root.setInterval(poke, 250); // a mask shown by a stylesheet change alone
    root.setInterval(watchShadows, 1000);

    // While the editor shows its loading screen, 桃子 and the chip stay out of sight: the dock is the splash's own
    // colour, the splash is centred on the whole window, and everything fades in with the editor (its 140 ms fade).
    // Polled, never observed, and written only on a change: a write here must not wake anything that writes back.
    let bootTimer = 0;
    const boot = () => {
      const on = booting();
      syncContext(); // open or collapsed is decided before anything is shown
      for (const node of [dock, runtime]) if (node.hasAttribute('data-booting') !== on) node.toggleAttribute('data-booting', on);
      const css = on ? '#novaflow-boot-splash{right:-' + (parseFloat(dock.style.getPropertyValue('--fxd-width')) || DEFAULT) + 'px!important}' : '';
      if (bootStyle.textContent !== css) bootStyle.textContent = css;
      if (!on && bootTimer) {root.clearInterval(bootTimer); bootTimer = 0;}
    };
    boot(); if (booting()) bootTimer = root.setInterval(boot, 100);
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
    root.addEventListener('pagehide', () => {dock.remove(); for (const node of sdoc.querySelectorAll('.fxd-shade')) node.remove(); sdoc.getElementById('foart-xiaotao-runtime')?.remove(); editorHost.style.right = '';});
    return true;
  }
  const start = () => {if (!install()) root.setTimeout(start, 200);};
  start();
})(window);
