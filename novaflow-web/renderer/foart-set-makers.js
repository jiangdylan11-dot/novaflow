// 清单执行器在页面里的「手」（2026-11-30）：FoartSetRunner 要的 env 接到软件现有功能上。
//   取图      FoartPsd（按判断出的倍率缩好，带它在界面里的位置）
//   扫光      动画版块的特效扫光核心（NovaFlowSweepLight）
//   生成特效  特效版块（NovaFlowAifxMvp）：和手动点「生成特效」同一条路，结果的帧抠成透明、算好相对图的位置
//   界面      PSD 整张合成图（自检发白时垫在下面）
//   const env = FoartSetMakers.create({ psds: { 文件名: FoartPsd 文档 }, divide: 2, write, say })
;(function (root) {
  'use strict'
  const need = (name, label) => { const m = root[name]; if (!m) throw new Error((label || name) + '还没有就绪'); return m }
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  function canvasOf(w, h) { return typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }) }
  /** 画布 → 图片（rgba），k = 缩放。 */
  function pictureOf(source, k = 1) {
    const sw = source.naturalWidth || source.videoWidth || source.width, sh = source.naturalHeight || source.videoHeight || source.height
    const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k)), canvas = canvasOf(w, h), ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, 0, 0, w, h)
    return { rgba: new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer), width: w, height: h }
  }
  async function pngFile(picture, name) {
    const canvas = canvasOf(picture.width, picture.height)
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(picture.rgba.buffer, picture.rgba.byteOffset, picture.rgba.byteLength), picture.width, picture.height), 0, 0)
    const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type: 'image/png' }) : await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    return new File([blob], name, { type: 'image/png' })
  }
  async function loadFrame(frame) {
    if (typeof frame !== 'string') return frame
    return new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('生成结果的一帧读不出来')); image.src = frame })
  }
  /** 黑底上的一组帧 → 透明图：按亮度抠（叠加用）或保留颜色按覆盖抠（实心用），裁到整段的并集。返回 { frames, box }。 */
  function keyFrames(raw, solid) {
    const W = raw[0].width, H = raw[0].height
    let x0 = W, y0 = H, x1 = -1, y1 = -1
    for (const f of raw) for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const o = (y * W + x) * 4
      if (Math.max(f.rgba[o], f.rgba[o + 1], f.rgba[o + 2]) > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    }
    if (x1 < x0) throw new Error('生成出来是空的')
    x0 = Math.max(0, x0 - 6); y0 = Math.max(0, y0 - 6); x1 = Math.min(W - 1, x1 + 6); y1 = Math.min(H - 1, y1 + 6)
    const w = x1 - x0 + 1, h = y1 - y0 + 1
    const frames = raw.map((f) => {
      const out = new Uint8Array(w * h * 4)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const s = ((y + y0) * W + x + x0) * 4, d = (y * w + x) * 4, m = Math.max(f.rgba[s], f.rgba[s + 1], f.rgba[s + 2])
        if (m < 3) continue
        if (solid) { const a = Math.min(255, m * 2.2); out[d] = Math.min(255, f.rgba[s] * 255 / Math.max(a, m)); out[d + 1] = Math.min(255, f.rgba[s + 1] * 255 / Math.max(a, m)); out[d + 2] = Math.min(255, f.rgba[s + 2] * 255 / Math.max(a, m)); out[d + 3] = a }
        else { out[d] = f.rgba[s] * 255 / m; out[d + 1] = f.rgba[s + 1] * 255 / m; out[d + 2] = f.rgba[s + 2] * 255 / m; out[d + 3] = m }
      }
      return { rgba: out, width: w, height: h }
    })
    return { frames, box: { x: x0, y: y0, w, h, W, H } }
  }

  /**
   * 围着一张图做的光：特效版块按图的轮廓把图里那块挖空了，光正好从图的边上开始。图标外面常有一圈半透明的描边 / 柔边，
   * 挖空的边和看得见的边之间就露出一圈没有光的缝（用户 2026-12-01 指着放大的画面：「和物体边缘对不齐」）。
   * 把光往图里面渗几个像素（越往里越淡）：光垫在图标底下，边上不再有缝。只动图轮廓以内、靠边的那一圈。
   */
  function bleedInward(frames, box, place, picture) {
    const w = frames[0].width, h = frames[0].height
    if (frames.some((f) => f.width !== w || f.height !== h)) return frames
    const px = place.x * box.W, py = place.y * box.H, pw = place.w * box.W, ph = place.h * box.H
    const reach = Math.max(2, Math.round(pw * 0.04)), inside = new Uint8Array(w * h), depth = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = Math.floor((x + box.x - px) / pw * picture.width), v = Math.floor((y + box.y - py) / ph * picture.height)
      if (u >= 0 && v >= 0 && u < picture.width && v < picture.height && picture.rgba[(v * picture.width + u) * 4 + 3] > 24) inside[y * w + x] = 1
    }
    // 挖空的边不一定正好落在图的轮廓上（常常还往外多挖一两个像素），所以从轮廓外面几个像素起算，一路往里补
    const gap = Math.max(2, Math.round(pw * 0.05))
    let grown = inside.slice()
    for (let g = 0; g < gap; g++) {
      const next = grown.slice()
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x
        if (!grown[i] && ((x > 0 && grown[i - 1]) || (x < w - 1 && grown[i + 1]) || (y > 0 && grown[i - w]) || (y < h - 1 && grown[i + w]))) next[i] = 1
      }
      grown = next
    }
    const band = []
    let edge = []
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (grown[i] && x > 0 && y > 0 && x < w - 1 && y < h - 1 && (!grown[i - 1] || !grown[i + 1] || !grown[i - w] || !grown[i + w])) { depth[i] = 1; edge.push(i) }
    }
    for (let d = 1; d <= gap + reach && edge.length; d++) {
      band.push(...edge)
      const next = []
      for (const i of edge) for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < w * h && grown[j] && !depth[j]) { depth[j] = d + 1; next.push(j) }
      edge = next
    }
    for (const frame of frames) {
      const data = frame.rgba
      for (const i of band) {                                                   // 由外往里，一层一层补
        const x = i % w, d = depth[i], keep = inside[i] ? 0.88 : 1
        let best = -1, alpha = data[i * 4 + 3]
        for (const j of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) {
          if (j < 0 || j >= w * h || Math.abs((j % w) - x) > 1) continue
          if (grown[j] && (!depth[j] || depth[j] >= d)) continue                // 只从更靠外的地方渗进来
          if (data[j * 4 + 3] * keep > alpha) { alpha = data[j * 4 + 3] * keep; best = j }
        }
        if (best >= 0) { data[i * 4] = data[best * 4]; data[i * 4 + 1] = data[best * 4 + 1]; data[i * 4 + 2] = data[best * 4 + 2]; data[i * 4 + 3] = Math.round(alpha) }
      }
      for (let pass = 0; pass < 2; pass++) {                                    // 补出来的一圈抹顺，不留毛刺
        const before = data.slice()
        for (const i of band) {
          const x = i % w
          let n = 0, r = 0, g = 0, b = 0, al = 0
          for (const j of [i, i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) {
            if (j < 0 || j >= w * h || Math.abs((j % w) - x) > 1) continue
            const o = before[j * 4 + 3]; n++; al += o; r += before[j * 4] * o; g += before[j * 4 + 1] * o; b += before[j * 4 + 2] * o
          }
          if (al > 0) { data[i * 4] = Math.round(r / al); data[i * 4 + 1] = Math.round(g / al); data[i * 4 + 2] = Math.round(b / al) }
          data[i * 4 + 3] = Math.round(al / n)
        }
      }
    }
    return frames
  }

  function create({ psds = {}, divide = 1, write, say = () => {}, signal = null, neutral = 110, look = null, seeEffect = null, judgeEffect = null, pickEffect = null } = {}) {
    const k = 1 / (Number(divide) || 1), cache = new Map()
    const docOf = (name) => { const doc = psds[name] || (Object.keys(psds).length === 1 ? Object.values(psds)[0] : null); if (!doc) throw new Error('没有这个 PSD：' + name); return doc }
    // 清单里写的是完整路径：先按路径一字不差地找。只按名字「像不像」去找会拿错层（本机实跑：spin/spin_btn 拿成了加号按钮）。
    const layerAt = (doc, path) => { const exact = (doc.layers || []).filter((l) => l.path === path && l.width && l.height); return exact.length ? exact : need('FoartPsd', 'PSD 读取').find(doc, path) }
    async function picture(psd, path) {
      if (Array.isArray(path)) return path.length === 1 ? picture(psd, path[0]) : together(psd, path)
      const key = psd + '\n' + path
      if (cache.has(key)) return cache.get(key)
      const P = need('FoartPsd', 'PSD 读取'), doc = docOf(psd), found = layerAt(doc, path)
      if (!found.length) throw new Error('PSD 里没有这个图层：' + path)
      const drawn = await P.render(doc, found[0].id), pic = pictureOf(drawn.canvas, k)
      const out = { ...pic, cx: (drawn.left + drawn.canvas.width / 2) * k, cy: (drawn.top + drawn.canvas.height / 2) * k, psd, path }
      cache.set(key, out)
      return out
    }
    /** 几个图层合成一张（一个角色画在好几层上）：按 PSD 里的上下次序叠，框 = 它们合起来的范围。 */
    async function together(psd, paths) {
      const key = psd + '\n' + paths.join('\n')
      if (cache.has(key)) return cache.get(key)
      const P = need('FoartPsd', 'PSD 读取'), doc = docOf(psd), parts = []
      for (const path of paths) { const found = layerAt(doc, path); parts.push({ picture: await picture(psd, path), depth: found.length ? doc.layers.indexOf(found[0]) : 0 }) }
      parts.sort((a, b) => b.depth - a.depth)                                             // PSD 从上到下排：排在后面的先画
      const x0 = Math.floor(Math.min(...parts.map((q) => q.picture.cx - q.picture.width / 2))), y0 = Math.floor(Math.min(...parts.map((q) => q.picture.cy - q.picture.height / 2)))
      const width = Math.ceil(Math.max(...parts.map((q) => q.picture.cx + q.picture.width / 2))) - x0, height = Math.ceil(Math.max(...parts.map((q) => q.picture.cy + q.picture.height / 2))) - y0
      const rgba = new Uint8Array(width * height * 4)
      for (const { picture: q } of parts) {
        const ox = Math.round(q.cx - q.width / 2) - x0, oy = Math.round(q.cy - q.height / 2) - y0
        for (let y = 0; y < q.height; y++) for (let x = 0; x < q.width; x++) {
          const s = (y * q.width + x) * 4, a = q.rgba[s + 3] / 255
          if (!a || x + ox < 0 || y + oy < 0 || x + ox >= width || y + oy >= height) continue
          const d = ((y + oy) * width + x + ox) * 4, under = rgba[d + 3] / 255, out = a + under * (1 - a)
          for (let c = 0; c < 3; c++) rgba[d + c] = Math.round((q.rgba[s + c] * a + rgba[d + c] * under * (1 - a)) / out)
          rgba[d + 3] = Math.round(out * 255)
        }
      }
      const made = { rgba, width, height, cx: x0 + width / 2, cy: y0 + height / 2, psd, path: paths[0] }
      cache.set(key, made)
      return made
    }
    let screenCache
    async function screen() {
      if (screenCache !== undefined) return screenCache
      const doc = Object.values(psds)[0]
      if (!doc) return (screenCache = null)
      try { screenCache = pictureOf((await need('FoartPsd').renderWhole(doc)).canvas, k) } catch { screenCache = null }
      return screenCache
    }
    // 特效扫光核心在页面里是按需加载的（和模板制作、特效版块导出一样）：第一次用时把它的脚本挂上
    async function sweepCore() {
      if (root.NovaFlowSweepLight) return root.NovaFlowSweepLight
      if (typeof document === 'undefined') throw new Error('特效扫光还没有就绪')
      const bare = (u) => String(u || '').split('#')[0].split('?')[0].split('/').pop()
      let src = './sweep-light.core.js'
      for (const tag of document.querySelectorAll('script[src]')) if (bare(tag.getAttribute('src')) === 'sweep-light.core.js') src = tag.getAttribute('src')
      await new Promise((resolve, reject) => { const tag = document.createElement('script'); tag.src = src; tag.onload = resolve; tag.onerror = () => reject(new Error('特效扫光没有加载')); document.head.appendChild(tag) })
      return need('NovaFlowSweepLight', '特效扫光')
    }
    async function sweep(pic, options = {}) {
      const L = await sweepCore()
      const made = L.generateSweepSequence(new Uint8ClampedArray(pic.rgba.buffer, pic.rgba.byteOffset, pic.rgba.byteLength), pic.width, pic.height, options.scheme && options.scheme !== 'base' ? { blend: 'add', frames: 40, ...options } : { scheme: 'base', frames: 20, colorMode: 'white', blend: 'add', angle: 25, intensity: 0.75, width: 0.4, glow: 0.45, ...options })
      // the core returns additive light with alpha: as straight-alpha pictures (colour = light / strength, alpha = strength)
      const frames = made.frames.map((f) => {
        const w = f.w || made.w, h = f.h || made.h, out = new Uint8Array(w * h * 4)
        for (let i = 0; i < out.length; i += 4) { const a = f.data[i + 3] / 255, r = f.data[i] * a, g = f.data[i + 1] * a, b = f.data[i + 2] * a, m = Math.max(r, g, b); if (m < 1) continue; out[i] = r * 255 / m; out[i + 1] = g * 255 / m; out[i + 2] = b * 255 / m; out[i + 3] = m }
        return { rgba: out, width: w, height: h }
      })
      return { frames }
    }
    /** 特效版块生成一层。around = 围着的图（没有 = 通用：用一块中性方块定大小，不给模型看）。 */
    const dataUrlOf = async (picture) => { const file = await pngFile(picture, 'picture.png'); return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file) }) }
    /** 三帧拼一张（深灰底），给模型看做出来的特效对不对。 */
    async function sheetOf(frames) {
      const picks = [0.2, 0.5, 0.8].map((t) => frames[Math.min(frames.length - 1, Math.floor(frames.length * t))]), cell = 256
      const canvas = canvasOf(cell * 3, cell), ctx = canvas.getContext('2d')
      ctx.fillStyle = '#3a3a44'; ctx.fillRect(0, 0, cell * 3, cell)
      for (const [i, f] of picks.entries()) {
        const one = canvasOf(f.width, f.height)
        one.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(f.rgba.buffer, f.rgba.byteOffset, f.rgba.byteLength), f.width, f.height), 0, 0)
        const k = Math.min(cell / f.width, cell / f.height)
        ctx.drawImage(one, i * cell + (cell - f.width * k) / 2, (cell - f.height * k) / 2, f.width * k, f.height * k)
      }
      const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type: 'image/png' }) : await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
      return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob) })
    }
    /**
     * 特效版块生成一层。能看图的模型在两头把关：先看着要围的那张图把描述重写成只讲光效的一句（seeEffect），
     * 做完再看三帧，出现文字或无关物体就重做一次（judgeEffect）。两个都没有时照清单里那句直接做。
     */
    async function effect({ description, loop, seconds, around, size = 0, retry = 0, judged = false, written = '', range = '', hug = false }) {
      let wording = written, element = ''
      if (around && (typeof seeEffect === 'function' || typeof judgeEffect === 'function')) { try { element = await dataUrlOf(around) } catch { element = '' } }
      if (!wording && element && typeof seeEffect === 'function') { try { wording = await seeEffect(element, description) } catch { wording = '' } }
      // 一次出两个候选，让模型看着挑更好看的那个（同一句话两次出来的差别很大，只出一个就是碰运气）；重做的那次只出一个
      const count = !judged && typeof pickEffect === 'function' ? 2 : 1
      const list = await effectOnce({ description: (judged ? 'Abstract glowing light and particles only. ' : '') + (wording || description), loop, seconds, around, size, retry, range, count, hug })
      let made = list[0]
      if (list.length > 1) {
        try { const sheets = []; for (const one of list) sheets.push(await sheetOf(one.frames)); const best = await pickEffect(sheets, description); if (list[best]) { made = list[best]; say('两个候选里挑了第 ' + (best + 1) + ' 个') } } catch { made = list[0] }
      }
      if (!judged && typeof judgeEffect === 'function') {
        let why = ''
        try { why = await judgeEffect(await sheetOf(made.frames), description, element) } catch { why = '' }
        if (why) { say('这条特效和要求不符（' + why + '），重做一次'); return effect({ description, loop, seconds, around, size, retry: retry + 1, judged: true, written: wording, range, hug }) }
      }
      return made
    }
    async function effectOnce({ description, loop, seconds, around, size = 0, retry = 0, range = '', count = 1, hug = false }) {
      const M = need('NovaFlowAifxMvp', '特效版块')
      if (signal && signal.aborted) throw new Error('已停止')
      await M.open(); await sleep(600)
      M.setMode('picture')
      const side = Math.max(48, Math.round(size || neutral))                                // 通用特效：格子大小（清单里图标的大小），没有就用默认
      // hug：通用的「围着图标」的常亮特效（中奖光）。不给它看图时模型会把东西堆在正中间、盖住图标（本机实跑：一个粉色圆盘）。
      // 给它一块和格子一样大的圆角浅色方块当主体，让它照着这块的轮廓在外圈做；特效版块会把方块本身从结果里去掉。
      const tile = () => { const canvas = canvasOf(side, side), ctx = canvas.getContext('2d'), r = side * 0.2; ctx.fillStyle = '#d9cdf2'; ctx.beginPath(); ctx.moveTo(r, 0); ctx.arcTo(side, 0, side, side, r); ctx.arcTo(side, side, 0, side, r); ctx.arcTo(0, side, 0, 0, r); ctx.arcTo(0, 0, side, 0, r); ctx.closePath(); ctx.fill(); return pictureOf(canvas, 1) }
      const shown = Boolean(around) || (hug && !around)
      const base = around || (hug ? tile() : { rgba: new Uint8Array(side * side * 4).fill(255), width: side, height: side })
      await M.clearTemplate?.()
      await M.loadSourceFiles([await pngFile(base, shown ? 'picture.png' : 'generic.png')])
      await sleep(1200)
      // 特效做多大 = 特效版块自己的「范围」：紧贴 / 标准 / 宽 / 很宽（主体四周给特效留多少地方）。
      // 2026-12-01 放进游戏画面比过：单个图标上的爆开用「紧贴」就落在它自己那一格里、画面照样好看；之前爆得满屏是这里一律留了大空。
      const share = { tight: '0.8', standard: '0.6', wide: '0.4', widest: '0.28' }[range] || ''
      const picker = share ? document.querySelector('[data-action="reach"]') : null
      if (picker && picker.value !== share) { picker.value = share; picker.dispatchEvent(new Event('change', { bubbles: true })); await sleep(600) }
      // a generic effect is made without the picture; one around a picture says so and the panel keeps the picture in view
      M.setSupplement((shown ? '' : 'generic: ') + description + (retry ? ' ' : ''))
      M.setCandidateCount(count)
      const before = M.getState().candidates.length
      say('正在生成：' + description.slice(0, 40) + (description.length > 40 ? '…' : ''))
      await M.runProductionPipeline()
      for (let i = 0; i < 600 && M.getState().isGenerating; i++) { if (signal && signal.aborted) { M.cancel?.(); throw new Error('已停止') } await sleep(1000) }
      const state = M.getState(), all = state.candidates || []
      const fresh = (all.length >= before + count ? all.slice(before) : all.slice(-count)).filter((c) => c && c.frames && c.frames.length)
      if (!fresh.length) throw new Error(state.detail || state.status || '特效没有生成出来')
      const list = []
      for (const candidate of fresh) {
        const raw = []
        for (const frame of candidate.frames) raw.push(pictureOf(await loadFrame(frame)))
        const solid = candidate.blend === 'normal'
        const { frames, box } = keyFrames(raw, solid)
        const place = candidate.place || { x: 0.2, y: 0.2, w: 0.6, h: 0.6 }
        if (around && !solid) bleedInward(frames, box, place, around)
        const scale = base.width / (place.w * box.W)                                       // 生成画面的像素 → 输出像素
        list.push({ frames, blend: solid ? 'normal' : 'additive', scale,
          dx: ((box.x + box.w / 2) - (place.x + place.w / 2) * box.W) * scale, dy: ((box.y + box.h / 2) - (place.y + place.h / 2) * box.H) * scale, looped: Boolean(candidate.looped) })
      }
      return list
    }
    /**
     * 角色动作：软件自己的视频生成（首帧 = 尾帧 = 原图垫绿幕，所以接回待机不跳）→ 视频抠图的 AI 抠图
     * （节点出主体蒙版 + 抠图算法，边缘净化 / 边缘去色照默认开）→ 透明序列，按原图大小、带相对原图中心的偏移。
     * 2026-11-30 用户：自己写的抠色留一圈黑边，「有没有用FOART视频抠图功能」— 所以只走软件的抠图。
     */
    async function clip({ description, seconds, loop, source }) {
      const U = need('NovaFlowXiaotaoUpload', '上传'), G0 = need('NovaFlowAiSequenceGeneration', '视频生成'), bridge = need('NovaFlowAiSequenceAssetBridge', '视频资源')
      const matting = need('NovaFlowGreenScreenMatting', '视频抠图'), api = root.electronAPI
      if (typeof api?.aiSeqRembgBatch !== 'function') throw new Error('视频抠图接口还没有就绪')
      if (signal && signal.aborted) throw new Error('已停止')
      // 1) 绿幕垫板：宽的素材用 832×384，其余 512×512；素材占画面的 0.86 / 0.6（给动作留地方）
      const wide = source.width > source.height * 1.5, CW = wide ? 832 : 512, CH = wide ? 384 : 512, fill = wide ? 0.86 : 0.6
      const k = fill * Math.min(CW / source.width, CH / source.height), pw = Math.round(source.width * k), ph = Math.round(source.height * k), px = Math.round((CW - pw) / 2), py = Math.round((CH - ph) / 2)
      const plate = canvasOf(CW, CH), pctx = plate.getContext('2d')
      pctx.fillStyle = '#00ff00'; pctx.fillRect(0, 0, CW, CH)
      const sprite = canvasOf(source.width, source.height)
      sprite.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(source.rgba.buffer, source.rgba.byteOffset, source.rgba.byteLength), source.width, source.height), 0, 0)
      pctx.imageSmoothingQuality = 'high'; pctx.drawImage(sprite, px, py, pw, ph)
      const blob = plate.convertToBlob ? await plate.convertToBlob({ type: 'image/png' }) : await new Promise((resolve) => plate.toBlob(resolve, 'image/png'))
      const stamp = Date.now().toString(36)
      const first = new File([blob], 'foart_set_' + stamp + '_a.png', { type: 'image/png' }), last = new File([blob], 'foart_set_' + stamp + '_b.png', { type: 'image/png' })
      // 2) 视频生成：和手动放首尾帧、点生成同一条路
      say('正在生成角色动作：' + description.slice(0, 36) + (description.length > 36 ? '…' : ''))
      const host = U.createUploadHost(root)
      await host.place({ destination: U.destinationById('first_frame'), file: first, kind: 'image', name: first.name })
      await host.place({ destination: U.destinationById('last_frame'), file: last, kind: 'image', name: last.name })
      let gen = root.NovaFlowAiSequenceGeneration
      if (gen.status()?.state === 'running') throw new Error('已有视频任务在执行，请等它做完')
      const before = new Set((gen.resources() || []).map((r) => r.id)), initial = gen.status(), started = Date.now()
      // 写清单的模型看不到图，会把角色说成别的东西（本机实跑：写了 green girl / blue boy，视频就把小恐龙画成了真人女孩）。
      // 所以把「是谁」的词换成 character，并先交代：就是画面里这几个角色，样子不变，只做动作。
      // 有能看图的模型：让它看着这张角色图重写动作（只说图里有的）。没有，才用清单里那句并换掉「是谁」的词。
      let seen = ''
      if (typeof look === 'function') {
        try { const file = await pngFile(source, 'character.png'); seen = await look(await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file) }), description) } catch { seen = '' }
      }
      const motion = seen || String(description).replace(/\b(?:girl|boy|woman|man|lady|guy|kid|child|person|human|people)(s?)\b/gi, 'character$1')
      const prompt = 'The exact same characters as in the picture keep their design, shape, colours and props unchanged, and only move: ' + motion + ' Fixed camera, no zoom, no camera movement. The solid flat green screen background is completely static with no colour or lighting change.'
      // the clip must have the plate's own size: otherwise the page's last size crops the plate (a wide scene came back portrait)
      try { gen.setRequest({ size: { width: CW, height: CH } }) } catch {}
      await sleep(700)
      gen.setRequest({ action: 'generate_video', target: 'video', prompt, seconds: Math.max(1, Math.min(6, Number(seconds) || 3)), loop: true })
      await sleep(200)
      await root.NovaFlowAiSequenceGeneration.submit(signal || undefined)
      let resource = null
      for (let i = 0; i < 900 && !resource; i++) {
        if (signal && signal.aborted) { try { await root.NovaFlowAiSequenceGeneration.cancel?.() } catch {} throw new Error('已停止') }
        await sleep(1000)
        gen = root.NovaFlowAiSequenceGeneration
        const status = gen.status()
        if (status?.state === 'error' && JSON.stringify(status) !== JSON.stringify(initial)) throw new Error(status.message || '角色视频没有生成出来')
        // only what THIS task produced counts (the two frames just placed are resources too)
        const fresh = status?.promptId && status.promptId !== initial?.promptId
        const produced = fresh ? (gen.resources() || []).filter((r) => !before.has(r.id) && (r.promptId === status.promptId || String(r.id).startsWith(status.promptId + ':'))) : []
        if (status?.state === 'done' && produced.length) resource = produced[produced.length - 1]
        if (!fresh && status?.state !== 'running' && Date.now() - started > 20000) throw new Error('视频任务没有启动，请检查算力节点')
      }
      if (!resource) throw new Error('角色视频等了太久没有出来')
      // 任务刚报完成时成片可能还在往页面里收：等它到，取资源卡上正在放的那段。线上实测：页面在后台时 40 秒不够
      // （第一段读到了，第二段没读到，整项作废），所以最多等 3 分钟。
      let video = null, why = ''
      for (let i = 0; i < 90 && !video; i++) {
        if (signal && signal.aborted) throw new Error('已停止')
        for (const resolve of [bridge.resolveMediaResource, bridge.resolveVideoResource]) {
          if (video || typeof resolve !== 'function') continue
          try {
            const found = await resolve.call(bridge, resource.id)
            video = found?.blob || found?.file || root.NovaFlowWebRuntime?.fileForToken?.(found?.localPath) || null
            if (!video && (found?.objectUrl || found?.url)) video = await (await fetch(found.objectUrl || found.url)).blob()
          } catch (error) { why = String(error?.message || error) }
        }
        if (!video) {
          const card = [...document.querySelectorAll('[data-novaflow-ai-resource-card="1"]')].find((el) => { const id = el.getAttribute('data-novaflow-ai-resource-id') || ''; return id === resource.id || (resource.name && id.endsWith('::' + resource.name)) })
          const src = card?.querySelector('video')?.currentSrc || card?.querySelector('video')?.src || ''
          if (/^blob:|^https?:/.test(src)) { try { const got = await fetch(src); if (got.ok) video = await got.blob() } catch {} }
        }
        if (!video) await sleep(2000)
      }
      if (!video) throw new Error('生成的角色视频读不出来' + (why ? '：' + why : ''))
      // 3) 逐帧读出来（24 帧/秒）
      const element = document.createElement('video'); element.muted = true; element.playsInline = true; element.src = URL.createObjectURL(video)
      await new Promise((resolve, reject) => { element.onloadeddata = resolve; element.onerror = () => reject(new Error('角色视频解不开')) })
      const W = element.videoWidth, H = element.videoHeight, fps = 24, count = Math.max(2, Math.round(element.duration * fps))
      if (Math.abs(W / H - CW / CH) > 0.03) throw new Error('角色视频的尺寸没有按垫板来（' + W + '×' + H + '），没法对回原图')
      const work = canvasOf(W, H), wctx = work.getContext('2d', { willReadFrequently: true }), frames = [], shots = []
      for (let i = 0; i < count; i++) {
        element.currentTime = Math.min(element.duration - 0.001, (i + 0.5) / fps)
        await new Promise((resolve) => { element.onseeked = resolve })
        wctx.drawImage(element, 0, 0, W, H)
        const data = wctx.getImageData(0, 0, W, H)
        frames.push({ width: W, height: H, data: data.data })
        const png = work.convertToBlob ? await work.convertToBlob({ type: 'image/png' }) : await new Promise((resolve) => work.toBlob(resolve, 'image/png'))
        shots.push({ bytes: new Uint8Array(await png.arrayBuffer()), decodedFrameIndex: i, mediaTime: i / fps, timeSec: i / fps })
      }
      URL.revokeObjectURL(element.src)
      // 4) 视频抠图（AI 抠图）：蒙版来自抠图节点（没有节点时软件会在浏览器里跑同一个模型）
      say('正在抠出角色（视频抠图）…')
      const masked = await api.aiSeqRembgBatch({ jobId: 'foart-set-' + stamp, kind: 'video', fps, totalFrames: count, rendererDecodedFrames: shots, rendererFrameWidth: W, rendererFrameHeight: H, returnMaskOnly: true, video: { fileName: 'foart_set_' + stamp + '.mp4' } })
      if (!masked?.ok || !masked.alphaBytes) throw new Error(masked?.error || '视频抠图没有做出来')
      const stride = W * H, entries = new Map(), masks = new Map()
      frames.forEach((frame, i) => { entries.set(i, { frame }); masks.set(i, new Uint8ClampedArray(masked.alphaBytes.buffer, masked.alphaBytes.byteOffset + i * stride, stride)) })
      const sequence = { frames: entries, masks, maskWidth: W, maskHeight: H }, profile = matting.prepareSequenceReference(sequence)
      const cut = []
      let x0 = W, y0 = H, x1 = -1, y1 = -1
      for (const [i, entry] of entries) {
        const result = matting.matte(entry.frame, { enabled: true, preserveShadow: false, cleanEdges: true, edgeDecolor: true, sheerMaterial: false, subjectMask: { data: masks.get(i), width: W, height: H }, requireSubjectMask: true, sequenceProfile: profile, sequence })
        const rgba = result ? new Uint8Array(result.data) : new Uint8Array(stride * 4)
        for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (rgba[(y * W + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
        cut.push(rgba)
      }
      if (x1 < x0) throw new Error('抠出来是空的')
      x0 = Math.max(0, x0 - 4); y0 = Math.max(0, y0 - 4); x1 = Math.min(W - 1, x1 + 4); y1 = Math.min(H - 1, y1 + 4)
      // 5) 裁到整段的并集，缩回原图大小，每秒 15 张
      const cw = x1 - x0 + 1, ch = y1 - y0 + 1, back = (source.width / pw) * (CW / W), outFps = 15
      const picked = Array.from({ length: Math.max(3, Math.round((count - 1) / fps * outFps)) }, (_, j) => Math.min(count - 1, Math.round(j * fps / outFps)))
      const full = canvasOf(W, H), fctx = full.getContext('2d')
      const out = picked.map((q) => {
        fctx.putImageData(new ImageData(new Uint8ClampedArray(cut[q].buffer), W, H), 0, 0)
        const piece = canvasOf(cw, ch); piece.getContext('2d').drawImage(full, x0, y0, cw, ch, 0, 0, cw, ch)
        return pictureOf(piece, back)
      })
      const sx = CW / W
      return { frames: out, fps: outFps, dx: ((x0 + x1 + 1) / 2 * sx - (px + pw / 2)) * (source.width / pw), dy: ((y0 + y1 + 1) / 2 * sx - (py + ph / 2)) * (source.width / pw) }
    }
    return { picture, screen, sweep, effect, clip, write, say }
  }

  const api = Object.freeze({ create, keyFrames, pictureOf })
  root.FoartSetMakers = api
})(typeof window === 'undefined' ? globalThis : window)
