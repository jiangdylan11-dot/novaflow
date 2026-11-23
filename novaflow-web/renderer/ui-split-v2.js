// 美工 → UI → 拆图: two buttons.
//   粗拆: the screen on the board → one layer per object (background, plates, buttons, symbols, figures).
//   细拆: the layers picked in the layer list → each taken apart further (frame / figure / lettering, plate / button / lettering).
// Both are done by a compute node (prompt_assistant/ui_split_v2); this file only asks and imports the answer.
;(function (root) {
  'use strict'
  const ACTION = 'ui-split-v2'
  const originals = new Map()            // split set id → the screen it was split from (细拆 reads the screen, not the rebuilt picture)

  function projectFrom(size, layers, extra) {
    return { version: 1, width: size[0], height: size[1], ...extra,
      layers: layers.map((layer, index) => ({ id: 'uisplit_' + Date.now().toString(36) + '_' + index, type: 'image', kind: index === 0 && layer.group === '' && layer.name === '背景' ? 'background' : 'asset',
        name: layer.name, x: layer.x, y: layer.y, width: layer.width, height: layer.height, dataUrl: layer.dataUrl, uiSplitV2: { group: layer.group || '' } })) }
  }

  function mount({ leftHost, onOpen }) {
    const doc = leftHost.ownerDocument, bridge = () => root.NovaFlowSpineSplitBridge, accordion = root.NovaFlowLeftPanelAccordion
    const panel = doc.createElement('section')
    panel.className = 'nf-panel'
    panel.setAttribute('data-novaflow-ui-smart-split', '1')
    Object.assign(panel.style, accordion.panelStyle())
    const add = (parent, tag, text) => { const node = doc.createElement(tag); node.textContent = text; parent.append(node); return node }
    // header, body and buttons are built the way the other 美工 panels build theirs
    const header = add(panel, 'button', '')
    header.type = 'button'; header.className = 'nf-panel-header'; header.setAttribute('aria-expanded', 'false')
    Object.assign(header.style, accordion.headerStyle(false))
    const title = add(header, 'span', ''); Object.assign(title.style, accordion.titleStyle())
    const icon = add(title, 'i', ''); icon.className = 'fas fa-layer-group'; Object.assign(icon.style, accordion.iconStyle())
    Object.assign(add(title, 'span', '拆图').style, accordion.labelStyle())
    const arrow = add(header, 'i', ''); arrow.className = accordion.chevronClass(false); Object.assign(arrow.style, accordion.chevronStyle())
    const body = add(panel, 'div', '')
    body.className = 'nf-panel-body'; Object.assign(body.style, accordion.bodyStyle(false))
    let open = false
    const button = text => {
      const b = add(body, 'button', text); b.type = 'button'; b.setAttribute('data-foart-action', 'neutral')
      Object.assign(b.style, { width: '100%', minWidth: '0', height: '30px', minHeight: '30px', boxSizing: 'border-box', padding: '6px 8px', border: '1px solid #343434', borderRadius: '6px', color: '#e9e9e9', background: '#262626', fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap' })
      return b
    }
    const coarse = button('界面拆分'), fine = button('对象拆分')
    const status = add(body, 'div', '')
    Object.assign(status.style, { color: '#aaa', fontSize: '11px', lineHeight: '1.5', textAlign: 'left' })
    const HINT = '请先把一张 UI 原图放到画板'
    let busy = null, disposed = false
    // sync() runs on every change the page observes in this column, so nothing here may write a value that is already there
    const put = (style, key, value) => { if (style[key] !== value) style[key] = value }
    const say = text => { text = text || ''; if (status.textContent !== text) status.textContent = text; put(status.style, 'display', text ? '' : 'none') }

    function state() { return bridge()?.getState?.() || null }
    function screen() {
      const s = state()
      if (!s?.source?.dataUrl || !s.sourceSize) return null
      return { dataUrl: s.source.dataUrl, width: s.sourceSize.width, height: s.sourceSize.height, setId: s.activeSplitSetId || '' }
    }
    function picked() {
      const s = state()
      const ids = new Set(s?.selectedPartIds || [])
      // the background is never taken apart (after a 粗拆 it is the layer the list selects by itself)
      return (s?.parts || []).filter(part => part && ids.has(part.id) && (part.imageDataUrl || part.dataUrl) && part.metadata?.legacyUiLayer?.kind !== 'background')
    }
    function sync() {
      const active = leftHost.getAttribute('data-psd-fusion-ui') === '1'
      put(panel.style, 'display', active ? '' : 'none')
      if (active && panel.parentElement !== leftHost) leftHost.append(panel)
      const now = screen()
      for (const [b, off] of [[coarse, !!busy || !now], [fine, !!busy || !now || !picked().length]]) {
        if (b.disabled !== off) b.disabled = off
        put(b.style, 'opacity', off ? '0.45' : '1'); put(b.style, 'cursor', off ? 'default' : 'pointer')
      }
      if (!busy && (!status.textContent || status.textContent === HINT)) say(now ? '' : HINT)
    }
    async function ask(mode, payload, message) {
      const controller = new AbortController()
      const requestId = root.crypto?.randomUUID?.() || ('uisplit-' + Date.now().toString(36) + Math.random().toString(36).slice(2))
      const card = bridge().beginExternalBusy({ action: ACTION, message, detail: '', onStop: () => { controller.abort(); void Promise.resolve(root.electronAPI.promptAssistantCancelRequest?.({ requestId })).catch(() => {}) } })
      busy = card; sync()
      try {
        const sent = await root.electronAPI.promptAssistantReverseImagePrompt({ surface: 'ui-design', purpose: 'ui-layer-split', visualSchema: 'nf.ui.layers.v1', mode, requestId, ...payload })
        const data = sent?.data || sent
        if (controller.signal.aborted) throw Object.assign(new Error('已取消'), { quiet: true })
        if (sent?.ok === false || data?.visualSchema !== 'nf.ui.layers.v1' || !Array.isArray(data.layers) || !data.layers.length) {
          throw new Error(sent?.code === 'ui-split-node-unavailable' || sent?.errorCode === 'ui-split-node-unavailable' ? '当前没有可用的拆图节点' : (sent?.error || data?.error || '拆图没有结果'))
        }
        return data
      } finally { card.end(); busy = null; if (!disposed) sync() }
    }
    function fail(error) { if (!disposed) say(error?.quiet ? '' : (error?.message || String(error))) }

    coarse.onclick = async () => {
      if (busy) return
      const now = screen()
      if (!now) return say(HINT)
      say('')
      try {
        const data = await ask('coarse-v2', { images: [{ name: 'ui.png', role: 'source', dataUrl: now.dataUrl }] }, '正在界面拆分，约需 3 分钟')
        const result = await bridge().importUiLayerProject(projectFrom(data.size || [now.width, now.height], data.layers, { uiSplitV2: { mode: 'coarse' } }), { name: 'UI 界面拆分', activate: true })
        if (result?.setId) originals.set(result.setId, now.dataUrl)
        say('已拆出 ' + data.layers.length + ' 个图层。在图层列表点选要做对象拆分的图层，再点“对象拆分”。')
      } catch (error) { fail(error) }
    }
    fine.onclick = async () => {
      if (busy) return
      const s = state(), now = screen(), parts = picked()
      if (!now || !parts.length) return say('请先在图层列表点选要做对象拆分的图层')
      say('')
      try {
        const original = originals.get(s.activeSplitSetId) || now.dataUrl
        const pick = parts.map(part => ({ id: part.id, name: part.name || part.label || '图层', group: part.metadata?.legacyUiLayer?.uiSplitV2?.group || part.uiSplitV2?.group || '界面',
          x: Math.round(part.x), y: Math.round(part.y), dataUrl: part.imageDataUrl || part.dataUrl }))
        const data = await ask('fine-v2', { images: [{ name: 'ui.png', role: 'source', dataUrl: original }], pick: pick.map(({ id, ...rest }) => rest) }, '正在对象拆分 ' + pick.length + ' 个图层，每个约 1 分钟')
        // the picked layers are replaced, in place, by what they were taken apart into; everything else stays
        const bySource = new Map()
        for (const layer of data.layers) for (const index of (layer.source || [])) { if (!bySource.has(index)) bySource.set(index, []); bySource.get(index).push(layer); break }
        const replaced = new Map(pick.map((p, index) => [p.id, bySource.get(index) || null]))
        const layers = []
        for (const part of (s.parts || []).slice().sort((a, b) => (a.layer || 0) - (b.layer || 0))) {
          const next = replaced.get(part.id)
          if (next) { for (const layer of next) layers.push({ ...layer, name: (part.name || '图层') + ' / ' + layer.name }) }
          else layers.push({ name: part.name || part.label || '图层', group: part.metadata?.legacyUiLayer?.uiSplitV2?.group || '', x: part.x, y: part.y, width: part.width, height: part.height, dataUrl: part.imageDataUrl || part.dataUrl })
        }
        const done = pick.filter(p => replaced.get(p.id)).length
        if (!done) throw new Error('这些图层没有可拆分的内容')
        const result = await bridge().importUiLayerProject(projectFrom([now.width, now.height], layers, { uiSplitV2: { mode: 'fine' } }), { name: 'UI 对象拆分', activate: true })
        if (result?.setId) originals.set(result.setId, original)
        say('已完成 ' + done + ' 个图层的对象拆分' + (done < pick.length ? '，另有 ' + (pick.length - done) + ' 个没有可拆分的内容' : '') + '。')
      } catch (error) { fail(error) }
    }
    header.onclick = () => { open = !open; if (open) onOpen?.(); accordion.syncExpanded(panel, header, body, arrow, open); sync() }
    const unsubscribe = bridge()?.subscribeSourceResources?.(sync)
    const tick = root.setInterval(() => { if (open) sync() }, 600)      // the picked layers change without a resource event
    sync()
    return { sync, destroy() { disposed = true; root.clearInterval(tick); unsubscribe?.(); panel.remove() } }
  }
  root.NovaFlowUiSplitV2 = Object.freeze({ mount, projectFrom })
})(typeof window === 'undefined' ? globalThis : window)
