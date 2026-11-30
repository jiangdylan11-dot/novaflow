// 整套动画特效的「清单」（2026-11-30）。用户给需求文档 + PSD（+ 参考工程），桃子先出一张清单，用户点一次开始，
// 后面软件照清单逐项做。这里是清单要用到的三件事，都不调模型：
//   referenceBreakdown  把参考 Spine 工程逐层拆开（每个动画几层、各层帧数 / 时长 / 循环 / 混合 / 尺寸 / 骨骼动作）
//   judgeScale          PSD 要不要缩、缩多少：按文件名、文档分辨率、适配区图层、参考工程来判断，依据打架就问一句
//   checkPlan           模型写回来的清单是不是能照着做（种类、层、图层路径、英文描述…），不合格的逐条说出原因
;(function (root) {
  'use strict'
  const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n
  const skinsOf = (json) => (Array.isArray(json.skins) ? json.skins : Object.entries(json.skins || {}).map(([name, attachments]) => ({ name, attachments })))

  // ---- 参考工程逐层拆 ------------------------------------------------------------------------------------------
  function referenceBreakdown(jsonText, name = '') {
    let json = jsonText
    if (typeof jsonText === 'string') { try { json = JSON.parse(jsonText) } catch { return { ok: false, text: '', animations: [] } } }
    if (!json || !Array.isArray(json.bones) || !Array.isArray(json.slots)) return { ok: false, text: '', animations: [] }
    const atts = new Map()
    for (const skin of skinsOf(json)) for (const [slot, list] of Object.entries(skin.attachments || {})) for (const [n, a] of Object.entries(list || {})) if (!atts.has(slot + '\n' + n)) atts.set(slot + '\n' + n, a)
    const boneOf = new Map(json.slots.map((s) => [s.name, s.bone]))
    const animations = Object.entries(json.animations || {}).map(([animation, a]) => {
      let end = 0
      for (const group of [a.bones, a.slots]) for (const lines of Object.values(group || {})) for (const line of Object.values(lines || {})) for (const k of line || []) end = Math.max(end, k.time || 0)
      const layers = []
      for (const slot of json.slots) {
        const lines = (a.slots || {})[slot.name] || {}, keys = (lines.attachment || []).filter((k) => k && k.name)
        const names = [...new Set(keys.map((k) => k.name))]
        const moves = Object.keys((a.bones || {})[boneOf.get(slot.name)] || {})
        const shown = names.length || (slot.attachment && !(lines.attachment || []).some((k) => (k.time || 0) === 0 && k.name == null))
        if (!shown && !moves.length && !lines.rgba) continue
        if (!names.length && !moves.length && !lines.rgba && !slot.attachment) continue
        const first = atts.get(slot.name + '\n' + (names[0] || slot.attachment)) || {}
        const sequence = names.length >= 3
        const all = lines.attachment || [], last = all[all.length - 1]
        layers.push({
          slot: slot.name, blend: slot.blend || 'normal', kind: sequence ? 'sequence' : 'picture', frames: sequence ? names.length : names.length || 1,
          seconds: sequence ? round((keys[keys.length - 1].time || 0) - (keys[0].time || 0) + (keys.length > 1 ? (keys[1].time || 0) - (keys[0].time || 0) : 0)) : round(end),
          loop: Boolean(sequence && last && last.name && last.name === keys[0].name && all.length > names.length),
          width: Math.round(first.width || 0), height: Math.round(first.height || 0), moves, fades: Boolean(lines.rgba),
        })
      }
      return { name: animation, seconds: round(end), layers }
    }).filter((a) => a.layers.length)
    const MOVE = { translate: '位移', rotate: '旋转', scale: '缩放', shear: '斜切' }
    const lines = animations.map((a) => '动画 ' + a.name + '（' + a.seconds + ' 秒，' + a.layers.length + ' 层）：' + a.layers.map((l) =>
      l.slot + '=' + (l.kind === 'sequence' ? '序列 ' + l.frames + ' 帧' + (l.loop ? ' 循环' : ' 一次') : '单图') + (l.blend !== 'normal' ? ' ' + l.blend : '') + (l.width ? ' ' + l.width + '×' + l.height : '') +
      (l.moves.length ? ' ' + l.moves.map((m) => MOVE[m] || m).join('+') : '') + (l.fades ? ' 透明度' : '')).join('；'))
    return { ok: true, name, animations, text: (name ? '参考工程 ' + name + '\n' : '') + lines.join('\n') }
  }

  // ---- 输出倍率 ------------------------------------------------------------------------------------------------
  /**
   * psds: [{ name, width, height, zone?: { width, height } }]  zone = 适配区 / 安全区图层里透明窗口的大小（有就给）
   * docText: 需求文档文字；reference: { width, height }（参考工程的画面尺寸，可无）
   * 返回 { divide, width, height, sure, reasons[], question? }：出图 = PSD ÷ divide。sure=false 时把 question 问给用户。
   */
  function judgeScale({ psds = [], docText = '', reference = null } = {}) {
    const main = psds.find((p) => p && p.width && p.height)
    if (!main) return { divide: 1, width: 0, height: 0, sure: false, reasons: ['没有读到 PSD 尺寸'], question: 'PSD 是几倍图？' }
    const reasons = [], votes = []
    const named = psds.map((p) => /(\d+(?:\.\d+)?)\s*倍|@\s*(\d+(?:\.\d+)?)\s*x\b|[_\-\s](\d)x(?![0-9a-z])/i.exec(String(p.name || ''))).find(Boolean)
    if (named) {
      const k = Number(named[1] || named[2] || named[3])
      if (k >= 1 && k <= 4) { votes.push({ from: 'name', divide: k }); reasons.push('文件名写着 ' + k + ' 倍') }
    }
    const docSize = /分辨率[^\d]{0,8}(\d{3,4})\s*[*×xX]\s*(\d{3,4})/.exec(String(docText || ''))
    if (docSize) {
      const dw = Math.min(Number(docSize[1]), Number(docSize[2])), dh = Math.max(Number(docSize[1]), Number(docSize[2]))
      const base = main.zone && main.zone.width ? main.zone : main, portrait = main.height >= main.width
      const k = round((portrait ? Math.min(base.width, base.height) : Math.max(base.width, base.height)) / (portrait ? dw : dh), 3)
      const kh = round((portrait ? Math.max(base.width, base.height) : Math.min(base.width, base.height)) / (portrait ? dh : dw), 3)
      if (k >= 1 && k <= 4 && (main.zone ? Math.abs(k - kh) < 0.03 : true)) {
        votes.push({ from: 'doc', divide: k })
        reasons.push('文档分辨率 ' + docSize[1] + '×' + docSize[2] + '，' + (main.zone && main.zone.width ? 'PSD 适配区 ' + main.zone.width + '×' + main.zone.height : 'PSD 画布 ' + main.width + '×' + main.height) + ' 是它的 ' + k + ' 倍')
      }
    }
    if (reference && reference.width && Math.min(reference.width, reference.height) > 200) {
      const k = round(Math.min(main.width, main.height) / Math.min(reference.width, reference.height), 3)
      if (k >= 1 && k <= 4) { votes.push({ from: 'reference', divide: k }); reasons.push('参考工程画面 ' + Math.round(reference.width) + '×' + Math.round(reference.height) + '，PSD 是它的 ' + k + ' 倍') }
    }
    const size = (k) => ({ divide: k, width: Math.round(main.width / k), height: Math.round(main.height / k) })
    if (!votes.length) return { ...size(1), sure: false, reasons: ['文件名、文档、参考工程里都没有说明倍率'], question: 'PSD 画布 ' + main.width + '×' + main.height + '，要按原大出，还是缩小？缩成多宽？' }
    const pick = (votes.find((v) => v.from === 'name') || votes[0]).divide
    const other = votes.find((v) => Math.abs(v.divide - pick) / pick > 0.03)
    if (other) {
      const a = size(pick), b = size(other.divide)
      return { ...a, sure: false, reasons, question: '倍率的依据对不上：按' + (votes.find((v) => v.divide === pick).from === 'name' ? '文件名' : '文档') + '是 PSD ÷ ' + pick + '（宽 ' + a.width + '），按' + ({ doc: '文档分辨率', reference: '参考工程', name: '文件名' })[other.from] + '是 PSD ÷ ' + other.divide + '（宽 ' + b.width + '）。按哪个出？' }
    }
    return { ...size(pick), sure: true, reasons }
  }

  // ---- 清单 ----------------------------------------------------------------------------------------------------
  // 每一项做成一个 Spine 工程。kind = 做法：
  //   symbol      图标本身的动作（落下回弹 / 中奖跳动 / 消除），pictures = 图层路径
  //   effect      生成的特效层（一层或多层），放在 around 这张图周围；around 为空 = 通用（不带图）
  //   character   角色动作（视频生成 + 抠图），actions = [{ name, description, seconds, loop }]
  //   popup       弹窗整体动画（进场 / 循环 / 退场），group = PSD 里的组，可带 character 动作和特效层
  //   scene       场景（背景 + 水流等缓动 + 角色动作）
  //   sweep       图上的扫光（动画版块的特效扫光）
  //   transition  转场
  const KINDS = ['symbol', 'effect', 'character', 'popup', 'scene', 'sweep', 'transition']
  const LAYER_MAKE = ['generate', 'sweep', 'picture']
  const CHINESE = /[㐀-鿿]/
  /**
   * plan = { title, scale:{divide}, items:[{ id, name, project, kind, psd?, source?, layers?, actions?, animations?, notes? }] }
   * known = { psds: { 文件名: [图层路径…] } }：给了就核对图层路径。
   * 返回 { ok, problems:[文字], items:[规整后的]… }。
   */
  function checkPlan(plan, known = {}) {
    const problems = [], items = []
    if (!plan || typeof plan !== 'object' || !Array.isArray(plan.items) || !plan.items.length) return { ok: false, problems: ['清单是空的'], items: [] }
    if (plan.items.length > 60) problems.push('一张清单最多 60 项，现在 ' + plan.items.length + ' 项')
    const ids = new Set(), projects = new Set()
    const hasLayer = (psd, path) => { const list = (known.psds || {})[psd]; return !list || list.includes(path) }
    for (const [index, raw] of plan.items.slice(0, 60).entries()) {
      const at = '第 ' + (index + 1) + ' 项' + (raw && raw.name ? '「' + raw.name + '」' : '')
      if (!raw || typeof raw !== 'object') { problems.push(at + '不是一项'); continue }
      const item = { id: String(raw.id || 'item' + (index + 1)), name: String(raw.name || '').trim(), project: String(raw.project || '').trim(), kind: String(raw.kind || ''), psd: raw.psd ? String(raw.psd) : '', source: raw.source ? [].concat(raw.source).map(String) : [], notes: String(raw.notes || '') }
      if (!item.name) problems.push(at + '没有名字')
      if (!/^[a-z][a-z0-9_]{1,39}$/.test(item.project)) problems.push(at + '的工程名要用小写英文、数字、下划线：' + item.project)
      if (ids.has(item.id)) problems.push(at + '的 id 重复'); ids.add(item.id)
      if (projects.has(item.project)) problems.push(at + '的工程名重复：' + item.project); projects.add(item.project)
      if (!KINDS.includes(item.kind)) { problems.push(at + '的做法不认识：' + item.kind); continue }
      for (const path of item.source) if (item.psd && !hasLayer(item.psd, path)) problems.push(at + '要用的图层不在 ' + item.psd + ' 里：' + path)
      if (['symbol', 'popup', 'scene', 'sweep'].includes(item.kind) && !item.source.length) problems.push(at + '没有说用 PSD 里的哪个图层 / 组')
      item.layers = (Array.isArray(raw.layers) ? raw.layers : []).map((layer, i) => {
        const l = { name: String(layer.name || 'layer' + (i + 1)), make: String(layer.make || 'generate'), description: String(layer.description || '').trim(), loop: Boolean(layer.loop), seconds: Number(layer.seconds) || 0, blend: layer.blend ? String(layer.blend) : '', around: layer.around ? String(layer.around) : '' }
        if (!LAYER_MAKE.includes(l.make)) problems.push(at + '第 ' + (i + 1) + ' 层的做法不认识：' + l.make)
        if (l.make === 'generate') {
          if (!l.description) problems.push(at + '第 ' + (i + 1) + ' 层没有写要生成什么')
          else if (CHINESE.test(l.description)) problems.push(at + '第 ' + (i + 1) + ' 层的生成描述要写英文')
          else if (/\b(?:no|without|not|don'?t)\b/i.test(l.description)) problems.push(at + '第 ' + (i + 1) + ' 层的描述里不要写「不要什么」，只写要什么')
        }
        if (l.blend && !['normal', 'additive', 'screen'].includes(l.blend)) problems.push(at + '第 ' + (i + 1) + ' 层的混合模式不认识：' + l.blend)
        if (l.around && item.psd && !hasLayer(item.psd, l.around)) problems.push(at + '第 ' + (i + 1) + ' 层围着的图层不在 PSD 里：' + l.around)
        if (l.seconds < 0 || l.seconds > 10) problems.push(at + '第 ' + (i + 1) + ' 层的时长要在 10 秒以内')
        return l
      })
      item.actions = (Array.isArray(raw.actions) ? raw.actions : []).map((action, i) => {
        const a = { name: String(action.name || '').trim(), description: String(action.description || '').trim(), seconds: Number(action.seconds) || 3, loop: Boolean(action.loop), on: action.on ? String(action.on) : '' }
        if (!/^[a-z][a-z0-9_]{0,30}$/.test(a.name)) problems.push(at + '第 ' + (i + 1) + ' 个动作的名字要用小写英文：' + a.name)
        if (!a.description || CHINESE.test(a.description)) problems.push(at + '第 ' + (i + 1) + ' 个动作的描述要写英文')
        if (['popup', 'transition'].includes(item.kind) && !item.source.includes(a.on)) problems.push(at + '第 ' + (i + 1) + ' 个动作没有说是弹窗里的哪一层在动（@图层路径，要在这一项的图层里）')
        if (a.seconds < 1 || a.seconds > 6) problems.push(at + '第 ' + (i + 1) + ' 个动作的时长要在 1～6 秒')
        return a
      })
      item.animations = (Array.isArray(raw.animations) ? raw.animations : []).map(String)
      if (item.kind === 'effect' && !item.layers.length) problems.push(at + '是特效，但一层都没有')
      if (item.kind === 'character' && !item.actions.length) problems.push(at + '是角色动作，但没有写动作')
      if (item.kind === 'character' && !item.source.length) problems.push(at + '没有说角色是 PSD 里的哪个图层 / 组')
      items.push(item)
    }
    return { ok: !problems.length, problems, items, title: String(plan.title || ''), scale: plan.scale && Number(plan.scale.divide) > 0 ? { divide: Number(plan.scale.divide) } : null }
  }

  /** 这张清单要跑多少次生成（特效层 + 角色动作），报总数用。 */
  function generationCount(items) {
    let effects = 0, videos = 0
    for (const item of items || []) { effects += (item.layers || []).filter((l) => l.make === 'generate').length; videos += (item.actions || []).length }
    return { effects, videos, total: effects + videos }
  }
  /** 清单给用户看的文字：第一行倍率，后面一项一行。 */
  function describePlan(checked, scale) {
    const KIND = { symbol: '图标动作', effect: '特效', character: '角色动作', popup: '弹窗动画', scene: '场景', sweep: '扫光', transition: '转场' }
    const head = scale ? '输出：PSD ÷ ' + scale.divide + '（宽 ' + scale.width + '）' + (scale.reasons && scale.reasons.length ? '，依据：' + scale.reasons.join('；') : '') : ''
    const rows = checked.items.map((item, i) => (i + 1) + '. ' + item.name + '（' + KIND[item.kind] + '）→ ' + item.project +
      (item.layers.length ? '，' + item.layers.length + ' 层：' + item.layers.map((l) => l.name + (l.make === 'generate' ? (l.loop ? ' 循环' : ' 一次') + (l.seconds ? ' ' + l.seconds + ' 秒' : '') : l.make === 'sweep' ? ' 扫光' : ' 原图')).join('、') : '') +
      (item.actions.length ? '，动作：' + item.actions.map((a) => a.name + ' ' + a.seconds + ' 秒' + (a.loop ? ' 循环' : '')).join('、') : ''))
    const n = generationCount(checked.items)
    return [head, ...rows, '共 ' + checked.items.length + ' 项，要生成 ' + n.effects + ' 段特效、' + n.videos + ' 段角色视频'].filter(Boolean).join('\n')
  }

  // ---- 让模型写清单：一次调用，回一行一项的紧凑格式（回答只有两千来个 token，写不下啰嗦的 JSON）----------------
  const RULES = [
    '你在给一款游戏排「整套动画特效」的制作清单。只输出清单，一行一项，不要解释、不要 Markdown。',
    '每行：做法 | 工程名 | 中文名 | PSD 文件名 | 图层或组的路径（多个用 ; 隔开，没有写 -） | 内容',
    '做法只有：symbol（图标自身动作）、effect（生成的特效层）、character（角色动作）、popup（弹窗整体动画）、scene（场景）、sweep（图上的扫光）、transition（转场）。',
    '工程名：小写英文、数字、下划线。图层路径必须照抄下面 PSD 说明里的名字，用 / 连接组和图层。',
    '内容里的每一段用 ; 隔开，三种写法：',
    '  G 层名 loop|once 秒数: 英文描述 @围着的图层路径      生成一层特效（@ 可省略 = 通用，不带图）',
    '  S 层名 @图层路径                                      这张图上的扫光',
    '  A 动作名 秒数 loop|once: 英文描述 @图层路径            角色的一个动作（动作名小写英文；popup 里必须写 @ 是哪一层在动）',
    '要求：',
    '1. 文档里「动画」「特效」两部分的每一条都要有对应的项；文档没写清表现的由你设计。',
    '2. 有参考工程时照它的做法：它的同类特效有几层，这里也做几层，每层画不同的东西（底框纹样、光帘、粒子、火焰、光环…），并带这款游戏自己的图案元素。不要每个都只是一圈描边光。',
    '3. 图标消除只做一个通用的 effect，所有图标共用。',
    '4. 大奖、总结算、转场这类弹窗用 popup：整体进场、循环、退场；里面的角色要动就加 A 动作并写 @角色那一层，金币、彩带等加 G 层，标题上的光加 S 层。',
    '5. 英文描述只写要画什么（形状、材质、颜色、怎么动），不写「不要什么」；循环的写 a steady loop，一次性的写 once, then fades。',
    '6. symbol 写出所有图标图层；character / scene 写角色所在的组；按钮类的常亮提示用 sweep。',
  ].join('\n')
  /** PSD 的图层路径清单（给模型照抄用）：组后面带 /，隐藏的标（隐）；太长就先丢最深的层。doc = FoartPsd.read 的结果。 */
  function psdOutline(doc, limit = 1500) {
    const layers = (doc && doc.layers) || []
    const depthOf = (l) => String(l.path || '').split('/').length
    for (let depth = Math.max(1, ...layers.map(depthOf)); depth >= 1; depth--) {
      const text = layers.filter((l) => depthOf(l) <= depth).map((l) => l.path + (l.kind === 'group' ? '/' : '') + (l.shown === false ? '（隐）' : '')).join('，')
      if (text.length <= limit || depth === 1) return text.slice(0, limit)
    }
    return ''
  }
  /**
   * 给模型的一条消息（≤ limit 字）。psds 里每个给 doc（FoartPsd 文档）或 summary（现成文字）。parts：{ request（用户原话）, doc（文档文字）, psds:[{ name, summary }], reference（逐层拆解文字）, scale }
   */
  function planRequest({ request = '', doc = '', psds = [], reference = '', scale = null } = {}, limit = 11800) {
    const head = RULES + '\n\n用户的话：' + String(request).slice(0, 300) + (scale ? '\n输出倍率：PSD ÷ ' + scale.divide : '')
    const ref = reference ? '\n\n【参考工程，逐层】\n' + String(reference).slice(0, 2200) : ''
    let room = limit - head.length - ref.length - 40
    const docText = '\n\n【需求文档】\n' + String(doc).slice(0, Math.max(1500, Math.min(5000, room - 2500)))
    room -= docText.length
    const each = Math.max(400, Math.floor(room / Math.max(1, psds.length)) - 30)
    const psdText = psds.length ? '\n\n【PSD】\n' + psds.map((p) => p.name + (p.width ? '（' + p.width + '×' + p.height + '）' : '') + '：\n' + (p.doc ? psdOutline(p.doc, each) : String(p.summary || '').slice(0, each))).join('\n') : ''
    return (head + docText + ref + psdText).slice(0, limit)
  }
  /** 模型回的清单（一行一项）→ plan 对象；读不懂的行记在 skipped 里。 */
  function parsePlanText(text) {
    const items = [], skipped = []
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, '').trim()
      if (!line || /^```/.test(line)) continue
      const cells = line.split('|').map((c) => c.trim())
      if (cells.length < 6 || !KINDS.includes(cells[0].toLowerCase())) { if (cells.length >= 3) skipped.push(line.slice(0, 80)); continue }
      const [kind, project, name, psd, source] = cells, body = cells.slice(5).join('|')
      const item = { id: 'item' + (items.length + 1), kind: kind.toLowerCase(), project, name, psd: /^[-—无]?$/.test(psd) ? '' : psd, source: /^[-—无]?$/.test(source) ? [] : source.split(/[;；]/).map((s) => s.trim()).filter(Boolean), layers: [], actions: [] }
      for (const part of body.split(/[;；]/).map((s) => s.trim()).filter(Boolean)) {
        let m
        if ((m = /^G\s+(\S+)\s+(loop|once)\s+(\d+(?:\.\d+)?)\s*[:：]\s*(.+?)(?:\s*@\s*(.+))?$/i.exec(part))) item.layers.push({ name: m[1], make: 'generate', loop: m[2].toLowerCase() === 'loop', seconds: Number(m[3]), description: m[4].trim(), around: (m[5] || '').trim() })
        else if ((m = /^S\s+(\S+)\s*@\s*(.+)$/i.exec(part))) item.layers.push({ name: m[1], make: 'sweep', around: m[2].trim() })
        else if ((m = /^A\s+(\S+)\s+(\d+(?:\.\d+)?)\s+(loop|once)\s*[:：]\s*(.+?)(?:\s*@\s*(.+))?$/i.exec(part))) item.actions.push({ name: m[1], seconds: Number(m[2]), loop: m[3].toLowerCase() === 'loop', description: m[4].trim(), on: (m[5] || '').trim() })
        else if (part !== '-') item.notes = ((item.notes || '') + ' ' + part).trim()
      }
      items.push(item)
    }
    return { items, skipped }
  }

  const api = Object.freeze({ referenceBreakdown, judgeScale, checkPlan, generationCount, describePlan, planRequest, parsePlanText, psdOutline, KINDS })
  if (typeof module === 'object' && module.exports) module.exports = api
  root.FoartSetPlan = api
})(typeof window === 'undefined' ? globalThis : window)
