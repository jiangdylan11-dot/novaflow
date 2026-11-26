// 美工 → 拆图 → 界面拆分 / 对象拆分. The two buttons are rows of the drawing column's 拆图 group
// (spine-split-runtime.js); this file only asks the compute node and imports the answer.
//   界面拆分: the screen on the board → one layer per object (background, plates, buttons, symbols, figures).
//   对象拆分: the layers picked in the layer list → each taken apart further (frame / figure / lettering, plate / button / lettering).
// Both are done by a compute node (prompt_assistant/ui_split_v2).
;(function (root) {
  'use strict'
  const ACTION = 'ui-split-v2'
  const HINT = '请先把一张 UI 原图放到画板'
  const originals = new Map()            // split set id → the screen it was split from (对象拆分 reads the screen, not the rebuilt picture)
  let busy = null

  function projectFrom(size, layers, extra) {
    return { version: 1, width: size[0], height: size[1], ...extra,
      layers: layers.map((layer, index) => ({ id: 'uisplit_' + Date.now().toString(36) + '_' + index, type: 'image', kind: index === 0 && layer.group === '' && layer.name === '背景' ? 'background' : 'asset',
        name: layer.name, x: layer.x, y: layer.y, width: layer.width, height: layer.height, dataUrl: layer.dataUrl, uiSplitV2: { group: layer.group || '' } })) }
  }

  const bridge = () => root.NovaFlowSpineSplitBridge
  const state = () => bridge()?.getState?.() || null
  function screen() {
    const s = state()
    if (!s?.source?.dataUrl || !s.sourceSize) return null
    return { dataUrl: s.source.dataUrl, width: s.sourceSize.width, height: s.sourceSize.height, setId: s.activeSplitSetId || '' }
  }
  function picked() {
    const s = state()
    const ids = new Set(s?.selectedPartIds || [])
    // the background is never taken apart (after a 界面拆分 it is the layer the list selects by itself)
    return (s?.parts || []).filter(part => part && ids.has(part.id) && (part.imageDataUrl || part.dataUrl) && part.metadata?.legacyUiLayer?.kind !== 'background')
  }
  async function ask(mode, payload, message) {
    const controller = new AbortController()
    const requestId = root.crypto?.randomUUID?.() || ('uisplit-' + Date.now().toString(36) + Math.random().toString(36).slice(2))
    const card = bridge().beginExternalBusy({ action: ACTION, message, detail: '', onStop: () => { controller.abort(); void Promise.resolve(root.electronAPI.promptAssistantCancelRequest?.({ requestId })).catch(() => {}) } })
    busy = card
    try {
      const sent = await root.electronAPI.promptAssistantReverseImagePrompt({ surface: 'ui-design', purpose: 'ui-layer-split', visualSchema: 'nf.ui.layers.v1', mode, requestId, ...payload })
      const data = sent?.data || sent
      if (controller.signal.aborted) throw Object.assign(new Error('已取消'), { quiet: true })
      if (sent?.ok === false || data?.visualSchema !== 'nf.ui.layers.v1' || !Array.isArray(data.layers) || !data.layers.length) {
        throw new Error(sent?.code === 'ui-split-node-unavailable' || sent?.errorCode === 'ui-split-node-unavailable' ? '当前没有可用的拆图节点' : (sent?.error || data?.error || '拆图没有结果'))
      }
      return data
    } finally { card.end(); busy = null }
  }

  async function coarse(say) {
    const now = screen()
    if (!now) return say(HINT, true)
    say('')
    const data = await ask('coarse-v2', { images: [{ name: 'ui.png', role: 'source', dataUrl: now.dataUrl }] }, '正在界面拆分，约需 3 分钟')
    const result = await bridge().importUiLayerProject(projectFrom(data.size || [now.width, now.height], data.layers, { uiSplitV2: { mode: 'coarse' } }), { name: 'UI 界面拆分', activate: true })
    if (result?.setId) originals.set(result.setId, now.dataUrl)
    say('已拆出 ' + data.layers.length + ' 个图层。在图层列表点选要做对象拆分的图层，再点“对象拆分”。')
  }
  async function fine(say) {
    const s = state(), now = screen(), parts = picked()
    if (!now) return say(HINT, true)
    if (!parts.length) return say('请先在图层列表点选要做对象拆分的图层', true)
    say('')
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
  }

  // mode: 'coarse' | 'fine'. say(text, isError) writes the drawing column's message line.
  async function run(mode, say = () => {}) {
    if (busy) return
    try { await (mode === 'fine' ? fine : coarse)(say) }
    catch (error) { if (!error?.quiet) say(error?.message || String(error), true); else say('') }
  }

  root.NovaFlowUiSplitV2 = Object.freeze({ run, projectFrom })
})(typeof window === 'undefined' ? globalThis : window)
