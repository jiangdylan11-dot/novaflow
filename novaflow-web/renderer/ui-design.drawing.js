/* UI design extends the real image-to-image surface. It owns no generation dock or resource panel. */

;(function (root) {

  'use strict'

  let mounted = null, preparation = null
  // One conservative change counter per project store; any store mutation invalidates captured drafts.
  const uiDraftStoreRevisions = new WeakMap()
  function uiDraftRevisionFor(store) {
    if (!store || typeof store.subscribe !== 'function') throw new Error('UI 工程状态无法核验，请重新打开后重试')
    let revision=uiDraftStoreRevisions.get(store)
    if (!revision) { revision={value:0}; store.subscribe(() => { revision.value+=1 }); uiDraftStoreRevisions.set(store,revision) }
    return revision
  }
  // No reference images are read or uploaded: capture before asking the user which prompt to use.
  function capturePromptSourceGuard() {
    const target=mounted, rt=root.__NovaFlowArtGenerate
    if (!isActive() || !target || !rt?.captureContext) throw new Error('请先打开 UI 工作区')
    const revision=uiDraftRevisionFor(target.store), context=rt.captureContext()
    if (context?.generationSurface!=='ui' || !Number.isSafeInteger(context.routeRevision)) throw new Error('页面状态无法核验，请重新打开后重试')
    const initialRevision=revision.value, routeRevision=context.routeRevision
    return Object.freeze({isCurrent(){try { return mounted===target && root.__NovaFlowArtGenerate===rt && isActive() &&
      revision.value===initialRevision && rt.captureContext()?.generationSurface==='ui' && rt.captureContext()?.routeRevision===routeRevision } catch { return false }}})
  }

  const copy = value => JSON.parse(JSON.stringify(value))

  const drawing = () => root.__NovaFlowArtGenerate

  // true while 生图 is in UI 设计 mode (the unseen 绘图 | UI pair is on UI); the page itself is one
  const isActive = () => Boolean(root.document?.body?.classList?.contains('novaflow-primary-target-art') && root.document.querySelector('[data-novaflow-art-ui-host="1"]'))

  // 生图 has no UI 设计 mode: a 图生图 run that makes, redoes or restyles an interface takes the
  // interface rules by itself, as a style change takes the style-redraw rules. It only picks the rule
  // set; it never refuses a run. On real game screens (2026-11-28, a lobby and a reward panel) the
  // restyle rules kept every plate, number and label, a shade better than the plain edit. A small edit
  // of a screen ("按钮改成金色", "只修改…其他不变") stays an ordinary edit in place.
  // The unseen mode (桃子 still switches it) and a layout picture always count.
  const INTERFACE_REQUEST = /UI|界面|老虎机|slot(?:\s+machine)?|HUD|弹窗|按钮|菜单|图标栏|操作栏|登录页/iu
  const MAKE_REQUEST = /做|制作|设计|生成|画(?:一|1)?(?:个|张|套)|重做|重新绘制/u
  function shouldPrepare({ state, references } = {}) {
    if (isActive()) return true
    if (references?.some(ref => ref?.uiSplitContext)) return true
    if (!root.document?.body?.classList.contains('novaflow-primary-target-art')) return false
    if (!Array.isArray(references) || !references.some(ref => ref?.dataUrl)) return false
    if (references.some(ref => ref?.dataUrl && ref.uiLayoutId)) return true
    const prompt = String(state?.prompt || '')
    if (!INTERFACE_REQUEST.test(prompt)) return false
    const intent = requestIntent(prompt)
    if (intent === 'style-transfer' || (intent === 'redesign' && restyleOnly(prompt))) return true
    if (intent !== 'redesign') return false
    return MAKE_REQUEST.test(prompt) || root.NovaFlowUiDesignPromptPipeline.requestsThemeRedesign?.({ prompt, generationIntent: 'redesign' }) === true

  }

  function modelStructure(value = {}) {

    return {

      width: value.width, height: value.height,

      regions: (value.regions || []).map(block => ({

        x: block.x, y: block.y, width: block.width, height: block.height,

        purpose: [...new Set([block.purpose || block.description, block.requirements].map(text => String(text || '').trim()).filter(Boolean))].join('\n'),

      })),

    }

  }

  function outputSize(state) {

    if (state.provider === 'gpt') {

      if (state.gptSize === 'Custom') return { width: state.gptCustomWidth || 1024, height: state.gptCustomHeight || 1024 }

      const preset = /^(\d+)x(\d+)$/.exec(state.gptSize || '')

      if (preset) return { width: Number(preset[1]), height: Number(preset[2]) }

    }

    return { width: state.width || 1024, height: state.height || 1024 }

  }

  function element(doc, tag, attrs = {}, children = []) {

    const node = doc.createElement(tag)

    for (const [key, value] of Object.entries(attrs)) {

      if (key === 'text') node.textContent = value

      else if (key === 'style') Object.assign(node.style, value)

      else node.setAttribute(key, value)

    }

    for (const child of children) node.appendChild(child)

    return node

  }
  function analysisEngine() {
    return mounted?.store.getState().settings?.assistantEngine === 'grok' ? 'grok' : 'local'
  }
  function analysisCreditTitle(engine, selected) {
    const base = engine === 'local' ? '由当前算力源的本地模型分析需求与参考图' : '手动选择在线模型分析需求与参考图'
    if (!selected) return base
    const api = root.NovaFlowFeatureCreditPrices
    const note = engine === 'local' ? '本地处理不扣积分' : (api?.previewText?.('lean_research', 1) || '本次将扣积分')
    return base + '。' + note
  }
  function syncAnalysisSelector(group) {
    const engine = analysisEngine(), busy = Boolean(preparation || drawing()?.state.running)
    for (const button of group.querySelectorAll('[data-novaflow-ui-analysis-engine]')) {
      const selected = button.getAttribute('data-novaflow-ui-analysis-engine') === engine
      const choice = button.getAttribute('data-novaflow-ui-analysis-engine')
      if (button.getAttribute('aria-checked') !== String(selected)) {
        button.setAttribute('aria-checked', String(selected))
        Object.assign(button.style, { background: selected ? '#174e42' : '#262626', color: selected ? '#a5e8d4' : '#aaa', borderColor: selected ? '#328871' : '#424242' })
      }
      const title = analysisCreditTitle(choice, selected)
      if (button.getAttribute('title') !== title) button.setAttribute('title', title)
      button.disabled = busy
    }
  }
  function syncAnalysisSelectors() {
    for (const group of root.document?.querySelectorAll?.('[data-novaflow-ui-analysis-source="1"]') || []) syncAnalysisSelector(group)
  }
  function renderAnalysisSelector() {
    return null
  }

  function mount({ leftHost, store, getSessionToken }) {

    const doc = leftHost.ownerDocument, accordion = root.NovaFlowLeftPanelAccordion

    let editor, inspector, alive = true, opened = false, frame = 0, lastSize = '', lastLayout = '', resizing = false, selectionBinding = null

    const host = element(doc, 'div', { 'data-novaflow-ui-layout-overlay': '1', 'data-novaflow-runtime-ignore': '1', style: { display: 'none', position: 'fixed', zIndex: '2147483000', background: '#222', overflow: 'hidden' } })

    doc.body.appendChild(host)

    const inspectorHost = element(doc, 'div')

    const message = element(doc, 'div', { 'aria-live': 'polite', style: { color: '#a9a9a9', fontSize: '11px', lineHeight: '1.5' } })

    const header = element(doc, 'button', { type: 'button', class: 'nf-panel-header', 'data-novaflow-ui-design-attribute-toggle': '1', style: accordion.headerStyle(false) }, [element(doc, 'span', { style: accordion.titleStyle() }, [element(doc, 'i', { class: 'fas fa-sliders-h', style: accordion.iconStyle() }), element(doc, 'span', { text: '布局', style: accordion.labelStyle() })])])

    const chevron = element(doc, 'i', { class: accordion.chevronClass(false), style: accordion.chevronStyle() })

    header.appendChild(chevron)

    const button = (label, onClick, primary = false) => {

      const node = element(doc, 'button', { type: 'button', text: label, 'data-foart-action': primary ? 'primary' : 'neutral', style: { padding: '0 10px', height: '32px', minHeight: '32px', border: '1px solid ' + (primary ? '#17a582' : '#343434'), borderRadius: '6px', background: primary ? '#17a582' : '#262626', color: '#e9e9e9', fontSize: '12px', cursor: 'pointer' } })

      node.addEventListener('click', onClick)

      return node

    }


    const body = element(doc, 'div', { class: 'nf-panel-body', style: accordion.bodyStyle(false) }, [inspectorHost, message, button('生成布局图', () => {

      editor.useLayout()

      publishLayout(true)

    })])

    const section = element(doc, 'section', { class: 'nf-panel', 'data-novaflow-ui-layout-section': '1', 'data-open': '0', style: accordion.panelStyle() }, [header, body])

    function show(open) {

      opened = open

      accordion.syncExpanded(section, header, body, chevron, opened)

      host.style.display = opened ? 'block' : 'none'

      if (opened) { syncSize(); editor.showLayout(); position() }
      // 布局编辑 open hides the UI 图层 X / Y / 缩放 / 透明度 bar over the canvas.
      try { root.dispatchEvent?.(new root.CustomEvent('novaflow-ui-layout-toggle')) } catch {}

    }

    // 布局 is one of 美工's sections: opening it closes the open one (生图, 编辑 ...), as they close each other.
    let closingOthers = false
    header.addEventListener('click', () => {
      if (!opened) {
        closingOthers = true
        try { for (const other of leftHost.querySelectorAll?.('[data-novaflow-spine-split-control-category-toggle][aria-expanded="true"]') || []) other.click() } finally { closingOthers = false }
      }
      show(!opened)
    })

    function layoutContext() {

      const node = editor?.getLayout(), size = node?.data.canvasSize || { width: 1024, height: 1024 }

      return { node, structure: modelStructure({ ...size, regions: node?.data.blocks || [] }) }

    }

    function publishLayout(explicit = false) {

      const api = drawing(), { node, structure } = layoutContext()

      if (!node || !api) return
      // A block drawn after an empty 生成布局图 clears that old ask.
      if (structure.regions.length && message.textContent === '请先添加一个布局块') message.textContent = ''

      const refs = api.references(), index = refs.findIndex(ref => ref?.uiLayoutId === node.id)

      if (!explicit && index < 0) return

      if (!structure.regions.length) {

        if (index >= 0) { api.setReference(index, null); api.render({ forceBottom: true }) }

        if (explicit) message.textContent = '请先添加一个布局块'

        return

      }

      const key = JSON.stringify(structure)

      if (!explicit && key === lastLayout) return

      let target = index >= 0 ? index : refs.findIndex(ref => !ref?.dataUrl)

      if (target < 0) target = refs.length

      if (target >= api.referenceLimit()) { message.textContent = '参考图已满，请先移除一张再添加布局'; return }

      const guide = root.NovaFlowUiDesignLayoutGuide.createCleanLayoutGuide({ width: structure.width, height: structure.height, blocks: structure.regions })

      api.setReference(target, { id: 'ui-layout-' + node.id, uiLayoutId: node.id, name: '布局参考.png', dataUrl: guide.dataUrl, width: structure.width, height: structure.height, role: 'layout', uiStructure: structure })

      // Layout dimensions are controlled by the same W/H fields, not by a reference-image autosize.

      api.state.referenceSizeFillPending = ''

      lastLayout = key

      if (!resizing || !api.refreshReferences?.()) api.render({ forceBottom: true })

      message.textContent = '已加入参考图，编辑布局会同步更新'

      if (explicit) {

        show(false)

        // the layout picture is a reference of 图生图; a run that carries it takes the interface rules

      }

    }

    function syncSize() {

      if (!editor || !drawing()) return

      const size = outputSize(drawing().state), key = size.width + ':' + size.height

      if (lastSize !== key) {

        lastSize = key

        resizing = true

        try { editor.patchGeneratorOutput(editor.getActiveGeneratorId(), size); inspector?.update() }

        finally { resizing = false }

      }

    }

    function bindSelection() {

      const selection = editor?.getSelection?.();

      try { selectionBinding = selection ? selectionSourceBinding(selection, drawing()?.references?.() || [], drawing()?.state?.prompt) : null }

      catch { selectionBinding = null }

    }

    editor = root.NovaFlowUiDesignWorkbench.mount({

      host, layoutOnly: true, getProject: () => store.getState().project,

      getResources: () => store.getState().resources, getResults: () => store.getState().results,

      getGenerationState: () => drawing()?.state || {},

      onProjectChange: project => store.patchProject(project),

      onLayoutChange: () => { if (editor) publishLayout() },

      onSelectionChange: () => { bindSelection(); inspector?.update() },

    })

    inspector = root.NovaFlowUiDesignInspectorTool.mount({

      host: inspectorHost, compact: true, getProject: () => store.getState().project, getSelection: () => editor.getSelection(),

      onPatchSelection: (selection, patch) => editor.patchSelection(selection, patch),

      onRemoveSelection: () => editor.removeSelection(), onActivateRegionTool: () => editor.addBlock(),

    })

    function position() {

      frame = 0

      if (!alive || !opened) return

      const canvas = doc.querySelector('#novaflow-spine-split-workspace-content')

      const rect = canvas?.getBoundingClientRect()

      if (!rect || rect.width <= 0 || rect.height <= 0) return

      Object.assign(host.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' })

      syncSize()

    }

    const queuePosition = () => { if (!frame) frame = root.requestAnimationFrame(position) }

    let started = false

    function sync() {

      if (!alive) return

      syncAnalysisSelectors()
      smartSplit?.sync()

      // The drawing runtime may rebuild its accordion; reattach the extension without replacing it.

      const generate = leftHost.querySelector('[data-novaflow-spine-split-control-category="generate"]')

      // React may reuse the old Drawing host for one frame. Wait for the UI category

      // set and shared canvas to be mounted before opening generation or measuring it.

      if (!generate || leftHost.getAttribute('data-psd-fusion-ui') !== '1' ||

          !doc.getElementById('novaflow-spine-split-workspace-content')) return

      if (!section.isConnected || section.previousElementSibling !== generate) generate.after(section)

      // UI 设计 is a 生图 mode now: its dock opens when the mode is switched on, not on entering the page.

      const uiMode = isActive()
      // 布局 draws a layout reference for 图生图 (Dylan, 2026-11-28): its row is always available.
      if (header.disabled) {
        header.disabled = false
        header.title = ''
        section.setAttribute('data-novaflow-ui-layout-disabled', '0')
        header.style.setProperty('opacity', '1', 'important')
        header.style.setProperty('cursor', 'pointer', 'important')
      }

      if (uiMode && !started && drawing()) drawing().activate(drawing().state.running ? undefined : 'img2img')

      started = uiMode

      layers?.sync()

      queuePosition()

    }

    const smartSplit = root.NovaFlowUiSmartSplit?.mount({ leftHost, store, onOpen: () => show(false) })

    const observer = new root.MutationObserver(sync)

    observer.observe(leftHost, { childList: true, subtree: true })

    root.addEventListener('resize', queuePosition)

    root.addEventListener('novaflow:stage-box', queuePosition)

    const onOtherPanel = event => { if (!closingOthers && event.target.closest?.('.nf-panel-header') && !section.contains(event.target)) show(false) }

    leftHost.addEventListener('click', onOtherPanel, true)

    const unsubscribe = store.subscribe(() => { try {

      root.localStorage.setItem('novaflow-ui-design-project-v1', JSON.stringify(store.serializeProject()))

      root.localStorage.setItem('novaflow-ui-design-project-initialized-v1', '1')

    } catch {}
      syncAnalysisSelectors()
    })
    const layers = root.NovaFlowUiDesignLayers?.mount({ leftHost, store, onOpen: () => show(false) })

    mounted = { store, editor, getSessionToken, layoutContext, sync, syncSize, getSelectionBinding: () => selectionBinding }

    bindSelection()

    sync()

    return {

      workspaceHandle: editor, inspectorHandle: inspector, sync,
      applyAgentLayout(spec) {
        const api=drawing(),existing=editor.getLayout(),refs=api.references();
        if(!refs.some(ref=>!ref?.dataUrl||ref.uiLayoutId===existing?.id)&&refs.filter(ref=>ref?.dataUrl).length>=api.referenceLimit())throw Error('参考图已满，请先移除一张再添加布局');
        const node=editor.applyLayout(spec);publishLayout(true);
        if(!api.references().some(ref=>ref?.uiLayoutId===node.id&&ref.dataUrl))throw Error('原生布局参考尚未生成');
        return node;
      },

      destroy() {

        alive = false; smartSplit?.destroy(); observer.disconnect(); unsubscribe?.(); if (frame) root.cancelAnimationFrame(frame)

        root.removeEventListener('resize', queuePosition); root.removeEventListener('novaflow:stage-box', queuePosition)

        leftHost.removeEventListener('click', onOtherPanel, true)

        layers?.destroy(); inspector.destroy(); editor.destroy(); section.remove(); host.remove()

        if (mounted?.editor === editor) { preparation?.abort(); mounted = null }

      },

    }

  }

  function explicitlyChangesLayout(prompt) {

    const affirmative = String(prompt || '').replace(/不(?:要|用|必|需要)?(?:改变|修改|重做|更改|调整)(?:页面|界面)?布局|不(?:要|用|必|需要)?重新(?:布局|排版)|(?:布局|排版)(?:不变|不改|不要改)/g, '')

    return /重新布局|重新排版|(?:改变|修改|重做|更改|调整)布局|布局[^，。；;,\r\n]{0,8}(?:改成|改为|换成|重新|重做|调整)|不(?:需要|用)?保留布局|不要沿用.{0,6}布局|自由(?:布局|排版)/i.test(affirmative)

  }

  function assignExplicitReferenceRoles(references, prompt) {

    const assigned = new Map()

    const declarations = /(?:@?参考图|图)([1-9][0-9]*)\s*(?:只\s*)?(?:是|为|作为|用作|作)\s*((?:(?:主|副|主要|次要|辅助)\s*)?(?:风格(?:[／/]材质)?|画风|材质|质感|配色|布局|角色(?:身份)?|主体|素材|内容))/g

    for (const match of String(prompt || '').matchAll(declarations)) {

      const prefix = String(prompt).slice(0, match.index).split(/[。；;\n]/).pop()

      if (/(?:不要|不应|不能|不允许|禁止).{0,8}$/.test(prefix)) continue

      const index = Number(match[1]) - 1, source = references[index]

      if (!source) continue

      const label = match[2], role = /材质|质感/.test(label) ? 'material'

        : /风格|画风/.test(label) ? 'style' : /布局/.test(label) ? 'layout'

          : /角色/.test(label) ? 'character' : /主体/.test(label) ? 'subject'

            : /配色/.test(label) ? 'color' : /素材/.test(label) ? 'asset' : 'content'

      const existingRole = source.uiLayoutId ? 'layout' : (source.role || 'reference')

      if (existingRole !== 'reference' && existingRole !== role) throw new Error('参考图' + (index + 1) + '已有用途与文字要求冲突，请先确认用途')

      if (assigned.has(index) && assigned.get(index) !== role) throw new Error('参考图' + (index + 1) + '被指定为不同用途，请保留一个明确用途')

      assigned.set(index, role)

    }

    return references.map((reference, index) => assigned.has(index) ? { ...reference, role: assigned.get(index) } : reference)

  }

  // Check declared roles before uploading or quoting; do not mutate references.
  function preflightSelectedIntent(context, {prompt} = {}) {
    if (!context || !Array.isArray(context.references)) throw new Error('无法确认当前 UI 参考图用途，未上传或提交')
    assignExplicitReferenceRoles(context.references, String(prompt || ''))
    return true
  }

  function requestIntent(prompt) { if (/局部(?:修改|调整|替换)|\b(?:edit|replace|change) (?:only )?(?:the )?selected\b/iu.test(prompt)) return 'iteration'; if (!explicitLocalEdit(prompt) && root.NovaFlowUiDesignPromptPipeline.requestsThemeRedesign?.({ prompt })) return 'redesign'; return /(?:不(?:需要|用|必)?保留任何(?:元素|内容|东西)|无需保留任何|(?:全部|整体)重做|整(?:个|张)\s*(?:UI|界面).{0,8}重新设计|start over)/i.test(prompt)

        ? 'redesign'

        : /(?:风格迁移|只.{0,8}(?:风格|画风)|(?:换|更换|改变|转换|切换).{0,8}(?:画风|风格)|(?:画风|风格).{0,8}(?:改成|换成|改为)|style.?transfer)/i.test(prompt) ? 'style-transfer'

        : /(?:其他|其它|其余|剩余|其[他它]部分).{0,12}(?:不变|保持|保留)|(?:只|仅)(?:修改|调整|替换|更改)|\b(?:only (?:change|edit|replace)|keep .{0,24}unchanged)\b/i.test(prompt) ? 'iteration' : 'redesign' }

  // A request that keeps the theme, or names only the look (画风 / 配色 / 材质 …) and no theme, is a
  // restyle: the content stays. No planner tells a manual run this, so the wording has to.
  // "@参考图1（图1）" names one picture twice; the edit model is told about it once.
  const sayOnce = text => String(text || '').replace(/(@参考图[1-9][0-9]*)\s*[（(]\s*\1\s*[)）]/g, '$1')
  function restyleOnly(prompt) {
    const text = String(prompt || '')
    if (/(?:保留|保持|沿用)(?:原有|原来|原|现有|当前|旧)?(?:的)?(?:主题|题材)|(?:主题|题材)[^，。；;,\r\n]{0,6}(?:不换|不变|不改)|(?:不|不要|不得)(?:更换|改变|替换|换)(?:主题|题材)/u.test(text)) return true
    // "做一个卡通风格的背包界面" asks for a new screen in a style, not for a restyle of this one
    return /画风|风格|换肤|换皮|配色|材质|质感|色调/u.test(text) && !/主题|题材/u.test(text) && !/(?:做|制作|设计|生成|画)(?:一|1)?(?:个|张|套)/u.test(text)
  }

  function explicitLocalEdit(prompt) { return /(?:只|仅)(?:修改|调整|替换|更改)|局部(?:修改|调整|替换)|\bonly (?:change|edit|replace)\b/iu.test(prompt) }

  function selectedEditRegion(selection) {

    if (selection?.kind !== 'block' || !selection.block) return null

    const size = selection.node?.data?.canvasSize, block = selection.block

    const w = Number(size?.width), h = Number(size?.height)

    const values = [block.x, block.y, block.width, block.height].map(Number)

    if (![w,h].every(Number.isFinite) || !(w > 0 && h > 0) || values.some(n => !Number.isFinite(n)) || values[0] < 0 || values[1] < 0 || values[2] <= 0 || values[3] <= 0 || values[0] + values[2] > w || values[1] + values[3] > h) throw new Error('选中的修改区域超出画板，请调整范围后再生成')

    if (values[2] * values[3] >= w * h * .999) throw new Error('局部修改区域不能覆盖整个画板')

    return { x: values[0] / w, y: values[1] / h, width: values[2] / w, height: values[3] / h, source: 'layout-selection', blockId: String(block.id || selection.blockId || '') }

  }

  async function editReferenceFill(reference, region) {

    const image = await new Promise((resolve, reject) => { const image = new root.Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('修改底图无法读取')); image.src = reference.dataUrl })

    const w = Number(image.naturalWidth || image.width), h = Number(image.naturalHeight || image.height)

    const canvas = root.document.createElement('canvas'); canvas.width = w; canvas.height = h

    const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0)

    const x = Math.floor(region.x * w), y = Math.floor(region.y * h), right = Math.min(w - 1, Math.ceil((region.x + region.width) * w) - 1), bottom = Math.min(h - 1, Math.ceil((region.y + region.height) * h) - 1)

    const pixels = [[x,y],[right,y],[x,bottom],[right,bottom]].map(([px,py]) => ctx.getImageData(px,py,1,1).data)

    const channel = n => Math.round(pixels.reduce((sum,p) => sum + p[n], 0) / pixels.length)

    return (channel(0) << 16) | (channel(1) << 8) | channel(2)

  }

  function selectionSourceBinding(selection, references, prompt) {

    const region = selectedEditRegion(selection)

    if (!region) return null

    const assigned = assignExplicitReferenceRoles(references, prompt)

    const refs = root.NovaFlowUiDesignPromptPipeline.requireLayoutReferences(assigned.filter(ref => ref?.dataUrl && !ref.uiLayoutId))

    const base = refs.find(ref => ref.role === 'layout')

    return JSON.stringify({ baseId: base?.id || '', dataUrl: base?.dataUrl || '', nodeId: selection.node?.id || selection.nodeId || '', blockId: region.blockId, canvasSize: selection.node.data.canvasSize })

  }

  function inputFor({ state, references, referenceLimit, selection, agentAnalysisEngine }, options = {}) {

    const intent = requestIntent(String(state.prompt || ''))

    const selected = selection === undefined ? mounted?.editor?.getSelection?.() : selection

    // 布局编辑 only draws the layout picture (Dylan, 2026-11-26): a block picked there is never an
    // edit region. "只修改… / 其余不变" edits the whole reference and keeps the rest; boxed local
    // edits are 编辑 → 局部编辑.
    const editRegion = null

    if (editRegion) {

      const size = outputSize(state), canvas = selected.node.data.canvasSize

      if (![size.width,size.height].every(n => Number.isInteger(Number(n)) && Number(n) >= 64 && Number(n) <= 4096 && Number(n) % 8 === 0) || Number(size.width) !== Number(canvas.width) || Number(size.height) !== Number(canvas.height)) throw new Error('修改区域与输出尺寸不匹配，请检查尺寸并重新选区')

      if (mounted && mounted.getSelectionBinding?.() !== selectionSourceBinding(selected, options.bindingReferences || references, state.prompt)) throw new Error('修改底图或画板尺寸已变化，请重新选中修改区域；本次未提交生成')

    }

    // For an edit, the selected block supplies geometry, not a competing guide bitmap.

    if (editRegion) references = references.map(ref => ref?.uiLayoutId ? null : ref)

    const live = mounted?.layoutContext?.()

    // Editor blocks are drafts until the user publishes a real guide reference.

    // Refresh only that published layout; an imported screen keeps authority

    // when no guide exists, including after the user removes a former guide.

    const published = references.some(ref => ref?.dataUrl && live?.node?.id && ref.uiLayoutId === live.node.id)

    const liveStructure = modelStructure(published ? live?.structure : undefined)

    const snapshot = snapshotLayoutReferences(references, live?.node?.id, liveStructure, referenceLimit)

    if (!snapshot.length && options.allowNoReferences !== true) root.NovaFlowUiDesignPromptPipeline.requireLayoutReferences(snapshot)

    const numbered = new Map()

    let occupied = 0

    references.forEach((ref, slot) => { if (ref?.dataUrl) numbered.set(slot + 1, ++occupied) })

    const prompt = String(state.prompt || '').replace(/(?:@?参考图|图)([1-9][0-9]*)/g, (token, number) => {

      if (!numbered.has(Number(number))) throw new Error(`参考图 ${number} 已移除，请更新提示词中的引用`)

      return '@参考图' + numbered.get(Number(number))

    })

    const originalRefs = assignExplicitReferenceRoles(snapshot, prompt)
    const refs = originalRefs.length ? root.NovaFlowUiDesignPromptPipeline.requireLayoutReferences(originalRefs) : []

    const layout = refs.find(ref => ref.uiLayoutId)

    return {

      uiCatalogEnabled: true, provider: state.provider || 'local', engine: ['grok','local'].includes(agentAnalysisEngine)?agentAnalysisEngine:analysisEngine(),
      // Compatibility only: the shared legacy UI optimizer must not mistake
      // an assistant-origin request for the separately priced UI workflow.
      foartUiContract: agentAnalysisEngine ? undefined : 'independent-ui-v263',
      targetEngine: (state.provider || 'local') === 'local' ? root.NovaFlowArtGenerateModels?.capabilityFor?.('local', state.mode, state)?.engine || '' : '',

      prompt, negativePrompt: String(state.negativePrompt || ''),

      preserveLayout: refs.length > 0 && !explicitlyChangesLayout(prompt),

      generationIntent: intent,

      editRegion,

      size: outputSize(state),

      structure: editRegion ? modelStructure({ ...outputSize(state), regions: [{ x: editRegion.x * outputSize(state).width, y: editRegion.y * outputSize(state).height, width: editRegion.width * outputSize(state).width, height: editRegion.height * outputSize(state).height, purpose: '本次选中的局部修改区域；其余区域保持' }] }) : modelStructure(layout?.uiStructure),

      references: refs.map((ref, index) => ({ ...ref, ...(ref.uiStructure ? { uiStructure: modelStructure(ref.uiStructure) } : {}), id: ref.id || `drawing-ref-${index}`, role: ref.uiLayoutId ? 'layout' : (ref.role || 'reference') })),
      ...(options.includeOriginalReferences === true ? { originalReferences: originalRefs.map((ref, index) => ({ ...ref, id: ref.id || `drawing-ref-${index}`, role: ref.uiLayoutId ? 'layout' : (ref.role || 'reference') })) } : {}),

      electronAPI: root.electronAPI, getSessionToken: mounted?.getSessionToken,

    }

  }

  function snapshotLayoutReferences(references, layoutId, structure, limit) {

    const refs=references.filter(ref=>ref?.dataUrl).map(ref=>({...ref}))

    const current=refs.findIndex(ref=>layoutId && ref.uiLayoutId===layoutId)

    if(current>=0 && structure?.regions?.length) {

      const create=root.NovaFlowUiDesignLayoutGuide?.createCleanLayoutGuide

      if(typeof create!=='function')throw new Error('布局图生成组件未就绪，本次未提交生成')

      const guide=create({width:structure.width,height:structure.height,blocks:structure.regions})

      if(!guide?.dataUrl)throw new Error('布局图未生成，本次未提交生成')

      refs[current]={...refs[current],uiLayoutId:layoutId,name:'布局参考.png',dataUrl:guide.dataUrl,width:structure.width,height:structure.height,role:'layout',uiStructure:copy(structure)}

    }

    if(refs.length>limit)throw new Error(`当前模型最多支持 ${limit} 张参考图${refs.some(ref=>ref.uiLayoutId)?'（包含自建布局图）':''}，请先移除多余图片`)

    return refs

  }

  async function prepare(context) {

    if (typeof context.isOwnerCurrent === 'function' && context.isOwnerCurrent() !== true) throw new Error('当前会话已变化，准备已停止')
    const repair = root.NovaFlowUiSmartSplit?.prepareRepair(context)

    if (repair) return repair

    if (preparation) throw new Error('正在理解 UI 设计需求')

    const controller = new AbortController(), session = mounted

    preparation = controller

    syncAnalysisSelectors()
    try {

      const originalPrompt = String(context.state.prompt || '')

      const originalSurface = context.generationSurface

      const input = inputFor(context)

      const selectedBase = input.editRegion ? input.references.find(ref => ref.role === 'layout') : null

      const revision = root.NovaFlowUiDesignPromptPipeline.key(input)

      function assertCurrent() {

        if (typeof context.isOwnerCurrent === 'function' && context.isOwnerCurrent() !== true) throw new Error('当前会话已变化，准备已停止')

        if (controller.signal.aborted || session !== mounted) throw new Error('任务已中止')

        const current = context.getCurrentContext ? context.getCurrentContext() : context

        if (originalSurface !== undefined && current.generationSurface !== originalSurface) throw new Error('生成页面已切换；旧设计任务未提交')

        if (root.NovaFlowUiDesignPromptPipeline.key(inputFor(current)) !== revision) throw new Error('参考图、设计要求、尺寸或选区已变化，请重新生成；旧结果未应用')

      }

      async function alive(task) {

        assertCurrent()

        let stop

        const stopped = new Promise((_, reject) => { stop = () => reject(new Error('任务已中止')); controller.signal.addEventListener('abort', stop, { once: true }) })

        try { const value = await Promise.race([Promise.resolve().then(task), stopped]); assertCurrent(); return value }

        finally { controller.signal.removeEventListener('abort', stop) }

      }

      if (!input.prompt.trim() && !input.references.length) throw new Error('请输入设计需求或添加参考图')



      const keys = ['mode', 'provider', 'cloudImageModel', 'width', 'height', 'count', 'nsfw', 'randomSeed', 'seed', 'loras', 'samplingOverrides', 'localTextQuality', 'localEditStrength', 'localQwen21Variant', 'negativePrompt', 'gptQualityImg2img', 'gptQualityTxt2img', 'gptSize', 'gptCustomWidth', 'gptCustomHeight', 'googleAspectRatioImg2img', 'googleAspectRatioTxt2img', 'googleResolution']

      const state = copy(Object.fromEntries(keys.filter(key => context.state[key] !== undefined).map(key => [key, context.state[key]])))

      state.nsfw = false

      state.uiRunIntent = input.generationIntent

      state.uiPreserveLayout = input.preserveLayout

      state.localDrawEngine = root.NovaFlowArtGenerateModels?.capabilityFor?.(state.provider, state.mode, state)?.engine || ''

      // A manual run draws from the user's own words under the interface rules: nothing reads the
      // references first and nothing is charged for it (Dylan, 2026-11-28). The edit model reads the
      // layout picture itself; reading and planning is 桃子's job, which hands over its own draft.
      // Only a caller that names an analysis engine itself (agentAnalysisEngine) still gets the read-and-plan step.
      const result = context.agentAnalysisEngine
        ? await root.NovaFlowUiDesignPromptPipeline.run({ id: 'ui-drawing', input, signal: controller.signal, assistant: root.NovaFlowUiDesignAssistantWorkflow })
        : { prompt: sayOnce(input.prompt).trim() || '根据参考图生成新的完整 UI 设计', negativePrompt: '', uiPlan: null }

      assertCurrent()

      if (input.targetEngine === 'qwen-2.1') {

        // Without a planner the wording alone says whether a whole-screen request keeps its content.
        const compiled = root.NovaFlowUiDesignPromptPipeline.compileQwenPlan(result, context.agentAnalysisEngine ? input : { ...input, prompt: sayOnce(input.prompt), ...(input.generationIntent === 'redesign' && restyleOnly(input.prompt) ? { generationIntent: 'style-transfer' } : {}) })

        const partial = !!input.editRegion && (compiled.plan.visualMode === 'partial' || compiled.plan.layoutMode === 'partial' || input.generationIntent === 'iteration')

        if (partial && !input.editRegion) throw new Error('请先在布局中选中要修改的区域')

        if (partial && (!selectedBase || compiled.references[0]?.id !== selectedBase.id || compiled.references[0]?.dataUrl !== selectedBase.dataUrl)) throw new Error('编译后的修改底图与选区绑定不匹配，请重新选区；任务未提交')

        const neutralize = partial && /替换|改成|换成|补回|重画|重新绘制|\b(?:replace|change .{0,60} to|turn .{0,60} into)\b/iu.test(input.prompt)

        const nativeEdit = partial ? { regions: [input.editRegion], baseSourceId: compiled.references[0].id, neutralizeConditioning: neutralize, fillColor: neutralize ? await alive(() => editReferenceFill(compiled.references[0], input.editRegion)) : 0x808080 } : null

        state.uiLayoutMode = compiled.plan.layoutMode

        state.uiNativeEditPrompt = true

        state.localUiEngine = input.targetEngine

        state.uiPreserveLayout = ['preserve', 'partial'].includes(compiled.plan.layoutMode)

        state.uiRunIntent = partial ? 'iteration' : compiled.plan.visualMode === 'theme-redesign' ? 'redesign' : compiled.plan.visualMode === 'create' ? 'redesign' : 'style-transfer'

        if (nativeEdit) { state.uiPreserveLayout = true; state.uiLayoutMode = 'partial' }
        else {
          // "只修改… / 其余不变" with no block picked: a whole-picture edit that keeps the rest
          if (state.uiLayoutMode === 'partial') state.uiLayoutMode = 'preserve'
          if (input.generationIntent === 'iteration') { state.uiRunIntent = 'style-transfer'; state.uiPreserveLayout = true }
        }

        const styleSamples = root.NovaFlowUiDesignStyleReference;

        if (!styleSamples?.prepare) throw new Error('风格参考处理器未加载，生成未提交');

        const fullDesignLanguage = !partial && root.NovaFlowUiDesignPromptPipeline.requestsFormRedesign?.(input) === true && !root.NovaFlowUiDesignPromptPipeline.requestsFormPreservation?.(input);

        const references = compiled.uiCatalog ? compiled.references : await alive(() => styleSamples.prepare(compiled.references, compiled.plan, { preservePageDesignLanguage: fullDesignLanguage }));

        if (controller.signal.aborted) throw new Error('生成已终止');

        assertCurrent()
        styleSamples.show(references);

        // A manual re-theme of a finished screen is written the way the theme runs settled it (see
        // FoartUiThemeSwitch.reskinFromRequest): layout kept, frames and buttons redrawn for the named
        // theme, clean finish, and sampled with real guidance. The compiled text stays for a planner's
        // answer, for a self-drawn layout picture (grey blocks are not a screen) and for a restyle.
        const reskin = root.FoartUiThemeSwitch?.reskinFromRequest
        const manualTheme = !context.agentAnalysisEngine && typeof reskin === 'function' && compiled.plan.layoutMode === 'preserve' && compiled.plan.visualMode === 'theme-redesign'
          && compiled.references.length > 0 && !compiled.references.some(ref => ref.uiLayoutId)
        let finalPrompt = compiled.prompt, finalNegative = input.negativePrompt || result.negativePrompt || ''
        if (manualTheme) {
          const many = compiled.references.length > 1
          const said = sayOnce(input.prompt).replace(/@参考图([1-9][0-9]*)/g, (token, number) => { const at = compiled.order.indexOf(Number(number)); return at < 0 ? token : many ? `<image${at + 1}>` : '图片' })
          finalPrompt = reskin({ request: said, image: many ? '<image1>' : '图片', roles: many ? compiled.prompt.split('。')[0] : '' })
          finalNegative = finalNegative || root.FoartUiThemeSwitch.LOCAL_THEME_NEGATIVE || ''
          // CFG 1 never evaluates the negative prompt and left re-themes flat; a CFG typed on the panel wins.
          const typed = state.samplingOverrides?.['qwen-2.1-turbo:img2img']?.cfg
          if (!(Number(typed) > 0)) state.samplingOverrides = { ...(state.samplingOverrides || {}), 'qwen-2.1-turbo:img2img': { ...(state.samplingOverrides?.['qwen-2.1-turbo:img2img'] || {}), cfg: root.FoartUiThemeSwitch.LOCAL_RESKIN_CFG || 2.5 } }
        }
        return { promptSnapshot: { prompt: finalPrompt, negativePrompt: finalNegative },

          references, sourceReferences: compiled.references, originalPrompt, optimizedPrompt: result.prompt, uiPlan: compiled.plan, analysisUiPlan:compiled.analysisPlan, uiCatalog:compiled.uiCatalog || null, nativeEdit, state, assertCurrent, store: session?.store }

      }

      const layoutText = input.structure.regions?.length ? `\n布局参考中的模块约束（只约束布局与功能，不把线框画入成品）：\n${JSON.stringify(input.structure)}` : ''

      const intentText = input.generationIntent === 'style-transfer'

        ? '本次是风格迁移：保留内容参考图的功能、文字、人物身份、姿势和物品；未要求改变的区域布局、网格行列及数量不变，只改变用户要求的画风、配色、材质和组件视觉。风格图只提供视觉语言，不带入它的内容或布局。'

        : input.generationIntent === 'iteration'

        ? '本次是局部修改，只修改用户指定部分，保留用户要求不变的区域。'

        : '本次是完整 UI 重新设计。参考图提供用户指定的布局、风格或素材，不是必须保留的原图。除用户明确要求保留的内容外，按目标主题重新设计背景、人物、符号、面板、按钮和装饰；不能只给原人物换衣服或只修改局部。'

      const designText = input.preserveLayout

        ? (input.generationIntent === 'style-transfer'

          ? result.prompt.match(/\[视觉规范\]([\s\S]*)/)?.[1]

          : result.prompt.match(/\[区域设计\]([\s\S]*)/)?.[1]) || result.prompt

        : result.prompt

      const prompt = [

        input.preserveLayout ? '编辑布局参考图中的 UI，在原位置逐区执行用户要求。' : '生成完整的 UI 界面设计图。',

        `用户原始需求（最高优先级）：${input.prompt || '根据参考图生成新的完整 UI 设计'}`,

        intentText,

        input.preserveLayout ? '布局硬约束：完整保留布局参考图的全部区域，包括人物展示区、图标区和底部操作区；相对位置、占比、顺序、叠放关系、图标网格行列数及控件数量不变。视觉重做不等于重新布局，不得删除区域或扩大图标区挤占人物区；按同一区域一一替换所有视觉。' : '',

        `视觉要求：\n${designText}`,

        layoutText,

        '执行优先级：用户原始需求 > 布局参考的功能、分布和数量 > 设计方案。方案中与用户需求冲突的原人物、旧主题、背景、图标或文案不应保留；用户要求不保留任何元素时，全部视觉元素都要重新设计，但未明确要求重排时仍保留布局。',

      ].filter(Boolean).join('\n\n')

      return {

        promptSnapshot: { prompt, negativePrompt: input.negativePrompt || result.negativePrompt || '' },

        references: input.references, originalPrompt, optimizedPrompt: result.prompt, state, assertCurrent,

        store: session?.store,

      }

    } finally { if (preparation === controller) preparation = null; syncAnalysisSelectors() }
  }

  function openAssistant() {

    const api = drawing()

    if (!api || api.state.running) return false

    api.capturePrompt()

    const context = () => ({ state: api.state, references: api.references(), referenceLimit: api.referenceLimit() })

    const input = inputFor(context())

    const textarea = root.document.querySelector('#novaflow-art-generate-workspace [data-novaflow-art-generate-prompt-kind="positive"] textarea')

    return root.NovaFlowUiDesignAssistantDialog.open({

      documentRef: root.document, workflow: root.NovaFlowUiDesignAssistantWorkflow, ...input,

      state: api.state, promptTextarea: textarea, getPrompt: () => api.state.prompt,

      getReferences: () => inputFor(context()).references, getStructureContext: () => inputFor(context()).structure,

      getInputRevision: () => root.NovaFlowUiDesignPromptPipeline.key(inputFor(context())),

      apply(result) {

        const slots = api.references().map((ref, index) => ref?.dataUrl ? index + 1 : null).filter(Boolean)

        api.state.prompt = result.prompt.replace(/@参考图([1-9][0-9]*)/g, (token, number) => slots[Number(number) - 1] ? '@参考图' + slots[Number(number) - 1] : token)

        if (!api.state.negativePrompt && result.negativePrompt) api.state.negativePrompt = result.negativePrompt

        mounted?.store.patchSettings({ assistantEngine: result.engine || input.engine })

        input.engine = result.engine || input.engine

        root.NovaFlowUiDesignPromptPipeline.remember('ui-drawing', input, result, inputFor(context()))

        api.render({ forceBottom: true })

        return true

      },

    })

  }

  function generationOptions(prepared) {

    if (!prepared?.uiPlan) return {}

    return { taskProfile: 'ui-design', ...(prepared.uiCatalog?.schema === 'nf.ui.structure-catalog.v1' && prepared.references?.length === 1 ? {uiApprovedCatalog:true} : {}), ...(prepared.nativeEdit ? { uiNativeEdit: copy(prepared.nativeEdit) } : {}), referenceRoles: prepared.uiPlan.references.map(ref => ({

      index: ref.index - 1, role: ref.role, sourceId: prepared.references[ref.index - 1]?.id,

    })) }

  }

  // Read the active drawing form without changing references, prompt content,
  // or preparing a generation. Blob URLs are materialised into private copies;
  // every async boundary rechecks the full UI project, selection and source.
  async function captureUiDraftSnapshot({requestId,requirements='',sourcePrompt,signal,referenceTransaction}={}) {
    const rt=root.__NovaFlowArtGenerate, pipeline=root.NovaFlowUiDesignPromptPipeline;
    if(!isActive()||!mounted||!rt?.captureContext||!rt?.capturePrompt||typeof pipeline?.key!=='function'||
      !root.crypto?.subtle||!root.FileReader||typeof requirements!=='string'||requirements.length>4000||
      (sourcePrompt!==undefined&&(typeof sourcePrompt!=='string'||!sourcePrompt.trim()||sourcePrompt.length>6000))||
      typeof requestId!=='string'||!/^[0-9a-f-]{36}$/i.test(requestId))throw new Error('UI 草稿上下文不可用，未提交。');
    if(referenceTransaction&&(!Object.isFrozen(referenceTransaction)||!Object.isFrozen(referenceTransaction.requestReferences)||
      !Array.isArray(referenceTransaction.requestReferences)||referenceTransaction.requestReferences.length<1||referenceTransaction.requestReferences.length>3||
      referenceTransaction.requestReferences.some(ref=>!Object.isFrozen(ref))||typeof referenceTransaction.apply!=='function'||
      typeof referenceTransaction.undo!=='function'||typeof referenceTransaction.isCurrent!=='function'||typeof referenceTransaction.cancel!=='function'))
      throw new Error('UI 参考图事务无法核验，未提交。');
    const draftStore=mounted.store, storeRevision=uiDraftRevisionFor(draftStore);
    const stateKeys=['provider','mode','prompt','negativePrompt','width','height','gptSize','gptCustomWidth','gptCustomHeight'];
    function read() {
      if(signal?.aborted||!isActive()||!mounted)throw new Error('UI 已变化，未提交。');
      rt.capturePrompt();
      const context=rt.captureContext();if(root.__NovaFlowArtGenerate!==rt||context?.generationSurface!=='ui'||context.state!==rt.state||context.state?.running===true||!Array.isArray(context.references))throw new Error('当前不是可编辑的 UI 绘图界面。');
      const state=Object.fromEntries(stateKeys.map(k=>[k,context.state?.[k]]));
      // Preserve existing UI reference metadata/structure in the local copy.
      // If it cannot be snapshotted, fail instead of silently dropping fields.
      const references=context.references.map(r=>r?copy(r):null);
      const selection=copy(mounted.editor?.getSelection?.()||null);
      const project=copy(mounted.store?.getState?.()?.project||null);
      if(!project)throw new Error('UI 项目状态无法确认，未提交。');
      if(!Number.isSafeInteger(context.routeRevision))throw new Error('UI 页面状态无法核验，请重新打开后重试');
      return {state,references,referenceLimit:context.referenceLimit,routeRevision:context.routeRevision,selection,project};
    }
    const initial=read(),binding=JSON.stringify(initial),initialStoreRevision=storeRevision.value;
    let phase='preview',expectedPrompt=initial.state.prompt,expectedNegative=initial.state.negativePrompt;
    const stillCurrent=()=>{try{if(mounted?.store!==draftStore||storeRevision.value!==initialStoreRevision)return false;
      const now=read();if(now.state.prompt!==expectedPrompt||now.state.negativePrompt!==expectedNegative)return false;
      if(referenceTransaction&&phase==='applied'){
        if(referenceTransaction.isCurrent()!==true)return false;
        now.references=initial.references;
      }
      now.state.prompt=initial.state.prompt;now.state.negativePrompt=initial.state.negativePrompt;
      return mounted?.store===draftStore&&storeRevision.value===initialStoreRevision&&JSON.stringify(now)===binding;}catch{return false;}};
    const ensure=()=>{if(!stillCurrent())throw new Error('UI 项目、选区或参考图已变化，未提交。');};
    const refs=[];let bytes=0;
    const selectedReferences=referenceTransaction?referenceTransaction.requestReferences:initial.references;
    if(referenceTransaction&&initial.selection?.kind&&initial.selection.kind!=='none')throw new Error('请先清除局部选区再使用对话参考图，未提交。');
    for(const ref of selectedReferences) {
      if(!ref){refs.push(null);continue;}
      const url=ref.dataUrl||ref.imageUrl;
      if(!url)throw new Error('参考图不可读取，未提交。');
      let dataUrl=url;
      if(url.startsWith('blob:')) {
        const response=await root.fetch(url);ensure();if(!response.ok)throw new Error('参考图无法读取，未提交。');
        const blob=await response.blob();ensure();if(!/^image\/(png|jpeg|webp)$/.test(blob.type)||blob.size>20*1024*1024)throw new Error('参考图格式或大小不支持，未提交。');
        dataUrl=await new Promise((resolve,reject)=>{const reader=new root.FileReader();reader.onerror=()=>reject(new Error('参考图无法读取，未提交。'));reader.onload=()=>resolve(reader.result);reader.readAsDataURL(blob);});ensure();
      }
      const match=typeof dataUrl==='string'&&/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
      if(!match||match[1].length%4)throw new Error('参考图格式不支持，未提交。');
      bytes+=match[1].length/4*3-(match[1].endsWith('==')?2:match[1].endsWith('=')?1:0);
      refs.push({...ref,dataUrl});
    }
    if(refs.filter(Boolean).length>3||bytes>20*1024*1024)throw new Error('UI 草稿最多 3 张参考图，合计不超过 20 MiB，未提交。');
    ensure();
    const selectedState=sourcePrompt===undefined?initial.state:{...initial.state,prompt:sourcePrompt};
    const input=inputFor({state:selectedState,references:refs,referenceLimit:initial.referenceLimit,selection:initial.selection},{includeOriginalReferences:true,bindingReferences:initial.references,allowNoReferences:true});
    const references=input.originalReferences.map(({id,role,uiLayoutId,dataUrl})=>({id,role,...(uiLayoutId?{uiLayoutId}:{}),dataUrl}));
    let finalBytes=0;
    for(const reference of references){const m=/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(reference.dataUrl||'');
      if(!m||m[1].length%4)throw new Error('UI 参考图格式不支持，未提交。');
      finalBytes+=m[1].length/4*3-(m[1].endsWith('==')?2:m[1].endsWith('=')?1:0);}
    if(references.length>3||finalBytes>20*1024*1024)throw new Error('UI 草稿最多 3 张参考图，含布局引导图，合计不超过 20 MiB，未提交。');
    const hash=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(binding));ensure();
    const revision=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
    const requireConfirmation=options=>{if(options?.userConfirmed!==true||typeof options.bindingCurrent!=='function'||options.bindingCurrent()!==true||!stillCurrent())throw new Error('账号、模型、UI 工程或提示词已变化，未应用。');};
    function requireNegativeSupport(negativePrompt){
      if(!negativePrompt.trim())return;
      const capability=root.NovaFlowArtGenerateModels?.capabilityFor?.(rt.state.provider,rt.state.mode,{...rt.state,nsfw:false});
      if(capability?.negativePrompt!==true)throw new Error('当前生成模型不支持负面提示词，草稿未应用；请更换支持负面提示词的模型或保留草稿。');
    }
    function setPromptPair(prompt,negativePrompt){
      if(typeof rt.render!=='function')throw new Error('UI 提示词输入框不可用，未应用。');
      const beforePrompt=expectedPrompt,beforeNegative=expectedNegative;
      try {
        rt.state.prompt=prompt;rt.state.negativePrompt=negativePrompt;
        expectedPrompt=prompt;expectedNegative=negativePrompt;
        rt.render({forceBottom:true});
        if(!stillCurrent())throw new Error('UI 提示词状态已变化，请检查输入框。');
      } catch (error) {
        // Roll back only our own synchronous write, never a later user edit.
        if(root.__NovaFlowArtGenerate===rt&&mounted?.store===draftStore&&storeRevision.value===initialStoreRevision&&
          rt.state.prompt===prompt&&rt.state.negativePrompt===negativePrompt){
          rt.state.prompt=beforePrompt;rt.state.negativePrompt=beforeNegative;
          try{rt.render({forceBottom:true});}catch{}
        }
        expectedPrompt=beforePrompt;expectedNegative=beforeNegative;
        throw error;
      }
    }
    const applyDraft=async(draft,options)=>{
      if(phase!=='preview'||!draft||typeof draft!=='object'||typeof draft.prompt!=='string'||!draft.prompt.trim()||draft.prompt.length>30000||typeof draft.negativePrompt!=='string'||draft.negativePrompt.length>15000)throw new Error('UI 草稿无效或已使用。');
      if(String(initial.state.negativePrompt||'').trim()&&!draft.negativePrompt.trim())throw new Error('草稿缺少原有负面约束，未应用。');
      requireConfirmation(options);requireNegativeSupport(draft.negativePrompt);
      if(referenceTransaction){
        if(typeof rt.render!=='function')throw new Error('UI 提示词输入框不可用，未应用。');
        try{
          referenceTransaction.apply({prompt:draft.prompt,negativePrompt:draft.negativePrompt});
          phase='applied';expectedPrompt=draft.prompt;expectedNegative=draft.negativePrompt;
          rt.render({forceBottom:true});
          if(!stillCurrent())throw new Error('UI 提示词或参考图状态已变化，请检查页面。');
        }catch(error){
          if(referenceTransaction.isCurrent()===true){try{referenceTransaction.undo();rt.render({forceBottom:true});}catch{}}
          phase='closed';expectedPrompt=initial.state.prompt;expectedNegative=initial.state.negativePrompt;throw error;
        }
      }else{setPromptPair(draft.prompt,draft.negativePrompt);phase='applied';}
      return {phase};
    };
    const undoDraft=async(options)=>{
      if(phase!=='applied')throw new Error('UI 草稿没有可撤销的应用。');
      requireConfirmation(options);
      if(referenceTransaction){referenceTransaction.undo();expectedPrompt=initial.state.prompt;expectedNegative=initial.state.negativePrompt;phase='undone';rt.render({forceBottom:true});if(!stillCurrent())throw new Error('撤销后 UI 状态无法确认，请检查页面。');}
      else{setPromptPair(initial.state.prompt,initial.state.negativePrompt);phase='undone';}
      return {phase};
    };
    const cancelDraft=()=>{if(phase!=='preview')return false;phase='closed';return referenceTransaction?referenceTransaction.cancel():true;};
    return {request:{requestId,revision,prompt:sourcePrompt===undefined?input.prompt:sourcePrompt,requirements,negativePrompt:input.negativePrompt,generationIntent:input.generationIntent,preserveLayout:input.preserveLayout,size:input.size,structure:input.structure,references},isCurrent:stillCurrent,applyDraft,undoDraft,cancelDraft};
  }

  function recordResult(result, prepared) {

    prepared.store?.addResult({ ...result, dataUrl: result.imageUrl, originalUserPrompt: prepared.originalPrompt, optimizedPrompt: prepared.optimizedPrompt, uiPlan: prepared.uiPlan || null, analysisUiPlan:prepared.analysisUiPlan || null, uiCatalog:prepared.uiCatalog || null, referenceTreatments:(prepared.references || []).map(ref=>ref.uiReferenceTreatment).filter(Boolean) })

  }

  root.NovaFlowUiDesignDrawing = Object.freeze({ mount, isActive, capturePromptSourceGuard, preflightSelectedIntent, shouldPrepare, renderAnalysisSelector, inputFor, selectedEditRegion, snapshotLayoutReferences, captureUiDraftSnapshot, prepare, openAssistant, recordResult, generationOptions,
    syncOutputSize() { mounted?.syncSize() },
    agentSelection: () => mounted?.editor?.getSelection?.() || null,
    selectAgentBlock(id) { if(!mounted)throw Error('请先打开UI设计');return mounted.editor.selectBlock(id) },
    requestIntent,

    cancelPreparation() { if (!preparation) return false; preparation.abort(); return true },

  })

})(typeof window !== 'undefined' ? window : globalThis)

