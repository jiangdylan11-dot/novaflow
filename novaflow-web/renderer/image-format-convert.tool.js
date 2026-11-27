(function () {
  'use strict'

  // 工具 → 图片格式转换: JPG / PNG / WebP to one another, in a batch, entirely in the
  // browser (decode into a canvas, encode with canvas.toBlob). No node, no credits.
  const TOOL_ID = 'image_format_convert'
  const ROOT_ID = 'novaflow-image-format-convert-root'
  const STYLE_ID = 'novaflow-image-format-convert-style'
  const BUTTON_ATTR = 'data-novaflow-image-format-convert-entry'
  const PRB_ENTRY_ATTR = 'data-novaflow-png-remove-black-entry'
  const MP4_ENTRY_ATTR = 'data-novaflow-mp4-compress-entry'
  const FORMATS = [
    { id: 'jpg', label: 'JPG', mime: 'image/jpeg', ext: 'jpg', note: '体积小、通用。透明部分铺黑底。' },
    { id: 'png', label: 'PNG', mime: 'image/png', ext: 'png', note: '无损，保留透明，体积较大。' },
    { id: 'webp', label: 'WEBP', mime: 'image/webp', ext: 'webp', note: '体积最小，保留透明，网页和引擎常用。' }
  ]
  const INPUT_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp']
  const DEFAULT_QUALITY = 92
  // A Chrome that kept a stale folder handle can leave a file promise pending forever;
  // every file access gives up after this long and says so.
  const FILE_TIMEOUT_MS = 20000
  const WRITE_TIMEOUT_MS = 45000
  const state = { active: false, items: [], selectedId: '', format: 'png', quality: DEFAULT_QUALITY, processing: false, exporting: false }
  let nativeWorkspace = null
  let runToken = 0
  let noticeTimer = 0

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
  const fileStem = (name) => String(name || 'image').replace(/\.[^.]+$/, '') || 'image'
  const outputName = (name, format) => `${fileStem(name)}.${format}`
  const formatOf = (id) => FORMATS.find((format) => format.id === id) || FORMATS[1]
  const sourceFormat = (file) => {
    const type = String(file?.type || '').toLowerCase()
    const name = String(file?.name || '').toLowerCase()
    if (type === 'image/jpeg' || /\.jpe?g$/.test(name)) return 'jpg'
    if (type === 'image/png' || /\.png$/.test(name)) return 'png'
    if (type === 'image/webp' || /\.webp$/.test(name)) return 'webp'
    return ''
  }
  const isImageFile = (file) => Boolean(sourceFormat(file))

  function withTimeout(promise, ms, message) {
    let timer = 0
    return Promise.race([
      Promise.resolve(promise).finally(() => window.clearTimeout(timer)),
      new Promise((_, reject) => { timer = window.setTimeout(() => reject(new Error(message)), ms) })
    ])
  }

  const syncRangeFill = (input) => {
    if (!(input instanceof HTMLInputElement)) return
    const min = Number(input.min || 0)
    const max = Number(input.max || 100)
    const pct = max > min ? clamp(((Number(input.value || 0) - min) / (max - min)) * 100, 0, 100) : 0
    input.setAttribute('data-novaflow-tools-range', '1')
    input.style.setProperty('--nf-range-pct', `${pct}%`)
  }

  const formatBytes = (bytes) => {
    const value = Number(bytes) || 0
    if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`
    if (value >= 1024) return `${Math.round(value / 1024)} KB`
    return `${value} B`
  }

  // The same look the theme gives the other tools that draw their own panel (视频格式转换,
  // PNG 去黑): column on #161616, segmented format switch, dashed upload well, grey panels.
  function installStyle() {
    if (document.getElementById(STYLE_ID)) return
    const style = document.createElement('style')
    style.id = STYLE_ID
    const R = `html body #${ROOT_ID}`
    style.textContent = `
      ${R}{position:fixed;z-index:120;display:grid;grid-template-columns:var(--nf-tools-params-width,218px) minmax(0,1fr);gap:10px;padding:0;background:transparent;color:#e6e6e6;box-sizing:border-box;overflow:hidden;font-size:13px}
      ${R} *{box-sizing:border-box} ${R} button,${R} input{font:inherit}
      ${R} .nf-ifc-side{min-width:0;min-height:0;height:100%;display:flex;flex-direction:column;gap:12px;padding:16px 13px;background:#161616;border:1px solid #2e2e2e;border-radius:12px;overflow:hidden}
      ${R} .nf-ifc-side>*{flex:0 0 auto;width:100%;min-width:0;max-width:100%}
      ${R} .nf-ifc-formats{display:flex;gap:3px;padding:3px;height:37px;background:#101010;border:1px solid #262626;border-radius:8px}
      ${R} .nf-ifc-format{flex:1 1 0;height:29px;min-height:29px;padding:4px 7px;border:1px solid transparent;border-radius:5px;background:transparent;color:#eaeaea;font-size:12px;font-weight:500;cursor:pointer}
      ${R} .nf-ifc-format:hover:not(.active):not(:disabled){background:#373737}
      ${R} .nf-ifc-format.active{background:#1c4136;border-color:#2c604f;color:#9be4cd}
      ${R} .nf-ifc-upload{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;height:88px;min-height:88px;padding:0;background:#212121;border:1px dashed #4b4b4b;border-radius:7px;color:#d8d8d8;font-size:13px;font-weight:500;cursor:pointer}
      ${R} .nf-ifc-upload:hover{background:#262626;border-color:#1ea672}
      ${R} .nf-ifc-controls{display:grid;grid-template-columns:minmax(0,1fr);grid-auto-rows:max-content;gap:8px}
      ${R} .nf-ifc-quality{display:grid;gap:6px}${R} .nf-ifc-quality span{color:#bfe8d7;font-size:11px;font-weight:400}
      ${R} input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:12px;min-height:12px;max-height:12px;padding:0;margin:0;border:0;accent-color:#1ea672;background:linear-gradient(90deg,#1ea672 0%,#1ea672 var(--nf-range-pct,0%),#303030 var(--nf-range-pct,0%),#303030 100%) center / 100% 2px no-repeat;background-color:transparent;cursor:pointer}
      ${R} input[type=range]::-webkit-slider-runnable-track{height:2px;border:0;background:transparent}
      ${R} input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:12px;height:12px;margin-top:-5px;border:0;border-radius:999px;background:#dfe7ee;box-shadow:0 0 0 1px rgba(255,255,255,.2),0 1px 4px rgba(0,0,0,.35)}
      ${R} .nf-ifc-hint{font-size:11px;line-height:1.7;color:#9a9a9a}
      ${R} .nf-ifc-actions{display:grid;grid-template-columns:minmax(0,1fr);gap:6px}
      ${R} .nf-ifc-btn{height:32px;min-height:32px;width:100%;padding:0 12px;border:0;border-radius:7px;background:#252629;color:#c5c5c5;font-size:13px;font-weight:500;cursor:pointer;box-shadow:none}
      ${R} .nf-ifc-btn:hover:not(:disabled){background:#373737;color:#fff}
      ${R} .nf-ifc-btn:disabled{color:#969aa2;opacity:.38;cursor:default}
      ${R} .nf-ifc-count{font-size:11px;line-height:1.6;color:#929292}
      ${R} .nf-ifc-list{flex:1 1 0;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:0;display:grid;align-content:start;gap:6px}
      ${R} .nf-ifc-item{position:relative;width:100%;min-width:0;height:52px;display:grid;grid-template-columns:42px minmax(0,1fr);column-gap:8px;align-items:center;padding:6px 30px 6px 8px;border:0;border-radius:6px;background:transparent;color:#eee;text-align:left;cursor:pointer;overflow:hidden}
      ${R} .nf-ifc-item:hover:not(.active){background:#222}
      ${R} .nf-ifc-item.active{background:linear-gradient(90deg,rgba(30,166,114,.12),rgba(30,166,114,.02) 68%,rgba(30,166,114,0));box-shadow:inset 2px 0 0 rgba(37,188,132,.92)}
      ${R} .nf-ifc-thumb{width:40px;height:40px;object-fit:contain;border-radius:6px;background:#111}
      ${R} .nf-ifc-item-info{min-width:0;height:40px;display:grid;align-content:center;gap:2px;overflow:hidden}
      ${R} .nf-ifc-item-name{line-height:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:#f8fafc}
      ${R} .nf-ifc-item-meta{line-height:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:#8b8b8b}${R} .nf-ifc-item-meta.done{color:#7fd3ae}${R} .nf-ifc-item-meta.error{color:#fca5a5}
      ${R} .nf-ifc-item-delete{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:18px;height:18px;padding:0;border:0;background:transparent;color:#fff;font-size:16px;line-height:18px;text-align:center;cursor:pointer;opacity:.88}
      ${R} .nf-ifc-main{position:relative;min-width:0;min-height:0;height:100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:minmax(0,1fr);gap:10px;overflow:hidden}
      ${R} .nf-ifc-panel{min-width:0;min-height:0;display:grid;grid-template-rows:34px minmax(0,1fr);row-gap:12px;padding:12px;background:#1d1d1d;border-radius:12px;overflow:hidden}
      ${R} .nf-ifc-panel-head{display:flex;align-items:center;gap:8px;min-width:0;color:#eaeaea;font-size:12px;font-weight:500}
      ${R} .nf-ifc-panel-head small{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:rgba(232,239,246,.62);font-size:11px;font-weight:400}
      ${R} .nf-ifc-preview{min-width:0;min-height:0;display:grid;place-items:center;overflow:hidden;background:#242424;border-radius:8px}
      ${R} .nf-ifc-preview img{display:block;max-width:94%;max-height:94%;object-fit:contain;background:repeating-conic-gradient(#2e2e2e 0% 25%,#262626 0% 50%) 0 0 / 16px 16px}
      ${R} .nf-ifc-empty{text-align:center;color:#777;font-size:12px;line-height:1.8}
      ${R} .nf-ifc-top-actions{position:absolute;right:13px;top:15px;display:flex;gap:6px}
      ${R} .nf-ifc-top-actions>button{width:102px;height:30px;min-height:30px;padding:5px 8px;border:1px solid transparent;border-radius:7px;background:#252629;color:#c5c5c5;font-size:11px;font-weight:500;cursor:pointer;box-shadow:none}
      ${R} .nf-ifc-top-actions>button:hover:not(:disabled){background:#373737;color:#fff}
      ${R} .nf-ifc-top-actions>button:disabled{opacity:.38;cursor:default}
      ${R} :is(button,[role=button]):focus,${R} :is(button,[role=button]):focus-visible{outline:none}
      ${R} .nf-ifc-notice{position:absolute;z-index:5;left:50%;top:56px;transform:translateX(-50%);max-width:min(560px,calc(100% - 40px));padding:7px 12px;border-radius:8px;background:rgba(28,28,28,.96);border:1px solid #3a3a3a;color:#cfcfcf;font-size:12px;line-height:18px;text-align:center;pointer-events:none;opacity:0;transition:opacity .15s}
      ${R} .nf-ifc-notice[data-show="1"]{opacity:1}${R} .nf-ifc-notice[data-kind="ok"]{color:#8ff0c7}${R} .nf-ifc-notice[data-kind="error"]{color:#fca5a5;border-color:#5a2a2a}
      .nf-ifc-stop{margin-top:12px;height:30px;padding:0 18px;border:1px solid transparent;border-radius:7px;background:#252629;color:#c5c5c5;font-size:12px;font-weight:500;cursor:pointer}
      .nf-ifc-stop:hover:not(:disabled){background:#373737;color:#fff}.nf-ifc-stop:disabled{opacity:.5;cursor:default}
    `
    // The editor's own button rules are !important; the panel's look has to be too.
    style.textContent = style.textContent.replace(/([^{};]+:[^{};]+?)(?=;|\})/g, '$1 !important')
    document.head.appendChild(style)
  }

  function textOf(node) { return String(node?.textContent || '').replace(/\s+/g, ' ').trim() }

  function findEntry(label) {
    return Array.from(document.querySelectorAll('button,[role="button"]')).find((node) => {
      if (!(node instanceof HTMLElement) || node.hasAttribute(BUTTON_ATTR) || !textOf(node).includes(label)) return false
      const rect = node.getBoundingClientRect()
      return rect.width > 100 && rect.left >= 0 && rect.left < 360 && rect.top > 40
    }) || null
  }

  const PRIMARY_SECTION_LABELS = ['特效', '动画', '美工', '工具']

  function isToolsSectionActive() {
    return Array.from(document.querySelectorAll('button[aria-pressed="true"], [role="button"][aria-pressed="true"], button[data-state="active"], [role="button"][data-state="active"]')).some((node) => (
      node instanceof HTMLElement && textOf(node) === '工具' && node.getBoundingClientRect().left < 110
    ))
  }

  function handlePrimarySectionClick(event) {
    const target = event.target instanceof Element ? event.target : null
    const button = target ? target.closest('button,[role="button"]') : null
    if (!(button instanceof HTMLElement) || !PRIMARY_SECTION_LABELS.includes(textOf(button))) return
    const rect = button.getBoundingClientRect()
    if (!(rect.left < 110 && rect.top > 40 && rect.width > 0) || textOf(button) === '工具') return
    deactivate()
    document.querySelector(`[${BUTTON_ATTR}="1"]`)?.remove()
  }

  function findWorkspace() {
    const marked = document.querySelector('[data-novaflow-tools-workspace]')
    return marked instanceof HTMLElement && marked.getBoundingClientRect().width > 500 ? marked : null
  }

  function syncBounds() {
    const root = document.getElementById(ROOT_ID)
    if (!root || !state.active) return
    const workspace = nativeWorkspace || findWorkspace()
    const rect = workspace?.getBoundingClientRect?.()
    if (!rect || rect.width < 500 || rect.height < 300) return
    root.style.left = `${Math.round(rect.left)}px`
    root.style.top = `${Math.round(rect.top)}px`
    root.style.width = `${Math.round(rect.width)}px`
    root.style.height = `${Math.round(rect.height)}px`
    const panelWidth = document.querySelector('[data-novaflow-tools-left-panel]')?.getBoundingClientRect().width
    if (panelWidth > 0) root.style.setProperty('--nf-tools-params-width', `${Math.round(panelWidth)}px`)
  }

  function setEntryVisual(active) {
    const entry = document.querySelector(`[${BUTTON_ATTR}="1"]`)
    if (!(entry instanceof HTMLElement)) return
    entry.style.setProperty('background', active ? '#25bc84' : '#333333', 'important')
    entry.style.setProperty('color', '#ffffff', 'important')
    entry.setAttribute('data-novaflow-tools-entry-active', active ? '1' : '0')
    if (active) {
      ;['PNG 压缩', 'JPG 压缩'].forEach((label) => {
        const nativeButton = findEntry(label)
        if (!(nativeButton instanceof HTMLElement)) return
        nativeButton.style.setProperty('background', '#333333', 'important')
        nativeButton.setAttribute('data-novaflow-tools-entry-active', '0')
      })
    }
  }

  function handleToolEntryClick(event) {
    const entry = event.target instanceof Element ? event.target.closest('[data-novaflow-tools-entry]') : null
    if (entry && entry.getAttribute('data-novaflow-tools-entry') !== TOOL_ID) deactivate()
  }

  function deactivate() {
    if (!state.active) return
    state.active = false
    document.getElementById(ROOT_ID)?.remove()
    if (nativeWorkspace instanceof HTMLElement) nativeWorkspace.style.removeProperty('visibility')
    nativeWorkspace = null
    setEntryVisual(false)
  }

  function activate() {
    installStyle()
    state.active = true
    nativeWorkspace = findWorkspace()
    if (nativeWorkspace instanceof HTMLElement) nativeWorkspace.style.setProperty('visibility', 'hidden', 'important')
    setEntryVisual(true)
    render()
    syncBounds()
  }

  // Right below PNG 去黑 (the last picture tool), so the picture tools stay together above
  // MP4 压缩. Re-checked on every pass because the other entries mount in their own order,
  // but only written when actually out of place.
  function placeEntry(list, button) {
    const prb = document.querySelector(`[${PRB_ENTRY_ATTR}="1"]`)
    if (prb instanceof HTMLElement && prb.parentElement === list) {
      if (prb.nextElementSibling !== button) list.insertBefore(button, prb.nextSibling)
      return
    }
    const mp4 = document.querySelector(`[${MP4_ENTRY_ATTR}="1"]`)
    if (mp4 instanceof HTMLElement && mp4.parentElement === list) {
      if (mp4.previousElementSibling !== button) list.insertBefore(button, mp4)
      return
    }
    if (!button.parentElement) list.appendChild(button)
  }

  function ensureEntry() {
    const existing = document.querySelector(`[${BUTTON_ATTR}="1"]`)
    const toolsActive = isToolsSectionActive()
    const png = toolsActive ? findEntry('PNG 压缩') : null
    const jpg = toolsActive ? findEntry('JPG 压缩') : null
    const validToolsHost = toolsActive && png instanceof HTMLElement && jpg instanceof HTMLElement
      && png.parentElement instanceof HTMLElement && png.parentElement === jpg.parentElement
    if (!validToolsHost) {
      deactivate()
      existing?.remove()
      return
    }
    if (existing instanceof HTMLElement) {
      if (existing.parentElement === jpg.parentElement) placeEntry(jpg.parentElement, existing)
      if (state.active) setEntryVisual(true)
      return
    }
    const button = jpg.cloneNode(true)
    button.setAttribute(BUTTON_ATTR, '1')
    button.setAttribute('data-novaflow-tools-entry', TOOL_ID)
    button.removeAttribute('data-novaflow-tools-entry-listener')
    button.removeAttribute('data-novaflow-tools-entry-active')
    button.removeAttribute('id')
    button.textContent = '图片格式转换'
    button.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); activate() })
    placeEntry(jpg.parentElement, button)
    setEntryVisual(false)
    ;['PNG 压缩', 'JPG 压缩'].forEach((label) => {
      const nativeButton = findEntry(label)
      if (nativeButton?.getAttribute('data-novaflow-image-format-convert-bound') === '1') return
      nativeButton?.setAttribute('data-novaflow-image-format-convert-bound', '1')
      nativeButton?.addEventListener('click', deactivate, true)
    })
  }

  // ---------------------------------------------------------------- conversion

  async function decode(blob) {
    if (typeof createImageBitmap === 'function') {
      try { return await withTimeout(createImageBitmap(blob), FILE_TIMEOUT_MS, '读取图片超时') } catch (error) {
        if (/超时/.test(String(error?.message))) throw error
      }
    }
    const url = URL.createObjectURL(blob)
    try {
      return await withTimeout(new Promise((resolve, reject) => {
        const node = new Image()
        node.onload = () => resolve(node)
        node.onerror = () => reject(new Error('图片无法解码，文件可能已损坏'))
        node.src = url
      }), FILE_TIMEOUT_MS, '读取图片超时')
    } finally { URL.revokeObjectURL(url) }
  }

  const sizeOf = (image) => ({ width: image.naturalWidth || image.width || 0, height: image.naturalHeight || image.height || 0 })

  async function readFile(file) {
    const bitmap = await decode(file)
    const { width, height } = sizeOf(bitmap)
    try { bitmap.close?.() } catch (_) {}
    if (!width || !height) throw new Error('图片尺寸无效')
    const url = URL.createObjectURL(file)
    return {
      id: `${Date.now()}_${Math.random().toString(16).slice(2)}`,
      name: file.name || 'image.png', file, url, from: sourceFormat(file), width, height,
      bytes: file.size || 0, status: '等待转换', error: false, result: null
    }
  }

  async function addFiles(files) {
    const list = Array.from(files || [])
    const images = list.filter(isImageFile)
    if (list.length && !images.length) { showNotice('只支持 JPG、PNG、WebP 图片', 'error'); return [] }
    const added = []
    const failed = []
    for (const file of images) {
      try { const item = await readFile(file); state.items.push(item); added.push(item) } catch (error) { failed.push(`${file.name}：${error?.message || error}`) }
    }
    if (!state.selectedId && state.items[0]) state.selectedId = state.items[0].id
    if (failed.length) showNotice(`${failed.length} 张没有读入。${failed[0]}`, 'error')
    else if (list.length > images.length) showNotice(`已跳过 ${list.length - images.length} 个非图片文件`, 'ok')
    render()
    return added
  }

  // The canvas encoder of a browser that cannot write WebP (Safari) quietly returns a PNG;
  // that must not be saved under a .webp name.
  async function encode(item, format, quality) {
    const target = formatOf(format)
    const image = await decode(item.file)
    try {
      const { width, height } = sizeOf(image)
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('浏览器无法创建画布')
      // JPG has no alpha. Transparent pixels go on black, the 工具 section's rule for PNG → JPG
      // (JPG 压缩 does the same, and the brand runtime enforces it on every JPEG encode here).
      if (target.id === 'jpg') { ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, width, height) }
      ctx.drawImage(image, 0, 0, width, height)
      const blob = await withTimeout(new Promise((resolve) => canvas.toBlob(resolve, target.mime, target.id === 'png' ? undefined : clamp(quality, 1, 100) / 100)), FILE_TIMEOUT_MS, '编码超时')
      canvas.width = 0
      canvas.height = 0
      if (!blob) throw new Error('图片太大，浏览器无法编码')
      if (blob.type !== target.mime) throw new Error(`这个浏览器不能生成 ${target.label}，请用 Chrome 或 Edge`)
      return { blob, width, height }
    } finally { try { image.close?.() } catch (_) {} }
  }

  // logo.png and logo.webp both become logo.jpg: one batch never hands out a name twice,
  // or saving it into one folder would overwrite its own sibling (logo-2.jpg, like JPG 压缩).
  function uniqueOutputName(name, self) {
    const taken = new Set(state.items.filter((item) => item !== self && item.result).map((item) => item.result.fileName.toLowerCase()))
    if (!taken.has(name.toLowerCase())) return name
    const dot = name.lastIndexOf('.')
    for (let n = 2; ; n += 1) {
      const candidate = `${name.slice(0, dot)}-${n}${name.slice(dot)}`
      if (!taken.has(candidate.toLowerCase())) return candidate
    }
  }

  function releaseResult(item) {
    if (item?.result?.url) { try { URL.revokeObjectURL(item.result.url) } catch (_) {} }
    if (item) item.result = null
  }

  // Busy state shows the shared progress dialog, with a 中止 that stops between pictures
  // (one picture takes well under a second).
  function beginBusy(total, onStop) {
    const dialog = window.NovaFlowExportProgressDialog
    const token = dialog?.begin?.({ title: '正在转换图片', detail: `0 / ${total}` })
    const host = token ? document.querySelector('[data-novaflow-export-progress-owned="1"] [data-nf-dialog="panel"]') : null
    let stop = null
    if (host instanceof HTMLElement) {
      stop = document.createElement('button')
      stop.type = 'button'
      stop.className = 'nf-ifc-stop'
      stop.textContent = '中止'
      stop.addEventListener('click', () => { stop.disabled = true; stop.textContent = '正在中止…'; onStop() })
      host.appendChild(stop)
    }
    return {
      update: (detail) => { if (token) dialog.update(token, { detail }) },
      end: () => { if (token) dialog.end(token) }
    }
  }

  async function processAll(inputIds) {
    if (state.processing || !state.items.length) return
    const targets = state.items.filter((item) => !Array.isArray(inputIds) || inputIds.includes(item.id))
    if (!targets.length) return
    const format = state.format
    const quality = state.quality
    const target = formatOf(format)
    const token = ++runToken
    let stopped = false
    state.processing = true
    render()
    const busy = beginBusy(targets.length, () => { stopped = true })
    let done = 0
    try {
      for (const [index, item] of targets.entries()) {
        if (stopped || token !== runToken) break
        busy.update(`${index + 1} / ${targets.length}　${item.name}`)
        item.status = '正在转换…'
        item.error = false
        paintItem(item)
        try {
          releaseResult(item)
          const fileName = uniqueOutputName(outputName(item.name, target.ext), item)
          // Same format in and out: the original bytes, not a lossy second encode.
          const converted = item.from === format
            ? { blob: item.file, width: item.width, height: item.height, kept: true }
            : await encode(item, format, quality)
          if (token !== runToken || !state.items.includes(item)) continue
          item.result = { blob: converted.blob, url: URL.createObjectURL(converted.blob), fileName, format, width: converted.width, height: converted.height, kept: Boolean(converted.kept) }
          item.status = converted.kept ? `已是 ${target.label}，保留原图` : `已转换为 ${target.label}`
          done += 1
        } catch (error) {
          item.result = null
          item.error = true
          item.status = String(error?.message || error || '转换失败')
        }
        paintItem(item)
        if (item.id === selectedItem()?.id) paintResultPanel()
        // Let the dialog and the 中止 click through between pictures.
        await new Promise((resolve) => window.setTimeout(resolve, 0))
      }
    } finally {
      busy.end()
      if (token === runToken) state.processing = false
      render()
    }
    const failed = targets.filter((item) => item.error).length
    if (stopped) showNotice(`已中止，完成 ${done} 张`, 'ok')
    else if (failed) showNotice(`${failed} 张转换失败：${targets.find((item) => item.error)?.status || ''}`, 'error')
    else showNotice(`已转换 ${done} 张为 ${target.label}`, 'ok')
  }

  async function exportAll() {
    const ready = state.items.filter((item) => item.result?.blob)
    const api = window.electronAPI
    if (!ready.length || state.exporting) return
    state.exporting = true
    paintControls()
    try {
      if (api?.pickDirectory && api?.writeBinaryFile) {
        const picked = await withTimeout(api.pickDirectory(), 5 * 60 * 1000, '选择文件夹超时')
        if (!picked?.dir || picked.canceled) return
        let saved = 0
        for (const item of ready) {
          const written = await withTimeout(api.writeBinaryFile({ dir: picked.dir, fileName: item.result.fileName, data: item.result.blob, mimeType: item.result.blob.type }), WRITE_TIMEOUT_MS, `写入 ${item.result.fileName} 超时，文件夹可能已失效，请重新导出`)
          if (written?.canceled || written?.result?.canceled) break
          if (written?.ok === false) throw new Error(String(written.error || '导出失败'))
          saved += 1
        }
        if (saved) showNotice(`已导出 ${saved} 张图片`, 'ok')
      } else {
        ready.forEach((item, index) => window.setTimeout(() => { const a = document.createElement('a'); a.href = item.result.url; a.download = item.result.fileName; a.click() }, index * 120))
        showNotice(`已开始下载 ${ready.length} 张图片`, 'ok')
      }
    } catch (error) {
      showNotice(String(error?.message || error || '导出失败'), 'error')
    } finally {
      state.exporting = false
      paintControls()
    }
  }

  function clearAll() {
    if (state.processing) return
    state.items.forEach((item) => { releaseResult(item); try { URL.revokeObjectURL(item.url) } catch (_) {} })
    state.items = []
    state.selectedId = ''
    render()
  }

  function removeItem(id) {
    const index = state.items.findIndex((item) => item.id === id)
    if (index < 0 || state.processing) return
    const item = state.items[index]
    releaseResult(item)
    try { URL.revokeObjectURL(item.url) } catch (_) {}
    state.items.splice(index, 1)
    if (state.selectedId === id) state.selectedId = state.items[index]?.id || state.items[index - 1]?.id || ''
    render()
  }

  // ---------------------------------------------------------------- view

  function showNotice(text, kind) {
    const el = document.getElementById(ROOT_ID)?.querySelector('[data-ifc-notice]')
    if (!(el instanceof HTMLElement) || !text) return
    el.textContent = (window.NovaFlowNeutralText || String)(text)
    el.dataset.kind = kind || ''
    el.dataset.show = '1'
    window.clearTimeout(noticeTimer)
    noticeTimer = window.setTimeout(() => { el.dataset.show = '' }, kind === 'error' ? 6000 : 4000)
  }

  function selectedItem() {
    return state.items.find((item) => item.id === state.selectedId) || state.items[0] || null
  }

  function itemMetaText(item) {
    const size = item.result ? `${formatBytes(item.bytes)} → ${formatBytes(item.result.blob.size)}` : formatBytes(item.bytes)
    return `${size}｜${escapeHtml(item.status)}`
  }

  function paintItem(item) {
    const meta = document.getElementById(ROOT_ID)?.querySelector(`[data-ifc-item="${item.id}"] .nf-ifc-item-meta`)
    if (!(meta instanceof HTMLElement)) return
    meta.innerHTML = itemMetaText(item)
    meta.classList.toggle('done', Boolean(item.result))
    meta.classList.toggle('error', Boolean(item.error))
  }

  function runLabel() {
    return state.processing ? '转换中…' : `转换为 ${formatOf(state.format).label}`
  }

  function paintControls() {
    const root = document.getElementById(ROOT_ID)
    if (!root) return
    const done = state.items.filter((item) => item.result).length
    const run = root.querySelector('[data-ifc-run]')
    if (run instanceof HTMLButtonElement) { run.disabled = state.processing || !state.items.length; run.textContent = runLabel() }
    const clear = root.querySelector('[data-ifc-clear]')
    if (clear instanceof HTMLButtonElement) clear.disabled = state.processing || !state.items.length
    const count = root.querySelector('.nf-ifc-count')
    if (count instanceof HTMLElement) count.textContent = `已选 ${state.items.length} 张｜完成 ${done} 张｜可导出 ${done} 张`
    const exportButton = root.querySelector('[data-ifc-export]')
    if (exportButton instanceof HTMLButtonElement) { exportButton.disabled = state.exporting || state.processing || !done; exportButton.textContent = state.exporting ? '导出中…' : '导出另存' }
  }

  function resultHeadText(item) {
    if (!item?.result) return ''
    return `${formatOf(item.result.format).label}｜${item.result.width} × ${item.result.height}｜${formatBytes(item.bytes)} → ${formatBytes(item.result.blob.size)}`
  }

  function resultPanelHtml(item) {
    if (item?.error) return `<div class="nf-ifc-empty">${escapeHtml(item.status)}</div>`
    if (!item?.result) return '<div class="nf-ifc-empty">等待转换结果<br>尺寸保持不变，透明区域用棋盘格显示</div>'
    return `<img src="${escapeHtml(item.result.url)}" alt="${escapeHtml(item.result.fileName)}">`
  }

  function paintResultPanel() {
    const root = document.getElementById(ROOT_ID)
    const item = selectedItem()
    const panel = root?.querySelector('[data-ifc-result-preview]')
    const head = root?.querySelector('[data-ifc-result-head]')
    if (panel instanceof HTMLElement) panel.innerHTML = resultPanelHtml(item)
    if (head instanceof HTMLElement) head.textContent = resultHeadText(item)
  }

  function handleRootDragOver(event) {
    if (state.processing) return
    event.preventDefault()
  }

  function handleRootDrop(event) {
    event.preventDefault()
    if (state.processing) return
    void addFiles(event.dataTransfer?.files)
  }

  function render() {
    if (!state.active) return
    let root = document.getElementById(ROOT_ID)
    if (!root) {
      root = document.createElement('section')
      root.id = ROOT_ID
      root.setAttribute('aria-label', '图片格式转换')
      root.addEventListener('dragover', handleRootDragOver)
      root.addEventListener('drop', handleRootDrop)
      document.body.appendChild(root)
    }
    const notice = root.querySelector('[data-ifc-notice]')
    const selected = selectedItem()
    const done = state.items.filter((item) => item.result).length
    const active = formatOf(state.format)
    const lossy = active.id !== 'png'
    const listScroll = root.querySelector('.nf-ifc-list')?.scrollTop || 0
    root.innerHTML = `
      <input data-ifc-file type="file" accept="image/jpeg,image/png,image/webp,${INPUT_EXTENSIONS.join(',')}" multiple hidden aria-label="选择要转换的图片">
      <div class="nf-ifc-side">
        <div class="nf-ifc-formats" role="group" aria-label="目标格式">${FORMATS.map((format) => `<button type="button" class="nf-ifc-format ${format.id === state.format ? 'active' : ''}" data-ifc-format="${format.id}" aria-pressed="${format.id === state.format}" aria-label="转换为 ${format.label}" ${state.processing ? 'disabled' : ''}>${format.label}</button>`).join('')}</div>
        <button type="button" class="nf-ifc-upload" data-ifc-pick data-nf-drop-slot="1"><span class="nf-tool-upload-plus" data-novaflow-plus-glyph="1" aria-hidden="true"></span><span>选择 JPG / PNG / WebP</span></button>
        <div class="nf-ifc-controls">
          ${lossy ? `<label class="nf-ifc-quality"><span>质量 ${state.quality}</span><input data-ifc-quality data-novaflow-tools-range="1" type="range" min="1" max="100" value="${state.quality}" aria-label="输出质量" ${state.processing ? 'disabled' : ''}></label>` : ''}
          <div class="nf-ifc-hint">${escapeHtml(active.note)}</div>
          <div class="nf-ifc-actions"><button type="button" class="nf-ifc-btn" data-ifc-run ${state.processing || !state.items.length ? 'disabled' : ''}>${runLabel()}</button><button type="button" class="nf-ifc-btn" data-ifc-clear ${state.processing || !state.items.length ? 'disabled' : ''}>清空</button></div>
          <div class="nf-ifc-count">已选 ${state.items.length} 张｜完成 ${done} 张｜可导出 ${done} 张</div>
        </div>
        <div class="nf-ifc-list">${state.items.length ? state.items.map((item) => `<div class="nf-ifc-item ${item.id === selected?.id ? 'active' : ''}" data-ifc-item="${item.id}" role="button" tabindex="0"><img class="nf-ifc-thumb" src="${escapeHtml(item.url)}" alt=""><div class="nf-ifc-item-info"><div class="nf-ifc-item-name">${escapeHtml(item.name)}</div><div class="nf-ifc-item-meta ${item.result ? 'done' : ''} ${item.error ? 'error' : ''}">${itemMetaText(item)}</div></div><button class="nf-ifc-item-delete" type="button" data-ifc-delete="${item.id}" aria-label="删除 ${escapeHtml(item.name)}">×</button></div>`).join('') : '<div class="nf-ifc-empty">支持批量转换，可直接拖入图片</div>'}</div>
      </div>
      <div class="nf-ifc-main">
        <div class="nf-ifc-panel"><div class="nf-ifc-panel-head"><span>原图</span><small>${selected ? `${String(selected.from).toUpperCase()}｜${selected.width} × ${selected.height}｜${formatBytes(selected.bytes)}` : ''}</small></div><div class="nf-ifc-preview">${selected ? `<img src="${escapeHtml(selected.url)}" alt="${escapeHtml(selected.name)}">` : '<div class="nf-ifc-empty">还没有图片</div>'}</div></div>
        <div class="nf-ifc-panel"><div class="nf-ifc-panel-head"><span>结果图</span><small data-ifc-result-head>${escapeHtml(resultHeadText(selected))}</small></div><div class="nf-ifc-preview" data-ifc-result-preview>${resultPanelHtml(selected)}</div></div>
      </div>
      <div class="nf-ifc-top-actions"><button type="button" data-ifc-export ${state.exporting || state.processing || !done ? 'disabled' : ''}>${state.exporting ? '导出中…' : '导出另存'}</button></div>`
    root.appendChild(notice instanceof HTMLElement ? notice : Object.assign(document.createElement('div'), { className: 'nf-ifc-notice' }))
    const noticeNode = root.lastElementChild
    noticeNode.setAttribute('data-ifc-notice', '1')
    noticeNode.setAttribute('role', 'status')
    noticeNode.setAttribute('aria-live', 'polite')
    const list = root.querySelector('.nf-ifc-list')
    if (list) list.scrollTop = listScroll
    root.querySelector('[data-ifc-pick]')?.addEventListener('click', () => root.querySelector('[data-ifc-file]')?.click())
    root.querySelector('[data-ifc-file]')?.addEventListener('change', (event) => { const files = Array.from(event.target.files || []); event.target.value = ''; void addFiles(files) })
    root.querySelectorAll('[data-ifc-format]').forEach((button) => button.addEventListener('click', () => {
      if (state.processing) return
      state.format = button.getAttribute('data-ifc-format') || 'png'
      render()
    }))
    const slider = root.querySelector('[data-ifc-quality]')
    syncRangeFill(slider)
    slider?.addEventListener('input', (event) => {
      state.quality = clamp(Math.round(Number(event.target.value) || DEFAULT_QUALITY), 1, 100)
      syncRangeFill(event.target)
      const label = root.querySelector('.nf-ifc-quality span')
      if (label instanceof HTMLElement) label.textContent = `质量 ${state.quality}`
    })
    root.querySelector('[data-ifc-run]')?.addEventListener('click', () => { void processAll() })
    root.querySelector('[data-ifc-clear]')?.addEventListener('click', clearAll)
    root.querySelector('[data-ifc-export]')?.addEventListener('click', () => { void exportAll() })
    root.querySelectorAll('[data-ifc-item]').forEach((item) => {
      const select = () => { state.selectedId = item.getAttribute('data-ifc-item') || ''; render() }
      item.addEventListener('click', select)
      item.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select() } })
    })
    root.querySelectorAll('[data-ifc-delete]').forEach((button) => button.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); removeItem(button.getAttribute('data-ifc-delete') || '') }))
    syncBounds()
  }

  // 桃子 reads the real items and outputs and drives the same run / export as the buttons.
  ;(window.NovaFlowProductionTools ||= {})[TOOL_ID] = {
    snapshot: () => ({
      name: TOOL_ID, active: state.active, busy: state.processing || state.exporting, selectedId: state.selectedId,
      settings: { format: state.format, quality: state.quality, formats: FORMATS.map((format) => format.id) },
      items: state.items.map((item) => ({
        id: item.id, name: item.name, status: item.error ? 'error' : item.status, message: item.status, sourceMaterialId: item.sourceMaterialId, inputBytes: item.bytes,
        width: item.width, height: item.height, from: item.from,
        output: item.result ? { id: item.id, name: item.result.fileName, bytes: item.result.blob.size, format: item.result.format, width: item.result.width, height: item.result.height, keptOriginal: item.result.kept } : null
      }))
    }),
    setFormat: (format) => {
      if (!FORMATS.some((entry) => entry.id === format)) throw new Error('目标格式只能是 jpg、png 或 webp')
      if (state.processing) throw new Error('正在转换，请稍候')
      state.format = format
      render()
    },
    run: processAll,
    export: exportAll,
    addFiles: async (files) => {
      const list = Array.from(files || [])
      const added = await addFiles(list)
      added.forEach((item) => { const source = list.find((file) => file === item.file); item.sourceMaterialId = source?.__nfFoartMaterialId })
      if (added.length) state.selectedId = added.at(-1).id
      render()
    },
    files: () => state.items.filter((item) => item.result).map((item) => ({ id: item.id, name: item.result.fileName, blob: item.result.blob, url: item.result.url }))
  }

  installStyle()
  document.addEventListener('click', handleToolEntryClick, true)
  document.addEventListener('click', handlePrimarySectionClick, true)
  const mutationAddsElement = (mutation) => Array.from(mutation.addedNodes || []).some((node) => node.nodeType === 1)
  const toolsSectionSelected = () => Boolean(document.body?.classList.contains('novaflow-primary-target-tools')) || isToolsSectionActive()
  const observer = new MutationObserver((mutations) => {
    if (!mutations.some(mutationAddsElement)) return
    if (!state.active && !document.querySelector(`[${BUTTON_ATTR}="1"]`) && !toolsSectionSelected()) return
    ensureEntry()
    if (state.active && !document.getElementById(ROOT_ID)) render()
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
  window.addEventListener('resize', syncBounds)
  window.setInterval(() => { if (!document.hidden) ensureEntry() }, 1000)
  ensureEntry()
})()
