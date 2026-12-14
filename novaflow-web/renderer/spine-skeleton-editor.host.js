/*
 * 骨骼动画: the Spine-style editor (spine-skeleton-editor.html) in place of the section's own
 * stage, right column and playbar. The left column stays the app's: 导入工程 feeds the editor,
 * 骨骼架设 / 蒙皮 / 权重 drive it (spine-auto-mesh.panel.js asks `enabled()` and routes its
 * buttons here), 动画工具 keeps working on the app's own project, which this file keeps in step
 * with the editor while that panel is open: the editor's project goes into the app before the
 * tools read it. Explicit writes come back as edits; ribbon previews only change the live pose.
 *
 * The editor runs in a same-origin iframe: its styles and DOM stay out of the app's layout
 * passes, and the app's never reach into it.
 */
(() => {
  'use strict'

  const FRAME_ID = 'novaflow-skeleton-editor-frame'
  const WORKSPACE = '[data-novaflow-skeleton-workspace]'
  const MOTION_PANEL = '[data-panel-id="bone-motion"]'
  const TIMELINE_ANCHOR = 'data-novaflow-skeleton-editor-timeline'

  let frame = null
  let api = null
  const waiting = []
  let workspace = null
  let lastSource = null
  let workspaceRevision = 0
  let anchor = null
  // 动画工具 sync
  let motionOpen = false
  let lastReact = null
  let pushedAnimations = null
  const pushedSig = {}
  const durations = new Map()

  // the section's editor, always (there is no way back to the old stage)
  const enabled = () => true
  const ready = () => (api ? Promise.resolve(api) : new Promise((resolve) => waiting.push(resolve)))

  // ---------------------------------------------------------------- the frame over the workspace

  function pageUrl() {
    // index.html carries the page as a text/plain tag only so the build stamps its ?v= hash
    const tag = document.querySelector('script[data-nf-skeleton-editor-page]')
    return (tag && tag.getAttribute('src')) || './spine-skeleton-editor.html'
  }

  function ensureFrame() {
    if (frame && frame.isConnected) return frame
    frame = document.createElement('iframe')
    frame.id = FRAME_ID
    frame.title = '骨骼动画编辑'
    frame.setAttribute('data-novaflow-runtime-ignore', '1')
    frame.setAttribute('allow', 'clipboard-read; clipboard-write')
    // above the section's own floats (the zoom bar sits at 46), under the 动画工具 editor (60) and dialogs
    frame.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;border:0;margin:0;padding:0;background:transparent;z-index:15;display:none;color-scheme:dark'
    // the page goes in as srcdoc: a server that answers every file with X-Frame-Options (the
    // 启动助手's local server, some hosts) would refuse to frame it by URL; a srcdoc document is
    // ours, same origin, relative URLs resolve against this page (the scripts sit beside it)
    fetch(pageUrl(), { cache: 'no-store' }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status))))).then((html) => {
      if (frame.isConnected) frame.srcdoc = html
    }).catch((error) => { console.warn('[skeleton editor] page', error); if (frame.isConnected) frame.src = pageUrl() })
    document.body.appendChild(frame)
    return frame
  }

  /** The editor page calls this once it is up. */
  function attach(win, editorApi) {
    api = editorApi
    api.on(onEditorEvent)
    waiting.splice(0).forEach((resolve) => resolve(api))
    lastSource = null
    tick()
  }

  function visible(el) {
    if (!el || !el.isConnected) return false
    const r = el.getBoundingClientRect()
    return r.width > 300 && r.height > 200
  }

  function place(r) {
    const s = frame.style
    const px = (v) => `${Math.round(v)}px`
    if (s.left !== px(r.left)) s.left = px(r.left)
    if (s.top !== px(r.top)) s.top = px(r.top)
    if (s.width !== px(r.width)) s.width = px(r.width)
    if (s.height !== px(r.height)) s.height = px(r.height)
  }

  // the brand runtime's 动画 layout lands a pass after React's: the frame follows the workspace's
  // box in the same frame (a ResizeObserver runs after layout, before paint), never a frame late
  let wsObserver = null
  function followWorkspace(ws) {
    if (typeof ResizeObserver !== 'function') return
    if (!wsObserver) wsObserver = new ResizeObserver(() => { if (frame && workspace && frame.style.display === 'block') place(workspace.getBoundingClientRect()) })
    wsObserver.disconnect()
    if (ws) wsObserver.observe(ws)
  }

  function releaseWorkspace() {
    if (wsObserver) wsObserver.disconnect()
    if (workspace) { workspace.style.removeProperty('opacity'); workspace.style.removeProperty('pointer-events') }
    workspace = null
    if (document.body.hasAttribute('data-novaflow-skeleton-editor')) document.body.removeAttribute('data-novaflow-skeleton-editor')
  }

  // the section's own zoom bar floats outside the workspace: it goes too while the editor shows
  function installStyle() {
    if (document.getElementById('nf-skeleton-editor-style')) return
    const style = document.createElement('style')
    style.id = 'nf-skeleton-editor-style'
    style.textContent = 'body[data-novaflow-skeleton-editor="1"] [data-novaflow-zoom-controls="1"]{opacity:0!important;pointer-events:none!important}'
      // the 飘带 panel docked into 动画工具's box lives in the left column's stacking context
      // (z 20), so this frame stays below that (z 15) and the box (z 60, pointer-events none in
      // ribbon mode) above both; with no z-index the panel was under the frame
      + 'body[data-novaflow-skeleton-editor="1"] [data-novaflow-ribbon-panel="1"][data-novaflow-ribbon-docked="1"]{z-index:55!important}'
    document.head.appendChild(style)
  }

  /**
   * The section's workspace: the element the brand runtime marks, or, before its pass runs,
   * the parent of the section's own right column (the bundle renders it with data-preview-ui).
   */
  function findWorkspace() {
    // the one found last time, while it is still on the page (no scan at all on the usual tick)
    if (workspace && workspace.isConnected) return workspace
    const marked = document.querySelector(WORKSPACE)
    if (marked) return marked
    // any other section: nothing to find (the text scan below read whole sections' text on
    // every tick and mutation - every section switch crawled)
    if (!document.body.classList.contains('novaflow-primary-target-animation')) return null
    for (const side of document.querySelectorAll('[data-preview-ui="1"]')) {
      const text = side.textContent || ''
      if (text.includes('骨骼') && text.includes('动画') && side.parentElement && side.parentElement.querySelector('canvas')) return side.parentElement
    }
    return null
  }

  function tick() {
    const ws = enabled() ? findWorkspace() : null
    if (!ws || !visible(ws)) {
      if (frame && frame.style.display !== 'none') { try { if (api && api.closeParticlePanel) api.closeParticlePanel() } catch { /* the editor is gone */ } }
      if (frame) frame.style.display = 'none'
      setModalBackdrop(false)
      releaseWorkspace()
      setMotionOpen(false)
      return
    }
    ensureFrame()
    installStyle()
    if (workspace !== ws) { releaseWorkspace(); workspace = ws; followWorkspace(ws) }
    if (document.body.getAttribute('data-novaflow-skeleton-editor') !== '1') document.body.setAttribute('data-novaflow-skeleton-editor', '1')
    // the app's stage, right column and playbar stay mounted (the tools read them), unseen. Not
    // visibility:hidden: the app's layout pass reads its own sidebar's visibility and would drop
    // the section's layout (and with it this workspace) on every pass
    if (ws.style.getPropertyValue('opacity') !== '0') { ws.style.setProperty('opacity', '0', 'important'); ws.style.setProperty('pointer-events', 'none', 'important') }
    place(ws.getBoundingClientRect())
    if (frame.style.display !== 'block') frame.style.display = 'block'
    syncSource()
    motionTick()
    placeAnchor()
  }

  // ---------------------------------------------------------------- the imported project

  /** What makes two imports the same project (the app copies its source object around). */
  const sourceKey = (src) => {
    const imgs = Array.isArray(src.images) ? src.images.map((i) => (i && (i.fileName || i.name)) || '').join('|') : Object.keys(src.images || {}).join('|')
    return [src.skeleton && src.skeleton.text, src.atlas && src.atlas.text, imgs].join('\u0000')
  }
  let lastKey = null
  let pendingImportOperation = null
  let pendingImportDirectory = null

  function syncSource() {
    const src = window.__NOVA_SPINE_LAST_SOURCE
    if (!api || !src || src === lastSource) return
    const operation = pendingImportOperation
    const directory = pendingImportDirectory
    pendingImportOperation = null
    pendingImportDirectory = null
    lastSource = src
    // the project the editor itself handed the app for 导出: nothing new to load
    if (bridgeImporting || (!operation && ownText && src.skeleton && src.skeleton.text === ownText)) { forgetReact(); return }
    // the same import in a new object (the app's 保存动画 and write-backs do that): keep the editor's work
    const key = sourceKey(src)
    if (key === lastKey && !operation) { forgetReact(); return }
    lastKey = key
    forgetReact()
    durations.clear()
    appJson = null
    // Keep the user's explicit export target across project/preview refreshes.
    // Until a version is selected, exportVersion still follows the project's own version.
    api.loadSource(src, { directory, operation }).catch((error) => console.warn('[skeleton editor] load', error))
  }

  /** The app's project was rebuilt: nothing in it is ours any more. */
  function forgetReact() {
    lastReact = null
    pushedAnimations = null
    for (const k of Object.keys(pushedSig)) delete pushedSig[k]
  }

  // ---------------------------------------------------------------- the app's React state

  /** The bone editor's props (project, setProject, the selection) — the 动画工具 read the same. */
  function reactProps(test) {
    const fiber = reactFiber(test)
    return fiber ? fiber.memoizedProps : null
  }
  function reactFiber(test) {
    const root = document.getElementById('root')
    const key = root && Object.keys(root).find((k) => k.startsWith('__reactContainer$'))
    const current = key && root[key] && root[key].stateNode && root[key].stateNode.current
    if (!current) return null
    const todo = [current]
    let count = 0
    while (todo.length && count++ < 20000) {
      const fiber = todo.pop()
      const p = fiber.memoizedProps
      if (p && test(p)) return fiber
      if (fiber.sibling) todo.push(fiber.sibling)
      if (fiber.child) todo.push(fiber.child)
    }
    return null
  }
  // A .foart (or legacy .nfproj) opens directly in the editor; the native tool host can still have a null project.
  const projectProps = () => reactProps((p) => p.spineSubEditor === 'bone' && typeof p.setProject === 'function' && 'activeAnimationName' in p && 'selectedBoneName' in p)
  const isWorkspaceProps = (p) => typeof p.onSelectedBoneNameChange === 'function' && typeof p.onActiveAnimationNameChange === 'function'
  const workspaceProps = () => reactProps(isWorkspaceProps)

  /**
   * The app's own bone tree (hidden under the editor) keeps a selection of its own - tree id
   * 'root' and no names unless it was clicked - and an effect of it reports that selection to the
   * app whenever its callbacks change. So every re-render of the app put root back over the bone
   * the editor pushed until the next tick (the 动画工具 footer flashed 当前骨骼：root, the tools
   * rebuilt for root; user 2026-10-12: 首帧不一致). Its selection is set with the push: the hooks
   * are [expanded {root:true,…}, tree id, picked names, …] in that order.
   */
  function syncAppTreeSelection(bone, bones) {
    const fiber = reactFiber(isWorkspaceProps)
    let h = fiber && fiber.memoizedState
    for (let i = 0; h && i < 300; i += 1, h = h.next) {
      const b = h.next, c = b && b.next
      const expanded = h.memoizedState
      if (!b || !c || !h.queue || !b.queue || !c.queue) continue
      if (!expanded || typeof expanded !== 'object' || Array.isArray(expanded) || expanded.root !== true) continue
      if (typeof b.memoizedState !== 'string' || !Array.isArray(c.memoizedState)) continue
      const id = bone ? 'bone:' + bone : 'root'
      try {
        if (b.memoizedState !== id && typeof b.queue.dispatch === 'function') b.queue.dispatch(id)
        if (!sameNames(c.memoizedState, bones) && typeof c.queue.dispatch === 'function') c.queue.dispatch(bones.slice())
      } catch { /* the app moved on */ }
      return
    }
  }

  const signature = (v) => { try { return JSON.stringify(v === undefined ? null : v) } catch { return '' } }

  /** 3.8 curves and colour keys, whatever the tools wrote (their own [c1, c2, c3, c4] form). */
  function normalizeAnimations(animations) {
    const out = {}
    const fixKeys = (list) => (Array.isArray(list) ? list.map((k) => {
      if (!k || typeof k !== 'object' || !Array.isArray(k.curve)) return k
      const [c1, c2, c3, c4] = k.curve
      const n = { ...k, curve: Number(c1) || 0, c2: Number(c2) || 0, c3: Number(c3) || 0, c4: c4 == null ? 1 : Number(c4) }
      return n
    }) : list)
    for (const [name, a] of Object.entries(animations || {})) {
      if (!a || typeof a !== 'object') continue
      const next = {}
      for (const [section, v] of Object.entries(a)) {
        if (section === 'duration') { durations.set(name, v); continue }
        if (section === 'bones' || section === 'slots') {
          const sec = {}
          for (const [item, tl] of Object.entries(v || {})) {
            const t = {}
            for (const [kind, list] of Object.entries(tl || {})) t[kind === 'rgba' && section === 'slots' && !tl.color ? 'color' : kind] = fixKeys(list)
            sec[item] = t
          }
          next[section] = sec
        } else next[section] = v
      }
      out[name] = next
    }
    return out
  }

  /** Durations the tools keep on their animations (a 3.8 file has none) go back with them. */
  function withDurations(animations) {
    if (!durations.size) return animations
    const out = {}
    for (const [name, a] of Object.entries(animations || {})) out[name] = durations.has(name) ? { ...a, duration: durations.get(name) } : a
    return out
  }

  /**
   * The editor's project into the app's. Unchanged parts keep their identity: the tools key
   * their sessions on `project.bones`, a new array would read as another project.
   */
  function pushToReact(json) {
    const ctx = projectProps()
    if (!ctx || !json) return false
    const current = ctx.project || {}
    const patch = {}
    if (!ctx.project) { patch.atlas = { pages: {}, regionToPage: {} }; patch.images = {} }
    const empty = { ik: [], transform: [], path: [] }
    for (const key of ['skeleton', 'bones', 'slots', 'skins', 'ik', 'transform', 'path', 'events']) {
      const sig = signature(json[key] === undefined ? empty[key] : json[key])
      // first time round, against what the app has now: only real differences go in
      if (pushedSig[key] === undefined) pushedSig[key] = signature(current[key] === undefined ? empty[key] : current[key])
      if (pushedSig[key] !== sig) {
        const value = json[key] === undefined ? empty[key] : json[key]
        patch[key] = value === undefined ? value : JSON.parse(JSON.stringify(value))
        pushedSig[key] = sig
      }
    }
    const sig = signature(json.animations)
    if (pushedSig.animations === undefined) pushedSig.animations = signature(normalizeAnimations(current.animations))
    if (pushedSig.animations !== sig) {
      // Native preview solvers may mutate their working timelines: never share authored objects.
      const anims = withDurations(JSON.parse(JSON.stringify(json.animations || {})))
      patch.animations = anims; pushedSig.animations = sig; pushedAnimations = anims
    }
    if (!Object.keys(patch).length) return false
    ctx.setProject((prev) => ({ ...prev, ...patch }))
    return true
  }

  /** The bone the tools work on: the picked bone, or the picked slot's bone (透明度计算). */
  const pickedBone = () => api.selectedBone() || ((api.selectedSlot && api.selectedSlot()) || {}).bone || null

  /** The bones the user picked in the editor (Ctrl+click adds); the picked slot's bone for 透明度计算. */
  const pickedBones = () => {
    const list = api.selectedBones ? api.selectedBones() : []
    const bone = pickedBone()
    if (bone && !list.includes(bone)) list.push(bone)
    return list
  }
  const sameNames = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((n, i) => b[i] === n)

  function pushSelection() {
    if (!api) return false
    const ws = workspaceProps()
    if (!ws) return false
    let changed = false
    const bone = pickedBone()
    const bones = pickedBones()
    const ctx = projectProps()
    if (ctx && bone && (ctx.selectedBoneName !== bone || !sameNames(ctx.selectedBoneNames || [], bones))) {
      changed = true
      try { ws.onSelectedBoneNameChange(bone) } catch { /* the app moved on */ }
      try { if (typeof ws.onSelectedBoneNamesChange === 'function') ws.onSelectedBoneNamesChange(bones) } catch { /* optional */ }
      syncAppTreeSelection(bone, bones)
      // 飘带 with a preset in play moves to the picked chain(s) now, not when its own guards
      // happen to notice (that took up to 15 s, and only sometimes)
      try { if (window.NovaFlowRibbonPresets && typeof window.NovaFlowRibbonPresets.retarget === 'function') window.NovaFlowRibbonPresets.retarget(bones, bone) } catch { /* not loaded */ }
    }
    const anim = api.anim()
    if (ctx && anim && ctx.activeAnimationName !== anim) { changed = true; try { ws.onActiveAnimationNameChange(anim) } catch { /* the app moved on */ } }
    if (typeof ws.onCurrentTimeSecChange === 'function') { try { ws.onCurrentTimeSecChange(api.time()) } catch { /* optional */ } }
    return changed
  }

  /** What the tools wrote into the app's project comes into the editor (one undo step a run). */
  function pullFromReact() {
    if (!api || !api.loaded()) return
    const ctx = projectProps()
    if (!ctx || !ctx.project || ctx.project === lastReact) return
    lastReact = ctx.project
    const anims = ctx.project.animations
    if (!anims || anims === pushedAnimations) return
    const json = api.json()
    const next = normalizeAnimations(anims)
    if (signature(next) === signature(json.animations)) { pushedAnimations = anims; return }
    pushedAnimations = anims
    pushedSig.animations = signature(next)
    api.applyExternal({ ...json, animations: next }, '动画工具')
  }

  /** Ribbon calculations are a runtime-only preview until the explicit write action. */
  function applyRibbonAnimation(name, animation, reason, label = '飘带计算') {
    if (!api || !api.loaded() || api.anim() !== name) return false
    const next = normalizeAnimations({ [name]: animation })[name]
    if (reason !== 'write' && reason !== 'restore') {
      if (!motionOpen || !motionPanelOpen()) return false
      return api.previewAnimation(name, next)
    }
    const json = api.json()
    if (signature(next) === signature(json.animations[name])) { api.clearAnimationPreview(); return true }
    api.applyExternal({ ...json, animations: { ...json.animations, [name]: next } }, label, { coalesce: false })
    pushToReact(api.json())
    return true
  }

  // ---------------------------------------------------------------- 动画工具

  function motionPanelOpen() {
    const panel = document.querySelector(MOTION_PANEL)
    return !!(panel && panel.getAttribute('data-open') === '1')
  }

  function setMotionOpen(open) {
    if (open === motionOpen) return
    motionOpen = open
    if (!api) return
    // the dopesheet folds to one row while the tools are open (their box takes the room)
    if (api.setTimelineCompact) api.setTimelineCompact(open)
    if (open) {
      api.setPanel('motion', true)
      pushToReact(api.json())
      pushSelection()
    } else {
      if (api.clearAnimationPreview) api.clearAnimationPreview()
      api.reserveBottom(0)
      // the group folded: 序列K帧 / 序列扫光's layer cards go too
      api.setPanel('motion', false)
    }
  }

  function motionTick() {
    setMotionOpen(motionPanelOpen())
    if (!motionOpen) return
    // Calculations and ribbon tools commit through their explicit write action only.
    // A hidden workspace refresh or draft must never write authored editor keys.
    // the app sometimes puts its selection back (root) right after the open-time push: while
    // the tools are open the editor's picked bone / animation is the one they work on
    const ctx = api && api.loaded() ? projectProps() : null
    if (ctx && ((pickedBone() && (ctx.selectedBoneName !== pickedBone() || !sameNames(ctx.selectedBoneNames || [], pickedBones()))) || (api.anim() && ctx.activeAnimationName !== api.anim()))) pushSelection()
    syncRibbonChain()
  }

  /** 飘带计算 with 自动链条 on: the chain the runtime solves (its last pass's targets) shows as picked. */
  function syncRibbonChain() {
    if (!api || !api.loaded() || !api.selectChain) return
    const ribbonOn = document.querySelector('[data-panel-id="bone-motion"] [data-motion-mode="ribbon"][aria-pressed="true"]')
    const toggle = document.querySelector('[data-novaflow-ribbon-chain-toggle-card] input[type=checkbox]')
    const bone = api.selectedBone(), project = ribbonOn && toggle && toggle.checked && bone ? api.json() : null
    // one chain per picked root (Ctrl+click picks several), merged
    const names = []
    try {
      if (project && typeof window.NovaFlowRibbonChain === 'function') {
        for (const root of pickedBones()) for (const n of window.NovaFlowRibbonChain(project, root) || []) if (!names.includes(n)) names.push(n)
      }
    } catch { /* the runtime moved on */ }
    api.selectChain(names)
  }

  /**
   * Called by motion-calculation.tool.js right before it opens. True when the app's state had to
   * change: React applies that a moment later, so the tool waits a frame before reading it.
   */
  function beforeMotion() {
    if (!api || !api.loaded()) return false
    motionOpen = true
    if (api.setTimelineCompact) api.setTimelineCompact(true)
    api.setPanel('motion', true)
    const a = pushToReact(api.json())
    const b = pushSelection()
    return a || b
  }

  // a dialog open in the editor: the page outside the frame dims too (the frame's own mask dims
  // the stage), the frame rides above that backdrop so the dialog stays in reach
  let modalBackdrop = null
  function setModalBackdrop(open, dim) {
    if (open) {
      if (!modalBackdrop) {
        modalBackdrop = document.createElement('div')
        modalBackdrop.setAttribute('data-novaflow-runtime-ignore', '1')
        modalBackdrop.setAttribute('data-novaflow-skeleton-editor-backdrop', '1')
        modalBackdrop.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:2147483640'
        // 编辑器里的下拉框开着时，点外面的遮罩关掉它（对话框不受影响）
        modalBackdrop.addEventListener('pointerdown', (e) => { if (api && typeof api.closeDropdown === 'function' && api.closeDropdown()) { e.preventDefault(); e.stopPropagation() } })
      }
      // 深度跟编辑器里的遮罩一样：对话框 .55，下拉框 .58（主页面全局下拉的深度）
      modalBackdrop.style.background = `rgba(0,0,0,${Number(dim) > 0 ? dim : 0.55})`
      if (!modalBackdrop.isConnected) document.body.appendChild(modalBackdrop)
      if (frame) frame.style.zIndex = '2147483641'
    } else {
      if (modalBackdrop && modalBackdrop.isConnected) modalBackdrop.remove()
      if (frame) frame.style.zIndex = '15'
    }
  }

  function onEditorEvent(type, data) {
    if (type === 'modal') { setModalBackdrop(!!data.open, data.dim); return }
    if (type === 'workspace-reset') {
      // An explicit replacement opens a fresh workspace, including the host's tool/export caches.
      lastSource = window.__NOVA_SPINE_LAST_SOURCE
      workspaceRevision++
      lastKey = null; ownText = null; appJson = null; appMode = null
      appVersion = null; appImages = null; appSettings = null; chosenVersion = null; prepareFailure = null
      pendingImportOperation = null; pendingImportDirectory = null
      durations.clear(); forgetReact(); closeLeftPanels()
      try { if (window.NovaFlowMotionEditing) window.NovaFlowMotionEditing.collapse() } catch {}
      motionOpen = false
      return
    }
    // 设置 has no animation to work on: the 动画工具 group folds when the editor goes there
    if (type === 'mode' && data.mode === 'setup' && motionPanelOpen()) {
      try { if (window.NovaFlowMotionEditing) window.NovaFlowMotionEditing.collapse() } catch { /* not loaded */ }
    }
    // the 序列K帧 / 序列扫光 cards closed with their ×: the tool is done, 动画工具 folds (user 2026-10-12)
    if (type === 'panel' && !data.panel && (data.closed === 'sequence' || data.closed === 'sweep' || data.closed === 'loop') && motionPanelOpen()) {
      try { if (window.NovaFlowMotionEditing) window.NovaFlowMotionEditing.collapse() } catch { /* not loaded */ }
    }
    if (!motionOpen) {
      if (type === 'panel' && !data.panel) closeLeftPanels()
      return
    }
    if (type === 'change' && !data.external) pushToReact(data.json)
    if (type === 'select' || type === 'anim') pushSelection()
  }

  function closeLeftPanels() {
    // the stage card was closed (×): its 架设工具 tool closes and the group folds
    try {
      const P = window.NovaFlowAutoMeshPanel
      if (P && P.openTool && P.openTool() && P.closePanels) P.closePanels()
    } catch { /* the panels are not mounted */ }
  }

  /**
   * Where the floating 动画工具 editor docks: a fixed, invisible box over the editor's timeline
   * (motion-calculation.panel.js measures it instead of the app's hidden playbar).
   */
  function placeAnchor() {
    if (!api || !frame) return
    if (!anchor || !anchor.isConnected) {
      anchor = document.createElement('div')
      anchor.setAttribute(TIMELINE_ANCHOR, '1')
      anchor.setAttribute('data-novaflow-runtime-ignore', '1')
      anchor.style.cssText = 'position:fixed;pointer-events:none;visibility:hidden;z-index:-1'
      document.body.appendChild(anchor)
    }
    const f = frame.getBoundingClientRect()
    const r = api.timelineRect()
    const s = anchor.style
    s.left = Math.round(f.left + r.left) + 'px'
    s.top = Math.round(f.top + r.top) + 'px'
    s.width = Math.round(r.width) + 'px'
    s.height = Math.max(1, Math.round(r.height)) + 'px'
  }

  /** The editor's stage leaves this much room at its bottom for the floating editor. */
  function reserveForMotion(px) {
    if (api) api.reserveBottom(px)
  }

  // ---------------------------------------------------------------- the left panels' buttons

  async function call(name, ...args) {
    const a = await ready()
    if (!a.loaded()) throw new Error('先在「工程管理」里新建或导入工程')
    return a[name](...args)
  }

  // ---------------------------------------------------------------- 导出
  //
  // The export dialog's 序列帧 / 视频 render with the app's own player and its Spine export writes
  // the app's source, so right before one of them runs the editor's project goes into the app
  // through the import bridge: packed (附件 = the pictures in use, 图片文件夹 = all of them) with
  // the shared 图集打包设置, the same package the editor would write itself.

  const PACK_KEY = 'nf-skel-export'
  const ATLAS_KEY = 'novaflow.sequenceAtlas.settings.v1'
  let ownText = null
  let bridgeImporting = false
  let appJson = null
  let appMode = null
  let syncing = false
  let syncPromise = null
  let bypass = false
  let nativeProjectExporting = false
  const mediaRange = () => { try { const r = JSON.parse(localStorage.getItem('nf-skel-media-range') || 'null'); return r && typeof r === 'object' ? r : {} } catch { return {} } }
  // 串联成一个：勾选的工程里的动画列成一列，勾选要串的、拖 ⋮⋮ 排顺序；存成 { order, off }，导出按这个顺序串
  const CHAIN_KEY = 'nf-skel-media-chain'
  const chainPick = () => { try { const r = JSON.parse(localStorage.getItem(CHAIN_KEY) || 'null'); return { order: Array.isArray(r?.order) ? r.order.map(String) : [], off: Array.isArray(r?.off) ? r.off.map(String) : [] } } catch { return { order: [], off: [] } } }
  const saveChainPick = (pick) => { try { localStorage.setItem(CHAIN_KEY, JSON.stringify(pick)) } catch { /* storage blocked */ } }
  function syncChainList(list, info) {
    if (!list) return
    if (!info) { list.style.display = 'none'; return }
    list.style.display = ''
    const all = [...new Set(info.flatMap((p) => p.animationNames || []))], pick = chainPick()
    const names = [...pick.order.filter((n) => all.includes(n)), ...all.filter((n) => !pick.order.includes(n))]
    const key = JSON.stringify([names, pick.off.filter((n) => all.includes(n))])
    if (list.getAttribute('data-chain-key') === key) return
    list.setAttribute('data-chain-key', key)
    list.textContent = ''
    names.forEach((name, i) => {
      const item = document.createElement('div')
      item.setAttribute('data-tick', String(i)); item.setAttribute('data-chain-name', name)
      item.style.cssText = 'display:flex;align-items:center;gap:6px;height:26px;padding:0 8px;font-size:12px;user-select:none'
      const grip = document.createElement('span'); grip.setAttribute('data-chain-grip', '1'); grip.textContent = '⋮⋮'; grip.title = '拖动调整顺序'
      grip.style.cssText = 'cursor:grab;color:#8a8a8a;letter-spacing:-2px;padding:0 2px'
      const order = document.createElement('span'); order.setAttribute('data-chain-index', '1'); order.style.cssText = 'color:#8a8a8a;min-width:16px;text-align:right'
      const box = document.createElement('input'); box.type = 'checkbox'; box.checked = !pick.off.includes(name); box.style.margin = '0'
      box.title = '勾选 = 串进导出；Shift 点选一段，按住拖动连选'
      box.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault() })
      const label = document.createElement('span'); label.textContent = name; label.style.cssText = 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'
      item.append(grip, order, box, label)
      list.append(item)
    })
    const items = () => Array.from(list.querySelectorAll('[data-tick]'))
    const renumber = () => { let n = 0; items().forEach((el, i) => { el.setAttribute('data-tick', String(i)); el.querySelector('[data-chain-index]').textContent = el.querySelector('input').checked ? String(++n) : '' }) }
    const store = () => { const els = items(); saveChainPick({ order: els.map((el) => el.getAttribute('data-chain-name')), off: els.filter((el) => !el.querySelector('input').checked).map((el) => el.getAttribute('data-chain-name')) }); renumber(); list.setAttribute('data-chain-key', '') }
    renumber()
    if (!list.hasAttribute('data-chain-bound')) {
      list.setAttribute('data-chain-bound', '1')
      // 勾选：和编辑器里其它勾选列表一样（Shift 一段、按住拖动连选）
      if (api && api.tickGrid) api.tickGrid(list, 'media-chain', {
        count: () => items().length,
        get: (i) => !!items()[i]?.querySelector('input').checked,
        set: (i, v) => { const b = items()[i]?.querySelector('input'); if (b) b.checked = v },
        done: () => { store(); const root = list.closest('[data-novaflow-export-modal-root="1"]'); if (root) syncNativeProjectExport(root) },
        only: 'input[type=checkbox]',
      })
      // 排序：按住 ⋮⋮ 上下拖
      list.addEventListener('pointerdown', (e) => {
        const grip = e.button === 0 && e.target.closest && e.target.closest('[data-chain-grip]'), item = grip && grip.closest('[data-tick]')
        if (!item) return
        e.preventDefault(); e.stopPropagation()
        item.style.background = '#26302b'
        const move = (ev) => {
          const r = list.getBoundingClientRect()
          if (ev.clientY > r.bottom - 8) list.scrollTop += 12; else if (ev.clientY < r.top + 8) list.scrollTop -= 12
          // 拖出列表上沿 / 下沿：放到最前 / 最后
          if (ev.clientY < r.top) { if (list.firstElementChild !== item) list.prepend(item); return }
          if (ev.clientY > r.bottom) { if (list.lastElementChild !== item) list.append(item); return }
          for (const other of items()) {
            if (other === item) continue
            const b = other.getBoundingClientRect()
            if (ev.clientY >= b.top && ev.clientY < b.bottom) { if (ev.clientY < b.top + b.height / 2) other.before(item); else other.after(item); break }
          }
        }
        const up = () => { window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); item.style.background = ''; store() }
        window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true)
      })
    }
  }
  const mediaAnims = () => { try { const v = localStorage.getItem('nf-skel-media-anims'); return v === 'all' || v === 'chain' ? v : 'current' } catch { return 'current' } }
  const mediaMode = () => { try { return localStorage.getItem('nf-skel-media-export') === 'merged' ? 'merged' : 'independent' } catch { return 'independent' } }
  function syncNativeProjectExport(root) {
    if (!api || !api.projectExportInfo || !api.exportSelectedProjects) return false
    const info = api.projectExportInfo().filter((p) => p.exported)
    const run = Array.from(root.querySelectorAll('button')).filter(isExportRun).at(-1)
    if (!run) return true
    const spine = isSpineExportRun(run), mode = mediaMode(), previousMode = root.getAttribute('data-nf-project-media-mode')
    root.setAttribute('data-nf-project-media-mode', mode)
    const input = root.querySelector('input[type=text], input:not([type])'), box = input && input.parentElement
    if (box) {
      if (spine || mode === 'independent') { box.setAttribute('data-nf-project-name-hidden', '1'); box.style.setProperty('display', 'none', 'important') }
      else if (box.hasAttribute('data-nf-project-name-hidden')) { box.removeAttribute('data-nf-project-name-hidden'); box.style.removeProperty('display') }
      const automatic = info[0] ? info[0].name + (!spine && mode === 'merged' ? '_合并' : '') : ''
      if (automatic && (spine || mode === 'independent' || previousMode !== mode || !root.hasAttribute('data-nf-project-auto-name') || input.value === root.getAttribute('data-nf-project-auto-name'))) setExportName(root, automatic)
      root.setAttribute('data-nf-project-auto-name', automatic)
    }
    let row = root.querySelector('[data-nf-project-media]')
    if (spine) { if (row) row.remove() }
    else {
      if (!row) {
        row = document.createElement('div'); row.setAttribute('data-nf-project-media', '1'); row.setAttribute('data-novaflow-runtime-ignore', '1'); row.className = 'nf-atlas-controls'
        row.style.cssText = 'margin:0 0 12px'
        row.innerHTML = '<div class="nf-atlas-row" style="justify-content:flex-start;gap:6px"><span style="font-size:12px;margin-right:6px">工程输出</span><button type="button" class="nf-atlas-button" data-media-mode="independent">独立导出</button><button type="button" class="nf-atlas-button" data-media-mode="merged">合并导出</button></div><div class="nf-atlas-row" style="justify-content:flex-start;gap:6px;margin-top:6px"><span style="font-size:12px;margin-right:6px">导出动画</span><button type="button" class="nf-atlas-button" data-media-anims="current">当前动画</button><button type="button" class="nf-atlas-button" data-media-anims="all">全部动画</button><button type="button" class="nf-atlas-button" data-media-anims="chain">串联成一个</button></div><div data-media-chain style="display:none;margin-top:6px;max-height:180px;overflow:auto;border:1px solid #2a2a2a;border-radius:4px"></div><div class="nf-atlas-row" data-media-range-row style="justify-content:flex-start;gap:6px;margin-top:6px;align-items:center"><label style="font-size:12px;display:inline-flex;align-items:center;gap:4px;margin-right:6px;cursor:pointer"><input type="checkbox" data-media-range-on style="margin:0">帧范围</label><span data-media-range-fields style="display:none;align-items:center;gap:4px;font-size:12px"><input type="number" min="0" step="1" data-media-range-start style="width:64px">至<input type="number" min="0" step="1" data-media-range-end style="width:64px">帧</span></div><p class="nf-atlas-hint" data-media-hint style="margin:6px 0 0"></p>'
        row.querySelectorAll('[data-media-mode]').forEach((b) => b.addEventListener('click', () => { localStorage.setItem('nf-skel-media-export', b.getAttribute('data-media-mode')); syncNativeProjectExport(root) }))
        row.querySelectorAll('[data-media-anims]').forEach((b) => b.addEventListener('click', () => { localStorage.setItem('nf-skel-media-anims', b.getAttribute('data-media-anims')); syncNativeProjectExport(root) }))
        const saveRange = () => {
          const r = mediaRange()
          r.on = row.querySelector('[data-media-range-on]').checked
          r.start = row.querySelector('[data-media-range-start]').value; r.end = row.querySelector('[data-media-range-end]').value
          localStorage.setItem('nf-skel-media-range', JSON.stringify(r)); syncNativeProjectExport(root)
        }
        row.querySelectorAll('[data-media-range-on], [data-media-range-start], [data-media-range-end]').forEach((el) => el.addEventListener('change', saveRange))
      }
      // Anchor to the persistent tabs, not a tab's conditional export/toggle button.
      const tab = Array.from(root.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '序列帧')
      const tabs = tab && tab.parentElement
      if (tabs) { if (tabs.nextElementSibling !== row) tabs.after(row) }
      else if (run.previousElementSibling !== row) run.before(row)
      row.querySelectorAll('[data-media-mode]').forEach((b) => b.classList.toggle('primary', b.getAttribute('data-media-mode') === mode))
      // 帧范围：只在序列帧页（视频页不显示，视频总是整段）；勾上才显示起止帧，默认 0 到当前动画最后一帧
      const video = /视频/.test(exportRunLabel(run))
      row.querySelector('[data-media-range-row]').style.display = video ? 'none' : ''
      const range = video ? {} : mediaRange(), lastFrame = Math.max(0, (api.currentFrames ? api.currentFrames() : 1) - 1)
      const on = row.querySelector('[data-media-range-on]'), fields = row.querySelector('[data-media-range-fields]')
      const startIn = row.querySelector('[data-media-range-start]'), endIn = row.querySelector('[data-media-range-end]')
      if (on.checked !== !!range.on) on.checked = !!range.on
      fields.style.display = range.on ? 'inline-flex' : 'none'
      if (document.activeElement !== startIn && startIn.value !== String(range.start ?? '')) startIn.value = range.start ?? ''
      if (document.activeElement !== endIn && endIn.value !== String(range.end ?? '')) endIn.value = range.end ?? ''
      startIn.placeholder = '0'; endIn.placeholder = '末帧'; endIn.title = `留空 = 到动画最后一帧（当前动画 0–${lastFrame}）`
      const anims = mediaAnims()
      row.querySelectorAll('[data-media-anims]').forEach((b) => b.classList.toggle('primary', b.getAttribute('data-media-anims') === anims))
      syncChainList(row.querySelector('[data-media-chain]'), anims === 'chain' ? info : null)
      const total = info.reduce((n, p) => n + Math.max(1, p.animations || 0), 0)
      const text = `已勾选 ${info.length} 个工程，` + (anims === 'chain'
        ? (mode === 'independent' ? '每个工程把勾选的动画按上面的顺序首尾相接成一个结果（拖 ⋮⋮ 排序），文件名为 工程名_串联。' : '各工程把勾选的动画按上面的顺序首尾相接后合并为一个结果，文件名为 合并名_串联。')
        : anims === 'all'
        ? (mode === 'independent' ? `每个动画一个结果（共 ${total} 个），文件名为 工程名_动画名。` : '每个动画名合并为一个结果，文件名为 合并名_动画名。')
        : (mode === 'independent' ? '各自导出当前动画，文件名使用工程名。' : '合并为一个结果，只包含勾选的工程。'))
      const rangeText = range.on ? `只导出第 ${range.start === '' || range.start == null ? 0 : range.start}–${range.end === '' || range.end == null ? '末' : range.end} 帧，文件从 0 编号。` : ''
      const hint = row.querySelector('[data-media-hint]'); if (hint.textContent !== text + rangeText) hint.textContent = text + rangeText
    }
    run.removeAttribute('data-nf-skeleton-wait')
    run.disabled = nativeProjectExporting || !info.length
    if (nativeProjectExporting) { if (run.textContent !== '导出中…') run.textContent = '导出中…' }
    else if ((run.textContent || '').trim() === '准备工程…' || (run.textContent || '').trim() === '导出中…') run.textContent = run.getAttribute('data-nf-skeleton-label') || (spine ? '导出动画工程' : '导出')
    preparationError(root, null)
    return true
  }
  // the pictures the attachments use; the export itself sorts 叠加 pictures onto JPG pages (no 附件 / 文件夹 choice)
  const packMode = () => 'atts'
  // the Spine version to export as: the project's own until the user picks another (per project)
  let chosenVersion = null
  const exportVersion = () => (!api || !api.loaded() ? '3.8' : chosenVersion || api.ownVersion())
  const setExportVersion = (v) => { chosenVersion = v }
  // what the app renders with (序列帧 / 视频) is the exact 3.8 data; the Spine package goes out as chosen
  let wantVersion = '3.8'
  // SKEL (binary skeleton) is the editor's saved choice too
  const packSkel = () => { try { return JSON.parse(localStorage.getItem(PACK_KEY) || '{}').skel === true } catch { return false } }
  const setPackSkel = (v) => { try { const o = JSON.parse(localStorage.getItem(PACK_KEY) || '{}'); o.skel = !!v; localStorage.setItem(PACK_KEY, JSON.stringify(o)) } catch { /* storage blocked */ } }
  const exportSkel = () => packSkel()
  // the pages that are not 叠加 (those are always black JPG): PNG or WEBP (SPINE 图集转换's encoder)
  const packPages = () => { try { return JSON.parse(localStorage.getItem(PACK_KEY) || '{}').pages === 'webp' ? 'webp' : 'png' } catch { return 'png' } }
  // 叠加图黑底 JPG (default on; off = every page PNG or WEBP) and the pictures the user added to the JPG pages, per project
  const packJpg = () => { try { return JSON.parse(localStorage.getItem(PACK_KEY) || '{}').jpg !== false } catch { return true } }
  const jpgPick = () => { try { const o = JSON.parse(localStorage.getItem(PACK_KEY) || '{}').jpgPick; return o && typeof o === 'object' ? o : {} } catch { return {} } }
  // 单独图集 (default off) and its picked pictures, per project: own pages, full size, lossless
  const packRaw = () => { try { return JSON.parse(localStorage.getItem(PACK_KEY) || '{}').raw === true } catch { return false } }
  const rawPick = () => { try { const o = JSON.parse(localStorage.getItem(PACK_KEY) || '{}').rawPick; return o && typeof o === 'object' ? o : {} } catch { return {} } }
  const activeRawPick = () => (packRaw() ? rawPick() : {})
  // 压缩强度 for the PNG / WEBP pages (user 2026-12-14: default 0, the best picture), 0-100 in steps of 10
  const packStrength = () => { try { const v = Number(JSON.parse(localStorage.getItem(PACK_KEY) || '{}').strength); return Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v / 10) * 10)) : 0 } catch { return 0 } }
  const setPackOption = (k, v) => { try { const o = JSON.parse(localStorage.getItem(PACK_KEY) || '{}'); o[k] = v; localStorage.setItem(PACK_KEY, JSON.stringify(o)) } catch { /* storage blocked */ } }
  const setPackPages = (v) => { try { const o = JSON.parse(localStorage.getItem(PACK_KEY) || '{}'); o.pages = v === 'webp' ? 'webp' : 'png'; localStorage.setItem(PACK_KEY, JSON.stringify(o)) } catch { /* storage blocked */ } }

  let appVersion = null
  let appImages = null
  let appSettings = null
  let prepareFailure = null
  const imageRevision = () => api && api.imageRevision ? api.imageRevision() : 0
  const settingsKey = () => localStorage.getItem(ATLAS_KEY) || ''
  const prepareKey = () => ({ json: api && api.json(), mode: packMode(), version: wantVersion === 'spine' ? exportVersion() : '3.8', images: imageRevision(), settings: settingsKey() })
  const samePreparation = (a, b) => !!(a && b && Object.keys(a).every((k) => a[k] === b[k]))
  function preparationError(root, error) {
    let hint = root && root.querySelector('[data-nf-skeleton-prepare-error]')
    if (!error) { if (hint) hint.remove(); return }
    if (!root) return
    if (!hint) {
      hint = document.createElement('div')
      hint.setAttribute('data-nf-skeleton-prepare-error', '1')
      hint.style.cssText = 'color:#ffb4a8;font-size:12px;line-height:1.6;margin:8px 0;white-space:pre-wrap'
      const run = Array.from(root.querySelectorAll('button')).find(isExportRun)
      if (run) run.before(hint); else root.append(hint)
    }
    const message = '准备工程失败：' + (error.message || String(error)) + '。调整打包设置后重试。'
    if (hint.textContent !== message) hint.textContent = message
  }
  async function syncApp() {
    const revision = workspaceRevision
    const a = await ready()
    if (!a.loaded()) throw new Error('先在「工程管理」里新建或导入工程')
    const mode = packMode()
    const version = wantVersion === 'spine' ? exportVersion() : '3.8'
    // The React workspace uses array skins. Keep 3.7's map skins out of that live project;
    // buildSkeletonSpineExportJson converts the final file after the preview has been read.
    const bridgeVersion = version === '3.7' ? '3.8' : version
    const previousBridgeVersion = appVersion === '3.7' ? '3.8' : appVersion
    const images = imageRevision(), settings = settingsKey()
    if (appJson === a.json() && appMode === mode && previousBridgeVersion === bridgeVersion && appImages === images && appSettings === settings) { appVersion = version; return }
    const cache = window.__NovaFlowSpineImportInlineBridgeCache
    const bridge = window.__NovaFlowSpineImportInlineBridge
    if (!cache || !bridge || typeof bridge.start !== 'function') throw new Error('导入通道不可用')
    const json = a.json()
    const { source } = await a.packForApp({ mode, version: bridgeVersion })
    if (revision !== workspaceRevision) throw new Error('工程已替换，请重新执行导出')
    ownText = source.json.text
    // fill the bridge's own object field by field (the bundle holds on to that object)
    cache.json = source.json; cache.atlas = source.atlas; cache.images = source.images
    let ok
    bridgeImporting = true
    try { ok = await bridge.start() } finally { bridgeImporting = false }
    if (revision !== workspaceRevision) throw new Error('工程已替换，请重新执行导出')
    if (ok === false) throw new Error('工程没能交给导出')
    appJson = json; appMode = mode; appVersion = version
    appImages = images; appSettings = settings; prepareFailure = null
  }

  const exportRoot = (el) => {
    const root = el && el.closest && el.closest('[data-novaflow-export-modal-root="1"]')
    if (!root) return null
    const kind = root.getAttribute('data-novaflow-export-context-kind')
    return !kind || kind === 'skeleton' ? root : null
  }
  /** The dialog's run buttons (导出…), not its tabs. */
  const exportRunLabel = (b) => (b.getAttribute('data-nf-skeleton-label') || b.textContent || '').trim()
  function isExportRun(b) {
    if (!(b instanceof HTMLButtonElement) || !exportRoot(b) || b.closest('[data-nf-skeleton-pack]')) return false
    const label = exportRunLabel(b)
    return /^导出/.test(label) && !/^导出\s*(?:SPINE\s*序列工程|序列动画工程)\s*(?:已开启|未开启)$/i.test(label)
  }
  const isSpineExportRun = (b) => isExportRun(b) && (b.getAttribute('data-novaflow-skeleton-spine-export') === '1' || /Spine\s*工程|^导出动画工程$/i.test(exportRunLabel(b)))
  const inSync = () => !!(api && appJson === api.json() && appMode === packMode() && appVersion === (wantVersion === 'spine' ? exportVersion() : '3.8') && appImages === imageRevision() && appSettings === settingsKey())
  const exportName = (root) => { const i = root && root.querySelector('input[type=text], input:not([type])'); return i ? i.value : '' }
  const setExportName = (root, v) => {
    const i = root && root.querySelector('input[type=text], input:not([type])')
    if (!i || !v || i.value === v) return
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v)
    i.dispatchEvent(new Event('input', { bubbles: true }))
  }

  function onExportClick(e) {
    if (bypass || !window.NovaFlowSkeletonEditor.active()) return
    const b = e.target instanceof Element ? e.target.closest('button') : null
    if (!b || !isExportRun(b)) return
    if (api && api.exportSelectedProjects) {
      if (!isSpineExportRun(b)) return
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation()
      if (nativeProjectExporting) return
      nativeProjectExporting = true
      const label = exportRunLabel(b); b.setAttribute('data-nf-skeleton-label', label); b.setAttribute('data-nf-skeleton-exporting', '1'); b.textContent = '导出中…'; b.disabled = true
      const controller = new AbortController()
      const cancel = document.createElement('button')
      cancel.type = 'button'; cancel.className = 'nf-atlas-button'; cancel.textContent = '取消导出'
      cancel.title = '停止后续导出；已经写出的文件会保留'
      cancel.addEventListener('click', (event) => {
        event.preventDefault(); event.stopPropagation()
        cancel.disabled = true; cancel.textContent = '正在取消…'; controller.abort()
      })
      b.insertAdjacentElement('afterend', cancel)
      api.exportSelectedProjects({ mode: packMode(), version: chosenVersion || undefined, skel: exportSkel(), pageFormat: packPages(), blendJpg: packJpg(), jpgPick: jpgPick(), rawPick: activeRawPick(), strength: packStrength(), signal: controller.signal })
        .catch((error) => {
          if (error?.name === 'AbortError') window.alert('导出已取消，已经写出的文件会保留。')
          else window.alert('导出失败：' + error.message)
        })
        .finally(() => { nativeProjectExporting = false; cancel.remove(); b.removeAttribute('data-nf-skeleton-exporting'); b.textContent = label; b.disabled = false })
      return
    }
    wantVersion = isSpineExportRun(b) ? 'spine' : '3.8'
    if (inSync() && !syncing) return
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation()
    // the app rebuilds its project (and with it this dialog): run the button that is there then
    const label = exportRunLabel(b)
    const name = exportName(exportRoot(b))
    const key = prepareKey()
    prepareFailure = null
    preparationError(exportRoot(b), null)
    b.textContent = '准备工程…'
    // a click while the dialog's own sync still runs waits for it instead of being lost
    const pending = syncing && syncPromise ? syncPromise.catch(() => {}) : Promise.resolve()
    syncing = true
    syncPromise = pending.then(() => syncApp())
    syncPromise.then(() => new Promise((r) => setTimeout(r, 120))).then(() => {
      const root = document.querySelector('[data-novaflow-export-modal-root="1"]')
      const again = root && Array.from(root.querySelectorAll('button')).find((x) => (x.textContent || '').trim() === label || (x.textContent || '').trim() === '准备工程…')
      if (!again) return
      if (again.textContent.trim() !== label) again.textContent = label
      setExportName(root, name)
      bypass = true
      try { again.click() } finally { bypass = false }
    }).catch((error) => {
      prepareFailure = { key, error }
      b.textContent = label
      b.disabled = false
      preparationError(document.querySelector('[data-novaflow-export-modal-root="1"]'), error)
      window.alert('导出前准备工程失败：' + (error && error.message ? error.message : String(error)))
    }).finally(() => { syncing = false })
  }

  /** The dialog opened: hand the editor's project over right away, while a name is typed. */
  function presync() {
    if (!window.NovaFlowSkeletonEditor.active() || !api || !api.loaded()) return
    const root = document.querySelector('[data-novaflow-export-modal-root="1"]')
    if (!root || !exportRoot(root)) return
    if (syncNativeProjectExport(root)) return
    // on the Spine tab the package version is what counts, elsewhere the exact 3.8 data renders
    wantVersion = root.querySelector('[data-nf-skeleton-pack]') ? 'spine' : '3.8'
    // the dialog's run buttons wait until the app holds the project as it will go out
    const ready = inSync() && !syncing
    const key = prepareKey()
    const failed = prepareFailure && samePreparation(prepareFailure.key, key)
    preparationError(root, failed ? prepareFailure.error : null)
    for (const b of root.querySelectorAll('button')) {
      if (!isExportRun(b)) continue
      if (ready || failed) { if (b.hasAttribute('data-nf-skeleton-wait')) { b.removeAttribute('data-nf-skeleton-wait'); b.disabled = false; b.textContent = b.getAttribute('data-nf-skeleton-label') || b.textContent } }
      else if (!b.hasAttribute('data-nf-skeleton-wait')) { b.setAttribute('data-nf-skeleton-wait', '1'); b.setAttribute('data-nf-skeleton-label', b.textContent); b.disabled = true; b.textContent = '准备工程…' }
    }
    if (syncing || ready || failed) return
    const name = exportName(root)
    syncing = true
    syncPromise = syncApp()
    syncPromise.then(() => setExportName(document.querySelector('[data-novaflow-export-modal-root="1"]'), name), (error) => { prepareFailure = { key, error } }).finally(() => { syncing = false })
  }

  /** The Spine tab gets the editor's 打包 choice and the shared 图集打包设置. */
  let packCounts = null
  function packRow() {
    const root = document.querySelector('[data-novaflow-export-modal-root="1"]')
    const scope = root ? exportRoot(root) : null
    if (!scope || !window.NovaFlowSkeletonEditor.active() || !api || !api.loaded()) { window.__NovaFlowSpineExportSkel = false; return }
    syncNativeProjectExport(scope)
    for (const b of scope.querySelectorAll('button')) if (/^Spine$/i.test((b.textContent || '').trim()) || b.hasAttribute('data-nf-animation-project-tab')) {
      b.setAttribute('data-nf-animation-project-tab', '1')
      if (b.textContent !== '动画工程') b.textContent = '动画工程'
    }
    const run = Array.from(scope.querySelectorAll('button')).find(isSpineExportRun)
    if (run) run.setAttribute('data-novaflow-skeleton-spine-export', '1')
    const old = scope.querySelector('[data-nf-skeleton-pack]')
    if (!run) { if (old) old.remove(); return }
    if (old && old.nextElementSibling === run) { if (packCountsJson !== api.json()) countPacks(old); syncPackRow(old); return }
    if (old) old.remove()
    const row = document.createElement('div')
    row.setAttribute('data-nf-skeleton-pack', '1')
    row.className = 'nf-atlas-controls'
    row.style.cssText = 'margin:0 0 10px'
    const label = (t, extra) => `<span style="font-size:12px;color:rgba(255,255,255,.72);margin-right:2px${extra || ''}">${t}</span>`
    row.innerHTML = '<div class="nf-atlas-row" data-nf-skeleton-row="version" style="display:flex;align-items:center;justify-content:flex-start;gap:6px;flex-wrap:wrap;margin-bottom:8px">' + label('版本')
      + api.versions().map((v) => `<button type="button" class="nf-atlas-button" data-version="${v}">${v}</button>`).join('')
      + '</div><div class="nf-atlas-row" data-nf-skeleton-row="format" style="display:flex;align-items:center;justify-content:flex-start;gap:6px;flex-wrap:nowrap;margin-bottom:8px">'
      + label('格式') + '<button type="button" class="nf-atlas-button" data-format="json">JSON</button><button type="button" class="nf-atlas-button" data-format="skel">SKEL</button></div>'
      + '<div class="nf-atlas-row" style="display:flex;align-items:center;justify-content:flex-start;gap:6px;flex-wrap:wrap">' + label('图集')
      + '<button type="button" class="nf-atlas-button" data-pages="png">PNG</button><button type="button" class="nf-atlas-button" data-pages="webp">WEBP</button>'
      + '<button type="button" class="nf-atlas-button" data-settings="1" style="margin-left:auto">打包设置…</button></div>'
      + '<div class="nf-atlas-row" data-nf-skeleton-row="strength" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;flex-wrap:nowrap;margin-top:8px">'
      + label('压缩强度', ';flex:0 0 auto') + '<input type="range" min="0" max="100" step="10" data-strength="1" aria-label="压缩强度" style="flex:1 1 auto;min-width:0">'
      + '<span data-strength-value style="flex:0 0 28px;text-align:right;font-size:12px;color:rgba(255,255,255,.72)"></span></div>'
      + '<div class="nf-atlas-row" data-nf-skeleton-row="jpg" style="display:flex;align-items:center;justify-content:flex-start;gap:6px;flex-wrap:wrap;margin-top:8px">'
      + '<label class="nf-atlas-check" style="margin:0 6px 0 0"><input type="checkbox" data-jpg="1">叠加图黑底 JPG</label>'
      + '<button type="button" class="nf-atlas-button" data-jpg-pick="1">添加指定图…</button></div>'
      + '<div class="nf-atlas-row" data-nf-skeleton-row="raw" style="display:flex;align-items:center;justify-content:flex-start;gap:6px;flex-wrap:wrap;margin-top:8px">'
      + '<label class="nf-atlas-check" style="margin:0 6px 0 0"><input type="checkbox" data-raw="1">单独图集</label>'
      + '<button type="button" class="nf-atlas-button" data-raw-pick="1">添加指定图…</button></div><p class="nf-atlas-hint" data-pack-hint style="margin:6px 0 0"></p>'
    row.querySelectorAll('[data-version]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); setExportVersion(b.getAttribute('data-version')); syncPackRow(row) }))
    row.querySelectorAll('[data-format]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); setPackSkel(b.getAttribute('data-format') === 'skel'); syncPackRow(row) }))
    row.querySelectorAll('[data-pages]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); setPackPages(b.getAttribute('data-pages')); syncPackRow(row) }))
    const strengthInput = row.querySelector('[data-strength]')
    strengthInput.addEventListener('input', () => { setPackOption('strength', Math.max(0, Math.min(100, Math.round(Number(strengthInput.value) / 10) * 10))); syncPackRow(row) })
    row.querySelector('[data-jpg]').addEventListener('change', (e) => { setPackOption('jpg', !!e.target.checked); countPacks(row); syncPackRow(row) })
    row.querySelector('[data-jpg-pick]').addEventListener('click', (e) => { e.preventDefault(); openJpgPick(row) })
    row.querySelector('[data-raw]').addEventListener('change', (e) => { setPackOption('raw', !!e.target.checked); countPacks(row); syncPackRow(row) })
    row.querySelector('[data-raw-pick]').addEventListener('click', (e) => { e.preventDefault(); openJpgPick(row, 'raw') })
    // the app's own version picker is pinned to the project's version (it never converted); ours does
    const sel = Array.from(scope.querySelectorAll('select')).find((x) => Array.from(x.options).some((o) => o.value === '3.8'))
    if (sel) {
      // the select, its label right before it and the app's hint under it (the dialog's other rows stay)
      const hide = [sel, sel.previousElementSibling && sel.previousElementSibling.tagName === 'LABEL' ? sel.previousElementSibling : null, sel.parentElement && sel.parentElement.querySelector('p[data-novaflow-native-export-version]')]
      for (const el of hide) if (el && !el.hasAttribute('data-nf-skeleton-hidden')) { el.setAttribute('data-nf-skeleton-hidden', '1'); el.style.setProperty('display', 'none', 'important') }
    }
    row.querySelector('[data-settings]').addEventListener('click', (e) => { e.preventDefault(); openAtlasSettings() })
    run.parentNode.insertBefore(row, run)
    syncPackRow(row)
    countPacks(row)
  }
  // the 打包 line's numbers, for the projects as they are now (a project swapped while the dialog is open counts again)
  let packCountsJson = null
  function countPacks(row) {
    const json = packCountsJson = api.json()
    api.packCounts({ blendJpg: packJpg(), jpgPick: jpgPick(), rawPick: activeRawPick() }).then((c) => { if (packCountsJson !== json) return; packCounts = c; syncPackRow(row) }, () => {})
  }
  function syncPackRow(row) {
    const own = api.ownVersion(), ver = exportVersion()
    row.querySelectorAll('[data-version]').forEach((b) => b.classList.toggle('primary', b.getAttribute('data-version') === ver))
    const skel = exportSkel()
    window.__NovaFlowSpineExportSkel = skel
    row.querySelectorAll('[data-format]').forEach((b) => b.classList.toggle('primary', (b.getAttribute('data-format') === 'skel') === skel))
    const fmt = skel ? 'SKEL' : 'JSON'
    // the run button says what goes out, right away (the runtime relabels it the same way on its next pass)
    const scope = row.closest('[data-novaflow-export-modal-root="1"]')
    // The custom picker owns the version hint, including after the app adds its hint later.
    if (scope) for (const hint of scope.querySelectorAll('[data-novaflow-native-export-version]')) hint.style.setProperty('display', 'none', 'important')
    const run = scope && Array.from(scope.querySelectorAll('button')).find(isSpineExportRun)
    if (run) {
      const wanted = '导出动画工程'
      if (run.hasAttribute('data-nf-skeleton-wait')) { if (run.getAttribute('data-nf-skeleton-label') !== wanted) run.setAttribute('data-nf-skeleton-label', wanted) }
      else if (!nativeProjectExporting && run.textContent !== wanted) run.textContent = wanted
    }
    const pages = packPages()
    row.querySelectorAll('[data-pages]').forEach((b) => b.classList.toggle('primary', b.getAttribute('data-pages') === pages))
    const strength = packStrength(), strengthBox = row.querySelector('[data-strength]'), strengthValue = row.querySelector('[data-strength-value]')
    if (strengthBox) {
      if (Number(strengthBox.value) !== strength && document.activeElement !== strengthBox) strengthBox.value = String(strength)
      strengthBox.style.setProperty('--nf-range-pct', strength + '%')
      strengthBox.title = pages === 'webp' ? '同 SPINE 图集转换：只减少 WEBP 透明度的层次，颜色保持原档' : '同 PNG 压缩 → Spine 图集：50 以下无损，60 起转调色板 PNG'
    }
    if (strengthValue && strengthValue.textContent !== String(strength)) strengthValue.textContent = String(strength)
    const jpgOn = packJpg(), jpgBox = row.querySelector('[data-jpg]'), pickBtn = row.querySelector('[data-jpg-pick]')
    if (jpgBox && jpgBox.checked !== jpgOn) jpgBox.checked = jpgOn
    if (pickBtn) {
      const picked = Object.values(jpgPick()).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0)
      const text = '添加指定图…' + (picked ? `（${picked}）` : '')
      if (pickBtn.textContent !== text) pickBtn.textContent = text
      pickBtn.disabled = !jpgOn
      pickBtn.style.opacity = jpgOn ? '' : '0.45'
    }
    const rawOn = packRaw(), rawBox = row.querySelector('[data-raw]'), rawBtn = row.querySelector('[data-raw-pick]')
    if (rawBox && rawBox.checked !== rawOn) rawBox.checked = rawOn
    if (rawBtn) {
      const picked = Object.values(rawPick()).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0)
      const text = '添加指定图…' + (picked ? `（${picked}）` : '')
      if (rawBtn.textContent !== text) rawBtn.textContent = text
      rawBtn.disabled = !rawOn
      rawBtn.style.opacity = rawOn ? '' : '0.45'
    }
    const rawN = rawOn && packCounts ? packCounts.raw || 0 : 0
    const hint = row.querySelector('[data-pack-hint]')
    const target = ver
    const count = api.projectExportInfo ? api.projectExportInfo().filter((p) => p.exported).length : 1
    const t = `分别导出勾选的 ${count} 个工程，文件名和图集名使用工程名；` + (chosenVersion ? `目标版本 ${target}` : '各工程保留原版本') + `，${fmt}＋atlas＋图集，只打包附件用到的图片。`
      + (rawN ? `指定的 ${rawN} 张图放进单独图集，原尺寸不压缩，存${pages === 'webp' ? '无损 WEBP' : ' PNG'}；` : '')
      + (!jpgOn ? `${packCounts ? Math.max(0, packCounts.atts - rawN) + ' 张图' : '图片'}全部` : packCounts && packCounts.jpg ? `${Object.keys(jpgPick()).length ? '叠加插槽和指定的' : '叠加插槽的'} ${packCounts.jpg} 张图单独成页存黑底 JPG，其余 ${Math.max(0, packCounts.atts - packCounts.jpg - rawN)} 张` : packCounts ? `没有叠加插槽，${Math.max(0, packCounts.atts - rawN)} 张图` : '叠加插槽的图单独成页存黑底 JPG，其余')
      + (pages === 'webp' ? `存 WEBP（同 SPINE 图集转换，压缩强度 ${strength}，预乘、无白边）。` : strength >= 60 ? `存 PNG（同 PNG 压缩，压缩强度 ${strength}，调色板）。` : '存 PNG（无损）。')
    if (hint.textContent !== t) hint.textContent = t
  }

  /**
   * 添加指定图: pictures that are not 叠加 but can go on the black JPG pages too (a square, fully opaque
   * background). Lives inside the 打包 row like 打包设置, the same dialog look.
   */
  function openJpgPick(row, kind = 'jpg') {
    // kind 'raw' = 单独图集: any picture (叠加 ones too - the picked ones leave the JPG pages), kept full size and lossless
    const raw = kind === 'raw', readPick = raw ? rawPick : jpgPick, pickKey = raw ? 'rawPick' : 'jpgPick'
    if (document.querySelector('.nf-atlas-overlay[data-nf-skeleton-jpg-pick]')) return
    const overlay = document.createElement('div')
    overlay.className = 'nf-atlas-overlay'
    overlay.setAttribute('data-novaflow-runtime-ignore', '1')
    overlay.setAttribute('data-nf-skeleton-jpg-pick', '1')
    overlay.style.zIndex = '2147483646'
    overlay.style.fontSize = '12px'
    overlay.style.color = '#ddd'
    const close = () => overlay.remove()
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close() })
    const dialog = document.createElement('div')
    dialog.className = 'nf-atlas-dialog'
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-label', '添加指定图')
    dialog.innerHTML = (raw
      ? '<h3>放进单独图集的图</h3><p class="nf-atlas-hint" style="margin:0 0 10px">这些图单独成页，不缩放、不压缩：图集选 PNG 时存 PNG，选 WEBP 时存无损 WEBP。适合压缩后出问题的图，其余图照常压缩。</p>'
      : '<h3>添加到黑底 JPG 的图</h3><p class="nf-atlas-hint" style="margin:0 0 10px">适合方形、整张不透明的图（如背景）。图里透明的部分会变成黑色。叠加插槽的图已自动加入。</p>')
      + '<div data-list style="max-height:46vh;overflow:auto">正在读取图片…</div>'
      + '<div class="nf-atlas-actions">' + (raw ? '' : '<button type="button" class="nf-atlas-button" data-a="opaque">只选不透明的</button>') + '<button type="button" class="nf-atlas-button" data-a="cancel"' + (raw ? ' style="margin-right:0"' : '') + '>取消</button><button type="button" class="nf-atlas-button primary" data-a="save">保存</button></div>'
    overlay.appendChild(dialog)
    const holder = document.querySelector('[data-novaflow-export-modal-root="1"] [data-nf-skeleton-pack]') || document.body
    holder.appendChild(overlay)
    const picked = readPick()
    let groups = []
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    const fill = () => {
      const list = dialog.querySelector('[data-list]')
      list.innerHTML = groups.map((g, gi) => {
        const rows = raw ? g.pictures : g.pictures.filter((p) => !p.additive)
        const sel = new Set(picked[g.project] || [])
        return (groups.length > 1 ? `<div style="color:rgba(255,255,255,.72);margin:6px 0 2px">${esc(g.project)}</div>` : '')
          + (rows.length ? rows.map((p) => `<label class="nf-atlas-check" style="margin:4px 0"><input type="checkbox" data-g="${gi}" data-n="${esc(p.name)}"${sel.has(p.name) ? ' checked' : ''}>${esc(p.name)}${raw ? (p.additive ? '<span style="color:rgba(255,255,255,.5);margin-left:6px">叠加</span>' : '') : p.opaque ? '<span style="color:#7ce8b5;margin-left:6px">不透明</span>' : ''}</label>`).join('')
            : `<p class="nf-atlas-hint" style="margin:4px 0">${raw ? '这个工程没有图片。' : '这个工程的图都已是叠加图。'}</p>`)
      }).join('') || '<p class="nf-atlas-hint">没有勾选导出的工程。</p>'
    }
    dialog.querySelector('[data-a="cancel"]').onclick = close
    if (!raw) dialog.querySelector('[data-a="opaque"]').onclick = () => {
      for (const g of groups) picked[g.project] = g.pictures.filter((p) => !p.additive && p.opaque).map((p) => p.name)
      fill()
    }
    dialog.querySelector('[data-a="save"]').onclick = () => {
      const next = {}
      for (const g of groups) next[g.project] = []
      dialog.querySelectorAll('[data-list] input[data-g]').forEach((inp) => { if (inp.checked) next[groups[Number(inp.getAttribute('data-g'))].project].push(inp.getAttribute('data-n')) })
      const all = { ...readPick(), ...next }
      for (const k of Object.keys(all)) if (!all[k] || !all[k].length) delete all[k]
      setPackOption(pickKey, all)
      close()
      countPacks(row)
      syncPackRow(row)
    }
    api.jpgCandidates().then((g) => { groups = g; if (overlay.isConnected) fill() }, (error) => {
      const list = dialog.querySelector('[data-list]')
      if (list) list.textContent = '读取图片失败：' + (error && error.message ? error.message : String(error))
    })
  }

  /** 图集打包设置: the same fields and the same saved values as the other exports. */
  function openAtlasSettings() {
    const A = window.NovaFlowSequenceAtlas
    if (!A) return
    if (document.querySelector('.nf-atlas-overlay[data-nf-skeleton-settings]')) return
    let d
    try { d = A.normalizeSettings(JSON.parse(localStorage.getItem(ATLAS_KEY) || '{}')) } catch { d = { ...A.defaults } }
    const overlay = document.createElement('div')
    overlay.className = 'nf-atlas-overlay'
    overlay.setAttribute('data-novaflow-runtime-ignore', '1')
    overlay.setAttribute('data-nf-skeleton-settings', '1')
    // above the app's export dialog (its root sits at 2147483640)
    overlay.style.zIndex = '2147483646'
    // the 打包 row's text (12px, #ddd) also when it has to go on <body> (which is 16px)
    overlay.style.fontSize = '12px'
    overlay.style.color = '#ddd'
    const close = () => overlay.remove()
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close() })
    const dialog = document.createElement('div')
    dialog.className = 'nf-atlas-dialog'
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-label', '图集打包设置')
    const fill = () => {
      const size = (k, label) => `<label class="nf-atlas-field">${label}<select data-k="${k}">${[1024, 2048, 4096].map((v) => `<option value="${v}"${Number(d[k]) === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>`
      const num = (k, label, min, max) => `<label class="nf-atlas-field">${label}<input type="number" data-k="${k}" min="${min}" max="${max}" value="${d[k]}"></label>`
      const tog = (k, label) => `<label class="nf-atlas-check"><input type="checkbox" data-k="${k}"${d[k] ? ' checked' : ''}>${label}</label>`
      dialog.innerHTML = '<h3>图集打包设置</h3><div class="nf-atlas-grid">' + size('maxWidth', '最大宽度') + size('maxHeight', '最大高度')
        + num('paddingX', '横向间距（px）', 0, 32) + num('paddingY', '纵向间距（px）', 0, 32) + num('alphaThreshold', 'Alpha 阈值', 0, 254) + num('scale', '缩放（%）', 10, 100) + '</div>'
        + tog('trim', '去除透明空白') + tog('premultiplyAlpha', '预乘 Alpha（PMA）')
        + '<p class="nf-atlas-hint">缩放只缩小图集像素，骨架里的尺寸不变；超出容量自动分为多张图集。PMA 需与目标运行时的混合设置一致。</p>'
        + '<div class="nf-atlas-actions"><button type="button" class="nf-atlas-button" data-a="reset">恢复默认</button><button type="button" class="nf-atlas-button" data-a="cancel">取消</button><button type="button" class="nf-atlas-button primary" data-a="save">保存</button></div>'
      dialog.querySelectorAll('[data-k]').forEach((inp) => inp.addEventListener('change', () => {
        const k = inp.getAttribute('data-k')
        d[k] = inp.type === 'checkbox' ? inp.checked : Number(inp.value)
      }))
      dialog.querySelector('[data-a="reset"]').onclick = () => { d = { ...A.defaults }; fill() }
      dialog.querySelector('[data-a="cancel"]').onclick = close
      dialog.querySelector('[data-a="save"]').onclick = () => {
        try { localStorage.setItem(ATLAS_KEY, JSON.stringify(A.normalizeSettings({ ...d, dedupe: true }))) } catch { window.alert('无法保存设置，请检查浏览器存储权限'); return }
        appJson = null
        close()
      }
    }
    fill()
    overlay.appendChild(dialog)
    // inside the export dialog's 打包 row, like the other sections' copy: same text and field look
    // (user 2026-10-16: 文字怎么那么大，和其他版块的规格完全不一致)
    const holder = document.querySelector('[data-novaflow-export-modal-root="1"] [data-nf-skeleton-pack]') || document.body
    holder.appendChild(overlay)
  }

  // ---------------------------------------------------------------- keyboard
  //
  // The editor's shortcuts (Space, A / D, the tools, Ctrl+Z…) work wherever the focus is: a key
  // pressed with the focus on the app's own panels is handed to the editor, unless something is
  // being typed into (a text box, a select, an editable).
  const TYPING = 'input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=color]),textarea,select,[contenteditable=""],[contenteditable="true"]'
  function forwardKey(e) {
    if (!api || !window.NovaFlowSkeletonEditor.active()) return
    const t = e.composedPath()[0]
    if (t instanceof Element && t.closest(TYPING)) return
    if (t === frame) return
    const handled = api.key(e.type, { key: e.key, code: e.code, keyCode: e.keyCode, which: e.which, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, repeat: e.repeat })
    // Ctrl+A is the editor's (the branch pick); the page's select-all never runs here
    const selectAll = (e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === 'a'
    if (handled || selectAll) { e.preventDefault(); e.stopImmediatePropagation() }
  }

  // ---------------------------------------------------------------- lifecycle

  window.NovaFlowSkeletonEditor = {
    enabled,
    active: () => !!(frame && frame.style.display === 'block' && api),
    attach,
    // For the panel's buttons: an editor page that never came up (a script that failed to load) ends in a
    // message after 30 s instead of leaving 导入工程 at 打开 Foart 工程… with every button greyed (2026-11-24).
    ready: () => (api ? Promise.resolve(api) : new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('骨骼动画编辑器没有加载出来，请刷新页面后重试')), 30000)
      waiting.push((value) => { clearTimeout(timer); resolve(value) })
    })),
    call,
    api: () => api,
    syncExportDialog: (root) => { if (window.NovaFlowSkeletonEditor.active() && exportRoot(root)) syncNativeProjectExport(root) },
    prepareImport: (operation) => { pendingImportOperation = operation; pendingImportDirectory = operation && operation !== 'refresh' ? window.__NovaFlowLastProjectDirectory || null : null },
    applyRibbonAnimation,
    applyCalculationAnimation: (name, animation, reason) => {
      if (!applyRibbonAnimation(name, animation, reason, '写入动画')) return false
      return reason === 'write' ? api.json().animations[name] : true
    },
    exportVersion,
    convertExportVersion: (json, version) => {
      const converter = frame && frame.contentWindow && frame.contentWindow.NovaFlowSpineVersion
      if (!converter) throw new Error('工程版本转换器尚未加载，请刷新后重试')
      return converter.fromSpine38(json, version)
    },
    setPanel: (kind, open) => { ready().then((a) => a.setPanel(kind, open)) },
    /** 动画工具 → 粒子特效（扩展弹框） */
    openParticle: () => { ready().then((a) => { if (a.openParticlePanel) a.openParticlePanel() }) },
    /** 切到别的功能：粒子面板自动关 */
    closeParticle: () => { try { if (api && api.closeParticlePanel) api.closeParticlePanel() } catch { /* the editor is gone */ } },
    beforeMotion,
    reserveForMotion,
    timeline: () => (anchor && anchor.isConnected ? anchor : null),
    time: () => (api ? api.time() : 0),
    seek: (sec) => { if (api) api.setTime(sec) },
    openExport: () => { if (api && api.loaded()) { api.openExport(); return true } return false },
    _debug: () => ({ syncing, appVersion, appMode, wantVersion, chosenVersion, inSync: inSync(), own: api && api.loaded() ? api.ownVersion() : null, motionOpen, bone: api && api.selectedBone(), ws: !!workspaceProps(), ctxBone: (projectProps() || {}).selectedBoneName }),
    _pushSelection: () => pushSelection(),
    /** A message in the editor's toast (the tools say what they wrote). */
    toast: (msg, kind) => { try { if (api && api.toast) api.toast(msg, kind) } catch { /* the editor is gone */ } },
    /** The tools' box just became visible: the timeline folds to its row in this same frame. */
    timelineCompactNow: () => { try { if (motionOpen && api && api.applyTimelineCompact) api.applyTimelineCompact() } catch { /* the editor is gone */ } },
  }

  // registered before the app's own export handlers (this file loads ahead of the brand runtime)
  window.addEventListener('click', onExportClick, true)
  window.addEventListener('keydown', forwardKey, true)
  window.addEventListener('keyup', forwardKey, true)
  window.addEventListener('resize', () => { if (frame && frame.style.display === 'block') tick() })
  // 导出窗口切标签：Spine 那一行在窗口内容变化的同一个微任务里补 / 撤（2026-10-16 用户：Spine 和另外两个切换时弹框会闪，
  // 会出现一个特别长的——150ms 定时器晚一帧：切到 Spine 先闪原来的版本下拉，切走时两套叠在一起）。
  // 自己补行引起的变化用 takeRecords 丢掉，不会自己触发自己
  let packObserved = null, packing = false
  const packObserver = new MutationObserver(() => {
    if (packing) return
    packing = true
    try { packRow() } catch { /* the dialog is changing */ } finally { packObserver.takeRecords(); packing = false }
  })
  const watchExportDialog = () => {
    const dialogRoot = document.querySelector('[data-novaflow-export-modal-root="1"]')
    if (dialogRoot === packObserved) return
    packObserver.disconnect()
    packObserved = dialogRoot
    if (dialogRoot) packObserver.observe(dialogRoot, { childList: true, subtree: true })
  }
  setInterval(() => { tick(); try { watchExportDialog(); packRow(); presync() } catch { /* the dialog is changing */ } }, 150)
  // the section mounting or leaving: cover / uncover in the same task, before the page paints
  const root = document.getElementById('root') || document.body
  // Entering or leaving 动画 is handled in the mutation's own microtask, before the page paints:
  // the app's own 动画 page (its toolbar, 未导入工程 tree, playbar) showed for a frame while the
  // tick waited for the next animation frame (user 2026-10-12: 切入动画会先闪一下). Other DOM
  // changes still queue one tick per frame (a tick per mutation batch ran many times a frame).
  let tickQueued = false
  const onMutations = () => {
    const inAnimation = document.body.classList.contains('novaflow-primary-target-animation')
    const shown = !!(frame && frame.style.display === 'block')
    const wsGone = shown && !!workspace && !workspace.isConnected
    if (inAnimation !== shown || wsGone) { try { tick() } catch { /* mid-change */ } return }
    if (tickQueued) return
    tickQueued = true
    requestAnimationFrame(() => { tickQueued = false; try { tick() } catch { /* mid-change */ } })
  }
  new MutationObserver(onMutations).observe(root, { childList: true, subtree: true })
  new MutationObserver(onMutations).observe(document.body, { attributes: true, attributeFilter: ['class'] })
  // the editor page is loaded ahead (hidden) once the app is idle: the first visit to 动画 then
  // shows a ready editor instead of an empty frame that fills in a moment later
  const preload = () => { try { ensureFrame() } catch { /* the page is going away */ } }
  if (typeof requestIdleCallback === 'function') requestIdleCallback(preload, { timeout: 4000 })
  else setTimeout(preload, 1500)
  tick()
})()
