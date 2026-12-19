// What 桃子 knows about a project file handed to it: a Photoshop file (layers and groups, read by foart-psd-reader.js)
// and a Spine project (the .json with its .atlas and atlas pages). Reading happens in the page; nothing is uploaded.
//   FoartXiaotaoFiles.spineSummary(jsonText, atlasText) -> { ok, text, animations, slots, ... }
//   FoartXiaotaoFiles.describe(item, siblings)          -> a short text for one staged file, '' when it is not a project
;(function (root) {
  'use strict'
  const baseOf = (name) => String(name || '').replace(/\.[^.]+$/, '')
  const extOf = (name) => (String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || ''
  const round = (value) => Math.round(value * 100) / 100

  /** Atlas text -> its page file names and how many regions it holds. */
  function atlasPages(text) {
    const pages = []; let regions = 0, expectPage = true
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trim()
      if (!line) { expectPage = true; continue }
      if (expectPage) { pages.push(line); expectPage = false; continue }
      if (!line.includes(':')) regions++
    }
    return { pages, regions }
  }

  /** Longest time written anywhere in one animation. */
  function animationSeconds(animation) {
    let end = 0
    const visit = (node) => {
      if (Array.isArray(node)) { for (const item of node) visit(item); return }
      if (!node || typeof node !== 'object') return
      if (typeof node.time === 'number' && node.time > end) end = node.time
      for (const key of Object.keys(node)) if (key !== 'time') visit(node[key])
    }
    visit(animation)
    return end
  }

  function spineSummary(jsonText, atlasText, limit = 1600) {
    let data = null
    try { data = JSON.parse(String(jsonText || '')) } catch { return { ok: false, text: '' } }
    if (!data || typeof data !== 'object' || !data.skeleton || !Array.isArray(data.bones)) return { ok: false, text: '' }
    const slots = Array.isArray(data.slots) ? data.slots : []
    const skins = Array.isArray(data.skins) ? data.skins.map(skin => skin?.name).filter(Boolean) : Object.keys(data.skins || {})
    const animations = Object.entries(data.animations || {}).map(([name, animation]) => {
      // a slot whose pictures are swapped three times or more is a frame sequence
      const sequences = Object.entries(animation?.slots || {}).map(([slot, lines]) => ({ slot, frames: (lines?.attachment || []).filter(key => key && key.name).length })).filter(row => row.frames >= 3)
      return { name, seconds: round(animationSeconds(animation)), sequences }
    })
    const atlas = atlasText ? atlasPages(atlasText) : null
    const size = data.skeleton.width && data.skeleton.height ? '，画面 ' + Math.round(data.skeleton.width) + '×' + Math.round(data.skeleton.height) : ''
    let text = 'Spine 工程（版本 ' + (data.skeleton.spine || '未知') + size + '）：' + data.bones.length + ' 根骨骼、' + slots.length + ' 个插槽' +
      (skins.length ? '、皮肤 ' + skins.slice(0, 8).join(' / ') : '') + (atlas ? '；图集 ' + atlas.pages.length + ' 页、' + atlas.regions + ' 张小图' : '；没有带图集')
    text += '\n插槽：' + slots.slice(0, 24).map(slot => slot.name + (slot.blend && slot.blend !== 'normal' ? '(' + slot.blend + ')' : '')).join('、') + (slots.length > 24 ? ' …共 ' + slots.length + ' 个' : '')
    for (const animation of animations.slice(0, 20)) {
      text += '\n动画 ' + animation.name + '：' + animation.seconds + ' 秒' + (animation.sequences.length ? '，序列帧 ' + animation.sequences.map(row => row.slot + ' ' + row.frames + ' 帧').join('、') : '')
    }
    if (animations.length > 20) text += '\n…共 ' + animations.length + ' 个动画'
    return { ok: true, text: text.slice(0, limit), version: String(data.skeleton.spine || ''), bones: data.bones.length, slots: slots.map(slot => slot.name), skins, animations, atlas }
  }

  /** Read one staged file. PSD -> { kind:'psd', doc, text }; Spine json -> { kind:'spine', text }; atlas -> its pages. */
  async function describe(file, siblings = []) {
    const ext = extOf(file?.name)
    if (ext === 'psd' || ext === 'psb') {
      if (!root.FoartPsd) return { kind: 'psd', text: '', error: 'PSD 读取模块未加载' }
      try { const doc = await root.FoartPsd.read(file); return { kind: 'psd', doc, text: root.FoartPsd.summary(doc) } }
      catch (error) { return { kind: 'psd', text: '', error: String(error?.message || error) } }
    }
    // a Word requirements document: its headings, paragraphs and tables as text (foart-docx-reader.js)
    if (['txt','md','csv'].includes(ext)) {
      try {
        const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()).trim()
        if (!text || text.includes('\0')) throw Error()
        return {kind:'doc',text:text.slice(0,6000),headings:[text.split(/\r?\n/)[0].slice(0,60)]}
      } catch {return {kind:'doc',text:'',error:'请使用有正文的 UTF-8 文本'}}
    }
    if (ext === 'docx') {
      if (!root.FoartDocx) return { kind: 'doc', text: '', error: 'Word 文档读取模块未加载' }
      try { const doc = await root.FoartDocx.read(file, { limit: 6000 }); return { kind: 'doc', text: 'Word 文档（' + doc.headings.length + ' 个标题）：\n' + doc.text, headings: doc.headings } }
      catch (error) { return { kind: 'doc', text: '', error: String(error?.message || error) } }
    }
    if (ext === 'atlas') { const pages = atlasPages(await file.text()); return { kind: 'atlas', text: '', atlasPages: pages.pages, regions: pages.regions } }
    if (ext === 'json') {
      const base = baseOf(file.name).toLowerCase()
      const atlasFile = siblings.find(item => extOf(item?.name) === 'atlas' && baseOf(item.name).toLowerCase() === base)
      const summary = spineSummary(await file.text(), atlasFile ? await atlasFile.text() : '')
      if (!summary.ok) return { kind: '', text: '' }
      // layer by layer (how many layers each animation has, frames, loop, blend, size, bone moves): what a new set is modelled on
      const layers = root.FoartSetPlan?.referenceBreakdown ? root.FoartSetPlan.referenceBreakdown(await file.text()) : null
      return { kind: 'spine', text: summary.text + (layers?.ok && layers.text ? ('\n逐层：\n' + layers.text).slice(0, 1400) : ''), spine: summary, layers: layers?.animations || [] }
    }
    return { kind: '', text: '' }
  }

  root.FoartXiaotaoFiles = Object.freeze({ spineSummary, atlasPages, describe })
})(typeof window === 'undefined' ? globalThis : window)
