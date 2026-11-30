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

  function create({ psds = {}, divide = 1, write, say = () => {}, signal = null, neutral = 110 } = {}) {
    const k = 1 / (Number(divide) || 1), cache = new Map()
    const docOf = (name) => { const doc = psds[name] || (Object.keys(psds).length === 1 ? Object.values(psds)[0] : null); if (!doc) throw new Error('没有这个 PSD：' + name); return doc }
    async function picture(psd, path) {
      const key = psd + '\n' + path
      if (cache.has(key)) return cache.get(key)
      const P = need('FoartPsd', 'PSD 读取'), doc = docOf(psd), found = P.find(doc, path)
      if (!found.length) throw new Error('PSD 里没有这个图层：' + path)
      const drawn = await P.render(doc, found[0].id), pic = pictureOf(drawn.canvas, k)
      const out = { ...pic, cx: (drawn.left + drawn.canvas.width / 2) * k, cy: (drawn.top + drawn.canvas.height / 2) * k, psd, path }
      cache.set(key, out)
      return out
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
      const made = L.generateSweepSequence(new Uint8ClampedArray(pic.rgba.buffer, pic.rgba.byteOffset, pic.rgba.byteLength), pic.width, pic.height, { scheme: 'base', frames: 20, colorMode: 'white', blend: 'add', angle: 25, intensity: 0.75, width: 0.4, glow: 0.45, ...options })
      // the core returns additive light with alpha: as straight-alpha pictures (colour = light / strength, alpha = strength)
      const frames = made.frames.map((f) => {
        const w = f.w || made.w, h = f.h || made.h, out = new Uint8Array(w * h * 4)
        for (let i = 0; i < out.length; i += 4) { const a = f.data[i + 3] / 255, r = f.data[i] * a, g = f.data[i + 1] * a, b = f.data[i + 2] * a, m = Math.max(r, g, b); if (m < 1) continue; out[i] = r * 255 / m; out[i + 1] = g * 255 / m; out[i + 2] = b * 255 / m; out[i + 3] = m }
        return { rgba: out, width: w, height: h }
      })
      return { frames }
    }
    /** 特效版块生成一层。around = 围着的图（没有 = 通用：用一块中性方块定大小，不给模型看）。 */
    async function effect({ description, loop, seconds, around, retry = 0 }) {
      const M = need('NovaFlowAifxMvp', '特效版块')
      if (signal && signal.aborted) throw new Error('已停止')
      await M.open(); await sleep(600)
      M.setMode('picture')
      const base = around || { rgba: new Uint8Array(neutral * neutral * 4).fill(255), width: neutral, height: neutral }
      await M.clearTemplate?.()
      await M.loadSourceFiles([await pngFile(base, around ? 'picture.png' : 'generic.png')])
      await sleep(1200)
      // a generic effect is made without the picture; one around a picture says so and the panel keeps the picture in view
      M.setSupplement((around ? '' : 'generic: ') + description + (retry ? ' ' : ''))
      M.setCandidateCount(1)
      const before = M.getState().candidates.length
      say('正在生成：' + description.slice(0, 40) + (description.length > 40 ? '…' : ''))
      await M.runProductionPipeline()
      for (let i = 0; i < 600 && M.getState().isGenerating; i++) { if (signal && signal.aborted) { M.cancel?.(); throw new Error('已停止') } await sleep(1000) }
      const state = M.getState(), candidate = state.candidates[state.candidates.length - 1]
      if (!candidate || state.candidates.length <= before && !candidate.frames?.length) throw new Error(state.detail || state.status || '特效没有生成出来')
      const raw = []
      for (const frame of candidate.frames) raw.push(pictureOf(await loadFrame(frame)))
      const solid = candidate.blend === 'normal'
      const { frames, box } = keyFrames(raw, solid)
      const place = candidate.place || { x: 0.2, y: 0.2, w: 0.6, h: 0.6 }
      const scale = base.width / (place.w * box.W)                                         // 生成画面的像素 → 输出像素
      return { frames, blend: solid ? 'normal' : 'additive', scale,
        dx: ((box.x + box.w / 2) - (place.x + place.w / 2) * box.W) * scale, dy: ((box.y + box.h / 2) - (place.y + place.h / 2) * box.H) * scale, looped: Boolean(candidate.looped) }
    }
    async function clip() { throw new Error('角色动作（视频生成 + 抠图）这一步还没有接进整套流程') }
    return { picture, screen, sweep, effect, clip, write, say }
  }

  const api = Object.freeze({ create, keyFrames, pictureOf })
  root.FoartSetMakers = api
})(typeof window === 'undefined' ? globalThis : window)
