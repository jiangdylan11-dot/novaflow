// 桃子做完先看一眼：特效、生图、视频出结果后，把结果（图 / 三帧拼一张）和用户给的原图交给用户选的在线模型看，
// 跑题（多出没要的文字和东西、主体不对、崩坏、大面积发白）就带着原因重做一次；重做后还不行，两个结果都留着，说清楚哪里不对。
// 2026-12-01 Dylan 批准的优化方案第一步。模型永远是用户选的那个，桃子不自己换（他说：「用户选什么就什么。但是可以给建议」）。
(function (root) {
  'use strict'

  // 2026-11-30 同一张游戏界面截图实测看图：GPT-6.1 Sol Saver 3/3（12–16 s，约 0.5 分），Grok 4.7 2/3，豆包 1/3，DeepSeek 0/3。
  const BEST_EYES = { id: 'openai/gpt-6.1-sol-saver', label: 'GPT-6.1 Sol Saver' }
  const WEAK_EYES = new Set(['bytedance/doubao-seed-2.1-lite', 'deepseek/deepseek-v4.1-flash'])
  /** 用户选的模型看图弱时给一句建议（只建议，不换）。看图准的模型返回空。 */
  function advice(modelId) {
    if (!WEAK_EYES.has(String(modelId || ''))) return ''
    return '建议：做美术类任务时换成 ' + BEST_EYES.label + '。实测它看图最准，每次约 15 秒、0.5 分；现在选的模型看图容易看错，检查结果可能不准。'
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  function canvasOf(w, h) { return Object.assign(root.document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }) }
  function loadFrame(frame) {
    if (typeof frame !== 'string') return Promise.resolve(frame)
    return new Promise((resolve, reject) => { const image = new root.Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('结果的一帧读不出来')); image.src = frame })
  }
  const sizeOf = (s) => ({ w: s.naturalWidth || s.videoWidth || s.width || 0, h: s.naturalHeight || s.videoHeight || s.height || 0 })

  /** 三帧（20 % / 50 % / 80 %）拼一张，原样画在黑底上。 */
  async function sheet(frames, cell = 256) {
    const list = Array.isArray(frames) ? frames.filter(Boolean) : []
    if (!list.length) return ''
    const picks = list.length === 3 ? list : [0.2, 0.5, 0.8].map((t) => list[Math.min(list.length - 1, Math.floor(list.length * t))])
    const canvas = canvasOf(cell * 3, cell), ctx = canvas.getContext('2d')
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cell * 3, cell)
    for (const [i, frame] of picks.entries()) {
      const image = await loadFrame(frame), { w, h } = sizeOf(image)
      if (!w || !h) continue
      const k = Math.min(cell / w, cell / h)
      ctx.drawImage(image, i * cell + (cell - w * k) / 2, (cell - h * k) / 2, w * k, h * k)
    }
    return canvas.toDataURL('image/jpeg', 0.88)
  }
  /** 一张图缩到 side 以内（深灰底），给模型看。 */
  function picture(image, side = 384) {
    const { w, h } = image ? sizeOf(image) : { w: 0, h: 0 }
    if (!w || !h) return ''
    const k = Math.min(1, side / Math.max(w, h)), canvas = canvasOf(w * k, h * k), ctx = canvas.getContext('2d')
    ctx.fillStyle = '#3a3a44'; ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.88)
  }
  async function pictureOfUrl(url, side) { if (!url) return ''; try { return picture(await loadFrame(url), side) } catch { return '' } }

  // 三种结果各问各的；原图本身（形状、轮廓、自带的字和图案）出现在结果里不算毛病（整套实测踩过：把元素自己的字当成跑题）
  const ASK = {
    // 2026-12-01 用 4 个线上真实结果比过三种问法（豆包、GPT-6.1 Sol Saver 都 4/4）：只看合成图时，被原图挡住、只露一圈金边的
    // W 硬币两个模型都放过；加上「原图外侧露出的实心边」和第三张特效层本身后都能看出，发光的光环说明「不算」后不再误报。
    effect: (element, raw) => ({
      what: '刚做好的一段游戏特效里的三帧（从左到右，黑底）' + (element ? '，原图已经按画面位置放回去了，这是用户最终看到的样子' : ''),
      checks: ['有没有出现要求里没提到的文字、字母或数字', '有没有出现要求里没提到的具体物体（钱币、徽章、人物、道具、图标）', ...(element ? ['正中间有没有一大块实心的东西把原图整个盖住'] : []), '是不是大面积曝光发白、看不出颜色', '整体是不是明显不是要求的那种效果',
        ...(element ? ['原图边缘外侧有没有露出原图里没有的实心物体的边（圆盘、硬币边、底座、托盘），哪怕只露出一小圈也算（发光的光环、光圈、光线、光点是特效本身，不算）'] : []),
        ...(raw ? ['看第三张：特效层里有没有画出原图以外的实心物体或文字（硬币、字母、圆盘、徽章），被原图挡住的也算（发光的光环、光点不算）'] : [])],
    }),
    image: () => ({
      what: '刚生成的一张图',
      checks: ['要求里的主体有没有画出来、对不对', '有没有出现要求里没提到的文字、水印或乱码字', '人物或物体有没有明显崩坏（多手指、多肢体、脸扭曲、结构错乱）', '整体是不是明显不是要求的内容或风格'],
    }),
    video: () => ({
      what: '刚生成的一段视频里的三帧（从左到右）',
      checks: ['画面主体是不是要求里的那个，前后有没有变成别的东西', '有没有出现要求里没提到的文字、水印或乱码字', '人物或物体有没有明显崩坏（多手指、多肢体、脸扭曲、融化变形）', '整体是不是明显不是要求的内容'],
    }),
  }
  const NUM = '一二三四五六七八'
  /** 问模型：OK → ''；REDO → 原因；看不了、没回答、答不明白 → null（没看成：不重做，也不说「看过了」）。 */
  async function judge(ask, { kind = 'effect', sheet: shown, element = '', raw = '', intent = '' }) {
    if (!shown) return null
    const spec = (ASK[kind] || ASK.effect)(element, raw)
    const text = (element ? '第一张图是用户给的原图。它本身（形状、轮廓、上面本来就有的文字和图案）出现在结果里是正常的，不算问题。第二张图' : '这张图') +
      '是' + spec.what + '。' + (raw ? '第三张图是同样三帧的特效层本身（没放原图），中间暗下去的那块是留给原图的位置，正常。' : '') + '用户的要求是：' + String(intent || '').slice(0, 300) +
      '\n请检查：' + spec.checks.map((c, i) => NUM[i] + '、' + c).join('；') + '。' +
      '都没有就只回答 OK；有任何一条就回答 REDO：再加一句不超过 20 个字的中文原因。'
    let reply = ''
    try { reply = String(await ask(text, [element, shown, raw].filter(Boolean)) || '').trim() } catch { return null }
    if (/^\W*REDO/i.test(reply)) return reply.replace(/^\W*REDO[:：\s]*/i, '').replace(/\s+/g, ' ').replace(/[。.！!，,；;：:\s]+$/u, '').slice(0, 40) || '和要求不符'
    return /^\W*OK(?![A-Za-z])/i.test(reply) ? '' : null
  }

  /** 生图当前选中的结果 + 第一张参考图（有的话）。 */
  async function lookAtImage() {
    const rt = root.__NovaFlowArtGenerate, result = rt?.selectedResult?.()
    const shown = await pictureOfUrl(result?.imageUrl || result?.dataUrl, 768)
    if (!shown) return null
    const ref = (rt?.references?.() || []).find((r) => r && (r.dataUrl || r.imageUrl))
    return { shown, element: ref ? await pictureOfUrl(ref.dataUrl || ref.imageUrl) : '' }
  }
  /** 视频：页面上正在显示的、最大的那段视频，另开一个静音副本抽三帧（不动用户看的那个播放器）。 */
  async function lookAtVideo() {
    const doc = root.document
    const all = [...doc.querySelectorAll('video')]
    for (const frame of doc.querySelectorAll('iframe')) { try { all.push(...frame.contentDocument.querySelectorAll('video')) } catch { /* 跨域的不管 */ } }
    const shownVideos = all.filter((v) => (v.currentSrc || v.src) && v.getBoundingClientRect().width > 40 && v.getBoundingClientRect().height > 40)
    shownVideos.sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height)
    const source = shownVideos[0]
    if (!source) return null
    const copy = doc.createElement('video')
    copy.muted = true; copy.preload = 'auto'; copy.playsInline = true; copy.src = source.currentSrc || source.src
    try {
      await new Promise((resolve, reject) => { copy.onloadeddata = resolve; copy.onerror = () => reject(new Error('视频读不出来')); setTimeout(() => reject(new Error('视频读取超时')), 15000) })
      const frames = []
      for (const t of [0.2, 0.5, 0.8]) {
        await new Promise((resolve) => { copy.onseeked = resolve; copy.currentTime = Math.max(0, (copy.duration || 0) * t); setTimeout(resolve, 4000) })
        await sleep(30)
        const { w, h } = sizeOf(copy); if (!w || !h) return null
        const c = canvasOf(w, h); c.getContext('2d').drawImage(copy, 0, 0, w, h); frames.push(c)
      }
      const shown = await sheet(frames)
      return shown ? { shown, element: '' } : null
    } catch { return null } finally { copy.removeAttribute('src'); copy.load?.() }
  }

  // ---- 特效：一次出的几个候选都看；选中的那个有问题而别的没问题，就换成没问题的那个（不用重做）----
  const effectState = () => { const tool = root.NovaFlowAifxMvp; return tool?.isOpen?.() && typeof tool.getState === 'function' ? tool.getState() : null }
  /** 这次新出的候选（from = 生成前的候选数），每个一张三帧图 + 原图。 */
  async function effectViews(from = 0) {
    const state = effectState()
    if (!state) return null
    const element = state.mode === 'picture' && (state.icon?.cut || state.icon?.image) ? picture(state.icon.cut || state.icon.image) : ''
    const views = []
    const icon = state.mode === 'picture' ? (state.icon?.cut || state.icon?.image) : null
    for (let index = Math.max(0, from); index < (state.candidates?.length || 0); index++) {
      const candidate = state.candidates[index]
      if (!candidate?.frames?.length) continue
      // 给模型看的是用户在画板上看到的样子：原图按版块自己的位置放回去（垫在图下面的特效中间那块黑洞是留给原图的，
      // 线上实测：只给它看特效层，它把那块洞当成「黑圆遮挡原图」要重做）
      const picks = [0.2, 0.5, 0.8].map((t) => candidate.frames[Math.min(candidate.frames.length - 1, Math.floor(candidate.frames.length * t))])
      const frames = icon && candidate.place ? await Promise.all(picks.map((f) => withIcon(f, icon, candidate).catch(() => f))) : picks
      const placed = frames !== picks
      // 放回原图后，被原图挡住的东西就看不到了；特效层本身另给一张（导出到 Spine 时特效层是单独的，原图一动就会露出来）
      const shown = await sheet(frames, placed ? 384 : 256).catch(() => '')
      const raw = placed ? await sheet(picks, 384).catch(() => '') : ''
      if (shown) views.push({ index, shown, element, raw, selected: index === state.selectedCandidate })
    }
    return views.length ? { views, fallbackIntent: state.supplement || '' } : null
  }
  /** 一帧特效 + 原图：垫在图下面的先画特效再盖原图；否则先画原图，再把特效叠上去（叠加 = lighter）。 */
  async function withIcon(frame, icon, candidate) {
    const image = await loadFrame(frame), { w, h } = sizeOf(image), { w: iw, h: ih } = sizeOf(icon)
    if (!w || !h || !iw || !ih) return frame
    const p = candidate.place, canvas = canvasOf(w, h), ctx = canvas.getContext('2d')
    // 版块给的 place 是原图所在的框（占画面的比例），原图按比例放进框里、居中
    const k = Math.min(p.w * w / iw, p.h * h / ih), dw = iw * k, dh = ih * k, dx = p.x * w + (p.w * w - dw) / 2, dy = p.y * h + (p.h * h - dh) / 2
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h)
    if (candidate.under) { ctx.drawImage(image, 0, 0, w, h); ctx.drawImage(icon, dx, dy, dw, dh) } else {
      ctx.drawImage(icon, dx, dy, dw, dh)
      ctx.globalCompositeOperation = candidate.blend === 'normal' ? 'source-over' : 'lighter'
      ctx.drawImage(image, 0, 0, w, h)
      ctx.globalCompositeOperation = 'source-over'
    }
    return canvas
  }
  /**
   * 点特效版块右侧资源列表里、当前素材下面的第 index 个结果（和用户点一样）。旧的候选横排已经不显示了
   * （2.0.525 线上：找不到按钮，只能说「在候选里点它」）。
   */
  function effectRow(index) {
    const doc = root.document
    const card = doc.querySelector('.aifx-res-card[data-res-id][data-current="1"]')
    if (card) {
      const rows = []
      for (let next = card.nextElementSibling; next && !next.hasAttribute('data-res-id'); next = next.nextElementSibling) if (next.getAttribute('data-res-kind') === 'layer') rows.push(next)
      if (rows[index]) return rows[index]
    }
    const badge = [...doc.querySelectorAll('.aifx-candidate-index')].find((b) => b.textContent.trim() === String(index + 1))
    return badge?.closest('button') || badge?.parentElement || null
  }
  async function selectEffect(index) {
    const button = effectRow(index)
    if (!button) return false
    button.click()
    for (let i = 0; i < 20 && effectState()?.selectedCandidate !== index; i++) await sleep(50)
    return effectState()?.selectedCandidate === index
  }
  async function single(lookAt) { const seen = await lookAt().catch(() => null); return seen ? { views: [{ index: 0, shown: seen.shown, element: seen.element, selected: true }] } : null }
  const VIEWS = { effect: (from) => effectViews(from), image: () => single(lookAtImage), video: () => single(lookAtVideo) }
  const MADE = {
    effect: (r) => r?.phase === 'completed',
    image: (r) => r?.phase === 'completed',
    video: (r) => (r?.results || []).some((v) => v?.action === 'generate_video' && v.resources?.length),
  }
  const WHERE = { effect: '特效版块的候选里', image: '生图的结果列表里', video: '视频的资源列表里' }

  /**
   * 看这次的结果。返回 null = 没看成；{ ok: true, note } = 能用（可能换选了别的候选）；{ ok: false, reason } = 都不行。
   */
  async function verdict(kind, ask, intent, from) {
    const seen = await (VIEWS[kind] || VIEWS.effect)(from).catch(() => null)
    if (!seen) return null
    const judged = []
    for (const view of seen.views) judged.push({ ...view, reason: await judge(ask, { kind, sheet: view.shown, element: view.element, raw: view.raw || '', intent: intent || seen.fallbackIntent || '' }) })
    const known = judged.filter((v) => v.reason !== null)
    if (!known.length) return null
    const chosen = judged.find((v) => v.selected) || judged[0]
    if (chosen.reason === '') return { ok: true, note: '' }
    const good = known.find((v) => v.reason === '')
    const bad = chosen.reason || known.find((v) => v.reason)?.reason || '和要求不符'
    if (good && kind === 'effect') {
      const moved = await selectEffect(good.index).catch(() => false)
      return { ok: true, note: '第 ' + (chosen.index + 1) + ' 个候选' + bad + '，' + (moved ? '已换成第 ' + (good.index + 1) + ' 个' : '第 ' + (good.index + 1) + ' 个没问题，在候选里点它就行') + '。' }
    }
    return { ok: false, reason: bad }
  }

  /** 老接口：只看当前选中的那个，返回 null / '' / 原因。 */
  async function look(kind, ask, intent) {
    const v = await verdict(kind, ask, intent, kind === 'effect' ? (effectState()?.selectedCandidate ?? 0) : 0)
    return v === null ? null : v.ok ? '' : v.reason
  }

  /**
   * 跑一次生成，看一眼，不合格重做一次。kind = effect | image | video。
   * run() → 回执；ask(text, pictures) → 模型的回答。
   * 返回最后一次的回执，加上 checkNote（给用户看的结论）和 checked（ok / switched / redone / still-off / redo-failed / redo-stopped）。没看成就原样返回。
   */
  async function withCheck({ kind = 'effect', run, ask, intent = '', signal = null }) {
    const made = MADE[kind] || MADE.effect
    const count = () => kind === 'effect' ? (effectState()?.candidates?.length || 0) : 0
    let from = count()
    const first = await run()
    if (!made(first) || typeof ask !== 'function') return first
    const v1 = await verdict(kind, ask, intent, from)
    if (v1 === null) return first
    if (v1.ok) return { ...first, checked: v1.note ? 'switched' : 'ok', checkNote: '我看过了：' + (v1.note || '结果符合要求。') }
    const reason = v1.reason
    if (signal?.aborted) return { ...first, checked: 'redo-stopped', checkNote: '我看过了：' + reason + '。已停止，没有重做。' }
    from = count()
    let second
    try { second = await run(reason) } catch (error) {
      return { ...first, checked: 'redo-failed', checkNote: '我看过了：' + reason + '。重做没有成功（' + String(error?.message || error).slice(0, 60) + '），先留着这一个。' }
    }
    if (!made(second)) return { ...first, checked: 'redo-failed', checkNote: '我看过了：' + reason + '。重做没有出结果，先留着这一个。' }
    const v2 = await verdict(kind, ask, intent, from)
    const head = '我看过了：第一次的结果' + reason + '，已经重做一次。'
    if (v2 === null) return { ...second, checked: 'redone', firstReason: reason, checkNote: head + '重做的结果这次没能看成，请你看一下。' }
    if (v2.ok) return { ...second, checked: 'redone', firstReason: reason, checkNote: head + (v2.note || '重做的结果符合要求。') }
    return { ...second, checked: 'still-off', firstReason: reason, checkNote: head + '重做的结果还是' + v2.reason + '。几个结果都在' + (WHERE[kind] || '结果里') + '，你可以自己挑，或者告诉我哪里要改。' }
  }
  const effectWithCheck = (options) => withCheck({ ...options, kind: 'effect' })

  root.NovaFlowXiaotaoResultCheck = Object.freeze({ advice, sheet, picture, judge, look, verdict, withCheck, effectWithCheck, BEST_EYES })
})(typeof window !== 'undefined' ? window : globalThis)
