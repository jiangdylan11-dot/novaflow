'use strict'

// NovaFlow AI Effect UI shell.
// The AIFX generation pipeline (sprite-sheet style transfer, material transfer, temporal conform, export)
// was retired on 2026-09-16 together with its ComfyUI models and nodes. This file keeps only the
// "AI特效" entry takeover and the left-panel skeleton so the surface stays in place until the module is rebuilt.
;(() => {

  const APP_ID = 'novaflow-aifx-mvp'
  const STYLE_ID = 'novaflow-aifx-mvp-style'
  const PIPELINE_ID = 'AIFX_UI_SHELL'
  const RUNTIME_SOURCE = 'particle-editor/aifx-repaint-runtime.js'
  const HOST_LEFT_EDGE = 'rgba(154, 159, 165, 0.05)'
  const HOST_ENTRY_STACK_Z = 2147483605
  const AIFX_SHELL_STACK_Z = 2147483610
  // The library modal sits above the topbar (2147483620) and the 仓库/导出 rail
  // cells (2147483628) so its mask really does cover everything, and below the
  // host's export dialog (2147483640) so that still opens over it. The shell
  // itself cannot reach this far - it is pinned below the topbar - so the modal
  // is moved to the body once the panel is wired.
  const AIFX_LIBRARY_STACK_Z = 2147483632
  const HOST_LEFT_FRAME_LEFT = 100
  const HOST_LEFT_FRAME_WIDTH = 334
  const HOST_LEFT_CONTENT_INSET = 11
  const HOST_LEFT_PANEL_WIDTH = 302
  const AIFX_SECTION_GAP = 8
  const AIFX_LEFT_PANEL_ACCORDION = window.NovaFlowLeftPanelAccordion || null
  const AIFX_LEFT_PANEL_TOKENS = AIFX_LEFT_PANEL_ACCORDION?.TOKENS || Object.freeze({
    panelGap: '5px',
    radius: '8px',
    headerHeight: '36px',
    headerPadding: '0 12px',
    headerBackground: '#2f2f2f',
    headerFontSize: '13px',
    headerFontWeight: '400',
    headerGap: '8px',
    bodyPadding: '6px 12px 8px',
    bodyGap: '6px',
  })
  const AIFX_ACCENT = '#1EA672'
  const AIFX_SLIDER_ACCENT = '#20c997'
  const AIFX_SURFACE_BASE = '#181818'
  const AIFX_SURFACE_ELEVATED = '#333333'
  const AIFX_SURFACE_MUTED = '#1b1b1b'
  const AIFX_OVERLAY_SURFACE = 'rgba(12, 12, 12, 0.84)'

  const IDLE_STATUS = '等待素材'
  const IDLE_DETAIL = '在右侧「上传资源」放入一张图或一段黑底特效动画，再用一句话说要什么特效。'
  const PREVIEW_FPS = 16
  const RESTYLE = () => window.NovaFlowAifxRestyleWorkflow || null
  const CLIENT = () => window.NovaFlowAifxRestyleClient || null
  // As many look references as the workflow takes (aifx-restyle.workflow.js MAX_REFERENCE_IMAGES).
  // 风格库 picks and uploads are one list (Dylan, 2026-11-05: 风格库应该能多样添加); four in all,
  // the most parts a source is split into.
  const MAX_MATERIALS = 4

  const UI_TRACE_FILE = 'particle-editor-desktop/dist/win-unpacked/resources/app/renderer/aifx-repaint-runtime.js'
  const UI_TRACE_SEEN = new Set()
  const uiTraceTime = () => {
    try { return performance.now() } catch { return Date.now() }
  }
  const uiTraceCurrent = (component, detail = {}) => {
    const key = `current:${component}:${detail.phase || ''}`
    if (UI_TRACE_SEEN.has(key)) return
    UI_TRACE_SEEN.add(key)
    const payload = { file: UI_TRACE_FILE, component, time: uiTraceTime(), ...detail }
    if (window.NovaFlowUiTrace?.markCurrent) return window.NovaFlowUiTrace.markCurrent(UI_TRACE_FILE, component, detail)
    console.warn('[UI_TRACE][CURRENT_RENDERED]', payload)
  }

  const state = {
    mounted: false,
    refs: {},
    shellInset: {
      top: 58,
      shellLeft: HOST_LEFT_FRAME_LEFT,
      shellWidth: HOST_LEFT_FRAME_WIDTH,
      shellRight: HOST_LEFT_FRAME_LEFT + HOST_LEFT_FRAME_WIDTH,
      sideOffset: 142,
    },
    // Nothing to compare before a run, so the canvas shows the material; once
    // a result exists the pair is what the artist wants to see. There is no
    // switch for this any more (2026-09-20: 生成后默认对比，没生成前默认模板).
    previewMode: 'template',
    status: IDLE_STATUS,
    detail: IDLE_DETAIL,
    isGenerating: false,
    // The uploaded clip: its object URL for playback, the runtime-side name the
    // workflow refers to, and the decoded frames the preview scrubs through.
    source: null,
    // 素材是一张图（图标）时：{ blob, fileName, objectUrl, image, w, h, rgba, choice, pick, builtKey }；模板由面板自己生成
    icon: null,
    sourceFrames: [],
    // The look references, in the order they came in (up to MAX_MATERIALS with the 风格库 picks). H3 reads material,
    // colour and surface off them, which is why the slot is wired rather than decorative; several
    // are blended into one material.
    references: [],
    // The 风格库 picks, in the order they were picked. Nothing is picked until the artist picks
    // it, and 生成 waits for a style or a reference image.
    presets: [],
    libraryKind: '',
    strength: null,
    supplement: '',
    lockedSeed: null,
    shapeArchetype: '',
    shapeAuto: '',
    lifecycle: '',
    lifecycleAuto: '',
    // Templates the artist saved (their clip travels as base64 in userData,
    // the same channel the particle 模板库 uses). 2026-10-15: the 20 built-ins
    // are gone (AI-made, the artist found them ugly); 模板制作 makes new ones,
    // and a template made there keeps its project so 编辑 reopens it.
    userTemplateId: '',
    userTemplates: [],
    templateStoreLoaded: false,
    // What 模板制作 said about the shape it drew (plain words for the AI);
    // wins over the archetype's generic wording until the artist picks a shape.
    customShape: null,
    result: null,
    resultFrames: [],
    // One roll is not representative: the same recipe with a different seed can
    // land anywhere from a clean crescent to a shapeless drip. A run produces a
    // few and the artist picks.
    candidateCount: 2,
    // 前后穿插：'low' = 特效经过主体下半身的那段盖在主体前面；'none' = 特效全在主体身后
    // 特效范围：主体占特效画面的几分之几（0.6 = 标准）。越小四周留给特效的空间越大；超出画面的才会被切
    reach: 0.6,
    candidates: [],
    selectedCandidate: 0,
    playhead: 0,
    playing: false,
    playTimer: 0,
    abort: null,
    hostScrollSnapshots: [],
    hostScrollFreezeEpoch: 0,
    hostScrollFreezeRafId: 0,
    hostScrollFreezeTimerId: 0,
    sectionOpen: {},
    // 资源列表：放进来的素材（图 / 特效动画）和它们各自生成出来的特效层；boardView = 画板看法
    resources: [],
    activeResource: '',
    boardView: 'overlay',
    // 三种做法：picture 图片加特效 / video 视频加特效 / restyle 特效换风格。放进素材会自动跳到对应的那种
    mode: 'picture',
    // 画板缩放：zoom 1 = 自动适配（整幅放进画板）；panX / panY 是放大后拖开的距离（CSS 像素）
    boardZoom: 1,
    boardPanX: 0,
    boardPanY: 0,
    boardFit: 0,
    // 素材是一段动作视频（不是黑底特效）时：{ offset } = 特效层相对原视频挪了几帧（正数 = 延后）
    motion: null,
  }

  window.__NOVA_AIFX_RUNTIME_SCOPE = {
    pipeline: PIPELINE_ID,
    source: RUNTIME_SOURCE,
    usesComfy: true,
    ownsOnly: 'AI特效',
  }

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
  const lerp = (a, b, t) => a + (b - a) * t
  const normalize = (value) => String(value || '').replace(/\s+/g, '').trim()
  const isAiEffectLabel = (value) => normalize(value) === 'AI特效'
  const isParticleEffectLabel = (value) => normalize(value) === '粒子特效'
  const isTopMenuLabel = (value) => {
    const text = normalize(value)
    return text === '文件' || text === '帮助'
  }
  const pad = (value, length = 4) => String(value).padStart(length, '0')

  const getActionElement = (target) => {
    if (!(target instanceof Element)) return null
    return target.closest('button,[role="button"],[tabindex]')
  }

  const findButtonsByText = (predicate) =>
    Array.from(document.querySelectorAll('button,[role="button"],[tabindex]')).filter((element) =>
      predicate(String(element.textContent || '')),
    )

  const restoreHostScroll = () => {
    for (const snapshot of state.hostScrollSnapshots) {
      if (!(snapshot.element instanceof HTMLElement)) continue
      snapshot.element.scrollTop = snapshot.scrollTop
      snapshot.element.scrollLeft = snapshot.scrollLeft
      snapshot.element.style.cssText = snapshot.cssText
    }
    state.hostScrollSnapshots = []
  }

  const cancelScheduledHostScrollFreeze = () => {
    state.hostScrollFreezeEpoch += 1
    if (state.hostScrollFreezeRafId) window.cancelAnimationFrame(state.hostScrollFreezeRafId)
    if (state.hostScrollFreezeTimerId) window.clearTimeout(state.hostScrollFreezeTimerId)
    state.hostScrollFreezeRafId = 0
    state.hostScrollFreezeTimerId = 0
  }

  const isHostScrollFreezeActive = (root, epoch) =>
    epoch === state.hostScrollFreezeEpoch &&
    root instanceof HTMLElement &&
    root === state.refs.root &&
    root.isConnected &&
    root.classList.contains('is-open') &&
    document.body instanceof HTMLElement &&
    document.body.classList.contains('novaflow-aifx-open')

  const scheduleHostScrollFreeze = (root) => {
    const epoch = state.hostScrollFreezeEpoch
    state.hostScrollFreezeRafId = window.requestAnimationFrame(() => {
      if (epoch !== state.hostScrollFreezeEpoch) return
      state.hostScrollFreezeRafId = 0
      if (!isHostScrollFreezeActive(root, epoch)) return
      freezeHostLeftScroll()
    })
    state.hostScrollFreezeTimerId = window.setTimeout(() => {
      if (epoch !== state.hostScrollFreezeEpoch) return
      state.hostScrollFreezeTimerId = 0
      if (!isHostScrollFreezeActive(root, epoch)) return
      freezeHostLeftScroll()
    }, 120)
  }

  const freezeHostLeftScroll = () => {
    restoreHostScroll()
    const nodes = [document.documentElement, document.body, ...Array.from(document.querySelectorAll('body *'))].filter((element) => {
      if (!(element instanceof HTMLElement)) return false
      if (element.id === APP_ID || element.closest(`#${APP_ID}`)) return false
      // The version divider extends beyond its button; it is not a scroll container.
      if (element.matches('.nf-brand-version')) return false
      return element.scrollHeight > element.clientHeight + 2 || element.scrollWidth > element.clientWidth + 2
    })
    nodes.forEach((element) => {
      state.hostScrollSnapshots.push({
        element,
        scrollTop: element.scrollTop,
        scrollLeft: element.scrollLeft,
        cssText: element.style.cssText || '',
      })
      element.scrollTop = 0
      element.scrollLeft = 0
      element.style.setProperty('overflow', 'hidden', 'important')
      element.style.setProperty('overflow-x', 'hidden', 'important')
      element.style.setProperty('overflow-y', 'hidden', 'important')
      element.style.setProperty('overscroll-behavior', 'contain', 'important')
    })
  }

  const PRIMARY_SIDEBAR_LABELS = ['特效', '动画', '美工', '工具']

  const isPrimarySidebarAction = (action) => {
    if (!(action instanceof HTMLElement) || !PRIMARY_SIDEBAR_LABELS.includes(normalize(action.textContent))) return false
    const rect = action.getBoundingClientRect()
    return rect.left < 110 && rect.top > 40 && rect.width > 0
  }

  const activePrimaryLabel = () => {
    const pressed = Array.from(document.querySelectorAll('button[aria-pressed="true"]')).find((node) =>
      PRIMARY_SIDEBAR_LABELS.includes(normalize(node.textContent)) && node.getBoundingClientRect().left < 110,
    )
    return pressed ? normalize(pressed.textContent) : ''
  }

  const LEAVING_CLASS = 'novaflow-aifx-leaving'
  let primaryLeaveWatch = null

  // The brand runtime pins the shell's left edge, column split and side widths through
  // body.novaflow-aifx-open; copy the computed values inline before that class goes away so the shell
  // does not move during the leaving state.
  const LEAVE_FROZEN_BOX_PROPS = ['width', 'min-width', 'max-width']
  const freezeShellGeometryForLeave = () => {
    const root = state.refs.root
    if (!(root instanceof HTMLElement)) return
    const rootStyle = getComputedStyle(root)
    root.style.setProperty('left', rootStyle.left, 'important')
    root.style.setProperty('grid-template-columns', rootStyle.gridTemplateColumns, 'important')
    const side = root.querySelector('.aifx-side')
    if (!(side instanceof HTMLElement)) return
    const sideWidth = getComputedStyle(side).width
    LEAVE_FROZEN_BOX_PROPS.forEach((property) => side.style.setProperty(property, sideWidth, 'important'))
    const panel = side.querySelector(':scope > .aifx-panel')
    if (!(panel instanceof HTMLElement)) return
    const panelStyle = getComputedStyle(panel)
    LEAVE_FROZEN_BOX_PROPS.forEach((property) => panel.style.setProperty(property, panelStyle.width, 'important'))
    panel.style.setProperty('margin-left', panelStyle.marginLeft, 'important')
  }
  const unfreezeShellGeometry = () => {
    const root = state.refs.root
    if (!(root instanceof HTMLElement)) return
    root.style.removeProperty('left')
    root.style.removeProperty('grid-template-columns')
    const side = root.querySelector('.aifx-side')
    if (!(side instanceof HTMLElement)) return
    LEAVE_FROZEN_BOX_PROPS.forEach((property) => side.style.removeProperty(property))
    const panel = side.querySelector(':scope > .aifx-panel')
    if (!(panel instanceof HTMLElement)) return
    LEAVE_FROZEN_BOX_PROPS.forEach((property) => panel.style.removeProperty(property))
    panel.style.removeProperty('margin-left')
  }

  const stopPrimaryLeaveWatch = () => {
    if (!primaryLeaveWatch) return
    primaryLeaveWatch.observer.disconnect()
    window.clearTimeout(primaryLeaveWatch.timer)
    primaryLeaveWatch = null
  }

  // A primary sidebar click does not switch sections inside its own dispatch: React commits the new
  // section asynchronously (about 230ms later, behind the brand runtime's entry-preview transaction).
  // Hiding the shell at the click therefore exposed the particle panel underneath for that long, but
  // keeping the semantic open state (body.novaflow-aifx-open) makes the runtime reject that commit.
  // So the click swaps the open class for the leaving class - the runtime no longer sees an AI特效
  // context while the shell stays painted exactly as it was (side panel, shield and the secondary
  // entries above it) - and the shell hides inside the mutation batch in which the pressed primary
  // entry leaves 特效 (before paint).
  const beginPrimaryLeave = () => {
    cancelScheduledHostScrollFreeze()
    restoreHostScroll()
    freezeShellGeometryForLeave()
    document.body.classList.remove('novaflow-aifx-open')
    document.body.classList.add(LEAVING_CLASS)
    if (primaryLeaveWatch) return
    const check = () => {
      if (!state.refs.root?.classList.contains('is-open')) { stopPrimaryLeaveWatch(); return }
      const label = activePrimaryLabel()
      if (!label || label === '特效') return
      stopPrimaryLeaveWatch()
      hideApp({ reason: 'primary-switch:' + label })
    }
    const observer = new MutationObserver(check)
    observer.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'class'] })
    const timer = window.setTimeout(() => {
      // The switch never happened (rolled back): back to the fully open shell.
      stopPrimaryLeaveWatch()
      if (!state.refs.root?.classList.contains('is-open')) return
      document.body.classList.remove(LEAVING_CLASS)
      document.body.classList.add('novaflow-aifx-open')
      unfreezeShellGeometry()
      freezeHostLeftScroll()
    }, 3000)
    primaryLeaveWatch = { observer, timer }
  }

  const setHostTabState = (activeLabel, aiAction) => {
    const aiEntry = aiAction instanceof HTMLElement ? aiAction : findButtonsByText(isAiEffectLabel)[0]
    const particleEntry = findButtonsByText(isParticleEffectLabel)[0]
    const aiActive = activeLabel === 'ai'
    if (particleEntry instanceof HTMLElement) {
      particleEntry.setAttribute('data-novaflow-secondary-entry', '1')
      particleEntry.setAttribute('data-novaflow-secondary-active', aiActive ? '0' : '1')
      particleEntry.setAttribute('aria-pressed', aiActive ? 'false' : 'true')
      if (!aiActive) particleEntry.setAttribute('aria-current', 'page')
      else particleEntry.removeAttribute('aria-current')
    }
    if (aiEntry instanceof HTMLElement) {
      if (aiActive) aiEntry.setAttribute('aria-current', 'page')
      else aiEntry.removeAttribute('aria-current')
      aiEntry.setAttribute('data-novaflow-secondary-entry', '1')
      aiEntry.setAttribute('data-novaflow-secondary-active', aiActive ? '1' : '0')
      aiEntry.setAttribute('aria-pressed', aiActive ? 'true' : 'false')
    }
    window.NovaFlowSecondaryEntries?.setActive?.(['粒子特效', 'AI特效'], aiActive ? 'AI特效' : '粒子特效')
  }

  const applyHostTabVisuals = (aiAction) => {
    const aiEntry = aiAction instanceof HTMLElement ? aiAction : findButtonsByText(isAiEffectLabel)[0]
    setHostTabState('ai', aiAction)
  }

  const installStyle = () => {
    if (document.getElementById(STYLE_ID)) return
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = `
      #${APP_ID} {
        position: fixed;
        top: var(--aifx-shell-top, 58px);
        left: var(--aifx-shell-left, ${HOST_LEFT_FRAME_LEFT}px);
        right: 0;
        bottom: 0;
        z-index: ${AIFX_SHELL_STACK_Z};
        display: none;
        grid-template-columns: var(--aifx-shell-width, ${HOST_LEFT_FRAME_WIDTH}px) minmax(420px, 1fr);
        grid-template-rows: 1fr;
        background: transparent;
        color: #e5edf8;
        font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
        pointer-events: none;
      }
      body.novaflow-aifx-open {
        overflow: hidden !important;
        overscroll-behavior: contain !important;
      }
      body.novaflow-aifx-open [data-novaflow-secondary-group="1"] {
        position: relative !important;
        z-index: ${HOST_ENTRY_STACK_Z} !important;
      }
      /* The old 粒子特效 stage stays mounted under AI 特效; never let it show through (narrow windows). */
      body.novaflow-aifx-open [data-novaflow-preview-workspace="1"] {
        visibility: hidden !important;
      }
      body.novaflow-aifx-leaving {
        overflow: hidden !important;
        overscroll-behavior: contain !important;
      }
      /* The leaving state must look exactly like the open state until React commits the new section:
         the shield keeps its normal offset so the 粒子特效 / AI特效 entries above the side panel stay
         visible (extending it to the top hid them ~300ms before the rest of the shell went away). */
      body.novaflow-aifx-open [data-novaflow-left-content-root="1"] * {
        visibility: hidden !important;
        pointer-events: none !important;
      }
      body.novaflow-aifx-open [data-novaflow-left-content-root="1"] [data-novaflow-secondary-group="1"],
      body.novaflow-aifx-open [data-novaflow-left-content-root="1"] [data-novaflow-secondary-group="1"] * {
        visibility: visible !important;
        pointer-events: auto !important;
      }
      #${APP_ID}.is-open { display: grid; }
      #${APP_ID}.is-open::before {
        content: "";
        position: absolute;
        left: 0;
        top: var(--aifx-shield-offset, var(--aifx-side-offset, 132px));
        bottom: 0;
        width: var(--aifx-shell-width, ${HOST_LEFT_FRAME_WIDTH}px);
        box-sizing: border-box;
        background: ${AIFX_SURFACE_BASE};
        border-right: 0;
        pointer-events: auto;
        z-index: 0;
      }
      #${APP_ID} * { box-sizing: border-box; }
      .aifx-side {
        min-height: 0;
        overflow: auto;
        background: ${AIFX_SURFACE_BASE};
        pointer-events: auto;
      }
      .aifx-side, .aifx-main {
        position: relative;
        z-index: 1;
      }
      .aifx-side {
        grid-column: 1;
        margin-top: var(--aifx-side-offset, 142px);
        height: calc(100% - var(--aifx-side-offset, 142px));
        background: ${AIFX_SURFACE_BASE};
        border-right: none;
        overflow-x: hidden;
        overflow-y: auto;
        pointer-events: auto;
      }
      .aifx-main {
        grid-column: 2;
        min-width: 0;
        min-height: 0;
        position: relative;
        isolation: isolate;
        overflow: hidden;
        background: #000000;
        border-top: 1px solid rgba(160, 160, 160, 0.14);
        pointer-events: auto;
      }
      .aifx-main::before {
        content: "";
        position: absolute;
        inset: 0;
        z-index: 0;
        pointer-events: none;
        background:
          radial-gradient(120% 62% at 50% 70%, rgba(44, 44, 44, 0.18) 0%, rgba(28, 28, 28, 0.09) 36%, rgba(0, 0, 0, 0) 70%),
          radial-gradient(88% 56% at 50% 42%, rgba(40, 40, 40, 0.12) 0%, rgba(26, 26, 26, 0.08) 34%, rgba(0, 0, 0, 0) 68%),
          linear-gradient(180deg, rgba(10, 10, 10, 1) 0%, rgba(12, 12, 12, 0.995) 20%, rgba(14, 14, 14, 1) 48%, rgba(12, 12, 12, 1) 78%, rgba(9, 9, 9, 1) 100%);
      }
      .aifx-main::after {
        content: "";
        position: absolute;
        left: -10%;
        top: -44%;
        right: -10%;
        bottom: -12%;
        z-index: 1;
        pointer-events: none;
        transform-origin: center bottom;
        transform: perspective(640px) rotateX(34deg);
        opacity: 1;
        background-image:
          linear-gradient(rgba(130, 146, 164, 0.26) 1px, transparent 1px),
          linear-gradient(90deg, rgba(130, 146, 164, 0.26) 1px, transparent 1px),
          linear-gradient(90deg, transparent calc(50% - 1px), rgba(170, 184, 198, 0.34) 50%, transparent calc(50% + 1px));
        background-size: 72px 72px, 72px 72px, 100% 100%;
        background-position: center bottom;
        -webkit-mask-image: linear-gradient(to top, rgba(0, 0, 0, 0.92) 0%, rgba(0, 0, 0, 0.72) 70%, transparent 100%);
        mask-image: linear-gradient(to top, rgba(0, 0, 0, 0.92) 0%, rgba(0, 0, 0, 0.72) 70%, transparent 100%);
      }
      .aifx-header {
        display: none;
        height: 0;
        align-items: center;
        gap: 12px;
        padding: 0 20px;
        border-bottom: 1px solid rgba(160, 160, 160, 0.14);
      }
      .aifx-title { font-size: 15px; font-weight: 600; letter-spacing: 0; }
      .aifx-subtitle { font-size: 12px; color: rgba(230, 230, 230, 0.6); }
      .aifx-close {
        margin-left: auto;
        height: 32px;
        padding: 0 12px;
        border: 0;
        border-radius: 8px;
        background: ${AIFX_SURFACE_ELEVATED};
        color: #e5edf8;
        cursor: pointer;
        font-weight: 600;
      }
      .aifx-panel { padding: 18px 16px; display: grid; gap: 14px; max-height: none; overflow: visible; pointer-events: auto; }
      .aifx-side .aifx-panel {
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        align-items: stretch;
        justify-content: flex-start;
        gap: ${AIFX_LEFT_PANEL_TOKENS.panelGap};
        min-height: 100%;
        width: var(--aifx-panel-width, ${HOST_LEFT_PANEL_WIDTH}px);
        min-width: var(--aifx-panel-width, ${HOST_LEFT_PANEL_WIDTH}px);
        max-width: var(--aifx-panel-width, ${HOST_LEFT_PANEL_WIDTH}px);
        margin-left: var(--aifx-content-inset, ${HOST_LEFT_CONTENT_INSET}px);
        padding: ${AIFX_LEFT_PANEL_TOKENS.panelGap} 0 28px;
        overflow-x: hidden;
      }
      .aifx-section {
        width: 100%;
        max-width: 100%;
        min-width: 0;
        margin-bottom: ${AIFX_SECTION_GAP}px;
        border: 0 !important;
        border-radius: 0 !important;
        padding: 0;
        background: transparent !important;
        background-color: transparent !important;
        background-image: none !important;
        box-shadow: none !important;
        backdrop-filter: none;
        overflow: visible;
      }
      .aifx-side .aifx-section[data-aifx-section] {
        margin: 0;
        border-radius: ${AIFX_LEFT_PANEL_TOKENS.radius} !important;
        overflow: hidden;
      }
      body.novaflow-aifx-open #${APP_ID} .aifx-side .aifx-section.nf-panel[data-novaflow-editor-panel="1"] {
        border: 0 !important;
        background: transparent !important;
        background-color: transparent !important;
        background-image: none !important;
        box-shadow: none !important;
      }
      .aifx-section:last-child {
        margin-bottom: 0;
      }
      .aifx-section[data-open="0"] {
        border-color: #0000;
      }
      .aifx-section-header {
        width: 100%;
        box-sizing: border-box;
        height: ${AIFX_LEFT_PANEL_TOKENS.headerHeight};
        min-height: ${AIFX_LEFT_PANEL_TOKENS.headerHeight};
        max-height: ${AIFX_LEFT_PANEL_TOKENS.headerHeight};
        padding: ${AIFX_LEFT_PANEL_TOKENS.headerPadding};
        border: 0 !important;
        border-bottom: none;
        border-radius: ${AIFX_LEFT_PANEL_TOKENS.radius};
        background: ${AIFX_LEFT_PANEL_TOKENS.headerBackground} !important;
        background-color: ${AIFX_LEFT_PANEL_TOKENS.headerBackground} !important;
        color: #fff;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: ${AIFX_LEFT_PANEL_TOKENS.headerGap};
        cursor: pointer;
        user-select: none;
        text-align: left;
        font-family: inherit;
        font-size: ${AIFX_LEFT_PANEL_TOKENS.headerFontSize};
        font-weight: ${AIFX_LEFT_PANEL_TOKENS.headerFontWeight};
        appearance: none;
      }
      .aifx-section[data-open="1"] .aifx-section-header {
        border-bottom: none;
        border-radius: ${AIFX_LEFT_PANEL_TOKENS.radius} ${AIFX_LEFT_PANEL_TOKENS.radius} 0 0;
      }
      .aifx-section-header:hover {
        background: #3b3b3b !important;
        background-color: #3b3b3b !important;
      }
      .aifx-section-title {
        font-size: 13px;
        font-weight: 600;
        margin: 0;
        color: #e5e7ebd9;
      }
      .aifx-side .aifx-section[data-aifx-section] .aifx-section-title {
        font-size: ${AIFX_LEFT_PANEL_TOKENS.headerFontSize};
        font-weight: ${AIFX_LEFT_PANEL_TOKENS.headerFontWeight};
        color: #fff;
      }
      .aifx-section-title-wrap {
        display: flex;
        align-items: center;
        min-width: 0;
      }
      .aifx-section-title-icon {
        width: 18px;
        margin-right: 8px;
        text-align: center;
        font-size: 14px;
        color: #e5e7ebd9;
      }
      .aifx-section-chevron {
        font-size: 12px;
        opacity: 0.7;
        color: #e5e7ebd9;
      }
      .aifx-section-body {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: ${AIFX_LEFT_PANEL_TOKENS.bodyGap};
        width: 100%;
        min-width: 0;
        max-width: 100%;
        margin: 0;
        padding: ${AIFX_LEFT_PANEL_TOKENS.bodyPadding};
        background: transparent !important;
        background-color: transparent !important;
        background-image: none !important;
        border-radius: 0;
        box-sizing: border-box;
      }
      .aifx-section-body > * {
        width: 100%;
        min-width: 0;
        max-width: 100%;
        box-sizing: border-box;
      }
      .aifx-section[data-open="0"] .aifx-section-body {
        display: none !important;
      }
      .aifx-template-current,
      .aifx-help {
        font-size: 11px;
        line-height: 1.45;
        color: rgba(208, 208, 208, 0.82);
      }
      .aifx-template-current {
        margin-bottom: 8px;
      }
      .aifx-help {
        margin-top: 10px;
      }
      .nf-upload-dropzone {
        position: relative;
        min-height: 120px;
        padding: 16px;
        border: 1px dashed #3A3A3A;
        border-radius: 12px;
        background: #1B1B1B;
        background-image: none;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        text-align: center;
        color: #E8E8E8;
        cursor: pointer;
        overflow: hidden;
        box-sizing: border-box;
        box-shadow: none;
        transition: background-color 120ms ease-out, border-color 120ms ease-out;
      }
      .nf-upload-dropzone:hover {
        border-color: #21C487;
        background: #242424;
      }
      .nf-upload-dropzone__icon {
        font-size: 24px;
        line-height: 1;
        font-weight: 600;
        color: #E8E8E8;
      }
      .nf-upload-dropzone[aria-disabled="true"] {
        pointer-events: none;
        opacity: 0.48;
        cursor: not-allowed;
      }
      .nf-upload-dropzone__title {
        font-size: 13px;
        line-height: 1.25;
        font-weight: 600;
        color: #E8E8E8;
      }
      .nf-upload-dropzone__hint {
        max-width: calc(100% - 32px);
        font-size: 11px;
        font-weight: 600;
        line-height: 1.35;
        color: #A0A0A0;
      }
      .nf-upload-dropzone:has(img) .nf-upload-dropzone__hint,
      .nf-upload-dropzone:has(img) .nf-upload-dropzone__title {
        display: none;
      }
      .nf-upload-dropzone img {
        max-width: 100%;
        max-height: 130px;
        object-fit: contain;
        display: block;
      }
      .nf-upload-dropzone__meta {
        position: absolute;
        left: 8px;
        right: 8px;
        bottom: 8px;
        padding: 5px 8px;
        border-radius: 6px;
        background: #202020;
        font-size: 11px;
        color: #A0A0A0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .nf-upload-dropzone__meta:empty { display: none; }
      /* A filled dropzone shows what is in it. The name used to be pinned to
         the bottom of the box on top of the "点击选择…" hint, which is what made
         the two lines print over each other. */
      #${APP_ID} .nf-upload-dropzone__preview { display: none; width: 100%; }
      #${APP_ID} .nf-upload-dropzone__preview video,
      #${APP_ID} .nf-upload-dropzone__preview img {
        display: block; width: 100%; max-height: 150px; object-fit: contain;
        border-radius: 8px; background: #000; pointer-events: none;
      }
      #${APP_ID} .nf-upload-dropzone[data-filled="1"] { padding: 8px; gap: 6px; }
      #${APP_ID} .nf-upload-dropzone[data-filled="1"] .nf-upload-dropzone__preview { display: block; }
      /* The loaded template's way out: a small × on the preview's corner. */
      #${APP_ID} [data-template-preview] { position: relative; }
      #${APP_ID} [data-template-clear-x] {
        position: absolute; top: 6px; right: 6px; z-index: 2;
        width: 20px !important; height: 20px !important; min-width: 20px !important; min-height: 20px !important;
        max-width: 20px !important; max-height: 20px !important; padding: 0 !important; border: 0; border-radius: 5px !important;
        display: flex; align-items: center; justify-content: center;
        background: rgba(0, 0, 0, 0.62); color: #ffffff; cursor: pointer;
      }
      #${APP_ID} [data-template-clear-x]:hover { --nf-x-bg: rgba(0, 0, 0, 0.82); --nf-x-fg: #ff6b6b; }
      #${APP_ID} .nf-upload-dropzone[data-filled="1"] .nf-upload-dropzone__icon,
      #${APP_ID} .nf-upload-dropzone[data-filled="1"] .nf-upload-dropzone__title,
      #${APP_ID} .nf-upload-dropzone[data-filled="1"] .nf-upload-dropzone__hint { display: none; }
      #${APP_ID} .nf-upload-dropzone[data-filled="1"] .nf-upload-dropzone__meta {
        position: static; width: 100%; padding: 0; background: transparent; text-align: left;
      }
      .aifx-prompt-field { display: grid; gap: 6px; margin: 10px 0 2px; }
      .aifx-prompt-field > label { font-size: 12px; color: rgba(230, 230, 230, 0.72); }
      #${APP_ID} .aifx-side textarea.aifx-prompt-input {
        width: 100%;
        min-height: 120px;
        max-height: 280px;
        padding: 9px 10px;
        border: 1px solid #3a3a3a;
        border-radius: 8px;
        background: #1b1b1b;
        color: #e8e8e8;
        font: inherit;
        font-size: 12px;
        line-height: 1.5;
        resize: vertical;
        outline: none;
        box-sizing: border-box;
      }
      #${APP_ID} .aifx-side textarea.aifx-prompt-input:focus { border-color: ${AIFX_ACCENT}; }
      .aifx-prompt-hint { font-size: 11px; line-height: 1.4; color: rgba(208, 208, 208, 0.58); }
      .aifx-row { display: flex; align-items: center; gap: 8px; }
      .aifx-row[hidden] { display: none; }
      .aifx-row > label { min-width: 74px; font-size: 12px; color: rgba(230, 230, 230, 0.72); }
      .aifx-material-engine { display: grid; gap: 6px; margin-top: 4px; }
      .aifx-help:empty { display: none; }
      /* 风格库's pick and the artist's own pictures are one thing - material sources - so they are
         one list of equal cards, the 风格库 pick first, and the upload box follows the last card at
         the same height. With nothing in it the list is just the upload box. */
      /* One column that never grows past the panel: a long file name is cut, not the card. */
      #${APP_ID} .aifx-material-board { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin-top: 8px; }
      #${APP_ID} .aifx-material-items { display: contents; }
      #${APP_ID} .aifx-material-tile {
        position: relative; display: flex; align-items: center; gap: 10px; height: 72px; padding: 8px; min-width: 0; box-sizing: border-box;
        border-radius: 10px; background: #161616; border: 1px solid rgba(255,255,255,0.10);
      }
      #${APP_ID} .aifx-material-tile video, #${APP_ID} .aifx-material-tile img { display: block; width: 54px; height: 54px; flex: none; border-radius: 8px; background: #000; object-fit: cover; pointer-events: none; }
      #${APP_ID} .aifx-material-tile-label { flex: 1; min-width: 0; font-size: 12px; font-weight: 600; color: #e8e8e8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #${APP_ID} .aifx-material-tile-index { display: block; font-size: 11px; font-weight: 400; color: #9a9fa5; margin-bottom: 3px; }
      #${APP_ID} .aifx-material-remove {
        width: 24px; height: 24px; border-radius: 999px; flex: none; padding: 0;
        background: rgba(0,0,0,0.55); border: 1px solid rgba(255,255,255,0.25);
        color: #fff; cursor: pointer; font-size: 13px; line-height: 1;
      }
      #${APP_ID} .aifx-material-remove:hover { color: #ff6b6b; }
      .aifx-section-body .nf-upload-dropzone.aifx-reference-zone.aifx-material-add { height: 72px !important; min-height: 72px !important; padding: 8px !important; gap: 4px !important; box-sizing: border-box; }
      .aifx-reference-zone .nf-upload-dropzone__icon { font-size: 18px; }
      .aifx-material-status { margin-top: 6px; font-size: 11px; line-height: 1.5; color: #9a9fa5; }
      .aifx-material-status:empty { display: none; }
      .aifx-material-engine-label { font-size: 12px; color: rgba(230, 230, 230, 0.72); }
      /* The picker and its look come from xiaotao-art-agent.css; only its place in this panel is set here. */
      .aifx-material-engine #aifx-material-model.aifx-material-model { position: relative; }
      .aifx-material-engine #aifx-material-model.aifx-material-model .nf-xiaotao-brains { display: block; }
      .aifx-material-engine #aifx-material-model.aifx-material-model .nf-xiaotao-brains .nf-xiaotao-model-trigger { display: flex; align-items: center; width: 100%; max-width: none; height: 32px; min-height: 32px; box-sizing: border-box; padding: 0 26px 0 10px; border: 1px solid #343434; border-radius: 6px; background: #262626; color: #e9e9e9; }
      .aifx-material-engine #aifx-material-model.aifx-material-model .nf-xiaotao-brains .nf-xiaotao-model-trigger:hover:not(:disabled) { background: #2c2c2c; border-color: #3a3a3a; }
      .aifx-material-engine #aifx-material-model.aifx-material-model .nf-xiaotao-model-trigger .nf-xiaotao-model-name { color: #e9e9e9; font-size: 12px; font-weight: 400; line-height: 30px; }
      .aifx-material-engine #aifx-material-model.aifx-material-model .nf-xiaotao-model-trigger > .nf-xiaotao-model-note,
      .aifx-material-engine #aifx-material-model.aifx-material-model .nf-xiaotao-model-trigger .nf-xiaotao-model-sizer { display: none; }
      .aifx-material-model-portal { position: fixed; inset: 0; z-index: 2147483640; pointer-events: none; }
      .aifx-material-model-portal > * { pointer-events: auto; }
      .aifx-material-model-portal .nf-xiaotao-model-popup { position: fixed; width: 300px; max-width: calc(100vw - 24px); z-index: 1; }
      .aifx-material-engine-note, .aifx-material-engine-settlement { color: rgba(232,237,242,.62); font-size: 11px; line-height: 17px; }
      .aifx-material-engine-settlement:empty { display: none; }
      .aifx-slider,
      .aifx-timeline input {
        flex: 1;
        min-width: 0;
        height: 4px;
        border: 0 !important;
        border-radius: 999px;
        outline: 0;
        box-shadow: none !important;
        cursor: pointer;
        -webkit-appearance: none;
        appearance: none;
        background: linear-gradient(90deg, #20c997 0%, #20c997 var(--aifx-range-pct, 0%), #303030 var(--aifx-range-pct, 0%), #303030 100%);
      }
      .aifx-slider::-webkit-slider-runnable-track,
      .aifx-timeline input::-webkit-slider-runnable-track {
        height: 4px;
        border: 0 !important;
        border-radius: 999px;
        background: transparent;
        box-shadow: none !important;
      }
      .aifx-slider::-webkit-slider-thumb,
      .aifx-timeline input::-webkit-slider-thumb {
        width: 12px;
        height: 12px;
        margin-top: -4px;
        border: 0 !important;
        border-radius: 999px;
        background: #dce3ea;
        box-shadow: none !important;
        -webkit-appearance: none;
        appearance: none;
      }
      .aifx-slider::-moz-range-track,
      .aifx-timeline input::-moz-range-track {
        height: 4px;
        border: 0 !important;
        border-radius: 999px;
        background: #303030;
        box-shadow: none !important;
      }
      .aifx-slider::-moz-range-progress,
      .aifx-timeline input::-moz-range-progress {
        height: 4px;
        border: 0 !important;
        border-radius: 999px;
        background: #20c997;
      }
      .aifx-slider::-moz-range-thumb,
      .aifx-timeline input::-moz-range-thumb {
        width: 12px;
        height: 12px;
        border: 0 !important;
        border-radius: 999px;
        background: #dce3ea;
        box-shadow: none !important;
      }
      .aifx-value {
        width: 30px;
        min-height: 20px;
        border: 0;
        border-radius: 0;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        font-size: 12px;
        color: rgba(238, 244, 252, 0.96);
        background: transparent;
      }
      .aifx-primary, .aifx-button {
        height: 36px;
        border: 0;
        border-radius: 7px;
        background: ${AIFX_ACCENT};
        color: white;
        cursor: pointer;
        font-size: 12px;
        font-weight: 600;
      }
      .aifx-button {
        background: ${AIFX_SURFACE_ELEVATED};
        border-color: transparent;
      }
      .aifx-timeline .aifx-icon-button {
        width: 36px;
        height: 36px;
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
      }
      .aifx-primary:hover:not(:disabled) { background: #20b490; }
      .aifx-button:disabled, .aifx-primary:disabled {
        cursor: not-allowed;
        opacity: 0.45;
      }
      .aifx-select {
        height: 36px;
        padding: 0 10px;
        border: 0;
        border-radius: 8px;
        background: ${AIFX_SURFACE_ELEVATED};
        color: #e8eaed;
        cursor: pointer;
        font-weight: 600;
      }
      .aifx-select:disabled {
        cursor: not-allowed;
        opacity: 0.45;
      }
      /* The picked style, shown under 风格库 as a playing card. Greys only:
         the first cut copied the recovered TemplateLibrary.tsx's blue-black
         tones, which read blue next to the rest of the panel. */
      /* The reading is automatic, but it can be wrong - a square panel read as
         a ring is described to the model as a ring, and a ring is what comes
         back - so the line that reports it is also the way to correct it. */
      .aifx-detected:empty { display: none; }
      .aifx-detected button {
        margin-left: 6px; padding: 1px 7px; border-radius: 6px;
        background: #2a2a2a; border: 1px solid rgba(255,255,255,0.12);
        color: #cbd0d6; font: inherit; font-size: 11px; cursor: pointer;
      }
      .aifx-detected button:hover { border-color: ${AIFX_ACCENT}; color: #fff; }
      .aifx-shape-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
      .aifx-shape-pick {
        padding: 10px 8px; border-radius: 10px; background: #161616;
        border: 1px solid rgba(255,255,255,0.12) !important;
        color: #d7d7d7; font: inherit; font-size: 12px; cursor: pointer; text-align: center;
      }
      .aifx-shape-pick:hover { border-color: ${AIFX_ACCENT} !important; color: #fff; }
      .aifx-shape-pick.is-active {
        border-color: ${AIFX_ACCENT} !important;
        box-shadow: 0 0 0 1px ${AIFX_ACCENT} inset !important;
      }
      /* The two libraries: the particle editor's 模板库, over the preview. */
      /* A modal, like 万物迁移: centred behind a mask that covers the window.
         Two traps, both of which this hit: the shell root is
         pointer-events:none and every child opts back in, so without the
         opt-in every click fell straight through the panel (it looked dead
         and the mask blocked nothing); and position: absolute keeps the
         mask inside the shell, which starts below the topbar and right of
         the rail, so those stayed lit and clickable. Fixed positioning is
         viewport-relative here because no ancestor is transformed. */
      .aifx-library {
        position: fixed; inset: 0; z-index: ${AIFX_LIBRARY_STACK_Z};
        display: flex; align-items: center; justify-content: center; padding: 72px 24px 24px;
        background: rgba(0, 0, 0, 0.58);
        pointer-events: auto;
        color: #e5edf8;
        font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
      }
      /* It lives on the body, so the shell's own reset does not reach it. */
      .aifx-library, .aifx-library * { box-sizing: border-box; }
      .aifx-library[hidden] { display: none; }
      .aifx-library-panel {
        position: relative;
        display: flex; flex-direction: column;
        width: 980px; max-width: 100%; max-height: 100%;
        background: #1c1c1c; border: 1px solid rgba(255,255,255,0.10);
        border-radius: 12px; padding: 12px;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.5);
      }
      .aifx-library-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
      .aifx-library-title { height: 30px; display: flex; align-items: center; font-weight: 600; font-size: 14px; color: rgba(255,255,255,0.92); }
      .aifx-library-actions { display: flex; gap: 8px; }
      .aifx-library-btn {
        height: 30px; min-width: 86px; padding: 0 12px; background: #2a2a2a;
        border: 1px solid rgba(255,255,255,0.10); border-radius: 8px; color: #fff;
        cursor: pointer; font-weight: 600; font-size: 12px;
      }
      .aifx-library-btn:hover { background: #333333; }
      .aifx-library-btn.aifx-library-close { width:24px;min-width:24px;height:24px;padding:0;background:transparent;border:0;font-size:18px;font-weight:400;line-height:24px; }
      .aifx-library-btn.aifx-library-close:hover { background:#373737; }
      .aifx-library-btn[hidden] { display: none; }
      .aifx-library-btn.is-primary { background: ${AIFX_ACCENT}; border-color: transparent; }
      .aifx-library-body { flex: 1; min-height: 0; overflow-y: auto; padding-right: 4px; }
      .aifx-library-group { font-size: 11px; color: #9a9fa5; margin: 4px 0 6px 2px; }
      .aifx-library-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; margin-bottom: 10px; }
      /* The host flattens every button and [role="button"] with
         border-color:transparent and box-shadow:none, both !important
         (the blackgray normalization), which swallowed both the hover ring and
         the selected state on these cards. Only these few declarations take it
         back. */
      .aifx-library-card {
        position: relative; background: #161616; border: 1px solid rgba(255,255,255,0.12);
        border-radius: 10px; padding: 8px; cursor: pointer; text-align: left; color: #d7d7d7; font: inherit;
        transition: border-color 120ms ease-out, box-shadow 120ms ease-out;
      }
      /* The host flattens every button and [role=button] with a transparent
         border and no shadow, both !important, through a selector that counts
         four classes and an element. !important alone does not beat that - the
         more specific selector still wins - so the hover ring and the selected
         ring carry the extra attributes they need to outrank it. */
      .aifx-library[data-library] .aifx-library-card[data-library-card][role="button"] {
        border: 1px solid rgba(255,255,255,0.12) !important;
      }
      .aifx-library[data-library] .aifx-library-card[data-library-card][role="button"]:hover,
      .aifx-library[data-library] .aifx-library-card[data-library-card][role="button"].is-active {
        border-color: ${AIFX_ACCENT} !important;
        box-shadow: 0 0 0 1px ${AIFX_ACCENT} inset !important;
      }
      .aifx-library-thumb { position: relative; width: 100%; aspect-ratio: 16 / 10; border-radius: 8px; overflow: hidden; background: #000; }
      .aifx-library-thumb video { display: block; width: 100%; height: 100%; object-fit: contain; background: #000; }
      .aifx-library-del {
        position: absolute; right: 6px; top: 6px; width: 20px; height: 20px; border-radius: 999px;
        background: rgba(0,0,0,0.55); border: 1px solid rgba(255,255,255,0.25); color: #fff;
        cursor: pointer; font-size: 12px; line-height: 1; padding: 0;
      }
      .aifx-library[data-library] .aifx-library-thumb button.aifx-library-del[type="button"] {
        border: 1px solid rgba(255,255,255,0.25) !important;
      }
      .aifx-library[data-library] .aifx-library-thumb button.aifx-library-del[type="button"]:hover {
        background: rgba(220,38,38,0.85);
        border-color: rgba(255,255,255,0.65) !important;
      }
      .aifx-library[data-library] .aifx-library-thumb button.aifx-library-edit[type="button"] {
        position: absolute; left: 6px; top: 6px; height: 20px; padding: 0 8px; border-radius: 999px;
        background: rgba(0,0,0,0.55); border: 1px solid rgba(255,255,255,0.25) !important; color: #fff;
        cursor: pointer; font-size: 11px; line-height: 18px;
      }
      .aifx-library[data-library] .aifx-library-thumb button.aifx-library-edit[type="button"]:hover {
        background: ${AIFX_ACCENT}; border-color: ${AIFX_ACCENT} !important;
      }
      .aifx-library-name {
        margin-top: 6px; font-size: 11px; color: #cbd0d6;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        border-radius: 4px; padding: 1px 3px; margin-left: -3px;
      }
      .aifx-library-name[data-rename="1"] { cursor: text; }
      .aifx-library-name[data-rename="1"]:hover { background: rgba(255,255,255,0.10); color: #fff; }
      input.aifx-library-rename {
        width: 100%; box-sizing: border-box; padding: 0 2px; margin: 0;
        background: #0f0f0f; border: 1px solid ${AIFX_ACCENT}; border-radius: 4px;
        color: #fff; font: inherit; font-size: 11px; line-height: 16px; outline: none;
      }
      /* Same frame as every other card - only the border says "add". */
      .aifx-library[data-library] button.aifx-library-card.aifx-library-add[type="button"] {
        border: 1px dashed rgba(255,255,255,0.28) !important; text-align: left;
      }
      .aifx-library[data-library] button.aifx-library-card.aifx-library-add[type="button"]:hover:not(:disabled) {
        border-color: ${AIFX_ACCENT} !important;
        box-shadow: 0 0 0 1px ${AIFX_ACCENT} inset !important;
      }
      .aifx-library-add:disabled { cursor: not-allowed; opacity: 0.5; }
      .aifx-library-add .aifx-library-thumb {
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        background: rgba(255,255,255,0.03); color: #fff; gap: 2px;
      }
      .aifx-library-add-plus { font-size: 46px; line-height: 1; font-weight: 200; }
      .aifx-library-add-hint { font-size: 11px; color: rgba(255,255,255,0.55); }
      .aifx-library-save {
        position: absolute; inset: 0; background: rgba(0,0,0,0.5); border-radius: 12px;
        display: flex; align-items: center; justify-content: center; padding: 12px; z-index: 2;
      }
      .aifx-library-save[hidden] { display: none; }
      .aifx-library-save-box { width: 360px; background: #1c1c1c; border: 1px solid rgba(255,255,255,0.10); border-radius: 10px; overflow: hidden; }
      .aifx-library-save-title { padding: 10px 12px; background: #161616; border-bottom: 1px solid rgba(255,255,255,0.10); color: #e5e7eb; font-weight: 600; font-size: 12px; }
      .aifx-library-save-body { padding: 12px; }
      .aifx-library-save-hint { color: #9a9fa5; font-size: 11px; margin-bottom: 8px; }
      .aifx-library-save-input {
        width: 100%; box-sizing: border-box; padding: 8px 10px; background: #161616;
        border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; color: #fff; font-size: 12px; outline: none;
      }
      .aifx-library-save-input:focus { border-color: ${AIFX_ACCENT}; }
      .aifx-library-save-actions { display: flex; gap: 10px; margin-top: 12px; }
      .aifx-library-save-actions .aifx-library-btn { flex: 1; height: 36px; }
      .aifx-preview-wrap {
        position: absolute;
        left: 0;
        top: 0;
        right: 0;
        bottom: 0;
        min-width: 0;
        min-height: 0;
        margin: 0;
        border: 0;
        border-radius: 0;
        overflow: hidden;
        background: transparent;
      }
      .aifx-preview-grid {
        position: absolute;
        inset: 0;
        z-index: 0;
        width: 100%;
        height: 100%;
        display: none;
        pointer-events: none;
        background: transparent;
      }
      .aifx-preview-canvas {
        position: relative;
        z-index: 3;
        width: 100%;
        height: 100%;
        display: block;
        background: transparent;
      }
      /* Plain text, no plate. Centred while the canvas is empty, which is the
         state it mostly speaks for; once there is something to look at it moves
         to the top so it never sits on the artwork. */
      .aifx-preview-status {
        position: absolute;
        left: 50%;
        top: 50%;
        transform: translate(-50%, -50%);
        z-index: 4;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        min-width: 0;
        max-width: min(520px, calc(100% - 64px));
        padding: 0;
        border: 0;
        border-radius: 0;
        background: transparent;
        color: rgba(230, 230, 230, 0.72);
        opacity: 1;
        pointer-events: none;
        box-shadow: none;
        text-align: center;
      }
      .aifx-preview-status[data-placement="top"] {
        top: 18px;
        transform: translate(-50%, 0);
        flex-direction: row;
        align-items: center;
        gap: 8px;
        max-width: min(520px, calc(100% - 280px));
      }
      .aifx-preview-status-title {
        flex: 0 0 auto;
        font-size: 12px;
        font-weight: 600;
        line-height: 1.35;
        white-space: nowrap;
      }
      .aifx-preview-status-detail {
        min-width: 0;
        overflow: hidden;
        color: rgba(230, 230, 230, 0.56);
        font-size: 11px;
        line-height: 1.5;
      }
      .aifx-preview-status[data-placement="top"] .aifx-preview-status-detail {
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .aifx-preview-status-detail:empty { display: none; }
      /* A run's progress sits under its status line, the bar and a square stop as the other docks have. */
      .aifx-preview-status { flex-wrap: wrap; }
      .aifx-notice { position: absolute; z-index: 20; left: 50%; top: 56px; transform: translateX(-50%); max-width: min(680px, calc(100% - 40px)); padding: 7px 12px; border-radius: 8px; background: rgba(28, 28, 28, 0.96); border: 1px solid #3a3a3a; color: #cfcfcf; font-size: 12px; line-height: 18px; white-space: normal; text-align: center; pointer-events: none; opacity: 0; transition: opacity 0.15s; }
      .aifx-notice[data-show="1"] { opacity: 1; }
      .aifx-notice[data-kind="ok"] { color: #8ff0c7; }
      .aifx-notice[data-kind="error"] { color: #fca5a5; border-color: #5a2a2a; }
      /* 2026-11-27 用户：进度条不该在画板顶上。和视频、美工的生成区一样：在生成区第二行，
         文字在上、一条 1px 的线在下，「任务中止」在这一行右端；生成时它顶替那行说明，行高不变。 */
      #${APP_ID} .aifx-dock .aifx-dock-row2 { position: relative; }
      #${APP_ID} .aifx-dock .aifx-dock-progress { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; gap: 4px; }
      #${APP_ID} .aifx-dock .aifx-dock-progress[hidden] { display: none; }
      #${APP_ID} .aifx-dock .aifx-dock-row2[data-busy="1"] > .aifx-dock-note { visibility: hidden; }
      #${APP_ID} .aifx-dock .aifx-dock-progress-head { position: relative; height: 18px; display: flex; align-items: center; padding-right: 72px; box-sizing: border-box; font-size: 11px; line-height: 15px; color: #7a7a7a; white-space: nowrap; overflow: hidden; }
      .aifx-preview-progress-track {
        flex: none;
        width: 100%;
        height: 1px;
        background: #2d2d2d;
        overflow: hidden;
      }
      .aifx-preview-progress-fill {
        height: 100%;
        width: 0%;
        background: #1ea672;
        transition: width 0.3s ease;
      }
      #${APP_ID} .aifx-preview-progress-cancel {
        position: absolute;
        right: 0;
        top: 0;
        width: auto;
        min-width: 18px;
        height: 18px;
        min-height: 18px;
        max-height: 18px;
        padding: 0 8px;
        margin: 0;
        font-size: 11px;
        font-weight: 500;
        line-height: 16px;
        white-space: nowrap;
        border-radius: 5px;
        border: 1px solid rgba(239, 68, 68, 0.55) !important;
        background: rgba(239, 68, 68, 0.18) !important;
        color: #fff !important;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
      }
      #${APP_ID} .aifx-preview-progress-cancel:not(:disabled):hover { background: rgba(239, 68, 68, 0.28) !important; }
      .aifx-preview-status[data-tone="working"] { color: rgba(140, 240, 210, 0.96); }
      .aifx-preview-status[data-tone="success"] { color: rgba(170, 245, 222, 0.92); }
      .aifx-preview-status[data-tone="warning"] { color: rgba(250, 214, 137, 0.96); }
      .aifx-preview-status[data-tone="error"] { color: rgba(255, 160, 160, 0.98); }
      .aifx-timeline {
        position: absolute;
        left: 18px;
        right: 18px;
        bottom: 18px;
        z-index: 5;
        margin: 0;
        border: 0;
        border-radius: 8px;
        padding: 14px 16px;
        background: #181818;
        display: grid;
        grid-template-columns: auto minmax(120px, 1fr) auto;
        gap: 10px;
        align-items: center;
      }
      .aifx-timeline input { width: 100%; }
      .aifx-candidates {
        position: absolute;
        left: 18px;
        bottom: 80px;
        z-index: 5;
        display: flex;
        gap: 8px;
        align-items: center;
        /* Runs accumulate while the template stays, so the row scrolls
           sideways instead of pushing past the preview. */
        max-width: calc(100% - 36px);
        overflow-x: auto;
        overflow-y: hidden;
        padding: 2px 2px 4px;
        scrollbar-width: thin;
        scrollbar-color: #3d4b44 transparent;
      }
      .aifx-candidates[hidden] { display: none; }
      /* Sits above the candidate strip in the preview column. It has to be
         positioned the same way the strip is: .aifx-main is a plain block
         with an absolutely-placed preview on top, so a static child lands
         underneath the canvas and cannot be clicked.
         The app forces border:none on every button, so the ring is a shadow. */
      .aifx-seed-lock[data-action="lock-seed"] {
        position: absolute;
        left: 18px;
        /* Clear of the strip below even when that shows its scrollbar. */
        bottom: 168px;
        z-index: 5;
        padding: 5px 12px;
        border-radius: 6px;
        font: inherit;
        font-size: 12px;
        white-space: nowrap;
        cursor: pointer;
      }
      /* The host flattens every button's border, shadow and colours with
         !important through selectors stronger than a class, so the ring and
         fills carry the app id to outrank them. */
      #${APP_ID} .aifx-seed-lock[data-action="lock-seed"] {
        background: #1f1f1f !important;
        color: #fff !important;
        box-shadow: 0 0 0 1px ${AIFX_ACCENT} inset !important;
      }
      #${APP_ID} .aifx-seed-lock[data-action="lock-seed"]:not(:disabled):hover {
        background: rgba(30,166,114,0.22) !important;
      }
      #${APP_ID} .aifx-seed-lock[data-action="lock-seed"].is-on {
        background: ${AIFX_ACCENT} !important;
        color: #fff !important;
      }
      #${APP_ID} .aifx-seed-lock[data-action="lock-seed"].is-on:not(:disabled):hover {
        background: #22B87F !important;
      }
      #${APP_ID} .aifx-seed-lock[data-action="lock-seed"]:disabled {
        opacity: 0.45;
        cursor: default;
      }
      .aifx-seed-lock[hidden] { display: none; }
      .aifx-candidate {
        flex: 0 0 auto;
        width: 62px;
        height: 62px;
        border-radius: 6px;
        border: 2px solid rgba(255,255,255,0.12);
        background: #0c0c0c;
        padding: 0;
        cursor: pointer;
        overflow: hidden;
        position: relative;
      }
      #${APP_ID} .aifx-candidates[data-candidates] button.aifx-candidate {
        border: 1px solid rgba(255,255,255,0.12) !important;
        box-shadow: none !important;
      }
      #${APP_ID} .aifx-candidates[data-candidates] button.aifx-candidate:hover {
        border-color: rgba(30,166,114,0.5) !important;
      }
      #${APP_ID} .aifx-candidates[data-candidates] button.aifx-candidate.is-active {
        border-color: ${AIFX_ACCENT} !important;
      }
      .aifx-candidate canvas { width: 100%; height: 100%; display: block; }
      .aifx-candidate-index {
        position: absolute;
        left: 3px;
        top: 2px;
        font-size: 11px;
        color: rgba(255,255,255,0.7);
        text-shadow: 0 1px 2px #000;
      }
      @media (max-width: 1280px) {
        #${APP_ID} {
          grid-template-columns: var(--aifx-shell-width, ${HOST_LEFT_FRAME_WIDTH}px) minmax(360px, 1fr);
        }
      }
      @media (max-width: 900px) {
        .aifx-preview-status[data-placement="top"] { top: 62px; max-width: calc(100% - 36px); }
      }
      .aifx-hidden { display: none !important; }
      /* 版式同视频版块：中间画板 + 播放条，右侧一列资源列表（宽 210，和画板隔 10） */
      #${APP_ID} { --aifx-res-w: 220px; }
      /* 宽屏档资源列表 236（视频 / 音频 / 美工同宽），窄屏档 210 */
      html[data-novaflow-layout-tier="wide"] #${APP_ID} { --aifx-res-w: 246px; }
      body.novaflow-aifx-open #${APP_ID}.is-open .aifx-main::before,
      body.novaflow-aifx-open #${APP_ID}.is-open .aifx-preview-wrap,
      body.novaflow-aifx-open #${APP_ID}.is-open .aifx-timeline { right: var(--aifx-res-w) !important; }
      /* 画板下面一块生成区（数量 / 生成 / 一句话），再下面才是播放条：52 高的播放条 + 两道 9 的缝 */
      #${APP_ID} { --aifx-dock-h: 268px; }
      body.novaflow-aifx-open #${APP_ID}.is-open .aifx-main::before,
      body.novaflow-aifx-open #${APP_ID}.is-open .aifx-preview-wrap { bottom: calc(var(--aifx-dock-h) + 70px) !important; }
      .aifx-dock {
        position: absolute; left: 0; right: var(--aifx-res-w); bottom: 61px; height: var(--aifx-dock-h); z-index: 5;
        display: flex; flex-direction: column; gap: 8px; padding: 12px 14px;
        background: #161616; border-radius: 10px;
      }
      .aifx-dock-row { flex: none; display: flex; align-items: center; gap: 10px; min-width: 0; }
      .aifx-dock-row .aifx-slider { flex: none; width: 72px; }
      .aifx-dock-label { flex: none; font-size: 12px; color: rgba(230, 230, 230, 0.72); }
      .aifx-dock-pair { flex: 0 1 auto; min-width: 0; display: flex; align-items: center; gap: 8px; }
      .aifx-dock-pair[hidden] { display: none; }
      .aifx-dock-pair .aifx-select { flex: 0 1 150px; width: 150px; min-width: 84px; }
      .aifx-dock-spacer { flex: 1; }
      #${APP_ID} .aifx-dock .aifx-dock-button { flex: none; width: auto; height: 32px; padding: 0 12px; font-size: 12px; }
      #${APP_ID} .aifx-dock .aifx-dock-button[hidden] { display: none; }
      #${APP_ID} .aifx-dock .aifx-primary { flex: none; width: auto; min-width: 116px; padding: 0 18px; }
      #${APP_ID} .aifx-dock .aifx-seed-lock[data-action="lock-seed"] { position: static; flex: none; }
      .aifx-dock-row2 { min-height: 28px; gap: 8px; }
      #${APP_ID} .aifx-dock .aifx-dock-row2 .aifx-dock-button, #${APP_ID} .aifx-dock .aifx-dock-row2 .aifx-seed-lock[data-action="lock-seed"] { height: 28px; min-height: 28px; padding: 0 10px; font-size: 11px; }
      .aifx-dock-note { flex: 1; min-width: 0; display: flex; gap: 12px; min-height: 16px; font-size: 11px; line-height: 16px; color: #6f7479; white-space: nowrap; overflow: hidden; }
      .aifx-dock-note > span:empty { display: none; }
      /* 状态行下面一道线，然后是参考图：上传框在最前，选的风格和传的图横着排在后面 */
      #${APP_ID} .aifx-dock .aifx-material-board { flex: none; display: flex; align-items: center; gap: 8px; margin: 0; padding-top: 10px; border-top: 1px solid #2a2a2a; overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; scrollbar-color: #3a3a3a transparent; }
      #${APP_ID} .aifx-dock .nf-upload-dropzone.aifx-reference-zone.aifx-material-add { order: 99; flex: none; width: 56px !important; min-width: 56px !important; height: 56px !important; min-height: 56px !important; padding: 4px !important; gap: 2px !important; box-sizing: border-box; }
      /* 参考区里每样东西都是一个方形缩略图（同视频版块）：角上一个小标签，名字在悬停提示里，× 悬停才出 */
      #${APP_ID} .aifx-dock .aifx-material-tile { position: relative; flex: none; width: 56px; height: 56px; padding: 0; gap: 0; border-radius: 8px; overflow: hidden; }
      #${APP_ID} .aifx-dock .aifx-material-tile-label { position: absolute; left: 0; right: 0; bottom: 0; flex: none; font-size: 0; line-height: 0; pointer-events: none; }
      #${APP_ID} .aifx-dock .aifx-material-tile-index { display: block; margin: 0; padding: 2px 4px; font-size: 10px; line-height: 13px; color: #fff; background: rgba(0, 0, 0, 0.62); white-space: nowrap; overflow: hidden; }
      #${APP_ID} .aifx-dock .aifx-material-remove { position: absolute; top: 2px; right: 2px; width: 18px; height: 18px; border: 0; border-radius: 4px; font-size: 12px; opacity: 0; transition: opacity .12s; }
      #${APP_ID} .aifx-dock .aifx-material-tile:hover .aifx-material-remove { opacity: 1; }
      #${APP_ID} .aifx-dock .aifx-material-tile video, #${APP_ID} .aifx-dock .aifx-material-tile img, #${APP_ID} .aifx-dock .aifx-material-tile canvas { display: block; flex: none; width: 100%; height: 100%; border-radius: 0; background: #000; object-fit: cover; }
      #${APP_ID} .aifx-dock .aifx-source-tile { order: -2; border-color: rgba(30, 166, 114, 0.55); }
      #${APP_ID} .aifx-dock .aifx-material-status { flex: none; margin: -2px 0 0; }
      /* 输入框：一条标题栏 + 文字区，同视频版块的提示词框 */
      .aifx-dock-prompt { flex: 1; min-height: 0; display: flex; flex-direction: column; border: 1px solid #2c2c2c; border-radius: 8px; background: #1f1f1f; overflow: hidden; }
      .aifx-dock-prompt:focus-within { border-color: #3d3d3d; }
      .aifx-dock-prompt-head { flex: none; height: 30px; display: flex; align-items: center; justify-content: space-between; padding: 0 12px; border-bottom: 1px solid #2c2c2c; font-size: 11px; color: #a8a8a8; }
      .aifx-dock-prompt-head i { margin-right: 8px; font-size: 11px; color: #8d8d8d; }
      #${APP_ID} .aifx-dock textarea.aifx-prompt-input {
        flex: 1; min-height: 0; width: 100%; padding: 9px 12px; box-sizing: border-box; resize: none; outline: none;
        border: 0; border-radius: 0; background: transparent; color: #e8e8e8; font: inherit; font-size: 12px; line-height: 1.5;
      }
      /* 以下数值是照视频版块生成区量的：面板内边距 14/15、行距 10、参数行控件高 28、字 11、
         下拉 #262626 + 1px #343434 圆角 6、生成按钮 104×32 圆角 7、状态字 #7a7a7a、
         上传框 87×59 虚线 #4f4f4f、输入框 #202020 + 1px #353535，标题栏 34 高。 */
      #${APP_ID} { --aifx-dock-h: 300px; }
      #${APP_ID} .aifx-dock { gap: 10px; padding: 14px 15px; }
      #${APP_ID} .aifx-dock .aifx-dock-row { gap: 11px; }
      #${APP_ID} .aifx-dock .aifx-dock-pair { gap: 6px; }
      #${APP_ID} .aifx-dock .aifx-dock-label { font-size: 11px; color: #a9a9a9; }
      #${APP_ID} .aifx-dock .aifx-dock-row select.aifx-select {
        flex: 0 1 134px; width: 134px; min-width: 72px; height: 28px; min-height: 28px; padding: 0 26px 0 8px; box-sizing: border-box;
        border: 1px solid #343434; border-radius: 6px; background-color: #262626; color: #e9e9e9; font-size: 11px; font-weight: 400;
      }
      #${APP_ID} .aifx-dock .aifx-dock-row select.aifx-select.aifx-dock-count { flex: none; width: 56px; min-width: 56px; }
      #${APP_ID} .aifx-dock .aifx-dock-row select.aifx-select.aifx-dock-reach { flex: none; width: 76px; min-width: 76px; }
      #${APP_ID} .aifx-dock[data-mode="restyle"] [data-reach-pair] { display: none; }
      #${APP_ID} .aifx-dock .aifx-dock-row select.aifx-select:disabled { color: #7a7a7a; }
      #${APP_ID} .aifx-dock .aifx-dock-button, #${APP_ID} .aifx-dock .aifx-dock-row2 .aifx-dock-button, #${APP_ID} .aifx-dock .aifx-dock-row2 .aifx-seed-lock[data-action="lock-seed"] {
        height: 28px; min-height: 28px; padding: 0 10px; border-radius: 6px; font-size: 11px; font-weight: 400;
      }
      #${APP_ID} .aifx-dock .aifx-primary { height: 32px; min-height: 32px; min-width: 104px; padding: 0 10px; border-radius: 7px; font-size: 12px; font-weight: 600; }
      /* 生成按钮左边的两个结果按钮和它一样高、一样的字号 */
      #${APP_ID} .aifx-dock .aifx-dock-row > .aifx-dock-button { height: 32px; min-height: 32px; padding: 0 12px; border-radius: 7px; font-size: 12px; font-weight: 500; }
      #${APP_ID} .aifx-dock .aifx-dock-row2 { min-height: 28px; }
      #${APP_ID} .aifx-dock .aifx-dock-note { color: #7a7a7a; font-size: 11px; }
      #${APP_ID} .aifx-dock .aifx-material-board { gap: 10px; padding-top: 10px; border-top: 1px solid #2c2c2c; }
      #${APP_ID} .aifx-dock .nf-upload-dropzone.aifx-reference-zone.aifx-material-add {
        width: 87px !important; min-width: 87px !important; height: 59px !important; min-height: 59px !important;
        border: 1px dashed #4f4f4f !important; border-radius: 8px !important; background: #202020 !important;
      }
      #${APP_ID} .aifx-dock .aifx-material-add .nf-upload-dropzone__title { font-size: 11px !important; font-weight: 400 !important; color: #adadad !important; }
      #${APP_ID} .aifx-dock .aifx-material-tile { width: 59px; height: 59px; }
      #${APP_ID} .aifx-dock .aifx-dock-prompt { border: 1px solid #353535; border-radius: 8px; background: #202020; }
      #${APP_ID} .aifx-dock .aifx-dock-prompt-head { height: 34px; padding: 0 14px; border-bottom: 1px solid #353535; font-size: 11px; font-weight: 500; color: #9f9f9f; }
      #${APP_ID} .aifx-dock textarea.aifx-prompt-input { padding: 12px 14px; font-size: 12px; color: #c9c9c9; }
      /* 输入格子：横排、左对齐，谁也改不了它的排法（传了参考图以后这里被排成竖的，2026-11-26） */
      #${APP_ID} .aifx-dock .aifx-slots { display: flex !important; flex-direction: row !important; align-items: center !important; justify-content: flex-start !important; flex-wrap: nowrap !important; height: 70px; min-height: 70px; box-sizing: border-box; border: 0 !important; border-top: 1px solid #2c2c2c !important; border-radius: 0 !important; background: transparent !important; }
      #${APP_ID} .aifx-dock .aifx-slots > [data-novaflow-ai-prompt-assistant-actions] { display: none !important; }
      #${APP_ID} .aifx-dock .aifx-slot-add[data-source-slot] { order: -2 !important; }
      #${APP_ID} .aifx-dock .aifx-slot-add[data-template-slot], #${APP_ID} .aifx-dock .aifx-template-tile { order: -1 !important; }
      #${APP_ID} .aifx-dock .aifx-slot-add { order: -2; flex: none; width: 87px; height: 59px; padding: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; position: relative; border-radius: 8px; background: #202020; color: #adadad; cursor: pointer; box-sizing: border-box; }
      /* 虚线框画在伪元素上：站里的规则会把这类可点元素自己的描边去掉 */
      #${APP_ID} .aifx-dock .aifx-slot-add:not(.aifx-material-add)::before { content: ""; position: absolute; inset: 0; border: 1px dashed #4f4f4f; border-radius: 8px; pointer-events: none; }
      /* 2026-11-27 用户：特效格子没有鼠标反馈。照视频版块「首帧」格子量的：鼠标放上去只有虚线变绿（#1EA672），字和加号不变 */
      #${APP_ID} .aifx-dock .aifx-slot-add:hover::before { border-color: ${AIFX_ACCENT}; }
      #${APP_ID} .aifx-dock .nf-upload-dropzone.aifx-reference-zone.aifx-material-add:hover { border-color: ${AIFX_ACCENT} !important; }
      /* 两种上传框（素材、参考图）是同一个样子：细加号 + 11 号灰字，同视频版块；共用上传框自带的图标和标题在这里不显示 */
      /* 加号照视频版块量的：12×12 的细十字，下面 2 像素是 11 号字（行高 18）。自己用两根线画，不放「+」字——
         放了字站里会把它换成更大的加号图标，就和视频版块不一样了。 */
      #${APP_ID} .aifx-dock .aifx-slot-plus {
        display: block !important; flex: none !important; width: 12px !important; min-width: 12px !important; max-width: 12px !important; height: 12px !important; min-height: 12px !important; max-height: 12px !important;
        /* 站里给这类框固定了 5 像素行距；视频版块是加号在 14、字在 28，这里各挪一点对上 */
        transform: translateY(2px);
        margin: 0 !important; padding: 0 !important; font-size: 0 !important; line-height: 0 !important;
        background: linear-gradient(#adadad, #adadad) center / 100% 1px no-repeat, linear-gradient(#adadad, #adadad) center / 1px 100% no-repeat !important;
      }
      #${APP_ID} .aifx-dock .aifx-slot-name { display: block; position: relative; top: -1px; font-size: 11px !important; line-height: 18px !important; font-weight: 400 !important; color: #adadad !important; opacity: 1 !important; }
      #${APP_ID} .aifx-dock .aifx-material-add > .nf-upload-dropzone__icon, #${APP_ID} .aifx-dock .aifx-material-add > .nf-upload-dropzone__title { display: none !important; }
      #${APP_ID} .aifx-dock .aifx-material-add { display: flex !important; flex-direction: column !important; align-items: center !important; justify-content: center !important; gap: 2px !important; }
      #${APP_ID} .aifx-dock .aifx-material-add[hidden] { display: none !important; }
      /* 格子统一一个尺寸 87×59（同视频版块的首帧格子）：素材、参考图、上传框都一样大 */
      #${APP_ID} .aifx-dock .aifx-slots .aifx-material-tile { width: 87px; height: 59px; }
      /* 参考图只在「图片加特效」「特效换风格」里用；提醒文字并进上面那行状态，不另占一行把输入框挤小 */
      #${APP_ID} .aifx-dock .aifx-material-status { display: none !important; }
      /* 左侧不折叠：模型选择在上，下面一行一个工具（同工具版块的列表：不带图标，行间一道细线） */
      /* 左侧三行和工具版块的列表一模一样（数值是在工具版块量的，2026-11-27）：行 172×40、上下各留 7、字 13/500 #eaeaea、
         圆角 7；悬停是行内的圆角浅块 #222，不贴分隔线；分隔线在两行正中间，1 像素 #272727，和行一样宽；没有过渡动画。
         工具版块那套样式是按它自己的页面限定的，这里用不上同一个类，只能照数值写。 */
      .aifx-flat { display: flex; flex-direction: column; padding: 0; }
      .aifx-tool-rows { display: flex; flex-direction: column; }
      #${APP_ID} .aifx-tool-row {
        position: relative; display: flex; align-items: center; justify-content: flex-start; flex: none;
        width: 100%; height: 40px; min-height: 40px; max-height: 40px; margin: 7px 0; padding: 0 12px; box-sizing: border-box;
        border: 0; border-radius: 7px; background: transparent; color: #eaeaea; font-size: 13px; font-weight: 500; line-height: 1.2; text-align: left;
        cursor: pointer; transition: none; overflow: visible;
      }
      #${APP_ID} .aifx-tool-row::after { content: ""; position: absolute; left: 0; right: 0; bottom: -8px; height: 1px; background: #272727; pointer-events: none; }
      #${APP_ID} .aifx-tool-row:hover:not(:disabled), #${APP_ID} .aifx-tool-row:active:not(:disabled) { background: #222222; }
      #${APP_ID} .aifx-tool-row:disabled { color: #7a7a7a; cursor: default; }
      /* 模型选择排进参数行，在数量前面 */
      #${APP_ID} .aifx-dock .aifx-dock-model { flex: 0 1 auto; min-width: 0; margin: 0 !important; height: 28px; }
      /* 外壳和里面的框一样高（28），不留上下各 1 像素，和「数量」那个框的上下边对齐 */
      #${APP_ID} .aifx-dock .aifx-dock-model .aifx-material-model, #${APP_ID} .aifx-dock .aifx-dock-model .aifx-material-model .nf-xiaotao-brains { height: 28px; min-height: 28px; max-height: 28px; margin: 0 !important; box-sizing: border-box; }
      #${APP_ID} .aifx-dock .aifx-dock-model #aifx-material-model.aifx-material-model .nf-xiaotao-brains .nf-xiaotao-model-trigger { height: 26px !important; min-height: 26px !important; }
      #${APP_ID} .aifx-dock .aifx-dock-model #aifx-material-model.aifx-material-model .nf-xiaotao-model-trigger .nf-xiaotao-model-name { line-height: 24px !important; }
      /* 下拉箭头和旁边「数量」那种下拉框是同一个（站里统一的细箭头 10×6，离右边 10），不用它自带的那个大一号的 */
      #${APP_ID} .aifx-dock .aifx-dock-model #aifx-material-model.aifx-material-model .nf-xiaotao-brains .nf-xiaotao-model-trigger::after { content: none !important; display: none !important; }
      #${APP_ID} .aifx-dock .aifx-dock-model #aifx-material-model.aifx-material-model .nf-xiaotao-brains .nf-xiaotao-model-trigger { background-color: #262626 !important; background-image: url(\"data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 10 6%27%3E%3Cpath d=%27M1 1l4 4 4-4%27 fill=%27none%27 stroke=%27rgba(238,244,252,0.68)%27 stroke-width=%271.35%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27/%3E%3C/svg%3E\") !important; background-repeat: no-repeat !important; background-position: right 10px center !important; background-size: 10px 6px !important; }
      #${APP_ID} .aifx-dock .aifx-dock-model .aifx-material-engine-label { flex: none; margin: 0; font-size: 11px; color: #a9a9a9; }
      #${APP_ID} .aifx-dock .aifx-dock-model .aifx-material-model { flex: 0 1 150px; width: 150px; min-width: 96px; margin: 0; }
      #${APP_ID} .aifx-dock .aifx-dock-model #aifx-material-model.aifx-material-model .nf-xiaotao-brains .nf-xiaotao-model-trigger { height: 28px; min-height: 28px; border-radius: 6px; }
      #${APP_ID} .aifx-dock .aifx-dock-model #aifx-material-model.aifx-material-model .nf-xiaotao-model-trigger .nf-xiaotao-model-name { font-size: 11px; line-height: 26px; }
      #${APP_ID} .aifx-tool-row:disabled { color: #7a7a7a; cursor: default; }
      /* 类型小标：一种资源一种颜色，资源列表和输入格子里是同一套 */
      .aifx-kind { display: inline-block; flex: none; margin-right: 5px; padding: 0 4px; border-radius: 3px; font-size: 10px; line-height: 14px; font-weight: 500; vertical-align: 1px; color: #111; background: #9a9a9a; }
      .aifx-kind[data-kind="icon"] { background: #7fb2ff; }
      .aifx-kind[data-kind="motion"] { background: #f0b35a; }
      .aifx-kind[data-kind="clip"] { background: #4fd3a0; }
      .aifx-kind[data-kind="layer"] { background: #c9a0ff; }
      .aifx-kind[data-kind="preset"] { background: #ff9bb3; }
      .aifx-kind[data-kind="upload"] { background: #cfd3d8; }
      .aifx-kind[data-kind="project"] { background: #e8cf6a; }
      /* 格子里：类型小标盖在左上角，尺寸 / 名字那条留在底部 */
      #${APP_ID} .aifx-dock .aifx-slots .aifx-material-tile-label { top: 0; display: flex; flex-direction: column; justify-content: flex-end; }
      #${APP_ID} .aifx-dock .aifx-slots .aifx-material-tile-index .aifx-kind { position: absolute; left: 3px; top: 3px; margin: 0; line-height: 14px; }
      /* 底下那行尺寸 / 名字居中，长了省略 */
      #${APP_ID} .aifx-dock .aifx-slots .aifx-material-tile-index { text-align: center; text-overflow: ellipsis; }
      /* 模式页签和看法切换照视频版块「文生 / 图生」那排量的：条高 38、离画板顶 7、底 #161616 描边 #333 圆角 9、内边距 4、间距 3；
         页签高 28、11 号字 500、圆角 5，选中是 rgb(28,65,54) 底 + rgb(164,233,212) 字，没选中 #a0a0a0。
         模式页签的位置也和视频版块那排一样（离画板左边 244）；看法切换在它左边。 */
      #${APP_ID} .aifx-modes, #${APP_ID} .aifx-board-view { top: 7px; height: 38px; box-sizing: border-box; align-items: center; gap: 3px; padding: 4px; border: 1px solid #333333; border-radius: 9px; background: #161616; }
      /* 模式页签在画板正中（画板 = 去掉右侧资源列表那一列），窗口多宽都居中 */
      #${APP_ID} .aifx-modes { left: calc((100% - var(--aifx-res-w)) / 2); transform: translateX(-50%); }
      #${APP_ID} .aifx-board-view { left: auto; right: calc(var(--aifx-res-w) + 7px); }
      #${APP_ID} .aifx-board-view button:disabled { color: #5e5e5e; cursor: default; background: transparent; }
      /* 视频加特效的「提前 / 延后」放在生成区状态行右边，不挤画板上方 */
      #${APP_ID} .aifx-dock .aifx-board-nudge { flex: none; margin: 0; padding: 0; box-shadow: none; gap: 4px; }
      #${APP_ID} .aifx-dock .aifx-board-nudge button { height: 28px; padding: 0 10px; border: 0; border-radius: 6px; background: #272727; color: #e0e0e0; font-size: 11px; cursor: pointer; }
      #${APP_ID} .aifx-dock .aifx-board-nudge button:hover { background: #303030; }
      #${APP_ID} .aifx-modes button, #${APP_ID} .aifx-board-view button { height: 28px; min-height: 28px; padding: 4px 8px; border: 0; border-radius: 5px; background: transparent; color: #a0a0a0; font-size: 11px; font-weight: 500; }
      #${APP_ID} .aifx-modes button:hover:not(:disabled), #${APP_ID} .aifx-board-view button:hover { background: #1f1f1f; color: #d8d8d8; }
      #${APP_ID} .aifx-modes button[data-active="1"], #${APP_ID} .aifx-board-view button[data-active="1"] { background: rgb(28, 65, 54); color: rgb(164, 233, 212); }
      /* 画板背景同视频版块：一整块 #242424，不要点阵 */
      body.novaflow-aifx-open #${APP_ID}.is-open .aifx-main::before { background: #242424 !important; }
      /* 拖到格子上时亮一圈绿边（上传框和已经放了东西的格子都一样） */
      #${APP_ID} .aifx-dock .aifx-slots .is-drop-target { position: relative; }
      #${APP_ID} .aifx-dock .aifx-slots .is-drop-target::after { content: ""; position: absolute; inset: 0; border: 1px dashed ${AIFX_ACCENT}; border-radius: 8px; pointer-events: none; z-index: 4; box-sizing: border-box; }
      .aifx-res-card[draggable="true"] { -webkit-user-drag: element; }
      .aifx-resources {
        position: absolute; top: 0; right: 0; bottom: 0; z-index: 6;
        width: calc(var(--aifx-res-w) - 10px);
        display: flex; flex-direction: column; min-height: 0;
        background: #161616; border-radius: 10px; overflow: hidden;
        box-shadow: inset 0 0 0 1px transparent;
      }
      /* 2026-12-14 用户：拖进资源列表的提示要和其他版块一样，是绿色虚线（站内统一的 1px dashed #1ea672） */
      .aifx-resources::after { content: ''; position: absolute; inset: 0; z-index: 3; display: none; box-sizing: border-box; border: 1px dashed #1ea672; border-radius: inherit; pointer-events: none; }
      .aifx-resources.is-dragover::after { display: block; }
      .aifx-resources-head { flex: none; height: 57px; display: flex; align-items: center; gap: 6px; padding: 0 12px; }
      .aifx-resources-title { font-size: 11px; color: #c5c5c5; }
      .aifx-resources-count { font-size: 11px; color: #8d8d8d; margin-right: auto; }
      #${APP_ID} .aifx-resources-upload { flex: none; height: 28px; min-height: 28px; padding: 0 10px; font-size: 11px; font-weight: 400; }
      .aifx-resources-list { flex: 1; min-height: 0; overflow-y: auto; padding: 0 8px 10px; display: flex; flex-direction: column; gap: 6px; scrollbar-width: thin; scrollbar-color: #3a3a3a transparent; }
      .aifx-resources-empty { position: absolute; left: 0; right: 0; top: 50%; text-align: center; font-size: 11px; color: #8d8d8d; pointer-events: none; }
      .aifx-resources-empty[hidden] { display: none; }
      .aifx-res-card { position: relative; flex: none; display: flex; align-items: center; gap: 8px; padding: 6px; border-radius: 6px; background: #1d1d1d; cursor: pointer; }
      .aifx-res-card:hover { background: #242424; }
      .aifx-res-card[data-current="1"] { background: #232323; }
      .aifx-res-card[data-active="1"] { box-shadow: inset 2px 0 0 ${AIFX_ACCENT}; }
      .aifx-res-thumb { flex: none; width: 48px; height: 48px; border-radius: 4px; overflow: hidden; background: #000; }
      .aifx-res-thumb canvas { display: block; width: 100%; height: 100%; }
      .aifx-res-text { flex: 1; min-width: 0; }
      .aifx-res-name { font-size: 11px; font-weight: 500; color: #e5ebf2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.3; }
      .aifx-res-meta { margin-top: 3px; font-size: 11px; color: #8d8d8d; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.3; }
      #${APP_ID} .aifx-res-x { position: absolute; top: 4px; right: 4px; width: 18px; height: 18px; padding: 0; border: 0; border-radius: 4px; background: rgba(0,0,0,0.62); color: #fff; font-size: 12px; line-height: 18px; cursor: pointer; opacity: 0; transition: opacity .12s; }
      .aifx-res-card:hover .aifx-res-x { opacity: 1; }
      #${APP_ID} .aifx-res-x:hover { background: #3a3a3a; }
      /* 三个模式，同视频版块画板上方那排（文生 / 图生…）；看法切换排在它右边 */
      .aifx-modes { position: absolute; left: 12px; top: 12px; z-index: 5; display: flex; gap: 2px; padding: 4px; border-radius: 8px; background: #161616; }
      #${APP_ID} .aifx-modes button { height: 26px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: #b4b4b4; font-size: 11px; cursor: pointer; white-space: nowrap; }
      #${APP_ID} .aifx-modes button:hover:not(:disabled) { color: #fff; background: #242424; }
      #${APP_ID} .aifx-modes button[data-active="1"] { background: rgba(30, 166, 114, 0.26); color: #fff; }
      .aifx-board-view { position: absolute; left: 286px; top: 12px; z-index: 5; display: flex; gap: 2px; padding: 4px; border-radius: 8px; background: #161616; }
      .aifx-board-view[hidden] { display: none; }
      /* 在画板（preview-wrap）里面靠右上；外观由品牌运行时按视频版块那条缩放栏统一 */
      .aifx-board-zoom { position: absolute; top: 12px; right: 12px; z-index: 5; display: flex; align-items: center; gap: 2px; padding: 4px; border-radius: 8px; background: #161616; }
      .aifx-board-zoom span { min-width: 46px; text-align: center; font-size: 11px; color: #c5c5c5; }
      #${APP_ID} .aifx-board-zoom button { height: 26px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: #b4b4b4; font-size: 11px; cursor: pointer; }
      #${APP_ID} .aifx-board-zoom button:hover { color: #fff; background: #242424; }
      #${APP_ID} .aifx-board-zoom button[data-active="1"] { color: #6f7479; }
      .aifx-board-nudge { display: flex; align-items: center; gap: 2px; margin-left: 8px; padding-left: 8px; box-shadow: inset 1px 0 0 #2c2c2c; }
      .aifx-board-nudge[hidden] { display: none; }
      .aifx-board-nudge span { min-width: 56px; text-align: center; font-size: 11px; color: #c5c5c5; }
      #${APP_ID} .aifx-board-view button { height: 26px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: #b4b4b4; font-size: 11px; cursor: pointer; }
      #${APP_ID} .aifx-board-view button:hover { color: #fff; background: #242424; }
      #${APP_ID} .aifx-board-view button[data-active="1"] { background: rgba(30, 166, 114, 0.26); color: #fff; }
    `
    document.head.appendChild(style)
  }

  const mount = () => {
    uiTraceCurrent('AifxRuntimeOverlayMount', { phase: 'mount' })
    installStyle()
    let root = document.getElementById(APP_ID)
    if (!root) {
      root = document.createElement('div')
      root.id = APP_ID
      root.innerHTML = `
        <aside class="aifx-side">
          <div class="aifx-panel">
            <div class="aifx-flat" data-aifx-flat>
              <div class="aifx-tool-rows">
                <button class="aifx-tool-row" type="button" data-action="tool-template-library" title="存过的模板，点一个放进资源列表">模板库</button>
                <button class="aifx-tool-row" type="button" data-action="open-style-library" title="现成的风格，选了就排进参考图那一行">风格库</button>
              </div>
            </div>
            <!-- 旧的「特效模板」上传区：素材现在进右侧资源列表，这几样留着只为老代码读写不落空 -->
            <div class="aifx-hidden" data-legacy-template>
              <div data-template-zone><div data-template-preview></div><span data-template-empty></span><div data-template-meta></div></div>
              <button data-action="clear-template" type="button">清空</button>
            </div>
          </div>
        </aside>
        <main class="aifx-main">
          <header class="aifx-header">
            <div>
              <div class="aifx-title">AI 特效</div>
              <div class="aifx-subtitle" data-aifx-subtitle>把一段黑底特效换成另一种属性，形态跟着材质重建。</div>
            </div>
          </header>
          <section class="aifx-preview-wrap">
            <canvas class="aifx-preview-grid" data-preview-grid></canvas>
            <canvas class="aifx-preview-canvas" data-preview></canvas>
            <div class="aifx-notice" data-aifx-notice role="status" aria-live="polite"></div>
            <div class="aifx-preview-status" data-preview-status data-tone="idle" role="status" aria-live="polite" aria-atomic="true">
              <span class="aifx-preview-status-title" data-preview-status-title>等待素材</span>
              <span class="aifx-preview-status-detail" data-preview-status-detail>上传一段黑底特效动画，或载入内置模板。</span>
            </div>
          </section>
          <div class="aifx-modes" data-modes>
            <button type="button" data-mode="picture" title="有一张图：写一句话，让图上出现你要的特效（出来的是单独一层）">图片加特效</button>
            <button type="button" data-mode="video" title="有一段视频：写一句话，给视频里的动作加特效（出来的是单独一层，原视频不变）">视频加特效</button>
            <button type="button" data-mode="restyle" title="有一段黑底特效：配合描述、参考图或风格库，换成另一种风格">特效换风格</button>
          </div>
          <div class="aifx-board-view" data-board-view hidden>
            <button type="button" data-board-view-pick="overlay"></button>
            <button type="button" data-board-view-pick="effect" title="只看生成出来的特效这一层">结果</button>
          </div>
          <section class="aifx-candidates" data-candidates hidden></section>
          <section class="aifx-dock" data-dock>
            <div class="aifx-dock-row">
              <span class="aifx-dock-pair aifx-hidden" data-source-kind-row>
                <span class="aifx-dock-label">素材</span>
                <select class="aifx-select" data-source-kind title="软件按放进来的素材自己认：一张图 = 在图上做特效；动作视频 = 生成一层跟着动作走的特效，原视频不会被画进去；黑底特效 = 把这段特效换成别的材质。视频认错了可以在这里改。">
                  <option value="" disabled>未放素材</option>
                  <option value="icon">一张图（按描述做特效）</option>
                  <option value="motion">动作视频（出跟随特效层）</option>
                  <option value="clip">黑底特效（换材质）</option>
                </select>
              </span>
              <span class="aifx-dock-pair aifx-dock-model aifx-material-engine" data-aifx-material-engine>
                <div class="aifx-material-engine-label" title="用来读风格参考图材质的模型；生成特效用的模型不在这里选">识图模型</div>
                <div id="aifx-material-model" class="aifx-material-model nf-xiaotao-model-host" data-aifx-material-model><div class="nf-xiaotao-brains" data-aifx-material-model-slot></div></div>
              </span>
              <span class="aifx-dock-pair">
                <span class="aifx-dock-label">数量</span>
                <select class="aifx-select aifx-dock-count" data-action="candidates" title="一次生成几个，各自成为资源列表里的一条">
                  <option value="1">1</option><option value="2" selected>2</option><option value="3">3</option><option value="4">4</option>
                </select>
              </span>
              <span class="aifx-dock-pair" data-reach-pair>
                <span class="aifx-dock-label" title="特效能做多大：主体四周留给特效的空间。特效超出这个范围才会被切；要冲出画面的效果选「很宽」">范围</span>
                <select class="aifx-select aifx-dock-reach" data-action="reach" title="特效能做多大：主体四周留给特效的空间。特效超出这个范围才会被切；要冲出画面的效果选「很宽」">
                  <option value="0.8">紧贴</option><option value="0.6" selected>标准</option><option value="0.4">宽</option><option value="0.28">很宽</option>
                </select>
              </span>
              <span class="aifx-dock-pair aifx-hidden" data-icon-row>
                <span class="aifx-dock-label">动作</span>
                <select class="aifx-select" data-icon-motion title="素材是一张图时用：软件按你那句话挑的动作；不对可以在这里换，或选「直接画」不用效果库"><option value="">自动（按一句话挑）</option></select>
              </span>
              <span class="aifx-dock-spacer"></span>
              <button class="aifx-button aifx-dock-button" data-action="send-result-skeleton" type="button" hidden title="把正在看的这一版特效（透明序列帧，空边已裁）送进骨骼动画的图片文件夹，在那边写入动画">送到骨骼动画</button>
              <button class="aifx-button aifx-dock-button" data-action="save-result-template" type="button" hidden title="把正在看的这一版特效存进模板库，以后当素材直接取用">存入模板库</button>
              <button class="aifx-primary" data-action="generate" type="button">生成特效</button>
            </div>
            <div class="aifx-dock-row aifx-dock-row2">
              <div class="aifx-dock-progress" data-preview-progress hidden>
                <div class="aifx-dock-progress-head"><span data-dock-progress-text></span><button class="aifx-preview-progress-cancel" data-action="cancel-generate" type="button" title="任务中止" aria-label="任务中止">任务中止</button></div>
                <div class="aifx-preview-progress-track"><div class="aifx-preview-progress-fill" data-preview-progress-fill></div></div>
              </div>
              <div class="aifx-dock-note"><span data-template-detected></span><span data-effect-type></span><span data-aifx-material-credit></span><span data-aifx-material-settlement></span></div>
              <span class="aifx-board-nudge aifx-hidden" data-board-nudge hidden>
                <button type="button" data-board-nudge-step="-1" title="特效整体提前 1 帧">提前</button>
                <span data-board-nudge-value>0 帧</span>
                <button type="button" data-board-nudge-step="1" title="特效整体延后 1 帧">延后</button>
              </span>
              <button class="aifx-seed-lock aifx-hidden" data-action="lock-seed" type="button" hidden></button>
            </div>
            <div class="aifx-material-board aifx-slots" data-material-board data-novaflow-runtime-ignore="1">
              <div class="aifx-material-items" data-material-items></div>
              <div class="nf-upload-dropzone nf-upload-dropzone--small aifx-reference-zone aifx-material-add" data-nf-upload-dropzone="1" data-action="pick-style" data-style-zone title="上传一张风格 / 纹理参考图；也可以在左侧风格库里选" aria-label="上传风格参考图">
                <span class="aifx-slot-plus"></span><span class="aifx-slot-name">风格</span>
              </div>
            </div>
            <div class="aifx-material-status" data-material-status></div>
            <div class="aifx-dock-prompt" data-novaflow-runtime-ignore="1">
              <div class="aifx-dock-prompt-head"><span><i class="fas fa-pen" aria-hidden="true"></i>特效描述</span><span data-prompt-count>0 / 400</span></div>
              <textarea id="novaflow-aifx-prompt-supplement" class="aifx-prompt-input" data-action="prompt-supplement" maxlength="400" placeholder="一句话说要什么特效。例：被火属性技能击中"></textarea>
            </div>
          </section>
          <section class="aifx-timeline">
            <button class="aifx-button aifx-icon-button" data-action="play" type="button" title="播放" aria-label="播放"><i class="fas fa-play" aria-hidden="true"></i></button>
            <input data-action="timeline" type="range" min="0" max="0" value="0">
            <div data-frame-label>0 / 0</div>
          </section>
          <aside class="aifx-resources" data-resources>
            <div class="aifx-resources-head">
              <span class="aifx-resources-title">资源列表</span><span class="aifx-resources-count" data-resources-count>0</span>
              <button class="aifx-button aifx-resources-upload" data-action="pick-template" type="button" title="一张图、一段黑底特效动画（MP4 / WebM / GIF）或一组 PNG 序列帧；也可以直接拖进来">上传资源</button>
            </div>
            <div class="aifx-resources-list" data-resources-list></div>
            <div class="aifx-resources-empty" data-resources-empty>暂无内容</div>
          </aside>
        </main>
        <div class="aifx-library" data-library data-novaflow-runtime-ignore="1" hidden>
          <div class="aifx-library-panel">
            <div class="aifx-library-head">
              <div class="aifx-library-title" data-library-title>模板库</div>
              <div class="aifx-library-actions">
                <button class="aifx-library-btn aifx-library-close" data-action="close-library" type="button" title="关闭" aria-label="关闭">×</button>
              </div>
            </div>
            <div class="aifx-library-body" data-library-body></div>
            <div class="aifx-library-save" data-library-save hidden>
              <div class="aifx-library-save-box">
                <div class="aifx-library-save-title">存储模板</div>
                <div class="aifx-library-save-body">
                  <div class="aifx-library-save-hint">请输入模板名称</div>
                  <input class="aifx-library-save-input" data-library-save-name type="text" maxlength="40">
                  <div class="aifx-library-save-actions">
                <button class="aifx-library-btn" data-action="library-save-cancel" type="button">取消</button>
                <button class="aifx-library-btn is-primary" data-action="library-save-confirm" type="button">保存</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <input class="aifx-hidden" data-template-input type="file" multiple accept="video/mp4,video/webm,image/gif,image/apng,image/png,image/jpeg,image/webp,.json,.atlas" aria-label="上传特效素材：底图（一张图）、视频（动作视频或黑底特效）、PNG 序列帧，或旧游戏的 Spine 工程（.json + .atlas + 图集图片）">
        <input class="aifx-hidden" data-style-input type="file" multiple accept="image/*" aria-label="上传风格参考图">
      `
      document.body.appendChild(root)
      wireUi(root)
    }
    state.mounted = true
    state.refs.root = root
    return root
  }

  const updateShellInset = (trigger) => {
    let top = 58
    let shellLeft = HOST_LEFT_FRAME_LEFT
    let shellWidth = HOST_LEFT_FRAME_WIDTH
    let contentInset = HOST_LEFT_CONTENT_INSET
    let sideOffset = 142
    let hasSecondaryEntryMetrics = false

    const leftColumn =
      document.querySelector('[data-novaflow-left-column="1"]') ||
      document.querySelector('.novaflow-app .nf-app-body > div:first-child')
    const hostShell =
      document.querySelector('[data-novaflow-left-content-shell="1"]') ||
      document.querySelector('[data-novaflow-left-content-root="1"]')
    const columnRect = leftColumn instanceof HTMLElement ? leftColumn.getBoundingClientRect() : null
    const shellRect = hostShell instanceof HTMLElement ? hostShell.getBoundingClientRect() : null
    if (columnRect && Number.isFinite(columnRect.left) && Number.isFinite(columnRect.right) && columnRect.width > 240) {
      const columnPaddingLeft = leftColumn instanceof HTMLElement ? Number.parseFloat(getComputedStyle(leftColumn).paddingLeft || '0') : 0
      const railWidth = Number.isFinite(columnPaddingLeft) && columnPaddingLeft > HOST_LEFT_CONTENT_INSET
        ? Math.max(0, Math.round(columnPaddingLeft - HOST_LEFT_CONTENT_INSET))
        : HOST_LEFT_FRAME_LEFT
      shellLeft = Math.max(0, Math.round(columnRect.left + railWidth))
      shellWidth = Math.max(240, Math.round(columnRect.right - shellLeft))
    } else if (shellRect && Number.isFinite(shellRect.left) && Number.isFinite(shellRect.width) && shellRect.width > 240) {
      shellLeft = Math.max(0, Math.round(shellRect.left - HOST_LEFT_CONTENT_INSET))
      shellWidth = Math.max(240, Math.round(shellRect.width + HOST_LEFT_CONTENT_INSET * 2))
    }
    if (shellRect && Number.isFinite(shellRect.left)) {
      contentInset = Math.max(0, Math.round(shellRect.left - shellLeft))
    }

    const topbarRect = (() => {
      const bar = document.querySelector('.nf-topbar')
      const rect = bar instanceof HTMLElement ? bar.getBoundingClientRect() : null
      if (rect && rect.top <= 2 && rect.height >= 40 && rect.height <= 90) return rect
      return Array.from(document.body.children)
        .map((element) => (element instanceof HTMLElement ? element.getBoundingClientRect() : null))
        .find((candidate) => candidate && candidate.top <= 2 && candidate.height >= 40 && candidate.height <= 90)
        || null
    })()
    if (topbarRect) {
      // Floor, so a fractional bottom makes the shell start a hair early and
      // tuck under the bar instead of leaving a gap under it.
      top = Math.max(50, Math.min(90, Math.floor(topbarRect.bottom)))
    }

    const secondaryEntries = [findButtonsByText(isParticleEffectLabel)[0], findButtonsByText(isAiEffectLabel)[0]]
      .filter((element) => element instanceof HTMLElement)
      .map((element) => element.getBoundingClientRect())
      .filter((rect) => Number.isFinite(rect.left) && Number.isFinite(rect.right) && rect.width > 20)
    if (secondaryEntries.length) {
      hasSecondaryEntryMetrics = true
      const bottom = Math.max(...secondaryEntries.map((rect) => rect.bottom))
      if (Number.isFinite(bottom)) sideOffset = Math.max(0, Math.round(bottom - top))
    }

    const source =
      trigger instanceof Element && trigger !== document.body && trigger !== document.documentElement
        ? trigger
        : findButtonsByText(isAiEffectLabel)[0]
    if (!hasSecondaryEntryMetrics && source instanceof Element) {
      const rect = source.getBoundingClientRect()
      if (Number.isFinite(rect.bottom)) sideOffset = Math.max(88, Math.round(rect.bottom - top))
    }
    if (!hasSecondaryEntryMetrics && source instanceof Element) {
      const rect = source.getBoundingClientRect()
      if (Number.isFinite(rect.bottom)) sideOffset = Math.max(88, Math.round(rect.bottom - top))
    }

    const shellRight = shellLeft + shellWidth
    state.shellInset = { top, shellLeft, shellWidth, shellRight, sideOffset }
    const panelWidth = Math.max(240, Math.min(HOST_LEFT_PANEL_WIDTH, shellWidth))
    const root = state.refs.root
    if (root instanceof HTMLElement) {
      root.style.setProperty('--aifx-shell-top', `${top}px`)
      root.style.setProperty('--aifx-shell-left', `${shellLeft}px`)
      root.style.setProperty('--aifx-shell-width', `${shellWidth}px`)
      root.style.setProperty('--aifx-panel-width', `${panelWidth}px`)
      root.style.setProperty('--aifx-content-inset', `${contentInset}px`)
      root.style.setProperty('--aifx-side-offset', `${sideOffset}px`)
      root.style.setProperty('--aifx-shield-offset', `${sideOffset}px`)
    }
  }

  const syncSectionOpen = (root = state.refs.root) => {
    if (!(root instanceof HTMLElement)) return
    for (const section of Array.from(root.querySelectorAll('[data-aifx-section]'))) {
      if (!(section instanceof HTMLElement)) continue
      const key = section.getAttribute('data-aifx-section') || ''
      const open = state.sectionOpen?.[key] === true
      const toggle = section.querySelector('[data-section-toggle]')
      const chevron = section.querySelector('[data-section-chevron]')
      const body = section.querySelector('[data-section-body]')
      if (body instanceof HTMLElement) body.hidden = !open
      if (AIFX_LEFT_PANEL_ACCORDION?.syncExpanded) {
        AIFX_LEFT_PANEL_ACCORDION.syncExpanded(section, toggle, body, chevron, open)
        if (chevron instanceof HTMLElement) chevron.classList.add('aifx-section-chevron')
        continue
      }
      section.setAttribute('data-open', open ? '1' : '0')
      if (toggle instanceof HTMLElement) toggle.setAttribute('aria-expanded', open ? 'true' : 'false')
      if (chevron instanceof HTMLElement) {
        chevron.classList.toggle('fa-chevron-down', open)
        chevron.classList.toggle('fa-chevron-right', !open)
      }
      if (body instanceof HTMLElement) {
        if (open) body.style.removeProperty('display')
        else body.style.setProperty('display', 'none', 'important')
      }
    }
  }

  const setStatus = (status, detail) => {
    state.status = (window.NovaFlowNeutralText || String)(status)
    state.detail = (window.NovaFlowNeutralText || String)(detail || '')
    // 2026-11-27 用户：报错怎么在上面（压在模式页签那一行、读不全）。出错和「已…」这类结果用页面通知说，
    // 样子和动画版块自己的通知一样；画板顶上那一行不再放任何状态、进度或报错。
    if (state.status === '出错了' || /^已/.test(state.status) || /^已导出/.test(state.detail)) {
      showNotice([state.status === '出错了' ? '' : state.status, state.detail.replace(/^AI 特效：/, '')].filter(Boolean).join('：') || state.status, state.status === '出错了' ? 'error' : 'ok')
    }
    refreshUi()
  }
  let noticeTimer = 0
  const showNotice = (text, kind) => {
    const el = state.refs && state.refs.notice
    if (!el || !text) return
    el.textContent = text
    el.dataset.kind = kind || ''
    el.dataset.show = '1'
    clearTimeout(noticeTimer)
    // A long reason stays up long enough to be read through.
    noticeTimer = setTimeout(() => { el.dataset.show = '' }, kind === 'error' ? Math.max(6000, text.length * 150) : 4000)
  }

  // Decode a clip into canvases once, so scrubbing and the compare view never
  // pay for a seek. Capped because a long source would otherwise pin a few
  // hundred full-size bitmaps in memory for a preview nobody scrubs that far.
  const MAX_PREVIEW_FRAMES = 96

  // A file written by MediaRecorder (which is what the 序列帧 path produces, and
  // what a screen recorder hands over) carries no duration in its header: the
  // element reports Infinity, or a single frame's worth. Seeking far past the
  // end makes the decoder walk to the last cluster and fill the real duration
  // in. Without this a twelve-frame sequence decoded as one frame.
  const SHORT_CLIP_SEC = 0.25
  const resolveClipDuration = (video) => new Promise((resolve) => {
    const initial = Number(video.duration)
    if (Number.isFinite(initial) && initial > SHORT_CLIP_SEC) return resolve(initial)
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      video.removeEventListener('timeupdate', onTick)
      video.removeEventListener('seeked', onTick)
      const found = Number(video.duration)
      try { video.currentTime = 0 } catch (_) {}
      resolve(Number.isFinite(found) && found > 0 ? found : initial)
    }
    const onTick = () => {
      const found = Number(video.duration)
      if (Number.isFinite(found) && found > 0 && found !== initial) finish()
    }
    const timer = window.setTimeout(finish, 2000)
    video.addEventListener('timeupdate', onTick)
    video.addEventListener('seeked', onTick)
    try { video.currentTime = 1e101 } catch (_) { finish() }
  })

  const decodeClipFrames = (url, { fps = PREVIEW_FPS, max = MAX_PREVIEW_FRAMES } = {}) => new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.src = url
    const frames = []
    const fail = () => reject(new Error('AI 特效：素材解码失败'))
    video.onerror = fail
    video.onloadedmetadata = async () => {
      const duration = await resolveClipDuration(video)
      if (!Number.isFinite(duration) || duration <= 0) return fail()
      const count = Math.max(1, Math.min(max, Math.round(duration * fps)))
      const canvasWidth = video.videoWidth || 512
      const canvasHeight = video.videoHeight || 512
      let index = 0
      const seekNext = () => {
        if (index >= count) {
          resolve({ frames, width: canvasWidth, height: canvasHeight, duration })
          return
        }
        // Sample at frame centres: seeking to exactly `duration` lands past the
        // last frame on some decoders and yields a blank grab.
        video.currentTime = Math.min(duration - 1e-3, ((index + 0.5) / count) * duration)
      }
      video.onseeked = () => {
        const canvas = document.createElement('canvas')
        canvas.width = canvasWidth
        canvas.height = canvasHeight
        canvas.getContext('2d').drawImage(video, 0, 0, canvasWidth, canvasHeight)
        frames.push(canvas)
        index += 1
        seekNext()
      }
      seekNext()
    }
  })

  const SHAPES = () => window.NovaFlowAifxShapeDetect || null

  // Feed the detector small frames: it reduces everything to a 64x64 grid
  // anyway, and reading 640x640 ImageData for a whole clip is pure cost.
  const detectShape = (frames) => {
    const shapes = SHAPES()
    if (!shapes || !frames.length) return null
    const probe = document.createElement('canvas')
    probe.width = 128
    probe.height = 128
    const context = probe.getContext('2d', { willReadFrequently: true })
    const samples = []
    for (const frame of frames) {
      context.clearRect(0, 0, 128, 128)
      context.drawImage(frame, 0, 0, 128, 128)
      samples.push(context.getImageData(0, 0, 128, 128))
    }
    return shapes.analyse(samples)
  }

  const currentLifecycleClause = () => {
    const shapes = SHAPES()
    const entry = shapes && shapes.LIFECYCLES[state.lifecycle]
    return entry ? entry.clause : ''
  }

  const currentShape = () => {
    if (state.customShape && state.customShape.archetype === state.shapeArchetype) return state.customShape.shape
    const shapes = SHAPES()
    const entry = shapes && shapes.ARCHETYPES[state.shapeArchetype]
    return entry ? entry.shape : ''
  }

  // The wording used when a reference image is supplying the material.
  const currentPlainShape = () => {
    if (state.customShape && state.customShape.archetype === state.shapeArchetype) return state.customShape.plainShape
    const shapes = SHAPES()
    const entry = shapes && shapes.ARCHETYPES[state.shapeArchetype]
    return entry ? (entry.plainShape || entry.shape) : ''
  }

  // The upload boxes show their own content: the clip loops inside the box and
  // the file name sits under it in normal flow.
  const syncDropzonePreview = (zone, host, entry, build) => {
    if (!zone || !host) return
    const filled = entry ? '1' : '0'
    if (zone.getAttribute('data-filled') !== filled) zone.setAttribute('data-filled', filled)
    const key = entry ? String(entry.objectUrl || '') : ''
    if (host.getAttribute('data-preview-src') === key) return
    host.setAttribute('data-preview-src', key)
    for (const media of Array.from(host.querySelectorAll('video'))) {
      media.pause()
      media.removeAttribute('src')
      media.load()
    }
    host.innerHTML = ''
    if (entry) host.appendChild(build(entry))
  }

  const revokeSource = (entry) => {
    if (entry && entry.objectUrl) {
      try { URL.revokeObjectURL(entry.objectUrl) } catch (_) {}
    }
  }

  const setStatusFromState = () => {
    if (state.isGenerating) return
    if (state.result) return setStatus('完成', '已生成 ' + state.resultFrames.length + ' 帧，可直接导出带透明通道的序列。')
    if (state.source && state.icon) return setStatus('就绪', '图标已放好。写一句话说要什么特效，再点生成特效。')
    if (state.source && state.motion) return setStatus('就绪', '动作视频已放好。写一句话说动作上要什么特效，生成出来的是只含特效的一层。')
    if (state.source) return setStatus('就绪', '选好属性后点生成特效。')
    return setStatus(IDLE_STATUS, IDLE_DETAIL)
  }

  const adoptSource = async (blob, fileName, options = {}) => {
    // 图片加特效里手上已经有图：模板制作 / 模板库给过来的模板是放在这张图上的动作，不是换掉这张图
    if (options.kind === 'clip' && !options.keepIcon && !options.resource && state.mode === 'picture' && state.icon) {
      return setIconUserTemplate(blob, fileName)
    }
    const objectUrl = URL.createObjectURL(blob)
    let decoded
    try {
      decoded = await decodeClipFrames(objectUrl)
    } catch (error) {
      URL.revokeObjectURL(objectUrl)
      throw error
    }
    revokeSource(state.source)
    if (!options.keepIcon) clearIcon()
    // 新素材进来前，把现在这份素材的生成结果收回它自己名下；图标换动作（keepIcon）不算换素材，结果留着
    const fresh = !options.keepIcon && !options.resource
    if (fresh) stashResults()
    // 2026-12-03 用户同意改：纯黑背景的人物施法视频放进「视频加特效」，被当成黑底特效自动跳去了「特效换风格」，生成时把角色重画了一遍。
    // 人已经选在「视频加特效」上，新放进来的视频就按动作视频用，不再靠四边黑不黑去猜（猜只在没选过模式时用）
    const chosenVideo = !options.resource && state.mode === 'video'
    const moving = !options.keepIcon && options.kind !== 'clip' && (options.resource ? options.resource.kind === 'motion' : chosenVideo || !isBlackPlate(decoded.frames))
    state.motion = moving ? { offset: options.resource ? Number(options.resource.offset) || 0 : 0 } : null
    const kept = options.keepIcon ? state.candidates : []
    state.source = {
      blob,
      fileName: String(fileName || 'source.mp4'),
      objectUrl,
      width: decoded.width,
      height: decoded.height,
      duration: decoded.duration,
      uploadedName: '',
    }
    state.sourceFrames = decoded.frames
    state.userTemplateId = ''
    state.customShape = null
    const detected = detectShape(decoded.frames)
    state.shapeArchetype = detected ? detected.archetype : 'blob'
    state.shapeAuto = detected ? detected.label : ''
    state.lifecycle = detected ? detected.lifecycle : 'once'
    state.lifecycleAuto = detected ? detected.lifecycleLabel : ''
    state.result = null
    state.resultFrames = []
    state.candidates = kept
    state.selectedCandidate = kept.length ? -1 : 0
    state.playhead = 0
    if (!options.keepIcon) state.mode = moving ? 'video' : 'restyle'
    if (fresh) registerResource({ kind: moving ? 'motion' : 'clip', name: state.source.fileName, file: blob, frame: decoded.frames[Math.floor(decoded.frames.length * 0.35)] || decoded.frames[0], meta: (moving ? '动作 ' : '') + decoded.width + '×' + decoded.height + ' · ' + decoded.frames.length + ' 帧' })
    syncPreviewMode()
    setStatusFromState()
    refreshUi()
    drawPreview()
  }

  // The colour a reference hands to the init, the way a style hands over its
  // accent. Pixels count by how coloured and how bright they are, so a black
  // plate, grey haze and white highlights do not drag it towards grey; the
  // result is pushed to full brightness because the node multiplies it by
  // the source's own luma. A picture with next to no colour in it has none to
  // give and keeps the grey init. `hues` is the same colour in 36 ten-degree hue bins (summing to 1),
  // which tells a read's colour words from colours the picture does not have (pictureRead).
  // ---- Materials by part (Dylan, 2026-11-05) ----
  // One material on a clip of two differently coloured rings painted both rings one colour. With two
  // or more materials the source's coloured parts are found, each part gets one material, the init
  // is repainted part by part in that material's colour, and the prompt names each part's material.
  const HUE_WORDS = [[15, '红'], [45, '橙'], [70, '黄'], [165, '绿'], [200, '青'], [255, '蓝'], [290, '紫'], [345, '粉'], [360, '红']]
  const hueWord = (hue) => HUE_WORDS.find(([limit]) => hue < limit)[1]
  const hueDistance = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d }
  const hsv = (r, g, b) => {
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const span = max - min
    if (!span) return { h: 0, s: 0, v: max / 255 }
    const sector = max === r ? ((g - b) / span + 6) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4
    return { h: sector * 60, s: span / max, v: max / 255 }
  }
  const hexRgb = (hex) => {
    const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''))
    if (!match) return null
    const value = parseInt(match[1], 16)
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
  }
  const hueHex = (hue) => {
    const k = (n) => (n + hue / 60) % 6
    const f = (n) => 1 - Math.max(0, Math.min(k(n), 4 - k(n), 1))
    return '#' + [f(5), f(3), f(1)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
  }
  const PART_MIN_SHARE = 0.12
  const PART_MIN_GAP = 40
  // The source's coloured parts: peaks of its hue histogram, at least 40 degrees apart and each at
  // least 12% of the coloured light, biggest first. White cores and grey haze are not parts.
  const sourceParts = () => {
    const source = state.source
    if (!source || !state.sourceFrames.length) return []
    if (source.parts) return source.parts
    const bins = new Array(36).fill(0)
    try {
      const size = 64
      const probe = document.createElement('canvas')
      probe.width = size
      probe.height = size
      const context = probe.getContext('2d', { willReadFrequently: true })
      const step = Math.max(1, Math.floor(state.sourceFrames.length / 24))
      for (let index = 0; index < state.sourceFrames.length; index += step) {
        context.clearRect(0, 0, size, size)
        context.drawImage(state.sourceFrames[index], 0, 0, size, size)
        const { data } = context.getImageData(0, 0, size, size)
        for (let at = 0; at < data.length; at += 4) {
          const { h, s, v } = hsv(data[at], data[at + 1], data[at + 2])
          if (s < 0.3 || v < 0.2) continue
          bins[Math.floor(h / 10) % 36] += s * v
        }
      }
    } catch { return [] }
    const total = bins.reduce((sum, value) => sum + value, 0)
    if (!total) { source.parts = []; return source.parts }
    const smooth = bins.map((value, index) => value + 0.5 * (bins[(index + 35) % 36] + bins[(index + 1) % 36]))
    const peaks = smooth.map((value, index) => ({ index, value }))
      .filter(({ index, value }) => value > 0 && value >= smooth[(index + 35) % 36] && value >= smooth[(index + 1) % 36])
      .sort((a, b) => b.value - a.value)
    const parts = []
    for (const peak of peaks) {
      const hue = peak.index * 10 + 5
      if (parts.some((part) => hueDistance(part.hue, hue) < PART_MIN_GAP)) continue
      // A part's share is the light within 20 degrees of its peak.
      let share = 0
      for (let offset = -2; offset <= 2; offset += 1) share += bins[(peak.index + offset + 36) % 36]
      share /= total
      if (share < PART_MIN_SHARE) continue
      parts.push({ hue, share, word: hueWord(hue) })
      if (parts.length >= MAX_MATERIALS) break
    }
    source.parts = parts
    return parts
  }

  // Which material goes on which part. In order by default (the biggest part takes @参考图1);
  // 提示词补充 can say otherwise, "红色部分用@参考图2" or "@参考图1 给蓝色", one clause at a time.
  const COLOUR_WORD = /(红|橙|黄|绿|青|蓝|紫|粉)/
  const materialAssignment = (items = materialItems(), supplement = state.supplement) => {
    if (items.length < 2) return null
    const parts = sourceParts()
    if (parts.length < 2) return { parts: [], reason: state.source ? '素材只有一种颜色，多种材质混合使用' : '' }
    const chosen = parts.map((part, index) => index % items.length)
    for (const clause of String(supplement || '').split(/[，,。；;\n]/)) {
      const mention = /@参考图([1-9][0-9]*)/.exec(clause)
      const colour = COLOUR_WORD.exec(clause)
      if (!mention || !colour) continue
      const item = Number(mention[1]) - 1
      const part = parts.findIndex((entry) => entry.word === colour[1])
      if (part >= 0 && item < items.length) chosen[part] = item
    }
    // Each part is repainted in its material's own colour; two parts never share a colour name, or
    // the prompt could not tell them apart.
    const names = new Set()
    const assigned = parts.map((part, index) => {
      const item = items[chosen[index]]
      const own = item.kind === 'preset' ? item.preset.accent : item.entry.accent
      const rgb = hexRgb(own)
      let hue = rgb ? hsv(rgb[0], rgb[1], rgb[2]).h : part.hue
      let colour = rgb && hsv(rgb[0], rgb[1], rgb[2]).s > 0.25 ? own : hueHex(hue)
      for (let turn = 0; names.has(hueWord(hue)) && turn < 6; turn += 1) {
        hue = (hue + 60) % 360
        colour = hueHex(hue)
      }
      names.add(hueWord(hue))
      return { part, item: chosen[index], colour, word: hueWord(hue) }
    })
    return { parts: assigned, reason: '' }
  }
  const assignmentText = (assignment) => !assignment ? ''
    : assignment.parts.length
      ? '按部分分配：' + assignment.parts.map((entry) => '原' + entry.part.word + '色部分 → @参考图' + (entry.item + 1)).join('，')
      : assignment.reason

  // Repaints the source, part by part, in each part's material colour and records it as the clip
  // the init is made from. Pixels outside every part (white cores, grey haze) stay as they are.
  const recolouredSource = async (assignment) => {
    const fps = SEQUENCE_FPS
    const frames = await decodeClipFrames(state.source.objectUrl, { fps, max: 120 })
    const targets = assignment.parts.map((entry) => ({ hue: entry.part.hue, rgb: hexRgb(entry.colour) }))
    for (const canvas of frames.frames) {
      const context = canvas.getContext('2d', { willReadFrequently: true })
      const image = context.getImageData(0, 0, canvas.width, canvas.height)
      const { data } = image
      for (let at = 0; at < data.length; at += 4) {
        const { h, s, v } = hsv(data[at], data[at + 1], data[at + 2])
        if (s < 0.2 || v < 0.06) continue
        let best = null
        for (const target of targets) {
          const distance = hueDistance(h, target.hue)
          if (distance <= PART_MIN_GAP && (!best || distance < best.distance)) best = { target, distance }
        }
        if (!best) continue
        // Brightness kept, colour replaced; the brightest pixels wash towards white as in the node.
        const wash = v * v * v
        for (let channel = 0; channel < 3; channel += 1) {
          const c = best.target.rgb[channel] / 255
          data[at + channel] = Math.round(255 * v * (c + (1 - c) * wash * (1 - s)))
        }
      }
      context.putImageData(image, 0, 0)
    }
    return recordClip(frames.frames, frames.width, frames.height, fps)
  }

  /**
   * 视频加特效给模型看的动作：主体变成一块灰色剪影、背景变黑。模型只要知道「什么时候、在哪动」，
   * 看得到角色的样子它就会把角色也画进特效层（2026-11-27 水浪里站着原角色）。
   * 只在背景是一种颜色（绿幕、纯色底）时做；背景杂的抠不干净，返回 null 用原视频。
   */
  // 描述里要「角色本人再出现」的技能（分身、幻影、残影、替身…）：分身就是特效的一部分，要长得像角色本人，
  // 所以给模型看角色的真样子、提示词也允许画它的复制体。其余的描述只出特效，角色不进特效层。
  const SUBJECT_IN_SKILL = /分身|幻影|化身|替身|残影|残像|复制|克隆|clone|double|doppel|afterimage|copy|copies/i
  const skillShowsSubject = (sentence) => SUBJECT_IN_SKILL.test(String(sentence || ''))

  // 特效和角色谁在前，由特效描述决定，不设选项（能用文字说清的事不做预设）：
  // 写了缠绕 / 环绕 / 盘绕 / 围着转这类，或者什么都没写：经过角色下半身的那段盖在前面；
  // 只写了身后 / 背后 / 脚下 / 光晕 / 冲击这类：整层都在角色身后。
  // 2026-11-28 用户：「假如我不要挖的。有些特效本身就是要求盖在上面的」。写了盖在身上 / 覆盖 / 罩住 / 护盾这类：
  // 整份特效盖在角色上面，一点不挖。这一条排在最前。
  const EFFECT_COVERS = /盖|罩|遮住|挡住|身上|身前|护盾|护罩|屏障|裹|包住|吞没|淹没|附着|附在|不要挖|不挖|cover|over the|on top|in front|shield|barrier|engulf|envelop|coat/i
  const effectCoversSubject = (sentence) => EFFECT_COVERS.test(String(sentence || ''))
  const EFFECT_WRAPS = /缠|环绕|盘绕|盘旋|围绕|围着|绕着|绕身|绕圈|旋绕|wrap|coil|swirl|spiral|orbit|circl|around/i
  const EFFECT_BEHIND = /身后|背后|后面|后方|脚下|脚底|地面|地上|光晕|光环|背光|冲击|爆|behind|back of|under|beneath|ground|aura|halo|shockwave|burst|explo/i
  const effectStaysBehind = (sentence) => {
    const say = String(sentence || '')
    return !EFFECT_WRAPS.test(say) && EFFECT_BEHIND.test(say)
  }

  const AIFX_STEPS = 8
  /** 模型出的每一帧是按这个帧率对着动作视频的。 */
  const MODEL_FPS = 24

  // 2026-11-29 用户：生成太慢。画面长边从 1024 降到 896（像素少四分之一）：768×1024、59 帧在 16G 显存上会把显存占满，一条要十分钟
  const MOTION_STAGE_LIMIT = 896
  const motionSilhouette = async ({ keepLook = false, bare = false, ground = false, room = 1, limit = MOTION_STAGE_LIMIT } = {}) => {
    const fps = SEQUENCE_FPS
    const decoded = await decodeClipFrames(state.source.objectUrl, { fps, max: 120 })
    if (!decoded.frames.length) return null
    const w = decoded.width, h = decoded.height
    // 2026-11-28 用户：抠好的透明 WEBM 能不能当人物素材。能，而且它的透明通道就是现成的精确遮罩：
    // 四条边都是透明的，就按透明通道认人物。做法是给每一帧垫一层人物身上没有的纯色，后面「纯色底」那套照常走，
    // 不再把透明的地方当成黑底（黑描边、深色毛发会被当成背景）。
    {
      const probe = decoded.frames[0].getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data
      let edge = 0, clear = 0
      const see = (x, y) => { edge += 1; if (probe[(y * w + x) * 4 + 3] < 16) clear += 1 }
      for (let x = 0; x < w; x += 4) { see(x, 0); see(x, h - 1) }
      for (let y = 0; y < h; y += 4) { see(0, y); see(w - 1, y) }
      if (clear >= edge * 0.9) {
        // 挑一个离人物身上所有颜色都远的底色
        const keys = [[0, 255, 0], [255, 0, 255], [0, 0, 255], [0, 255, 255], [255, 255, 0]]
        const near = keys.map(() => 0)
        for (let at = 0; at < probe.length; at += 4 * 37) {
          if (probe[at + 3] < 200) continue
          keys.forEach((key, index) => { if (Math.hypot(probe[at] - key[0], probe[at + 1] - key[1], probe[at + 2] - key[2]) < 120) near[index] += 1 })
        }
        const key = keys[near.indexOf(Math.min(...near))]
        for (const canvas of decoded.frames) {
          const context = canvas.getContext('2d', { willReadFrequently: true })
          context.globalCompositeOperation = 'destination-over'
          context.fillStyle = 'rgb(' + key[0] + ',' + key[1] + ',' + key[2] + ')'
          context.fillRect(0, 0, w, h)
          context.globalCompositeOperation = 'source-over'
        }
      }
    }
    let back = null, flat = true
    // 主体在整段里占过的范围：特效的画面以它为中心留空间
    // 按列、按行数实心的像素：零星的压缩噪点不算，一列 / 一行里够多才算主体
    const columns = new Uint32Array(w), rows = new Uint32Array(h)
    const marks = []
    let counted = 0
    for (const canvas of decoded.frames) {
      if (!flat) break
      const context = canvas.getContext('2d', { willReadFrequently: true })
      const image = context.getImageData(0, 0, w, h)
      const { data } = image
      if (!back) {
        // 背景色 = 第一帧四条边的中位色；四条边有一成以上不是这个颜色就不算纯色背景
        const edge = []
        const take = (x, y) => { const at = (y * w + x) * 4; edge.push([data[at], data[at + 1], data[at + 2]]) }
        for (let x = 0; x < w; x += 4) { take(x, 0); take(x, h - 1) }
        for (let y = 0; y < h; y += 4) { take(0, y); take(w - 1, y) }
        const mid = (channel) => edge.map((p) => p[channel]).sort((a, b) => a - b)[edge.length >> 1]
        back = [mid(0), mid(1), mid(2)]
        const near = edge.filter((p) => Math.hypot(p[0] - back[0], p[1] - back[1], p[2] - back[2]) < 40).length
        if (near < edge.length * 0.9) { flat = false; break }
      }
      let filled = 0, sumX = 0, sumY = 0, solidCount = 0, top = h, bottom = -1
      for (let y = 0, at = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1, at += 4) {
          const far = Math.hypot(data[at] - back[0], data[at + 1] - back[1], data[at + 2] - back[2])
          const level = far <= 50 ? 0 : far >= 90 ? 150 : Math.round(150 * (far - 50) / 40)
          if (level) filled += 1
          if (level === 150) { columns[x] += 1; rows[y] += 1; sumX += x; sumY += y; solidCount += 1; if (y < top) top = y; if (y > bottom) bottom = y }
          // 整套技能（keepLook）：这一帧原样留着，角色和它原来的纯色底都在。
          // 抠到黑底给模型看时，「换成黑底、去掉原角色」对它来说没什么可改的，原角色就常常留在结果里（2 次里 1 次）。
          if (!keepLook) {
            // 主体留着自己的颜色，背景抠成黑：模型照着真角色画前后遮挡，软件事后再把角色去掉（liftEffect）
            const keep = level / 150
            data[at] = Math.round(data[at] * keep)
            data[at + 1] = Math.round(data[at + 1] * keep)
            data[at + 2] = Math.round(data[at + 2] * keep)
            data[at + 3] = 255
          }
        }
      }
      // 第一帧里主体占不到千分之五或占了大半：不是「纯色底上一个主体」，不做
      if (canvas === decoded.frames[0] && (filled < w * h * 0.005 || filled > w * h * 0.85)) { flat = false; break }
      context.putImageData(image, 0, 0)
      // 这一帧主体的中心和个头：给模型看的只是标在这里的一个小点
      marks.push(solidCount ? { x: sumX / solidCount, y: sumY / solidCount, r: Math.max(4, (bottom - top + 1) * 0.09) } : null)
      counted += 1
    }
    let x0 = w, y0 = h, x1 = -1, y1 = -1
    for (let x = 0; x < w; x += 1) if (columns[x] > counted * h * 0.004) { if (x < x0) x0 = x; x1 = x }
    for (let y = 0; y < h; y += 1) if (rows[y] > counted * w * 0.004) { if (y < y0) y0 = y; y1 = y }
    // 背景杂的抠不出主体：整幅画面当主体，给模型看的还是原视频
    const frames = flat ? decoded.frames : (await decodeClipFrames(state.source.objectUrl, { fps, max: 120 })).frames
    // 大动作之前人物站着不动的那一段不给模型：给了它就一开场放特效（后空翻之前能量球已经升起来了）。
    // 特效只按「动作开始前两帧 → 片尾」这一段做，做完在前面补空帧放回原来的时刻，起手对得上、结尾也不丢。
    const moveFrame = bigMoveAt(frames)
    const head = moveFrame == null ? 0 : Math.max(0, moveFrame - 2)
    const lead = head >= frames.length * 0.15 && frames.length - head >= 8 ? head / frames.length : 0
    if (lead) { frames.splice(0, head); marks.splice(0, head) }
    const box = flat && x1 >= x0 && y1 >= y0 ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : { x: 0, y: 0, w, h }
    // 特效的画面：主体占「特效范围」那一份，四周留给特效；长边不超过 1280
    // 整套技能里分身要跳、要飞：至少按「很宽」留空间
    // 生成时主体在画面里只占「范围」的一半（标准 = 三成）：角色和特效都收小，四周留足空间，一次就能完整。
    // 交付（导出 / 送骨骼动画）时再按主体原来的大小放大回去，见 deliverScale。
    // 脚下的特效（不带角色做）：模型会把法阵铺满画面，角色占得太小法阵就是它的三倍宽。角色占大一些
    const share = clamp(Math.min(clamp(Number(state.reach) || 0.6, 0.2, 0.9) * 0.5, keepLook ? 0.28 : 1) * room * (flat && bare && ground && !keepLook ? 1.5 : 1), 0.14, 0.9)
    const rawW = Math.max(box.w, box.h * 0.75) / share, rawH = Math.max(box.h, box.w * 0.75) / share
    // 画面长边不超过 limit（平时 1280；重做要更大的画布时到 1536）
    const scale = clamp(limit / Math.max(rawW, rawH), 0.25, Math.max(1, 640 / Math.max(rawW, rawH)))
    const stageW = Math.max(256, Math.round(rawW * scale / 16) * 16), stageH = Math.max(256, Math.round(rawH * scale / 16) * 16)
    const left = stageW / 2 - (box.x + box.w / 2) * scale, top = stageH / 2 - (box.y + box.h / 2) * scale
    const staged = frames.map((frame, index) => {
      const canvas = document.createElement('canvas')
      canvas.width = stageW
      canvas.height = stageH
      const context = canvas.getContext('2d')
      // 整套技能：四周留的空间用视频自己的底色铺满，看上去是一整块纯色底上站着角色
      context.fillStyle = keepLook && flat && back ? 'rgb(' + back[0] + ',' + back[1] + ',' + back[2] + ')' : '#000'
      context.fillRect(0, 0, stageW, stageH)
      context.drawImage(frame, left, top, w * scale, h * scale)
      // 不带角色做：画面是全黑的，角色不给模型看（只用它量出位置、大小和动作开始的时刻）
      if (flat && bare && !keepLook) {
        context.fillStyle = '#000'
        context.fillRect(0, 0, stageW, stageH)
        // 2026-11-29：脚下的特效（法阵、地面的光）不带角色做时模型不知道地面在哪，在画面正中又画了一个立着的法阵，
        // 文字里写地面高度也不管用。在脚的位置垫一块压扁的灰色圆片：模型把它换成特效，位置、透视都跟着它。
        // 圆片和主体一样宽（用户：法阵太大，和人物不匹配——原来是主体的 1.4 倍，模型又往外扩了一圈）
        if (ground) {
          context.fillStyle = 'rgb(70, 70, 70)'
          context.beginPath()
          context.ellipse(left + (box.x + box.w / 2) * scale, top + (box.y + box.h) * scale, Math.max(20, box.w * scale * 0.5), Math.max(6, box.w * scale * 0.14), 0, 0, Math.PI * 2)
          context.fill()
        }
      }
      return canvas
    })
    // 2026-11-27 用户：镂空和帧对不太上。这段给模型看的动作以前是「实时录屏」录出来的，每帧停多久看浏览器当时忙不忙，
    // 录出来比原视频长一截（2.44 秒录成 2.52 秒），模型按它做的特效就和原视频慢慢错开。
    // 现在逐帧编码、每帧的时间写死：整段正好是原视频（去掉片头后）的时长。编码器不可用时才退回录屏。
    const seconds = state.source.duration * (1 - lead)
    const exactFps = seconds > 0 ? staged.length / seconds : fps
    let blob = null, ext = 'webm'
    try {
      await loadTemplateMaker()
      const encoder = window.NovaFlowFxMp4
      if (encoder && await encoder.supported(stageW, stageH, exactFps)) {
        const bytes = await encoder.encode({
          width: stageW, height: stageH, fps: exactFps, count: staged.length,
          frameAt: async (index) => staged[index].getContext('2d', { willReadFrequently: true }).getImageData(0, 0, stageW, stageH).data,
        })
        blob = new Blob([bytes], { type: 'video/mp4' })
        ext = 'mp4'
      }
    } catch (error) { console.warn('[Foart aifx] exact motion clip failed, recording instead', error) }
    if (!blob) blob = await recordClip(staged, stageW, stageH, fps)
    return {
      blob,
      ext,
      canvas: { w: stageW, h: stageH },
      // 原视频在特效画面里的位置（占画面的比例），画板把原视频垫在这个位置
      place: { x: left / stageW, y: top / stageH, w: w * scale / stageW, h: h * scale / stageH },
      // 片头有几成是「动作开始之前」，没交给模型（0 = 整段都做）
      lead,
      // 纯色底的颜色：有它软件才能逐帧抠出主体
      backdrop: flat && back ? back.slice() : null,
      // 给模型看的那些帧（黑底上的真角色）：事后拿它认出模型画的角色、把角色去掉
      shown: flat && !keepLook && !bare ? staged : null,
      // 不带角色做的：黑底上只出特效。subject = 角色在这个画面里占多大（告诉模型特效该多大）
      bare: flat && bare && !keepLook,
      ground: flat && bare && !keepLook && ground,
      // 脚在画面里的位置和角色的半宽（占画面的比例）：出来以后按它把地上那部分收到和角色相称
      mark: { x: (left + (box.x + box.w / 2) * scale) / stageW, y: (top + (box.y + box.h) * scale) / stageH, rx: box.w * scale * 0.5 / stageW },
      subject: { w: box.w * scale / stageW, h: box.h * scale / stageH },
    }
  }

  /**
   * 模型是照着真角色画的：角色还在画面里，特效绕着它，谁挡谁是模型画出来的。这里把角色去掉，只留特效。
   * frames：模型出的帧（按它自己的顺序）；shown：给模型看的帧（黑底上的角色，一帧 1/24 秒）。
   * 模型画的角色不一定和原视频同步（结尾常常停在一个姿势不动），所以每一帧先认出它对应 shown 里的哪一帧，
   * 按那一帧去掉角色，再把这帧特效摆到那个时间。返回按 shown 的时间排好的特效帧（没有的时刻是 null）。
   * 角色身上那些细的残留（轮廓线、尾巴尖）一并去掉；成块的、和角色不一样的才算特效。
   */
  const liftEffect = (frames, shown, { relit = false } = {}) => {
    const first = frames.find((frame) => frame && (frame.naturalWidth || frame.width))
    if (!first || !shown || !shown.length) return null
    const W = first.naturalWidth || first.width, H = first.naturalHeight || first.height
    const w = Math.max(48, Math.round(W / 2)), h = Math.max(48, Math.round(H / 2)), size = w * h
    const qw = Math.max(24, Math.round(W / 4)), qh = Math.max(24, Math.round(H / 4)), qsize = qw * qh
    const make = (cw, ch) => { const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = ch; return canvas }
    const read = (image, cw, ch) => {
      const context = make(cw, ch).getContext('2d', { willReadFrequently: true })
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'
      context.drawImage(image, 0, 0, cw, ch)
      return context.getImageData(0, 0, cw, ch).data
    }
    // 方形膨胀 / 腐蚀
    const spread = (input, cw, ch, radius, grow) => {
      const pass = (from, horizontal) => {
        const out = new Uint8Array(cw * ch)
        const lines = horizontal ? ch : cw, length = horizontal ? cw : ch
        for (let line = 0; line < lines; line += 1) {
          let count = 0
          for (let i = -radius; i < length + radius; i += 1) {
            const enter = i + radius, leave = i - radius - 1
            if (enter < length) count += from[horizontal ? line * cw + enter : enter * cw + line]
            if (leave >= 0 && leave < length) count -= from[horizontal ? line * cw + leave : leave * cw + line]
            if (i < 0 || i >= length) continue
            const span = Math.min(length - 1, i + radius) - Math.max(0, i - radius) + 1
            out[horizontal ? line * cw + i : i * cw + line] = grow ? (count > 0 ? 1 : 0) : (count === span ? 1 : 0)
          }
        }
        return out
      }
      return pass(pass(input, true), false)
    }
    const maskOf = (data, count) => {
      const mask = new Uint8Array(count)
      for (let i = 0; i < count; i += 1) mask[i] = Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) > 14 ? 1 : 0
      return mask
    }
    const shownSmall = shown.map((canvas) => read(canvas, qw, qh))
    const shownMask = shownSmall.map((data) => maskOf(data, qsize))
    const shownArea = shownMask.map((mask) => { let n = 0; for (let i = 0; i < qsize; i += 1) n += mask[i]; return n })
    // 1. 每一帧里模型画的角色，对应给它看的哪一帧
    const match = [], sure = []
    for (let k = 0; k < frames.length; k += 1) {
      const data = read(frames[k], qw, qh)
      let best = -1, bestScore = 0
      for (let j = Math.max(0, k - 16); j < Math.min(shown.length, k + 5); j += 1) {
        if (shownArea[j] < 12) continue
        const other = shownSmall[j], mask = shownMask[j]
        let same = 0
        for (let i = 0; i < qsize; i += 1) {
          if (!mask[i]) continue
          const at = i * 4
          const far = Math.abs(data[at] - other[at]) + Math.abs(data[at + 1] - other[at + 1]) + Math.abs(data[at + 2] - other[at + 2])
          if (far < 90) same += 1
        }
        const score = same / shownArea[j] - Math.abs(j - k) * 0.002
        if (score > bestScore) { bestScore = score; best = j }
      }
      match.push(best)
      sure.push(bestScore)
    }
    // 2. 认得准的留着（时间只往前走），认不准的（角色被特效盖住大半）按前后两头插出来
    const anchors = []
    let last = -1
    for (let k = 0; k < frames.length; k += 1) {
      if (sure[k] > 0.45 && match[k] >= last) { anchors.push(k); last = match[k] }
    }
    const timeOf = frames.map((_, k) => {
      if (!anchors.length) return Math.min(shown.length - 1, k)
      let before = null, after = null
      for (const anchor of anchors) { if (anchor <= k) before = anchor; else if (after == null) after = anchor }
      if (before == null) return match[after]
      if (after == null || before === k) return before === k ? match[k] : Math.min(shown.length - 1, match[before] + (k - before))
      return Math.round(match[before] + (match[after] - match[before]) * (k - before) / (after - before))
    })
    // 2026-11-29 用户：技能帧对不上。模型有时把动作画两遍：重播的那几帧认得很准，但认出来的时间和排给它的时间对不上。
    // 这种帧不用（用了就是别的姿势的角色留在特效里、特效也落在错的时刻）
    const onChain = new Set(anchors)
    const lastAnchor = anchors.length ? anchors[anchors.length - 1] : -1
    // 最后一个认准的帧之后，时间是顺着往下推的、没有东西对证：认出来的时间差得远就不用（哪怕认得不太准）
    const usable = frames.map((_, k) => onChain.has(k) || !((sure[k] > 0.45 || (k > lastAnchor && sure[k] > 0.25)) && Math.abs(match[k] - timeOf[k]) > 2))
    // 3. 按对应的那一帧把角色去掉
    const holeCanvas = make(w, h), holeContext = holeCanvas.getContext('2d')
    const lifted = frames.map((frame, k) => {
      if (!usable[k]) return frame
      // 认得准的按它自己认出来的那一帧去掉角色，认不准的才按排给它的时间
      const j = clamp(sure[k] > 0.45 ? match[k] : timeOf[k], 0, shown.length - 1)
      const mine = read(frame, w, h), other = read(shown[j], w, h)
      const body = spread(maskOf(other, size), w, h, Math.max(2, Math.round(w * 0.012)), true)
      const differ = new Uint8Array(size)
      for (let i = 0; i < size; i += 1) {
        const at = i * 4
        let apart = Math.hypot(mine[at] - other[at], mine[at + 1] - other[at + 1], mine[at + 2] - other[at + 2]) > 70
        if (apart && relit) {
          // 静止的图：模型常把图上的字、宝石照亮一点（同一个颜色，只是更亮）。那还是图本身，不是特效
          const a = Math.hypot(mine[at], mine[at + 1], mine[at + 2]), b = Math.hypot(other[at], other[at + 1], other[at + 2])
          if (b > 45 && a > b * 0.6 && a < b * 1.45) {
            const cos = (mine[at] * other[at] + mine[at + 1] * other[at + 1] + mine[at + 2] * other[at + 2]) / (a * b)
            if (cos > 0.975) apart = false
          }
        }
        differ[i] = apart ? 1 : 0
      }
      // 成块的才算特效：先腐蚀掉细的，再长回来（只在本来就不一样的地方长）
      const core = Math.max(2, Math.round(w * 0.009))
      const solid = spread(spread(differ, w, h, core, false), w, h, core + 1, true)
      const hole = holeContext.createImageData(w, h)
      let any = false
      for (let i = 0; i < size; i += 1) {
        if (body[i] && !(solid[i] && differ[i])) { hole.data[i * 4 + 3] = 255; any = true }
      }
      if (!any) return frame
      holeContext.putImageData(hole, 0, 0)
      const out = make(W, H)
      const context = out.getContext('2d')
      context.drawImage(frame, 0, 0, W, H)
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'
      // 2026-11-28 用户：遮罩羽化掉、不要硬边。挖的边软几个像素：边上那圈角色的颜色淡出去，叠加模式下不会加亮一道边
      context.filter = 'blur(' + Math.max(2, Math.round(W * 0.004)) + 'px)'
      context.drawImage(holeCanvas, 0, 0, W, H)
      context.filter = 'none'
      return out
    })
    // 4. 每一帧特效摆到它的角色对应的那个时间
    const laid = []
    for (let t = 0; t < shown.length; t += 1) {
      let pick = -1
      for (let k = 0; k < frames.length; k += 1) if (usable[k] && timeOf[k] >= t) { pick = k; break }
      laid.push(pick >= 0 ? lifted[pick] : null)
    }
    return laid
  }

  /**
   * 遮罩由软件按源视频逐帧抠，不用模型自己留的空（它留的空不跟着角色动）。
   * frames：已经按源视频时间排好的特效帧。返回三组和它一一对应的画面：
   *   back   角色身后那层 = 特效帧 + 把「被特效围住的空」补上
   *   cutout 抠出来的角色（透明底），画板上夹在两层中间
   *   front  角色身前那层 = 特效里确实画在角色身上的部分（没有就是 null）
   */
  const splitByMask = (frames, place, backdrop) => {
    const total = frames.length
    const first = frames.find((frame) => frame && (frame.naturalWidth || frame.width))
    const sources = state.sourceFrames
    if (!first || !sources.length || !place || !backdrop) return null
    const W = first.naturalWidth || first.width, H = first.naturalHeight || first.height
    const w = Math.max(64, W >> 1), h = Math.max(64, H >> 1), size = w * h
    const make = (cw, ch) => { const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = ch; return canvas }
    const small = make(w, h), smallContext = small.getContext('2d', { willReadFrequently: true })
    // 每一帧：抠出来的角色（全尺寸）和它的小遮罩
    const cutout = [], masks = []
    for (let index = 0; index < total; index += 1) {
      const source = sources[clamp(Math.round((index + 0.5) / total * sources.length - 0.5), 0, sources.length - 1)]
      const cut = make(W, H)
      const context = cut.getContext('2d', { willReadFrequently: true })
      context.drawImage(source, place.x * W, place.y * H, place.w * W, place.h * H)
      const image = context.getImageData(0, 0, W, H)
      const { data } = image
      for (let at = 0; at < data.length; at += 4) {
        if (!data[at + 3]) continue
        const far = Math.hypot(data[at] - backdrop[0], data[at + 1] - backdrop[1], data[at + 2] - backdrop[2])
        data[at + 3] = far <= 50 ? 0 : far >= 90 ? 255 : Math.round(255 * (far - 50) / 40)
      }
      context.putImageData(image, 0, 0)
      cutout.push(cut)
      smallContext.clearRect(0, 0, w, h)
      smallContext.drawImage(cut, 0, 0, w, h)
      const alpha = smallContext.getImageData(0, 0, w, h).data
      const mask = new Uint8Array(size)
      for (let i = 0; i < size; i += 1) mask[i] = alpha[i * 4 + 3] > 127 ? 1 : 0
      masks.push(mask)
    }
    // 方形膨胀 / 腐蚀（横竖各扫一遍）
    const spread = (input, radius, grow) => {
      const pass = (from, stride, lines, length) => {
        const out = new Uint8Array(size)
        for (let line = 0; line < lines; line += 1) {
          const base = stride === 1 ? line * w : line
          let count = 0
          for (let i = -radius; i < length + radius; i += 1) {
            const enter = i + radius, leave = i - radius - 1
            if (enter < length) count += from[base + enter * stride]
            if (leave >= 0 && leave < length) count -= from[base + leave * stride]
            if (i < 0 || i >= length) continue
            const span = Math.min(length - 1, i + radius) - Math.max(0, i - radius) + 1
            out[base + i * stride] = grow ? (count > 0 ? 1 : 0) : (count === span ? 1 : 0)
          }
        }
        return out
      }
      return pass(pass(input, 1, h, w), w, w, h)
    }
    // 给模型看的是一个小点，不是剪影：特效里没有留给主体的空，整层都在主体身后，不用补、也没有「身前」那层
    if (!state.motion || !state.motion.silhouette) {
      // 2026-11-27 用户：猴子怎么一直在前面。环绕类的特效要和角色前后穿插：
      // 特效经过主体下半身的那一段盖在主体前面（从腰线往下渐渐盖上），上半段留在身后。「全在身后」时不做。
      // 2026-11-28 用户：「之前是一个特效啊，只不过是遮罩做顺序不太对罢了」。还是一个特效、盖在角色上面：
      // 该在角色身后的地方，按这一帧抠出来的角色在特效里挖空（遮罩逐帧跟着动作走）。
      // 环绕类只挖腰线以上（腰线以下的特效留着，盖在角色前面）；描述是身后 / 脚下 / 光晕这类就整个角色都挖。
      if (effectCoversSubject(state.supplement)) return { back: frames.slice(), cutout: null, front: null, frontKeyed: null }
      const behind = effectStaysBehind(state.supplement)
      const holed = []
      for (let index = 0; index < total; index += 1) {
        const frame = frames[index]
        const mask = masks[index]
        let top = -1, bottom = -1
        for (let y = 0; y < h && top < 0; y += 1) for (let x = 0; x < w; x += 1) if (mask[y * w + x]) { top = y; break }
        for (let y = h - 1; y >= 0 && bottom < 0; y -= 1) for (let x = 0; x < w; x += 1) if (mask[y * w + x]) { bottom = y; break }
        if (top < 0 || bottom <= top || !(frame.naturalWidth || frame.width)) { holed.push(frame); continue }
        const hole = make(W, H)
        const holeContext = hole.getContext('2d')
        holeContext.drawImage(cutout[index], 0, 0)
        if (!behind) {
          const scaleY = H / h
          const line = (top + (bottom - top) * 0.55) * scaleY, soft = Math.max(4, (bottom - top) * 0.08 * scaleY)
          holeContext.globalCompositeOperation = 'destination-in'
          const ramp = holeContext.createLinearGradient(0, line, 0, line + soft)
          ramp.addColorStop(0, 'rgba(0, 0, 0, 1)')
          ramp.addColorStop(1, 'rgba(0, 0, 0, 0)')
          holeContext.fillStyle = ramp
          holeContext.fillRect(0, 0, W, H)
        }
        holeContext.globalCompositeOperation = 'source-in'
        holeContext.fillStyle = '#000'
        holeContext.fillRect(0, 0, W, H)
        const out = make(W, H)
        const context = out.getContext('2d')
        context.drawImage(frame, 0, 0, W, H)
        context.drawImage(hole, 0, 0)
        holed.push(out)
      }
      return { back: holed, cutout: null, front: null, frontKeyed: null }
    }
    const ring = Math.max(2, Math.round(Math.min(w, h) * 0.02))
    const reach = Math.round(Math.min(w, h) * 0.16)
    const zoneCanvas = make(w, h), zoneContext = zoneCanvas.getContext('2d')
    const solidCanvas = make(w, h), solidContext = solidCanvas.getContext('2d')
    const fillCanvas = make(w, h), fillContext = fillCanvas.getContext('2d')
    const back = [], front = []
    let frontPixels = 0
    for (let index = 0; index < total; index += 1) {
      const frame = frames[index]
      smallContext.clearRect(0, 0, w, h)
      smallContext.drawImage(frame, 0, 0, w, h)
      const picture = smallContext.getImageData(0, 0, w, h)
      const pixels = picture.data
      const bright = new Uint8Array(size), solid = new Uint8Array(size)
      let any = 0
      for (let i = 0; i < size; i += 1) {
        const lum = Math.max(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2])
        bright[i] = lum > 46 ? 1 : 0
        solid[i] = lum > 120 ? 1 : 0
        any += solid[i]
      }
      if (!any) { back.push(frame); front.push(null); continue }
      // 主体前后大约半秒里待过的地方：模型留的空就是其中某个姿势
      const near = new Uint8Array(size)
      for (let other = Math.max(0, index - 14); other <= Math.min(total - 1, index + 14); other += 1) {
        const mask = masks[other]
        for (let i = 0; i < size; i += 1) if (mask[i]) near[i] = 1
      }
      const around = spread(near, ring, true)
      // 四个方向各在 reach 以内有没有实的特效：三面以上有，才算「被特效围住的空」
      const sides = new Uint8Array(size)
      for (let y = 0; y < h; y += 1) {
        let last = -1e9
        for (let x = 0; x < w; x += 1) { const i = y * w + x; if (solid[i]) last = x; if (x - last <= reach) sides[i] += 1 }
        last = 1e9
        for (let x = w - 1; x >= 0; x -= 1) { const i = y * w + x; if (solid[i]) last = x; if (last - x <= reach) sides[i] += 1 }
      }
      for (let x = 0; x < w; x += 1) {
        let last = -1e9
        for (let y = 0; y < h; y += 1) { const i = y * w + x; if (solid[i]) last = y; if (y - last <= reach) sides[i] += 1 }
        last = 1e9
        for (let y = h - 1; y >= 0; y -= 1) { const i = y * w + x; if (solid[i]) last = y; if (last - y <= reach) sides[i] += 1 }
      }
      const zone = zoneContext.createImageData(w, h)
      let holes = 0
      for (let i = 0; i < size; i += 1) {
        if (around[i] && !bright[i] && sides[i] >= 3) { zone.data[i * 4 + 3] = 255; holes += 1 }
      }
      let behind = frame
      if (holes) {
        zoneContext.putImageData(zone, 0, 0)
        // 用周围实的特效把空补上：只留实的像素，模糊开，再只取空的那一块
        for (let i = 0; i < size; i += 1) pixels[i * 4 + 3] = solid[i] ? 255 : 0
        solidContext.putImageData(picture, 0, 0)
        fillContext.globalCompositeOperation = 'source-over'
        fillContext.clearRect(0, 0, w, h)
        fillContext.filter = 'blur(' + Math.max(3, Math.round(reach / 3)) + 'px)'
        for (let pass = 0; pass < 4; pass += 1) fillContext.drawImage(solidCanvas, 0, 0)
        fillContext.filter = 'none'
        fillContext.globalCompositeOperation = 'destination-in'
        fillContext.drawImage(zoneCanvas, 0, 0)
        behind = make(W, H)
        const context = behind.getContext('2d')
        context.drawImage(frame, 0, 0, W, H)
        context.drawImage(fillCanvas, 0, 0, W, H)
      }
      back.push(behind)
      // 身前那层：特效里落在主体身上的实的部分（主体的边往里收一圈，免得边上压一道亮线）
      const inside = spread(masks[index], ring, false)
      let count = 0
      for (let i = 0; i < size; i += 1) if (inside[i] && solid[i]) count += 1
      if (count < size * 0.002) { front.push(null); continue }
      frontPixels += count
      const insideImage = zoneContext.createImageData(w, h)
      for (let i = 0; i < size; i += 1) if (inside[i]) insideImage.data[i * 4 + 3] = 255
      zoneContext.putImageData(insideImage, 0, 0)
      const over = make(W, H)
      const context = over.getContext('2d')
      context.drawImage(frame, 0, 0, W, H)
      context.globalCompositeOperation = 'destination-in'
      context.drawImage(zoneCanvas, 0, 0, W, H)
      front.push(over)
    }
    return { back, cutout, front: frontPixels ? front : null }
  }

  /** 一帧缩成 48×48 的亮度。 */
  const tinyLuma = (frame, size = 48) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.fillStyle = '#000'
    context.fillRect(0, 0, size, size)
    context.drawImage(frame, 0, 0, size, size)
    const { data } = context.getImageData(0, 0, size, size)
    const out = new Float32Array(size * size)
    for (let i = 0; i < out.length; i += 1) out[i] = Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])
    return out
  }
  /**
   * 视频里大动作从第几帧开始（没有明显动作时是 null）：相邻帧差得最多的那一段的起头。
   * 录屏会有重复帧（差是 0），所以每帧的「动得多少」取前后三帧里最大的。
   */
  const bigMoveAt = (frames) => {
    if (!frames || frames.length < 6) return null
    const small = frames.map((frame) => tinyLuma(frame))
    const raw = small.map((now, index) => {
      if (!index) return 0
      const before = small[index - 1]
      let sum = 0
      for (let i = 0; i < now.length; i += 1) sum += Math.abs(now[i] - before[i])
      return sum / now.length
    })
    const moved = raw.map((value, index) => Math.max(raw[index - 1] || 0, value, raw[index + 1] || 0))
    let peak = 0
    for (let index = 1; index < moved.length; index += 1) if (moved[index] > moved[peak]) peak = index
    if (moved[peak] < 0.6) return null
    let onset = peak
    while (onset > 0 && moved[onset - 1] > moved[peak] * 0.35) onset -= 1
    return onset
  }

  const referenceColour = (image) => {
    try {
      const size = 64
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const context = canvas.getContext('2d', { willReadFrequently: true })
      context.drawImage(image, 0, 0, size, size)
      const { data } = context.getImageData(0, 0, size, size)
      let red = 0
      let green = 0
      let blue = 0
      let coloured = 0
      let lit = 0
      const hues = new Array(36).fill(0)
      for (let index = 0; index < data.length; index += 4) {
        const r = data[index]
        const g = data[index + 1]
        const b = data[index + 2]
        const max = Math.max(r, g, b)
        const min = Math.min(r, g, b)
        const weight = (max - min) * max * data[index + 3]
        red += r * weight
        green += g * weight
        blue += b * weight
        coloured += weight
        lit += max * max * data[index + 3]
        if (!weight) continue
        const sector = max === r ? ((g - b) / (max - min) + 6) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4
        hues[Math.floor(sector * 6) % 36] += weight
      }
      if (!coloured || coloured < lit * 0.1) return { accent: '', hues: null }
      const peak = Math.max(red, green, blue)
      return {
        accent: '#' + [red, green, blue].map(value => Math.round(value / peak * 255).toString(16).padStart(2, '0')).join(''),
        hues: hues.map(value => value / coloured),
      }
    } catch {
      return { accent: '', hues: null }
    }
  }

  // The video model follows words and barely the picture. The reference is read as a
  // material entry first, by the model picked in 材质识别: the same picker and the same
  // model list as 小桃 (xiaotao-art-agent.js builds it). The local model reads for free;
  // an online model reads through 小桃's online operation and is charged by real usage.
  // A failure stays on the chosen model. 提示词补充 translation stays local.
  const REFERENCE_MATERIAL_TIMEOUT_MS = 180000
  const referenceMaterials = new WeakMap()
  const materialMeta = new WeakMap()
  const materialSources = new WeakMap()
  const materialBlobs = new Set()
  // The AI 助手 hands the GPU over only when the image runtime's queue is empty, and refuses while
  // anything is drawing or while it is busy with another request. 2026-10-15: a 2-minute picture job
  // from elsewhere on the same runtime made the leaf read fail at once and the run fell back to the
  // picture path - no leaves at all. The run's own generation queues behind that job anyway, so
  // wait for it (asking again every 3 s, up to 10 minutes) instead of giving up.
  // The node's local 9B on the GPU answers the same way while a generation runs or queues there.
  const ASSISTANT_BUSY = new Set(['runtime-generation-busy', 'prompt-assistant-busy', 'qwen-gpu-generation-busy', 'qwen-gpu-worker-busy'])
  const ASSISTANT_BUSY_RETRY_MS = 3000
  const ASSISTANT_BUSY_WAIT_MS = 600000
  // While it waits, the page's queue notice says so (how many prompts the runtime still has) and
  // can stop it - the run too, when one is waiting on it.
  const ASSISTANT_WAIT_LABEL = { 'aifx-material': '识别参考图材质', 'aifx-supplement': '翻译提示词补充' }
  // The choice lives on this page only and starts on the local model every time.
  const LOCAL_MATERIAL_MODEL = 'qwen3.5-9b-heretic'
  // The server's material read: system text + question length, and its answer budget.
  // tests/e2e/aifx-material-engine.test.mjs keeps these equal to xiaotao-style-framework-v3.mjs.
  const MATERIAL_PROMPT_CHARS = 1292
  const MATERIAL_OUTPUT_TOKENS = 300
  try { localStorage.removeItem('novaflow.aifx.material.engine.v1') } catch { /* storage unavailable */ }
  let materialModelId = LOCAL_MATERIAL_MODEL
  let materialModelEpoch = 0
  const materialModelListeners = new Set()
  // The page runtime checks an online read against this snapshot, as it does for 小桃's own choice.
  const materialSelection = Object.freeze({
    businessModelSnapshot: () => Object.freeze({ provider: materialModelId === LOCAL_MATERIAL_MODEL ? 'local' : 'api', modelId: materialModelId, epoch: materialModelEpoch }),
    subscribeBusinessModel: (listener) => {
      if (typeof listener !== 'function') throw new Error('invalid listener')
      materialModelListeners.add(listener)
      return () => materialModelListeners.delete(listener)
    },
  })
  window.FoartAifxMaterialModel = materialSelection
  const xiaotaoAgent = () => window.NovaFlowXiaotaoArtAgent || null
  const xiaotaoController = () => xiaotaoAgent()?.panel?.controller || null
  // A run from the 小桃 panel reads with the model chosen there; the choice here stays for the next run.
  let panelModel = ''
  const materialModel = () => materialModelId
  const activeMaterialModel = () => panelModel || materialModelId
  const isLocalMaterialModel = (id) => id === LOCAL_MATERIAL_MODEL
  const materialSource = activeMaterialModel
  const onlineFailureText = '在线材质识别失败，请稍后重试'
  const localFailureText = '本地材质识别不可用，请打开本地算力节点后重试'
  const failureText = (modelId) => isLocalMaterialModel(modelId) ? localFailureText : onlineFailureText
  // The live estimate of each online read under way, by request; several pictures read at once.
  const materialQuotes = new Map()
  let materialPricingPending = false
  const refreshMaterialPricing = () => {
    const controller = xiaotaoController()
    if (!controller || materialPricingPending || typeof controller.refreshPricingPolicy !== 'function') return
    materialPricingPending = true
    Promise.resolve(controller.refreshPricingPolicy()).catch(() => null).finally(() => { materialPricingPending = false; refreshUi() })
  }
  const formatCredits = (value) => {
    const number = Number(value)
    return Number.isFinite(number) ? String(Number(number.toFixed(2))) : ''
  }
  // The same prediction 小桃 shows under its input, for this one image read.
  const materialCreditText = () => {
    if (isLocalMaterialModel(materialModelId)) return ''
    const controller = xiaotaoController()
    if (!controller) return '在线价格暂不可用'
    const live = [...materialQuotes.values()].filter((quote) => quote.modelId === materialModelId)
    if (live.length && state.references.some((entry) => entry.materialState === 'reading')) {
      return '本次预估 ' + formatCredits(live.reduce((sum, quote) => sum + Number(quote.credits || 0), 0)) + ' 积分，按实际用量结算'
    }
    if (!controller.pricingPolicyKey()) { refreshMaterialPricing(); return '正在获取在线价格…' }
    if (!controller.styleReadAvailable(materialModelId)) return '该模型暂未开通图片材质识别，请换一个模型'
    // Each picture is its own read, so the estimate is one read per picture.
    const images = state.references.length ? state.references.map((entry) => entry.image) : [null]
    let credits = 0
    for (const image of images) {
      const scale = image ? Math.min(1, 768 / Math.max(1, image.naturalWidth, image.naturalHeight)) : 1
      const quote = controller.operationEstimate({
        modelId: materialModelId,
        promptChars: MATERIAL_PROMPT_CHARS,
        outputTokens: MATERIAL_OUTPUT_TOKENS,
        images: [image ? { width: Math.round(image.naturalWidth * scale), height: Math.round(image.naturalHeight * scale) } : {}],
      })
      if (!quote || quote.credits == null) return '在线价格暂不可用'
      credits += Number(quote.credits)
    }
    return '本次预估 ' + formatCredits(credits) + ' 积分，按实际用量结算'
  }
  const dropMaterial = (blob) => { referenceMaterials.delete(blob); materialSources.delete(blob); materialMeta.delete(blob) }
  const clearMaterialCache = () => {
    for (const blob of materialBlobs) dropMaterial(blob)
    materialBlobs.clear()
  }
  const nestedResult = (result) => result?.result && typeof result.result === 'object' ? result.result : {}
  const onlineFailureMessage = (result) => {
    const text = String(result?.error || nestedResult(result).error || '')
    if (/登录|积分|开通|结算|账单/.test(text)) return text
    return onlineFailureText
  }
  // The local read says why it failed, in full (a node without the 9B, an old Foart 助手, a timeout).
  const localFailureMessage = (result) => {
    const text = String(result?.error || nestedResult(result).error || '').trim()
    return text ? '本地材质识别失败：' + text : localFailureText
  }
  // Local only. An online read must not enter this function. It runs on the local 9B of a
  // compute node (the page runtime sends it as that node's local text/picture business task).
  // The read is a node task: it waits behind whatever that node is generating (measured 2026-11-28: a
  // two-candidate run kept a read waiting 72 s), so the page waits up to 10 minutes, with the tile counting.
  const LOCAL_READ_TIMEOUT_MS = 600000
  const askAssistant = async (request, requestedTimeoutMs) => {
    const timeoutMs = Math.max(requestedTimeoutMs || 0, LOCAL_READ_TIMEOUT_MS)
    const api = window.electronAPI
    if (!api || typeof api.promptAssistantDescribeArtStyle !== 'function') return { ok: false, error: '本地模型通道不可用，请刷新网页后重试' }
    const payload = { ...request, assistantSelectionScope: 'aifx-material', assistantProvider: 'local', assistantModelId: LOCAL_MATERIAL_MODEL }
    const started = Date.now()
    const key = 'aifx-' + payload.purpose
    let cancelled = false
    try {
      for (;;) {
        let timer = 0
        const timeout = new Promise(resolve => { timer = setTimeout(() => resolve({ ok: false, errorCode: 'local-timeout', error: '本地模型 ' + Math.round(timeoutMs / 60000) + ' 分钟内没有答完' }), timeoutMs) })
        const result = await Promise.race([api.promptAssistantDescribeArtStyle({ ...payload, requestId: crypto.randomUUID() }), timeout]).finally(() => clearTimeout(timer))
        if (!result || !ASSISTANT_BUSY.has(result.errorCode) || Date.now() - started > ASSISTANT_BUSY_WAIT_MS) return result || { ok: false, error: '本地模型没有返回结果' }
        const handoff = result.resourceHandoff || {}
        const ahead = Number(handoff.running) + Number(handoff.pending)
        window.NovaFlowQueueNotice?.wait(key, {
          label: ASSISTANT_WAIT_LABEL[payload.purpose] || '',
          ahead: Number.isFinite(ahead) ? ahead : null,
          onCancel: () => { cancelled = true; cancelGenerate() },
        })
        await new Promise(resolve => setTimeout(resolve, ASSISTANT_BUSY_RETRY_MS))
        if (cancelled) return null
      }
    } finally {
      window.NovaFlowQueueNotice?.done(key)
    }
  }
  // Online only, through 小桃's online operation: quoted before it runs, charged by
  // real usage after. A failure here does not call the local describer.
  const askOnlineMaterial = async (payload, timeoutMs, modelId, isCurrent) => {
    const api = window.electronAPI
    if (!api || typeof api.promptAssistantDescribeArtStyle !== 'function') return { ok: false, error: '在线材质识别不可用，请刷新网页后重试' }
    const fromPanel = Boolean(panelModel)
    const controller = xiaotaoController()
    const owner = fromPanel ? controller : materialSelection
    const selected = owner?.businessModelSnapshot?.()
    if (!selected || selected.provider !== 'api' || selected.modelId !== modelId) return { ok: false, error: '模型选择已变化，请重新识别' }
    const requestId = crypto.randomUUID()
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), timeoutMs)
    // From the 小桃 panel the charge is shown in 小桃's chat; from here it is shown under the picker.
    const ui = fromPanel && typeof controller?.onlineBusinessUi === 'function' ? controller.onlineBusinessUi(modelId) : {
      confirmImageUpload: async () => isCurrent(),
      onPricingQuote: (quote) => {
        if (quote?.requestId !== requestId) return
        materialQuotes.set(requestId, { modelId, credits: quote.estimatedCredits })
        refreshUi()
      },
      confirmPricingQuote: async () => isCurrent(),
      onBillingNotice: (row) => row?.requestId === requestId && row.submitted === true,
    }
    try {
      const result = await api.promptAssistantDescribeArtStyle({
        requestId,
        name: payload.name || 'reference.jpg',
        purpose: 'aifx-material',
        dataUrl: payload.dataUrl,
        assistantSelectionScope: fromPanel ? 'xiaotao' : 'aifx-material',
        assistantProvider: 'api',
        assistantModelId: modelId,
        assistantSelectionEpoch: selected.epoch,
        signal: abort.signal,
        isInputCurrent: () => isCurrent() === true,
        ...ui,
      })
      return result || { ok: false, error: onlineFailureText }
    } catch {
      return { ok: false, error: onlineFailureText }
    } finally {
      clearTimeout(timer)
      materialQuotes.delete(requestId)
    }
  }
  // No automatic switch: the local model never reads online, an online model never reads locally.
  const askMaterial = (payload, timeoutMs, modelId, isCurrent) => isLocalMaterialModel(modelId)
    ? askAssistant(payload, timeoutMs)
    : askOnlineMaterial(payload, timeoutMs, modelId, isCurrent)
  const materialFromResult = (result, modelId, image) => {
    const nested = nestedResult(result)
    const entry = result?.material || nested.material
    const material = String(entry && entry.material || '').trim()
    if (!result || result.ok === false || nested.ok === false || !material) {
      return {
        read: null,
        quota: null,
        error: isLocalMaterialModel(modelId) ? localFailureMessage(result) : onlineFailureMessage(result),
      }
    }
    const read = {
      name: String(entry.name || '').trim() || 'REFERENCE',
      material,
      elements: String(entry.elements || '').trim(),
      colours: String(entry.colours || '').trim(),
      breakup: String(entry.breakup || '').trim(),
    }
    const restyle = RESTYLE()
    return {
      read: restyle && restyle.pictureRead ? restyle.pictureRead(read, referenceColour(image).hues) : read,
      quota: result.quota || nested.quota || null,
      error: '',
    }
  }
  const readReferenceMaterial = (blob, image) => {
    const source = materialSource()
    if (referenceMaterials.has(blob) && materialSources.get(blob) !== source) dropMaterial(blob)
    if (!referenceMaterials.has(blob)) {
      materialSources.set(blob, source)
      const job = (async () => {
        // On the black plate the effect will sit on, and no bigger than the model looks at.
        const scale = Math.min(1, 768 / Math.max(1, image.naturalWidth, image.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        const context = canvas.getContext('2d')
        context.fillStyle = '#000'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        const input = { name: 'reference.jpg', dataUrl: canvas.toDataURL('image/jpeg', 0.92), purpose: 'aifx-material' }
        const result = await askMaterial(input, REFERENCE_MATERIAL_TIMEOUT_MS, source, () => materialSource() === source)
        const outcome = materialFromResult(result, source, image)
        if (materialSource() === source) materialMeta.set(blob, { model: source, quota: outcome.quota, error: outcome.error || '' })
        return outcome
      })().catch((error) => {
        const outcome = {
          read: null,
          quota: null,
          error: isLocalMaterialModel(source) ? (String(error?.message || '') || localFailureText) : onlineFailureText,
        }
        if (materialSource() === source) materialMeta.set(blob, { model: source, quota: null, error: outcome.error })
        return outcome
      })
      referenceMaterials.set(blob, job)
      materialBlobs.add(blob)
      job.then((outcome) => {
        if (materialSource() !== source || referenceMaterials.get(blob) !== job) return
        if (!outcome.read) referenceMaterials.delete(blob)
      })
    }
    return referenceMaterials.get(blob).then((outcome) => outcome && outcome.read)
  }
  const applyMaterialOutcome = (entry, read) => {
    const meta = materialMeta.get(entry.blob) || {}
    entry.material = read
    entry.materialQuota = read ? meta.quota || null : null
    entry.materialError = read ? '' : (meta.error || failureText(activeMaterialModel()))
    entry.materialState = read ? 'ready' : 'failed'
    entry.readingSince = 0
  }
  const MATERIAL_MODEL_IDS = () => (xiaotaoAgent()?.MODEL_PICKER_GROUPS || []).flatMap((group) => group.ids)
  const setMaterialModel = (value) => {
    const next = String(value || '')
    if (next === materialModelId || !(isLocalMaterialModel(next) || MATERIAL_MODEL_IDS().includes(next))) {
      refreshUi()
      return next === materialModelId
    }
    materialModelId = next
    materialModelEpoch += 1
    materialQuotes.clear()
    for (const listener of materialModelListeners) { try { listener() } catch { /* listener gone */ } }
    if (!isLocalMaterialModel(next)) refreshMaterialPricing()
    clearMaterialCache()
    for (const entry of state.references) {
      entry.material = null
      entry.materialQuota = null
      entry.materialError = ''
      readEntryMaterial(entry, () => materialModelId === next)
    }
    refreshUi()
    return true
  }
  // Built once 小桃 is on the page: it owns the picker, the model notes and the prices.
  let materialPicker = null
  const placeMaterialMenu = () => {
    const box = materialPicker.trigger.getBoundingClientRect(), menu = materialPicker.menu
    const room = window.innerHeight - box.bottom - 12
    menu.style.left = Math.max(12, box.left) + 'px'
    menu.style.top = room >= 240 ? box.bottom + 4 + 'px' : ''
    menu.style.bottom = room >= 240 ? '' : window.innerHeight - box.top + 4 + 'px'
  }
  const ensureMaterialPicker = () => {
    if (materialPicker) return true
    const agent = xiaotaoAgent(), slot = state.refs?.materialModelSlot, host = state.refs?.materialModelHost
    if (!slot || !host || typeof agent?.createModelPicker !== 'function' || !xiaotaoController()) return false
    materialPicker = agent.createModelPicker(document, {
      label: '选择材质识别模型',
      menuLabel: '材质识别模型',
      listboxId: 'aifx-material-model-listbox',
      optionIdPrefix: 'aifx-material-model-option-',
      describe: (id) => agent.modelOptionInfo(xiaotaoController(), id, {
        localNote: '本地识别免费',
        localChecks: false,
        available: (modelId) => xiaotaoController().styleReadAvailable(modelId),
      }),
      current: () => materialModelId,
      choose: (id) => setMaterialModel(id),
      isShown: () => Boolean(host.isConnected),
      beforeOpen: () => { xiaotaoController()?.prefetchPricingPolicy?.(); refreshMaterialPricing(); placeMaterialMenu() },
    })
    slot.append(materialPicker.trigger)
    // The panel clips and restyles what is inside it, so the menu opens outside, the same as 小桃's.
    const portal = document.createElement('div')
    portal.className = 'nf-xiaotao-model-host aifx-material-model-portal'
    portal.setAttribute('data-novaflow-runtime-ignore', '1')
    portal.append(materialPicker.backdrop, materialPicker.menu)
    document.body.append(portal)
    materialPicker.sync()
    return true
  }

  // 提示词补充 typed in Chinese is followed far less than the same words in English, so the local AI
  // 助手 translates it first (the builder then names the colours and the placement, see
  // supplementClause). Once per wording; no assistant or a failed translation keeps the Chinese,
  // which is what every run used to get.
  const SUPPLEMENT_TIMEOUT_MS = 120000
  const supplementTranslations = new Map()
  // Why the last translation failed, for the page notice of the run that asked.
  let supplementFailure = ''
  const translateSupplement = (text) => {
    const supplement = String(text || '').trim()
    if (!supplement || !/[㐀-鿿]/.test(supplement)) return Promise.resolve(supplement)
    if (!supplementTranslations.has(supplement)) {
      const job = (async () => {
        const result = await askAssistant({ purpose: 'aifx-supplement', supplement }, SUPPLEMENT_TIMEOUT_MS)
        const english = String(result && result.ok !== false && result.supplement || '').trim()
        if (english && !/[㐀-鿿]/.test(english)) return english
        supplementFailure = String(result?.ok === false && result.error || '').trim() || '本地模型没有给出英文'
        return ''
      })().catch((error) => { supplementFailure = String(error?.message || '') || '本地模型没有给出英文'; return '' })
      supplementTranslations.set(supplement, job)
      // A failure is not remembered: the next run asks again.
      job.then((english) => { if (!english) supplementTranslations.delete(supplement) })
    }
    return supplementTranslations.get(supplement)
  }

  // Reads one reference's material and puts the outcome on it, while it is still loaded.
  const readEntryMaterial = (entry, stillWanted = () => true) => {
    if (entry.materialState !== 'reading' || !entry.readingSince) entry.readingSince = Date.now()
    entry.materialState = 'reading'
    startMaterialTicker()
    const read = readReferenceMaterial(entry.blob, entry.image)
    read.then((material) => {
      if (!state.references.includes(entry) || !stillWanted()) return
      applyMaterialOutcome(entry, material)
      refreshUi()
    })
    return read
  }

  // Each picture added joins the others; the same picture twice is kept once.
  const adoptReference = (blob, fileName) => new Promise((resolve, reject) => {
    if (state.references.some((entry) => entry.blob === blob)) { resolve(); return }
    if (materialCount() >= MAX_MATERIALS) {
      reject(new Error('AI 特效：风格和参考图最多 ' + MAX_MATERIALS + ' 个，先移除一个再加'))
      return
    }
    const objectUrl = URL.createObjectURL(blob)
    const image = new Image()
    image.onload = () => {
      if (materialCount() >= MAX_MATERIALS) {
        URL.revokeObjectURL(objectUrl)
        reject(new Error('AI 特效：风格和参考图最多 ' + MAX_MATERIALS + ' 个，先移除一个再加'))
        return
      }
      const entry = {
        blob, fileName: String(fileName || 'reference.png'), objectUrl, image, uploadedName: '',
        accent: referenceColour(image).accent,
        material: null,
        materialState: 'reading',
      }
      state.references.push(entry)
      readEntryMaterial(entry)
      refreshUi()
      drawPreview()
      resolve()
    }
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('AI 特效：参考图读取失败'))
    }
    image.src = objectUrl
  })

  const adoptReferences = async (files) => {
    const images = Array.from(files || []).filter((file) => /image\//.test(file.type) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name || ''))
    if (!images.length) throw new Error('AI 特效：请选择图片')
    const room = MAX_MATERIALS - materialCount()
    if (room <= 0) throw new Error('AI 特效：风格和参考图最多 ' + MAX_MATERIALS + ' 个，先移除一个再加')
    for (const file of images.slice(0, room)) await adoptReference(file, file.name)
    if (images.length > room) throw new Error('AI 特效：风格和参考图最多 ' + MAX_MATERIALS + ' 个，多出的 ' + (images.length - room) + ' 张没有加入')
  }

  // A reference image now decides the material, so each one needs its own way out (the × on its
  // thumbnail), and 移除全部参考图 drops them all without taking the template with them.
  const removeReference = (entry) => {
    const index = state.references.indexOf(entry)
    if (index < 0) return
    revokeSource(entry)
    state.references.splice(index, 1)
    setStatusFromState()
    refreshUi()
  }

  const clearReferences = () => {
    state.references.forEach(revokeSource)
    state.references = []
    setStatusFromState()
    refreshUi()
  }

  const clearTemplate = ({ keepResource = false, keepReferences = false } = {}) => {
    // 格子上的 × 只是把素材从这次生成里拿下来：它和它的结果还留在资源列表里，风格也不动
    if (keepResource) stashResults()
    else state.resources = state.resources.filter((entry) => entry.id !== state.activeResource)
    state.activeResource = ''
    state.motion = null
    revokeSource(state.source)
    clearIcon()
    if (!keepReferences) state.references.forEach(revokeSource)
    state.source = null
    state.sourceFrames = []
    if (!keepReferences) state.references = []
    state.shapeArchetype = ''
    state.shapeAuto = ''
    state.lifecycle = ''
    state.lifecycleAuto = ''
    state.userTemplateId = ''
    state.customShape = null
    state.result = null
    state.resultFrames = []
    state.candidates = []
    state.selectedCandidate = 0
    state.playhead = 0
    state.playing = false
    syncPreviewMode()
    setStatusFromState()
    refreshUi()
    drawPreview()
  }

  const pickedPresets = () => {
    const restyle = RESTYLE()
    return restyle ? state.presets.map((id) => restyle.getPreset(id)).filter(Boolean) : []
  }
  // One 风格库 pick alone keeps the tuned style path (its own words, strength and break-up);
  // anything more is a list of materials.
  const soloPreset = () => {
    const presets = pickedPresets()
    return presets.length === 1 && !state.references.length ? presets[0] : null
  }
  const materialCount = () => pickedPresets().length + state.references.length
  const togglePreset = (id) => {
    if (state.presets.includes(id)) state.presets = state.presets.filter((other) => other !== id)
    else if (materialCount() >= MAX_MATERIALS) throw new Error('AI 特效：风格和参考图最多 ' + MAX_MATERIALS + ' 个，先移除一个再加')
    else state.presets = [...state.presets, id]
  }

  const currentStrength = () => {
    // An explicit drag wins; otherwise each attribute brings its own default,
    // because they do not all rebuild at the same denoise - and typing in
    // 提示词补充 asks for the words to win, which costs the init its grip, so
    // the default moves up as soon as that box has anything in it.
    if (state.strength != null) return state.strength
    const restyle = RESTYLE()
    if (!restyle) return 20
    // A reference image takes the preset out of the prompt, so letting the
    // greyed-out preset still choose the denoise would be a hidden setting -
    // 雷电 and 冰霜 would give different results from the same picture. The
    // reference tests were all run at the plain default.
    const attribute = soloPreset() ? soloPreset().id : ''
    return restyle.defaultStrengthFor(attribute, state.lifecycle,
      Boolean(String(state.supplement || '').trim()))
  }

  // The stop under the status line: the poll loop sees the signal, and /interrupt cancels the task on
  // the node - including one still waiting for a node, which ends the upload wait with it.
  const cancelGenerate = () => {
    if (!state.isGenerating || !state.abort || state.abort.signal.aborted) return
    state.abort.abort()
    // Pressed once is enough: the stop dims until the next run.
    const stop = document.querySelector(`#${APP_ID} [data-action="cancel-generate"]`)
    if (stop) stop.disabled = true
    setStatus('正在中止', '')
    CLIENT()?.interrupt?.()
  }

  const runGenerate = async ({ model = '' } = {}) => {
    const restyle = RESTYLE()
    const client = CLIENT()
    if (!restyle || !client) throw new Error('AI 特效：生成模块未加载')
    // 已经在跑（或正在准备）时再点一次不算：底图要先按描述摆好动作，这几秒里按钮还没变成「生成中」，连点会起两轮
    if (state.isGenerating || state.launching) return
    // 素材是一张图：一句话变了，挑的动作可能跟着变，先把内部模板对齐
    if (state.icon) {
      state.launching = true
      refreshUi()
      try { await ensureIconTemplate() } finally { state.launching = false; refreshUi() }
    }
    if (!state.source) throw new Error('AI 特效：请先上传素材')
    // Clearing the style and writing 提示词补充 instead is the prompt-only
    // case: the words become the material description. What is not allowed is
    // having neither.
    if (!materialCount() && !String(state.supplement || '').trim()) {
      throw new Error('AI 特效：选个风格，或放参考图，或在提示词补充里写材质')
    }
    if (state.motion && !String(state.supplement || '').trim()) throw new Error('AI 特效：写一句话，说动作上要什么特效')
    // 不经面板直接跑的（小桃、脚本）：模式跟着素材走
    if (!modeFits()) state.mode = state.icon ? 'picture' : state.motion ? 'video' : 'restyle'
    state.isGenerating = true
    state.abort = new AbortController()
    const stop = document.querySelector(`#${APP_ID} [data-action="cancel-generate"]`)
    if (stop) stop.disabled = false
    state.progress = 0
    refreshUi()
    let stageLabel = ''
    let stageBase = 0
    let stageSpan = 1
    // One run is 1..4 candidates in a row; each owns an equal slice of the bar.
    const setProgress = (fraction) => {
      state.progress = stageBase + stageSpan * clamp(fraction, 0, 1)
      refreshUi()
    }
    const onWait = (event) => {
      if (!state.isGenerating || signal.aborted) return
      state.detail = [stageLabel, '等待算力节点 ' + (event.detail?.seconds || 0) + ' 秒'].filter(Boolean).join(' \u00b7 ')
      setProgress(0.04)
    }
    window.addEventListener('novaflow:web-task-wait', onWait)
    // 中止 must end the run at once: the runtime check and the node wait do not look at the signal.
    const signal = state.abort.signal
    const stoppable = (promise) => new Promise((resolve, reject) => {
      if (signal.aborted) { reject(new Error('AI 特效生成已取消')); return }
      signal.addEventListener('abort', () => reject(new Error('AI 特效生成已取消')), { once: true })
      promise.then(resolve, reject)
    })
    try {
      panelModel = String(model || '')
      // Before the runtime: the read runs on the AI 助手's own model and hands the GPU back after.
      // The references this run uses, fixed now: adding or removing one mid-run waits for the next.
      const references = state.references.slice()
      const items = materialItems()
      supplementMentions(state.supplement, items)
      let referenceReads = null
      if (references.length) {
        setStatus('识别参考图材质', references.map((entry) => entry.fileName).join('、'))
        // A read that failed when the picture came in is asked again here; the card follows.
        const reads = await stoppable(Promise.all(references.map((entry) => readEntryMaterial(entry))))
        refreshUi()
        referenceReads = reads.every(Boolean) ? reads : null
      }
      // What the local model could not do this run is said on the page, not dropped silently.
      const runNotices = [], noticeReasons = new Set()
      if (references.length && !referenceReads) {
        const failed = references.find((entry) => entry.materialState === 'failed')
        runNotices.push('参考图材质没有读出来，本次把参考图直接交给生成模型')
        noticeReasons.add(String(failed?.materialError || '').replace(/^本地材质识别失败：/, ''))
      }
      // Read out as words, the references go through the style path and their pictures are not sent
      // at all. That needs every one read: one unread picture sends them all as pictures instead.
      const referencePicture = references.length > 0 && !referenceReads
      // 提示词补充 wins where it conflicts: its spread and colour asks replace the defaults (see
      // splitSupplement), and only what is left is translated and said. With no style and no
      // picture the words are the material itself and go through whole.
      const presets = pickedPresets()
      const promptOnly = !references.length && !presets.length
      // Each @参考图N goes through the split and the translation as a placeholder the translator
      // leaves alone, and only then becomes the words for that source.
      const phraseFor = (n) => {
        const item = items[n - 1]
        const read = item.kind === 'upload' && referenceReads ? referenceReads[item.picture - 1] : null
        return mentionPhrase(item, read, referencePicture)
      }
      const placeholder = (n) => 'REFMARK' + n + 'X'
      const marked = String(state.supplement || '').replace(MENTION, (all, n) => placeholder(Number(n)))
      const unmark = (text) => String(text || '').replace(/REFMARK([0-9]+)X/g, (all, n) => phraseFor(Number(n)))
      const controls = promptOnly ? null : restyle.splitSupplement(marked)
      const toSay = controls ? controls.additions : marked.trim()
      let supplementEnglish = toSay
      if (/[㐀-鿿]/.test(toSay)) {
        setStatus('翻译提示词补充', '')
        // A failed translation keeps the Chinese rather than dropping the request, and so does one
        // that lost or doubled a placeholder.
        supplementFailure = ''
        // The local 9B sometimes misspells the placeholder (live 2.0.548: REFMARK1X came back as REMARK1X);
        // a near miss with the number intact is still that placeholder.
        const english = String(await stoppable(translateSupplement(toSay)) || '')
          .replace(/\bR\s*E?\s*F?\s*M\s*A?\s*R?\s*K\s*([0-9]+)\s*X?\b/gi, (all, n) => placeholder(Number(n)))
        const kept =(text) => (String(text).match(/REFMARK[0-9]+X/g) || []).sort().join()
        supplementEnglish = english && kept(english) === kept(toSay) ? english : toSay
        // 2026-11-30：以前翻不出来就照中文原文生成——模型不懂中文，还会把汉字画进特效里，白等一两分钟。现在不生成，说明原因
        if (supplementEnglish === toSay) {
          const why = (english ? '翻译丢了 @参考图' : supplementFailure || '本地模型没有给出英文').replace(/[。.]+$/, '')
          throw new Error('AI 特效：特效描述没能翻成英文，这次没有生成。原因：' + why + '。可以再点一次生成，或者把描述直接写成英文。')
        }
      }
      if (runNotices.length) {
        const why = [...noticeReasons].map((text) => text.replace(/[。.]+$/, '')).filter(Boolean)
        showNotice(runNotices.join('；') + '。' + (why.length ? '原因：' + why.join('；') + '。' : ''), 'error')
      }
      supplementEnglish = unmark(supplementEnglish)
      // 图片加特效：话里的「图标」只是在说打在哪。模型听到 icon 会真画一个小图标出来（火球中心多出一个符号）
      if (state.icon) supplementEnglish = supplementEnglish.replace(/\b(?:the|an|a|this|that)\s+(?:icon|symbol|logo|badge|picture|image|emblem)(?:'s)?\b/gi, 'the target')
      // 图片加特效、没放风格、话里也没说颜色：特效跟图自己的主色走，不出一片白
      if (supplementEnglish && !presets.length && !references.length) supplementEnglish += iconColourWords(state.supplement)
      const supplementText = unmark(marked)
      const recolour = controls && controls.colour
      const overrides = { shape: currentShape(), spread: controls ? controls.spread : '', colour: recolour }
      // One 风格库 pick alone is the style path; otherwise every source is a material.
      const preset = presets.length === 1 && !references.length ? presets[0] : null
      const several = !preset && presets.length + references.length > 0 && !promptOnly
      // The first source on the board paints the init (see referenceColour), unless the words
      // recolour it.
      const accent = several
        ? (recolour && recolour.tint) || (presets.length ? presets[0].accent : references[0].accent)
        : undefined
      // Each 风格库 pick is a material read already, first in line, blended with the pictures.
      const presetReads = new Map(presets.map((entry) => [entry.id, { name: entry.name, elements: entry.material, colours: '', breakup: entry.breakup || '' }]))
      const blended = several && (!references.length || referenceReads)
        ? [...presetReads.values(), ...(referenceReads || [])]
        : null
      // Two or more materials on a source with two or more coloured parts: each part gets its own
      // material instead of a blend (a whole-effect recolour asked for in words keeps the blend).
      const assignment = recolour ? null : materialAssignment(items, state.supplement)
      const parts = assignment && assignment.parts.length >= 2 ? assignment.parts : null
      const readOf = (item) => item.kind === 'preset' ? presetReads.get(item.preset.id) : referenceReads && referenceReads[item.picture - 1]
      // Sent as pictures, the 风格库 picks still go in words, blended into the same material.
      const presetWords = presets.length
        ? { id: 'reference', name: presets.map((entry) => entry.name).join(' AND '), breakup: '', accent: presets[0].accent,
            material: restyle.referenceMaterial([...presetReads.values()], overrides) }
        : ''
      const attribute = parts && blended
        ? {
            id: 'reference',
            name: parts.map((entry) => readOf(items[entry.item]).name).filter(Boolean).join(' AND ') || 'REFERENCE',
            breakup: blended.map((read) => read.breakup).filter(Boolean).join(' '),
            material: restyle.partsMaterial(parts.map((entry) => ({ colour: entry.colour, read: readOf(items[entry.item]) })), overrides),
            accent: parts[0].colour,
          }
        : blended
        ? {
            id: 'reference',
            name: blended.map((read) => read.name).filter(Boolean).join(' AND ') || 'REFERENCE',
            breakup: blended.map((read) => read.breakup).filter(Boolean).join(' '),
            material: restyle.referenceMaterial(blended, overrides),
            accent,
          }
        : preset ? (overrides.spread || recolour ? restyle.presetWithOverrides(preset, overrides) : preset.id)
        : presetWords
      const referenceParts = parts && referencePicture
        ? parts.map((entry) => {
            const item = items[entry.item]
            return item.kind === 'preset'
              ? { colour: entry.colour, picture: 0, words: item.preset.material }
              : { colour: entry.colour, picture: item.picture }
          })
        : []
      // In parts mode the init is the repainted clip itself: no grey-out, no single tint.
      // 特效换风格只写了一句话、话里点了颜色（「颜色改成蓝色」）：垫底刷成这个颜色。灰垫底在这个力度下颜色回不来，
      // 2026-12-02 线上实测：说了改成蓝色，两版都还是白的
      // 桃子写成英文的描述带着用户原话里的颜色（setSupplement 的 colour），描述被改过就不再算
      const handed = state.supplementColour && state.supplementColour.text === state.supplement ? state.supplementColour.colour : null
      const saidColour = promptOnly && state.mode === 'restyle' && !state.icon && !state.motion ? restyle.splitSupplement(marked).colour || handed : null
      const tint = parts ? '' : accent || (saidColour && saidColour.tint) || undefined
      let partsClip = null
      if (parts) {
        setStatus('按部分上色素材', assignmentText(assignment))
        partsClip = await stoppable(recolouredSource(assignment))
      }
      let motionClip = null, motionExt = 'webm'
      if (state.motion && !partsClip) {
        setStatus('准备动作', skillShowsSubject(state.supplement) ? '抠出主体，让模型照着它画分身。' : '把主体变成剪影，只让模型看动作。')
        const staged = await stoppable(motionSilhouette({ keepLook: skillShowsSubject(state.supplement), bare: !motionNeedsSubject(state.supplement), ground: MOTION_GROUND.test(String(state.supplement || '')) }))
        motionClip = staged ? staged.blob : null
        motionExt = staged ? staged.ext : 'webm'
        state.motion.canvas = staged ? staged.canvas : null
        state.motion.place = staged ? staged.place : null
        state.motion.lead = staged ? staged.lead : 0
        state.motion.backdrop = staged ? staged.backdrop : null
        state.motion.shown = staged ? staged.shown : null
        state.motion.bare = staged ? !!staged.bare : false
        state.motion.ground = staged ? !!staged.ground : false
        state.motion.mark = staged ? staged.mark : null
        state.motion.subject = staged ? staged.subject : null
      }
      setStatus('准备运行时', '正在准备生成环境。')
      await stoppable(client.ensureRuntime({ reason: 'aifx-restyle' }))

      // On the Web a staged upload belongs to the one task that takes it, so every run (and every
      // candidate below) uploads afresh; the desktop runtime keeps the files and the names stay valid.
      const web = !!(typeof window === 'object' && window.NovaFlowWebRuntime && window.NovaFlowWebRuntime.isWeb)
      const uploadInputs = async () => {
        setStatus('上传素材', state.source.fileName)
        state.source.uploadedName = partsClip
          ? await stoppable(client.uploadFile(partsClip, 'parts-' + state.source.fileName.replace(/\.[^.]+$/, '') + '.webm'))
          : motionClip
          ? await stoppable(client.uploadFile(motionClip, 'motion-' + state.source.fileName.replace(/\.[^.]+$/, '') + '.' + motionExt))
          : await stoppable(client.uploadFile(state.source.blob, state.source.fileName))
        state.source.uploadedParts = Boolean(partsClip || motionClip)
        if (referencePicture) {
          for (const entry of references) {
            setStatus('上传参考图', entry.fileName)
            entry.uploadedName = await stoppable(client.uploadFile(entry.blob, entry.fileName))
          }
        }
      }
      // A repainted clip is uploaded on every run; the plain source's name is kept for the next.
      if (web || partsClip || motionClip || state.source.uploadedParts || !state.source.uploadedName || (referencePicture && references.some((entry) => !entry.uploadedName))) await uploadInputs()

      const label = presets.map((entry) => entry.label).join('+')
      const total = Math.max(1, Math.min(4, Math.round(state.candidateCount) || 1))
      // Earlier runs stay on the strip while the template stays: a rerun with
      // another style or wording adds to the row, and each candidate carries
      // the recipe that made it so clicking it puts that recipe back.
      const recipe = snapshotRecipe()
      const firstEnglish = supplementEnglish
      stageSpan = 1 / total
      for (let index = 0; index < total; index += 1) {
        if (state.abort.signal.aborted) throw new Error('AI 特效生成已取消')
        stageBase = index / total
        setProgress(0.01)
        if (web && index > 0) await uploadInputs()
        const makeOne = async (attempt) => {
        const seed = state.lockedSeed == null
          ? Math.floor(Math.random() * 0xffffffff)
          : (state.lockedSeed + index + attempt * 101) >>> 0
        const supplementEnglish = firstEnglish
        // 视频加特效又放了风格：分两步。第一步只按动作出特效，不给风格；第二步拿这段黑底特效去换风格。
        // 一步做（把风格和原视频一起给模型）时，模型会把风格套在角色身上，出来一个冰雕的角色，不是能单独用的特效层。
        const twoStep = Boolean(state.motion) && (Boolean(attribute) || (referencePicture && references.length > 0))
        let restyleSource = state.source.uploadedName
        const passLabel = (step) => [label, total > 1 ? '\u5019\u9009 ' + (index + 1) + '/' + total : '', twoStep ? '第 ' + step + ' 步，共 2 步' : ''].filter(Boolean).join(' \u00b7 ')
        const runPass = async (passWorkflow, from, to) => {
          restyle.validateWorkflow(passWorkflow)
          const startedAt = Date.now()
          return stoppable(client.submit(passWorkflow, {
            signal,
            // The node's own percentage when it reports one; otherwise a slow creep so the bar is alive.
            onProgress: ({ progress } = {}) => {
              if (signal.aborted) return
              const reported = Number(progress)
              const creep = 1 - Math.exp(-(Date.now() - startedAt) / 90000)
              state.detail = stageLabel
              setProgress(from + (to - from) * (reported > 0 ? reported / 100 : creep))
            },
          }))
        }
        // 视频加特效的画面是为特效另摆的（主体居中、四周留空间），不是原视频的大小
        const stageSize = state.motion && state.motion.canvas
          ? { width: state.motion.canvas.w, height: state.motion.canvas.h }
          : { width: state.source.width, height: state.source.height }
        const maxSide = undefined
        const stageLead = state.motion ? Number(state.motion.lead) || 0 : 0
        const stageDuration = state.source.duration * (1 - stageLead)
        const common = {
          supplement: supplementText,
          supplementEnglish,
          lifecycle: state.lifecycle,
          lifecycleClause: currentLifecycleClause(),
          width: stageSize.width,
          height: stageSize.height,
          maxSide,
          durationSec: stageDuration,
          // 2026-11-27 用户：「最好都按8步来做，质量差很多」。三种模式都是 8 步（工作流自己的默认还是 4，老节点不受影响）
          steps: AIFX_STEPS,
        }
        if (twoStep) {
          stageLabel = passLabel(1)
          setStatus('生成中', stageLabel)
          setProgress(0.03)
          const plain = await runPass(restyle.buildWorkflow({
            ...common, sourceVideo: state.source.uploadedName, referenceImages: [], referenceParts: [], attribute: '', seed,
            ...motionWorkflowOverrides({ english: supplementEnglish || supplementText }),
          }), 0.05, 0.45)
          const plainVideo = plain && Array.isArray(plain.videos) ? plain.videos[0] : null
          if (!plainVideo) throw new Error('AI 特效：第一步没有拿到特效视频，请再试一次')
          const response = await stoppable(fetch(String(plainVideo)))
          if (!response.ok) throw new Error('AI 特效：读取第一步的特效视频失败 (' + response.status + ')')
          const plainBlob = new Blob([await stoppable(response.arrayBuffer())], { type: 'video/mp4' })
          setStatus('上传素材', '第一步的特效')
          restyleSource = await stoppable(client.uploadFile(plainBlob, 'fxpass-' + seed + '.mp4'))
        }
        const workflow = restyle.buildWorkflow(twoStep ? {
          ...common, sourceVideo: restyleSource,
          referenceImages: referencePicture ? references.map((entry) => entry.uploadedName) : [],
          referenceParts, tint, attribute, strength: currentStrength(), seed,
        } : {
          sourceVideo: state.source.uploadedName,
          referenceImages: referencePicture ? references.map((entry) => entry.uploadedName) : [],
          referenceParts,
          tint,
          ...(parts ? { desaturate: 0 } : {}),
          attribute,
          supplement: supplementText,
          // Older compute nodes ignore these and keep using the Chinese above.
          supplementEnglish,
          supplementControls: controls ? { spread: controls.spread, colour: recolour ? recolour.words : '' } : undefined,
          shape: currentShape(),
          plainShape: currentPlainShape(),
          shapeArchetype: state.shapeArchetype,
          lifecycle: state.lifecycle,
          lifecycleClause: currentLifecycleClause(),
          strength: currentStrength(),
          width: stageSize.width,
          height: stageSize.height,
          maxSide,
          // The clip's own length decides how many frames H3 samples and how
          // fast the result plays back, so a 0.7s effect stays a 0.7s effect.
          durationSec: stageDuration,
          steps: AIFX_STEPS,
          seed,
          ...iconWorkflowOverrides({ promptOnly, english: supplementEnglish || supplementText, styled: Boolean(attribute) || references.length > 0, attribute, pictures: referencePicture ? references.length : 0 }),
          ...motionWorkflowOverrides({ english: supplementEnglish || supplementText, attribute, pictures: referencePicture ? references.length : 0 }),
          ...restyleWorkflowOverrides({ promptOnly, english: supplementEnglish || supplementText }),
        })
        stageLabel = passLabel(2)
        setStatus('生成中', stageLabel)
        if (!twoStep) setProgress(0.03)
        const result = await runPass(workflow, twoStep ? 0.5 : 0.05, 0.9)
        const frames = []
        let lifted = false
        let innerLayer = null, innerBlend = 'normal', looped = null, edgeFaded = false
        for (const url of result.frames) {
          frames.push(await client.loadImage(url))
          setProgress(0.9 + 0.1 * frames.length / Math.max(1, result.frames.length))
        }
        if (state.icon && state.icon.pick && state.icon.pick.route === 'keep' && state.icon.shown && frames.length) {
          // 模型是照着这张图一次画完的：按图自己的轮廓切成里外两层，图里那层正常混合，图外那层叠加
          setStatus('生成中', '按图的轮廓分成里外两层')
          try {
            // 先把每一帧对回原图（模型会把图画大一圈、每帧不一样），再按原图的轮廓切
            const aligned = registerToPicture(frames, state.icon.shown, iconPlacement())
            const cut = splitByPicture(aligned, state.icon, iconPlacement(), { still: state.icon.shown, covered: ICON_COVERED.test(String(state.supplement || '')) })
            if (cut) {
              frames.length = 0
              frames.push(...cut.outer)
              innerLayer = cut.inner
              innerBlend = cut.blend
            }
          } catch (error) { console.warn('[Foart aifx] split failed', error) }
        }
        // 图片上的循环特效：取最稳的一段接成循环（外层、里层按同一段取）
        if (state.icon && state.icon.pick && (state.icon.pick.route === 'keep' || state.icon.pick.route === 'bare')
          && (state.lifecycle === 'loop' || LOOP_WORDS.test(String(state.supplement || '') + ' ' + String(supplementEnglish || '')))) {
          try {
            const loop = steadyLoop(frames, innerLayer && innerBlend === 'additive' && ICON_SWEEP.test(String(state.supplement || '') + ' ' + String(supplementEnglish || '')) ? innerLayer : null)
            if (loop) {
              const kept = loop.pick(frames)
              if (innerLayer) innerLayer = loop.pick(innerLayer)
              frames.length = 0
              frames.push(...kept)
              looped = { start: loop.start, count: loop.count }
            }
          } catch (error) { console.warn('[Foart aifx] loop failed', error) }
        }
        // 图片上的特效有东西到了画面边（哪怕只是光晕）：往外的部分渐隐掉，画面边上什么都不留（界面特效不许被切）
        if (state.icon && frames.length && leavesFrame(frames, EDGE_GLOW)) {
          try {
            // 开头有东西从画面外掉进来（模型爱画「一滴落下再炸开」）：还贴着画面边的那几帧不要，从它整个进了画面开始
            let skip = 0
            while (skip < Math.floor(frames.length * 0.3) && leavesFrame([frames[skip]])) skip += 1
            if (skip) { frames.splice(0, skip); if (innerLayer) innerLayer.splice(0, skip) }
            const faded = fadeOutward(frames)
            frames.length = 0
            frames.push(...faded)
            if (innerLayer) innerLayer = fadeOutward(innerLayer)
            edgeFaded = true
          } catch (error) { console.warn('[Foart aifx] outward fade failed', error) }
        }
        // 不带图做的一次性特效（爆开、溅开）：大小由软件定，不铺满画面
        if (state.icon && state.icon.pick && state.icon.pick.route === 'bare' && !looped && frames.length) {
          try {
            const sized = fitBurst(frames)
            if (sized !== frames) { frames.length = 0; frames.push(...sized) }
          } catch (error) { console.warn('[Foart aifx] burst size failed', error) }
        }
        // 脚下的特效：地上那部分收到和角色相称（模型自己会把法阵铺满画面）
        if (state.motion && state.motion.ground && state.motion.mark && frames.length) {
          try {
            const fitted = fitGround(frames, state.motion.mark)
            if (fitted !== frames) { frames.length = 0; frames.push(...fitted) }
          } catch (error) { console.warn('[Foart aifx] ground fit failed', error) }
        }
        if (state.motion && frames.length) {
          // 2026-11-27 用户：遮罩错帧。模型只出固定档位的帧数（22 / 39 / 56 / 73），每一帧对应动作视频里按 24 帧/秒数的那一帧；
          // 以前把这些帧拉伸到和原视频一样长来放（2.44 秒的片子拉慢 4%，1.49 秒的拉快 9%），越往后错得越多。
          // 现在按真实时间一帧对一帧：整段排成「原视频时长 × 24」帧，片头没做的那段和模型没出到的尾巴是空帧，多出来的帧不要。
          const first = frames[0]
          const blank = document.createElement('canvas')
          blank.width = first.naturalWidth || first.width
          blank.height = first.naturalHeight || first.height
          const fill = blank.getContext('2d')
          fill.fillStyle = '#000'
          fill.fillRect(0, 0, blank.width, blank.height)
          const total = Math.max(1, Math.round(state.source.duration * MODEL_FPS))
          const head = Math.min(total, Math.round(state.source.duration * stageLead * MODEL_FPS))
          // 模型是照着真角色画的（纯色底、不是分身技能）：先把角色去掉，并按角色的姿势把每一帧对回源视频的时间
          let timed = null
          if (state.motion.shown && !skillShowsSubject(state.supplement)) {
            setStatus('生成中', '逐帧对回源视频，把角色从特效里去掉')
            try { timed = liftEffect(frames, state.motion.shown) } catch (error) { console.warn('[Foart aifx] lift failed', error) }
          }
          lifted = Boolean(timed)
          const laid = []
          for (let index = 0; index < total; index += 1) {
            const from = index - head
            const frame = timed ? (from >= 0 && from < timed.length ? timed[from] : null) : (from >= 0 && from < frames.length ? frames[from] : null)
            laid.push(frame || blank)
          }
          frames.length = 0
          frames.push(...laid)
        }
        // 2026-12-03 法师施法：寒气铺到了特效画面的左右两边，被切成两条直边。视频加特效有东西到了画面边上就往里淡出（淡得宽一些），
        // 在这里做：画板上盖回视频的那层、导出的序列帧都从这些帧来
        if (state.motion && frames.length && leavesFrame(frames, EDGE_GLOW)) {
          try {
            const soft = softenEdges(frames, 0.12)
            frames.length = 0
            frames.push(...soft)
          } catch (error) { console.warn('[Foart aifx] edge fade failed', error) }
        }
        // 这一版是在哪个画面里做的：素材垫在画面的哪一块（换了「特效范围」以后老结果还按它自己的摆）
        const place = state.icon ? iconPlacement() : state.motion && state.motion.place ? { ...state.motion.place } : null
        // 纯色底的视频：遮罩由软件逐帧抠。frames 换成「角色身后」那层，抠出的角色和「身前」那层另外存着
        let layers = null
        // 已经由 liftEffect 去掉角色的不用再抠；它没做成的（出错）才退回按源视频抠主体
        // 不带角色做的是完整的一层，不挖
        if (!lifted && state.motion && state.motion.backdrop && !state.motion.bare && place && !skillShowsSubject(state.supplement)) {
          setStatus('生成中', '按视频逐帧抠出主体，分出身后、身前两层')
          try { layers = splitByMask(frames, place, state.motion.backdrop) } catch (error) { console.warn('[Foart aifx] mask split failed', error) }
          if (layers) { frames.length = 0; frames.push(...layers.back) }
        }
        // 这一版交付时要放大几倍，主体才回到它在原视频里的大小
        const first = frames[0]
        const frameWidth = first && (first.naturalWidth || first.width)
        const deliver = state.motion && place && frameWidth && state.source.width
          ? clamp(state.source.width / (place.w * frameWidth), 1, 4)
          : 1
        // 角色已经从特效里去掉的这一路：画板对比时把抠成透明的特效直接盖在源视频上，
        // 盖住角色的地方就真的盖住（黑底相加的话角色会透出来），和拿去游戏里用的样子一致
        let overlay = null
        if (lifted) {
          const seen = new Map()
          overlay = frames.map((frame) => {
            if (!seen.has(frame)) {
              let keyed = null
              try { keyed = typeof client.keyFrameToRgba === 'function' ? client.keyFrameToRgba(frame, {}) : null } catch (_) { keyed = null }
              seen.set(frame, keyed)
            }
            return seen.get(frame)
          })
          if (!overlay.some(Boolean)) overlay = null
        }
        const under = Boolean(state.icon && state.icon.pick && state.icon.pick.route === 'bare' && ICON_UNDER.test(String(state.supplement || '')))
        return { seed, result, frames, recipe, place, deliver, lifted, under, inner: innerLayer, innerBlend, looped, edgeFaded, blend: blendFor(String(state.supplement || '') + ' ' + String(supplementEnglish || '')), cutout: layers ? layers.cutout : null, front: layers ? layers.front : null, frontKeyed: layers ? layers.frontKeyed || null : overlay, cut: state.icon ? leavesFrame(frames) : state.motion ? touchesEdge(frames) : false, glowEdge: Boolean(state.icon) && leavesFrame(frames, EDGE_GLOW) }
        }
        // 每个结果只生成一次（重做太费时间）。画面里已经给特效留足了空间；还是顶到边的，边缘淡出，不留一刀切的硬边。
        const candidate = await makeOne(0)
        if (candidate.cut) { candidate.frames = softenEdges(candidate.frames); candidate.faded = true }
        // 只是光晕漫到了边上：收掉边上的光晕，不算超出
        else if (candidate.glowEdge) candidate.frames = softenEdges(candidate.frames)
        const result = candidate.result, frames = candidate.frames

        state.candidates.push(candidate)
        // Show the first one the moment it lands rather than leaving the canvas
        // empty while the rest render.
        if (index === 0) {
          state.selectedCandidate = state.candidates.length - 1
          state.result = result
          state.resultFrames = frames
          state.playhead = 0

          syncPreviewMode()
          refreshUi()
          drawPreview()
          // 放了旧工程：一出结果画板就按工程的帧数和循环播
          void spinePreview().catch((error) => console.warn('[Foart aifx] Spine project preview', error))
        }
        renderCandidates()
        void saveCandidateToWarehouse(candidate)
      }
    } catch (error) {
      // A stopped run ends quietly; the candidates that did land stay.
      if (!state.abort?.signal.aborted) throw error
    } finally {
      panelModel = ''
      window.removeEventListener('novaflow:web-task-wait', onWait)
      const stopped = Boolean(state.abort?.signal.aborted)
      state.progress = 0
      // The summary has to be written after the flag clears: setStatusFromState
      // deliberately leaves a run's progress text alone while one is in flight.
      state.isGenerating = false
      state.abort = null
      if (stopped) setStatus('已中止', '')
      else setStatusFromState()
      // 这次做出来的里面有顶到范围边缘被切的：明说，并告诉怎么办
      const cutNow = state.candidates.filter((candidate) => candidate.cut && !candidate.cutTold)
      cutNow.forEach((candidate) => { candidate.cutTold = true })
      if (cutNow.length) showNotice((cutNow.length > 1 ? '有 ' + cutNow.length + ' 版' : '这一版') + '特效超出了范围，边缘做了淡出。想要完整的，把「范围」调宽再生成。', 'error')
      refreshUi()
      drawPreview()
    }
  }

  /** 被切的那一版：四条边往里 7% 淡到黑（抠成透明后就是淡出），不留一刀切的硬边。 */
  const softenEdges = (frames, share = 0.07) => {
    const done = new Map()
    return frames.map((frame) => {
      if (done.has(frame)) return done.get(frame)
      const w = frame.naturalWidth || frame.width, h = frame.naturalHeight || frame.height
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const context = canvas.getContext('2d')
      context.drawImage(frame, 0, 0, w, h)
      const band = Math.round(Math.min(w, h) * share)
      const fade = (x0, y0, x1, y1, rx, ry, rw, rh) => {
        const gradient = context.createLinearGradient(x0, y0, x1, y1)
        gradient.addColorStop(0, 'rgba(0, 0, 0, 1)')
        gradient.addColorStop(1, 'rgba(0, 0, 0, 0)')
        context.fillStyle = gradient
        context.fillRect(rx, ry, rw, rh)
      }
      fade(0, 0, 0, band, 0, 0, w, band)
      fade(0, h, 0, h - band, 0, h - band, w, band)
      fade(0, 0, band, 0, 0, 0, band, h)
      fade(w, 0, w - band, 0, w - band, 0, band, h)
      done.set(frame, canvas)
      return canvas
    })
  }
  /**
   * 特效是不是顶到了画面边缘（也就是超出「范围」被切了）：抽几帧缩小了看最外一圈有没有成片的亮。
   * 提示词管不住模型把「巨大」画满，所以结果出来后量一下，顶边了就明说，让用户调宽范围或把特效写小。
   */
  // 画面边上有多亮算「有东西」：成形的东西（水滴、圆环、射线）很亮，按 EDGE_SOLID 算被切；
  // 只是一层很淡的光晕漫到了边上（闪光那一下）按 EDGE_GLOW 算：不是形状被切，把边上的光晕收掉就看不出来
  const EDGE_SOLID = 110, EDGE_GLOW = 40
  /** 界面特效一点都不许被切：每一帧都看，画面最外一圈上只要有一小段是亮的就算超出。 */
  const leavesFrame = (frames, level = EDGE_SOLID) => {
    if (!frames || !frames.length) return false
    const size = 128
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d', { willReadFrequently: true })
    for (const frame of frames) {
      if (!frame) continue
      context.fillStyle = '#000'
      context.fillRect(0, 0, size, size)
      context.drawImage(frame, 0, 0, size, size)
      const { data } = context.getImageData(0, 0, size, size)
      let lit = 0
      const bright = (x, y) => { const at = (y * size + x) * 4; return Math.max(data[at], data[at + 1], data[at + 2]) > level }
      for (let i = 0; i < size; i += 1) {
        if (bright(i, 0)) lit += 1
        if (bright(i, size - 1)) lit += 1
        if (bright(0, i)) lit += 1
        if (bright(size - 1, i)) lit += 1
      }
      if (lit >= 4) return true
    }
    return false
  }

  /**
   * 2026-11-29 用户：UI 类的特效绝对不能被切边。模型总把画面铺满、让水滴火星飞出去（让它画小、留黑边都不听）。
   * 往外飞的东西离画面中心越远越淡，到画面边之前淡完：一圈圆的渐隐，像飞远了散掉，画面边上什么都不剩。
   * 从 RING_FADE_FROM 开始淡，到 RING_FADE_TO 淡完（按到中心的距离占画面半宽 / 半高的比例，椭圆）。
   */
  const RING_FADE_FROM = 0.7, RING_FADE_TO = 0.96
  const fadeOutward = (frames) => {
    const first = frames.find((frame) => frame && (frame.naturalWidth || frame.width))
    if (!first) return frames
    const W = first.naturalWidth || first.width, H = first.naturalHeight || first.height
    const shade = document.createElement('canvas')
    shade.width = W
    shade.height = H
    const shadeContext = shade.getContext('2d')
    // 在单位圆上画径向渐变，再拉成椭圆铺满画面；角上（比 1 还远）是全黑
    shadeContext.setTransform(W / 2, 0, 0, H / 2, W / 2, H / 2)
    const ring = shadeContext.createRadialGradient(0, 0, RING_FADE_FROM, 0, 0, RING_FADE_TO)
    ring.addColorStop(0, 'rgba(0, 0, 0, 0)')
    ring.addColorStop(0.5, 'rgba(0, 0, 0, 0.6)')
    ring.addColorStop(1, 'rgba(0, 0, 0, 1)')
    shadeContext.fillStyle = ring
    shadeContext.fillRect(-2, -2, 4, 4)
    const done = new Map()
    return frames.map((frame) => {
      if (done.has(frame)) return done.get(frame)
      const canvas = document.createElement('canvas')
      canvas.width = W
      canvas.height = H
      const draw = canvas.getContext('2d')
      draw.drawImage(frame, 0, 0, W, H)
      draw.drawImage(shade, 0, 0)
      done.set(frame, canvas)
      return canvas
    })
  }

  /**
   * 2026-11-29 用户：「就不能做的小一点。一定要全尺寸爆开？」不带图做的爆开，模型总是铺满画面。
   * 量出整段里成形的东西（够亮的）离画面中心最远到哪，整层以中心为准缩到画面的 BURST_REACH。只缩不放，最多缩一半。
   * 图标占画面六成（范围「标准」）时特效约到图标的 1.2 倍；范围调宽，图标变小，特效相对图标就更大。
   */
  const BURST_REACH = 0.72
  const fitBurst = (frames) => {
    const first = frames.find((frame) => frame && (frame.naturalWidth || frame.width))
    if (!first) return frames
    const W = first.naturalWidth || first.width, H = first.naturalHeight || first.height
    const size = 128
    const probe = document.createElement('canvas')
    probe.width = probe.height = size
    const context = probe.getContext('2d', { willReadFrequently: true })
    let reach = 0
    for (const frame of frames) {
      context.fillStyle = '#000'
      context.fillRect(0, 0, size, size)
      context.drawImage(frame, 0, 0, size, size)
      const { data } = context.getImageData(0, 0, size, size)
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const at = (y * size + x) * 4
          if (Math.max(data[at], data[at + 1], data[at + 2]) <= EDGE_SOLID) continue
          const far = Math.max(Math.abs(x + 0.5 - size / 2), Math.abs(y + 0.5 - size / 2)) / (size / 2)
          if (far > reach) reach = far
        }
      }
    }
    if (!(reach > BURST_REACH * 1.04)) return frames
    const scale = Math.max(0.5, BURST_REACH / reach)
    const done = new Map()
    return frames.map((frame) => {
      if (done.has(frame)) return done.get(frame)
      const canvas = document.createElement('canvas')
      canvas.width = W
      canvas.height = H
      const draw = canvas.getContext('2d')
      draw.fillStyle = '#000'
      draw.fillRect(0, 0, W, H)
      draw.imageSmoothingEnabled = true
      draw.imageSmoothingQuality = 'high'
      draw.setTransform(scale, 0, 0, scale, W / 2 * (1 - scale), H / 2 * (1 - scale))
      draw.drawImage(frame, 0, 0, W, H)
      done.set(frame, canvas)
      return canvas
    })
  }

  /**
   * 视频加特效的画板看哪一块：原片所在的矩形，加上整段特效实际铺到的地方，四周留一点边。
   * 返回占特效画面的比例 { x, y, w, h }；每个结果只量一次。
   */
  const motionView = (made, frames) => {
    if (made.view) return made.view
    const size = 96
    const probe = document.createElement('canvas')
    probe.width = probe.height = size
    const context = probe.getContext('2d', { willReadFrequently: true })
    let x0 = made.place.x, y0 = made.place.y, x1 = made.place.x + made.place.w, y1 = made.place.y + made.place.h
    // 按列、按行数亮的像素：零星飘远的几个火星不算（不然一两个点就把整张大画面都算进来，原片还是很小）
    const columns = new Float64Array(size), rows = new Float64Array(size)
    const seen = new Set()
    for (const frame of frames) {
      if (!frame || seen.has(frame)) continue
      seen.add(frame)
      context.fillStyle = '#000'
      context.fillRect(0, 0, size, size)
      context.drawImage(frame, 0, 0, size, size)
      const { data } = context.getImageData(0, 0, size, size)
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const at = (y * size + x) * 4
          if (Math.max(data[at], data[at + 1], data[at + 2]) <= 28) continue
          columns[x] += 1
          rows[y] += 1
        }
      }
    }
    const span = (counts) => {
      let most = 0
      for (let i = 0; i < size; i += 1) if (counts[i] > most) most = counts[i]
      if (!most) return null
      const floor = most * 0.04
      let from = 0, to = size - 1
      while (from < size && counts[from] < floor) from += 1
      while (to > from && counts[to] < floor) to -= 1
      return { from: from / size, to: (to + 1) / size }
    }
    const across = span(columns), down = span(rows)
    if (across) { x0 = Math.min(x0, across.from); x1 = Math.max(x1, across.to) }
    if (down) { y0 = Math.min(y0, down.from); y1 = Math.max(y1, down.to) }
    const pad = 0.04
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(1, x1 + pad); y1 = Math.min(1, y1 + pad)
    made.view = { x: x0, y: y0, w: Math.max(0.05, x1 - x0), h: Math.max(0.05, y1 - y0) }
    return made.view
  }

  const touchesEdge = (frames) => {
    if (!frames || !frames.length) return false
    const size = 96
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d', { willReadFrequently: true })
    const picks = [0.3, 0.45, 0.6, 0.75].map((along) => frames[Math.min(frames.length - 1, Math.round(along * (frames.length - 1)))])
    for (const frame of picks) {
      if (!frame) continue
      context.fillStyle = '#000'
      context.fillRect(0, 0, size, size)
      context.drawImage(frame, 0, 0, size, size)
      const { data } = context.getImageData(0, 0, size, size)
      let lit = 0
      const bright = (x, y) => { const at = (y * size + x) * 4; return Math.max(data[at], data[at + 1], data[at + 2]) > 70 }
      for (let i = 0; i < size; i += 1) {
        if (bright(i, 0)) lit += 1
        if (bright(i, size - 1)) lit += 1
        if (bright(0, i)) lit += 1
        if (bright(size - 1, i)) lit += 1
      }
      // 一圈 384 个点里有 6% 以上是亮的：不是零星火星，是特效本体压在边上
      if (lit > size * 4 * 0.06) return true
    }
    return false
  }

  // Every candidate is a fresh random seed, so a result the artist likes can
  // never be asked for again - not the same one with another style, not a
  // neighbour of it. Locking takes that candidate's seed and the next run
  // starts from it, candidate N getting seed+N, so the first one reproduces
  // exactly and the rest are its neighbours.
  const toggleSeedLock = () => {
    if (state.lockedSeed != null) {
      state.lockedSeed = null
    } else {
      const candidate = state.candidates[state.selectedCandidate]
      if (!candidate) return
      state.lockedSeed = candidate.seed
    }
    refreshUi()
  }

  // What the panel was set to when a candidate was made. The reference images
  // travel as their blobs: removing one revokes its object URL, so the entries
  // themselves cannot be kept.
  const snapshotRecipe = () => ({
    presets: state.presets.slice(),
    supplement: state.supplement,
    strength: state.strength,
    references: state.references.map((entry) => ({ blob: entry.blob, fileName: entry.fileName })),
    shapeArchetype: state.shapeArchetype,
    shapeAuto: state.shapeAuto,
    lifecycle: state.lifecycle,
    lifecycleAuto: state.lifecycleAuto,
  })

  const restoreRecipe = async (recipe) => {
    if (!recipe) return
    state.presets = Array.isArray(recipe.presets) ? recipe.presets.slice() : []
    state.supplement = recipe.supplement
    state.strength = recipe.strength
    state.shapeArchetype = recipe.shapeArchetype
    state.shapeAuto = recipe.shapeAuto
    state.lifecycle = recipe.lifecycle
    state.lifecycleAuto = recipe.lifecycleAuto
    const wanted = recipe.references || []
    const same = wanted.length === state.references.length && wanted.every((item, index) => item.blob === state.references[index].blob)
    if (!same) {
      clearReferences()
      for (const item of wanted) await adoptReference(item.blob, item.fileName)
    }
  }

  // Each candidate goes to the 仓库 as the black-plate MP4 H3 rendered, one
  // file per candidate. The web runtime keeps this panel's tasks out of the
  // automatic save (dozens of raw PNG frames per candidate), and nothing else
  // put the result anywhere. The plate is the finished clip and doubles as a
  // template for another pass.
  const asciiPart = (value) => String(value == null ? '' : value).normalize('NFKD').replace(/[^\x00-\x7f]/g, '').replace(/[^A-Za-z0-9+-]+/g, '_').replace(/_+/g, '_').replace(/^[_+-]+|[_+-]+$/g, '').slice(0, 40)
  const candidateFileName = (candidate) => {
    const saved = state.userTemplates.find(item => item.id === state.userTemplateId)
    const template = saved ? saved.label
      : String(state.source && state.source.fileName || 'template').replace(/\.[^.]+$/, '')
    const recipe = candidate.recipe || {}
    const referenceCount = (recipe.references || []).length
    // file names are ASCII (2026-11-14 用户：特效生成的资源不能是中文): the template's ASCII part (or its id), the preset ids, the seed
    const presetIds = (recipe.presets || []).map((id) => asciiPart(id)).filter(Boolean)
    const mat = referenceCount ? [...presetIds, 'ref' + referenceCount].join('+') : presetIds.length ? presetIds.join('+') : (asciiPart(recipe.supplement) || 'custom')
    return ['aifx', asciiPart(template) || asciiPart(saved && saved.id) || 'template', asciiPart(mat) || 'custom', candidate.seed].filter(Boolean).join('_') + '.mp4'
  }

  const saveCandidateToWarehouse = async (candidate) => {
    const warehouse = window.NovaFlowWebWarehouse
    if (!warehouse || typeof warehouse.save !== 'function') return
    const videos = candidate.result && Array.isArray(candidate.result.videos) ? candidate.result.videos : []
    if (!videos.length) return
    try {
      const response = await fetch(String(videos[0]))
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const bytes = await response.arrayBuffer()
      candidate.saved = await warehouse.save({ blob: new Blob([bytes], { type: 'video/mp4' }), name: candidateFileName(candidate) })
      // 仓库会把文件改成自己的名字（Video_日期_序号）：资源列表里这一条跟着显示仓库里的真名，去仓库找得到
      const named = (name) => { if (!name) return; candidate.savedName = String(name); resourcesKey = ''; renderResources() }
      const saved = candidate.saved
      if (saved && saved.pending && saved.id && typeof warehouse.whenSaved === 'function') warehouse.whenSaved(saved.id, named)
      else if (saved && !saved.pending) named(saved.name)
    } catch (error) {
      console.warn('[Foart aifx] 结果入库失败', error)
    }
  }

  // Scrubbing across revisions should compare the same instant. Unrelated
  // candidates and other resources still start at frame zero.
  const revisionFamilies = new WeakMap()
  const selectCandidate = async (index) => {
    const candidate = state.candidates[index]
    if (!candidate) return
    const family = revisionFamilies.get(candidate)
    const aligned = family && family === revisionFamilies.get(state.candidates[state.selectedCandidate]) &&
      state.resultFrames.length === candidate.frames.length
    stopPlayback()
    state.selectedCandidate = index
    state.result = candidate.result
    state.resultFrames = candidate.frames
    if (!aligned) state.playhead = 0
    syncPreviewMode()
    renderCandidates()
    // The strip is the memory of what was tried: picking a candidate puts its
    // style, wording and reference back so 生成 continues from that version.
    // Not while a run is still reading these for its remaining candidates.
    if (!state.isGenerating) await restoreRecipe(candidate.recipe)
    refreshUi()
    drawPreview()
    if (candidate.rawInner) candidate.inner = candidate.rawInner
    await spinePreview().catch((error) => console.warn('[Foart aifx] Spine project preview', error))
  }

  const renderCandidates = () => {
    const host = state.refs.candidates
    if (!host) return
    // 结果现在列在右侧资源列表里（见 renderResources），这条横排不再显示
    host.hidden = true
    host.innerHTML = ''
    renderResources()
    if (host.hidden) return
    state.candidates.forEach((candidate, index) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'aifx-candidate' + (index === state.selectedCandidate ? ' is-active' : '')
      button.title = '\u5019\u9009 ' + (index + 1) + ' \u00b7 seed ' + candidate.seed
      const thumb = document.createElement('canvas')
      thumb.width = 62
      thumb.height = 62
      // A frame from a third of the way in: the opening frames of most elements
      // look alike and the tail is usually empty.
      const frame = candidate.frames[Math.floor(candidate.frames.length * 0.35)] || candidate.frames[0]
      if (frame) {
        const context = thumb.getContext('2d')
        const width = frame.naturalWidth || frame.width
        const height = frame.naturalHeight || frame.height
        const size = Math.min(width, height)
        context.drawImage(frame, (width - size) / 2, (height - size) / 2, size, size, 0, 0, 62, 62)
      }
      button.appendChild(thumb)
      const badge = document.createElement('span')
      badge.className = 'aifx-candidate-index'
      badge.textContent = String(index + 1)
      button.appendChild(badge)
      button.addEventListener('click', guard(() => selectCandidate(index)))
      host.appendChild(button)
    })
    // Keep the selected one in view once the row is longer than the column.
    const active = host.children[state.selectedCandidate]
    if (active && host.scrollWidth > host.clientWidth) {
      host.scrollLeft = clamp(active.offsetLeft - (host.clientWidth - active.offsetWidth) / 2, 0, host.scrollWidth - host.clientWidth)
    }
  }

  // The only place the preview mode is decided.
  const syncPreviewMode = () => {
    state.previewMode = state.resultFrames.length ? 'compare' : 'template'
    return state.previewMode
  }

  const frameCount = () => {
    if (state.previewMode === 'template') return state.sourceFrames.length
    if (state.resultFrames.length) return state.resultFrames.length
    return state.sourceFrames.length
  }

  const stopPlayback = () => {
    state.playing = false
    if (state.playTimer) {
      clearInterval(state.playTimer)
      state.playTimer = 0
    }
  }

  const togglePlayback = () => {
    if (state.playing) {
      stopPlayback()
      refreshUi()
      return
    }
    const total = frameCount()
    if (total < 2) return
    state.playing = true
    state.playTimer = setInterval(() => {
      state.playhead = (state.playhead + 1) % frameCount()
      refreshUi()
      drawPreview()
    }, Math.round(1000 / PREVIEW_FPS))
    refreshUi()
  }


  // --- libraries ------------------------------------------------------------
  // Both pickers are what the particle editor's 模板库 is: a panel over the
  // preview with a five-column grid of cards, a 16:10 thumbnail playing in
  // each and a name under it; the template library also has the dashed
  // "点击存储" card first, a × on every card and 重置. The template cards
  // play the shipped clips; the style cards play a 240px cut of each style's
  // own crescent render, so what the artist picks from is what the recipe
  // actually produces.
  const STYLE_PREVIEW_URL = (id) => './aifx-styles/' + id + '.mp4'

  // --- the template store --------------------------------------------------
  // Saved templates live in userData under one key, like the particle
  // library's `templates`: metadata plus the clip as base64. The desktop
  // app writes it through user-data-write (encrypted per machine); the 4783
  // preview has no such IPC, so it falls back to IndexedDB, which keeps the
  // feature testable there.
  const TEMPLATE_STORE_KEY = 'aifxTemplates'
  const TEMPLATE_CLIP_MAX_BYTES = 24 * 1024 * 1024

  const idb = (mode, run) => new Promise((resolve, reject) => {
    const open = indexedDB.open('novaflow-aifx', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('kv')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('kv', mode)
      const request = run(tx.objectStore('kv'))
      request.onerror = () => reject(request.error)
      request.onsuccess = () => resolve(request.result)
      tx.oncomplete = () => db.close()
    }
  })

  const readTemplateStore = async () => {
    const api = window.electronAPI
    if (api && typeof api.loadUserData === 'function') {
      const result = await api.loadUserData(TEMPLATE_STORE_KEY)
      if (result && result.ok === false) throw new Error(String(result.error || '模板库读取失败'))
      const data = result && typeof result === 'object' && 'data' in result ? result.data : result
      return data && typeof data === 'object' ? data : null
    }
    return idb('readonly', (store) => store.get(TEMPLATE_STORE_KEY))
  }

  const writeTemplateStore = async (data) => {
    const api = window.electronAPI
    if (api && typeof api.saveUserData === 'function') {
      const result = await api.saveUserData({ key: TEMPLATE_STORE_KEY, data })
      if (result && result.ok === false) throw new Error(String(result.error || '模板库保存失败'))
      return
    }
    await idb('readwrite', (store) => store.put(data, TEMPLATE_STORE_KEY))
  }

  const ensureTemplateStore = async () => {
    if (state.templateStoreLoaded) return
    state.templateStoreLoaded = true
    let data = null
    try {
      data = await readTemplateStore()
    } catch (error) {
      console.warn('[AI 特效] 模板库读取失败，按空库处理', error)
    }
    const items = data && Array.isArray(data.items) ? data.items : []
    // 2026-10-16 用户：「以前存进去的删掉好了」——第 2 版之前存的模板只有视频、没有工程（不能「编辑」），
    // 读到旧库时一次清掉并按新格式存回；新库里用「点击存储」存的素材照常保留
    const legacy = !!data && !(Number(data.version) >= 2)
    state.userTemplates = items
      .filter(item => item && typeof item === 'object' && item.id && item.data)
      .filter(item => !legacy || item.project)
      .map(item => ({ ...item, objectUrl: '' }))
    if (legacy) {
      try {
        await persistTemplateStore()
      } catch (error) {
        console.warn('[AI 特效] 旧模板清理后写回失败', error)
      }
    }
  }

  const persistTemplateStore = () => writeTemplateStore({
    version: 2,
    items: state.userTemplates.map(({ objectUrl, ...item }) => item),
  })

  const blobToBase64 = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error || new Error('读取素材失败'))
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.readAsDataURL(blob)
  })

  const base64ToBlob = (data, mime) => {
    const binary = atob(String(data || ''))
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    return new Blob([bytes], { type: mime || 'video/mp4' })
  }

  const userTemplateUrl = (item) => {
    if (!item.objectUrl) item.objectUrl = URL.createObjectURL(base64ToBlob(item.data, item.mime))
    return item.objectUrl
  }

  const defaultTemplateName = () => {
    const user = state.userTemplates.find(item => item.id === state.userTemplateId)
    if (user) return user.label
    const fileName = state.source ? String(state.source.fileName || '') : ''
    return fileName.replace(/\.[a-z0-9]{1,5}$/i, '') || '模板'
  }

  const saveCurrentAsTemplate = async (name) => {
    if (!state.source) throw new Error('AI 特效：先上传素材，再存进模板库')
    if (state.source.blob.size > TEMPLATE_CLIP_MAX_BYTES) {
      throw new Error('AI 特效：素材超过 24 MB，存不进模板库')
    }
    await ensureTemplateStore()
    const label = String(name || '').trim() || defaultTemplateName()
    const item = {
      id: 'user-' + Date.now().toString(36) + '-' + Math.random().toString(16).slice(2, 8),
      label,
      fileName: String(state.source.fileName || 'template.mp4'),
      mime: state.source.blob.type || 'video/mp4',
      size: state.source.blob.size,
      width: state.source.width,
      height: state.source.height,
      createdAt: Date.now(),
      // What the detector (or a built-in's own metadata) settled on, so the
      // template comes back exactly as it was when it was saved.
      archetype: state.shapeArchetype,
      lifecycle: state.lifecycle,
      data: await blobToBase64(state.source.blob),
      objectUrl: '',
    }
    state.userTemplates.push(item)
    await persistTemplateStore()
    state.userTemplateId = item.id
    refreshUi()
    return item.id
  }

  // A clip from 模板制作 (or 骨骼动画 → 特效扫光 → 存入 AI 特效模板库). It keeps the project
  // (base picture included) so 编辑 reopens it; `id` updates that template in place.
  const addTemplate = async ({ blob: given, label, width, height, ai, project, id } = {}) => {
    // 骨骼动画编辑器在 iframe 里：它的 Blob 不是本页的 Blob（instanceof 不认），按样子判断，复制一份本页的
    if (!given || typeof given.size !== 'number' || typeof given.arrayBuffer !== 'function') throw new Error('AI 特效：没有模板视频')
    const blob = new Blob([await given.arrayBuffer()], { type: given.type || 'video/mp4' })
    if (blob.size > TEMPLATE_CLIP_MAX_BYTES) throw new Error('AI 特效：模板超过 24 MB，存不进模板库')
    await ensureTemplateStore()
    const words = ai || {}
    const fields = {
      label: String(label || '').trim() || '模板',
      fileName: (String(label || 'template').trim() || 'template') + '.mp4',
      mime: blob.type || 'video/mp4',
      size: blob.size,
      width: Number(width) || 0,
      height: Number(height) || 0,
      archetype: String(words.archetype || ''),
      lifecycle: String(words.lifecycle || ''),
      shape: String(words.shape || ''),
      plainShape: String(words.plainShape || words.shape || ''),
      project: project || null,
      data: await blobToBase64(blob),
    }
    const existing = id ? state.userTemplates.find(item => item.id === String(id)) : null
    if (existing) {
      if (existing.objectUrl) {
        try { URL.revokeObjectURL(existing.objectUrl) } catch (_) {}
      }
      Object.assign(existing, fields, { objectUrl: '', updatedAt: Date.now() })
    } else {
      state.userTemplates.push({ id: 'user-' + Date.now().toString(36) + '-' + Math.random().toString(16).slice(2, 8), createdAt: Date.now(), objectUrl: '', ...fields })
    }
    await persistTemplateStore()
    refreshUi()
    if (state.libraryKind === 'template' && state.refs.library && !state.refs.library.hidden) await openLibrary('template')
    return existing ? existing.id : state.userTemplates[state.userTemplates.length - 1].id
  }

  // Clicking a card's name edits it in place. A built-in keeps its shipped
  // label in code, so the new one is stored as an override beside the
  // deletions and 重置 clears both.
  const renameTemplate = async (id, label) => {
    await ensureTemplateStore()
    const key = String(id || '')
    const next = String(label || '').trim()
    if (!next) return false
    const user = state.userTemplates.find(item => item.id === key)
    if (user) {
      if (user.label === next) return false
      user.label = next
    } else {
      return false
    }
    await persistTemplateStore()
    refreshUi()
    return true
  }

  const deleteTemplate = async (id) => {
    await ensureTemplateStore()
    const key = String(id || '')
    const user = state.userTemplates.find(item => item.id === key)
    if (user) {
      if (user.objectUrl) {
        try { URL.revokeObjectURL(user.objectUrl) } catch (_) {}
      }
      state.userTemplates = state.userTemplates.filter(item => item.id !== key)
      if (state.userTemplateId === key) state.userTemplateId = ''
    } else {
      return false
    }
    await persistTemplateStore()
    refreshUi()
    return true
  }

  const loadUserTemplate = async (id) => {
    await ensureTemplateStore()
    const item = state.userTemplates.find(entry => entry.id === String(id || ''))
    if (!item) throw new Error('AI 特效：这个模板已经不在库里')
    if (state.source && state.userTemplateId === item.id) return
    setStatus('载入中', item.label)
    refreshUi()
    await adoptSource(base64ToBlob(item.data, item.mime), item.fileName, { kind: 'clip' })
    const shapes = SHAPES()
    if (item.archetype && shapes && shapes.ARCHETYPES[item.archetype]) {
      state.shapeArchetype = item.archetype
      state.shapeAuto = shapes.ARCHETYPES[item.archetype].label
    }
    if (item.lifecycle && shapes && shapes.LIFECYCLES[item.lifecycle]) {
      state.lifecycle = item.lifecycle
      state.lifecycleAuto = shapes.LIFECYCLES[item.lifecycle].label
    }
    if (item.shape) state.customShape = { archetype: state.shapeArchetype, shape: item.shape, plainShape: item.plainShape || item.shape }
    state.userTemplateId = item.id
    refreshUi()
  }

  // --- 模板制作 -----------------------------------------------------------------
  // The editor lives in aifx-template-maker.*.js (plus the sweep core it draws
  // the outline lights with). index.html lists them as text/plain so the build
  // hash-stamps their URLs; they are only executed the first time it opens.
  const MAKER_SCRIPTS = ['sweep-light.core.js', 'aifx-template-maker.core.js', 'aifx-template-maker.fx.js', 'aifx-template-maker.mp4.js', 'aifx-template-maker.ui.js']
  let makerLoading = null
  const loadTemplateMaker = () => {
    if (window.NovaFlowFxMakerUI && window.NovaFlowFxMaker && window.NovaFlowSweepLight) return Promise.resolve()
    if (makerLoading) return makerLoading
    const bare = (u) => String(u || '').split('#')[0].split('?')[0].replace(/^\.\//, '').split('/').pop()
    const urlOf = (name) => {
      for (const tag of document.querySelectorAll('script[src]')) if (bare(tag.getAttribute('src')) === name) return tag.getAttribute('src')
      return './' + name
    }
    const globals = { 'sweep-light.core.js': 'NovaFlowSweepLight', 'aifx-template-maker.core.js': 'NovaFlowFxMaker', 'aifx-template-maker.mp4.js': 'NovaFlowFxMp4', 'aifx-template-maker.ui.js': 'NovaFlowFxMakerUI' }
    makerLoading = MAKER_SCRIPTS.reduce((chain, name) => chain.then(() => new Promise((resolve, reject) => {
      if (globals[name] && window[globals[name]]) { resolve(); return }
      const tag = document.createElement('script')
      tag.src = urlOf(name)
      tag.onload = () => resolve()
      tag.onerror = () => reject(new Error('AI 特效：特效部件没有加载（' + name + '）'))
      document.head.appendChild(tag)
    })), Promise.resolve()).catch((error) => { makerLoading = null; throw error })
    return makerLoading
  }

  // 用作素材 = this clip becomes the source (with what the editor knows about
  // its shape) and a copy goes to the warehouse; 存入模板库 keeps the project.
  const openTemplateMaker = async ({ project = null, name = '', templateId = '' } = {}) => {
    await loadTemplateMaker()
    let editingId = templateId
    window.NovaFlowFxMakerUI.open({
      project,
      name,
      title: templateId ? '模板制作 · ' + name : '模板制作',
      onSaveWarehouse: async (blob) => {
        const warehouse = window.NovaFlowWebWarehouse
        if (warehouse && typeof warehouse.save === 'function') await warehouse.save({ blob, name: 'template.mp4' })
      },
      onUse: async (blob, info) => {
        await adoptSource(blob, (asciiPart(info.name) || 'template') + '.mp4', { kind: 'clip' })
        const ai = info.ai || {}
        const shapes = SHAPES()
        if (ai.archetype && shapes && shapes.ARCHETYPES[ai.archetype]) {
          state.shapeArchetype = ai.archetype
          state.shapeAuto = shapes.ARCHETYPES[ai.archetype].label
        }
        if (ai.lifecycle && shapes && shapes.LIFECYCLES[ai.lifecycle]) {
          state.lifecycle = ai.lifecycle
          state.lifecycleAuto = shapes.LIFECYCLES[ai.lifecycle].label
        }
        if (ai.shape) state.customShape = { archetype: state.shapeArchetype, shape: ai.shape, plainShape: ai.plainShape || ai.shape }
        refreshUi()
      },
      onSaveTemplate: async (blob, info) => {
        editingId = await addTemplate({ blob, label: info.name, width: info.width, height: info.height, ai: info.ai, project: info.project, id: editingId })
      },
    })
  }

  // --- the panel ---------------------------------------------------------------
  const startRename = (nameEl, current, commit) => {
    if (nameEl.getAttribute('data-editing') === '1') return
    nameEl.setAttribute('data-editing', '1')
    const input = document.createElement('input')
    input.type = 'text'
    input.className = 'aifx-library-rename'
    input.maxLength = 40
    input.value = current
    nameEl.textContent = ''
    nameEl.appendChild(input)
    input.focus()
    input.select()
    let settled = false
    const finish = (save) => {
      if (settled) return
      settled = true
      const next = String(input.value || '').trim()
      nameEl.removeAttribute('data-editing')
      const keep = save && next ? next : current
      nameEl.textContent = keep
      nameEl.title = keep
      if (save && next && next !== current) {
        Promise.resolve(commit(next)).catch((error) => {
          setStatus('出错了', String(error && error.message || error))
          refreshUi()
        })
      }
    }
    input.addEventListener('click', (event) => event.stopPropagation())
    input.addEventListener('blur', () => finish(true))
    input.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key === 'Enter' || event.key === 'Return' || event.keyCode === 13) {
        event.preventDefault()
        finish(true)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        finish(false)
      }
    })
  }

  const libraryCard = ({ id, label, url, active, onPick, onDelete, onRename, onEdit }) => {
    const card = document.createElement('div')
    card.className = 'aifx-library-card' + (active ? ' is-active' : '')
    card.setAttribute('data-library-card', id)
    card.setAttribute('role', 'button')
    card.tabIndex = 0
    const thumb = document.createElement('div')
    thumb.className = 'aifx-library-thumb'
    const video = document.createElement('video')
    video.muted = true
    video.loop = true
    video.playsInline = true
    video.preload = 'metadata'
    video.src = url
    thumb.appendChild(video)
    if (onDelete) {
      const del = document.createElement('button')
      del.type = 'button'
      del.className = 'aifx-library-del'
      del.title = '删除'
      del.textContent = '×'
      del.setAttribute('data-action', 'library-delete')
      del.setAttribute('data-library-delete', id)
      del.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        onDelete()
      })
      thumb.appendChild(del)
    }
    if (onEdit) {
      const edit = document.createElement('button')
      edit.type = 'button'
      edit.className = 'aifx-library-edit'
      edit.title = '在模板制作里接着改'
      edit.textContent = '编辑'
      edit.setAttribute('data-action', 'library-edit')
      edit.setAttribute('data-library-edit', id)
      edit.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        onEdit()
      })
      thumb.appendChild(edit)
    }
    card.appendChild(thumb)
    const name = document.createElement('div')
    name.className = 'aifx-library-name'
    name.textContent = label
    name.title = onRename ? label + '（点一下改名）' : label
    if (onRename) {
      name.setAttribute('data-rename', '1')
      name.setAttribute('data-library-name', id)
      name.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        startRename(name, label, onRename)
      })
    }
    card.appendChild(name)
    card.addEventListener('click', onPick)
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        onPick(event)
      }
    })
    return card
  }

  // Only the cards in view decode: fifty-four clips at once is more than a
  // laptop GPU wants to spend on a picker.
  let libraryObserver = null
  const watchLibraryVideos = (body) => {
    if (libraryObserver) libraryObserver.disconnect()
    libraryObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) entry.target.play().catch(() => {})
        else entry.target.pause()
      }
    }, { root: body, rootMargin: '80px 0px' })
    for (const video of Array.from(body.querySelectorAll('video'))) libraryObserver.observe(video)
  }

  const closeLibrarySaveDialog = () => {
    const refs = state.refs
    if (refs.librarySave) refs.librarySave.hidden = true
  }

  const openLibrarySaveDialog = () => {
    const refs = state.refs
    if (!refs.librarySave || !refs.librarySaveName) return
    if (!state.source) {
      setStatus('先上传素材', '把一段黑底特效放进来，才能存成模板。')
      return
    }
    refs.librarySaveName.value = defaultTemplateName()
    refs.librarySave.hidden = false
    try { refs.librarySaveName.focus(); refs.librarySaveName.select() } catch (_) {}
  }

  const confirmLibrarySave = async () => {
    const refs = state.refs
    const name = refs.librarySaveName ? refs.librarySaveName.value : ''
    closeLibrarySaveDialog()
    await saveCurrentAsTemplate(name)
    setStatus('已存入模板库', String(name || '').trim() || defaultTemplateName())
    await openLibrary('template')
  }

  const closeLibrary = () => {
    const refs = state.refs
    if (!refs.library || !refs.libraryBody) return
    closeLibrarySaveDialog()
    if (libraryObserver) {
      libraryObserver.disconnect()
      libraryObserver = null
    }
    for (const video of Array.from(refs.libraryBody.querySelectorAll('video'))) {
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
    refs.libraryBody.innerHTML = ''
    refs.library.hidden = true
    state.libraryKind = ''
  }

  const openLibrary = async (kind) => {
    const refs = state.refs
    const restyle = RESTYLE()
    if (!refs.library || !refs.libraryBody) return
    closeLibrary()
    const body = refs.libraryBody
    if (kind === 'style') {
      if (!restyle) return
      const groups = new Map()
      for (const preset of restyle.ATTRIBUTE_PRESETS) {
        if (!groups.has(preset.group)) groups.set(preset.group, [])
        groups.get(preset.group).push(preset)
      }
      for (const [name, presets] of groups) {
        const title = document.createElement('div')
        title.className = 'aifx-library-group'
        title.textContent = name
        body.appendChild(title)
        const grid = document.createElement('div')
        grid.className = 'aifx-library-grid'
        for (const preset of presets) {
          grid.appendChild(libraryCard({
            id: preset.id, label: preset.label, url: STYLE_PREVIEW_URL(preset.id),
            active: state.presets.includes(preset.id),
            onPick: guard(() => {
              closeLibrary()
              togglePreset(preset.id)
              refreshUi()
            }),
          }))
        }
        body.appendChild(grid)
      }
    } else if (kind === 'shape') {
      const shapes = SHAPES()
      if (!shapes) return
      const grid = document.createElement('div')
      grid.className = 'aifx-shape-grid'
      for (const [id, entry] of Object.entries(shapes.ARCHETYPES)) {
        const pick = document.createElement('button')
        pick.type = 'button'
        pick.className = 'aifx-shape-pick' + (id === state.shapeArchetype ? ' is-active' : '')
        pick.textContent = entry.label
        pick.setAttribute('data-shape-pick', id)
        pick.addEventListener('click', guard(() => {
          closeLibrary()
          state.shapeArchetype = id
          state.shapeAuto = entry.label
          state.customShape = null
          refreshUi()
        }))
        grid.appendChild(pick)
      }
      body.appendChild(grid)
      const note = document.createElement('div')
      note.className = 'aifx-library-group'
      note.style.marginTop = '10px'
      note.textContent = '形状决定提示词怎么描述这段素材。识别错了会直接影响结果的外形，改完重新生成即可。'
      body.appendChild(note)
    } else {
      await ensureTemplateStore()
      const grid = document.createElement('div')
      grid.className = 'aifx-library-grid'
      const add = document.createElement('button')
      add.type = 'button'
      add.className = 'aifx-library-card aifx-library-add'
      add.setAttribute('data-action', 'library-save')
      add.disabled = !state.source
      add.innerHTML = '<div class="aifx-library-thumb">'
        + '<div class="aifx-library-add-plus">+</div>'
        + '<div class="aifx-library-add-hint">' + (state.source ? '把上传的素材存成模板' : '先上传素材') + '</div>'
        + '</div><div class="aifx-library-name">点击存储</div>'
      add.addEventListener('click', guard(() => { openLibrarySaveDialog() }))
      // 2026-11-26 用户：「存入模板库」已经在生成区外面了，弹框里不再放这张「点击存储」卡片
      void add
      for (const item of state.userTemplates) {
        grid.appendChild(libraryCard({
          id: item.id, label: item.label, url: userTemplateUrl(item),
          active: item.id === state.userTemplateId,
          onPick: guard(() => {
            closeLibrary()
            return loadUserTemplate(item.id)
          }),
          onDelete: guard(async () => {
            await deleteTemplate(item.id)
            await openLibrary('template')
          }),
          onRename: (next) => renameTemplate(item.id, next),
          // 2026-11-29 用户：模板制作从特效版块拿掉了，模板库里不再有「编辑」
          onEdit: null,
        }))
      }
      if (!state.userTemplates.length) {
        const empty = document.createElement('div')
        empty.className = 'aifx-library-group'
        empty.style.gridColumn = '1 / -1'
        empty.textContent = '还没有模板。把生成的结果或上传的特效视频存进来。'
        grid.appendChild(empty)
      }
      body.appendChild(grid)
    }
    state.libraryKind = kind
    if (refs.libraryTitle) {
      refs.libraryTitle.textContent = kind === 'style' ? '风格库' : kind === 'shape' ? '形状' : '模板库'
    }
    refs.library.hidden = false
    watchLibraryVideos(body)
  }

  // The card under 风格库: the picked style playing, its name, and a way to
  // unpick it. Rebuilt only when the pick changes, because refreshUi runs on
  // every playhead tick and a recreated video would restart each time.
  // The material sources in board order: the 风格库 pick first, then the uploaded pictures. The
  // same order numbers them for 提示词补充's @参考图N.
  const materialItems = () => {
    return [
      ...pickedPresets().map((preset) => ({ kind: 'preset', preset })),
      ...state.references.map((entry, index) => ({ kind: 'upload', entry, picture: index + 1 })),
    ]
  }

  // A read can wait minutes for a free compute node, so the line says how long it has waited and,
  // when the pool reports it, that it is queued - a bare "正在识别" looked hung.
  let materialNodeWait = null
  let materialWaitHeard = false
  let materialTicker = 0
  const startMaterialTicker = () => {
    if (!materialWaitHeard && typeof window.addEventListener === 'function') {
      materialWaitHeard = true
      window.addEventListener('novaflow:web-task-wait', (event) => {
        if (!state.references.some((entry) => entry.materialState === 'reading')) return
        materialNodeWait = { seconds: Number(event.detail?.seconds) || 0, at: Date.now() }
      })
    }
    if (materialTicker) return
    materialTicker = setInterval(() => {
      if (!state.references.some((entry) => entry.materialState === 'reading')) {
        clearInterval(materialTicker)
        materialTicker = 0
        materialNodeWait = null
      }
      put(state.refs.materialStatus, 'textContent', materialStatusText() || assignmentText(materialAssignment()))
    }, 1000)
  }
  const materialStatusText = () => {
    const entries = state.references
    const reading = entries.filter((entry) => entry.materialState === 'reading')
    const failed = entries.find((entry) => entry.materialState === 'failed')
    if (reading.length) {
      const since = Math.min(...reading.map((entry) => entry.readingSince || Date.now()))
      const seconds = Math.max(0, Math.round((Date.now() - since) / 1000))
      const queued = materialNodeWait && Date.now() - materialNodeWait.at < 5000
      return (queued ? '等待算力节点识别参考图材质' : '正在识别参考图材质')
        + (seconds >= 3 ? '（已等 ' + seconds + ' 秒）' : '…')
    }
    return failed ? (failed.materialError || '材质未识别，按参考图直接生成') : ''
  }

  // 提示词补充 can @ any source on the board as @参考图N (the board's own numbering), through the
  // same @ menu the other prompt boxes use.
  const mentionResources = () => materialItems().map((item, index) => ({
    key: 'aifx_material_' + (index + 1),
    label: '参考图' + (index + 1),
    kind: item.kind === 'preset' ? 'video' : 'image',
    previewUrl: item.kind === 'preset' ? STYLE_PREVIEW_URL(item.preset.id) : item.entry.objectUrl,
    fileName: item.kind === 'preset' ? item.preset.label : item.entry.fileName,
    occupied: true,
    available: true,
  }))
  let mentionSignature = null
  const syncSupplementMentions = () => {
    const tool = window.NovaFlowResourceMentionTool
    const textarea = state.refs.supplement
    if (!tool || typeof tool.mountTextarea !== 'function' || !textarea || !textarea.isConnected) return
    const signature = mentionResources().map((item) => item.key + ':' + item.previewUrl).join('|')
    if (signature === mentionSignature) return
    mentionSignature = signature
    tool.mountTextarea({ textarea, surface: 'aifx', getResources: mentionResources })
  }

  // The @参考图N in 提示词补充, checked against the board before anything runs.
  const MENTION = /@参考图([1-9][0-9]*)/g
  const supplementMentions = (text, items) => {
    const numbers = [...String(text || '').matchAll(MENTION)].map((match) => Number(match[1]))
    const missing = numbers.filter((n) => n > items.length)
    if (missing.length) throw new Error('AI 特效：提示词补充里的 @参考图' + missing[0] + ' 没有对应的风格或参考图')
    return numbers
  }
  // What an @参考图N becomes in the English prompt: read out as words, the source's material by
  // name; sent as pictures, an upload is its own <Picture N>.
  const mentionPhrase = (item, read, picturePath) => {
    if (item.kind === 'preset') return 'the ' + String(item.preset.name || item.preset.label).toLowerCase() + ' material'
    if (picturePath) return 'the material of <Picture ' + item.picture + '>'
    return 'the ' + String(read && read.name || 'reference').toLowerCase() + ' material'
  }

  // Rebuilt only when the set of sources changes, because each one carries a playing video or a
  // picture that would restart.
  const renderMaterialBoard = () => {
    const host = state.refs.materialItems
    if (!host) return
    const items = materialItems()
    const key = items.map((item) => item.kind === 'preset' ? 'preset:' + item.preset.id : item.entry.objectUrl).join('|')
    if (host.getAttribute('data-rendered') !== key) {
      host.setAttribute('data-rendered', key)
      for (const media of Array.from(host.querySelectorAll('video'))) { media.pause(); media.removeAttribute('src'); media.load() }
      host.innerHTML = ''
      items.forEach((item, index) => {
        const tile = document.createElement('div')
        tile.className = 'aifx-material-tile'
        tile.setAttribute('data-material-tile', item.kind)
        let media
        if (item.kind === 'preset') {
          media = document.createElement('video')
          media.muted = true
          media.loop = true
          media.playsInline = true
          media.autoplay = true
          media.src = STYLE_PREVIEW_URL(item.preset.id)
        } else {
          media = document.createElement('img')
          media.alt = item.entry.fileName
          media.src = item.entry.objectUrl
        }
        tile.appendChild(media)
        const label = document.createElement('div')
        label.className = 'aifx-material-tile-label'
        const number = document.createElement('span')
        number.className = 'aifx-material-tile-index'
        number.append(kindChip(item.kind === 'preset' ? 'preset' : 'upload'), document.createTextNode('@参考图' + (index + 1)))
        label.appendChild(number)
        label.appendChild(document.createTextNode(item.kind === 'preset' ? item.preset.label : item.entry.fileName))
        label.title = item.kind === 'preset' ? item.preset.label : item.entry.fileName
        tile.title = '@参考图' + (index + 1) + ' · ' + label.title
        tile.appendChild(label)
        const remove = document.createElement('button')
        remove.type = 'button'
        remove.className = 'aifx-material-remove'
        remove.textContent = '×'
        remove.title = item.kind === 'preset' ? '取消这个风格' : '移除这张参考图'
        remove.setAttribute('aria-label', remove.title)
        remove.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          if (state.isGenerating) return
          if (item.kind === 'preset') { state.presets = state.presets.filter((id) => id !== item.preset.id); refreshUi() } else removeReference(item.entry)
        })
        tile.appendChild(remove)
        host.appendChild(tile)
      })
    }
    // 第一格是这个模式要的素材（图片 / 视频 / 特效）：有就显示它，没有就是一个可以点的上传格子
    const board = host.parentElement
    if (board) {
      const info = modeInfo()
      const entry = modeFits() ? activeResourceEntry() : null
      const slotKey = info.id + '|' + (entry ? entry.id + ':' + entry.kind + ':' + entry.name : '')
      let slot = board.querySelector('[data-source-slot]')
      if (!slot || slot.getAttribute('data-source-slot') !== slotKey) {
        if (slot) slot.remove()
        // 上传格子用 div：站里所有 button 都被去掉了描边，虚线框画不出来
        slot = document.createElement('div')
        slot.setAttribute('data-source-slot', slotKey)
        if (entry) {
          slot.className = 'aifx-material-tile aifx-source-tile'
          slot.title = entry.name + '（' + entry.meta + '）；在右侧资源列表里点别的可以换'
          slot.appendChild(resourceThumb(state.icon ? state.icon.image : state.sourceFrames[Math.floor(state.sourceFrames.length * 0.35)] || state.sourceFrames[0], 118))
          const label = document.createElement('div')
          label.className = 'aifx-material-tile-label'
          const kind = document.createElement('span')
          kind.className = 'aifx-material-tile-index'
          kind.append(kindChip(entry.kind), document.createTextNode(plainMeta(entry.meta).split(' · ')[0]))
          label.appendChild(kind)
          slot.appendChild(label)
          const off = document.createElement('button')
          off.type = 'button'
          off.className = 'aifx-material-remove'
          off.textContent = '×'
          off.title = '从这次生成里拿下来（它还留在右侧资源列表里）'
          off.setAttribute('aria-label', off.title)
          off.addEventListener('click', (event) => {
            event.preventDefault()
            event.stopPropagation()
            if (state.isGenerating) return
            stopPlayback()
            clearTemplate({ keepResource: true, keepReferences: true })
          })
          slot.appendChild(off)
        } else {
          slot.setAttribute('role', 'button')
          slot.className = 'nf-upload-dropzone nf-upload-dropzone--small aifx-reference-zone aifx-material-add aifx-slot-add'
          slot.setAttribute('data-nf-upload-dropzone', '1')
          slot.title = info.need
          slot.innerHTML = '<span class="aifx-slot-plus"></span><span class="aifx-slot-name"></span>'
          slot.querySelector('.aifx-slot-name').textContent = info.slot
          slot.addEventListener('click', () => { if (!state.isGenerating) state.refs.templateInput?.click() })
        }
        board.insertBefore(slot, board.firstChild)
      }
      // 图片加特效的第二格「模板」：可以不放（软件按描述挑动作）；放了就用这个模板当动作
      const wantTemplate = info.id === 'picture' && Boolean(entry) && Boolean(state.icon)
      const user = wantTemplate && state.icon.choice === ICON_USER ? state.icon.cache[ICON_USER] : null
      const templateKey = !wantTemplate ? '' : user ? 'user:' + user.name + ':' + state.sourceFrames.length : 'auto'
      let templateSlot = board.querySelector('[data-template-slot]')
      if (!templateKey) { if (templateSlot) templateSlot.remove() } else if (!templateSlot || templateSlot.getAttribute('data-template-slot') !== templateKey) {
        if (templateSlot) templateSlot.remove()
        templateSlot = document.createElement('div')
        templateSlot.setAttribute('data-template-slot', templateKey)
        if (user) {
          templateSlot.className = 'aifx-material-tile aifx-template-tile'
          templateSlot.title = user.name + '：这张图用这段特效视频当动作；点 × 拿掉，回到按描述自动挑'
          templateSlot.appendChild(resourceThumb(state.sourceFrames[Math.floor(state.sourceFrames.length * 0.35)] || state.sourceFrames[0], 118))
          const label = document.createElement('div')
          label.className = 'aifx-material-tile-label'
          const kind = document.createElement('span')
          kind.className = 'aifx-material-tile-index'
          kind.append(kindChip('clip'), document.createTextNode(String(user.name).replace(/\.[a-z0-9]+$/i, '')))
          label.appendChild(kind)
          const remove = document.createElement('button')
          remove.type = 'button'
          remove.className = 'aifx-material-remove'
          remove.textContent = '×'
          remove.title = '拿掉这段视频，回到按描述自动挑动作'
          remove.setAttribute('aria-label', remove.title)
          remove.addEventListener('click', guard(async (event) => { if (event) event.stopPropagation(); await clearIconUserTemplate() }))
          templateSlot.append(label, remove)
        } else {
          templateSlot.setAttribute('role', 'button')
          templateSlot.className = 'nf-upload-dropzone nf-upload-dropzone--small aifx-reference-zone aifx-material-add aifx-slot-add'
          templateSlot.setAttribute('data-nf-upload-dropzone', '1')
          templateSlot.title = '可以不放：软件按描述自己挑动作。想指定动作就点这里传一段黑底特效视频，或一组 PNG 序列帧（也可以用左侧的模板库选）'
          templateSlot.innerHTML = '<span class="aifx-slot-plus"></span><span class="aifx-slot-name">视频</span>'
          templateSlot.addEventListener('click', guard(() => { if (!state.isGenerating) pickIconTemplateFile() }))
        }
        slot.after(templateSlot)
      }
    }
    // 最后一格「工程」（选填）：旧游戏的 Spine 工程，导出动画工程时照它的插槽、帧数、时间和命名；画板也按它播
    if (board) renderProjectSlot(board)
    put(state.refs.materialStatus, 'textContent', materialStatusText() || assignmentText(materialAssignment()))
    put(state.refs.styleZone, 'hidden', materialCount() >= MAX_MATERIALS)
  }
  const renderProjectSlot = (board) => {
    const entry = state.spineProject && state.resources.includes(state.spineProject) ? state.spineProject : null
    const key = entry ? entry.id : 'empty'
    let slot = board.querySelector('[data-project-slot]')
    // 最后一格：在「风格」后面
    const last = board.querySelector('[data-style-zone]') || board.lastElementChild
    if (slot && slot.getAttribute('data-project-slot') === key && slot.previousElementSibling === last) return
    if (slot) slot.remove()
    slot = document.createElement('div')
    slot.setAttribute('data-project-slot', key)
    if (entry) {
      slot.className = 'aifx-material-tile aifx-project-tile'
      slot.title = entry.name + '（' + entry.meta + '）：导出动画工程时照这个工程的插槽、帧数、时间和命名；点 × 拿掉，导出就按描述新建'
      if (entry.thumb) slot.appendChild(entry.thumb.cloneNode ? cloneThumb(entry.thumb) : entry.thumb)
      const label = document.createElement('div')
      label.className = 'aifx-material-tile-label'
      const kind = document.createElement('span')
      kind.className = 'aifx-material-tile-index'
      kind.append(kindChip('project'), document.createTextNode(entry.name))
      label.appendChild(kind)
      const off = document.createElement('button')
      off.type = 'button'
      off.className = 'aifx-material-remove'
      off.textContent = '×'
      off.title = '不照这个工程导出（它还留在右侧资源列表里）'
      off.setAttribute('aria-label', off.title)
      off.addEventListener('click', guard(async (event) => { if (event) event.stopPropagation(); if (!state.isGenerating) await clearSpineProject() }))
      slot.append(label, off)
    } else {
      slot.setAttribute('role', 'button')
      slot.className = 'nf-upload-dropzone nf-upload-dropzone--small aifx-reference-zone aifx-material-add aifx-slot-add'
      slot.setAttribute('data-nf-upload-dropzone', '1')
      slot.title = '可以不放。放旧游戏的 Spine 工程（.json + .atlas + 图集图片一起选，或拖整个文件夹进来）：导出动画工程时照它的插槽、帧数、时间和命名'
      slot.innerHTML = '<span class="aifx-slot-plus"></span><span class="aifx-slot-name">工程</span>'
      slot.addEventListener('click', () => { if (!state.isGenerating) state.refs.templateInput?.click() })
    }
    if (last && last.parentElement === board) last.after(slot)
    else board.appendChild(slot)
  }
  const cloneThumb = (thumb) => {
    if (!(thumb instanceof HTMLCanvasElement)) return thumb.cloneNode(true)
    const copy = thumb.cloneNode(false)
    copy.getContext('2d').drawImage(thumb, 0, 0)
    return copy
  }

  const guard = (handler) => async (event) => {
    if (event) event.preventDefault()
    try {
      await handler(event)
    } catch (error) {
      console.error('[Foart aifx]', error)
      setStatus('出错了', String(error && error.message || error))
      refreshUi()
    }
  }

  // --- a PNG sequence becomes a black-background clip ---------------------------
  // The rest of the app can already turn a frame sequence into a webm
  // (createLocalVideoFromImageSequence in the bundle), but that one clears the
  // canvas between frames, so a transparent sequence arrives with whatever the
  // encoder makes of the alpha. This pipeline reads luminance as the alpha, so
  // the frames have to be composited onto black here, and the panel needs its
  // own copy anyway: the bundle's version lives inside a React prop bag.
  const CLIP_TYPES = /video\/|\.(mp4|webm|mov|m4v|gif)$/i
  // Stills that can make up a sequence. GIF and APNG are clips, not stills, so
  // CLIP_TYPES claims them first.
  const SEQUENCE_TYPES = /^image\/(png|jpeg|webp|bmp)$|\.(png|jpe?g|webp|bmp)$/i
  const SEQUENCE_FPS = 24
  const SEQUENCE_MAX_FRAMES = 240

  const decodeSequenceFrame = async (file, revokeList) => {
    if (typeof window.createImageBitmap === 'function') {
      try { return await window.createImageBitmap(file) } catch (_) {}
    }
    const url = URL.createObjectURL(file)
    revokeList.push(url)
    const image = new Image()
    image.crossOrigin = 'anonymous'
    await new Promise((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('AI 特效：序列帧读取失败 ' + file.name))
      image.src = url
    })
    return image
  }

  // Natural sort, so frame_9 comes before frame_10.
  const sortSequence = (files) => Array.from(files).sort((a, b) => String(a.name || '')
    .localeCompare(String(b.name || ''), undefined, { numeric: true, sensitivity: 'base' }))

  // Plays frames onto a black canvas and records them as a clip at `fps`.
  const recordClip = async (frames, width, height, fps, onFrame) => {
    if (typeof window.MediaRecorder !== 'function') {
      throw new Error('AI 特效：当前环境不支持把序列帧合成视频')
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { alpha: false })
    const stream = canvas.captureStream ? canvas.captureStream(fps) : null
    if (!stream) throw new Error('AI 特效：无法创建视频流')
    const chunks = []
    let recorder = null
    for (const options of [{ mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 8e6 },
      { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 8e6 }, undefined]) {
      try {
        recorder = new window.MediaRecorder(stream, options)
        break
      } catch (_) {}
    }
    if (!recorder) throw new Error('AI 特效：无法创建录制器')
    recorder.ondataavailable = (event) => {
      if (event && event.data && event.data.size > 0) chunks.push(event.data)
    }
    const stopped = new Promise(resolve => { recorder.onstop = () => resolve() })
    recorder.start()
    const hold = Math.max(1, Math.round(1000 / fps))
    for (let index = 0; index < frames.length; index += 1) {
      // Black first, every frame.
      context.fillStyle = '#000000'
      context.fillRect(0, 0, width, height)
      context.drawImage(frames[index], 0, 0, width, height)
      if (onFrame) onFrame(index)
      await new Promise(resolve => window.setTimeout(resolve, hold))
    }
    try { recorder.requestData() } catch (_) {}
    recorder.stop()
    await stopped
    try { stream.getTracks().forEach(track => { try { track.stop() } catch (_) {} }) } catch (_) {}
    const blob = new Blob(chunks, { type: 'video/webm' })
    if (!blob.size) throw new Error('AI 特效：视频合成失败')
    return blob
  }

  const sequenceToBlackClip = async (files) => {
    const ordered = sortSequence(files).slice(0, SEQUENCE_MAX_FRAMES)
    if (ordered.length < 2) throw new Error('AI 特效：序列帧至少要两张')
    const revokeList = []
    const frames = []
    try {
      setStatus('正在合成', '把 ' + ordered.length + ' 张序列帧合成黑底视频…')
      refreshUi()
      for (const file of ordered) frames.push(await decodeSequenceFrame(file, revokeList))
      const width = Math.round(Number(frames[0].width || frames[0].naturalWidth || 0))
      const height = Math.round(Number(frames[0].height || frames[0].naturalHeight || 0))
      if (!(width > 0 && height > 0)) throw new Error('AI 特效：序列帧尺寸无效')
      return await recordClip(frames, width, height, SEQUENCE_FPS, (index) => {
        if (index % 12 === 0) {
          setStatus('正在合成', '第 ' + (index + 1) + ' / ' + frames.length + ' 帧')
          refreshUi()
        }
      })
    } finally {
      for (const frame of frames) {
        if (frame && typeof frame.close === 'function') {
          try { frame.close() } catch (_) {}
        }
      }
      for (const url of revokeList) {
        try { URL.revokeObjectURL(url) } catch (_) {}
      }
    }
  }

  // <video> cannot play a GIF (or APNG), so an animated image is decoded frame
  // by frame, resampled onto the sequence frame rate by its own frame delays,
  // and recorded as a black-background clip like a PNG sequence.
  const ANIMATED_IMAGE_TYPES = /^image\/(gif|apng)$|\.(gif|apng)$/i
  const animatedImageToBlackClip = async (file) => {
    if (typeof window.ImageDecoder !== 'function') throw new Error('AI 特效：当前环境无法读取 GIF 动图')
    const type = /\.apng$/i.test(file.name || '') || file.type === 'image/apng' ? 'image/apng' : 'image/gif'
    const decoder = new window.ImageDecoder({ data: await file.arrayBuffer(), type })
    const frames = []
    try {
      await decoder.tracks.ready
      await decoder.completed
      const count = Math.min(SEQUENCE_MAX_FRAMES * 4, decoder.tracks.selectedTrack?.frameCount || 0)
      if (!count) throw new Error('AI 特效：素材解码失败')
      setStatus('正在合成', '把动图 ' + count + ' 帧合成黑底视频…')
      refreshUi()
      const starts = []
      let total = 0
      for (let index = 0; index < count; index += 1) {
        const { image } = await decoder.decode({ frameIndex: index })
        // Browsers play 0/10 ms GIF delays at 100 ms; do the same.
        const ms = Number(image.duration) / 1000
        const canvas = document.createElement('canvas')
        canvas.width = image.displayWidth
        canvas.height = image.displayHeight
        canvas.getContext('2d').drawImage(image, 0, 0)
        image.close()
        frames.push(canvas)
        starts.push(total)
        total += Number.isFinite(ms) && ms > 10 ? ms : 100
      }
      const outCount = Math.max(2, Math.min(SEQUENCE_MAX_FRAMES, Math.round(total / 1000 * SEQUENCE_FPS)))
      const timeline = []
      for (let index = 0, source = 0; index < outCount; index += 1) {
        // Real time, so a clip past the frame cap is cut, never sped up.
        const at = (index + 0.5) * 1000 / SEQUENCE_FPS
        while (source + 1 < starts.length && starts[source + 1] <= at) source += 1
        timeline.push(frames[source])
      }
      return await recordClip(timeline, frames[0].width, frames[0].height, SEQUENCE_FPS)
    } finally {
      try { decoder.close() } catch (_) {}
    }
  }

  // One entry point for the dropzone and the file picker: a clip goes straight
  // in, a pile of stills is composited first.
  // --- 素材是一张图 -------------------------------------------------------------
  // 2026-11-26 用户：特效版块的制作都建立在「先有模板」上；只有一张图（老虎机图标）想做一个击中特效时起不了头。
  // 现在入口认三种素材，模板是面板内部的事：一张图 + 一句话 → 按这句话在效果库里挑动作、按图标的轮廓摆好，
  // 库里没有合适的就让模型按这句话直接画；出来的仍然是只含特效的一层，和图标分开。
  // 挑动作是一张对照表（一句话里说到的意思 → 效果库里的动作），挑中的名字写在上传区下面，可以手动换；
  // 没对上任何一条 = 直接画。元素（火 / 冰 / 雷 / 水）只在「击中 / 爆炸」这类里换成对应的动作。
  const ICON_INTENTS = [
    // 2026-11-27 用户：特效要和图标有关系、沿着图标轮廓来，比如在图标周围循环环绕的光、法阵、扩散光效
    // 烟、雾、拖尾这类效果库里没有对得上的动作（「炸开一团白烟」曾被当成爆炸，挑到了火焰爆炸）：按这句话直接画
    { words: /烟|雾|尘|拖尾|残影|smoke|dust|trail/i, pick: 'draw' },
    { words: /劈|落雷|雷击|天雷|打下来|从天而降/i, pick: 'strike' },
    // 2026-11-28 用户的按钮和信息栏：「火焰沿着边框烧」「电光沿着边框流动」。说了沿着边框 / 轮廓走的，
    // 用沿边的那几种动作（整圈描边的火、沿边跑的电弧、沿边跑的流光），不落到后面的「整体燃烧」「一道电弧」
    { words: /沿着?(?:按钮|图标|图形|它)?的?(?:边框|边缘|轮廓|外框|外圈|边)|边框上|描边|勾边|贴着?边|along the (?:border|edge|outline|frame)/i, pick: 'edge-meteor', fire: 'edge-fire', bolt: 'edge-bolt' },
    { words: /环绕|围绕|绕着|绕圈|转圈|围着|orbit|around/i, pick: 'holy-twin' },
    { words: /法阵|魔法阵|magic circle/i, pick: 'magic' },
    { words: /扩散|脉冲|光潮|光波|一圈圈|spread|pulse/i, pick: 'holy-tide' },
    { words: /光晕|灵气|气场|外溢|aura/i, pick: 'aura' },
    { words: /击中|受击|命中|打中|被打|被砍|被击|伤害|挨打|hit|impact/i, pick: 'ragburst', fire: 'fibreburst', ice: 'iceburst', bolt: 'thunderburst', water: 'splash' },
    { words: /爆炸|炸开|炸裂|爆裂|爆破|explo|blast/i, pick: 'firebomb', ice: 'iceburst', bolt: 'thunderburst', water: 'splash' },
    { words: /升级|强化|进阶|升星|level|upgrade/i, pick: 'holy-tide' },
    { words: /迸射|光芒往上|往上喷/i, pick: 'raysup' },
    { words: /光柱|柱子/i, pick: 'softpillar' },
    { words: /消散|消失|化掉|销毁|vanish|disappear/i, pick: 'disperse' },
    { words: /冻|冰封|结冰|freeze|frozen/i, pick: 'freeze' },
    { words: /烧|燃|着火|起火|burn/i, pick: 'shapefire' },
    { words: /碎|破裂|裂开|shatter|break/i, pick: 'shatter' },
    { words: /故障|干扰|glitch/i, pick: 'glitch' },
    { words: /扭曲|波纹|warp|ripple/i, pick: 'warp' },
    { words: /电|雷|lightning|thunder|electric/i, pick: 'arcs' },
    { words: /流光|流动|shimmer/i, pick: 'innerflow' },
    { words: /逆光|体积光|光芒|圣光|rays/i, pick: 'shine' },
    { words: /闪耀|闪光|金光|耀眼|flare/i, pick: 'flare' },
    { words: /中奖|选中|高亮|描边|边框|outline|select|win/i, pick: 'edge-meteor' },
  ]
  const ICON_ELEMENTS = [['fire', /火(?!花|星)|焰|炎|燃|fire|flame/i], ['ice', /冰|霜|雪|寒|ice|frost/i], ['bolt', /雷|电|lightning|thunder/i], ['water', /水|浪|潮|water/i]]
  const ICON_DRAW = 'draw'
  const OUTLINE_PICKS = ['holy-twin', 'holy-tide', 'pulse', 'shine', 'innerflow']

  // --- 资源列表 ---------------------------------------------------------------
  // 素材（图 / 黑底特效动画）一条一条留在右侧；每条下面是用它生成出来的特效层。
  // 点素材 = 换回这份素材，点特效层 = 看这一版。当前素材的结果在 state.candidates 里，其他的收在各自条目上。
  let resourceSeq = 0
  /** 类型小标：图片 / 视频 / 特效（黑底特效动画）/ 结果（生成出来的特效层）/ 风格（风格库）/ 参考（自己传的参考图）。 */
  const KIND_CHIPS = { icon: '底图', motion: '视频', clip: '特效', layer: '结果', preset: '风格', upload: '风格', project: '工程' }
  const kindChip = (kind) => {
    const chip = document.createElement('span')
    chip.className = 'aifx-kind'
    chip.setAttribute('data-kind', kind)
    chip.textContent = KIND_CHIPS[kind] || ''
    return chip
  }
  const plainMeta = (text) => String(text || '').replace(/^(图片|动作|特效层) /, '')
  const resourceThumb = (frame, size) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const g = canvas.getContext('2d')
    g.fillStyle = '#000'
    g.fillRect(0, 0, size, size)
    const w = frame && (frame.naturalWidth || frame.width), h = frame && (frame.naturalHeight || frame.height)
    if (w && h) {
      const k = Math.min(size / w, size / h)
      g.drawImage(frame, (size - w * k) / 2, (size - h * k) / 2, w * k, h * k)
    }
    return canvas
  }
  const activeResourceEntry = () => state.resources.find((entry) => entry.id === state.activeResource) || null
  const stashResults = () => {
    const entry = activeResourceEntry()
    if (!entry) return
    entry.candidates = state.candidates
    entry.selected = state.selectedCandidate
  }
  const registerResource = ({ kind, name, file, frame, meta }) => {
    const entry = { id: 'res' + (++resourceSeq), kind, name: String(name || ''), file, meta: String(meta || ''), thumb: resourceThumb(frame, 96), candidates: [], selected: -1 }
    state.resources.push(entry)
    state.activeResource = entry.id
    return entry
  }
  const resultsOf = (entry) => (entry.id === state.activeResource ? state.candidates : entry.candidates) || []
  const activateResource = async (id, candidateIndex = null) => {
    const entry = state.resources.find((item) => item.id === id)
    if (!entry || state.isGenerating) return
    // 旧游戏的 Spine 工程只是导出时照着它的规格（插槽、帧数、时间、命名）：点它不换手上的素材和结果
    if (entry.kind === 'project') return useSpineProject(entry)
    if (state.activeResource !== id) {
      stashResults()
      stopPlayback()
      state.candidates = []
      state.activeResource = id
      if (entry.kind === 'icon') await adoptIcon(entry.file, { resource: entry })
      else await adoptSource(entry.file, entry.name, { resource: entry })
      state.candidates = entry.candidates || []
      state.selectedCandidate = -1
    }
    if (candidateIndex != null && state.candidates[candidateIndex]) return selectCandidate(candidateIndex)
    // 点素材本身：回到素材（内部模板）那一层
    state.selectedCandidate = -1
    state.result = null
    state.resultFrames = []
    state.playhead = 0
    syncPreviewMode()
    setStatusFromState()
    refreshUi()
    drawPreview()
    return undefined
  }
  const removeResource = (id) => {
    if (state.isGenerating) return
    if (state.spineProject && state.spineProject.id === id) { state.resources = state.resources.filter((entry) => entry.id !== id); clearSpineProject(); return }
    if (id === state.activeResource) { stopPlayback(); clearTemplate(); return }
    state.resources = state.resources.filter((entry) => entry.id !== id)
    refreshUi()
  }
  const removeResult = (id, index) => {
    const entry = state.resources.find((item) => item.id === id)
    if (!entry || state.isGenerating) return
    const list = resultsOf(entry)
    if (!list[index]) return
    list.splice(index, 1)
    if (id === state.activeResource) {
      if (index === state.selectedCandidate) {
        // 正在看的这一版拿掉了：回到素材
        stopPlayback()
        state.selectedCandidate = -1
        state.result = null
        state.resultFrames = []
        state.playhead = 0
        syncPreviewMode()
        setStatusFromState()
      } else if (index < state.selectedCandidate) state.selectedCandidate -= 1
    } else if (index < entry.selected) entry.selected -= 1
    resourcesKey = ''
    refreshUi()
    drawPreview()
  }
  /** 正在看的这一版特效存进模板库：以后当黑底特效素材直接取用。 */
  const saveResultAsTemplate = async () => {
    const entry = activeResourceEntry()
    const candidate = state.candidates[state.selectedCandidate]
    // 没点开结果、手上是一段特效视频：存的就是这段素材本身（原来弹框里「点击存储」做的事）
    // 2026-12-14 用户：自己上传的视频、序列帧也要能存。动作视频（视频加特效里放进来的）一样存
    if (!(candidate && state.result) && state.source && !state.icon) {
      const name = defaultTemplateName()
      await saveCurrentAsTemplate(name)
      setStatus('已存入模板库', name)
      return
    }
    if (!entry || !candidate || !state.result) throw new Error('AI 特效：先点开一个生成结果')
    const bytes = await resultVideoBytes()
    const first = candidate.frames[0]
    const label = String(entry.name || '').replace(/\.[a-z0-9]+$/i, '') + '_特效' + (state.selectedCandidate + 1)
    await addTemplate({
      blob: new Blob([bytes], { type: 'video/mp4' }), label,
      width: first && (first.naturalWidth || first.width), height: first && (first.naturalHeight || first.height),
      ai: { archetype: state.shapeArchetype, lifecycle: state.lifecycle },
    })
    setStatus('已存入模板库', label)
  }
  let resourcesKey = ''
  const renderResources = () => {
    const refs = state.refs
    const host = refs.resourcesList
    if (!host) return
    const key = state.resources.map((entry) => entry.id + ':' + entry.kind + ':' + resultsOf(entry).length).join('|')
      + '#' + state.activeResource + '#' + state.selectedCandidate + '#' + (state.isGenerating ? 1 : 0)
    if (key === resourcesKey) return
    resourcesKey = key
    put(refs.resourcesCount, 'textContent', String(state.resources.reduce((sum, entry) => sum + 1 + resultsOf(entry).length, 0)))
    put(refs.resourcesEmpty, 'hidden', state.resources.length > 0)
    host.innerHTML = ''
    for (const entry of state.resources) {
      const active = entry.id === state.activeResource
      const results = resultsOf(entry)
      const card = document.createElement('div')
      card.className = 'aifx-res-card'
      card.setAttribute('data-res-id', entry.id)
      card.setAttribute('data-res-kind', entry.kind)
      card.setAttribute('data-active', active && state.selectedCandidate < 0 ? '1' : '0')
      card.setAttribute('data-current', active ? '1' : '0')
      const thumb = document.createElement('div')
      thumb.className = 'aifx-res-thumb'
      thumb.appendChild(entry.thumb)
      const text = document.createElement('div')
      text.className = 'aifx-res-text'
      const name = document.createElement('div')
      name.className = 'aifx-res-name'
      name.textContent = entry.name
      name.title = entry.name
      const meta = document.createElement('div')
      meta.className = 'aifx-res-meta'
      meta.append(kindChip(entry.kind), document.createTextNode(plainMeta(entry.meta)))
      text.append(name, meta)
      const close = document.createElement('button')
      close.type = 'button'
      close.className = 'aifx-res-x'
      close.textContent = '×'
      close.title = '移出资源列表'
      close.setAttribute('aria-label', '移出资源列表')
      close.addEventListener('click', (event) => { event.stopPropagation(); removeResource(entry.id) })
      card.append(thumb, text, close)
      card.draggable = true
      card.addEventListener('dragstart', (event) => {
        event.dataTransfer.setData(RESOURCE_DRAG, JSON.stringify({ id: entry.id }))
        event.dataTransfer.effectAllowed = 'copy'
      })
      card.addEventListener('click', guard(() => activateResource(entry.id)))
      host.appendChild(card)
      results.forEach((candidate, index) => {
        const row = document.createElement('div')
        row.className = 'aifx-res-card'
        row.setAttribute('data-res-kind', 'layer')
        row.setAttribute('data-active', active && index === state.selectedCandidate ? '1' : '0')
        row.setAttribute('data-current', active && index === state.selectedCandidate ? '1' : '0')
        const first = candidate.frames[0]
        if (!candidate.thumb) candidate.thumb = resourceThumb(candidate.frames[Math.floor(candidate.frames.length * 0.35)] || first, 96)
        const picture = document.createElement('div')
        picture.className = 'aifx-res-thumb'
        picture.appendChild(candidate.thumb)
        const words = document.createElement('div')
        words.className = 'aifx-res-text'
        const title = document.createElement('div')
        title.className = 'aifx-res-name'
        const made = String(entry.name || '').replace(/\.[a-z0-9]+$/i, '') + '_特效' + (index + 1)
        title.textContent = candidate.savedName || made + (candidate.localEdit ? ' · ' + candidate.localEdit : '')
        title.title = (candidate.savedName ? '仓库里的文件：' + candidate.savedName + ' · ' : '') + made + ' · seed ' + candidate.seed
        const facts = document.createElement('div')
        facts.className = 'aifx-res-meta'
        const fw = first && (first.naturalWidth || first.width), fh = first && (first.naturalHeight || first.height)
        facts.append(kindChip('layer'), document.createTextNode((fw && fh ? fw + '×' + fh + ' · ' : '') + candidate.frames.length + ' 帧' + (candidate.cut ? ' · 超出范围' : '')))
        if (candidate.cut) facts.title = '这一版特效超出了范围，边缘做了淡出。想要完整的，把「范围」调宽再生成'

        words.append(title, facts)
        const drop = document.createElement('button')
        drop.type = 'button'
        drop.className = 'aifx-res-x'
        drop.textContent = '×'
        drop.title = '移出资源列表'
        drop.setAttribute('aria-label', '移出资源列表')
        drop.addEventListener('click', (event) => { event.stopPropagation(); removeResult(entry.id, index) })
        row.append(picture, words, drop)
        row.draggable = true
        row.addEventListener('dragstart', (event) => {
          event.dataTransfer.setData(RESOURCE_DRAG, JSON.stringify({ id: entry.id, index }))
          event.dataTransfer.effectAllowed = 'copy'
        })
        row.addEventListener('click', guard(() => activateResource(entry.id, index)))
        host.appendChild(row)
      })
    }
  }

  const clearIcon = () => {
    if (state.icon && state.icon.objectUrl) { try { URL.revokeObjectURL(state.icon.objectUrl) } catch (_) {} }
    state.icon = null
  }

  /** 一句话 → { route: 'lib', id } 或 { route: 'draw' }。choice：'' 自动 / 'draw' 直接画 / 效果 id。 */
  const pickIconMotion = (sentence, choice = '') => {
    const FX = window.NovaFlowFxMaker
    const has = (id) => { try { return !!(FX && id && FX.effectOf(id) && FX.effectOf(id).id === id && !FX.effectOf(id).needsBase) } catch (_) { return false } }
    if (choice === ICON_DRAW) return { route: 'draw', id: 'free-draw-cloud' }
    if (choice && has(choice)) return { route: 'lib', id: choice }
    const text = String(sentence || '')
    const element = (ICON_ELEMENTS.find(([, rx]) => rx.test(text)) || [''])[0]
    for (const intent of ICON_INTENTS) {
      if (!intent.words.test(text)) continue
      const id = (element && intent[element]) || intent.pick
      if (id === ICON_DRAW) break
      if (has(id)) return { route: 'lib', id }
    }
    return { route: 'draw', id: 'free-draw-cloud' }
  }

  const iconPickLabel = () => {
    const icon = state.icon
    if (!icon || !icon.pick) return ''
    if (icon.pick.user) return '动作：用你放的特效视频'
    if (icon.pick.tuned) { let name = icon.pick.id; try { name = window.NovaFlowFxMaker.effectOf(icon.pick.id).label } catch (_) {} return '动作：' + name + '（精调过）' }
    if (icon.pick.route === 'draw' && !icon.choice && !String(state.supplement || '').trim()) return '写一句话，软件按它挑动作；效果库里没有就直接画'
    if (icon.pick.route === 'draw') return '动作：按这句话直接画（效果库里没有对上的）'
    const FX = window.NovaFlowFxMaker
    let label = icon.pick.id
    try { label = FX.effectOf(icon.pick.id).label } catch (_) {}
    return '动作：' + label + '（效果库）'
  }

  /** 图标在 640×640 画板里的位置（和模板制作里「底图大小 0.6」一样），预览里把图标垫在特效下面用。 */
  const ICON_BASE_SCALE = 0.6
  const REACH_CHOICES = [[0.8, '紧贴'], [0.6, '标准'], [0.4, '宽'], [0.28, '很宽']]
  const reachShare = () => clamp(Number(state.reach) || ICON_BASE_SCALE, 0.2, 0.9)
  // 图片加特效要不要让模型看着图做。默认不看：出来的是黑底上完整的一层特效，不挖，叠加模式直接能用。
  // 只有两种情况要看着图做（做完再把图去掉）：特效和图有前后层（缠着、绕着、从背后绕到前面）；
  // 或者特效要沿着图自己的边框 / 轮廓走（不看图不知道轮廓在哪）。
  const ICON_LAYERED = /缠|环绕|盘绕|盘旋|围绕|围着|绕着|绕身|绕圈|绕到|旋绕|穿过|穿透|前后|裹住|包住|wrap|coil|orbit|encircl|circling|winds? around|through (?:it|the)/i
  const ICON_OUTLINED = /沿着?(?:按钮|图标|图形|它)?的?(?:边框|边缘|轮廓|外框|外圈|边)|边框|轮廓|描边|勾边|贴着?边|圆边|边沿|外沿|along (?:the|its) (?:border|edge|outline|frame|rim)|around (?:the|its) (?:rim|edge|border|outline)|border|outline|\brims?\b|\bedges? of\b|(?:button|icon|symbol|frame|card|badge|picture|image)(?:'s)? (?:rim|edges?|outline|contour|perimeter)|\b(?:contour|perimeter)\b|外缘|边上|四周的边|绕边|镶边|包边/i
  // 2026-11-28 用户：有些通用特效明确说了不能带人物。话里明说不带 / 通用的，一律不带，排在所有规则前面
  const SAID_BARE = /不(?:能|要|用|需要?)?带(?:上)?(?:人物|角色|主体|物体|图标|按钮|图|人)|不要(?:人物|角色|主体|物体|图标|按钮)|没有(?:人物|角色)|通用|without (?:the |a |any )?(?:character|subject|icon|object|figure)|no (?:character|subject|icon|object|figure)|generic|reusable/i
  // 落在图本身上的（扫光、高光、流光掠过）：也要看着图做，出来切成「图里」一层
  const ICON_ONTOP = /扫光|流光|高光|反光|光泽|掠过|划过|扫过|sweep|shine|sheen|glint|highlight|gleam/i
  // 话里说了扫光：循环时要把模型画的那一次扫过留在循环里
  const ICON_SWEEP = /扫光|流光|光扫过|掠过|划过|扫过|sweep|shine across|glint across/i
  // 2026-12-03 宝箱「缝隙透出金光」：不看图做，模型自己画了一个宝箱盖在原图上。特效出自这张图自身的某个部位的
  // （缝隙、裂缝、里面透出、冒出来、打开盖子），不看着图做不出来
  const ICON_FROM_SELF = /缝隙|裂缝|裂纹|裂痕|缝里|缝中|里面|内部|里头|透出|冒出|渗出|溢出|涌出|喷出|开盖|掀开|打开|开启|from (?:inside|within)|inside (?:the|it)|through (?:the|its) (?:gaps?|cracks?|seams?|slits?)|\b(?:gaps?|cracks?|seams?|crevices?|slits?)\b|(?:leaks?|spills?|pours?|seeps?|shines?|bursts?|streams?) out|\bopens?\b|\blid\b/i
  // 2026-12-03 法师图片「法杖顶端…身边…脚下法阵…」：不看图做，光盘落在了头后面、冰堆盖住了小腿、没有法阵。
  // 话里点了图上的具体部位（法杖顶端、手、脚下、身边、头顶），不看着图就不知道这些部位在哪：看着图做
  const ICON_PARTS = /脚下|脚底|脚边|身边|身旁|周身|身上|全身|头顶|头上|肩|背上|胸口|眼睛|around (?:the|its|his|her) (?:body|feet|head)|(?:under|at|beneath) (?:the|its|his|her) feet|above (?:the|its|his|her) head|on (?:the|its|his|her) (?:body|shoulders?|chest|back)/i
  const iconNeedsPicture = (text) => { const say = String(text || ''); return !SAID_BARE.test(say) && (ICON_LAYERED.test(say) || ICON_OUTLINED.test(say) || ICON_ONTOP.test(say) || ICON_FROM_SELF.test(say) || ICON_PARTS.test(whenless(say)) || MOTION_HELD.test(whenless(say))) }
  // 视频加特效（人物施法）：2026-11-28 用户看了对比：「对于人物施法的，还是带角色更准确一点」。
  // 所以默认带角色（起手、位置、前后都跟着角色）。只有两种不带：话里写明特效是盖在 / 叠加在身上的（要用叠加模式，
  // 带角色做会留残影）；或者写明在脚下、身后的（完整的一层垫在下面，不用挖）。有前后层、要跟着身体或武器走的，照旧带角色。
  const MOTION_FOLLOWS = /跟着|跟随|随着|顺着|沿着|从(?:手|掌|指|嘴|口|眼|法杖|武器|剑|刀|弓)|手里|手上|掌心|follow|along (?:its|the|his|her) |from (?:its|the|his|her) (?:hands?|palms?|fingers?|mouth|eyes?|staff|weapon|sword|blade|bow)/i
  const MOTION_ON_BODY = /叠加|盖在|盖住|覆盖|罩住|笼罩|附在|附着|身上|全身|on (?:the|its|his|her) (?:character|hero|body|figure)|over (?:the|its|his|her) (?:whole |entire )?(?:character|hero|body|figure)|covers? (?:the|its|his|her)|additive|overlay/i
  // 2026-12-03 用户：法师那条「完全没有根据视频动作去做」「都出现了莫名其妙的法杖了」——话里有「脚下」「不要人物」，整条就不看角色去做，
  // 模型看不到真人手里的法杖，自己画了一根。特效落在拿着的 / 会动的东西上（法杖、武器、手、挥下去）的，不看角色做不出来：
  // 这种整条都看着角色做（做完照旧把角色去掉，结果里本来就没有人物），哪怕话里还有「脚下」「不要人物」。只有写明「通用」的才不看。
  const MOTION_HELD = /法杖|魔杖|权杖|杖|武器|兵器|剑|刀|弓|枪|矛|斧|锤|盾|拳|手|掌|指尖|臂|嘴|口中|眼|头顶|顶端|尖端|挥|甩|掷|投出|射出|踢|staff|wand|sceptre|scepter|weapon|sword|blade|bow|spear|axe|hammer|shield|fists?|hands?|palms?|fingers?|arms?|mouth|eyes?|swing|swung|throw|kick|punch/i
  const MOTION_GENERIC = /通用|generic|reusable/i
  // 「结印时，」「as the character makes its hand seal,」这类只是说什么时候，不算特效落在手上
  const whenless = (say) => say
    .replace(/(^|[,;，；。])\s*(?:as|when|while|once|after|before|the moment)\b[^,;，；。]*[,;，；]/gi, '$1')
    .replace(/(^|[,;，；。])[^,;，；。]{0,12}(?:的时候|之时|时|后)[,，]/g, '$1')
  const motionNeedsSubject = (text) => {
    const say = String(text || '')
    if (MOTION_GENERIC.test(say)) return false
    if (ICON_LAYERED.test(say) || ICON_OUTLINED.test(say) || MOTION_FOLLOWS.test(say) || MOTION_HELD.test(whenless(say))) return true
    if (SAID_BARE.test(say)) return false
    return !(MOTION_ON_BODY.test(say) || MOTION_UNDER.test(say))
  }
  const MOTION_UNDER = /背后|身后|后面|后方|底下|下方|下面|脚下|脚底|垫在|behind|under|beneath|below|back of|at (?:its|his|her|the) feet/i
  const MOTION_GROUND = /脚下|脚底|脚边|地面|地上|under (?:its|his|her|their|the) feet|at (?:its|his|her|their|the) feet|on the ground|from the ground|beneath (?:it|its feet|the)/i
  // 摆明在图下面 / 背后的：画板上先画特效、再把图盖上去看
  const ICON_UNDER = /背后|身后|后面|后方|底下|下方|下面|脚下|垫在|behind|under|beneath|below|back of/i

  /** 自己选了效果库动作 / 放了特效视频 / 精调过的，还走老的 640 方画面；其余的由模型直接生成。 */
  const iconKeeps = (icon) => !!icon && !icon.choice
  /** 图片加特效的画面：模型直接生成时按图的长宽来（长条的信息栏给宽画面，不然在方画面里只有一小条）。 */
  const iconStage = (icon = state.icon) => {
    if (!iconKeeps(icon)) return { w: 640, h: 640 }
    // 只有很长的条（信息栏那种）才用宽 / 高画面；一般的按钮用方画面，上下才有地方给往上窜的火
    const aspect = icon.w / Math.max(1, icon.h)
    // 2026-11-29 用户：生成怎么要那么长时间，是不是尺寸太大了。是：896 方画面一条 5 到 6 分钟，640 只要 80 秒左右，
    // 而交给程序的是 1 倍大小（按钮才两百多像素宽）。画面按图自己的 1 倍尺寸定：图在画面里不比原图大，最小 640、最大 896
    const need = Math.max(icon.w, icon.h) / reachShare()
    const side = clamp(Math.ceil(need / 64) * 64, 640, 896)
    return aspect >= 3 ? { w: 960, h: 480 } : aspect <= 1 / 3 ? { w: 480, h: 960 } : { w: side, h: side }
  }
  const iconPlacement = () => {
    const icon = state.icon
    if (!icon) return null
    const stage = iconStage(icon)
    // （2026-11-29 试过不带图做时让图只占一半：没用。不带图时模型看不到图，特效照样铺满画面，图小了反而显得特效扩得更大）
    const fit = Math.min(stage.w / icon.w, stage.h / icon.h) * reachShare()
    const w = icon.w * fit, h = icon.h * fit
    return { x: (stage.w - w) / 2 / stage.w, y: (stage.h - h) / 2 / stage.h, w: w / stage.w, h: h / stage.h }
  }

  /** 按现在的一句话（和手动选的动作）把内部模板做出来；一句话没变就不重做。 */
  const ensureIconTemplate = async () => {
    const icon = state.icon
    if (!icon) return
    await loadTemplateMaker()
    const FX = window.NovaFlowFxMaker, UI = window.NovaFlowFxMakerUI
    // 在模板制作里精调过的动作排在前面：选它就用精调的那份，不再按一句话重挑
    const own = icon.choice === ICON_TUNED || icon.choice === ICON_USER
    const tuned = own ? icon.cache[icon.choice] : null
    const pick = tuned ? { route: 'lib', id: tuned.id, tuned: true, user: icon.choice === ICON_USER }
      : icon.choice ? pickIconMotion(state.supplement, icon.choice)
      : iconNeedsPicture(state.supplement) ? { route: 'keep', id: 'keep' } : { route: 'bare', id: 'bare' }
    const key = (tuned ? icon.choice : pick.route + ':' + pick.id) + '@' + reachShare()
    if (icon.builtKey === key && state.source) return
    // 同一张图同一个动作做过一次就留着：在资源列表里切回来不用再等
    const made = icon.cache[key] || (icon.cache[key] = await buildIconTemplate(icon, pick))
    await adoptSource(made.blob, made.name, { keepIcon: true })
    // 模型直接生成的这一路：给它看的就是这一帧（黑底上的图），事后拿它把图从结果里去掉
    icon.shown = pick.route === 'keep' ? made.canvas || null : null
    const ai = made.ai
    const shapes = SHAPES()
    if (ai.archetype && shapes && shapes.ARCHETYPES[ai.archetype]) { state.shapeArchetype = ai.archetype; state.shapeAuto = shapes.ARCHETYPES[ai.archetype].label }
    if (ai.lifecycle && shapes && shapes.LIFECYCLES[ai.lifecycle]) { state.lifecycle = ai.lifecycle; state.lifecycleAuto = shapes.LIFECYCLES[ai.lifecycle].label }
    if (pick.route === 'lib' && ai.shape) {
      // 「custom-shaped」模型听不懂，会自己编一个形状（冻住一个图标画出了一个人形）：把图的轮廓说成它认得的几何词
      const plate = silhouetteWords(icon.rgba, icon.w, icon.h)
      const named = (text) => String(text || '').replace(/custom-shaped border/g, plate + ' border').replace(/custom-shaped/g, plate + ' plate')
      state.customShape = { archetype: state.shapeArchetype, shape: named(ai.shape), plainShape: named(ai.plainShape || ai.shape) }
    }
    // 沿着图标轮廓走的那些（环绕、法阵、扩散、光晕、描边…）：生成时重画得轻，轮廓才还是这张图标的
    pick.outline = pick.route === 'lib' && !pick.user && (ai.archetype === 'frame' || OUTLINE_PICKS.includes(pick.id))
    icon.pick = pick
    icon.builtKey = key
    refreshUi()
  }

  /** 图的轮廓用模型认得的话说：占满外框的是长方形（高 / 宽 / 方），接近圆的是圆，其余是不规则的平片。 */
  const silhouetteWords = (rgba, w, h) => {
    let x0 = w, y0 = h, x1 = -1, y1 = -1, filled = 0
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      if (rgba[(y * w + x) * 4 + 3] <= 16) continue
      filled += 1
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
    if (x1 < 0) return 'irregular flat'
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, fill = filled / (bw * bh), aspect = bw / bh
    if (fill >= 0.86) return aspect > 1.25 ? 'wide rectangular' : aspect < 0.8 ? 'tall rectangular' : 'square'
    if (fill >= 0.7 && aspect > 0.85 && aspect < 1.18) return 'round'
    return 'irregular flat'
  }

  /**
   * 模型看着图一次画完的结果，按图自己的轮廓切成两层（不判断哪块是特效，所以没有挖不干净的块）：
   *   outer 图外面那层：黑底，叠加用（光晕、火焰、粒子）
   *   inner 图里面那层：透明底，正常混合，就是模型画的「带着高光的这张图」，边缘是图自己的轮廓
   */
  // 叠加只能让图变亮。话里要把图盖住、冻住、压暗的，图里那层得带着内容用正常混合
  const ICON_COVERED = /盖住|盖在|覆盖|罩住|遮住|挡住|冻|冰封|结冰|变黑|压暗|变暗|染成|吞没|淹没|cover|engulf|encase|freez|frozen|darken|turns? (?:black|dark)/i
  /**
   * 模型把图重画得大一点小一点（每帧还不一样）。量出每一帧里图相对原图放大了多少，返回把这一帧缩回去的画面。
   * 做法：在小图上试 0.92–1.20 倍，看缩回去以后图身上有多少像素和原图对得上，取对得上最多的；
   * 对得上的太少（图被特效盖住了）就不动这一帧；相邻帧取中间值，免得单帧量错。
   */
  const registerToPicture = (frames, still, place) => {
    const first = frames.find((frame) => frame && (frame.naturalWidth || frame.width))
    if (!first || !still || !place) return frames
    const W = first.naturalWidth || first.width, H = first.naturalHeight || first.height
    const k = Math.min(1, 320 / Math.max(W, H))
    const w = Math.max(32, Math.round(W * k)), h = Math.max(32, Math.round(H * k)), size = w * h
    const small = document.createElement('canvas')
    small.width = w
    small.height = h
    const context = small.getContext('2d', { willReadFrequently: true })
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(still, 0, 0, w, h)
    const base = context.getImageData(0, 0, w, h).data
    // 图身上、离边远一点的像素：只在这些像素上比
    const body = []
    for (let y = 2; y < h - 2; y += 1) {
      for (let x = 2; x < w - 2; x += 1) {
        let inside = true
        for (let dy = -2; dy <= 2 && inside; dy += 2) for (let dx = -2; dx <= 2; dx += 2) {
          const at = ((y + dy) * w + x + dx) * 4
          if (Math.max(base[at], base[at + 1], base[at + 2]) <= 14) { inside = false; break }
        }
        if (inside) body.push(y * w + x)
      }
    }
    if (body.length < 40) return frames
    const cx = (place.x + place.w / 2) * w, cy = (place.y + place.h / 2) * h
    const scoreAt = (frame, scale) => {
      context.setTransform(1 / scale, 0, 0, 1 / scale, cx - cx / scale, cy - cy / scale)
      context.clearRect(-w, -h, w * 3, h * 3)
      context.drawImage(frame, 0, 0, w, h)
      context.setTransform(1, 0, 0, 1, 0, 0)
      const data = context.getImageData(0, 0, w, h).data
      // 差多少（封顶 150，被特效盖住的像素不至于把结果带偏）和对得上的比例
      let apart = 0, same = 0
      for (const i of body) {
        const at = i * 4
        const far = Math.abs(data[at] - base[at]) + Math.abs(data[at + 1] - base[at + 1]) + Math.abs(data[at + 2] - base[at + 2])
        apart += far < 150 ? far : 150
        if (far < 70) same += 1
      }
      return { apart: apart / body.length, same: same / body.length }
    }
    // 2026-11-29 用户：V44 一直在抖、卡顿。量出来模型把图画得一呼一吸（0.92–1.16 倍，十来帧一个来回），一帧能差 3%–5%。
    // 原来按 1% 一档去量、再取相邻三帧的中间值，缩回去以后每帧还差着半档到几档，光圈就跟着一跳一跳。
    // 现在在最好的那一档两边按抛物线细分到小数，并且不做前后平均（真实的大小本来就在快速变，平均反而滞后）。
    const scales = frames.map((frame) => {
      const steps = []
      for (let step = -12; step <= 24; step += 1) steps.push(scoreAt(frame, 1 + step / 100))
      let at = 0
      for (let i = 1; i < steps.length; i += 1) if (steps[i].apart < steps[at].apart) at = i
      if (steps[at].same < 0.3) return 0
      let scale = 1 + (at - 12) / 100
      if (at > 0 && at < steps.length - 1) {
        const a = steps[at - 1].apart, b = steps[at].apart, c = steps[at + 1].apart, bend = a - 2 * b + c
        if (bend > 1e-6) scale += 0.01 * 0.5 * (a - c) / bend
      }
      return scale
    })
    // 量不出来的帧（0，图被特效盖住了）跟着最近量出来的那一帧
    const steady = scales.map((scale, index) => {
      if (scale) return scale
      for (let far = 1; far < scales.length; far += 1) {
        if (scales[index - far]) return scales[index - far]
        if (scales[index + far]) return scales[index + far]
      }
      return 1
    })
    const X = (place.x + place.w / 2) * W, Y = (place.y + place.h / 2) * H
    return frames.map((frame, index) => {
      const scale = steady[index]
      if (Math.abs(scale - 1) < 0.001) return frame
      const canvas = document.createElement('canvas')
      canvas.width = W
      canvas.height = H
      const draw = canvas.getContext('2d')
      draw.fillStyle = '#000'
      draw.fillRect(0, 0, W, H)
      draw.imageSmoothingEnabled = true
      draw.imageSmoothingQuality = 'high'
      draw.setTransform(1 / scale, 0, 0, 1 / scale, X - X / scale, Y - Y / scale)
      draw.drawImage(frame, 0, 0, W, H)
      return canvas
    })
  }

  // 导出工程时这一层用哪种混合：话里是实心的东西（糖浆、果冻、液体、碎块、烟）用正常混合——亮背景上叠加会发白；光、火、电用叠加
  const SOLID_STUFF = /糖浆|果冻|果汁|液体|水花|水滴|泼溅|溅|巧克力|奶油|泥|岩浆|碎片|碎块|碎屑|烟|雾|云|叶|花瓣|羽毛|纸屑|彩带|糖针|syrup|jelly|juice|liquid|splash|droplet|chocolate|caramel|cream|mud|lava|shard|chunk|debris|smoke|fog|mist|cloud|lea(?:f|ves)|petal|feather|confetti|ribbon|sprinkle|bubble/i
  // 2026-12-03 用户同意：法师图片「冰晶碎片…」送到骨骼动画成了黑色剪影加白边——「碎片」被当成实心，整条冰蓝的光按实心抠，
  // 光晕的暗部成了一圈不透明的深色。靠词猜「实心还是光」太容易猜错，猜错了很难看：默认一律按光（叠加），
  // 只有话里明说要正常混合 / 不叠加的才按实心。代价他知道：糖浆、巧克力这类实心特效在亮背景上会偏白，要写明「正常混合」。
  // （SOLID_STUFF 留着不参与判断：以后要提示「这像是实心的，要不要正常混合」时用得上）
  const SAID_NORMAL = /正常混合|普通混合|不要?叠加|不用叠加|非叠加|normal blend|not additive|no additive/i
  const blendFor = (text) => (SAID_NORMAL.test(String(text || '')) ? 'normal' : 'additive')
  const INNER_EMPTY = 0.35
  const splitByPicture = (frames, icon, place, { still = null, covered = false } = {}) => {
    const first = frames.find((frame) => frame && (frame.naturalWidth || frame.width))
    if (!first || !icon || !place) return null
    const W = first.naturalWidth || first.width, H = first.naturalHeight || first.height
    const make = () => { const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; return canvas }
    // 图的透明通道，摆在它在画面里的位置
    const shape = make()
    const shapeContext = shape.getContext('2d')
    shapeContext.imageSmoothingEnabled = true
    shapeContext.imageSmoothingQuality = 'high'
    shapeContext.drawImage(icon.cut || icon.image, place.x * W, place.y * H, place.w * W, place.h * H)
    let enclosed = null, anyEnclosed = false
    // 2026-11-30：半透明的图（玻璃质感的赢分条，整张只有两成不透明）按它自己的透明度去图，只去掉两成，特效层里留下一层灰底，
    // 叠回去整条都被加亮。图占着的地方就是整块占着：稍微有一点不透明就算整块（这条玻璃条下半截只有 2%–7% 不透明，放在黑底上模型照样把它画成一片灰），只有最外一圈几乎全透明的边是软的
    {
      const solid = shapeContext.getImageData(0, 0, W, H)
      for (let at = 3; at < solid.data.length; at += 4) {
        const a = solid.data[at]
        solid.data[at] = a <= 1 ? 0 : a >= 6 ? 255 : Math.round((a - 1) / 5 * 255)
      }
      // 被图围在里面的透明区（玻璃条中间那一大片、细碎的透明点）也算图占着的地方：从画面四边往里灌，灌不到的就是围在里面的
      const reached = new Uint8Array(W * H), queue = new Int32Array(W * H)
      let head = 0, tail = 0
      const open = (i) => { if (!reached[i] && solid.data[i * 4 + 3] < 128) { reached[i] = 1; queue[tail] = i; tail += 1 } }
      for (let x = 0; x < W; x += 1) { open(x); open((H - 1) * W + x) }
      for (let y = 0; y < H; y += 1) { open(y * W); open(y * W + W - 1) }
      while (head < tail) {
        const i = queue[head]; head += 1
        const x = i % W
        if (x > 0) open(i - 1)
        if (x < W - 1) open(i + 1)
        if (i >= W) open(i - W)
        if (i < W * (H - 1)) open(i + W)
      }
      enclosed = new Uint8Array(W * H)
      for (let i = 0; i < enclosed.length; i += 1) {
        if (!reached[i] && solid.data[i * 4 + 3] < 128) { enclosed[i] = 1; anyEnclosed = true; solid.data[i * 4 + 3] = 255 }
      }
      shapeContext.putImageData(solid, 0, 0)
    }
    const outer = [], inner = []
    // 只留光：每个像素取「模型画的」减「原图」（原图先取 3×3 里最亮的，字的边差一个像素不会留下一圈亮线）
    const light = !covered && still
    let base = null, shapeAlpha = null, innerPeak = 0
    if (light) {
      const stillContext = make().getContext('2d', { willReadFrequently: true })
      stillContext.drawImage(still, 0, 0, W, H)
      const raw = stillContext.getImageData(0, 0, W, H).data
      base = new Uint8ClampedArray(raw.length)
      for (let y = 0; y < H; y += 1) {
        const y0 = Math.max(0, y - 2), y1 = Math.min(H - 1, y + 2)
        for (let x = 0; x < W; x += 1) {
          const x0 = Math.max(0, x - 2), x1 = Math.min(W - 1, x + 2)
          let r = 0, g = 0, b = 0
          for (let yy = y0; yy <= y1; yy += 1) {
            for (let xx = x0; xx <= x1; xx += 1) {
              const at = (yy * W + xx) * 4
              if (raw[at] > r) r = raw[at]
              if (raw[at + 1] > g) g = raw[at + 1]
              if (raw[at + 2] > b) b = raw[at + 2]
            }
          }
          const to = (y * W + x) * 4
          base[to] = r; base[to + 1] = g; base[to + 2] = b
        }
      }
      shapeAlpha = shapeContext.getImageData(0, 0, W, H).data
      // 围在里面的透明区：原图那里是空的，没东西可对照。拿每个像素在整段里最暗的样子当底——一直不变的（模型补画的条身）不算光，会动的才算
      if (anyEnclosed) {
        const lowest = new Uint8ClampedArray(W * H * 3).fill(255)
        const probe = make().getContext('2d', { willReadFrequently: true })
        for (const frame of frames) {
          probe.drawImage(frame, 0, 0, W, H)
          const data = probe.getImageData(0, 0, W, H).data
          for (let i = 0; i < enclosed.length; i += 1) {
            if (!enclosed[i]) continue
            const at = i * 4, to = i * 3
            if (data[at] < lowest[to]) lowest[to] = data[at]
            if (data[at + 1] < lowest[to + 1]) lowest[to + 1] = data[at + 1]
            if (data[at + 2] < lowest[to + 2]) lowest[to + 2] = data[at + 2]
          }
        }
        for (let i = 0; i < enclosed.length; i += 1) {
          if (!enclosed[i]) continue
          const at = i * 4, to = i * 3
          base[at] = Math.max(base[at], lowest[to]); base[at + 1] = Math.max(base[at + 1], lowest[to + 1]); base[at + 2] = Math.max(base[at + 2], lowest[to + 2])
        }
      }
    }
    for (const frame of frames) {
      const inside = make()
      const insideContext = inside.getContext('2d', { willReadFrequently: Boolean(light) })
      insideContext.drawImage(frame, 0, 0, W, H)
      if (light) {
        const image = insideContext.getImageData(0, 0, W, H)
        const data = image.data
        // 2026-11-30：这一层常常只剩一圈绿 / 蓝的边——模型把图的颜色画偏了一点、位置错了一个像素，单看一个通道是「多出来的」，
        // 其实不是光。算光要整体变亮才算（颜色偏了但没变亮的不算），再把一两个像素宽的细线去掉
        const strength = new Uint8Array(W * H)
        for (let at = 0, i = 0; at < data.length; at += 4, i += 1) {
          const k = shapeAlpha[at + 3] / 255
          const r = Math.max(0, data[at] - base[at] - 6), g = Math.max(0, data[at + 1] - base[at + 1] - 6), b = Math.max(0, data[at + 2] - base[at + 2] - 6)
          const brighter = (data[at] * 0.3 + data[at + 1] * 0.59 + data[at + 2] * 0.11) - (base[at] * 0.3 + base[at + 1] * 0.59 + base[at + 2] * 0.11)
          const real = brighter <= 6 ? 0 : brighter >= 22 ? 1 : (brighter - 6) / 16
          data[at] = r * k * real
          data[at + 1] = g * k * real
          data[at + 2] = b * k * real
          data[at + 3] = 255
          strength[i] = Math.max(data[at], data[at + 1], data[at + 2])
        }
        // 开运算：先取邻域里最暗的（细线没了），再取邻域里最亮的（成块的长回原样）。邻域随画面大小：640 的画面是 5×5，
        // 四个像素以内宽的边（标题字边上那圈绿）都去掉；真的光（扫过的光带、边上的流光）比它宽得多
        const reachOpen = Math.max(1, Math.round(Math.max(W, H) / 320))
        const thin = new Uint8Array(W * H), back = new Uint8Array(W * H)
        for (let y = reachOpen; y < H - reachOpen; y += 1) {
          for (let x = reachOpen; x < W - reachOpen; x += 1) {
            const i = y * W + x
            if (!strength[i]) continue
            let low = 255
            for (let dy = -reachOpen; dy <= reachOpen && low; dy += 1) for (let dx = -reachOpen; dx <= reachOpen; dx += 1) { const v = strength[i + dy * W + dx]; if (v < low) low = v }
            thin[i] = low
          }
        }
        for (let y = reachOpen; y < H - reachOpen; y += 1) {
          for (let x = reachOpen; x < W - reachOpen; x += 1) {
            const i = y * W + x
            if (!strength[i]) continue
            let high = 0
            for (let dy = -reachOpen; dy <= reachOpen; dy += 1) for (let dx = -reachOpen; dx <= reachOpen; dx += 1) { const v = thin[i + dy * W + dx]; if (v > high) high = v }
            back[i] = high
          }
        }
        let lit = 0
        for (let at = 0, i = 0; at < data.length; at += 4, i += 1) {
          const m = strength[i]
          if (!m) continue
          const keep = Math.min(1, back[i] / m)
          data[at] *= keep
          data[at + 1] *= keep
          data[at + 2] *= keep
          lit += Math.max(data[at], data[at + 1], data[at + 2])
        }
        if (lit / (W * H) > innerPeak) innerPeak = lit / (W * H)
        insideContext.putImageData(image, 0, 0)
      } else {
        insideContext.globalCompositeOperation = 'destination-in'
        insideContext.drawImage(shape, 0, 0)
      }
      inner.push(inside)
      const outside = make()
      const outsideContext = outside.getContext('2d')
      outsideContext.drawImage(frame, 0, 0, W, H)
      outsideContext.globalCompositeOperation = 'destination-out'
      outsideContext.drawImage(shape, 0, 0)
      outsideContext.globalCompositeOperation = 'destination-over'
      outsideContext.fillStyle = '#000'
      outsideContext.fillRect(0, 0, W, H)
      outer.push(outside)
    }
    // 整段里图上都没有光（最亮的一帧平均也不到 INNER_EMPTY）：这一层不要，免得交出去一层空的 / 只有杂色的
    return { outer, inner: light && innerPeak < INNER_EMPTY ? null : inner, blend: light ? 'additive' : 'normal' }
  }

  /**
   * 2026-11-29 用户：V43「怎么变成扩散一次，光圈也在闪」，V36 那样稳定的才对。
   * 模型出的 39 帧里，开头是特效冒出来、中间常常鼓一下，原样从头放到尾就是「扩散一次」。
   * 循环类的特效：挑里面最稳的一段（亮度起伏最小、首尾最接近），结尾几帧和这一段开头之前的画面交叉淡化，接成一个循环。
   * 返回 { start, count, pick(list) }：pick 把任意一组和原来一一对应的帧（外层、里层）按同一段取出来接好。
   */
  const steadyLoop = (frames, inner = null) => {
    const total = frames.length
    if (total < 20) return null
    const size = 48
    const probe = document.createElement('canvas')
    probe.width = probe.height = size
    const context = probe.getContext('2d', { willReadFrequently: true })
    const small = frames.map((frame) => {
      context.fillStyle = '#000'
      context.fillRect(0, 0, size, size)
      context.drawImage(frame, 0, 0, size, size)
      const data = context.getImageData(0, 0, size, size).data
      const luma = new Float32Array(size * size)
      let sum = 0
      for (let i = 0; i < luma.length; i += 1) { luma[i] = Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]); sum += luma[i] }
      return { luma, level: sum / luma.length }
    })
    const apart = (a, b) => { let d = 0; for (let i = 0; i < a.luma.length; i += 1) d += Math.abs(a.luma[i] - b.luma[i]); return d / a.luma.length }
    const fade = 4
    // 2026-11-29 用户：循环里「缺少了扫光」，而且扫光要模型自己画的。模型的扫光只扫过一次，挑最稳的一段正好把它挑掉。
    // 图里那层（只有光）哪几帧亮起来就是扫光扫过的那几帧：循环这一段必须把这一次完整包住，接缝两头都得是没有扫光的时候
    let sweep = null
    if (inner && inner.length === total) {
      const energy = inner.map((frame) => {
        context.fillStyle = '#000'
        context.fillRect(0, 0, size, size)
        context.drawImage(frame, 0, 0, size, size)
        const data = context.getImageData(0, 0, size, size).data
        let sum = 0
        for (let i = 0; i < data.length; i += 4) sum += Math.max(data[i], data[i + 1], data[i + 2])
        return sum / (size * size)
      })
      const sorted = energy.slice().sort((x, y) => x - y)
      const floor = sorted[Math.floor(total * 0.2)], peak = sorted[total - 1]
      if (peak - floor > 0.8) {
        const line = floor + (peak - floor) * 0.25
        let from = energy.indexOf(peak), to = from
        while (from > 0 && energy[from - 1] > line) from -= 1
        while (to < total - 1 && energy[to + 1] > line) to += 1
        sweep = { from, to, quiet: (index) => energy[index] <= line }
      }
    }
    const holds = (start, length) => {
      if (!sweep) return true
      if (start > sweep.from - 1 || start + length - fade < sweep.to + 1) return false
      for (let i = start - fade; i < start; i += 1) if (!sweep.quiet(i)) return false
      for (let i = start + length - fade; i < start + length; i += 1) if (!sweep.quiet(i)) return false
      return true
    }
    const lengths = (wide) => wide ? [36, 32, 28, 24, 20, 16, 12] : [24, 20, 16, 12]
    // 2026-11-29：模型画的光常常隔十来帧鼓一下，39 帧里未必有 24 帧连着都稳。长度也一起挑（24 / 20 / 16 / 12 帧）：
    // 一段里只要有一帧明显比别的亮（鼓起来的那几帧），这一段就不要；同样稳的取长的
    let best = -1, bestCost = Infinity, count = 0
    const search = (guard) => {
     for (const length of lengths(Boolean(guard))) {
      for (let start = fade; start + length <= total; start += 1) {
        if (guard && !holds(start, length)) continue
        // 这一段连同它前面要拿来淡化的那几帧一起看：都要稳
        const from = start - fade, span = length + fade
        const levels = []
        for (let i = 0; i < span; i += 1) levels.push(small[from + i].level)
        const middle = levels.slice().sort((x, y) => x - y)[span >> 1]
        if (middle < 1) continue
        let worst = 0, jump = 0
        for (let i = 0; i < span; i += 1) {
          worst = Math.max(worst, Math.abs(levels[i] - middle))
          if (i) jump += apart(small[from + i], small[from + i - 1])
        }
        // 最出格的那一帧 + 相邻帧的跳动 + 淡化开始的那一帧和它要化成的那一帧像不像；短的略吃亏
        const cost = worst / middle + jump / (span - 1) / middle + apart(small[start + length - fade], small[start - fade]) / middle + (24 - length) * 0.006
        if (cost < bestCost) { bestCost = cost; best = start; count = length }
      }
     }
    }
    // 先找包住扫光的；一段都包不住（扫光太长、贴着头尾）就按原来的挑最稳的
    if (sweep) search(true)
    const kept = best >= 0 && Boolean(sweep)
    if (best < 0) search(false)
    if (best < 0) return null
    const pick = (list) => {
      const out = []
      for (let i = 0; i < count; i += 1) {
        const frame = list[best + i]
        const tail = count - i          // 离循环点还有几帧
        if (tail > fade) { out.push(frame); continue }
        // 结尾 fade 帧：和「这一段开头之前」的那几帧交叉淡化，放完正好接回第一帧
        const other = list[best - tail]
        const weight = 1 - (tail - 1) / fade
        const canvas = document.createElement('canvas')
        canvas.width = frame.naturalWidth || frame.width
        canvas.height = frame.naturalHeight || frame.height
        const draw = canvas.getContext('2d')
        draw.drawImage(frame, 0, 0, canvas.width, canvas.height)
        draw.globalAlpha = weight
        draw.drawImage(other, 0, 0, canvas.width, canvas.height)
        out.push(canvas)
      }
      return out
    }
    return { start: best, count, pick, sweep: kept }
  }

  /**
   * 脚下的特效：量出地上那部分（法阵、光圈）最宽有多宽，比角色宽度的 GROUND_WIDER 倍大就把整个特效缩回去，
   * 以脚的位置为准（往上长的光柱跟着一起缩，比例不变）。只缩不放。mark = 脚的位置和角色半宽（占画面的比例）。
   */
  const GROUND_WIDER = 1.4
  const fitGround = (frames, mark) => {
    const first = frames.find((frame) => frame && (frame.naturalWidth || frame.width))
    if (!first || !mark || !(mark.rx > 0)) return frames
    const W = first.naturalWidth || first.width, H = first.naturalHeight || first.height
    const k = Math.min(1, 256 / Math.max(W, H))
    const w = Math.max(32, Math.round(W * k)), h = Math.max(32, Math.round(H * k))
    const small = document.createElement('canvas')
    small.width = w
    small.height = h
    const context = small.getContext('2d', { willReadFrequently: true })
    // 只看脚附近这一条：法阵躺在地上，是压扁的，高度不到宽度的一半
    const y0 = Math.max(0, Math.round((mark.y - 0.1) * h)), y1 = Math.min(h, Math.round((mark.y + 0.14) * h))
    const spans = []
    for (const frame of frames) {
      context.drawImage(frame, 0, 0, w, h)
      const data = context.getImageData(0, y0, w, Math.max(1, y1 - y0)).data
      let from = -1, to = -1
      for (let x = 0; x < w; x += 1) {
        let lit = 0
        for (let y = 0; y < y1 - y0; y += 1) {
          const at = (y * w + x) * 4
          if (Math.max(data[at], data[at + 1], data[at + 2]) > 70) lit += 1
        }
        if (lit >= 2) { if (from < 0) from = x; to = x }
      }
      if (from >= 0 && to - from >= 4) spans.push({ from, to, wide: to - from + 1 })
    }
    if (spans.length < 3) return frames
    spans.sort((a, b) => a.wide - b.wide)
    const at = spans[Math.min(spans.length - 1, Math.floor(spans.length * 0.9))]
    const want = mark.rx * 2 * GROUND_WIDER * w
    if (at.wide <= want * 1.1) return frames
    const scale = Math.max(0.25, want / at.wide)
    const centre = (at.from + at.to + 1) / 2 / k, X = mark.x * W, Y = mark.y * H
    return frames.map((frame) => {
      const canvas = document.createElement('canvas')
      canvas.width = W
      canvas.height = H
      const draw = canvas.getContext('2d')
      draw.fillStyle = '#000'
      draw.fillRect(0, 0, W, H)
      draw.imageSmoothingEnabled = true
      draw.imageSmoothingQuality = 'high'
      draw.setTransform(scale, 0, 0, scale, X - centre * scale, Y - Y * scale)
      draw.drawImage(frame, 0, 0, W, H)
      // 2026-11-29 用户：光柱顶上被齐齐切了一刀。模型把光柱画到了画面顶，缩回去以后那条画面边就露在中间了：
      // 原画面的四条边往里淡出（顶上淡得长一些，光柱是往上冲的），露出来的是渐隐而不是一刀
      const fade = (x0, y0, x1, y1, rx, ry, rw, rh) => {
        const shade = draw.createLinearGradient(x0, y0, x1, y1)
        shade.addColorStop(0, 'rgba(0,0,0,1)')
        shade.addColorStop(1, 'rgba(0,0,0,0)')
        draw.fillStyle = shade
        draw.fillRect(rx, ry, rw, rh)
      }
      const topBand = H * 0.22, sideBand = W * 0.1, lowBand = H * 0.06
      fade(0, 0, 0, topBand, -2, -2, W + 4, topBand + 2)
      fade(0, 0, sideBand, 0, -2, -2, sideBand + 2, H + 4)
      fade(W, 0, W - sideBand, 0, W - sideBand, -2, sideBand + 2, H + 4)
      fade(0, H, 0, H - lowBand, -2, H - lowBand, W + 4, lowBand + 2)
      return canvas
    })
  }

  const KEEP_FRAMES = 39
  /** 模型直接生成时给它看的片子：这张图原样摆在黑底上，一动不动。 */
  const buildIconStill = async (icon, bare = false) => {
    setStatus('准备图片', bare ? '只做特效本身：按这张图的位置和大小留好画面。' : '把这张图摆好，交给模型照着它做特效。')
    const stage = iconStage(icon), place = iconPlacement()
    const canvas = document.createElement('canvas')
    canvas.width = stage.w
    canvas.height = stage.h
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.fillStyle = '#000'
    context.fillRect(0, 0, stage.w, stage.h)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    // 不带图做的：画面是全黑的，图不给模型看
    if (!bare) context.drawImage(icon.cut || icon.image, place.x * stage.w, place.y * stage.h, place.w * stage.w, place.h * stage.h)
    let blob = null
    try {
      const encoder = window.NovaFlowFxMp4
      if (encoder && await encoder.supported(stage.w, stage.h, MODEL_FPS)) {
        const pixels = context.getImageData(0, 0, stage.w, stage.h).data
        const bytes = await encoder.encode({ width: stage.w, height: stage.h, fps: MODEL_FPS, count: KEEP_FRAMES, frameAt: async () => pixels })
        blob = new Blob([bytes], { type: 'video/mp4' })
      }
    } catch (error) { console.warn('[Foart aifx] still clip failed, recording instead', error) }
    const ext = blob ? 'mp4' : 'webm'
    if (!blob) blob = await recordClip(Array.from({ length: KEEP_FRAMES }, () => canvas), stage.w, stage.h, MODEL_FPS)
    const stem = asciiPart(String(icon.fileName || '').replace(/\.[a-z0-9]+$/i, '')) || 'icon'
    return { blob, name: stem + (bare ? '_bare.' : '_still.') + ext, ai: {}, canvas: bare ? null : canvas }
  }

  const buildIconTemplate = async (icon, pick) => {
    if (pick.route === 'keep' || pick.route === 'bare') return buildIconStill(icon, pick.route === 'bare')
    const FX = window.NovaFlowFxMaker, UI = window.NovaFlowFxMakerUI
    setStatus('准备图标的特效动作', pick.route === 'draw' ? '效果库里没有对上的，按这句话直接画。' : '按图标轮廓摆好：' + FX.effectOf(pick.id).label)
    const project = FX.defaultProject()
    const fx = FX.effectOf(pick.id)
    Object.assign(project, { effect: pick.id, params: FX.effectDefaults(pick.id), lifecycle: fx.lifecycle })
    project.base = { w: icon.w, h: icon.h, scale: reachShare(), opacity: 1 }
    // 2026-11-28 用户：图标爆开、把图标盖住。动作自带的范围只到图形里面一圈（盖住图标中间一半）；
    // 话里说了要盖住 / 遮住整个图标的，范围放到图形外面去
    if (pick.route !== 'draw' && typeof project.params.reach === 'number' && /盖住|盖过|覆盖|遮住|挡住|吞没|淹没|整个(?:图标|图形|按钮)|cover|engulf/i.test(String(state.supplement || ''))) project.params.reach = 1.8
    project.shape = { ...project.shape, kind: 'trace' }
    project.corner = 0
    // 出来的要是只含特效的一层：把底图打碎 / 化开的那几种在这里只按形状发光，不把图标本身画进去
    project.useImage = false
    const size = FX.canvasSize(project)
    const outlines = FX.traceImage(icon.rgba, icon.w, icon.h, FX.basePlacement(project, size), size.w, size.h, 0.5, true)
    if (outlines && outlines.length) project.outlines = outlines
    const blob = await UI.renderProject({ project, base: { w: icon.w, h: icon.h, data: icon.rgba } })
    const stem = asciiPart(String(icon.fileName || '').replace(/\.[a-z0-9]+$/i, '')) || 'icon'
    return { blob, name: stem + '_' + asciiPart(pick.id) + '.mp4', ai: FX.aiDescriptor(project) || {}, project }
  }

  /** 图片加特效里自己放的模板：这张图就用它当动作，不再按描述自动挑；拿掉就回到自动。 */
  const ICON_USER = 'user'
  const setIconUserTemplate = async (blob, fileName) => {
    const icon = state.icon
    if (!icon) return
    icon.cache[ICON_USER] = { blob, name: String(fileName || 'template.mp4'), ai: {}, id: ICON_USER }
    icon.choice = ICON_USER
    const owner = activeResourceEntry()
    if (owner) owner.choice = ICON_USER
    icon.builtKey = ''
    await ensureIconTemplate()
    setStatusFromState()
    refreshUi()
    drawPreview()
  }
  /** 图片加特效的「视频」格子：选一段黑底特效视频（MP4 / WebM），放在这张图上当动作。 */
  const pickIconTemplateFile = () => {
    const input = document.createElement('input')
    input.type = 'file'
    // 和「上传资源」认的一样：一段视频、一张动图，或一组 PNG 序列帧（会先拼成一段黑底视频）
    input.multiple = true
    input.accept = 'video/mp4,video/webm,image/gif,image/apng,image/png'
    input.addEventListener('change', guard(async () => {
      const files = Array.from(input.files || [])
      if (files.length) await adoptIconTemplateFiles(files)
    }))
    input.click()
  }
  const adoptIconTemplateFiles = async (list) => {
    const files = Array.from(list || [])
    if (!files.length || !state.icon || state.isGenerating) return undefined
    const clip = firstFileOf(files, CLIP_TYPES) || firstFileOf(files, ANIMATED_IMAGE_TYPES)
    if (clip && (ANIMATED_IMAGE_TYPES.test(clip.type) || ANIMATED_IMAGE_TYPES.test(clip.name))) {
      return setIconUserTemplate(await animatedImageToBlackClip(clip), String(clip.name || 'clip').replace(/\.[a-z0-9]+$/i, '') + '.webm')
    }
    if (clip) return setIconUserTemplate(clip, clip.name)
    const stills = files.filter((file) => SEQUENCE_TYPES.test(file.type) || SEQUENCE_TYPES.test(file.name))
    if (stills.length < 2) throw new Error('AI 特效：「视频」格要一段特效视频，或一组序列帧（至少两张）')
    const ordered = sortSequence(stills)
    const stem = String(ordered[0].name || 'sequence').replace(/[._-]?\d+\.[a-z0-9]+$/i, '') || 'sequence'
    return setIconUserTemplate(await sequenceToBlackClip(ordered), stem + '.webm')
  }

  // --- 拖进格子 -----------------------------------------------------------------
  // 底图 / 视频 / 风格三种格子都接两样东西：电脑里拖来的文件，和右侧资源列表里拖来的一条。放错类型说清楚该放哪。
  const RESOURCE_DRAG = 'application/x-foart-aifx-resource'
  const slotAt = (target) => {
    const el = target instanceof Element ? target.closest('[data-source-slot], [data-template-slot], [data-project-slot], [data-style-zone], [data-material-tile]') : null
    if (!el) return null
    return { el, kind: el.hasAttribute('data-source-slot') ? 'source' : el.hasAttribute('data-template-slot') ? 'template' : el.hasAttribute('data-project-slot') ? 'project' : 'style' }
  }
  const isVideoLike = (files) => {
    if (firstFileOf(files, CLIP_TYPES) || firstFileOf(files, ANIMATED_IMAGE_TYPES)) return true
    return files.filter((file) => SEQUENCE_TYPES.test(file.type) || SEQUENCE_TYPES.test(file.name)).length >= 2
  }
  const dropFilesOnSlot = async (kind, list) => {
    const files = Array.from(list || [])
    if (!files.length) return undefined
    if (kind === 'style') {
      if (isVideoLike(files) && !firstFileOf(files, /^image\/(png|jpeg|webp|bmp)$/)) throw new Error('AI 特效：「风格」格要图片；视频请放到「视频」格')
      return adoptReferences(files)
    }
    if (kind === 'template') return adoptIconTemplateFiles(files)
    if (kind === 'project') {
      if (!(window.NovaFlowAifxSpineProject && window.NovaFlowAifxSpineProject.isProjectFiles(files))) throw new Error('AI 特效：「工程」格要一个 Spine 工程：.json、.atlas 和图集图片一起拖进来（或拖整个工程文件夹）')
      return adoptSpineProject(files)
    }
    const wanted = state.mode
    if (wanted === 'picture') {
      if (isVideoLike(files)) throw new Error('AI 特效：「底图」格要一张图片；视频请先点上面的「视频加特效」或「特效换风格」再放')
      return adoptTemplateFiles(files.slice(0, 1))
    }
    if (!isVideoLike(files)) throw new Error('AI 特效：「视频」格要一段视频或一组序列帧；图片请先点上面的「图片加特效」再放到底图')
    await adoptTemplateFiles(files)
    // 放进哪个模式的格子就按哪个模式用，不再靠画面去猜
    if (state.mode !== wanted) setMode(wanted)
    return undefined
  }
  const layerBlob = async (candidate) => {
    const videos = candidate && candidate.result && Array.isArray(candidate.result.videos) ? candidate.result.videos : []
    if (!videos.length) throw new Error('AI 特效：这个结果没有视频文件，拖不了')
    const response = await fetch(String(videos[0]))
    if (!response.ok) throw new Error('AI 特效：读取结果视频失败 (' + response.status + ')')
    return new Blob([await response.arrayBuffer()], { type: 'video/mp4' })
  }
  const dropResourceOnSlot = async (kind, payload) => {
    const entry = state.resources.find((item) => item.id === String(payload && payload.id || ''))
    if (!entry) return undefined
    const layer = payload.index == null ? null : resultsOf(entry)[Number(payload.index)]
    const layerName = () => (asciiPart(String(entry.name || '').replace(/\.[a-z0-9]+$/i, '')) || 'effect') + '_fx' + (Number(payload.index) + 1) + '.mp4'
    if (kind === 'style') {
      if (layer || entry.kind !== 'icon') throw new Error('AI 特效：「风格」格要图片')
      return adoptReferences([entry.file])
    }
    if (kind === 'project') {
      if (layer || entry.kind !== 'project') throw new Error('AI 特效：「工程」格要右侧资源列表里带「工程」小标的那一行')
      return useSpineProject(entry)
    }
    if (entry.kind === 'project') throw new Error('AI 特效：Spine 工程请放到最后的「工程」格')
    if (kind === 'template') {
      if (layer) return setIconUserTemplate(await layerBlob(layer), layerName())
      if (entry.kind === 'icon') throw new Error('AI 特效：「视频」格要一段特效视频，不是图片')
      return setIconUserTemplate(entry.file, entry.name)
    }
    const wanted = state.mode
    if (wanted === 'picture') {
      if (layer || entry.kind !== 'icon') throw new Error('AI 特效：「底图」格要一张图片；视频请先点上面的「视频加特效」或「特效换风格」再放')
      return activateResource(entry.id)
    }
    if (layer) {
      if (wanted === 'video') throw new Error('AI 特效：生成出来的特效层是黑底特效，请放到「特效换风格」里')
      return adoptSource(await layerBlob(layer), layerName(), { kind: 'clip' })
    }
    if (entry.kind === 'icon') throw new Error('AI 特效：「视频」格要一段视频；图片请先点上面的「图片加特效」再放到底图')
    await activateResource(entry.id)
    if (state.mode !== wanted) setMode(wanted)
    return undefined
  }
  // 拖进来的是一个文件夹（Spine 工程常常就是一个文件夹）：把里面的文件读出来；不是文件夹就是 null
  const droppedFolder = (transfer) => {
    const entries = Array.from(transfer && transfer.items || []).map((item) => (item.kind === 'file' && item.webkitGetAsEntry ? item.webkitGetAsEntry() : null)).filter(Boolean)
    if (!entries.some((entry) => entry.isDirectory)) return null
    const read = async (entry) => {
      if (entry.isFile) return [await new Promise((resolve, reject) => entry.file(resolve, reject))]
      const reader = entry.createReader(), all = []
      for (;;) { const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject)); if (!batch.length) break; all.push(...batch) }
      return (await Promise.all(all.map(read))).flat()
    }
    return Promise.all(entries.map(read)).then((lists) => lists.flat())
  }
  const wireSlotDrops = (board) => {
    if (!board) return
    let lit = null
    const light = (el) => { if (lit !== el) { if (lit) lit.classList.remove('is-drop-target'); lit = el; if (el) el.classList.add('is-drop-target') } }
    const carries = (event) => { const types = Array.from(event.dataTransfer?.types || []); return types.includes('Files') || types.includes(RESOURCE_DRAG) }
    board.addEventListener('dragover', (event) => {
      const slot = slotAt(event.target)
      if (!slot || !carries(event) || state.isGenerating) { light(null); return }
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'copy'
      light(slot.el)
    })
    board.addEventListener('dragleave', (event) => { if (!board.contains(event.relatedTarget)) light(null) })
    board.addEventListener('drop', async (event) => {
      const slot = slotAt(event.target)
      light(null)
      if (!slot || !carries(event) || state.isGenerating) return
      const raw = event.dataTransfer.getData(RESOURCE_DRAG)
      const folder = droppedFolder(event.dataTransfer)
      const files = folder ? await folder : Array.from(event.dataTransfer.files || [])
      // 风格上传框自己已经接了文件；这里只补它不认的「资源列表里拖来的一条」
      if (!raw && slot.el.hasAttribute('data-style-zone')) return
      event.preventDefault()
      event.stopPropagation()
      try {
        if (raw) await dropResourceOnSlot(slot.kind, JSON.parse(raw))
        else await dropFilesOnSlot(slot.kind, files)
      } catch (error) {
        console.error('[Foart aifx]', error)
        setStatus('出错了', String(error && error.message || error).replace(/^AI 特效：/, ''))
      }
    })
  }

  const clearIconUserTemplate = async () => {
    const icon = state.icon
    if (!icon || state.isGenerating) return
    delete icon.cache[ICON_USER]
    icon.choice = ''
    const owner = activeResourceEntry()
    if (owner) owner.choice = ''
    icon.builtKey = ''
    await ensureIconTemplate()
    setStatusFromState()
    refreshUi()
    drawPreview()
  }

  /** 把现在这个动作放进模板制作细调（滑块、轮廓都能改），点「用作素材」回来就用精调后的那份。 */
  const ICON_TUNED = 'tuned'
  const tuneIconMotion = async () => {
    const icon = state.icon
    if (!icon || state.isGenerating) return
    await ensureIconTemplate()
    if (!icon.pick || icon.pick.route !== 'lib') throw new Error('AI 特效：直接画没有可调的动作，先在「动作」里选一个效果')
    const made = icon.cache[icon.builtKey]
    if (!made || !made.project) return
    await loadTemplateMaker()
    const canvas = document.createElement('canvas')
    canvas.width = icon.w
    canvas.height = icon.h
    if (icon.src) canvas.getContext('2d').drawImage(icon.image, icon.src.sx, icon.src.sy, icon.src.sw, icon.src.sh, 0, 0, icon.w, icon.h)
    else canvas.getContext('2d').drawImage(icon.image, 0, 0, icon.w, icon.h)
    const project = JSON.parse(JSON.stringify(made.project))
    project.base = { ...project.base, name: icon.fileName, w: icon.w, h: icon.h, data: canvas.toDataURL('image/png') }
    const stem = asciiPart(String(icon.fileName || '').replace(/\.[a-z0-9]+$/i, '')) || 'icon'
    window.NovaFlowFxMakerUI.open({
      project,
      name: stem,
      title: '精调动作',
      onUse: async (blob, info) => {
        if (state.icon !== icon) return
        const tunedProject = info.project || project
        icon.cache[ICON_TUNED] = { blob, name: stem + '_tuned.mp4', ai: info.ai || {}, project: tunedProject, id: String(tunedProject.effect || icon.pick.id) }
        icon.choice = ICON_TUNED
        const owner = activeResourceEntry()
        if (owner) owner.choice = ICON_TUNED
        icon.builtKey = ''
        await ensureIconTemplate()
        setStatusFromState()
      },
    })
  }

  /**
   * 底图的主体像素。带透明通道的图原样用；不透明、四周是同一种颜色的图（游戏图标常见的纯色底）从四边往里
   * 把连着的底色标成透明，剩下的就是主体。底色不纯（照片、场景图）就不动，按整张图算。
   */
  const subjectPixels = (data, w, h) => {
    const total = w * h
    let clear = 0
    for (let i = 3; i < data.length; i += 4 * 16) if (data[i] < 250) clear += 1
    if (clear > total / 16 * 0.01) return data
    // 四条边上的颜色：取中位数当底色，九成以上的边缘像素离它不远才算「纯色底」
    const edge = []
    const step = Math.max(1, Math.floor(Math.max(w, h) / 256))
    for (let x = 0; x < w; x += step) { edge.push(x, (h - 1) * w + x) }
    for (let y = 0; y < h; y += step) { edge.push(y * w, y * w + w - 1) }
    const channel = (k) => { const values = edge.map((p) => data[p * 4 + k]).sort((a, b) => a - b); return values[values.length >> 1] }
    const br = channel(0), bg = channel(1), bb = channel(2)
    const near = (p, limit) => { const i = p * 4, dr = data[i] - br, dg = data[i + 1] - bg, db = data[i + 2] - bb; return dr * dr + dg * dg + db * db <= limit }
    const TIGHT = 28 * 28, LOOSE = 56 * 56
    if (edge.filter((p) => near(p, TIGHT)).length < edge.length * 0.9) return data
    const out = new Uint8ClampedArray(data)
    const seen = new Uint8Array(total)
    const stack = new Int32Array(total)
    let top = 0
    const push = (p) => { if (!seen[p] && near(p, LOOSE)) { seen[p] = 1; stack[top++] = p } }
    for (let x = 0; x < w; x += 1) { push(x); push((h - 1) * w + x) }
    for (let y = 0; y < h; y += 1) { push(y * w); push(y * w + w - 1) }
    let removed = 0
    while (top > 0) {
      const p = stack[--top]
      out[p * 4 + 3] = 0
      removed += 1
      const x = p % w
      if (x > 0) push(p - 1)
      if (x < w - 1) push(p + 1)
      if (p >= w) push(p - w)
      if (p < total - w) push(p + w)
    }
    // 整张都被当成底色（纯色图）或几乎没去掉什么：不算数，按整张图
    if (removed > total * 0.985 || removed < total * 0.05) return data
    return out
  }

  /** 主体所在的那一块（四周留 8%）：主体占不到图的六成时才裁，返回 { x, y, w, h, data }；否则 null。 */
  const subjectRegion = (data, w, h) => {
    let x0 = w, y0 = h, x1 = -1, y1 = -1
    for (let y = 0; y < h; y += 1) {
      const row = y * w * 4
      for (let x = 0; x < w; x += 1) {
        if (data[row + x * 4 + 3] <= 16) continue
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
    if (x1 < 0) return null
    const pad = Math.round(Math.max(x1 - x0 + 1, y1 - y0 + 1) * 0.08)
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad)
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1
    if (cw * ch > w * h * 0.6) return null
    const out = new Uint8ClampedArray(cw * ch * 4)
    for (let y = 0; y < ch; y += 1) out.set(data.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x0 + cw) * 4), y * cw * 4)
    return { x: x0, y: y0, w: cw, h: ch, data: out }
  }

  const adoptIcon = async (file, options = {}) => {
    const objectUrl = URL.createObjectURL(file)
    const image = new Image()
    try {
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error('AI 特效：这张图读不出来')); image.src = objectUrl })
    } catch (error) { URL.revokeObjectURL(objectUrl); throw error }
    // 轮廓和采样用不着原图那么大：最长边收到 1024
    const k = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight))
    let w = Math.max(1, Math.round(image.naturalWidth * k)), h = Math.max(1, Math.round(image.naturalHeight * k))
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
    const g = canvas.getContext('2d', { willReadFrequently: true })
    g.drawImage(image, 0, 0, w, h)
    // 轮廓和落点按图里的主体算：整张图不透明、四周是一种纯色（蓝幕 / 绿幕 / 白底）时，先把这圈底色当成透明
    const whole = subjectPixels(g.getImageData(0, 0, w, h).data, w, h)
    // 主体只占图的一小块（大画布中间一个小图标）时，按主体那一块来做：不然特效是照整张图的大小铺的，比主体大好几倍
    const part = subjectRegion(whole, w, h)
    const rgba = part ? part.data : whole
    const fullW = w, fullH = h
    const src = part ? { sx: part.x / k, sy: part.y / k, sw: part.w / k, sh: part.h / k } : null
    if (part) { w = part.w; h = part.h }
    // 画板上垫在特效下面的就是这份主体（去掉了纯色底）：特效落在哪一目了然，也不会被一大片蓝幕盖住
    const cut = document.createElement('canvas')
    cut.width = w
    cut.height = h
    cut.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0)
    clearIcon()
    const before = { candidates: state.candidates, selected: state.selectedCandidate, active: state.activeResource }
    if (!options.resource) {
      stashResults()
      state.candidates = []
      registerResource({ kind: 'icon', name: String(file.name || 'icon.png'), file, frame: image, meta: '图片 ' + image.naturalWidth + '×' + image.naturalHeight })
    }
    state.mode = 'picture'
    const owner = options.resource || activeResourceEntry()
    state.icon = { blob: file, fileName: String(file.name || 'icon.png'), objectUrl, image, cut, w, h, rgba, src, fullW, fullH, choice: owner && owner.choice || '', pick: null, builtKey: '', cache: owner ? (owner.templates || (owner.templates = {})) : {} }
    try {
      await ensureIconTemplate()
    } catch (error) {
      clearIcon()
      if (!options.resource) {
        state.resources = state.resources.filter((entry) => entry.id !== state.activeResource)
        state.activeResource = before.active
        state.candidates = before.candidates
        state.selectedCandidate = before.selected
      }
      throw error
    }
    setStatus('就绪', '图标已放好。写一句话说要什么特效（比如「被火属性技能击中」），再点生成特效。')
  }

  // --- 素材是一段动作视频 -------------------------------------------------------
  // 黑底特效动画四边基本是黑的；人物 / 场景视频不是。认成动作视频后，生成走「视频编辑」：
  // 原视频只当动作参考，画面换成纯黑，只留跟着动作走的特效，所以出来的是能单独用的一层。
  const isBlackPlate = (frames) => {
    const list = Array.from(frames || [])
    if (!list.length) return true
    const size = 24
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const g = canvas.getContext('2d', { willReadFrequently: true })
    // 抠好的透明视频（四条边是透明的）是人物素材，不是黑底特效：透明的边垫上黑以后看着像黑底，先单独认出来
    try {
      g.clearRect(0, 0, size, size)
      g.drawImage(list[0], 0, 0, size, size)
      const first = g.getImageData(0, 0, size, size).data
      let edge = 0, clear = 0
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          if (x > 1 && x < size - 2 && y > 1 && y < size - 2) continue
          edge += 1
          if (first[(y * size + x) * 4 + 3] < 16) clear += 1
        }
      }
      if (clear >= edge * 0.9) return false
    } catch (_) {}
    let dark = 0, total = 0
    for (let k = 0; k < Math.min(5, list.length); k += 1) {
      const frame = list[Math.round(k * (list.length - 1) / Math.max(1, Math.min(5, list.length) - 1))]
      g.fillStyle = '#000'
      g.fillRect(0, 0, size, size)
      try { g.drawImage(frame, 0, 0, size, size) } catch (_) { continue }
      const data = g.getImageData(0, 0, size, size).data
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          if (x > 1 && x < size - 2 && y > 1 && y < size - 2) continue
          const i = (y * size + x) * 4
          total += 1
          if (Math.max(data[i], data[i + 1], data[i + 2]) * (data[i + 3] / 255) < 24) dark += 1
        }
      }
    }
    return !total || dark / total >= 0.8
  }

  /** 整套技能、里面有角色本人的复制体（分身这类）：原来的角色不在这一层里，分身照着它画。 */
  const skillPrompt = (english) => {
    const say = String(english || '').trim().replace(/[.。]+$/, '') || 'shadow clones of the character appear and burst'
    return [
      'subject_definitions: (<Subject 1> is the main character in <Video 1>, together with whatever it holds.)',
      '',
      'summary: [video editing] The target video is an edited version of <Video 1>. The background is replaced with a pure flat black screen and the original <Subject 1> is removed; what remains is its whole skill, performed in time with its move: ' + say + '. Every clone, copy, double or afterimage of <Subject 1> in it is an exact copy of <Subject 1>: the same character, the same face, body, colours, costume and proportions.',
      '',
      'retention_analysis: <Video 1>: partially_preserved - the look of <Subject 1> is kept for its copies, and the timing of its move and the fixed camera are kept; the original <Subject 1> and the background are replaced by pure black.',
      '',
      'detailed_description: The target video is in the same visual style as <Video 1>, on a pure flat black background. [Shot 1] A fixed camera. The screen is pure black with no scenery. While <Subject 1> in <Video 1> is still, the screen stays pure black. At the moment <Subject 1> makes its move, the skill plays out from the place where it stands: ' + say + '. Each copy of <Subject 1> has the same face, colours and costume as <Subject 1>. Where the copies appear and where they vanish there is a burst of thick cartoon smoke, and anything that flies trails speed streaks. When the skill is over everything clears, leaving the screen pure black. The whole skill is compact and stays in the middle of the frame: even at its biggest it leaves at least a fifth of the frame as empty black above it, below it and on both sides, and nothing is cut off by the edges of the frame.',
      '',
      'overall_soundscape: Silent.',
      '',
      'non_diegetic_music: N/A',
    ].join('\n')
  }

  const motionPrompt = (english, { material = '', pictures = 0, moveAt = null, seconds = 0 } = {}) => {
    // 大动作发生在片子的哪儿（0–1）：量出来的，直接告诉模型，不让它一开场就放特效
    const when = moveAt == null || !(moveAt > 0.12) ? '' : ' In <Video 1> the big move happens about ' + Math.round(moveAt * 100) + ' percent of the way through' + (seconds > 0 ? ' (around ' + (moveAt * seconds).toFixed(1) + ' seconds in)' : '') + '. Before that moment the screen is completely black with no glow, no orb and no sparks at all; the effect is released exactly at that moment and plays out after it.'
    // 话里提到「角色 / 人物 / 图标」只是在说位置：换成「那个位置」，模型听到 character 就会画一个人出来
    const say = (String(english || '').trim().replace(/[.。]+$/, '') || 'a glowing energy trail')
      .replace(/\b(?:the|a|an|his|her|its|their)\s+(?:main\s+|moving\s+)?(?:character|hero|heroine|figure|person|player|man|woman|girl|boy|warrior|general|fighter|monster|creature|icon|symbol)(?:'s)?\b/gi, 'that spot')
    // 风格：读成文字的材质直接写进去；按图片送的就点名 <Picture N>（只当材质参考，不出现在画面里）
    const names = Array.from({ length: Math.max(0, Math.min(4, pictures)) }, (_, index) => '<Picture ' + (index + 1) + '>')
    const look = names.length
      ? ' The effect takes its material, colours and texture from ' + names.join(' and ') + '; ' + (names.length > 1 ? 'they are' : 'it is') + ' only a material reference and must not appear in the video.'
      : String(material || '').trim() ? ' Material and look of the effect: ' + String(material).trim().replace(/[.。]+$/, '') + '.' : ''
    return [
      'subject_definitions: (<Subject 1> is the main moving character or object in <Video 1>, together with whatever it holds.)',
      '',
      'summary: [video editing] The target video is an edited version of <Video 1>. <Subject 1> and the background are removed and replaced with a pure flat black screen; only a visual effect remains: ' + say + '.' + look + ' The effect follows the path, speed and timing of the motion of <Subject 1> frame by frame.',
      '',
      'retention_analysis: <Video 1>: partially_preserved - the trajectory, speed and timing of the motion, the framing and the fixed camera are kept; the character, anything it holds and the background are replaced by pure black.',
      '',
      'detailed_description: The target video is in a 2D cel-shaded game VFX style on a pure flat black background. [Shot 1] A fixed camera. The screen is pure black with no character, no weapon, no hands and no scenery. The effect is loose VFX matter only (energy, light, sparks, shards, smoke); it never takes the shape, outline or silhouette of <Subject 1> and is never a statue or copy of it. When the effect description mentions the character, the hero, the figure or the icon, that only says WHERE the effect is: <Subject 1> itself, its body, face, clothes and whatever it holds are never drawn. The effect is free to cover that place, pass in front of it or burst out of its middle, exactly as the effect description says: no hole and no empty silhouette is left there, and the size of the effect is the size the description asks for (small stays small). The whole effect is compact and stays in the middle of the frame: even at its biggest it leaves at least a fifth of the frame as empty black above it, below it and on both sides, and nothing is cut off by the edges of the frame. While <Subject 1> in <Video 1> is still, the screen stays pure black. ' + when + ' At the exact moment and place where <Subject 1> makes its move, the effect appears along the same path: ' + say + '.' + look + ' It peaks with the move, then breaks up and clears, leaving the screen pure black.',
      '',
      'overall_soundscape: Silent.',
      '',
      'non_diegetic_music: N/A',
    ].join('\n')
  }

  /**
   * 纯色底上的角色：角色原样留着，只加特效。谁挡谁由模型画（绕到身后的被角色挡住，绕到身前的盖住角色），
   * 所以描述里写的「绕着 / 盖住 / 在身后」都直接照做，不用软件去猜。
   */
  const keepPrompt = (english, { material = '', pictures = 0 } = {}) => {
    const say = String(english || '').trim().replace(/[.。]+$/, '') || 'a glowing energy effect around the character'
    const names = Array.from({ length: Math.max(0, Math.min(4, pictures)) }, (_, index) => '<Picture ' + (index + 1) + '>')
    const look = names.length
      ? ' The effect takes its material, colours and texture from ' + names.join(' and ') + '; ' + (names.length > 1 ? 'they are' : 'it is') + ' only a material reference and must not appear in the video.'
      : String(material || '').trim() ? ' Material and look of the effect: ' + String(material).trim().replace(/[.。]+$/, '') + '.' : ''
    return [
      'subject_definitions: (<Subject 1> is the character or object in <Video 1>, together with whatever it holds.)',
      '',
      'summary: [video editing] The target video is an edited version of <Video 1>. <Subject 1> is kept exactly as it is, with the same look, the same position, the same size and the same motion frame by frame, on the same pure flat black background. A visual effect is added: ' + say + '.' + look + ' The effect has real depth around <Subject 1>: the parts of it that pass behind <Subject 1> are hidden by <Subject 1>, and the parts that pass in front of <Subject 1> cover it.',
      '',
      'retention_analysis: <Video 1>: fully_preserved - <Subject 1>, its look, its motion and its timing, the framing, the fixed camera and the pure black background are kept; only the visual effect is added.',
      '',
      'detailed_description: The target video is in a 2D cel-shaded game VFX style on a pure flat black background. [Shot 1] A fixed camera. <Subject 1> stays where it is and performs exactly the same motion as in <Video 1>, at the same speed, until the last frame. In time with its move the effect plays out: ' + say + '.' + look + ' The effect is loose VFX matter (energy, light, water, fire, sparks, shards, smoke) and is never a second copy of <Subject 1>. No written text, letters, numbers or captions appear anywhere in the effect. The effect is compact and stays in the middle of the frame: even at its biggest it leaves at least a fifth of the frame as empty black above it, below it and on both sides, and nothing is cut off by the edges of the frame. When the effect is over it breaks up and clears, and only <Subject 1> remains on the pure black screen.',
      '',
      'overall_soundscape: Silent.',
      '',
      'non_diegetic_music: N/A',
    ].join('\n')
  }

  /** 动作视频：原视频既是底也是动作参考，整段重画（denoise 1），不上色不去色。 */
  const motionWorkflowOverrides = ({ english, attribute = '', pictures = 0 }) => {
    if (!state.motion || !state.source) return {}
    // 风格库 / 参考图读成的材质：一个对象带 material，或者是风格库里某一项的 id
    const preset = typeof attribute === 'string' && attribute ? RESTYLE()?.getPreset?.(attribute) : null
    const material = attribute && typeof attribute === 'object' ? attribute.material : preset ? preset.material : ''
    // 8 步：和视频版块的默认一致（2026-11-27 用户：特效还停在早期的 4 步）。整段重画的这一路 4 步细节糊，8 步边缘和细节清楚。
    return { motionReference: state.source.uploadedName, denoise: 1, steps: AIFX_STEPS, tint: '', desaturate: 0, referenceParts: [], prompt: skillShowsSubject(state.supplement) || skillShowsSubject(english) ? skillPrompt(english) : state.motion.shown ? keepPrompt(english, { material, pictures }) : state.motion.ground ? groundPrompt(english, { material }) : state.motion.bare ? barePrompt(english, { material, pictures, place: state.motion.subject, ground: MOTION_GROUND.test(String(state.supplement || '') + ' ' + String(english || '')) && state.motion.subject ? 0.5 + state.motion.subject.h / 2 : 0 }) : motionPrompt(english, { material, pictures }) }
  }

  /**
   * 特效换风格、只写了一句话（没选风格库、没放参考图）：看着原片改。原片里每一个形状、位置、大小、动作原样留着，
   * 只把材质和颜色换成那句话说的。
   */
  const restyleKeepPrompt = (english) => {
    const say = String(english || '').trim().replace(/[.。]+$/, '')
    const loop = state.lifecycle === 'loop' ? ' It keeps going as a seamless loop exactly as in <Video 1>.' : ''
    return [
      'subject_definitions: (<Subject 1> is the game visual effect element shown in <Video 1> on a black background, with all of its parts.)',
      '',
      'summary: [video editing] The target video is an edited version of <Video 1>. Every shape, outline, position, size and movement of <Subject 1> is kept exactly, frame for frame; only what it is made of and its colours change: ' + say + '.',
      '',
      'retention_analysis: <Video 1>: partially_preserved - the shapes and outlines of every part of <Subject 1>, their positions and sizes, the motion and its timing, the framing, the fixed camera and the pure black background are kept; the material, the colours and the surface texture are replaced.',
      '',
      'detailed_description: The target video is in a polished 2D game VFX style on a pure flat black background, bright, saturated, with strong glow, crisp shapes and fine detail. [Shot 1] A fixed camera. <Subject 1> keeps every one of its parts where it is and in the same shape: a head keeps the outline of that head, a shaft stays a thin shaft of the same length, every shard and particle stays one piece in its own place, and each part moves exactly as it does in <Video 1>. The change: ' + say + '. Every part of <Subject 1> is converted to the new material - nothing is left in the old material and nothing keeps the old colours. Nothing is added that is not in <Video 1> and nothing is removed.' + loop + ' No character, no hands, no scenery, no text, no letters, no numbers.',
      '',
      'overall_soundscape: Silent.',
      '',
      'non_diegetic_music: N/A',
    ].join('\n')
  }
  /** 特效换风格这一路的额外设置：只写一句话时走「看着原片改」；素材是一块纯黑底（换动作，整段重做）或人手动定了力度的，照旧。 */
  const restyleWorkflowOverrides = ({ promptOnly, english }) => {
    if (state.icon || state.motion || !state.source || !promptOnly) return {}
    if (state.source.blank || state.strength != null) return {}
    if (!String(english || '').trim()) return {}
    return { motionReference: state.source.uploadedName, denoise: 1, steps: AIFX_STEPS, tint: '', desaturate: 0, referenceParts: [], prompt: restyleKeepPrompt(english) }
  }

  const MODES = [
    { id: 'picture', label: '图片加特效', slot: '底图', need: '放一张底图进来：点下面的「底图」格子，或在右侧上传资源' },
    { id: 'video', label: '视频加特效', slot: '视频', need: '放一段视频进来：点下面的「视频」格子，或在右侧上传资源' },
    { id: 'restyle', label: '特效换风格', slot: '视频', need: '放一段黑底特效视频或一组序列帧进来：点下面的「视频」格子上传，或用左侧的模板库' },
  ]
  const modeInfo = () => MODES.find((item) => item.id === state.mode) || MODES[0]
  /** 现在这份素材是不是这个模式要的那种。 */
  const modeFits = () => {
    if (!state.source) return false
    if (state.mode === 'picture') return Boolean(state.icon)
    if (state.mode === 'video') return Boolean(state.motion)
    return !state.icon && !state.motion
  }
  /** 点模式：手上是一段视频时，「视频加特效 / 特效换风格」就是在说这段视频按哪种来用。 */
  const setMode = (mode) => {
    if (state.isGenerating || !MODES.some((item) => item.id === mode)) return
    state.mode = mode
    if (state.source && !state.icon && mode !== 'picture') setSourceKind(mode === 'video' ? 'motion' : 'clip')
    // 手上的素材不是这个模式要的：资源列表里有合适的就换成最近的那份
    if (!modeFits()) {
      const want = mode === 'picture' ? 'icon' : mode === 'video' ? 'motion' : 'clip'
      const other = state.resources.slice().reverse().find((entry) => entry.kind === want && entry.id !== state.activeResource)
      if (other) {
        activateResource(other.id).then(() => { state.mode = mode; refreshUi() }, (error) => setStatus('出错了', String(error && error.message || error)))
        return
      }
    }
    setStatusFromState()
    refreshUi()
    drawPreview()
  }

  /** 认错了可以手动改：这段视频是动作视频，还是已经做好的黑底特效。 */
  const setSourceKind = (kind) => {
    if (!state.source || state.icon || state.isGenerating) return
    const moving = kind === 'motion'
    if (moving === Boolean(state.motion)) return
    state.motion = moving ? { offset: 0 } : null
    const entry = activeResourceEntry()
    if (entry) {
      entry.kind = moving ? 'motion' : 'clip'
      entry.offset = 0
      entry.meta = (moving ? '动作 ' : '') + entry.meta.replace(/^动作 /, '')
      resourcesKey = ''
    }
    setStatusFromState()
    refreshUi()
    drawPreview()
  }

  const nudgeMotion = (step) => {
    if (!state.motion) return
    state.motion.offset = clamp((Number(state.motion.offset) || 0) + step, -30, 30)
    const entry = activeResourceEntry()
    if (entry) entry.offset = state.motion.offset
    refreshUi()
    drawPreview()
  }

  /** 图的主色，说成一个颜色词：只数够鲜艳的像素，按色相分 12 档取最多的一档。灰白黑的图没有主色。 */
  const HUE_NAMES = ['red', 'orange', 'golden yellow', 'lime green', 'green', 'emerald green', 'cyan', 'sky blue', 'blue', 'purple', 'magenta', 'rose red']
  const HUE_TINTS = ['#ff3636', '#ff8a2a', '#ffd23a', '#b4f03a', '#3adf4a', '#2fe08f', '#35e6e6', '#3aa8ff', '#4a5cff', '#a04aff', '#ff3adf', '#ff3a7a']
  const NAMED_TINTS = [[/红|red/i, '#ff3636'], [/橙|orange/i, '#ff8a2a'], [/金|gold/i, '#ffc23a'], [/黄|yellow/i, '#ffe03a'], [/绿|green/i, '#3adf4a'], [/青|cyan/i, '#35e6e6'], [/蓝|blue/i, '#3a7dff'], [/紫|purple/i, '#a04aff'], [/粉|pink/i, '#ff6ab0']]
  const iconMainColour = (rgba) => {
    const bins = new Array(12).fill(0)
    let all = 0
    for (let i = 0; i < rgba.length; i += 16) {
      if (rgba[i + 3] <= 128) continue
      all += 1
      const r = rgba[i] / 255, g = rgba[i + 1] / 255, b = rgba[i + 2] / 255
      const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
      if (max < 0.35 || d / max < 0.35) continue
      const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
      bins[Math.floor(hue * 2 + 0.5) % 12] += d
    }
    const top = bins.indexOf(Math.max(...bins))
    return all && bins[top] > all * 0.02 ? HUE_NAMES[top] : ''
  }
  const SAYS_COLOUR = /红|橙|黄|金|绿|青|蓝|紫|粉|白|黑|银|彩|色|火|焰|炎|燃|烧|冰|霜|雪|寒|冻|雷|电|水|浪|潮|毒|red|orange|yellow|gold|green|cyan|blue|purple|pink|white|black|silver|rainbow|colou?r|fire|flame|burn|ice|frost|fr[eo]ez|lightning|thunder|electric|water/i
  const iconColourWords = (sentence) => {
    const icon = state.icon
    if (!icon || !icon.pick || icon.pick.user || !icon.rgba || SAYS_COLOUR.test(String(sentence || ''))) return ''
    // 贴着图形做的那几种留着动作自己的颜色（见 iconWorkflowOverrides）
    try { if (icon.pick.route !== 'draw' && window.NovaFlowFxMaker.effectOf(icon.pick.id).usesImage) return '' } catch (_) {}
    if (icon.mainColour == null) icon.mainColour = iconMainColour(icon.rgba)
    return icon.mainColour ? ', glowing in vivid ' + icon.mainColour + ' light' : ''
  }

  const LOOP_WORDS = /循环|持续|一直|常驻|不停|loop|keeps? (?:going|turning|burning|rotating|spinning)|slowly rotat|endless|continuous/i
  /** 不带图做：黑底上只有特效，一整层。图不在画面里，只告诉模型它会摆在哪儿、多大，特效按那个位置和大小来。 */
  const barePrompt = (english, { material = '', pictures = 0, place = null, ground = 0 } = {}) => {
    // 话里的「图标 / 按钮 / 角色」只是在说位置：留着模型就把它画出来（「图标中奖」画出了一枚带 $ 的大金币）。换成「中心」
    const say = (String(english || '').replace(/[，,;；。.]?\s*(?:要求|注意)?[:：]?\s*(?:不(?:能|要|用|需要?)?带(?:上)?|不要|没有)(?:人物|角色|主体|物体|图标|按钮|图|人)[^，,;；。.]*|[，,;；。.]?\s*(?:要)?通用(?:的|特效)?|,?\s*(?:with no|without (?:the |a |any )?|no )(?:character|subject|icon|object|figure)\b[^,;.]*|,?\s*(?:generic|reusable)\b/gi, '').trim().replace(/[.。]+$/, '') || 'a glowing light effect')
      .replace(/\b(?:the|a|an|its|his|her|their|this|that)\s+(?:slot\s+)?(?:icon|button|symbol|frame|bar|character|hero|figure|picture|image|logo|element|object|item)(?:'s)?\b/gi, 'the centre')
      .replace(/图标|按钮|图形|图片|角色|人物|物体/g, '中心')
      .replace(/\b(?:its|his|her|their)\s+(?:whole\s+|entire\s+)?(?:body|figure|silhouette)\b/gi, 'that place')
      .replace(/^the centre (?:wins?|is hit|lights up)\s*[:,]\s*/i, '')
      .replace(/(^|[,;]\s*)(?:as|when|while|once|after|before|the moment)\s+the centre\b[^,;]*[,;]\s*/gi, '$1')
      .replace(/^[,;\s]+/, '')
    const names = Array.from({ length: Math.max(0, Math.min(4, pictures)) }, (_, index) => '<Picture ' + (index + 1) + '>')
    const look = names.length
      ? ' The effect takes its material, colours and texture from ' + names.join(' and ') + '; ' + (names.length > 1 ? 'they are' : 'it is') + ' only a material reference and must not appear in the video.'
      : String(material || '').trim() ? ' Material and look of the effect: ' + String(material).trim().replace(/[.。]+$/, '') + '.' : ''
    // 只说特效自己多大、在哪：一提「这里本来有个图标」，模型就在中间给它留一块空（背光中间空了一个圆）
    const where = place
      ? ' The effect is centred in the frame and is large: from the very first frame its main body spans about ' + Math.round(Math.min(96, place.w * 130)) + ' percent of the frame width and ' + Math.round(Math.min(96, place.h * 130)) + ' percent of its height.'
      : ' The effect is centred in the frame.'
    // 2026-11-29：「脚下升起法阵」不带角色做时模型不知道脚在哪，在画面正中又画了一个立着的法阵。
    // 说的是脚下 / 地面的，把地面在画面里的高度告诉它：东西平铺在那条线上，从那里往上长，正中不立东西
    const floor = ground > 0
      ? ' Everything in the effect sits on the ground: the ground line is about ' + Math.round(Math.min(0.95, Math.max(0.3, ground)) * 100) + ' percent of the way down the frame. Whatever is described as under the feet lies flat on that ground line, seen in perspective as a flattened ellipse, and anything that rises starts from it and goes upward. Nothing stands upright facing the camera in the middle of the frame.'
      : ''
    const life = state.lifecycle === 'loop' || LOOP_WORDS.test(say)
      ? ' It keeps going as a seamless loop. Its overall size, reach and brightness stay the same from the first frame to the last: it does not grow, zoom in, build up or fade out, so the last frame flows straight back into the first.'
      : ' It starts within the first few frames, peaks, then breaks up and clears, leaving pure black at the end.'
    return 'Game VFX element isolated on a pure solid black background. ' + say + '.' + look + where + floor + life
      // 2026-12-03 用户同意改：「身后背景光」这类不要这句——它让模型在中间画一团越变越大的白光核（宝箱背光两次都这样）。
      // 这句是为爆开类防中间留空加的，爆开类照旧
      + (ICON_UNDER.test(String(english || '') + ' ' + String(state.supplement || ''))
        ? ' The whole effect is drawn complete. It stays inside the frame with empty black around it.'
        : ' The whole effect is drawn complete and filled all the way to its very centre, with a bright glowing core in the middle: there is no hole, no empty disc and no empty shape left in it. It stays inside the frame with empty black around it.')
      + ' Static locked-off camera. No icon, no button, no frame, no character, no hands, no environment, no text, no letters, no numbers, no currency signs, no logo. Only the effect on solid black.'
      + ' Polished 2D game VFX, bright, saturated, strong glow and bloom, crisp shapes, high contrast, flat pure black background.'
  }

  /** 脚下的特效：给模型看的是地上一块灰色圆片（脚的位置），它把圆片换成特效，平铺在地上、从那里往上长。 */
  const groundPrompt = (english, { material = '' } = {}) => {
    const say = (String(english || '').trim().replace(/[.。]+$/, '') || 'a glowing circle of light spreads on the ground')
      .replace(/(^|[,;]\s*)(?:as|when|while|once|after|before|the moment)\s+(?:the|a|an|its|his|her)\s+(?:character|hero|figure|person|player)\b[^,;]*[,;]\s*/gi, '$1')
      .replace(/\b(?:under|beneath|below|at)\s+(?:the|its|his|her|their)\s+(?:character(?:'s)?\s+)?feet\b/gi, 'on the ground')
      .replace(/\b(?:the|a|an|its|his|her|their)\s+(?:character|hero|figure|person|player)(?:'s)?\b/gi, 'that spot')
      // 「扩散 / 展开」会让模型把法阵一路长到角色的两三倍：地上这部分改说成亮起来，大小由圆片定
      .replace(/\b(?:spreads?|expands?|grows?|unfolds?|opens?)(?:\s+(?:out|outward|outwards|open|up))?(?=\s+(?:on|across|over)\s+the ground\b)/gi, 'lights up')
      .replace(/^[,;\s]+/, '')
    const look = String(material || '').trim() ? ' Material and look of the effect: ' + String(material).trim().replace(/[.。]+$/, '') + '.' : ''
    return [
      'subject_definitions: (<Subject 1> is the flat grey disc lying on the floor in <Video 1>. It only marks the patch of ground where a character stands; no character is shown.)',
      '',
      'summary: [video editing] The target video is an edited version of <Video 1>. The background stays pure flat black and the grey disc is replaced by a visual effect that lies on that same patch of ground: ' + say + '.' + look + ' Whatever in it is a circle, a ring, a seal or a pool lies flat on the ground exactly where the disc is, seen from the same low angle as a flattened ellipse; whatever rises goes straight up from it.',
      '',
      'retention_analysis: <Video 1>: partially_preserved - the position, size and perspective of the patch of ground, the framing, the fixed camera and the pure black background are kept; the grey disc itself is replaced by the effect.',
      '',
      'detailed_description: The target video is in a polished 2D game VFX style on a pure flat black background, bright, saturated, with strong glow. [Shot 1] A fixed camera. The effect plays on the patch of ground marked by <Subject 1>: ' + say + '.' + look + ' Its ground part has the same position, the same width and the same perspective as <Subject 1>: from the first frame it is visible it already has its full size, exactly as wide as the disc, and it fades in and brightens rather than grows. Its width never changes afterwards and it never becomes wider than the disc. Nothing in the effect stands upright facing the camera: no upright circle, emblem or disc anywhere in the frame; the space above the ground holds only what rises from it. The grey disc itself is gone. No character, no hands, no scenery, no text, no letters, no numbers. When the effect is over the screen is pure black.',
      '',
      'overall_soundscape: Silent.',
      '',
      'non_diegetic_music: N/A',
    ].join('\n')
  }

  /** 一张静止的图：图原样留着不动，特效加在它周围 / 身后 / 身上，谁挡谁由模型画。 */
  // 星点、粒子：用户提到了才写进循环的要求里；说了不要的那半句不传给模型
  const SPARK_WORDS = /星|粒子|闪粉|亮片|碎屑|火花|光点|sparkl|spark|star|particle|glitter|dust|confetti|crystal|ember|fleck/i
  const SPARK_REFUSED = /(?:不要|不带|没有|别有|无)(?:任何)?(?:星星|星点|粒子|闪粉|亮片|碎屑|火花|光点)(?:[和、及或]?(?:星星|星点|粒子|闪粉|亮片|碎屑|火花|光点))*|\b(?:no|without(?: any)?|free of)\s+(?:[a-z]+\s+){0,2}?(?:sparkles?|sparks?|stars?|particles?|glitter|dust|confetti|crystals?|embers?|flecks?)(?:\s*(?:,|and|or)\s*(?:no\s+)?(?:sparkles?|sparks?|stars?|particles?|glitter|dust|confetti|crystals?|embers?|flecks?))*/gi
  const stillPrompt = (english, { material = '', pictures = 0 } = {}) => {
    // 「不要星星 / no sparkles」：模型不听否定，看到名字反而画出来。这类话从给模型的句子里拿掉，只用来决定写不写星点
    const said = String(english || '').trim().replace(/[.。]+$/, '')
    const say = said.replace(SPARK_REFUSED, '').replace(/\s*,(?:\s*,)+/g, ',').replace(/^[,;\s]+|[,;\s]+$/g, '').replace(/\s{2,}/g, ' ') || 'a glowing light effect around it'
    const sparks = SPARK_WORDS.test(say) || SPARK_WORDS.test(String(state.supplement || '').replace(SPARK_REFUSED, ''))
    const names = Array.from({ length: Math.max(0, Math.min(4, pictures)) }, (_, index) => '<Picture ' + (index + 1) + '>')
    const look = names.length
      ? ' The effect takes its material, colours and texture from ' + names.join(' and ') + '; ' + (names.length > 1 ? 'they are' : 'it is') + ' only a material reference and must not appear in the video.'
      : String(material || '').trim() ? ' Material and look of the effect: ' + String(material).trim().replace(/[.。]+$/, '') + '.' : ''
    const loop = state.lifecycle === 'loop' || LOOP_WORDS.test(say) ? ' The effect keeps going as a seamless loop. Its overall size, reach and brightness stay the same from the first frame to the last: it does not grow, zoom in, build up or fade out, so the last frame flows straight back into the first. ' + (sparks ? 'Sparkles, stars and particles stay close to the edge of <Subject 1>, inside a narrow band around it; none of them drift far away or scatter across the frame. They twinkle and drift gently at one even pace through the whole video, with the same number of them in the first frame, in the middle and in the last frame: they never burst out, never pause, never thin out and never disappear.' : 'It is a subtle effect made of light only: a thin, even, steady rim of light that hugs the outline of <Subject 1>. Nothing flies off it and nothing floats around it; the black around <Subject 1> stays empty.') + (ICON_SWEEP.test(String(state.supplement || '') + ' ' + say) ? ' The light sweep is the one thing that passes: a single bright streak crosses <Subject 1> once, in the middle of the video; in the first frames and in the last frames there is no streak on <Subject 1> at all. The streak changes nothing else: the rest of the effect carries on exactly the same while it passes and after it.' : '') : ''
    return [
      'subject_definitions: (<Subject 1> is the game art element in <Video 1>: an icon, a button, a frame or a character.)',
      '',
      'summary: [video editing] The target video is an edited version of <Video 1>. <Subject 1> is kept exactly as it is, with the same look, the same position and the same size, completely still, on the same pure flat black background. A game visual effect is added to it: ' + say + '.' + look + ' The effect has real depth: the parts of it behind <Subject 1> are hidden by <Subject 1>, and the parts in front of <Subject 1> cover it.',
      '',
      'retention_analysis: <Video 1>: fully_preserved - <Subject 1>, its look, its position, the framing, the fixed camera and the pure black background are kept; only the visual effect is added.',
      '',
      'detailed_description: The target video is in a polished 2D game UI VFX style on a pure flat black background: bright, saturated, with strong glow and bloom, crisp shapes and fine detail. [Shot 1] A fixed camera. <Subject 1> does not move and does not change: it keeps its exact size and outline in every frame and never grows, shrinks, pulses, bounces or squashes; only the light around it and on it changes. Any glow or light that follows its border keeps a steady, constant thickness and a steady brightness from frame to frame: it does not swell, breathe, flicker in width or pump; the motion comes from what travels along it or rises from it. The effect plays on it: ' + say + '.' + look + loop + ' The effect follows the real outline of <Subject 1> and stays close to it; nothing is cut off by the edges of the frame. No written text, letters, numbers or captions appear anywhere in the effect.',
      '',
      'overall_soundscape: Silent.',
      '',
      'non_diegetic_music: N/A',
    ].join('\n')
  }

  /** 生成时给工作流的额外设置：直接画 = 垫底只定位置和时间，画成什么听那句话，所以重画得很彻底。 */
  const iconWorkflowOverrides = ({ promptOnly, english, styled, attribute = '', pictures = 0 }) => {
    const icon = state.icon
    if (!icon || !icon.pick) return {}
    if (icon.pick.route === 'keep' || icon.pick.route === 'bare') {
      // 模型直接生成：整段重画，不上色不去色，和视频加特效一样 8 步
      const preset = typeof attribute === 'string' && attribute ? RESTYLE()?.getPreset?.(attribute) : null
      const material = attribute && typeof attribute === 'object' ? attribute.material : preset ? preset.material : ''
      if (icon.pick.route === 'bare') return { motionReference: state.source.uploadedName, denoise: 1, steps: AIFX_STEPS, tint: '', desaturate: 0, referenceParts: [], prompt: barePrompt(english || state.supplement, { material, pictures, place: iconPlacement() }) }
      return { motionReference: state.source.uploadedName, denoise: 1, steps: AIFX_STEPS, tint: '', desaturate: 0, referenceParts: [], prompt: stillPrompt(english || state.supplement, { material, pictures }) }
    }
    if (icon.pick.route !== 'draw') {
      // 贴着图形做的那几种（冰封、贴形火焰、碎裂、消散、扭曲、故障）形状就是图自己：重画得轻，轮廓才留得住；
      // 重画得轻颜色补不回来，没放风格时就留着动作自己的颜色（冰是蓝的、火是橙的），不先去色
      let hugs = false
      try { hugs = !icon.pick.user && !!window.NovaFlowFxMaker.effectOf(icon.pick.id).usesImage } catch (_) {}
      // 2026-11-28 用户的按钮：要「青色火焰」，出来还是橙色。话里点了颜色就按说的颜色刷（没点才留动作自己的颜色）
      const said = NAMED_TINTS.find(([words]) => words.test(String(state.supplement || '')))
      if (hugs) return { denoise: 0.4, ...(styled ? {} : said ? { tint: said[1] } : { desaturate: 0 }) }
      // 跟图标主色走的那种：垫底直接刷成这个颜色，重画放轻。力度大时模型会把光挪位置
      //（光芒迸射的光根跑到画面最底边、被边缘切掉），放轻了位置跟着摆好的动作走，颜色靠垫底带出来
      // 话里自己点了颜色（金色的光芒）也一样：垫底刷成说的那个颜色
      if (styled) return icon.pick.outline ? { denoise: 0.4 } : {}
      const hue = HUE_NAMES.indexOf(iconColourWords(state.supplement).replace(/^, glowing in vivid | light$/g, ''))
      const tint = said ? said[1] : hue >= 0 ? HUE_TINTS[hue] : ''
      if (icon.pick.outline) return tint ? { denoise: 0.4, tint } : { denoise: 0.4, desaturate: 0 }
      return tint ? { denoise: 0.55, tint } : {}
    }
    if (!promptOnly) return { denoise: 0.85 }
    const say = String(english || '').trim().replace(/[.。]+$/, '')
    return {
      denoise: 0.9,
      prompt: 'Game VFX element isolated on a pure solid black background. ' + say + '. '
        + (state.lifecycle === 'loop' ? 'It keeps going as a seamless loop.' : 'It appears, peaks, then breaks up and clears, leaving pure black.')
        + ' Static locked-off camera. No character, no weapon, no hands, no environment, no text, no logo. Only the effect on solid black. 2D cel-shaded game VFX element, high contrast, flat pure black background.',
    }
  }

  // --- Spine 工程 ------------------------------------------------------------------------
  // 拖进旧游戏的 Spine 工程（.json + .atlas + 图集图片）：它是导出的规格，生成照旧按手上的图片 / 视频做；
  // 导出 Spine 工程时结果按它的插槽、帧数、关键帧时间、循环、叠加和命名写回去（aifx-spine-project.js）。
  const adoptSpineProject = async (files) => {
    const P = window.NovaFlowAifxSpineProject
    const project = await P.readProject(files)
    const keep = state.activeResource
    const entry = registerResource({ kind: 'project', name: project.name, file: null, frame: await P.thumbnail(project).catch(() => null), meta: P.describe(project) })
    entry.project = project
    // 手上的素材和结果不动
    if (keep) state.activeResource = keep
    return useSpineProject(entry)
  }
  // 改一个做好的工程（桃子：上传一个特效工程 + 一句话）：工程里那条特效序列按自己的关键帧时间放成黑底视频，
  // 作为「特效换风格」的素材；同一个工程是导出规格，导出时结果按原尺寸、原时间一张对一张写回（spineHost same）
  // blank：要换动作时素材是同样大小、同样时长的纯黑底，动作全按描述重新生成（旧动作不再垫在下面）
  const adoptProjectSequence = async (entry = state.spineProject, options = {}) => {
    const P = window.NovaFlowAifxSpineProject
    if (!P || !entry || !entry.project) throw new Error('AI 特效：先放入一个 Spine 工程')
    setStatus('正在合成', '把工程「' + entry.project.name + '」的序列帧放成黑底视频…')
    refreshUi()
    const seq = await P.sourceSequence(entry.project, SEQUENCE_FPS)
    const canvases = seq.frames.map((rgba) => {
      const canvas = document.createElement('canvas'); canvas.width = seq.width; canvas.height = seq.height
      if (options.blank) { const g = canvas.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, seq.width, seq.height) }
      else canvas.getContext('2d').putImageData(new ImageData(rgba, seq.width, seq.height), 0, 0)
      return canvas
    })
    const blob = await recordClip(canvases, seq.width, seq.height, SEQUENCE_FPS)
    await adoptSource(blob, entry.project.name + '.webm')
    state.source.fromProject = entry.id
    // 纯黑底（换动作、整段重做）：没有原片的形状可留
    state.source.blank = Boolean(options.blank)
    // 黑底特效，不是人物动作（特效贴满边时 isBlackPlate 可能看走眼）：setMode 顺带把素材认成黑底特效
    setMode('restyle')
    // 黑底素材认不出循环 / 一次：照工程自己的
    if (options.blank) state.lifecycle = seq.loop ? 'loop' : 'once'
    // adoptSource 把新素材设成了当前素材；规格还是这个工程
    state.spineProject = entry
    resourcesKey = ''
    refreshUi()
    return { slot: seq.slot, frames: seq.frames.length, seconds: seq.seconds, loop: seq.loop }
  }
  const useSpineProject = (entry) => {
    state.spineProject = entry
    resourcesKey = ''
    setStatus('导出 Spine 工程时照这个工程', window.NovaFlowAifxSpineProject.describe(entry.project))
    refreshUi()
    return spinePreview()
  }
  // 导出和画板用同一份：这一版结果、新图（按原图像素，1 倍图 → 1 倍工程）、旧工程、描述
  const spineHost = (candidate, options = {}) => {
    const icon = state.icon
    let picture = null
    if (icon && !state.motion) {
      const w = Math.round(icon.src ? icon.src.sw : icon.image.naturalWidth), h = Math.round(icon.src ? icon.src.sh : icon.image.naturalHeight)
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
      canvas.getContext('2d').drawImage(icon.cut, 0, 0, w, h)
      picture = { width: w, height: h, rgba: new Uint8Array(canvas.getContext('2d').getImageData(0, 0, w, h).data.buffer) }
    }
    const project = state.spineProject && state.resources.includes(state.spineProject) ? state.spineProject.project : null
    // 图里那层（candidate.inner）在画板预览时会换成按工程时间排的那份，导出要用生成出来的原样
    const raw = candidate && candidate.rawInner ? { ...candidate, inner: candidate.rawInner } : candidate
    return {
      candidate: raw, picture, video: state.motion && state.source ? { width: state.source.width, height: state.source.height } : null,
      project, same: Boolean(project && state.source && state.source.fromProject === state.spineProject.id), description: state.supplement, name: options.name || (icon && icon.fileName) || (state.source && state.source.fileName) || 'effect', version: options.version,
      loadFrame: (frame) => (typeof frame === 'string' ? CLIENT().loadImage(frame) : frame),
    }
  }
  // 选了旧工程：画板放的就是导出的工程——旧工程的帧数、关键帧时间和循环，描述里要扫光就连扫光一起（画板 = 导出）
  const spinePreview = async () => {
    const P = window.NovaFlowAifxSpineProject
    const candidate = state.candidates[state.selectedCandidate]
    if (!P || !candidate || !state.result || state.motion || !state.icon || !(state.spineProject && state.resources.includes(state.spineProject))) return
    const key = state.spineProject.id + '|' + (P.wantsSweep(state.supplement) ? 1 : 0)
    if (candidate.spinePreviewKey !== key) {
      if (candidate.inner && !candidate.rawInner) candidate.rawInner = candidate.inner
      candidate.spinePreview = await P.previewFromPanel(spineHost(candidate))
      candidate.spinePreviewKey = key
    }
    if (state.candidates[state.selectedCandidate] !== candidate) return
    // 画板按帧序号取图里那层：它跟着特效层一起换成工程的时间
    if (candidate.spinePreview.inner) candidate.inner = candidate.spinePreview.inner
    state.resultFrames = candidate.spinePreview.frames
    state.playhead = 0
    refreshUi()
    drawPreview()
  }
  const clearSpineProject = async () => {
    state.spineProject = null
    resourcesKey = ''
    // 画板回到这一版结果本来的样子
    if (state.candidates[state.selectedCandidate] && state.result) await selectCandidate(state.selectedCandidate)
    else refreshUi()
  }
  const exportSpineProject = async (options = {}) => {
    const P = window.NovaFlowAifxSpineProject
    if (!P) throw new Error('AI 特效：Spine 工程模块没有加载')
    const candidate = state.candidates[state.selectedCandidate]
    if (!candidate || !state.result) throw new Error('AI 特效：先点开一个生成结果再导出 Spine 工程')
    const api = exportApi()
    if (typeof api.pickDirectory !== 'function') throw new Error('AI 特效：导出仅支持桌面版')
    await spinePreview()
    const host = spineHost(candidate, options)
    const project = host.project
    const result = await P.exportFromPanel({
      ...host,
      pickDirectory: () => api.pickDirectory(),
      writeFile: async (dir, fileName, bytes) => { const written = await api.writeBinaryFile({ dir, fileName, bytes }); if (written && written.ok === false) throw new Error(String(written.error || ('AI 特效：写入 ' + fileName + ' 失败'))) },
      say: (text) => setStatus('导出中', text),
    })
    if (result.canceled) return result
    setStatus('完成', '已导出 Spine 工程（' + result.files.join('、') + '）到 ' + result.dir + '。' + (project ? '插槽、帧数、时间、命名和 Spine ' + project.version + ' 版本照「' + project.name + '」。' : 'Spine ' + result.version + '。') + '尺寸：' + result.report.split('\n').join('；') + (result.notLoop ? '。这一版特效本身首尾接不上（一直在往外扩或往里收），已经按流动循环接好：整体大小不变，只是光点在流动' : ''))
    return { canceled: false, dir: result.dir, count: result.frames, spine: true, report: result.report }
  }

  const adoptTemplateFiles = async (list) => {
    const files = Array.from(list || [])
    if (window.NovaFlowAifxSpineProject && window.NovaFlowAifxSpineProject.isProjectFiles(files)) return adoptSpineProject(files)
    if (!files.length) throw new Error('AI 特效：请拖入一段视频素材，或一组序列帧')
    const clip = firstFileOf(files, CLIP_TYPES) || firstFileOf(files, ANIMATED_IMAGE_TYPES)
    if (clip && (ANIMATED_IMAGE_TYPES.test(clip.type) || ANIMATED_IMAGE_TYPES.test(clip.name))) {
      const blob = await animatedImageToBlackClip(clip)
      return adoptSource(blob, String(clip.name || 'clip').replace(/\.[a-z0-9]+$/i, '') + '.webm')
    }
    if (clip) return adoptSource(clip, clip.name)
    const stills = files.filter(file => SEQUENCE_TYPES.test(file.type) || SEQUENCE_TYPES.test(file.name))
    if (!stills.length) throw new Error('AI 特效：请拖入一段视频素材，或一组序列帧')
    // 只有一张图：它就是要加特效的图标，模板由面板自己做（见上面「素材是一张图」）
    if (stills.length < 2) return adoptIcon(stills[0])
    const ordered = sortSequence(stills)
    const blob = await sequenceToBlackClip(ordered)
    const stem = String(ordered[0].name || 'sequence').replace(/[._-]?\d+\.[a-z0-9]+$/i, '') || 'sequence'
    return adoptSource(blob, stem + '.webm')
  }

  const firstFileOf = (list, accept) => {
    for (const file of Array.from(list || [])) {
      if (!accept || accept.test(file.type) || accept.test(file.name)) return file
    }
    return null
  }

  const wireUi = (root) => {
    const refs = state.refs
    refs.main = root.querySelector('.aifx-main')
    refs.previewWrap = root.querySelector('.aifx-preview-wrap')
    refs.previewGrid = root.querySelector('[data-preview-grid]')
    refs.preview = root.querySelector('[data-preview]')
    refs.previewStatus = root.querySelector('[data-preview-status]')
    refs.previewStatusTitle = root.querySelector('[data-preview-status-title]')
    refs.previewStatusDetail = root.querySelector('[data-preview-status-detail]')
    refs.notice = root.querySelector('[data-aifx-notice]')
    refs.previewProgress = root.querySelector('[data-preview-progress]')
    refs.previewProgressFill = root.querySelector('[data-preview-progress-fill]')
    root.querySelector('[data-action="cancel-generate"]')?.addEventListener('click', cancelGenerate)
    refs.materialItems = root.querySelector('[data-material-items]')
    refs.materialStatus = root.querySelector('[data-material-status]')
    refs.openStyle = root.querySelector('[data-action="open-style-library"]')
    refs.openTemplate = root.querySelector('[data-action="tool-template-library"]')
    refs.resources = root.querySelector('[data-resources]')
    refs.resourcesList = root.querySelector('[data-resources-list]')
    refs.resourcesEmpty = root.querySelector('[data-resources-empty]')
    refs.resourcesCount = root.querySelector('[data-resources-count]')
    refs.boardView = root.querySelector('[data-board-view]')
    refs.sourceKindRow = root.querySelector('[data-source-kind-row]')
    refs.sourceKind = root.querySelector('[data-source-kind]')
    refs.sourceKind?.addEventListener('change', () => setSourceKind(refs.sourceKind.value))
    refs.promptCount = root.querySelector('[data-prompt-count]')
    refs.saveResultTemplate = root.querySelector('[data-action="save-result-template"]')
    refs.saveResultTemplate?.addEventListener('click', guard(() => saveResultAsTemplate()))
    refs.sendResultSkeleton = root.querySelector('[data-action="send-result-skeleton"]')
    refs.sendResultSkeleton?.addEventListener('click', guard(() => sendResultToSkeleton()))
    refs.tuneIconMotion = root.querySelector('[data-action="tune-icon-motion"]')
    refs.tuneIconMotion?.addEventListener('click', guard(() => tuneIconMotion()))
    refs.boardZoomValue = root.querySelector('[data-board-zoom-value]')
    refs.boardFit = root.querySelector('[data-action="board-fit"]')
    refs.boardFit?.addEventListener('click', () => { state.boardZoom = 1; state.boardPanX = 0; state.boardPanY = 0; refreshUi(); drawPreview() })
    // 滚轮缩放（以鼠标所在处为中心），放大后按住拖动
    refs.previewWrap?.addEventListener('wheel', (event) => {
      if (!BOARD_ZOOM || !frameCount()) return
      event.preventDefault()
      const rect = refs.previewWrap.getBoundingClientRect()
      const px = event.clientX - rect.left - rect.width / 2, py = event.clientY - rect.top - rect.height / 2
      const next = clamp(state.boardZoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15), 0.25, 8)
      const k = next / state.boardZoom
      state.boardPanX = px - (px - state.boardPanX) * k
      state.boardPanY = py - (py - state.boardPanY) * k
      state.boardZoom = Math.abs(next - 1) < 0.04 ? 1 : next
      if (state.boardZoom === 1) { state.boardPanX = 0; state.boardPanY = 0 }
      refreshUi()
      drawPreview()
    }, { passive: false })
    let boardDrag = null
    refs.previewWrap?.addEventListener('pointerdown', (event) => {
      if (!BOARD_ZOOM || event.button !== 0 || state.boardZoom === 1 || !frameCount()) return
      boardDrag = { x: event.clientX, y: event.clientY, panX: state.boardPanX, panY: state.boardPanY }
      try { refs.previewWrap.setPointerCapture(event.pointerId) } catch (_) {}
    })
    refs.previewWrap?.addEventListener('pointermove', (event) => {
      if (!boardDrag) return
      state.boardPanX = boardDrag.panX + event.clientX - boardDrag.x
      state.boardPanY = boardDrag.panY + event.clientY - boardDrag.y
      drawPreview()
    })
    const endBoardDrag = () => { boardDrag = null }
    refs.previewWrap?.addEventListener('pointerup', endBoardDrag)
    refs.previewWrap?.addEventListener('pointercancel', endBoardDrag)
    wireSlotDrops(root.querySelector('[data-material-board]'))
    refs.modes = root.querySelector('[data-modes]')
    refs.dock = root.querySelector('[data-dock]')
    for (const button of Array.from(root.querySelectorAll('[data-modes] [data-mode]'))) button.addEventListener('click', () => setMode(button.getAttribute('data-mode')))
    refs.boardNudge = root.querySelector('[data-board-nudge]')
    refs.boardNudgeValue = root.querySelector('[data-board-nudge-value]')
    for (const button of Array.from(root.querySelectorAll('[data-board-nudge-step]'))) {
      button.addEventListener('click', () => nudgeMotion(Number(button.getAttribute('data-board-nudge-step')) || 0))
    }
    for (const button of Array.from(root.querySelectorAll('[data-board-view-pick]'))) {
      button.addEventListener('click', () => {
        state.boardView = button.getAttribute('data-board-view-pick') === 'effect' ? 'effect' : 'overlay'
        refreshUi()
        drawPreview()
      })
    }
    // 素材拖到画板或资源列表上都算上传
    for (const zone of [refs.resources, refs.previewWrap]) {
      if (!zone) continue
      zone.addEventListener('dragover', (event) => {
        if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        refs.resources?.classList.add('is-dragover')
      })
      zone.addEventListener('dragleave', () => refs.resources?.classList.remove('is-dragover'))
      zone.addEventListener('drop', guard(async (event) => {
        refs.resources?.classList.remove('is-dragover')
        if (!event.dataTransfer?.files?.length) return
        event.preventDefault()
        if (state.isGenerating) return
        // 一个 Spine 工程文件夹拖进资源列表：读出里面的文件
        const folder = droppedFolder(event.dataTransfer), files = Array.from(event.dataTransfer.files)
        await adoptTemplateFiles(folder ? await folder : files)
      }))
    }
    refs.library = root.querySelector('[data-library]')
    refs.libraryBody = root.querySelector('[data-library-body]')
    refs.libraryTitle = root.querySelector('[data-library-title]')
    refs.librarySave = root.querySelector('[data-library-save]')
    refs.librarySaveName = root.querySelector('[data-library-save-name]')
    refs.effectType = root.querySelector('[data-effect-type]')
    refs.frameLabel = root.querySelector('[data-frame-label]')
    refs.timeline = root.querySelector('[data-action="timeline"]')
    refs.generate = root.querySelector('[data-action="generate"]')
    refs.templateInput = root.querySelector('[data-template-input]')
    refs.styleInput = root.querySelector('[data-style-input]')
    refs.templateMeta = root.querySelector('[data-template-meta]')
    refs.supplement = root.querySelector('[data-action="prompt-supplement"]')
    refs.templateZone = root.querySelector('[data-template-zone]')
    refs.templatePreview = root.querySelector('[data-template-preview]')
    refs.templateClearX = document.createElement('button')
    refs.templateClearX.type = 'button'
    refs.templateClearX.textContent = '×'
    refs.templateClearX.title = '清空'
    refs.templateClearX.setAttribute('aria-label', '清空')
    refs.templateClearX.setAttribute('data-template-clear-x', '')
    refs.styleZone = root.querySelector('[data-style-zone]')
    refs.materialCredit = root.querySelector('[data-aifx-material-credit]')
    refs.materialSettlement = root.querySelector('[data-aifx-material-settlement]')
    refs.materialModelHost = root.querySelector('[data-aifx-material-model]')
    refs.materialModelSlot = root.querySelector('[data-aifx-material-model-slot]')
    ensureMaterialPicker()
    refs.templateEmpty = root.querySelector('[data-template-empty]')
    refs.templateDetected = root.querySelector('[data-template-detected]')
    refs.iconRow = root.querySelector('[data-icon-row]')
    refs.iconMotion = root.querySelector('[data-icon-motion]')
    refs.iconMotion?.addEventListener('change', guard(async () => {
      if (!state.icon || state.isGenerating) return
      state.icon.choice = refs.iconMotion.value
      const owner = activeResourceEntry()
      if (owner) owner.choice = state.icon.choice
      await ensureIconTemplate()
      setStatusFromState()
    }))
    refs.playButton = root.querySelector('[data-action="play"]')
    refs.candidates = root.querySelector('[data-candidates]')
    refs.seedLock = root.querySelector('[data-action="lock-seed"]')
    refs.candidateCount = root.querySelector('[data-action="candidates"]')
    refs.candidateCountValue = root.querySelector('[data-candidates-value]')
    renderMaterialBoard()
    syncSectionOpen(root)

    for (const toggle of Array.from(root.querySelectorAll('[data-section-toggle]'))) {
      toggle.addEventListener('click', () => {
        const key = toggle.getAttribute('data-section-toggle') || ''
        if (!key) return
        state.sectionOpen[key] = state.sectionOpen[key] === false
        syncSectionOpen(root)
      })
    }

    // 「返回粒子特效」按钮已取消（特效 = AI 特效，2026-10-16）：有就挂，没有跳过
    root.querySelector('[data-action="close"]')?.addEventListener('click', closeApp)
    const IMAGE_TYPES = /image\//

    root.querySelector('[data-action="pick-template"]')
      .addEventListener('click', () => refs.templateInput?.click())
    root.querySelector('[data-action="pick-style"]')
      .addEventListener('click', () => refs.styleInput?.click())
    refs.templateInput?.addEventListener('change', guard(async () => {
      const files = Array.from(refs.templateInput.files || [])
      refs.templateInput.value = ''
      if (files.length) await adoptTemplateFiles(files)
    }))
    refs.styleInput?.addEventListener('change', guard(async () => {
      const files = Array.from(refs.styleInput.files || [])
      refs.styleInput.value = ''
      if (files.length) await adoptReferences(files)
    }))

    refs.openTemplate.addEventListener('click', guard(() => { openLibrary('template') }))
    refs.openStyle.addEventListener('click', guard(() => { openLibrary('style') }))
    root.querySelector('[data-action="close-library"]')
      .addEventListener('click', guard(() => { closeLibrary() }))
    // Clicking the mask closes it, the way every other modal here behaves.
    refs.library.addEventListener('click', guard((event) => {
      if (event.target !== refs.library) return
      if (refs.librarySave && !refs.librarySave.hidden) closeLibrarySaveDialog()
      else closeLibrary()
    }))
    root.querySelector('[data-action="library-save-cancel"]')
      .addEventListener('click', guard(() => { closeLibrarySaveDialog() }))
    root.querySelector('[data-action="library-save-confirm"]')
      .addEventListener('click', guard(() => confirmLibrarySave()))
    refs.librarySaveName.addEventListener('keydown', guard((event) => {
      if (event.key === 'Enter' || event.key === 'Return' || event.keyCode === 13) {
        event.preventDefault()
        return confirmLibrarySave()
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeLibrarySaveDialog()
      }
      return undefined
    }))
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !isAifxAppOpen() || !refs.library || refs.library.hidden) return
      if (refs.librarySave && !refs.librarySave.hidden) closeLibrarySaveDialog()
      else closeLibrary()
    })
    // Space plays and pauses the timeline whatever has focus. Without this it only "pressed" the
    // last thing clicked: the play button after a click on it, a candidate card after picking one -
    // which picked the card again instead. Typing and the library dialog keep their Space.
    const isSpace = (event) => event.code === 'Space' || event.key === ' ' || event.key === 'Spacebar'
    const typingIn = (node) => node instanceof Element && Boolean(node.closest(
      'textarea, select, [contenteditable=""], [contenteditable="true"], input:not([type]), '
      + 'input[type="text"], input[type="search"], input[type="number"], input[type="email"], input[type="url"]'))
    let spaceTaken = false
    document.addEventListener('keydown', (event) => {
      if (!isSpace(event) || !isAifxAppOpen() || typingIn(event.target)) return
      if (refs.library && !refs.library.hidden) return
      event.preventDefault()
      event.stopPropagation()
      spaceTaken = true
      if (!event.repeat) togglePlayback()
    }, true)
    // A focused button fires its click on keyup; the press above already did the job.
    document.addEventListener('keyup', (event) => {
      if (!spaceTaken || !isSpace(event)) return
      spaceTaken = false
      event.preventDefault()
      event.stopPropagation()
    }, true)
    // Everything above is bound; moving the node keeps its listeners and lets
    // the mask escape the shell's stacking context.
    document.body.appendChild(refs.library)
    root.querySelector('[data-action="clear-template"]')
      .addEventListener('click', guard(() => { clearTemplate() }))
    // The same clear as 清空; stopped here so the zone does not open the picker.
    refs.templateClearX.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      if (!state.isGenerating) clearTemplate()
    })
    root.querySelector('[data-action="generate"]')
      .addEventListener('click', guard(() => runGenerate()))
    refs.playButton?.addEventListener('click', guard(() => togglePlayback()))

    // 只绑风格上传框：底图 / 视频那两种上传框是后来画出来的同一种框，它们的拖入由 wireSlotDrops 统一接（绑在这里会把底图也当成风格加一遍）
    for (const dropzone of Array.from(root.querySelectorAll('[data-style-zone]'))) {
      const wantsClip = dropzone.getAttribute('data-action') === 'pick-template'
      dropzone.removeAttribute('aria-disabled')
      dropzone.addEventListener('dragover', (event) => {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        dropzone.classList.add('is-dragover')
      })
      dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'))
      dropzone.addEventListener('drop', guard(async (event) => {
        dropzone.classList.remove('is-dragover')
        if (wantsClip) {
          await adoptTemplateFiles(event.dataTransfer?.files)
          return
        }
        if (Array.from(event.dataTransfer?.types || []).includes(RESOURCE_DRAG)) return
        if (!firstFileOf(event.dataTransfer?.files, IMAGE_TYPES)) throw new Error('AI 特效：「风格」格要图片')
        await adoptReferences(event.dataTransfer?.files)
      }))
    }

    refs.supplement?.addEventListener('input', () => {
      state.supplement = String(refs.supplement.value || '')
      // Typing here now decides three things - whether 生成 is allowed at all
      // with no style, which denoise the run gets, and what the 材质来源 line
      // says - so the panel has to follow the keystrokes.
      refreshUi()
    })
    refs.seedLock?.addEventListener('click', toggleSeedLock)
    refs.candidateCount?.addEventListener('change', () => {
      state.candidateCount = Number(refs.candidateCount.value) || 1
      refreshUi()
    })
    refs.reach = root.querySelector('[data-action="reach"]')
    refs.reach?.addEventListener('change', guard(async () => {
      state.reach = Number(refs.reach.value) || ICON_BASE_SCALE
      // 图片：垫底的动作按新范围重摆一遍，画板上马上看得到主体变小 / 变大
      if (state.icon && !state.isGenerating) await ensureIconTemplate()
      refreshUi()
      drawPreview()
    }))
    refs.timeline?.addEventListener('input', () => {
      stopPlayback()
      state.playhead = Number(refs.timeline.value) || 0
      refreshUi()
      drawPreview()
    })

    window.addEventListener('resize', drawPreview)
    // 2026-12-14 用户：资源列表里的素材在画板上不显示。画板的像素大小只在窗口改变大小时重算；面板刚打开、左右栏一伸缩，
    // 画板的框变了但像素还是打开那一刻量到的（实测 1×230，什么都看不见）。画板的框一变就重画
    if (typeof ResizeObserver === 'function' && refs.preview) {
      let queued = false
      new ResizeObserver(() => {
        if (queued) return
        queued = true
        requestAnimationFrame(() => { queued = false; drawPreview() })
      }).observe(refs.preview)
    }
  }

  const syncRangeProgress = (input) => {
    if (!(input instanceof HTMLInputElement)) return
    const min = Number(input.min || 0)
    const max = Number(input.max || 100)
    const value = Number(input.value || 0)
    const span = Math.max(1, max - min)
    const pct = clamp(((value - min) / span) * 100, 0, 100)
    input.style.setProperty('--aifx-range-pct', `${pct}%`)
  }

  const syncAllRangeProgress = (root = state.refs.root) => {
    if (!(root instanceof HTMLElement)) return
    for (const input of Array.from(root.querySelectorAll('input[type="range"]'))) {
      syncRangeProgress(input)
    }
  }

  // refreshUi runs on every preview frame. Writing an unchanged value still
  // records a mutation (title, disabled, hidden, text), and each one sends the
  // host's observers into a full pass, so only changed values are written.
  const put = (node, key, value) => { if (node && node[key] !== value) node[key] = value }
  const putAttr = (node, name, value) => { if (node && node.getAttribute(name) !== value) node.setAttribute(name, value) }

  const refreshUi = () => {
    const refs = state.refs
    if (!refs.root) return
    const restyle = RESTYLE()
    const statusText = String(state.status || IDLE_STATUS).trim() || IDLE_STATUS
    const detailText = String(state.detail || '').trim()
    put(refs.previewStatusTitle, 'textContent', statusText)
    put(refs.previewStatusDetail, 'textContent', detailText)
    if (ensureMaterialPicker()) materialPicker.sync()
    const materialCreditLine = materialCreditText()
    put(refs.materialCredit, 'textContent', materialCreditLine)
    put(refs.materialCredit, 'hidden', !materialCreditLine)
    // What the reads actually charged, added up over the pictures.
    const settled = isLocalMaterialModel(materialModelId) ? []
      : state.references.filter((entry) => entry.materialState === 'ready' && entry.materialQuota).map((entry) => entry.materialQuota)
    const charged = settled.reduce((sum, quota) => sum + Number(quota.charged_credits != null ? quota.charged_credits : quota.settled_credits || 0), 0)
    const settledQuota = settled.length ? { charged_credits: formatCredits(charged), balance_after: settled[settled.length - 1].balance_after } : null
    put(refs.materialSettlement, 'textContent', window.NovaFlowFeatureCreditPrices?.settlementText?.(settledQuota) || '')
    if (refs.previewStatus) {
      // Centred only while there is nothing on the canvas to cover.
      putAttr(refs.previewStatus, 'data-placement', state.source ? 'top' : 'center')
      // The overlay is an empty-state and an error surface, not a permanent
      // banner: once there is something on the canvas it gets out of the way.
      const hasPixels = frameCount() > 0
      // ... except a failure: with frames on the canvas an error would otherwise never be seen.
      // 只在画板还空着时用（居中的引导语）；有素材以后进度在生成区、报错走页面通知
      put(refs.previewStatus.style, 'display', hasPixels || state.source ? 'none' : '')
      putAttr(refs.previewStatus, 'data-tone', statusText === '出错了' ? 'warning' : 'idle')
      putAttr(refs.previewStatus, 'title', [statusText, detailText].filter(Boolean).join(' · '))
    }
    put(refs.previewProgress, 'hidden', !state.isGenerating)
    if (refs.previewProgress && refs.previewProgress.parentElement) refs.previewProgress.parentElement.setAttribute('data-busy', state.isGenerating ? '1' : '0')
    const progressText = refs.previewProgress && refs.previewProgress.querySelector('[data-dock-progress-text]')
    if (progressText) put(progressText, 'textContent', [statusText, detailText].filter(Boolean).join(' · '))
    if (refs.previewProgressFill) {
      put(refs.previewProgressFill.style, 'width', (clamp(Number(state.progress) || 0, 0, 1) * 100).toFixed(1) + '%')
    }

    const total = frameCount()
    if (refs.timeline) {
      put(refs.timeline, 'max', String(Math.max(0, total - 1)))
      put(refs.timeline, 'value', String(Math.min(state.playhead, Math.max(0, total - 1))))
      put(refs.timeline, 'disabled', total < 2)
    }
    if (refs.frameLabel) {
      put(refs.frameLabel, 'textContent', total ? `${Math.min(state.playhead + 1, total)} / ${total}` : '0 / 0')
    }
    if (refs.playButton) {
      // Rebuilt only when play / pause flips, not on every frame.
      if (refs.playButton.dataset.aifxPlayIcon !== (state.playing ? 'pause' : 'play')) {
        refs.playButton.dataset.aifxPlayIcon = state.playing ? 'pause' : 'play'
        // The host draws the playback icon from the button's title.
        refs.playButton.title = state.playing ? '暂停' : '播放'
        refs.playButton.setAttribute('aria-label', state.playing ? '暂停' : '播放')
        refs.playButton.innerHTML = state.playing
          ? '<i class="fas fa-pause" aria-hidden="true"></i>'
          : '<i class="fas fa-play" aria-hidden="true"></i>'
      }
      put(refs.playButton, 'disabled', total < 2)
    }
    if (refs.generate) {
      const chosen = materialCount() > 0
        || Boolean(String(state.supplement || '').trim())
      put(refs.generate, 'disabled', state.isGenerating || state.launching || !state.source || !restyle || !chosen || !modeFits())
      put(refs.generate, 'textContent', state.isGenerating ? '生成中…' : state.launching ? '准备中…' : '生成特效')
    }
    if (refs.templateMeta) {
      const saved = state.userTemplates.find(item => item.id === state.userTemplateId)
      const shown = saved ? saved.label : state.source ? state.source.fileName : ''
      const restyle = RESTYLE()
      const notes = []
      if (state.source && restyle) {
        // H3 samples at most 73 frames however long the clip is, so past ~3s
        // the same 73 frames get spread thinner and the result plays choppy.
        // The artist cannot see that coming from the source's own frame rate.
        const timing = restyle.timingFor(state.source.duration)
        const fps = Math.min(60, timing.fps)
        if (fps < 20) notes.push(`结果 ${timing.length} 帧 · ${fps.toFixed(0)}fps，会卡顿，建议裁短`)
        // Generation follows the source's size, but only up to a point. Every
        // size also gets aligned to a multiple of 32, and saying so for a
        // 322x320 clip is noise - only the cap is worth reporting.
        if (Math.max(state.source.width, state.source.height) > restyle.MAX_GENERATION_SIDE) {
          const size = restyle.generationSize(state.source.width, state.source.height)
          notes.push(`生成 ${size.width}×${size.height}`)
        }
      }
      // 素材是一张图时，上传区写的是那张图；内部模板的文件名不用给人看
      put(refs.templateMeta, 'textContent', state.icon
        ? `${state.icon.fileName} · 图标 ${state.icon.w}×${state.icon.h}`
        : state.source
          ? [`${shown} · ${state.source.width}×${state.source.height} · ${state.sourceFrames.length} 帧`]
            .concat(notes).join(' · ')
          : '')
    }
    put(refs.templateEmpty, 'textContent', state.source ? '✓' : '+')
    // Rebuilt only when the file changes: refreshUi runs on every playhead
    // tick and a recreated <video> would restart on each one.
    // 上传区已经不显示（素材在右侧资源列表里），不在看不见的地方放一段循环播放的视频
    syncDropzonePreview(refs.templateZone, refs.templatePreview, null, (entry) => {
      if (state.icon) {
        const picture = document.createElement('img')
        picture.alt = ''
        picture.src = state.icon.objectUrl
        picture.style.objectFit = 'contain'
        return picture
      }
      const video = document.createElement('video')
      video.muted = true
      video.loop = true
      video.playsInline = true
      video.autoplay = true
      video.src = entry.objectUrl
      return video
    })
    // The preview is rebuilt on a new file, which drops the ×; put it back.
    if (refs.templateClearX && refs.templatePreview && refs.templateClearX.parentElement !== refs.templatePreview) {
      refs.templatePreview.appendChild(refs.templateClearX)
    }
    renderResources()
    if (refs.modes) for (const button of Array.from(refs.modes.children)) {
      putAttr(button, 'data-active', button.getAttribute('data-mode') === state.mode ? '1' : '0')
      put(button, 'disabled', state.isGenerating)
    }
    putAttr(refs.dock, 'data-mode', state.mode)
    putAttr(refs.dock, 'data-fits', modeFits() ? '1' : '0')
    put(refs.promptCount, 'textContent', String(state.supplement || '').length + ' / 400')
    const viewingResult = Boolean(state.result && state.resultFrames.length && state.selectedCandidate >= 0)
    // 三个模式都有：看着结果时存结果；手上是一段视频 / 序列帧（不是图）时存它本身
    put(refs.saveResultTemplate, 'hidden', !(viewingResult || (state.source && !state.icon)))
    putAttr(refs.saveResultTemplate, 'title', viewingResult ? '把正在看的这一版特效存进模板库，以后当素材直接取用' : '把这段视频（或序列帧）存进模板库，以后直接取用')
    put(refs.saveResultTemplate, 'disabled', state.isGenerating)
    put(refs.sendResultSkeleton, 'hidden', !(state.result && state.resultFrames.length && state.selectedCandidate >= 0))
    put(refs.sendResultSkeleton, 'disabled', state.isGenerating)
    put(refs.tuneIconMotion, 'disabled', state.isGenerating || !(state.icon && state.icon.pick && state.icon.pick.route === 'lib'))
    if (refs.candidateCount && refs.candidateCount.value !== String(state.candidateCount || 2)) refs.candidateCount.value = String(state.candidateCount || 2)
    // 百分比是相对素材自己的像素说的（和视频版块一样）：自动适配时就是「整幅放进画板」的那个比例
    put(refs.boardZoomValue, 'textContent', Math.round((state.boardFit || 1) * state.boardZoom * 100) + '%')
    putAttr(refs.boardFit, 'data-active', state.boardZoom === 1 ? '1' : '0')
    if (refs.sourceKindRow && refs.sourceKind) {
      put(refs.sourceKindRow, 'hidden', false)
      // 图只能是图，视频只能在「动作视频 / 黑底特效」里改
      for (const option of Array.from(refs.sourceKind.options)) put(option, 'disabled', state.icon ? option.value !== 'icon' : option.value === 'icon')
      put(refs.sourceKind, 'value', !state.source ? '' : state.icon ? 'icon' : state.motion ? 'motion' : 'clip')
      put(refs.sourceKind, 'disabled', state.isGenerating || Boolean(state.icon) || !state.source)
    }
    if (refs.boardView) {
      // 图：特效叠在图上 / 只看特效那一层；黑底特效动画：和原素材并排 / 只看结果
      const canSwitch = state.icon ? Boolean(state.source) : state.resultFrames.length > 0
      // 两个按钮一直在右上角；没有可切换的东西时是灰的
      put(refs.boardView, 'hidden', false)
      for (const button of Array.from(refs.boardView.querySelectorAll('[data-board-view-pick]'))) {
        const view = button.getAttribute('data-board-view-pick')
        if (view === 'overlay') {
          put(button, 'textContent', '对比')
          putAttr(button, 'title', state.icon || state.motion ? '特效叠在素材上看' : '和原来的特效并排看')
        }
        put(button, 'disabled', !canSwitch)
        putAttr(button, 'data-active', view === state.boardView ? '1' : '0')
      }
      // 动作视频：特效层整体前后挪几帧，对上动作；导出的序列帧跟着挪
      const offset = state.motion ? Number(state.motion.offset) || 0 : 0
      put(refs.boardNudge, 'hidden', !(state.motion && state.resultFrames.length))
      put(refs.boardNudgeValue, 'textContent', (offset > 0 ? '延后 ' : offset < 0 ? '提前 ' : '') + Math.abs(offset) + ' 帧')
    }
    // 风格库's pick and the uploaded pictures sit together and are blended; neither gives way.
    renderMaterialBoard()
    syncSupplementMentions()
    put(refs.openStyle, 'disabled', state.isGenerating)
    put(refs.openTemplate, 'disabled', state.isGenerating)
    if (refs.supplement) {
      if (refs.supplement.value !== state.supplement) refs.supplement.value = state.supplement
      put(refs.supplement, 'disabled', state.isGenerating)
    }
    // Detection is not a control any more - the artist uploads and the panel
    // reads the clip - but what it read is still shown, so an odd result has
    // an explanation.
    if (refs.templateDetected) {
      // 一行话说清楚：现在缺什么，或者这次会怎么做；参考图读不出来之类的提醒也并到这一行
      const fits = modeFits()
      const plan = !fits ? modeInfo().need
        : state.mode === 'picture' ? '按描述在图上做特效，出来的是单独一层' + (iconPickLabel() && state.icon.pick && state.icon.pick.route === 'lib' ? '（' + iconPickLabel().replace(/^动作：/, '') + '）' : '')
        : state.mode === 'video' ? '按描述给视频里的动作加特效，出来的是单独一层，原视频不变；可以再加风格'
        : '把这段特效换成描述、参考图或风格库指定的风格' + (state.shapeAuto ? '（已识别：' + state.shapeAuto + (state.lifecycleAuto ? ' · ' + state.lifecycleAuto : '') + '）' : '')
      const extra = String(refs.materialStatus && refs.materialStatus.textContent || '').trim()
      put(refs.templateDetected, 'textContent', plan + (extra ? '　' + extra : ''))
      putAttr(refs.templateDetected, 'title', plan + (extra ? ' ' + extra : ''))
    }
    if (refs.iconRow && refs.iconMotion) {
      put(refs.iconRow, 'hidden', false)
      put(refs.iconMotion, 'disabled', state.isGenerating || !state.icon)
      const FX = window.NovaFlowFxMaker
      // 列表只在效果库加载好以后填一次；每次刷新只对当前值
      if (state.icon && FX && refs.iconMotion.getAttribute('data-filled') !== '1') {
        const groups = new Map()
        for (const effect of FX.effects()) {
          if (effect.retired || effect.needsBase) continue
          if (!groups.has(effect.group)) groups.set(effect.group, [])
          groups.get(effect.group).push(effect)
        }
        const option = (value, text) => { const node = document.createElement('option'); node.value = value; node.textContent = text; return node }
        refs.iconMotion.textContent = ''
        refs.iconMotion.appendChild(option('', '自动（按一句话挑）'))
        refs.iconMotion.appendChild(option(ICON_DRAW, '直接画（不用效果库）'))
        for (const [group, list] of groups) {
          const box = document.createElement('optgroup')
          box.label = group
          for (const effect of list) box.appendChild(option(effect.id, effect.label))
          refs.iconMotion.appendChild(box)
        }
        refs.iconMotion.setAttribute('data-filled', '1')
      }
      // 精调过才有这一项，放在「自动」后面
      const tunedOption = refs.iconMotion.querySelector('option[value="tuned"]')
      const hasTuned = Boolean(state.icon && state.icon.cache && state.icon.cache.tuned)
      if (hasTuned && !tunedOption && refs.iconMotion.options.length) {
        const node = document.createElement('option')
        node.value = 'tuned'
        node.textContent = '精调过的动作'
        refs.iconMotion.insertBefore(node, refs.iconMotion.options[1] || null)
      } else if (!hasTuned && tunedOption) tunedOption.remove()
      if (state.icon && refs.iconMotion.value !== state.icon.choice) refs.iconMotion.value = state.icon.choice
    }
    if (refs.seedLock) {
      const locked = state.lockedSeed != null
      put(refs.seedLock, 'hidden', !state.candidates.length)
      put(refs.seedLock, 'disabled', state.isGenerating)
      if (refs.seedLock.classList.contains('is-on') !== locked) refs.seedLock.classList.toggle('is-on', locked)
      put(refs.seedLock, 'textContent', locked ? '已锁定这版种子 · 点此解锁' : '以这版为准再生成')
    }
    if (refs.candidateCount) {
      put(refs.candidateCount, 'value', String(state.candidateCount))
      put(refs.candidateCountValue, 'textContent', String(state.candidateCount))
      put(refs.candidateCount, 'disabled', state.isGenerating)
    }
    if (refs.effectType && restyle) {
      // The style card above already says where the material comes from, so
      // this line only carries what it cannot: that the picked style has not
      // been render-checked.
      const preset = soloPreset()
      put(refs.effectType, 'textContent', preset && !preset.verified
        ? preset.label + ' 尚未逐条验证，可多出几个候选'
        : '')
    }
    syncAllRangeProgress()
  }

  const isAifxAppOpen = () => !!state.refs.root?.classList.contains('is-open')

  const drawParticlePreviewBackground = (ctx, width, height) => {
    const centerX = width / 2
    const gridTop = height * 0.35
    const gridBottom = height * 1.18
    const baseGradient = ctx.createLinearGradient(0, 0, 0, height)
    baseGradient.addColorStop(0, '#080808')
    baseGradient.addColorStop(0.48, '#0b0b0b')
    baseGradient.addColorStop(1, '#050505')
    ctx.fillStyle = baseGradient
    ctx.fillRect(0, 0, width, height)

    const glow = ctx.createRadialGradient(centerX, height * 0.58, 0, centerX, height * 0.58, Math.max(width, height) * 0.76)
    glow.addColorStop(0, 'rgba(70,70,70,0.10)')
    glow.addColorStop(0.52, 'rgba(24,24,24,0.06)')
    glow.addColorStop(1, 'rgba(0,0,0,0.56)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, width, height)

    ctx.save()
    ctx.lineWidth = 1
    const lineGradient = ctx.createLinearGradient(0, gridTop, 0, gridBottom)
    lineGradient.addColorStop(0, 'rgba(96,96,96,0)')
    lineGradient.addColorStop(0.34, 'rgba(96,96,96,0.12)')
    lineGradient.addColorStop(1, 'rgba(96,96,96,0.30)')
    ctx.strokeStyle = lineGradient
    for (let index = -30; index <= 30; index += 1) {
      const topX = centerX + index * 46
      const bottomX = centerX + index * 185
      ctx.globalAlpha = 0.68
      ctx.beginPath()
      ctx.moveTo(topX, gridTop)
      ctx.lineTo(bottomX, gridBottom)
      ctx.stroke()
    }

    ctx.strokeStyle = 'rgba(96,96,96,0.30)'
    for (let index = 0; index < 36; index += 1) {
      const progress = index / 35
      const y = gridTop + (gridBottom - gridTop) * Math.pow(progress, 1.9)
      ctx.globalAlpha = 0.018 + 0.245 * Math.pow(progress, 1.55)
      ctx.beginPath()
      ctx.moveTo(-width * 0.28, y + 0.5)
      ctx.lineTo(width * 1.28, y + 0.5)
      ctx.stroke()
    }
    ctx.restore()
  }

  // 画板缩放（滚轮 + 自动适配）已按用户意见取消：画面始终整幅放在画板里
  const BOARD_ZOOM = false
  const drawPreview = () => {
    const canvas = state.refs.preview
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const ratio = Math.max(1, window.devicePixelRatio || 1)
    const width = Math.max(1, Math.floor(rect.width * ratio))
    const height = Math.max(1, Math.floor(rect.height * ratio))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, width, height)
    drawParticlePreviewBackground(ctx, width, height)
    {
      // 自动适配下一个素材像素占多少屏幕像素（并排对比时每边只有一半宽）
      const probe = state.sourceFrames[0] || state.resultFrames[0]
      const pw = probe && (probe.naturalWidth || probe.width), ph = probe && (probe.naturalHeight || probe.height)
      const side = state.previewMode === 'compare' && !state.icon && !state.motion && state.boardView !== 'effect' && state.sourceFrames.length && state.resultFrames.length
      const fit = pw && ph ? Math.min((rect.width - 32 - (side ? 16 : 0)) / (side ? 2 : 1) / pw, (rect.height - 32) / ph) : 0
      if (fit !== state.boardFit) {
        state.boardFit = fit
        put(state.refs.boardZoomValue, 'textContent', Math.round((fit || 1) * state.boardZoom * 100) + '%')
      }
    }
    if (state.boardZoom !== 1) {
      ctx.translate(width / 2 + state.boardPanX * ratio, height / 2 + state.boardPanY * ratio)
      ctx.scale(state.boardZoom, state.boardZoom)
      ctx.translate(-width / 2, -height / 2)
    }

    drawBoard(ctx, width, height, ratio, state)
  }

  const drawBoard = (ctx, width, height, ratio, state, sourceOnly = false) => {
    const pickFrame = (frames) => {
      if (!frames.length) return null
      // The two sequences can differ in length (the source is sampled for
      // preview, the result comes back at its own frame count), so scrub by
      // normalised position rather than by index.
      const total = Math.max(1, frameCount())
      const ratioAlong = total > 1 ? state.playhead / (total - 1) : 0
      return frames[Math.min(frames.length - 1, Math.round(ratioAlong * (frames.length - 1)))]
    }

    const blit = (frame, x, y, boxWidth, boxHeight) => {
      if (!frame) return
      const frameWidth = frame.naturalWidth || frame.width
      const frameHeight = frame.naturalHeight || frame.height
      if (!frameWidth || !frameHeight) return
      const scale = Math.min(boxWidth / frameWidth, boxHeight / frameHeight)
      const drawWidth = frameWidth * scale
      const drawHeight = frameHeight * scale
      ctx.drawImage(frame, x + (boxWidth - drawWidth) / 2, y + (boxHeight - drawHeight) / 2,
        drawWidth, drawHeight)
    }

    const caption = (text, x, y, boxWidth) => {
      ctx.fillStyle = 'rgba(230, 230, 230, 0.72)'
      ctx.font = (12 * ratio) + 'px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(text, x + boxWidth / 2, y + 18 * ratio)
    }

    const inset = 16 * ratio
    const boxWidth = width - inset * 2
    const boxHeight = height - inset * 2

    // 素材是一张图时不并排对比内部模板：直接看特效叠在图标上的样子
    // 动作视频：结果是只含特效的一层，叠回原视频看对不对得上（挪过的帧数在这里生效）
    if (state.motion && state.resultFrames.length) {
      const total = Math.max(1, frameCount())
      const along = total > 1 ? state.playhead / (total - 1) : 0
      const at = Math.round(along * (state.resultFrames.length - 1)) - (Number(state.motion.offset) || 0)
      const layer = at >= 0 && at < state.resultFrames.length ? state.resultFrames[at] : null
      const made = state.candidates[state.selectedCandidate]
      const stage = state.resultFrames[0]
      const stageWidth = stage && (stage.naturalWidth || stage.width), stageHeight = stage && (stage.naturalHeight || stage.height)
      if (made && made.place && stageWidth && stageHeight) {
        // 特效有自己的画面（主体只占三成，四周留给特效）。画板只取「原片 + 特效实际铺到的地方」这一块来铺满：
        // 2026-12-03 整张大画面缩进画板时，1024 的原片只剩一百九十来像素
        const view = motionView(made, state.resultFrames)
        const viewWidth = view.w * stageWidth, viewHeight = view.h * stageHeight
        const fit = Math.min(boxWidth / viewWidth, boxHeight / viewHeight)
        const drawWidth = stageWidth * fit, drawHeight = stageHeight * fit
        const left = inset + (boxWidth - viewWidth * fit) / 2 - view.x * drawWidth
        const top = inset + (boxHeight - viewHeight * fit) / 2 - view.y * drawHeight
        const lay = (frame) => { if (frame) ctx.drawImage(frame, left, top, drawWidth, drawHeight) }
        ctx.save()
        ctx.beginPath()
        ctx.rect(inset, inset, boxWidth, boxHeight)
        ctx.clip()
        const under = pickFrame(state.sourceFrames)
        if (state.boardView !== 'effect' && under) {
          ctx.save()
          ctx.beginPath()
          ctx.rect(left, top, drawWidth, drawHeight)
          ctx.clip()
          ctx.drawImage(under, left + made.place.x * drawWidth, top + made.place.y * drawHeight, made.place.w * drawWidth, made.place.h * drawHeight)
          ctx.restore()
        }
        if (sourceOnly) { ctx.restore(); return }
        // 实心的（正常混合）按遮盖抠好直接盖上去，和交出去的一样；光是相加
        const solidLayer = made.blend === 'normal' && state.boardView !== 'effect' && layer ? keySolidFrame(layer) : null
        ctx.save()
        if (!solidLayer) ctx.globalCompositeOperation = 'lighter'
        lay(solidLayer || layer)
        ctx.restore()
        // 软件抠的主体盖回特效上面（边是按这一帧抠的），再叠上画在主体身前的那层
        const within = at >= 0 && at < state.resultFrames.length
        if (made.cutout && within && state.boardView !== 'effect') lay(made.cutout[at])
        const keyedTop = made.frontKeyed && within && state.boardView !== 'effect' ? made.frontKeyed[at] : null
        const top2 = !keyedTop && made.front && !made.frontKeyed && within ? made.front[at] : null
        lay(keyedTop)
        if (top2) {
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          lay(top2)
          ctx.restore()
        }
        ctx.restore()
        return
      }
      if (state.boardView !== 'effect') blit(pickFrame(state.sourceFrames), inset, inset, boxWidth, boxHeight)
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      blit(layer, inset, inset, boxWidth, boxHeight)
      ctx.restore()
      return
    }
    if (state.previewMode === 'compare' && !state.icon && state.boardView !== 'effect' && state.sourceFrames.length && state.resultFrames.length) {
      const half = (boxWidth - inset) / 2
      blit(pickFrame(state.sourceFrames), inset, inset, half, boxHeight)
      blit(pickFrame(state.resultFrames), inset + half + inset, inset, half, boxHeight)
      caption('原素材', inset, inset, half)
      caption('生成结果', inset + half + inset, inset, half)
      return
    }

    const frames = state.previewMode === 'template'
      ? state.sourceFrames
      : (state.resultFrames.length ? state.resultFrames : state.sourceFrames)
    // 素材是一张图：把图标垫在下面、特效按相加叠上去，看得出特效落在图标的哪里（导出的仍然只有特效那一层）
    const shown = state.previewMode !== 'template' && state.resultFrames.length ? state.candidates[state.selectedCandidate] : null
    const place = (shown && shown.place) || iconPlacement()
    const sample = pickFrame(frames)
    if (place && state.icon && state.icon.image && sample && state.boardView !== 'effect') {
      const frameWidth = sample.naturalWidth || sample.width, frameHeight = sample.naturalHeight || sample.height
      if (frameWidth && frameHeight) {
        const scale = Math.min(boxWidth / frameWidth, boxHeight / frameHeight)
        const drawWidth = frameWidth * scale, drawHeight = frameHeight * scale
        const left = inset + (boxWidth - drawWidth) / 2, top = inset + (boxHeight - drawHeight) / 2
        if (sourceOnly) {
          ctx.drawImage(state.icon.cut || state.icon.image, left + place.x * drawWidth, top + place.y * drawHeight, place.w * drawWidth, place.h * drawHeight)
          return
        }
        // 摆明在图下面的特效：先画特效，再把图盖在上面（特效是完整的一层，没有挖空）
        // 实心的（正常混合）按遮盖抠好直接盖，和交出去的一样；光是相加
        const sampleSolid = shown && shown.blend === 'normal' ? keySolidFrame(sample) : null
        if (shown && shown.under) {
          ctx.save()
          if (!sampleSolid) ctx.globalCompositeOperation = 'lighter'
          blit(sampleSolid || sample, inset, inset, boxWidth, boxHeight)
          ctx.restore()
          ctx.drawImage(state.icon.cut || state.icon.image, left + place.x * drawWidth, top + place.y * drawHeight, place.w * drawWidth, place.h * drawHeight)
          return
        }
        ctx.drawImage(state.icon.cut || state.icon.image, left + place.x * drawWidth, top + place.y * drawHeight, place.w * drawWidth, place.h * drawHeight)
        ctx.save()
        if (!sampleSolid) ctx.globalCompositeOperation = 'lighter'
        blit(sampleSolid || sample, inset, inset, boxWidth, boxHeight)
        ctx.restore()
        // 模型直接生成的：抠成透明的特效再盖一遍，盖住图的地方就真的盖住
        const keyedAt = shown && shown.frontKeyed ? shown.frontKeyed[frames.indexOf(sample)] : null
        if (keyedAt) blit(keyedAt, inset, inset, boxWidth, boxHeight)
        // 图里那层：正常混合盖在图上
        const innerAt = shown && shown.inner ? shown.inner[frames.indexOf(sample)] : null
        if (innerAt) {
          ctx.save()
          if (shown.innerBlend === 'additive') ctx.globalCompositeOperation = 'lighter'
          blit(innerAt, inset, inset, boxWidth, boxHeight)
          ctx.restore()
        }
        return
      }
    }
    blit(sample, inset, inset, boxWidth, boxHeight)
    // 只看特效时：图里那层也叠上，看到的是完整的两层
    const innerOnly = shown && shown.inner ? shown.inner[frames.indexOf(sample)] : null
    if (innerOnly) {
      ctx.save()
      if (shown.innerBlend === 'additive') ctx.globalCompositeOperation = 'lighter'
      blit(innerOnly, inset, inset, boxWidth, boxHeight)
      ctx.restore()
    }
  }

  // A read-only offscreen render, using the same placement, offset and
  // foreground layers as the visible board. Never scrub or switch the board.
  const agentCompositeSource = () => {
    const frames = state.resultFrames, candidate = state.candidates[state.selectedCandidate]
    const motion = state.motion, icon = state.icon, source = state.sourceFrames
    const under = icon?.cut || icon?.image, place = candidate?.place || (!motion && iconPlacement())
    if (!isAifxAppOpen() || !candidate || frames.length < 2 || state.previewMode === 'template' ||
      !place || (motion ? !source.length : !under)) return null
    const offset = motion?.offset, origin = JSON.stringify(place), view = JSON.stringify(candidate.view)
    const resource = state.activeResource
    const current = () => isAifxAppOpen() && !state.isGenerating && state.previewMode !== 'template' &&
      candidate === state.candidates[state.selectedCandidate] && state.resultFrames === frames &&
      state.activeResource === resource && JSON.stringify(candidate.view) === view &&
      state.sourceFrames === source && state.motion === motion && motion?.offset === offset &&
      state.icon === icon && (icon?.cut || icon?.image) === under &&
      JSON.stringify(candidate.place || (!motion && iconPlacement())) === origin
    return {
      name: '当前特效候选 ' + (state.selectedCandidate + 1) + (motion ? ' 与原视频的合成预览' : ' 与原图的合成预览'),
      current, unchanged: current, composite: true,
      timing: motion ? { kind: 'effect', frames: frames.length, offset: Number(offset) || 0 } : null,
      open() {
        if (!current()) return null
        const canvas = document.createElement('canvas'), frame = frames[0]
        const w = frame.naturalWidth || frame.width, h = frame.naturalHeight || frame.height
        if (!w || !h) return null
        const fit = 448 / Math.max(w, h)
        canvas.width = Math.max(1, Math.round(w * fit))
        canvas.height = Math.max(1, Math.round(h * fit))
        const g = canvas.getContext('2d')
        const render = (i, sourceOnly) => {
          g.fillStyle = '#16181c'; g.fillRect(0, 0, canvas.width, canvas.height)
          drawBoard(g, canvas.width, canvas.height, 0, { ...state, playhead: i, boardView: 'overlay' }, sourceOnly)
          return canvas
        }
        // Both views share the same canvas and framing. The sampler reads
        // the flattened composite before requesting the original frame.
        return { width: canvas.width, height: canvas.height, count: frames.length,
          frame: i => render(i, false), original: i => render(i, true) }
      }
    }
  }

  // Local corrections are a separate candidate. Only a single additive
  // layer can be safely encoded without flattening subject or depth masks.
  const singleAdditiveLayer = candidate => candidate?.blend === 'additive' && !candidate.lifted &&
    !candidate.front && !candidate.frontKeyed && !candidate.inner && !candidate.cutout && !candidate.looped
  const effectDynamics = () => {
    const candidate = state.candidates[state.selectedCandidate], frames = state.resultFrames
    if (!isAifxAppOpen() || !candidate || state.isGenerating || state.previewMode === 'template' ||
        state.spineProject || !state.result || candidate.frames !== frames || frames.length < 3 ||
        !singleAdditiveLayer(candidate) || typeof window.VideoEncoder !== 'function') return null
    const width = frames[0]?.naturalWidth || frames[0]?.width
    const height = frames[0]?.naturalHeight || frames[0]?.height
    if (!width || !height || width % 2 || height % 2 || frames.some(f =>
      (f?.naturalWidth || f?.width) !== width || (f?.naturalHeight || f?.height) !== height)) return null
    return { width, height, count: frames.length, fps: MODEL_FPS }
  }

  // Seed from bright edges in the selected frame. Keep trajectories fixed
  // throughout the exposure, including on a repeat export of the same edit.
  const impactEmitter = (source, width, height, strength) => {
    const field = document.createElement('canvas')
    const unit = Math.min(width, height), scale = Math.min(1, 192 / Math.max(width, height))
    const w = field.width = Math.max(1, Math.round(width * scale))
    const h = field.height = Math.max(1, Math.round(height * scale))
    const ctx = field.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(source, 0, 0, w, h)
    const pixels = ctx.getImageData(0, 0, w, h).data
    const heat = new Uint8Array(w * h)
    let peak = 0, red = 0, green = 0, blue = 0
    for (let i = 0; i < heat.length; i++) {
      const p = i * 4, a = pixels[p + 3] / 255
      const r = pixels[p] * a, g = pixels[p + 1] * a, b = pixels[p + 2] * a
      heat[i] = (54 * r + 183 * g + 19 * b) / 256
      peak = Math.max(peak, heat[i])
      // Prefer the unsaturated fringe for colour, rather than the white core.
      if (heat[i] > 35 && heat[i] < 190) { red += r; green += g; blue += b }
    }
    const edges = []
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const n = y * w + x
      if (heat[n] < Math.max(40, 0.38 * peak)) continue
      const dx = heat[n - 2] - heat[n + 2], dy = heat[n - 2 * w] - heat[n + 2 * w]
      if (dx * dx + dy * dy > 1200) edges.push({ x: (x + .5) * width / w, y: (y + .5) * height / h, normal: Math.atan2(dy, dx) })
    }
    if (edges.length < 4) throw new Error('该帧缺少可辨认的发光边缘，未添加粒子')
    const high = Math.max(red, green, blue)
    const tint = high ? [red, green, blue].map(v => Math.round(255 * (v / high) ** 1.4)) : [255, 255, 255]
    const colour = white => 'rgb(' + tint.map(c => Math.round(c + (255 - c) * white)).join(',') + ')'
    let seed = 0x76a1bc9 ^ edges.length
    const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296)
    const motes = []
    for (let i = 0; i < Math.round(145 * strength); i++) {
      const edge = edges[Math.floor(random() * edges.length)]
      const angle = edge.normal + (random() - .5) * 1.9
      const speed = unit * (.015 + .105 * random() ** 2)
      const big = i % 6 === 0
      motes.push({
        x: edge.x, y: edge.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        start: random() * 2.8 - 2.15, drag: .13 + .21 * random(), gravity: unit * (.0007 + .0016 * random()),
        life: 6 + 5 * random(), size: unit * (big ? .005 : .0016) * (.7 + random()),
        streak: big ? 1.8 : .55 + random(), light: .55 + random() * .45
      })
    }
    const sparks = document.createElement('canvas')
    sparks.width = w
    sparks.height = h
    const s = sparks.getContext('2d')
    s.scale(w / width, h / height)
    const hot = colour(.68), mild = colour(.1), rim = colour(0)
    const travel = (t, drag) => -Math.expm1(-drag * t) / drag
    return (g, image, age) => {
      if (age < 0 || age > 11) return
      // A brief bloom follows the current flame, while the detached sparks
      // keep their initial velocity. Exposure is a tapered motion trail.
      s.clearRect(0, 0, width, height)
      s.globalCompositeOperation = 'lighter'
      for (const m of motes) {
        const t = age - m.start
        if (t <= 0 || t >= m.life) continue
        const back = Math.max(0, t - m.streak), d = travel(t, m.drag), d0 = travel(back, m.drag)
        const x = m.x + m.vx * d, y = m.y + m.vy * d + m.gravity * t * t
        const dx = m.vx * (d - d0), dy = m.vy * (d - d0) + m.gravity * (t * t - back * back)
        const size = Math.max(.6 * unit / 240, m.size * (1 - .65 * t / m.life))
        const length = Math.max(size * 2, Math.hypot(dx, dy))
        const margin = Math.min(x, y, width - x, height - y)
        if (margin <= 0) continue
        s.save()
        s.translate(x, y)
        s.rotate(Math.atan2(dy, dx))
        s.globalAlpha = m.light * Math.min(1, margin / (unit * .055), t * 2, (m.life - t) * .38)
        s.fillStyle = t < 3 ? mild : rim
        s.beginPath()
        s.moveTo(-length, 0); s.lineTo(-size, -size); s.lineTo(size, 0); s.lineTo(-size, size)
        s.closePath(); s.fill()
        s.fillStyle = hot
        s.fillRect(-length * .4, -size * .38, length * .42, size * .76)
        s.restore()
      }
      g.save()
      g.globalCompositeOperation = 'lighter'
      const glow = (canvas, blur, alpha) => {
        g.globalAlpha = Math.min(1, alpha)
        g.filter = 'blur(' + Math.max(.5, unit * blur) + 'px)'
        g.drawImage(canvas, 0, 0, width, height)
      }
      if (age < 9) {
        // Screen retains detail in the brightest cores, unlike a straight sum.
        g.globalCompositeOperation = 'screen'
        const flash = strength * Math.exp(-age * .38)
        glow(image, .068, flash * 1.12)
        glow(image, .012, flash * .52)
      }
      g.globalCompositeOperation = 'lighter'
      glow(sparks, .012, .9)
      g.filter = 'none'
      g.globalAlpha = 1
      g.drawImage(sparks, 0, 0, width, height)
      g.restore()
    }
  }

  // A coherent threshold field breaks the tail into small fading islands.
  // The timeline stays intact and every frame after extinction is empty.
  const tailMask = (width, height) => {
    const field = new Float32Array(width * height)
    const hash = n => {
      n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
      n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
      return ((n ^ (n >>> 16)) >>> 0) / 4294967296
    }
    const noise = (x, y) => {
      const i = Math.floor(x), j = Math.floor(y), key = i + j * 4093
      const u = x - i, v = y - j
      return (hash(key) * (1 - u) + hash(key + 1) * u) * (1 - v) +
        (hash(key + 4093) * (1 - u) + hash(key + 4094) * u) * v
    }
    const pitch = 24 / Math.min(width, height)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const u = x * pitch, v = y * pitch
      field[y * width + x] = .51 * noise(u, v) + .22 * noise(u * 4, v * 4)
    }
    return field
  }

  const effectGain = (i, count, { mode, frame, percent, radius }) => {
    if (mode === 'quench') return -Math.min(1, Math.max(0, (i - frame) / radius))
    const strength = percent / 100
    if (mode === 'burst') {
      const t = i - frame
      if (t < -5 || t >= 0) return 0
      return -strength * [.13, .29, .53, .72, .43][t + 5]
    }
    if (mode === 'tail') {
      const t = Math.max(0, (i - frame) / (count - 1 - frame))
      return -strength * t * t * (3 - 2 * t)
    }
    if (mode === 'accent') {
      // Ease into a short dip before the peak. Each join has zero slope.
      const t = (i - frame) / radius
      if (t <= -2 || t >= 1) return 0
      const wave = Math.cos(Math.PI * t)
      return strength * (t < -1 ? (wave - 1) / 2 : t > 0 ? (1 + wave) / 2 : wave)
    }
    const distance = Math.abs(i - frame)
    return distance > radius ? 0 : strength * (1 + Math.cos(Math.PI * distance / (radius + 1))) / 2
  }

  // On demand only. Compare the actual two layers over black before MP4
  // compression. Shared frames outside an edit cost no canvas readback.
  const agentShowEffectChange = pair => {
    const after = pair?.open?.(), before = pair?.previous?.open?.()
    if (!before || !after || before.count !== after.count || !pair.current() || !effectDynamics()) return null
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 128 / Math.max(after.width, after.height))
    const w = canvas.width = Math.max(1, Math.round(after.width * scale))
    const h = canvas.height = Math.max(1, Math.round(after.height * scale))
    const g = canvas.getContext('2d', { willReadFrequently: true })
    const pixels = layer => {
      g.fillStyle = '#000'
      g.fillRect(0, 0, w, h)
      g.drawImage(layer, 0, 0, w, h)
      return g.getImageData(0, 0, w, h).data
    }
    const at = state.playhead, offset = Number(state.motion?.offset) || 0
    let best = -1, maximum = 0, here = false
    for (let i = 0; i < after.count; i++) {
      const j = i + offset
      if (j < 0 || j >= frameCount()) continue
      const a = before.frame(i), b = after.frame(i)
      if (a === b) continue
      const left = pixels(a), right = pixels(b)
      let score = 0
      for (let p = 0; p < left.length; p += 4) {
        const delta = Math.max(Math.abs(left[p] - right[p]), Math.abs(left[p+1] - right[p+1]), Math.abs(left[p+2] - right[p+2]))
        score += delta * delta
      }
      if (score > maximum) { best = j; maximum = score }
      if (j === at) here = score > 0
    }
    if (!pair.current()) return null
    if (best >= 0) {
      stopPlayback()
      state.playhead = best
      refreshUi()
      drawPreview()
    }
    // A small RMS change is a cue to be conservative, never a quality grade.
    return { at: at + 1, here, best: best + 1, subtle: maximum < 25 * w * h }
  }

  const agentShapeEffect = async (edit, valid) => {
    const spec = effectDynamics()
    if (!spec || typeof valid !== 'function') throw new Error('请选中单层、非循环的叠加特效结果')
    const { width, height, count, fps } = spec
    const { mode, frame, percent, radius, zone } = edit
    const tail = mode === 'tail', accent = mode === 'accent'
    const burst = mode === 'burst', quench = mode === 'quench'
    if (zone != null && (tail || burst || quench || !Number.isSafeInteger(zone) || zone < 1 || zone > 9)) throw new Error('请选择有效的画面区域')
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= count || !quench && !Number.isSafeInteger(percent) ||
        (burst ? frame < 5 || frame + 11 >= count || percent < 40 || percent > 100 || radius != null :
        quench ? percent != null || !Number.isSafeInteger(radius) || radius < 3 || radius > 12 || frame + radius >= count :
        tail ? frame >= count - 1 || percent < 10 || percent > 85 :
        accent ? !Number.isSafeInteger(radius) || radius < 2 || radius > 5 || percent < 10 || percent > 40 ||
          frame < 2 * radius || frame + radius >= count :
          mode !== 'pulse' || !Number.isSafeInteger(radius) || radius < 1 || radius > 6 ||
          Math.abs(percent) < 5 || Math.abs(percent) > 45)) throw new Error('特效调整参数超出当前序列范围')
    const list = state.candidates, original = list[state.selectedCandidate], frames = original.frames
    const resource = state.activeResource, source = state.source, motion = state.motion, offset = motion?.offset
    const view = JSON.stringify([original.place, original.view])
    const check = () => {
      if (!valid() || state.activeResource !== resource || state.source !== source || state.motion !== motion ||
          motion?.offset !== offset || !isAifxAppOpen() || state.isGenerating || state.spineProject ||
          state.previewMode === 'template' || state.candidates !== list || list[state.selectedCandidate] !== original ||
          state.resultFrames !== frames || JSON.stringify([original.place, original.view]) !== view ||
          !singleAdditiveLayer(original)) throw new Error('当前素材、工程或候选已变化')
    }
    check()
    if (!window.NovaFlowFxMp4) await loadTemplateMaker()
    check()
    const encoder = window.NovaFlowFxMp4
    if (!encoder || !await encoder.supported(width, height, fps)) throw new Error('浏览器无法编码此尺寸的视频，原候选未动')
    const output = frames.slice()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const g = canvas.getContext('2d', { willReadFrequently: true })
    // The nine positions are in result-layer coordinates. A soft elliptical
    // mask covers the centre of one cell, fading to zero one cell away.
    const mask = zone ? new Float32Array(width * height) : null
    if (mask) {
      const x0 = (zone - 1) % 3 + 0.5, y0 = Math.floor((zone - 1) / 3) + 0.5
      for (let y = 0; y < height; y++) {
        const dy = (y + 0.5) * 3 / height - y0
        for (let x = 0; x < width; x++) {
          const dx = (x + 0.5) * 3 / width - x0
          const t = Math.min(1, Math.max(0, (Math.sqrt(dx * dx + dy * dy) - 0.45) / 0.55))
          mask[y * width + x] = 1 - t * t * (3 - 2 * t)
        }
      }
    }
    const emit = burst && impactEmitter(frames[frame], width, height, percent / 100)
    const erosion = quench && tailMask(width, height)
    let changed = 0
    const bytes = await encoder.encode({ width, height, count, fps, frameAt: async i => {
      check()
      g.clearRect(0, 0, width, height)
      g.drawImage(frames[i], 0, 0)
      const age = i - frame, emitting = emit && age >= 0 && age <= 11
      if (emitting) emit(g, frames[i], age)
      const image = g.getImageData(0, 0, width, height), pixels = image.data
      const amount = effectGain(i, count, edit)
      if (amount || emitting) {
        let touched = emitting
        if (amount) for (let p = 0; p < pixels.length; p += 4) {
          let gain = mask ? amount * mask[p / 4] : amount
          if (erosion) {
            const core = Math.max(pixels[p], pixels[p + 1], pixels[p + 2]) / 255
            const cut = (erosion[p / 4] + core * .27 + amount * 1.22) / .22
            gain = Math.min(0, Math.max(-1, cut))
          }
          if (!gain || !pixels[p + 3]) continue
          for (let j = p; j < p + 3; j++) {
            const c = pixels[j]
            // Roll off toward white so a boost doesn't clip the inner core.
            const value = Math.round(c * (1 + gain * (gain > 0 ? 1 - c / 255 : 1)))
            if (value !== c) { pixels[j] = value; touched = true }
          }
        }
        if (touched) {
          const copy = document.createElement('canvas')
          copy.width = width
          copy.height = height
          copy.getContext('2d').putImageData(image, 0, 0)
          output[i] = copy
          changed++
        }
      }
      // The MP4 is the additive layer over black. Preserve original alpha in
      // the separate sequence, including reused canvases outside the edit.
      for (let p = 3; p < pixels.length; p += 4) if (pixels[p] !== 255) {
        const a = pixels[p] / 255
        pixels[p - 3] *= a; pixels[p - 2] *= a; pixels[p - 1] *= a
      }
      return pixels
    } })
    if (!changed) throw new Error('指定时段没有可见变化，未创建重复副本')
    check()
    const video = 'data:video/mp4;base64,' + await blobToBase64(new Blob([bytes], { type: 'video/mp4' }))
    check()
    const label = burst ? '蓄力与火花迸发' : quench ? '余焰消散' : tail ? '收尾衰减' : accent ? '蓄力与爆发' : percent > 0 ? '局部增强' : '局部减弱'
    const result = { frames: output, videos: [video] }
    const candidate = { seed: original.seed, recipe: original.recipe, place: original.place, view: original.view,
      deliver: original.deliver, under: original.under, blend: original.blend, cut: original.cut, glowEdge: original.glowEdge,
      edgeFaded: original.edgeFaded, localEdit: label, result, frames: output }
    stopPlayback()
    const family = revisionFamilies.get(original) || {}
    revisionFamilies.set(original, family)
    revisionFamilies.set(candidate, family)
    list.push(candidate)
    state.selectedCandidate = list.length - 1
    state.result = result
    state.resultFrames = output
    if (burst || quench) {
      const focus = frame + (burst ? 2 : Math.ceil(radius * .6))
      state.playhead = clamp(focus + (Number(offset) || 0), 0, count - 1)
    }
    stashResults()
    resourcesKey = ''
    syncPreviewMode()
    renderCandidates()
    refreshUi()
    drawPreview()
    return { index: list.length, count, changed, fps, label }
  }

  const agentShiftEffect = (step) => {
    const frames = state.resultFrames
    if (!isAifxAppOpen() || !state.motion || state.isGenerating || state.previewMode === 'template' ||
      !state.candidates[state.selectedCandidate] || !frames.length) throw new Error('请先选中视频加特效的结果')
    const from = Number(state.motion.offset) || 0
    if (!Number.isSafeInteger(step) || Math.abs(from + step) > 30 || Math.abs(from + step) >= frames.length)
      throw new Error('偏移会超出时间轴，请减小帧数')
    nudgeMotion(step)
    return { from, to: state.motion.offset, count: frames.length }
  }

  // --- export ------------------------------------------------------------------
  // The brand runtime owns the 导出 dialog. Opened over this panel it locks the
  // modal to the "aifx" context and hands the confirmed mode, name and format
  // here (dispatchExport), and it reads getState() first to know whether there
  // is anything to export. The files go through the same main-process IPCs the
  // video board uses, so a result exports exactly like a video dropped on that
  // board: the result mp4's own bytes go to ffmpeg as-is (sourceConvert) for
  // mp4 / webm / gif at the source frame rate, and 序列帧 writes the keyed RGBA
  // PNGs the panel already produces for its own preview.
  const exportApi = () => {
    const api = window.electronAPI
    if (!api || typeof api.writeBinaryFile !== 'function') {
      throw new Error('AI 特效：导出仅支持桌面版')
    }
    return api
  }

  const joinPath = (dir, name) => {
    const base = String(dir || '')
    if (/[\\/]$/.test(base)) return base + name
    return base + (base.includes('\\') ? '\\' : '/') + name
  }

  const resultVideoUrl = () => {
    const videos = state.result && Array.isArray(state.result.videos) ? state.result.videos : []
    return videos.length ? String(videos[0]) : ''
  }

  const resultVideoBytes = async () => {
    const url = resultVideoUrl()
    if (!url) throw new Error('AI 特效：这个结果没有视频文件')
    const response = await fetch(url)
    if (!response.ok) throw new Error('AI 特效：读取结果视频失败 (' + response.status + ')')
    return new Uint8Array(await response.arrayBuffer())
  }

  const pngBytes = (canvas) => new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('AI 特效：PNG 编码失败'))
        return
      }
      blob.arrayBuffer().then(buffer => resolve(new Uint8Array(buffer)), reject)
    }, 'image/png')
  })

  const exportBaseName = (options) => {
    const name = String(options && options.name || '').trim()
    return name || 'foart_aifx'
  }

  // 画板上的原素材文件（没有生成结果时导出它）
  const sourceVideoBytes = async () => {
    const blob = state.source && state.source.blob
    if (!(blob instanceof Blob)) throw new Error('AI 特效：这份素材没有视频文件，请用序列帧导出')
    return new Uint8Array(await blob.arrayBuffer())
  }

  const exportResultVideo = async (options = {}, fromSource = false) => {
    const api = exportApi()
    for (const method of ['exportPickSaveFile', 'exportCreateTempDir', 'exportEncodeVideoToVideo', 'exportCleanupDir']) {
      if (typeof api[method] !== 'function') throw new Error('AI 特效：导出仅支持桌面版')
    }
    const format = options.format === 'webm' || options.format === 'gif' ? options.format : 'mp4'
    const pick = await api.exportPickSaveFile({ baseName: exportBaseName(options), format })
    if (pick && pick.canceled) return { canceled: true }
    if (!pick || !pick.filePath) throw new Error('AI 特效：没有选择保存位置')
    const scale = Number(options.scalePct)
    const scalePct = Number.isFinite(scale) && scale > 0 ? Math.max(10, Math.min(200, Math.round(scale))) : 100
    setStatus('导出中', fromSource ? '正在读取素材视频…' : '正在读取结果视频…')
    const bytes = fromSource ? await sourceVideoBytes() : await resultVideoBytes()
    let dir = ''
    try {
      const temp = await api.exportCreateTempDir({ prefix: 'novaflow_aifx_vid_' })
      if (!temp || temp.ok === false || !temp.dir) {
        throw new Error(String((temp && temp.error) || 'AI 特效：创建临时目录失败'))
      }
      dir = String(temp.dir)
      const written = await api.writeBinaryFile({ dir, fileName: 'aifx_result.mp4', bytes })
      if (written && written.ok === false) throw new Error(String(written.error || 'AI 特效：写入临时文件失败'))
      setStatus('导出中', '正在转换为 ' + format.toUpperCase() + '…')
      const encoded = await api.exportEncodeVideoToVideo({
        inPath: joinPath(dir, 'aifx_result.mp4'),
        outPath: String(pick.filePath),
        format,
        fps: 24,
        scalePct,
        // The source's own bytes, its own frame rate: this is the video board's
        // format-conversion branch, not a re-render.
        sourceConvert: true,
        keepAlpha: false,
        novaflowTrace: { tool: 'aifx', source: 'export-aifx', kind: 'aifx-result-video-convert' },
      })
      if (encoded && encoded.ok === false) throw new Error(String(encoded.error || 'AI 特效：导出失败'))
    } finally {
      if (dir) {
        try { await api.exportCleanupDir({ dir }) } catch (_) {}
      }
    }
    setStatus('完成', '已导出 ' + format.toUpperCase() + '：' + String(pick.filePath))
    return { canceled: false, filePath: String(pick.filePath), format }
  }

  /** 一组同尺寸的透明帧：所有帧共用的内容框（留 2 像素边）+ 去掉结尾的空帧。全空或已经贴边就原样返回 null。 */
  /** 交付时的大小：生成时为了完整把角色和特效都收小了，这里按倍数放大回去（长边不超过 2048）。 */
  const deliverScale = () => {
    const candidate = state.candidates[state.selectedCandidate]
    return candidate && candidate.deliver > 1.02 ? candidate.deliver : 1
  }
  const scaleSheets = (canvases, factor) => {
    if (!(factor > 1.02) || !canvases.length) return { frames: canvases, factor: 1 }
    const k = Math.min(factor, 2048 / Math.max(canvases[0].width, canvases[0].height))
    if (!(k > 1.02)) return { frames: canvases, factor: 1 }
    const frames = canvases.map((canvas) => {
      const big = document.createElement('canvas')
      big.width = Math.round(canvas.width * k)
      big.height = Math.round(canvas.height * k)
      const context = big.getContext('2d')
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'
      context.drawImage(canvas, 0, 0, big.width, big.height)
      return big
    })
    return { frames, factor: k }
  }

  /**
   * 「身前」那层的序列：和主序列（身后那层）裁同一个框、放大同样的倍数、帧数一样，两层在游戏里叠起来位置才对得上。
   * 没有身前层时返回 null。
   */
  const frontSheets = async (trim, count, { shift, client, say }) => {
    const candidate = state.candidates[state.selectedCandidate]
    if (!candidate || !candidate.front || !candidate.front.some(Boolean)) return null
    const first = candidate.frames[0]
    const blank = document.createElement('canvas')
    blank.width = first.naturalWidth || first.width
    blank.height = first.naturalHeight || first.height
    const layers = candidate.front.map((frame) => frame || blank)
    const sheets = await sequenceSheets(layers, { transparent: true, shift, client, say, solid: selectedIsSolid() })
    const cropped = sheets.slice(0, count).map((canvas) => {
      if (!trim) return canvas
      const cut = document.createElement('canvas')
      cut.width = trim.w
      cut.height = trim.h
      cut.getContext('2d').drawImage(canvas, trim.x, trim.y, trim.w, trim.h, 0, 0, trim.w, trim.h)
      return cut
    })
    return scaleSheets(cropped, deliverScale()).frames
  }

  /** 图里那层（正常混合、自带透明）：按外层同一个裁切框和大小出一组，不抠黑。 */
  const innerSheets = async (trim, count, { shift = 0, client = null } = {}) => {
    const candidate = state.candidates[state.selectedCandidate]
    if (!candidate || !candidate.inner || !candidate.inner.length) return null
    // 只有光的那种是黑底的：和外层一样抠成透明再交出去
    const layers = candidate.innerBlend === 'additive'
      ? await sequenceSheets(candidate.inner, { transparent: true, shift, client, say: () => {} })
      : candidate.inner
    const cropped = layers.slice(0, count).map((canvas) => {
      if (!trim) return canvas
      const cut = document.createElement('canvas')
      cut.width = trim.w
      cut.height = trim.h
      cut.getContext('2d').drawImage(canvas, trim.x, trim.y, trim.w, trim.h, 0, 0, trim.w, trim.h)
      return cut
    })
    return scaleSheets(cropped, deliverScale()).frames
  }

  const trimSequence = (canvases) => {
    if (!canvases.length) return null
    const W = canvases[0].width, H = canvases[0].height
    let x0 = W, y0 = H, x1 = -1, y1 = -1, last = -1
    canvases.forEach((canvas, index) => {
      if (canvas.width !== W || canvas.height !== H) return
      const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data
      let any = false
      for (let y = 0; y < H; y += 1) {
        const row = y * W * 4
        for (let x = 0; x < W; x += 1) {
          if (data[row + x * 4 + 3] <= 8) continue
          any = true
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          if (y > y1) y1 = y
        }
      }
      if (any) last = index
    })
    if (last < 0) return null
    x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); x1 = Math.min(W - 1, x1 + 2); y1 = Math.min(H - 1, y1 + 2)
    const w = x1 - x0 + 1, h = y1 - y0 + 1, dropped = canvases.length - 1 - last
    if (w === W && h === H && !dropped) return null
    const frames = canvases.slice(0, last + 1).map((canvas) => {
      const cut = document.createElement('canvas')
      cut.width = w
      cut.height = h
      cut.getContext('2d').drawImage(canvas, x0, y0, w, h, 0, 0, w, h)
      return cut
    })
    return { frames, x: x0, y: y0, w, h, dropped }
  }

  /**
   * 实心的特效（糖浆、果冻、巧克力）从黑底抠成透明：按「遮盖」算——够亮就是不透明，只有贴着黑的那圈边是半透明。
   * 和导出工程用的是同一个算法（keySolid）；按亮度抠的话深色的实心东西会变得半透。一帧只算一次。
   */
  const solidKeyed = new WeakMap()
  const keySolidFrame = (image) => {
    if (solidKeyed.has(image)) return solidKeyed.get(image)
    const project = window.NovaFlowAifxSpineProject
    if (!project || typeof project.keySolid !== 'function') return null
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth || image.width
    canvas.height = image.naturalHeight || image.height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.drawImage(image, 0, 0)
    const data = context.getImageData(0, 0, canvas.width, canvas.height)
    project.keySolid(data.data)
    context.putImageData(data, 0, 0)
    solidKeyed.set(image, canvas)
    return canvas
  }
  /** 正在看的这一版是不是实心的（正常混合）。 */
  const selectedIsSolid = () => { const candidate = state.candidates[state.selectedCandidate]; return Boolean(candidate && candidate.blend === 'normal') }

  // 让页面喘一口气，好把状态栏的字画出来。用消息通道而不是 setTimeout：页面在后台时定时器会被拖到一秒一次
  // （实测每帧 setTimeout 让 24 帧从 4 秒变成 14 秒），消息通道不受这个限制。
  const breathe = () => new Promise((resolve) => {
    let done = false
    const go = () => { if (!done) { done = true; resolve() } }
    try {
      const channel = new MessageChannel()
      channel.port1.onmessage = () => { channel.port1.close(); go() }
      channel.port2.postMessage(0)
    } catch (_) {}
    // 保底：消息万一没到，定时器也会放行（后台页面里它慢，但不会卡死）
    setTimeout(go, 60)
  })
  // 等页面真的画一帧再往下算；页面在后台时不会有这一帧，最多等 80 毫秒
  const paintFirst = () => new Promise((resolve) => {
    let done = false
    const go = () => { if (!done) { done = true; resolve() } }
    requestAnimationFrame(() => breathe().then(go))
    setTimeout(go, 80)
  })

  /** 结果帧 → 一张张画好的画布：透明（黑底抠成透明）或原样；shift = 整体挪几帧，空出来的补空白帧。solid = 按实心抠。 */
  const sequenceSheets = async (frames, { transparent, shift = 0, client, say, solid = false }) => {
    const total = frames.length
    let blankSize = null
    const sheets = []
    // 2026-12-03：点「送到骨骼动画」后几秒没反应。抠图是一帧接一帧算的，中间不让出，状态栏的字改了也画不出来。
    // 每帧让页面喘一口气（状态能刷新）；同一张画面（片头补的空帧）只抠一次
    const keyed = new Map()
    let breathed = performance.now()
    for (let index = 0; index < total; index += 1) {
      // 不是每帧都让：每让一次，页面上别的活（画板在播的预览）就插进来一轮，实测 20 帧从 4 秒拖到 11 秒。攒够 80 毫秒才让一次
      if (say) { say(index); if (performance.now() - breathed > 80) { await breathe(); breathed = performance.now() } }
      const from = frames[index - shift]
      const image = from == null ? null : typeof from === 'string' ? await client.loadImage(from) : from
      if (image && !blankSize) blankSize = { w: image.naturalWidth || image.width, h: image.naturalHeight || image.height }
      let canvas
      if (!image) {
        if (!blankSize) {
          const first = typeof frames[0] === 'string' ? await client.loadImage(frames[0]) : frames[0]
          blankSize = { w: first.naturalWidth || first.width, h: first.naturalHeight || first.height }
        }
        canvas = document.createElement('canvas')
        canvas.width = blankSize.w
        canvas.height = blankSize.h
        if (!transparent) { const g = canvas.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, blankSize.w, blankSize.h) }
      } else if (transparent) {
        if (!keyed.has(image)) keyed.set(image, (solid && keySolidFrame(image)) || client.keyFrameToRgba(image, {}))
        canvas = keyed.get(image)
      } else {
        canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth || image.width
        canvas.height = image.naturalHeight || image.height
        canvas.getContext('2d').drawImage(image, 0, 0)
      }
      sheets.push(canvas)
    }
    return sheets
  }

  /** 正在看的这一版特效送进骨骼动画：裁好空边的透明序列帧进它的图片文件夹，那边「序列帧添加」里已勾好。 */
  const sendResultToSkeleton = async () => {
    const candidate = state.candidates[state.selectedCandidate]
    const entry = activeResourceEntry()
    const client = CLIENT()
    if (!candidate || !entry || !state.result || !client) throw new Error('AI 特效：先点开一个生成结果')
    // 一点下去马上有字，并让页面先画出来，再开始算
    setStatus('送到骨骼动画', '正在准备序列帧…')
    await paintFirst()
    const host = window.NovaFlowSkeletonEditor
    let editor = host && typeof host.api === 'function' ? host.api() : null
    if (!editor && host && typeof host.ready === 'function') {
      setStatus('送到骨骼动画', '正在打开骨骼动画…')
      editor = await host.ready()
    }
    if (!editor || typeof editor.receiveEffectFrames !== 'function') throw new Error('AI 特效：骨骼动画没有加载出来，请刷新页面后重试')
    // 2026-11-27 用户：点了没用（动画里没开工程就只报错）。没有工程就为这段特效新建一个，并直接写进动画，过去就能播
    const fresh = !editor.loaded()
    // 画板上看到的那些帧（片头补的空帧、淡出的边都在里面），不是结果文件里原始的那几张
    const frames = state.resultFrames.length ? state.resultFrames : state.result.frames
    const shift = state.motion ? Number(state.motion.offset) || 0 : 0
    const sheets = await sequenceSheets(frames, { transparent: true, shift, client, solid: selectedIsSolid(), say: (index) => setStatus('送到骨骼动画', '正在准备序列帧 ' + (index + 1) + '/' + frames.length) })
    const trim = trimSequence(sheets)
    const out = scaleSheets(trim ? trim.frames : sheets, deliverScale()).frames
    // 进工程的名字只用英文数字，也不用 novaflow / nf 开头
    const stem = (asciiPart(String(entry.name || '').replace(/\.[a-z0-9]+$/i, '')) || 'effect').replace(/^(novaflow|nf)[_-]*/i, '') || 'effect'
    const name = stem + '_fx' + (state.selectedCandidate + 1)
    const digits = Math.max(2, String(out.length).length)
    const files = []
    for (let index = 0; index < out.length; index += 1) {
      files.push(new File([await pngBytes(out[index])], name + '_' + String(index + 1).padStart(digits, '0') + '.png', { type: 'image/png' }))
    }
    if (fresh) {
      const made = await editor.newProject(name, { operation: 'replace' })
      if (!made || !editor.loaded()) throw new Error('AI 特效：没能在骨骼动画里新建工程，请到「动画」里新建或导入一个工程后再送')
    }
    const done = await editor.receiveEffectFrames(files, { name, write: fresh })
    // 身前那层另成一组（同样的框和大小）：在骨骼动画里放在角色上面，身后那层放在角色下面
    const over = await frontSheets(trim, out.length, { shift, client, say: (index) => setStatus('送到骨骼动画', '正在准备身前那层 ' + (index + 1)) })
    let overDone = null
    if (over) {
      const overFiles = []
      for (let index = 0; index < over.length; index += 1) {
        overFiles.push(new File([await pngBytes(over[index])], name + '_front_' + String(index + 1).padStart(digits, '0') + '.png', { type: 'image/png' }))
      }
      overDone = await editor.receiveEffectFrames(overFiles, { name: name + '_front', write: fresh })
    }
    // 图里那层：另成一组，正常混合，盖在图上（外面那层是叠加的）
    const within = await innerSheets(trim, out.length, { shift, client })
    if (within) {
      const innerFiles = []
      for (let index = 0; index < within.length; index += 1) {
        innerFiles.push(new File([await pngBytes(within[index])], name + '_inner_' + String(index + 1).padStart(digits, '0') + '.png', { type: 'image/png' }))
      }
      await editor.receiveEffectFrames(innerFiles, { name: name + '_inner', write: fresh })
    }
    setStatus('已送到骨骼动画', fresh
      ? '动画里新建了工程「' + name + '」，' + done.count + ' 帧特效已经写进动画' + (overDone ? '（分身后、身前两层，角色放在两层中间）' : '') + '：点左侧「动画」就能播放、接着做。'
      : done.count + ' 帧特效已放进当前工程的图片「' + done.folder + '」并勾好：点左侧「动画」，在「序列帧添加」里点「写入动画」。')
    return done
  }

  const exportResultSequence = async (options = {}, shownFrames = null) => {
    const api = options.api || exportApi()
    if (typeof api.pickDirectory !== 'function') throw new Error('AI 特效：导出仅支持桌面版')
    const client = CLIENT()
    if (!client) throw new Error('AI 特效：导出模块未加载')
    const pick = await api.pickDirectory()
    if (pick && pick.canceled) return { canceled: true }
    if (!pick || !pick.dir) throw new Error('AI 特效：没有选择文件夹')
    const dir = String(pick.dir)
    const baseName = exportBaseName(options)
    const frames = shownFrames || state.result.frames
    const total = frames.length
    const digits = Math.max(4, String(total).length)
    // 动作视频的特效层在画板上挪过几帧，导出的序列跟着挪：空出来的帧是全透明（或全黑）的
    const isResult = state.result && (frames === state.result.frames || frames === state.resultFrames)
    const shift = state.motion && isResult ? Number(state.motion.offset) || 0 : 0
    // 透明背景 is the point of the panel, so it is the default; the dialog can
    // still ask for the frames as rendered, on black.
    const transparent = options.transparent !== false
    const sheets = await sequenceSheets(frames, { transparent, shift, client, solid: selectedIsSolid(), say: (index) => setStatus('导出中', '正在准备序列帧 ' + (index + 1) + '/' + total) })
    // 游戏里直接能用：透明序列裁掉四周没有东西的边（所有帧共用一个框，位置不乱），收尾的空帧不要。
    // 开头的空帧留着——特效是按原素材的时间对齐的，去掉就对不上了。
    const trim = transparent && options.trim !== false ? trimSequence(sheets) : null
    const scaled = scaleSheets(trim ? trim.frames : sheets, isResult ? deliverScale() : 1)
    const out = scaled.frames
    for (let index = 0; index < out.length; index += 1) {
      setStatus('导出中', '正在写入序列帧 ' + (index + 1) + '/' + out.length)
      const fileName = baseName + '_' + String(index + 1).padStart(digits, '0') + '.png'
      const written = await api.writeBinaryFile({ dir, fileName, bytes: await pngBytes(out[index]) })
      if (written && written.ok === false) throw new Error(String(written.error || ('AI 特效：写入 ' + fileName + ' 失败')))
    }
    let frontCount = 0, innerCount = 0
    if (transparent && isResult) {
      const over = await frontSheets(trim, out.length, { shift, client, say: (index) => setStatus('导出中', '正在准备身前那层 ' + (index + 1)) })
      if (over) {
        for (let index = 0; index < over.length; index += 1) {
          const fileName = baseName + '_front_' + String(index + 1).padStart(digits, '0') + '.png'
          const written = await api.writeBinaryFile({ dir, fileName, bytes: await pngBytes(over[index]) })
          if (written && written.ok === false) throw new Error(String(written.error || ('AI 特效：写入 ' + fileName + ' 失败')))
        }
        frontCount = over.length
      }
      const within = await innerSheets(trim, out.length, { shift, client })
      if (within) {
        for (let index = 0; index < within.length; index += 1) {
          const fileName = baseName + '_inner_' + String(index + 1).padStart(digits, '0') + '.png'
          const written = await api.writeBinaryFile({ dir, fileName, bytes: await pngBytes(within[index]) })
          if (written && written.ok === false) throw new Error(String(written.error || ('AI 特效：写入 ' + fileName + ' 失败')))
        }
        innerCount = within.length
      }
    }
    if (trim) {
      setStatus('完成', '已导出 ' + out.length + ' 张透明序列帧' + (frontCount ? '（角色身后那层）和 ' + frontCount + ' 张「_front」（角色身前那层）' : '') + (innerCount ? '（图外面那层，叠加用）和 ' + innerCount + ' 张「_inner」（图里面那层，' + (state.candidates[state.selectedCandidate] && state.candidates[state.selectedCandidate].innerBlend === 'additive' ? '只有光，也是叠加用' : '正常混合') + '）' : '') + '到 ' + dir + (scaled.factor > 1 ? '，已按主体原来的大小放大 ' + scaled.factor.toFixed(2) + ' 倍（' + out[0].width + '×' + out[0].height + '）' : '') + '。画面裁到 ' + trim.w + '×' + trim.h + '，左上角在原画面的 (' + trim.x + ', ' + trim.y + ')'
        + (trim.dropped ? '，去掉结尾 ' + trim.dropped + ' 张空帧' : '') + '。')
      return { canceled: false, dir, count: out.length, transparent, trim: { x: trim.x, y: trim.y, w: trim.w, h: trim.h, dropped: trim.dropped } }
    }
    setStatus('完成', '已导出 ' + total + ' 张' + (transparent ? '透明' : '') + '序列帧到 ' + dir)
    return { canceled: false, dir, count: total, transparent }
  }

  // 导出画板上显示的东西（2026-10-16 用户：没有生成也能导出）：和 drawPreview 一样——
  // 模板预览 / 还没生成 = 原素材，有生成结果（对比 / 结果）= 结果
  const exportTarget = () => {
    const hasResult = Boolean(state.result && Array.isArray(state.result.frames) && state.result.frames.length)
    const hasSource = Array.isArray(state.sourceFrames) && state.sourceFrames.length > 0
    const shown = state.resultFrames.length ? state.resultFrames : hasResult ? state.result.frames : []
    if (hasResult && state.previewMode !== 'template') return { kind: 'result', frames: shown }
    if (hasSource) return { kind: 'source', frames: state.sourceFrames }
    if (hasResult) return { kind: 'result', frames: shown }
    return null
  }

  const dispatchExport = async (mode, options = {}) => {
    if (state.isGenerating) throw new Error('AI 特效正在生成，请完成后再导出')
    const target = exportTarget()
    if (!target) throw new Error('AI 特效：画板上还没有可导出的内容')
    const kind = String(mode || 'final')
    if (kind === 'video') return exportResultVideo(options, target.kind === 'source')
    if (kind === 'final' || kind === 'seq') return exportResultSequence(options, target.frames)
    if (kind === 'spine') return exportSpineProject(options)
    throw new Error('AI 特效：未知的导出方式 ' + kind)
  }

  // What the brand runtime's availability check reads before it opens the
  // dialog: a result and its frames.
  const exportState = () => {
    const target = exportTarget()
    return {
      ...state,
      finalProduct: target
        ? { video: target.kind === 'result' ? resultVideoUrl() : String((state.source && state.source.objectUrl) || ''), frameCount: target.frames.length, source: target.kind }
        : null,
      generatedFrames: target ? target.frames : [],
    }
  }

  // 2026-11-27 用户：切换版块后生成区、播放条的底色没了，底下粒子页的底栏露出来。
  // 切走的那一瞬间特效面板还画在屏幕上，别的版块（动画 / 视频）的全局样式程序会把它当成自己的东西：
  // 打上 data-novaflow-ai-* 标记、往元素上写行内样式；这些东西留在面板上，切回来就是错的。
  // 每次回到特效都把面板恢复成自己的样子：清掉那些标记，生成区 / 播放条 / 画板容器上只留特效自己会写的行内样式。
  const SHELL_OWN_INLINE = { '.aifx-dock': ['border-radius'], '.aifx-timeline': ['border-radius'], '.aifx-dock-prompt': [] }
  const restoreShell = () => {
    const root = state.refs.root
    if (!(root instanceof HTMLElement) || !root.classList.contains('is-open')) return 0
    let fixed = 0
    // 修了什么都记下来（window.__NovaFlowAifxShellFaults）：这个毛病本机复现不出来，线上再出现时靠它找真正的原因
    const found = []
    const describe = (node) => String(node.className || node.id || node.tagName).split(' ')[0]
    for (const node of [root, ...root.querySelectorAll('*')]) {
      for (const attribute of Array.from(node.attributes)) {
        if (/^data-novaflow-ai-/.test(attribute.name)) { if (found.length < 40) found.push(describe(node) + '@' + attribute.name); node.removeAttribute(attribute.name); fixed += 1 }
      }
    }
    for (const [selector, keep] of Object.entries(SHELL_OWN_INLINE)) {
      const node = root.querySelector(selector)
      if (!(node instanceof HTMLElement)) continue
      for (const property of Array.from(node.style)) {
        if (keep.some((own) => property === own || property.startsWith(own + '-') || property.startsWith('border-') && own === 'border-radius' && /radius/.test(property))) continue
        found.push(selector + '{' + property + ':' + node.style.getPropertyValue(property) + (node.style.getPropertyPriority(property) ? ' !' + node.style.getPropertyPriority(property) : '') + '}')
        node.style.removeProperty(property)
        fixed += 1
      }
    }
    // 面板开着，body 上就得有 novaflow-aifx-open（底板颜色、盖住粒子页底栏都靠它），除非正在切走
    if (!primaryLeaveWatch && !document.body.classList.contains('novaflow-aifx-open')) {
      document.body.classList.remove(LEAVING_CLASS)
      unfreezeShellGeometry()
      found.push('body lacked novaflow-aifx-open: ' + document.body.className)
      document.body.classList.add('novaflow-aifx-open')
      fixed += 1
    }
    if (fixed) {
      const faults = window.__NovaFlowAifxShellFaults = window.__NovaFlowAifxShellFaults || []
      if (faults.length < 20) faults.push({ at: new Date().toISOString(), body: document.body.className, found })
      console.warn('[Foart aifx] shell restored after a section switch:', fixed, found.join(' | '))
    }
    return fixed
  }
  let restoreTimers = []
  const scheduleShellRestore = () => {
    restoreTimers.forEach((timer) => window.clearTimeout(timer))
    restoreShell()
    // 别的版块的收尾会晚到：再查几次
    restoreTimers = [120, 600, 1800, 4000].map((delay) => window.setTimeout(restoreShell, delay))
  }

  const openApp = async (trigger) => {
    uiTraceCurrent('CurrentAifxRuntimePanel', { phase: 'openApp' })
    cancelScheduledHostScrollFreeze()
    stopPrimaryLeaveWatch()
    const root = mount()
    if (!root.classList.contains('is-open')) {
      // 进入时「特效模板」默认打开，其他组收起（2026-10-16 用户）
      for (const key of Object.keys(state.sectionOpen)) state.sectionOpen[key] = key === 'mode'
      syncSectionOpen(root)
    }
    updateShellInset(trigger)
    freezeHostLeftScroll()
    applyHostTabVisuals(trigger)
    document.body.classList.remove(LEAVING_CLASS)
    unfreezeShellGeometry()
    document.body.classList.add('novaflow-aifx-open')
    root.classList.add('is-open')
    scheduleHostScrollFreeze(root)
    scheduleShellRestore()
    refreshUi()
    drawPreview()
  }

  const hideApp = (options = {}) => {
    stopPrimaryLeaveWatch()
    closeLibrary()
    window.__NovaFlowAifxLastHide = { reason: String(options.reason || 'unspecified'), at: Math.round(performance.now()) }
    window.__NovaFlowAifxExportIntentUntil = 0
    cancelScheduledHostScrollFreeze()
    syncPreviewMode()
    state.refs.root?.classList.remove('is-open')
    document.body.classList.remove('novaflow-aifx-open')
    document.body.classList.remove(LEAVING_CLASS)
    unfreezeShellGeometry()
    restoreHostScroll()
    if (options.activateParticle) setHostTabState('particle')
    refreshUi()
  }

  const closeApp = () => {
    hideApp({ activateParticle: true })
    const particleEntry = findButtonsByText(isParticleEffectLabel)[0]
    if (particleEntry instanceof HTMLElement) {
      particleEntry.click()
    }
  }

  const isProtectedExportInteraction = (target) => {
    const element = target instanceof Element ? target : null
    if (!element) return false
    if (element.closest([
      '[data-novaflow-primary-export-entry="1"]',
      '[data-novaflow-export-modal-root="1"][data-novaflow-export-context-kind="aifx"]',
      '[data-novaflow-license-modal-root="1"]',
      '[data-novaflow-license-dialog="1"]',
    ].join(', '))) return true
    const exportModalOpen = Boolean(document.querySelector(
      '[data-novaflow-export-modal-root="1"][data-novaflow-export-context-kind="aifx"]',
    ))
    const exportModalDropdownOpen = Boolean(document.querySelector(
      '[data-novaflow-export-modal-dropdown="1"]',
    ))
    if (exportModalOpen && (
      element.closest('[data-novaflow-export-modal-dropdown="1"]') ||
      (exportModalDropdownOpen && element.closest(
        '#novaflow-global-dropdown-overlay, #novaflow-global-dropdown-portal',
      ))
    )) return true
    const action = getActionElement(element)
    const actionText = normalize(action?.textContent)
    const topbarExportSurface = element.closest([
      '.nf-topbar',
      '#novaflow-global-dropdown-overlay',
      '#novaflow-global-dropdown-portal',
      '[data-novaflow-dropdown-panel="1"]',
      '[data-novaflow-topbar-layer="1"]',
      '[data-novaflow-topbar-menu-layer="1"]',
      '[data-novaflow-topbar-dropdown-layer="1"]',
    ].join(', '))
    if (topbarExportSurface && (actionText === '文件' || actionText.startsWith('导出'))) {
      window.__NovaFlowAifxExportIntentUntil = Date.now() + 4000
      return true
    }
    if (action) return false
    if (Number(window.__NovaFlowAifxExportIntentUntil || 0) <= Date.now()) return false
    return Boolean(topbarExportSurface)
  }

  document.addEventListener(
    'click',
    (event) => {
      const root = state.refs.root
      const action = getActionElement(event.target)
      const insideShell = Boolean(root && root.contains(event.target))
        || Boolean(state.refs.library && state.refs.library.contains(event.target))
      if (root?.classList.contains('is-open') && isProtectedExportInteraction(event.target)) return
      if (action && isTopMenuLabel(action.textContent)) {
        hideApp()
        return
      }
      if (root?.classList.contains('is-open') && !insideShell) {
        if (action && isParticleEffectLabel(action.textContent)) {
          hideApp({ activateParticle: true })
          return
        }
        if (isPrimarySidebarAction(action)) {
          // Leaving 特效 through the primary sidebar: hiding here, before React switches, exposed the
          // particle panel for the whole ~230ms transition; hide when the switch commits instead.
          if (normalize(action.textContent) !== '特效') beginPrimaryLeave()
          return
        }
        // Nothing else outside the shell leaves it: the top bar, the rail's gaps and 仓库, or the click a
        // drag out of the shell ends with, all hid it while the AI特效 entry stayed selected.
      }
      if (!action || !isAiEffectLabel(action.textContent)) return
      event.preventDefault()
      event.stopPropagation()
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation()
      openApp(action)
    },
    true,
  )

  document.addEventListener(
    'wheel',
    (event) => {
      const root = state.refs.root
      if (!root?.classList.contains('is-open')) return
      const shellLeft = state.shellInset?.shellLeft ?? HOST_LEFT_FRAME_LEFT
      const shellRight = state.shellInset?.shellRight ?? (HOST_LEFT_FRAME_LEFT + HOST_LEFT_FRAME_WIDTH)
      if (event.clientX < shellLeft || event.clientX > shellRight) return
      const panel = event.target instanceof Element ? event.target.closest(`#${APP_ID} .aifx-panel`) : null
      if (panel) return
      freezeHostLeftScroll()
      event.preventDefault()
      event.stopPropagation()
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation()
    },
    { capture: true, passive: false },
  )

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      const action = getActionElement(event.target)
      if (!action || !isAiEffectLabel(action.textContent)) return
      event.preventDefault()
      event.stopPropagation()
      openApp(action)
    },
    true,
  )

  const start = () => {
    installStyle()
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true })
  } else {
    start()
  }

  const notYet = (name) => async () => {
    const error = new Error('AI 特效：' + name + ' 尚未接线')
    error.code = 'AIFX_NOT_WIRED'
    throw error
  }

  window.NovaFlowAifxMvp = {
    agentCompositeSource, agentShiftEffect, effectDynamics, agentShapeEffect, agentShowEffectChange,
    pipeline: PIPELINE_ID,
    source: RUNTIME_SOURCE,
    open: openApp,
    hide: hideApp,
    close: closeApp,
    isOpen: isAifxAppOpen,
    // Debug and smoke-test surface: the preview server can drive the whole
    // panel through these without synthesising pointer events.
    setPresets: (ids) => { state.presets = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean).slice(0, MAX_MATERIALS); refreshUi() },
    setStrength: (value) => { state.strength = value == null ? null : Number(value); refreshUi() },
    // options.colour：中文原话里点的颜色（「颜色改成蓝色」），描述本身是英文时由它给特效换风格的垫底上色
    setSupplement: (value, options = {}) => {
      state.supplement = String(value || '')
      const colour = options.colour ? RESTYLE()?.splitSupplement?.(String(options.colour))?.colour : null
      state.supplementColour = colour ? { text: state.supplement, colour } : null
      refreshUi()
    },
    setShape: (value) => { state.shapeArchetype = String(value || ''); refreshUi() },
    detectedShape: () => ({
      archetype: state.shapeArchetype,
      label: state.shapeAuto,
      phrase: currentShape(),
      lifecycle: state.lifecycle,
      lifecycleLabel: state.lifecycleAuto,
    }),
    setLifecycle: (value) => { state.lifecycle = String(value || ''); refreshUi() },
    setCandidateCount: (value) => { state.candidateCount = Number(value) || 1; refreshUi() },
    // 三种做法 picture / video / restyle：桃子和脚本按这一句切，和点模式按钮一样
    setMode: (mode) => { setMode(String(mode || '')); return state.mode },
    selectCandidate,
    loadSourceBlob: (blob, fileName) => adoptSource(blob, fileName),
    loadSourceFiles: (files) => adoptTemplateFiles(files),
    loadProjectSequence: (options = {}) => adoptProjectSequence(state.spineProject, options),
    sequenceToBlackClip,
    loadStyleBlob: (blob, fileName) => adoptReference(blob, fileName),
    loadStyleFiles: (files) => adoptReferences(files),
    removeReference: (index) => { const entry = state.references[index]; if (entry) removeReference(entry) },
    materialModel,
    setMaterialModel,
    materialCreditText,
    recognizeMaterial: (blob, image) => readReferenceMaterial(blob, image).then((read) => ({
      read,
      model: materialMeta.get(blob)?.model || activeMaterialModel(),
      quota: materialMeta.get(blob)?.quota || null,
      error: materialMeta.get(blob)?.error || '',
    })),
    translateSupplement,
    clearTemplate,
    clearReferences,
    openLibrary,
    closeLibrary,
    saveCurrentAsTemplate,
    deleteTemplate,
    renameTemplate,
    loadUserTemplate,
    listTemplates: () => ({
      user: state.userTemplates.map(({ data, objectUrl, ...item }) => ({ ...item })),
    }),
    addTemplate,
    openTemplateMaker,
    runProductionPipeline: runGenerate,
    cancel: cancelGenerate,
    agentResultFile: async () => {
      if(!state.result||!state.resultFrames.length)throw new Error('AI特效没有真实的生成结果');
      return {name:'aifx-result-'+String(state.candidates[state.selectedCandidate]?.seed||0)+'.mp4',blob:new Blob([await resultVideoBytes()],{type:'video/mp4'})};
    },
    agentFiles: async (format) => {
      const target=exportTarget();if(!target||state.isGenerating)throw new Error('特效没有可导出的实际结果');
      if(format==='video')return [{name:exportBaseName({})+'.mp4',blob:new Blob([target.kind==='result'?await resultVideoBytes():await sourceVideoBytes()],{type:'video/mp4'})}];
      if(format!=='seq')throw new Error('特效导出格式无效');
      // 生成结果的序列帧走面板自己的导出（裁空边、去尾部空帧、带图时的 _inner、人物的 _front 都在里面），文件收在内存里交回去
      if(target.kind==='result'&&state.result){const made=[];await exportResultSequence({api:{pickDirectory:async()=>({dir:'memory'}),writeBinaryFile:async({fileName,bytes})=>{made.push({name:fileName,blob:new Blob([bytes],{type:'image/png'})});return {ok:true};}}});return made;}
      const files=[];for(let i=0;i<target.frames.length;i++){const image=typeof target.frames[i]==='string'?await CLIENT().loadImage(target.frames[i]):target.frames[i],canvas=CLIENT().keyFrameToRgba(image,{});files.push({name:exportBaseName({})+'_'+String(i+1).padStart(4,'0')+'.png',blob:new Blob([await pngBytes(canvas)],{type:'image/png'})});}return files;
    },
    exportRgbaFrames: async (options) => {
      const client = CLIENT()
      if (!client) throw new Error('AI 特效：导出模块未加载')
      if (!state.result) throw new Error('AI 特效：还没有可导出的结果')
      if (state.candidates[state.selectedCandidate]?.localEdit) return state.resultFrames.map(frame => client.keyFrameToRgba(frame, options || {}))
      return client.keyFrames(state.result.frames, options || {})
    },
    dispatchExport,
    // 桃子导出动画工程：和面板的「导出动画工程」同一条路，只是文件收在内存里交回去，不弹文件夹选择
    agentSpineProjectFiles: async (options = {}) => {
      const P = window.NovaFlowAifxSpineProject
      if (!P) throw new Error('AI 特效：Spine 工程模块没有加载')
      const candidate = state.candidates[state.selectedCandidate]
      if (!candidate || !state.result) throw new Error('AI 特效：先生成出特效结果再导出动画工程')
      await spinePreview()
      const host = spineHost(candidate, options), files = []
      const result = await P.exportFromPanel({
        ...host,
        pickDirectory: async () => ({ dir: 'memory' }),
        writeFile: async (dir, fileName, bytes) => { files.push({ name: fileName, blob: new Blob([bytes]) }) },
        say: (text) => setStatus('导出中', text),
      })
      return { files, slot: result.slot, frames: result.frames, version: result.version, fresh: Boolean(result.fresh), report: result.report, spec: host.project ? { name: host.project.name, version: host.project.version } : null }
    },
    exportSpineProject: notYet('exportSpineProject'),
    applyToProject: notYet('applyToProject'),
    pureHelpers: Object.freeze({ decodeClipFrames }),
    getState: exportState,
    restoreShell,
  }
})()
