// Foart 工程画面自检（2026-11-30）。把一个 Spine 工程按运行时的规则画进真实界面的截图里，再量：
//   边缘有没有被切、循环稳不稳、亮底上会不会发白、抠出来的图有没有黑边 / 绿边。
// 甜入心境那次这些都是做完一遍被用户指出来才返工的（一圈黑边、亮紫底上叠加发白、射线被画布切掉）。
// 纯算法，不用画布：浏览器和 node 测试里都能跑。图片 = { rgba, width, height }（非预乘）。
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  root.FoartSpineCheck = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
  const hexRgba = (c) => { const s = String(c || 'ffffffff'); return [0, 2, 4, 6].map((i) => parseInt(s.slice(i, i + 2), 16) / 255) }

  // ---- 播放：骨骼层级 + 关键帧线性插值 + 换图（阶跃）+ 插槽颜色 ----------------------------------------------
  function valueAt(keys, t, fields, fallback) {
    if (!keys || !keys.length) return fallback
    const time = (k) => k.time || 0, get = (k, f, i) => (k[f] == null ? fallback[i] : k[f])
    if (t <= time(keys[0])) return fields.map((f, i) => get(keys[0], f, i))
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1], b = keys[i]
      if (t <= time(b)) {
        const span = time(b) - time(a), u = !span || a.curve === 'stepped' ? 0 : (t - time(a)) / span
        return fields.map((f, c) => get(a, f, c) + (get(b, f, c) - get(a, f, c)) * u)
      }
    }
    return fields.map((f, i) => get(keys[keys.length - 1], f, i))
  }
  const mul = (a, b) => [a[0] * b[0] + a[1] * b[3], a[0] * b[1] + a[1] * b[4], a[0] * b[2] + a[1] * b[5] + a[2], a[3] * b[0] + a[4] * b[3], a[3] * b[1] + a[4] * b[4], a[3] * b[2] + a[4] * b[5] + a[5]]

  /** json = Spine 工程数据；pictures = Map(图名 → 图片)。 */
  function player(json, pictures) {
    const skins = Array.isArray(json.skins) ? json.skins : Object.entries(json.skins || {}).map(([name, attachments]) => ({ name, attachments }))
    const atts = new Map()
    for (const skin of skins) for (const [slot, list] of Object.entries(skin.attachments || {})) for (const [name, a] of Object.entries(list)) atts.set(slot + '\n' + name, a)
    const animation = (name) => (json.animations || {})[name] || {}
    function duration(name) {
      let end = 0
      const a = animation(name)
      for (const group of [a.bones, a.slots]) for (const lines of Object.values(group || {})) for (const line of Object.values(lines)) for (const k of line) end = Math.max(end, k.time || 0)
      return end
    }
    function pose(name, t) {
      const a = animation(name), world = new Map()
      for (const b of json.bones) {
        const lines = (a.bones || {})[b.name] || {}
        const [dx, dy] = valueAt(lines.translate, t, ['x', 'y'], [0, 0])
        const rot = (b.rotation || 0) + valueAt(lines.rotate, t, ['value'], [0])[0]
        const [kx, ky] = valueAt(lines.scale, t, ['x', 'y'], [1, 1])
        const sx = (b.scaleX == null ? 1 : b.scaleX) * kx, sy = (b.scaleY == null ? 1 : b.scaleY) * ky
        const c = Math.cos(rot * Math.PI / 180), s = Math.sin(rot * Math.PI / 180)
        const local = [c * sx, -s * sy, (b.x || 0) + dx, s * sx, c * sy, (b.y || 0) + dy]
        world.set(b.name, b.parent ? mul(world.get(b.parent), local) : local)
      }
      return world
    }
    /** 这一刻每个插槽画什么：[{ slot, blend, region, picture, attachment, rgba:[r,g,b,a], matrix（图片像素 → 骨架坐标，y 朝上）}] */
    function layers(name, t) {
      const a = animation(name), world = pose(name, t), out = []
      for (const slot of json.slots) {
        const lines = (a.slots || {})[slot.name] || {}
        let region = slot.attachment || null
        for (const k of lines.attachment || []) if ((k.time || 0) <= t + 1e-6) region = k.name == null ? null : k.name
        if (!region) continue
        const at = atts.get(slot.name + '\n' + region)
        if (!at) continue
        const picture = pictures.get(at.path || region)
        if (!picture) continue
        let rgba = hexRgba(slot.color)
        if (lines.rgba && lines.rgba.length) {
          const keys = lines.rgba.map((k) => { const c = hexRgba(k.color); return { time: k.time || 0, r: c[0], g: c[1], b: c[2], a: c[3] } })
          rgba = valueAt(keys, t, ['r', 'g', 'b', 'a'], [1, 1, 1, 1])
        }
        if (rgba[3] <= 0.002) continue
        const kx = (at.width || picture.width) / picture.width * (at.scaleX == null ? 1 : at.scaleX), ky = (at.height || picture.height) / picture.height * (at.scaleY == null ? 1 : at.scaleY)
        const ar = (at.rotation || 0) * Math.PI / 180, c = Math.cos(ar), s = Math.sin(ar)
        const image = [kx, 0, -picture.width / 2 * kx, 0, -ky, picture.height / 2 * ky]         // 像素（v 朝下）→ 附件
        const place = [c, -s, at.x || 0, s, c, at.y || 0]
        out.push({ slot: slot.name, blend: slot.blend || 'normal', region, picture, attachment: at, rgba, matrix: mul(world.get(slot.bone), mul(place, image)) })
      }
      return out
    }
    /**
     * 画一帧。target = { width, height, originX, originY, scale? }：骨架原点落在画面的 (originX, originY)，y 朝下。
     * background = 同尺寸 RGBA（真实界面截图）或 null（透明）。返回 RGBA。
     */
    function render(name, t, target, background = null) {
      const W = target.width, H = target.height, k = target.scale || 1
      const out = new Uint8ClampedArray(W * H * 4)
      if (background) out.set(background.rgba || background)
      for (const layer of layers(name, t)) {
        const m = mul([k, 0, target.originX, 0, -k, target.originY], layer.matrix)          // 像素 → 画面
        const det = m[0] * m[4] - m[1] * m[3]
        if (!det) continue
        const inv = [m[4] / det, -m[1] / det, (m[1] * m[5] - m[4] * m[2]) / det, -m[3] / det, m[0] / det, (m[3] * m[2] - m[0] * m[5]) / det]
        const p = layer.picture, corners = [[0, 0], [p.width, 0], [0, p.height], [p.width, p.height]].map(([u, v]) => [m[0] * u + m[1] * v + m[2], m[3] * u + m[4] * v + m[5]])
        const x0 = clamp(Math.floor(Math.min(...corners.map((q) => q[0]))), 0, W), x1 = clamp(Math.ceil(Math.max(...corners.map((q) => q[0]))), 0, W)
        const y0 = clamp(Math.floor(Math.min(...corners.map((q) => q[1]))), 0, H), y1 = clamp(Math.ceil(Math.max(...corners.map((q) => q[1]))), 0, H)
        const [tr, tg, tb, ta] = layer.rgba, src = p.rgba
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const u = inv[0] * (x + 0.5) + inv[1] * (y + 0.5) + inv[2] - 0.5, v = inv[3] * (x + 0.5) + inv[4] * (y + 0.5) + inv[5] - 0.5
          if (u < -1 || v < -1 || u > p.width || v > p.height) continue
          const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv
          let r = 0, g = 0, b = 0, a = 0
          for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
            const px = iu + i, py = iv + j
            if (px < 0 || py < 0 || px >= p.width || py >= p.height) continue
            const w = (i ? fu : 1 - fu) * (j ? fv : 1 - fv), o = (py * p.width + px) * 4, al = src[o + 3] * w
            r += src[o] * al; g += src[o + 1] * al; b += src[o + 2] * al; a += al
          }
          if (a <= 0) continue
          r /= a; g /= a; b /= a
          const al = a / 255 * ta, o = (y * W + x) * 4
          if (layer.blend === 'additive') {
            out[o] = out[o] + r * tr * al; out[o + 1] = out[o + 1] + g * tg * al; out[o + 2] = out[o + 2] + b * tb * al
            out[o + 3] = Math.max(out[o + 3], al * 255)
          } else if (layer.blend === 'screen') {
            out[o] = 255 - (255 - out[o]) * (255 - r * tr * al) / 255; out[o + 1] = 255 - (255 - out[o + 1]) * (255 - g * tg * al) / 255; out[o + 2] = 255 - (255 - out[o + 2]) * (255 - b * tb * al) / 255
            out[o + 3] = Math.max(out[o + 3], al * 255)
          } else {
            out[o] = out[o] * (1 - al) + r * tr * al; out[o + 1] = out[o + 1] * (1 - al) + g * tg * al; out[o + 2] = out[o + 2] * (1 - al) + b * tb * al
            out[o + 3] = out[o + 3] + (255 - out[o + 3]) * al
          }
        }
      }
      return out
    }
    return { duration, pose, layers, render, animations: () => Object.keys(json.animations || {}) }
  }

  // ---- 检查 -------------------------------------------------------------------------------------------------
  /** 图片有没有贴到自己的画布边（界面特效不许被切）：返回最外 2 像素里最大的透明度 0~255。 */
  function edgeAlpha(picture) {
    const { rgba, width: w, height: h } = picture
    let worst = 0
    const see = (x, y) => { const a = rgba[(y * w + x) * 4 + 3]; if (a > worst) worst = a }
    for (let x = 0; x < w; x++) for (const y of [0, 1, h - 2, h - 1]) if (y >= 0 && y < h) see(x, y)
    for (let y = 0; y < h; y++) for (const x of [0, 1, w - 2, w - 1]) if (x >= 0 && x < w) see(x, y)
    return worst
  }
  /** 往画布边淡出（修被切的边）：最外 share（默认 12%）一圈渐隐。返回新图。 */
  function fadeEdge(picture, share = 0.12) {
    const { rgba, width: w, height: h } = picture, out = new Uint8Array(rgba), band = Math.max(2, share * Math.min(w, h))
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const e = Math.min(x, w - 1 - x, y, h - 1 - y) / band
      if (e < 1) out[(y * w + x) * 4 + 3] = Math.round(out[(y * w + x) * 4 + 3] * Math.pow(Math.max(0, e), 1.5))
    }
    return { rgba: out, width: w, height: h }
  }
  /** 一圈循环稳不稳：每帧的亮度和铺开的范围。swing = (最大 - 最小) / 最大。 */
  function loopSteadiness(frames) {
    const light = [], reach = []
    for (const f of frames) {
      let sum = 0, x0 = f.width, x1 = -1
      for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
        const o = (y * f.width + x) * 4, v = Math.max(f.rgba[o], f.rgba[o + 1], f.rgba[o + 2]) * f.rgba[o + 3] / 255
        sum += v
        if (v > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x }
      }
      light.push(sum / (f.width * f.height)); reach.push(x1 >= x0 ? x1 - x0 + 1 : 0)
    }
    const swing = (list) => { const hi = Math.max(...list), lo = Math.min(...list); return hi > 0 ? (hi - lo) / hi : 0 }
    // 一呼一吸的光本来就有明暗（脉冲、呼吸）：那不算毛病。算毛病的是「接不上」（最后一张回到第一张时跳一下）和「闪」（相邻两张忽明忽暗）。
    const hi = Math.max(...light, 0), steps = light.slice(1).map((v, i) => Math.abs(v - light[i])).sort((x, y) => x - y)
    const typical = hi > 0 && steps.length ? steps[steps.length >> 1] / hi : 0
    const seam = hi > 0 && light.length > 2 ? Math.abs(light[light.length - 1] - light[0]) / hi : 0
    return { lightSwing: swing(light), reachSwing: swing(reach), seam, flicker: typical, light, reach }
  }
  /** 画进界面以后有多少地方发白了（叠加在亮底上）：特效盖到的像素里，三个通道都顶到 250 而底图没有的占比。 */
  function blowOut(rendered, background) {
    const a = rendered.rgba || rendered, b = background.rgba || background
    let touched = 0, white = 0
    for (let o = 0; o < a.length; o += 4) {
      if (Math.abs(a[o] - b[o]) + Math.abs(a[o + 1] - b[o + 1]) + Math.abs(a[o + 2] - b[o + 2]) < 12) continue
      touched += 1
      if (a[o] >= 250 && a[o + 1] >= 250 && a[o + 2] >= 250 && !(b[o] >= 250 && b[o + 1] >= 250 && b[o + 2] >= 250)) white += 1
    }
    return { touched, white, share: touched ? white / touched : 0 }
  }
  /**
   * 抠出来的图的边：dark = 轮廓那一圈比往里几个像素暗得多的占比（黑边）；green / magenta = 轮廓上还留着幕布色的占比。
   */
  function rim(picture) {
    const { rgba, width: w, height: h } = picture
    const alpha = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : rgba[(y * w + x) * 4 + 3])
    const lum = (o) => 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]
    let count = 0, dark = 0, green = 0, magenta = 0
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (alpha(x, y) < 128) continue
      let nx = 0, ny = 0, open = false
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (alpha(x + dx, y + dy) < 64) { nx -= dx; ny -= dy; open = true }
      if (!open || (!nx && !ny)) continue
      const ix = x + Math.sign(nx) * 5, iy = y + Math.sign(ny) * 5
      if (alpha(ix, iy) < 250) continue
      count += 1
      const o = (y * w + x) * 4, inner = (iy * w + ix) * 4, r = rgba[o], g = rgba[o + 1], b = rgba[o + 2]
      if (lum(o) < lum(inner) * 0.6 && lum(inner) > 60) dark += 1
      if (g - Math.max(r, b) > 60) green += 1
      if (Math.min(r, b) - g > 70 && !(Math.min(rgba[inner], rgba[inner + 2]) - rgba[inner + 1] > 50)) magenta += 1
    }
    return { count, dark: count ? dark / count : 0, green: count ? green / count : 0, magenta: count ? magenta / count : 0 }
  }

  const LIMITS = { edgeAlpha: 24, lightSwing: 0.3, reachSwing: 0.15, loopSeam: 0.25, loopFlicker: 0.3, loopVanish: 0.97, blowOut: 0.25, darkRim: 0.12, screenRim: 0.08 }
  /**
   * 整个工程查一遍。options：
   *   background / target   真实界面截图和骨架落点（给了才查发白）
   *   loops                 { 动画名: true | [插槽名] } 哪些动画（或其中哪几层）是循环：查接不接得上、闪不闪
   *   cutouts               [图名…] 或 (图名) => bool：哪些图是抠出来的主体（查黑边 / 幕布色）
   * 返回 { ok, issues: [{ kind, where, value, fix }] }，fix 是能自动修的办法名。
   */
  function inspect(json, pictures, options = {}) {
    const issues = [], play = player(json, pictures)
    const isCutout = typeof options.cutouts === 'function' ? options.cutouts : (name) => (options.cutouts || []).includes(name)
    const blendOf = new Map()
    for (const skin of (Array.isArray(json.skins) ? json.skins : [])) for (const [slot, list] of Object.entries(skin.attachments || {})) for (const [name, a] of Object.entries(list)) blendOf.set(a.path || name, (json.slots.find((s) => s.name === slot) || {}).blend || 'normal')
    for (const [name, picture] of pictures) {
      const edge = edgeAlpha(picture)
      if (edge > LIMITS.edgeAlpha && blendOf.get(name) !== 'normal' && !isCutout(name)) issues.push({ kind: 'edge-cut', where: name, value: edge, fix: 'fade-edge' })
      if (isCutout(name)) {
        const r = rim(picture)
        if (r.dark > LIMITS.darkRim) issues.push({ kind: 'dark-rim', where: name, value: r.dark, fix: 'rematte' })
        if (Math.max(r.green, r.magenta) > LIMITS.screenRim) issues.push({ kind: 'screen-rim', where: name, value: Math.max(r.green, r.magenta), fix: 'rematte' })
      }
    }
    for (const [name, on] of Object.entries(options.loops || {})) {
      if (!on) continue
      const a = (json.animations || {})[name] || {}
      for (const [slot, lines] of Object.entries(a.slots || {})) {
        if (Array.isArray(on) && !on.includes(slot)) continue                    // 只查循环的那几层：一次性的层从亮到灭是正常的
        const names = [...new Set((lines.attachment || []).map((k) => k.name).filter(Boolean))]
        if (names.length < 3) continue
        const att = new Map()
        for (const skin of (Array.isArray(json.skins) ? json.skins : [])) for (const [n, at] of Object.entries((skin.attachments || {})[slot] || {})) att.set(n, at.path || n)
        const frames = names.map((n) => pictures.get(att.get(n))).filter(Boolean)
        if (frames.length < 3 || frames.some((f) => isCutout([...pictures].find(([, p]) => p === f)?.[0]))) continue
        const s = loopSteadiness(frames)
        if ((s.seam > LIMITS.loopSeam && s.seam > 3 * s.flicker) || s.flicker > LIMITS.loopFlicker || s.lightSwing > LIMITS.loopVanish) issues.push({ kind: 'loop-pumps', where: name + ' / ' + slot, value: Math.max(s.lightSwing, s.reachSwing), fix: 'regenerate' })
      }
    }
    if (options.background && options.target) {
      for (const name of play.animations()) {
        const end = play.duration(name)
        let worst = 0
        for (let i = 0; i <= 8; i++) worst = Math.max(worst, blowOut(play.render(name, end * i / 8, options.target, options.background), options.background).share)
        if (worst > LIMITS.blowOut) issues.push({ kind: 'blow-out', where: name, value: worst, fix: 'normal-blend' })
      }
    }
    return { ok: !issues.length, issues }
  }

  return { player, edgeAlpha, fadeEdge, loopSteadiness, blowOut, rim, inspect, LIMITS }
})
