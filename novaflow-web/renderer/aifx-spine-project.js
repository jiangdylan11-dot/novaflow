// 特效 → Spine 工程: an old game's effect project is the SPEC (slots, frame counts, key times, loop, blend, names),
// the new game's picture is the SHAPE. Reads a Spine 4.x / 3.8 project (json + atlas + page images), takes the
// generated effect of the 特效 panel at the old project's own key times, sized around the new picture, and writes a
// project with the same names and timing. Light that lies ON the picture (扫光 / 流光) is never generated: it comes
// from the app's own 特效扫光 core (NovaFlowSweepLight) as its own additive slot.
//
//   const P = NovaFlowAifxSpineProject
//   const project = await P.readProject(files)              // File[] / {name, blob}[]: .json + .atlas + page images
//   P.sequenceSlots(project)                                 // the slots that play a frame sequence
//   const slot = P.buildSlotFrames(project, slotName, { frames, stage, place, picture, fps })
//   const sweep = P.sweepSlotFrames(project, slotName, slot, { rgba, width, height })
//   await P.writeProject(project, [slot, sweep], { write })  // same file names as the old project
(function (root, factory) {
  const api = factory(root)
  if (typeof module === 'object' && module.exports) module.exports = api
  if (root && typeof root === 'object') root.NovaFlowAifxSpineProject = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict'

  const MODEL_FPS = 24
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
  const baseOf = (name) => String(name || '').split(/[\\/]/).pop()
  const stemOf = (name) => baseOf(name).replace(/\.[a-z0-9]{1,6}$/i, '')
  const extOf = (name) => (/\.([a-z0-9]{1,6})$/i.exec(baseOf(name)) || [])[1]?.toLowerCase() || ''

  // ---- atlas ---------------------------------------------------------------------------------------------------
  // Spine 4 (size/format/filter/repeat/pma header, regions with xy/size/orig/offset or bounds/offsets) and 3.8.
  function parseAtlas(text) {
    const pages = []
    let page = null, region = null
    const nums = (v) => v.split(',').map((s) => Number(s.trim()))
    for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
      if (!raw.trim()) { page = null; region = null; continue }
      const indented = /^\s/.test(raw)
      const m = /^\s*([a-zA-Z]+)\s*:\s*(.*)$/.exec(raw)
      if (!page) { page = { name: raw.trim(), header: [], pma: false, regions: [] }; pages.push(page); continue }
      if (m && (indented || !region) && (indented ? region : true)) {
        const key = m[1], value = m[2].trim()
        if (!region) {
          page.header.push(raw.trim())
          if (key === 'size') [page.width, page.height] = nums(value)
          if (key === 'pma') page.pma = value === 'true'
          continue
        }
        if (key === 'xy') [region.x, region.y] = nums(value)
        else if (key === 'size') [region.width, region.height] = nums(value)
        else if (key === 'bounds') [region.x, region.y, region.width, region.height] = nums(value)
        else if (key === 'orig') [region.origW, region.origH] = nums(value)
        else if (key === 'offset') [region.offX, region.offY] = nums(value)
        else if (key === 'offsets') [region.offX, region.offY, region.origW, region.origH] = nums(value)
        else if (key === 'rotate') region.degrees = value === 'true' ? 90 : value === 'false' ? 0 : Number(value) || 0
        else if (key === 'index') region.index = Number(value)
        continue
      }
      region = { name: raw.trim(), page, x: 0, y: 0, width: 0, height: 0, degrees: 0, offX: 0, offY: 0, index: -1 }
      page.regions.push(region)
    }
    for (const p of pages) for (const r of p.regions) { if (r.origW == null) { r.origW = r.width; r.origH = r.height } }
    return pages
  }

  // ---- project -------------------------------------------------------------------------------------------------
  async function bytesOf(file) {
    if (file instanceof Uint8Array) return file
    const blob = file.blob || file
    if (blob instanceof Uint8Array) return blob
    return new Uint8Array(await blob.arrayBuffer())
  }
  async function textOf(file) { return new TextDecoder('utf-8').decode(await bytesOf(file)).replace(/^﻿/, '') }
  async function decodePixels(file) {
    if (file.rgba) return { width: file.width, height: file.height, rgba: file.rgba }
    const blob = file.blob instanceof Blob ? file.blob : file instanceof Blob ? file : new Blob([await bytesOf(file)])
    const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(bitmap.width, bitmap.height) : Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height })
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(bitmap, 0, 0)
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
    const out = { width: bitmap.width, height: bitmap.height, rgba: new Uint8Array(data.buffer.slice(0)) }
    bitmap.close && bitmap.close()
    return out
  }
  const isProjectFiles = (files) => {
    const names = Array.from(files || []).map((f) => baseOf(f.name).toLowerCase())
    return names.some((n) => n.endsWith('.atlas')) && names.some((n) => n.endsWith('.json'))
  }

  async function readProject(files) {
    files = Array.from(files || [])
    const atlasFile = files.find((f) => extOf(f.name) === 'atlas')
    if (!atlasFile) throw new Error('工程里没有 .atlas 文件')
    const stem = stemOf(atlasFile.name)
    const jsonFile = files.find((f) => extOf(f.name) === 'json' && stemOf(f.name) === stem) || files.find((f) => extOf(f.name) === 'json')
    if (!jsonFile) throw new Error('工程里没有骨骼 .json 文件（.skel 请先在 Spine 里导出为 JSON）')
    let json
    try { json = JSON.parse(await textOf(jsonFile)) } catch (_) { throw new Error('骨骼 .json 读不出来') }
    if (!json || !json.skeleton || !Array.isArray(json.slots)) throw new Error('这不是 Spine 骨骼 .json')
    const pages = parseAtlas(await textOf(atlasFile))
    if (!pages.length) throw new Error('.atlas 里没有图集页')
    const pageFiles = new Map()
    for (const page of pages) {
      const file = files.find((f) => baseOf(f.name) === page.name) || files.find((f) => baseOf(f.name).toLowerCase() === page.name.toLowerCase())
      if (!file) throw new Error('缺少图集图片：' + page.name)
      pageFiles.set(page.name, file)
    }
    const regions = new Map()
    for (const page of pages) for (const region of page.regions) regions.set(region.name, region)
    const project = { name: stem, jsonName: baseOf(jsonFile.name), atlasName: baseOf(atlasFile.name), json, pages, regions, pageFiles, pixels: new Map(), version: String(json.skeleton.spine || '4.2') }
    return project
  }

  const skinsOf = (json) => (Array.isArray(json.skins) ? json.skins : Object.entries(json.skins || {}).map(([name, attachments]) => ({ name, attachments })))

  /** Orig-size RGBA of one atlas region (packed whitespace restored, rotation undone). */
  async function regionRgba(project, name) {
    const region = project.regions.get(name)
    if (!region) throw new Error('图集里没有：' + name)
    let page = project.pixels.get(region.page.name)
    if (!page) { page = await decodePixels(project.pageFiles.get(region.page.name)); project.pixels.set(region.page.name, page) }
    const w = region.origW, h = region.origH, out = new Uint8Array(w * h * 4)
    const rot = region.degrees === 90
    const rw = region.width, rh = region.height      // unrotated size
    const left = region.offX, top = h - region.offY - rh
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      // a rotated region is stored turned 90° counter-clockwise (libGDX): page (px, py) = (x0 + y, y0 + rw - 1 - x)
      const px = rot ? region.x + y : region.x + x, py = rot ? region.y + rw - 1 - x : region.y + y
      if (px < 0 || py < 0 || px >= page.width || py >= page.height) continue
      const tx = left + x, ty = top + y
      if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue
      const s = (py * page.width + px) * 4, d = (ty * w + tx) * 4
      out[d] = page.rgba[s]; out[d + 1] = page.rgba[s + 1]; out[d + 2] = page.rgba[s + 2]; out[d + 3] = page.rgba[s + 3]
    }
    // a premultiplied page stores rgb·a: give the writer straight colour
    if (region.page.pma) for (let i = 0; i < out.length; i += 4) { const a = out[i + 3]; if (a && a < 255) for (let c = 0; c < 3; c++) out[i + c] = Math.min(255, Math.round(out[i + c] * 255 / a)) }
    return { width: w, height: h, rgba: out }
  }

  /**
   * The slots that play a frame sequence (attachment keys over 3+ pictures): their frame list in key order, key times,
   * display size (attachment), stored size (region orig), blend and whether the animation loops back to its start.
   */
  function sequenceSlots(project) {
    const json = project.json, skins = skinsOf(json), out = []
    for (const slot of json.slots) {
      const atts = new Map()
      for (const skin of skins) for (const [name, a] of Object.entries((skin.attachments || {})[slot.name] || {})) if (!a.type || a.type === 'region') atts.set(name, { ...a, skin: skin.name, path: a.path || a.name || name })
      let best = null
      for (const [animName, anim] of Object.entries(json.animations || {})) {
        const keys = (((anim.slots || {})[slot.name] || {}).attachment || []).map((k) => ({ time: Number(k.time) || 0, name: k.name == null ? null : String(k.name) }))
        const names = [...new Set(keys.map((k) => k.name).filter((n) => n && atts.has(n)))]
        if (names.length >= 3 && (!best || names.length > best.names.length)) best = { animation: animName, keys, names }
      }
      if (!best) continue
      const first = atts.get(best.names[0]), region = project.regions.get(first.path)
      if (!region) continue
      const end = Math.max(...Object.values(json.animations[best.animation].slots || {}).flatMap((tl) => Object.values(tl).flatMap((keys) => keys.map((k) => Number(k.time) || 0))), ...best.keys.map((k) => k.time))
      const lastKey = best.keys[best.keys.length - 1]
      const loop = Boolean(lastKey && lastKey.name && lastKey.name === best.keys[0].name && best.keys.length > best.names.length)
      out.push({
        slot: slot.name, bone: slot.bone, blend: slot.blend || 'normal', animation: best.animation, keys: best.keys, names: best.names,
        paths: best.names.map((n) => atts.get(n).path), attachments: Object.fromEntries(best.names.map((n) => [n, atts.get(n)])),
        display: { width: Number(first.width) || region.origW, height: Number(first.height) || region.origH },
        stored: { width: region.origW, height: region.origH }, duration: end, loop,
      })
    }
    return out
  }

  /**
   * The project's effect slot (the one an export writes: first additive sequence slot) played on black at `fps`, each
   * tick showing the picture keyed at or before it, at the slot's stored size. It is the material 特效换风格 redraws
   * when one finished project is changed by a sentence; buildSlotFrames({ same: true }) then puts the redrawn clip
   * back picture for picture. Light on black = colour × alpha (what the additive slot adds to the screen).
   */
  async function sourceSequence(project, fps = MODEL_FPS) {
    const slots = sequenceSlots(project)
    const spec = slots.find((s) => s.blend === 'additive') || slots[0]
    if (!spec) throw new Error('这个工程里没有序列帧插槽')
    const W = spec.stored.width, H = spec.stored.height
    const keys = spec.keys.slice().sort((a, b) => a.time - b.time)
    const last = keys[keys.length - 1]
    const end = spec.loop ? spec.duration : Math.max(spec.duration, (last ? last.time : 0) + 1 / fps)
    const count = Math.max(2, Math.round(end * fps))
    const cache = new Map()
    const lightOf = async (name) => {
      if (cache.has(name)) return cache.get(name)
      const out = new Uint8ClampedArray(W * H * 4)
      for (let i = 3; i < out.length; i += 4) out[i] = 255
      if (name && spec.attachments[name]) {
        const img = await regionRgba(project, spec.attachments[name].path)
        const ox = Math.round((W - img.width) / 2), oy = Math.round((H - img.height) / 2)
        for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
          const tx = x + ox, ty = y + oy
          if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue
          const s = (y * img.width + x) * 4, d = (ty * W + tx) * 4, a = img.rgba[s + 3] / 255
          out[d] = img.rgba[s] * a; out[d + 1] = img.rgba[s + 1] * a; out[d + 2] = img.rgba[s + 2] * a
        }
      }
      cache.set(name, out)
      return out
    }
    const frames = []
    for (let j = 0; j < count; j++) {
      const t = j / fps
      let name = keys.length ? keys[0].name : null
      for (const k of keys) if (k.time <= t + 1e-6) name = k.name
      frames.push(await lightOf(name))
    }
    return { slot: spec.slot, width: W, height: H, fps, seconds: end, loop: spec.loop, blend: spec.blend, frames }
  }

  // ---- frames ----------------------------------------------------------------------------------------------------
  /**
   * The new slot frames from the 特效 panel's result:
   *   frames  generated effect frames on black, at the model's 24 fps (canvases / images / {width,height,rgba})
   *   stage   {w, h} of those frames; place {x, y, w, h} = where the new picture sits in them (fractions)
   *   picture {width, height} of the new picture in its own pixels (the output is at that scale: 1x art → 1x project)
   * The canvas is centred on the picture (the attachment sits on its bone like the old one) and fits the effect.
   * Each old picture k takes the generated frame at its own key time; a loop fades its last keys into its start.
   */
  function buildSlotFrames(project, slotName, input) {
    const spec = sequenceSlots(project).find((s) => s.slot === slotName)
    if (!spec) throw new Error('这个插槽不是序列帧：' + slotName)
    const frames = (input.frames || []).map(readFrame)
    if (!frames.length) throw new Error('没有生成结果')
    const W = frames[0].width, H = frames[0].height
    const place = input.place || { x: 0.3, y: 0.3, w: 0.4, h: 0.4 }
    const cx = (place.x + place.w / 2) * W, cy = (place.y + place.h / 2) * H
    const pictureW = input.picture ? input.picture.width : place.w * W
    const k = pictureW / Math.max(1, place.w * W)     // stage px -> picture px
    // the effect's extent over the whole clip, symmetric about the picture's centre
    // (the brightest each spot gets over the clip: every visible spark is inside - Dylan 2026-11-29: 整体特效要显示完整，
    // 不能被切边)
    let hx = place.w * W / 2 * 1.08, hy = place.h * H / 2 * 1.08
    if (!input.whole) {
      const step = Math.max(1, Math.round(Math.min(W, H) / 256)), cols = Math.ceil(W / step), rows = Math.ceil(H / step)
      const peak = new Float32Array(cols * rows)
      for (const f of frames) for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
        const i = (r * step * W + q * step) * 4, v = Math.max(f.rgba[i], f.rgba[i + 1], f.rgba[i + 2])
        if (v > peak[r * cols + q]) peak[r * cols + q] = v
      }
      const lit = []
      let total = 0
      for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) { const v = peak[r * cols + q]; if (v > 8) { lit.push([Math.abs(q * step - cx), Math.abs(r * step - cy), v]); total += v } }
      const reach = (axis) => { lit.sort((a, b) => a[axis] - b[axis]); let sum = 0; for (const p of lit) { sum += p[2]; if (sum >= total) return p[axis] + step } return 0 }
      if (lit.length) { hx = Math.max(hx, reach(0)); hy = Math.max(hy, reach(1)) }
    }
    hx = Math.min(hx * 1.04, Math.max(cx, W - cx)); hy = Math.min(hy * 1.04, Math.max(cy, H - cy))
    const display = { width: even(2 * hx * k), height: even(2 * hy * k) }
    const ratio = spec.stored.width && spec.display.width ? spec.stored.width / spec.display.width : 1       // the old project stores its pictures smaller (or not)
    const stored = { width: Math.max(2, Math.round(display.width * ratio)), height: Math.max(2, Math.round(display.height * ratio)) }
    let crop = { x: cx - hx, y: cy - hy, w: 2 * hx, h: 2 * hy }
    // input.same: the frames are this very slot redrawn (特效换风格 of sourceSequence): the whole frame goes back at the
    // old picture sizes, picture k at its own key time - the project only changes look, not size, place or timing
    if (input.same) {
      crop = { x: 0, y: 0, w: W, h: H }
      display.width = spec.display.width; display.height = spec.display.height
      stored.width = spec.stored.width; stored.height = spec.stored.height
    }
    const fps = input.fps || MODEL_FPS, n = frames.length
    const period = spec.duration || (spec.keys[spec.keys.length - 1] || {}).time || 1
    // Every picture is ONE generated frame (the nearest one): a blend of two neighbours doubles the sparks and widens
    // the glow, so blended and clean pictures alternated as a size jitter (Dylan 2026-11-29: 一直在放大缩小的抖).
    // A one-shot starts at frame 0. A loop takes the window of the clip whose last frame comes back closest to its
    // first (the first 15% of the clip is its build-up and is skipped), and only its last 2 frames fade into the start.
    const span = period * fps
    const speed = Math.min(1, (n - 1) / Math.max(1e-6, span))
    const L = Math.max(1, Math.round(span * speed))
    let s0 = 0
    // input.looped: the frames already are one closed round (the 特效 panel's steadyLoop) - nothing to choose or fade
    const closed = Boolean(spec.loop && input.looped)
    const same = Boolean(input.same)
    if (spec.loop && !closed && !same) {
      const from = Math.min(Math.round(n * 0.15), Math.max(0, n - 1 - L)), to = Math.max(from, n - 1 - L)
      // ... and the steadiest one: a window with a swell of light in it (the model's one-off puff) pumps once a round
      const light = frames.map((f) => { let sum = 0; for (let i = 0; i < f.rgba.length; i += 28) sum += Math.max(f.rgba[i], f.rgba[i + 1], f.rgba[i + 2]); return sum })
      let step = 0
      for (let i = 1; i < n; i++) step += frameDistance(frames[i - 1], frames[i])
      step = Math.max(1, step / Math.max(1, n - 1))
      let best = Infinity
      for (let s = from; s <= to; s++) {
        let lo = Infinity, hi = 0
        for (let i = s; i <= s + L; i++) { if (light[i] < lo) lo = light[i]; if (light[i] > hi) hi = light[i] }
        const score = frameDistance(frames[s], frames[s + L]) / step + 20 * (hi - lo) / Math.max(1, hi)
        if (score < best) { best = score; s0 = s }
      }
    }
    // which generated frame picture t takes (and, at a loop's seam, which one it fades into): the same for every layer.
    // The model does not promise a clip whose end comes back to its start: the last FADE frames of the window fade
    // into the frames just before its start, so the loop closes (the 特效 thread's mkproj at(t))
    const FADE = 4
    // a window whose effect keeps growing (or shrinking: sparks drifting ever further out) is not a loop - played as
    // one it swells and snaps back every round (Dylan 2026-11-29: 还是一下大一下小). It is closed the way a flowing
    // effect is looped: two copies of the motion half a cycle apart, each fading in as the other fades out, so the
    // overall size holds while the sparks keep flowing. Every picture is then such a mix (none alternate).
    // (judged by where the light sits, weighted by how bright it is: a few sparks drifting off do not count, a rim
    // or burst that spreads does)
    let notLoop = false
    if (spec.loop && !closed && !same) {
      const spreadOf = (f) => { let sum = 0, far = 0; const st = Math.max(1, Math.round(W / 160)); for (let y = 0; y < H; y += st) for (let x = 0; x < W; x += st) { const i = (y * W + x) * 4, v = Math.max(f.rgba[i], f.rgba[i + 1], f.rgba[i + 2]); if (v > 24) { sum += v; far += v * Math.max(Math.abs(x - cx) / Math.max(1, hx), Math.abs(y - cy) / Math.max(1, hy)) } } return { sum, far: sum ? far / sum : 0 } }
      const a = spreadOf(frames[s0]), b = spreadOf(frames[Math.min(n - 1, s0 + L)])
      notLoop = Math.abs(b.far - a.far) > 0.12 * Math.max(a.far, b.far) || Math.abs(b.sum - a.sum) > 0.2 * Math.max(a.sum, b.sum)
    }
    const Ls = Math.max(1, Math.min(L, Math.floor((n - 1) / 2)))      // source frames per round when flowing
    const pick = (t) => {
      // the redrawn clip runs along the old one: time t of the old animation = the same share of the new clip
      if (same) return { q: Math.min(n - 1, Math.round(t / period * n)) }
      if (closed) return { q: Math.round(t / period * n) % n }
      if (notLoop) {
        const q = Math.min(Ls - 1, Math.round(t / period * Ls))
        return q > 0 ? { q: Ls + q, other: q, w: q / Ls } : { q: Ls }
      }
      const q = Math.min(n - 1, Math.round(s0 + t * fps * speed)), tail = s0 + L - q
      return spec.loop && tail <= FADE && tail > 0 && q - L >= 0 ? { q, other: q - L, w: 1 - tail / (FADE + 1) } : { q }
    }
    const takeFrom = (list) => (t) => { const p = pick(t); return p.other == null ? list[p.q].rgba : mix(list[p.q].rgba, list[p.other].rgba, p.w) }
    const at = takeFrom(frames)
    const times = spec.names.map((name) => (spec.keys.find((key) => key.name === name) || { time: 0 }).time)
    // the result names its own blend (light = additive; solid things - syrup, jelly, chocolate, smoke, confetti - =
    // normal: additive washes out on a bright game screen); without one the old slot's blend stays
    const blend = input.blend === 'normal' || input.blend === 'additive' ? input.blend : (spec.blend === 'additive' ? 'additive' : 'normal')
    const out = spec.names.map((name, i) => {
      const full = at(times[i])
      const rgba = cropScale(full, W, H, crop, stored.width, stored.height)
      if (blend === 'additive') keyBlack(rgba); else keySolid(rgba)
      return { name, path: spec.attachments[name].path, rgba, width: stored.width, height: stored.height }
    })
    // stageAt(i): picture i as it was taken, at the generated stage's size (the board shows these, see previewFrames)
    return { slot: slotName, spec, display, stored, frames: out, centre: { x: cx, y: cy }, crop, scale: k, stage: { w: W, h: H }, stageAt: (i) => at(times[i]), times, takeFrom, notLoop, blend }
  }
  const even = (v) => Math.max(2, Math.round(v / 2) * 2)
  function readFrame(f) {
    if (f && f.rgba) return f
    const w = f.naturalWidth || f.videoWidth || f.width, h = f.naturalHeight || f.videoHeight || f.height
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h })
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(f, 0, 0, w, h)
    return { width: w, height: h, rgba: ctx.getImageData(0, 0, w, h).data }
  }
  function sample(frames, q) {
    q = clamp(q, 0, frames.length - 1)
    const i = Math.floor(q), t = q - i, a = frames[i].rgba, b = frames[Math.min(frames.length - 1, i + 1)].rgba
    if (t < 0.02 || a === b) return a
    return mix(a, b, t)
  }
  // how different two frames look (every 7th pixel's light): picks the best loop window
  function frameDistance(a, b) {
    let sum = 0
    for (let i = 0; i < a.rgba.length; i += 28) sum += Math.abs(a.rgba[i] - b.rgba[i]) + Math.abs(a.rgba[i + 1] - b.rgba[i + 1]) + Math.abs(a.rgba[i + 2] - b.rgba[i + 2])
    return sum
  }
  function mix(a, b, t) { const out = new Uint8ClampedArray(a.length); for (let i = 0; i < a.length; i++) out[i] = a[i] * (1 - t) + b[i] * t; return out }
  // area-averaged crop + resize (the output is smaller than the stage nearly always)
  function cropScale(src, W, H, crop, ow, oh, keepAlpha = false) {
    const out = new Uint8Array(ow * oh * 4), sx = crop.w / ow, sy = crop.h / oh
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
      const x0 = crop.x + x * sx, y0 = crop.y + y * sy
      const xa = Math.floor(x0), xb = Math.max(xa + 1, Math.ceil(x0 + sx)), ya = Math.floor(y0), yb = Math.max(ya + 1, Math.ceil(y0 + sy))
      let r = 0, g = 0, b = 0, a = 0, n = 0
      for (let yy = ya; yy < yb; yy++) for (let xx = xa; xx < xb; xx++) {
        n++
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue
        const i = (yy * W + xx) * 4
        // with its own alpha the colour is averaged as it shows (weighted by alpha)
        const wa = keepAlpha ? src[i + 3] : 255
        r += src[i] * wa; g += src[i + 1] * wa; b += src[i + 2] * wa; a += wa
      }
      const d = (y * ow + x) * 4
      if (!keepAlpha) { out[d] = r / n / 255; out[d + 1] = g / n / 255; out[d + 2] = b / n / 255; out[d + 3] = 255; continue }
      if (a > 0) { out[d] = r / a; out[d + 1] = g / a; out[d + 2] = b / a; out[d + 3] = a / n }
    }
    return out
  }
  // a black-backed SOLID thing → straight alpha for a normal-blend slot. Brightness is not its alpha (dark chocolate
  // would turn to glass): anything clearly off black is covered, only the thin dark fringe ramps (anti-aliased edges),
  // and the colour is un-premultiplied by that coverage so dark solids keep their own dark colour.
  function keySolid(rgba) {
    for (let i = 0; i < rgba.length; i += 4) {
      const m = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) / 255
      if (m < 0.012) { rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 3] = 0; continue }
      const t = Math.min(1, Math.max(0, (m - 0.02) / 0.14)), a = Math.max(m, t * t * (3 - 2 * t))
      rgba[i] = Math.min(255, Math.round(rgba[i] / a)); rgba[i + 1] = Math.min(255, Math.round(rgba[i + 1] / a)); rgba[i + 2] = Math.min(255, Math.round(rgba[i + 2] / a)); rgba[i + 3] = Math.round(a * 255)
    }
    return rgba
  }
  // black-backed light → straight alpha: drawn additive it adds exactly the same light, and its empty edges trim away
  function keyBlack(rgba) {
    for (let i = 0; i < rgba.length; i += 4) {
      const m = Math.max(rgba[i], rgba[i + 1], rgba[i + 2])
      if (m < 3) { rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 3] = 0; continue }
      rgba[i] = Math.round(rgba[i] * 255 / m); rgba[i + 1] = Math.round(rgba[i + 1] * 255 / m); rgba[i + 2] = Math.round(rgba[i + 2] * 255 / m); rgba[i + 3] = m
    }
    return rgba
  }

  /**
   * 扫光 on the new picture from the app's 特效扫光 core, one picture per old key, as a second additive slot on the same
   * bone: named <slot>_sweep, pictures <first picture's folder>/<slot>_sweep_NN.
   */
  function sweepSlotFrames(project, built, picture, options = {}) {
    const SL = root.NovaFlowSweepLight
    if (!SL || typeof SL.generateSweepSequence !== 'function') throw new Error('特效扫光没有加载')
    const spec = built.spec, n = spec.names.length
    const seq = SL.generateSweepSequence(picture.rgba, picture.width, picture.height, { scheme: options.scheme || 'base', frames: n, angle: 25, blend: 'add', colorMode: options.colorMode || 'white' })
    const folder = spec.paths[0].includes('/') ? spec.paths[0].slice(0, spec.paths[0].lastIndexOf('/') + 1) : ''
    const slot = uniqueSlot(project, spec.slot + '_sweep')
    const { width: ow, height: oh } = built.stored, k = ow / built.display.width
    const frames = seq.frames.map((f, i) => {
      // light = rgb·a on black, centred on the picture inside the slot canvas, at the stored scale
      const lw = f.w || seq.w, lh = f.h || seq.h, light = new Uint8Array(lw * lh * 4)
      for (let p = 0; p < light.length; p += 4) { const a = f.data[p + 3] / 255; light[p] = f.data[p] * a; light[p + 1] = f.data[p + 1] * a; light[p + 2] = f.data[p + 2] * a; light[p + 3] = 255 }
      const crop = { x: lw / 2 - built.display.width / 2, y: lh / 2 - built.display.height / 2, w: built.display.width, h: built.display.height }
      const rgba = keyBlack(cropScale(light, lw, lh, crop, ow, oh))
      const name = slot + '_' + String(i).padStart(2, '0')
      return { name, path: folder + name, rgba, width: ow, height: oh }
    })
    return { slot, added: true, bone: spec.bone, blend: 'additive', spec, display: built.display, stored: built.stored, frames, scale: k }
  }
  /**
   * A second layer of the same result (图里那层: what the effect does INSIDE the picture): its own slot <slot>_inner
   * under the effect's slot, same bone, the same pictures picked at the same key times, the same crop. blend 'additive'
   * = light on black (keyed like the effect), 'normal' = its own alpha. Pictures <folder><slot>_inner_NN.
   */
  function layerSlotFrames(project, built, layerFrames, options = {}) {
    const suffix = options.suffix || 'inner', blend = options.blend === 'additive' ? 'additive' : 'normal'
    const list = layerFrames.map(readFrame)
    if (list.length < 1) return null
    const spec = built.spec, { w: W, h: H } = built.stage
    if (list[0].width !== W || list[0].height !== H) throw new Error('里层和特效层的尺寸不一样')
    const take = built.takeFrom(list)
    const folder = spec.paths[0].includes('/') ? spec.paths[0].slice(0, spec.paths[0].lastIndexOf('/') + 1) : ''
    const slot = uniqueSlot(project, spec.slot + '_' + suffix)
    const frames = spec.names.map((n, i) => {
      const name = slot + '_' + String(i).padStart(2, '0')
      let rgba = cropScale(take(built.times[i]), W, H, built.crop, built.stored.width, built.stored.height, blend === 'normal')
      if (blend === 'additive') rgba = keyBlack(rgba)
      return { name, path: folder + name, rgba, width: built.stored.width, height: built.stored.height }
    })
    return { slot, added: true, before: true, bone: spec.bone, blend, spec, display: built.display, stored: built.stored, frames, take }
  }
  function uniqueSlot(project, name) {
    const used = new Set(project.json.slots.map((s) => s.name))
    let out = name, i = 2
    while (used.has(out)) out = name + i++
    return out
  }

  /**
   * What the exported project plays, on the generated stage at 24 fps, so the board shows exactly that: each moment
   * shows the picture keyed at or before it (the old project's own timing and loop), plus the 扫光 slot's light laid
   * where the slot sits. Canvases of the stage size, light on black (the board lays them over the picture additively).
   */
  function previewFrames(built, sweep, inner, fps = MODEL_FPS) {
    const spec = built.spec, keys = spec.keys.filter((k) => k.name)
    const end = spec.loop ? spec.duration : Math.max(spec.duration, keys[keys.length - 1].time + 1 / fps)
    const count = Math.max(1, Math.round(end * fps))
    const { w: W, h: H } = built.stage
    const cache = new Map(), out = [], inside = inner ? [] : null, innerCache = new Map()
    const pictureAt = (t) => { let name = keys[0].name; for (const k of keys) if (k.time <= t + 1e-6) name = k.name; return spec.names.indexOf(name) }
    const sweepCanvas = (i) => {
      if (!sweep) return null
      const f = sweep.frames[i], c = document.createElement('canvas'); c.width = f.width; c.height = f.height
      c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(f.rgba), f.width, f.height), 0, 0)
      return c
    }
    for (let j = 0; j < count; j++) {
      const i = Math.max(0, pictureAt(j / fps))
      if (!cache.has(i)) {
        const c = document.createElement('canvas'); c.width = W; c.height = H
        const g = c.getContext('2d')
        const rgba = built.stageAt(i)
        g.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer ? rgba : Uint8ClampedArray.from(rgba)), W, H), 0, 0)
        const light = sweepCanvas(i)
        if (light) { g.globalCompositeOperation = 'lighter'; g.drawImage(light, built.crop.x, built.crop.y, built.crop.w, built.crop.h); g.globalCompositeOperation = 'source-over' }
        cache.set(i, c)
      }
      out.push(cache.get(i))
      if (inner) {
        // 图里那层 at the same picture, on the stage
        if (!innerCache.has(i)) {
          const c = document.createElement('canvas'); c.width = W; c.height = H
          const rgba = inner.take(built.times[i])
          c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer ? rgba : Uint8ClampedArray.from(rgba)), W, H), 0, 0)
          innerCache.set(i, c)
        }
        inside.push(innerCache.get(i))
      }
    }
    return { frames: out, inner: inside }
  }

  // ---- write -----------------------------------------------------------------------------------------------------
  /**
   * Writes the project again: every picture the changes do not touch is copied as it was; replaced slots get their new
   * pictures under the old names and their attachments the new display size; added slots (扫光) get a slot, attachments
   * and keys at the same times as the slot they follow. File names = the old project's.
   * Returns { files: [names], sizes: [{slot, old, new}] } for the programmer.
   */
  async function writeProject(project, changes, options) {
    const A = root.NovaFlowSequenceAtlas
    if (!A) throw new Error('图集打包没有加载')
    const json = JSON.parse(JSON.stringify(project.json))
    const skins = skinsOf(json)
    const replaced = new Map(), sizes = []
    for (const change of changes.filter(Boolean)) {
      for (const f of change.frames) replaced.set(f.path, f)
      if (change.added) {
        const spec = change.spec
        // 图里那层 goes under the effect's slot, 扫光 over it
        const at = json.slots.findIndex((s) => s.name === spec.slot)
        json.slots.splice(change.before ? at : at + 1, 0, { name: change.slot, bone: change.bone, ...(change.blend && change.blend !== 'normal' ? { blend: change.blend } : {}) })
        const skin = skins.find((s) => s.name === 'default') || skins[0]
        skin.attachments[change.slot] = Object.fromEntries(change.frames.map((f) => [f.name, { path: f.path, width: change.display.width, height: change.display.height }]))
        const map = new Map(spec.names.map((n, i) => [n, change.frames[i].name]))
        const anim = json.animations[spec.animation]
        anim.slots = anim.slots || {}
        anim.slots[change.slot] = { attachment: spec.keys.map((key) => ({ ...(key.time ? { time: key.time } : {}), name: key.name == null ? null : map.get(key.name) || null })) }
        sizes.push({ slot: change.slot, added: true, kind: change.before ? 'inner' : 'sweep', blend: change.blend, new: change.display })
      } else {
        for (const skin of skins) for (const [name, a] of Object.entries((skin.attachments || {})[change.slot] || {})) if (change.spec.attachments[name]) { a.width = change.display.width; a.height = change.display.height }
        // the slot takes the result's blend (Spine: no blend key = normal)
        const slot = json.slots.find((s) => s.name === change.slot)
        const was = slot && slot.blend ? slot.blend : 'normal'
        if (slot && change.blend && change.blend !== was) { if (change.blend === 'normal') delete slot.blend; else slot.blend = change.blend }
        sizes.push({ slot: change.slot, old: change.spec.display, new: change.display, blendWas: was, blend: change.blend || was })
      }
    }
    if (!Array.isArray(project.json.skins)) json.skins = Object.fromEntries(skins.map((s) => [s.name, s.attachments]))
    const version = /^(\d+\.\d+)/.exec(project.version)?.[1] || '4.2'
    const written = []
    // the old skeleton stays as it is (the shared writer would set every attachment to its picture's size)
    const write = async (fileName, data) => {
      if (/\.json$/.test(fileName)) data = JSON.stringify(json)
      written.push(fileName)
      await options.write(fileName, data)
    }
    const pma = project.pages.some((p) => p.pma)
    const writer = A.createWriter({ baseName: project.name, exactBaseName: true, packed: true, version, write, signal: options.signal,
      settings: { ...(options.settings || {}), dedupe: false, scale: 100, premultiplyAlpha: pma && !options.straight } })
    const paths = new Set()
    for (const page of project.pages) for (const region of page.regions) {
      if (paths.has(region.name)) continue
      paths.add(region.name)
      const f = replaced.get(region.name)
      const img = f || await regionRgba(project, region.name)
      await writer.addRgba(img.rgba instanceof Uint8Array ? img.rgba : new Uint8Array(img.rgba.buffer || img.rgba), img.width, img.height, region.name)
    }
    for (const [path, f] of replaced) if (!paths.has(path)) { paths.add(path); await writer.addRgba(f.rgba instanceof Uint8Array ? f.rgba : new Uint8Array(f.rgba), f.width, f.height, path) }
    const result = await writer.finish(json)
    // the shared writer names its json after the base name: keep the old json's own file name
    return { ...result, files: written, json, sizes }
  }

  /** One line per slot for the programmer: old → new display size. */
  function sizeReport(sizes) {
    return sizes.map((s) => s.added ? `${s.slot}：新增${s.kind === 'inner' ? '图里那层插槽（' + (s.blend === 'additive' ? '叠加' : '正常混合') + '，在特效层下面）' : '扫光插槽'} ${s.new.width}×${s.new.height}` : `${s.slot}：${s.old.width}×${s.old.height} → ${s.new.width}×${s.new.height}` + (s.blend && s.blend !== s.blendWas ? `，混合由${s.blendWas === 'additive' ? '叠加' : '正常'}改为${s.blend === 'additive' ? '叠加' : '正常'}` : '')).join('\n')
  }

  // ---- without an old project --------------------------------------------------------------------------------------
  const asciiName = (value, fallback) => String(value || '').normalize('NFKD').replace(/\.[a-z0-9]{1,6}$/i, '').replace(/[^\x00-\x7f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32).toLowerCase() || fallback
  /**
   * A one-slot additive project when no old project was given: loop or one-shot, length and frame count read from the
   * description (「循环」「一次」「1.2 秒」), else a 0.9 s loop for a picture and the whole clip once for a video.
   */
  const FULL_VERSION = { '3.8': '3.8.99', '4.0': '4.0.64', '4.1': '4.1.24', '4.2': '4.2.19' }
  function defaultProject({ name, description, clipSeconds, video, version }) {
    const text = String(description || '')
    const once = /一次|单次|不循环|爆|炸|出现|消失|击中|命中|落地/.test(text)
    const loop = /循环|一直|持续|常驻|呼吸|loop/i.test(text) || (!video && !once)
    const said = /(\d+(?:\.\d+)?)\s*(?:秒|s\b)/i.exec(text)
    const seconds = said ? clamp(Number(said[1]), 0.2, 10) : loop && !video ? 0.9 : clamp(Number(clipSeconds) || 1.5, 0.2, 10)
    const fps = video ? 24 : 15
    const count = Math.max(3, Math.round(seconds * fps))
    const stem = asciiName(name, 'effect')
    const names = Array.from({ length: count }, (_, i) => stem + '_' + String(i).padStart(2, '0'))
    const keys = names.map((n, i) => ({ time: Math.round(i / fps * 10000) / 10000, name: n }))
    if (loop) keys.push({ time: Math.round(seconds * 10000) / 10000, name: names[0] })
    const json = {
      skeleton: { spine: FULL_VERSION[String(version || '').slice(0, 3)] || '4.2.19', x: 0, y: 0, width: 0, height: 0, images: './images/', audio: '' },
      bones: [{ name: 'root' }],
      slots: [{ name: stem, bone: 'root', attachment: names[0], blend: 'additive' }],
      skins: [{ name: 'default', attachments: { [stem]: Object.fromEntries(names.map((n) => [n, { path: 'images/' + n, width: 0, height: 0 }])) } }],
      animations: { [stem]: { slots: { [stem]: { attachment: keys.map((k) => (k.time ? k : { name: k.name })) } } } },
    }
    const regions = new Map(names.map((n) => ['images/' + n, { name: 'images/' + n, origW: 0, origH: 0 }]))
    return { name: stem, jsonName: stem + '.json', atlasName: stem + '.atlas', json, pages: [], regions, pageFiles: new Map(), pixels: new Map(), version: json.skeleton.spine, fresh: true, loop, seconds }
  }

  // ---- the 特效 panel --------------------------------------------------------------------------------------------
  // sweep-light.core.js is listed as text/plain in the page (hash-stamped, run on first use), as the 模板制作 does
  function loadSweepCore() {
    if (root.NovaFlowSweepLight) return Promise.resolve()
    const bare = (u) => String(u || '').split('#')[0].split('?')[0].replace(/^\.\//, '').split('/').pop()
    let src = './sweep-light.core.js'
    for (const tag of document.querySelectorAll('script[src]')) if (bare(tag.getAttribute('src')) === 'sweep-light.core.js') src = tag.getAttribute('src')
    return new Promise((resolve, reject) => {
      const tag = document.createElement('script'); tag.src = src
      tag.onload = () => resolve(); tag.onerror = () => reject(new Error('特效扫光没有加载'))
      document.head.appendChild(tag)
    })
  }
  // light that lies ON the picture: the description asks for it
  const wantsSweep = (text) => /扫光|流光|高光扫|光扫过|闪光扫|sweep|shine across/i.test(String(text || ''))

  /** First picture of the main sequence (or of the first region) as a small canvas for the resource list. */
  async function thumbnail(project) {
    const slot = sequenceSlots(project)[0]
    const name = slot ? slot.paths[Math.floor(slot.paths.length / 2)] : project.pages[0]?.regions[0]?.name
    if (!name) return null
    const img = await regionRgba(project, name)
    const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.rgba), img.width, img.height), 0, 0)
    return canvas
  }
  function describe(project) {
    const slots = sequenceSlots(project)
    if (!slots.length) return 'Spine 工程 · 没有序列帧插槽'
    const main = slots[0]
    return 'Spine 工程 · ' + slots.length + ' 个序列 · ' + main.names.length + ' 帧 ' + main.duration.toFixed(2) + ' 秒' + (main.loop ? ' 循环' : '') + (main.blend === 'additive' ? ' 叠加' : '')
  }

  // the project, the slot taking the effect, and the sweep slot - the same for the board and for the export
  async function planFromPanel(host) {
    const candidate = host.candidate
    if (!candidate || !candidate.frames || !candidate.frames.length) throw new Error('先点开一个生成结果再导出 Spine 工程')
    const say = host.say || (() => {})
    const frames = []
    for (let i = 0; i < candidate.frames.length; i++) {
      if (i % 8 === 0) say('正在读取结果 ' + (i + 1) + '/' + candidate.frames.length)
      frames.push(readFrame(await host.loadFrame(candidate.frames[i])))
    }
    const project = host.project || defaultProject({ name: host.name, description: host.description, clipSeconds: frames.length / MODEL_FPS, video: Boolean(host.video), version: host.version })
    const slots = sequenceSlots(project)
    const target = slots.find((s) => s.blend === 'additive') || slots[0]
    if (!target) throw new Error('这个工程里没有序列帧插槽，不知道特效放哪一条')
    const W = frames[0].width, H = frames[0].height
    let built
    if (host.video) {
      // a character skill: the whole frame, timed to the character clip, back at the character's own size
      const k = Number(candidate.deliver) > 1 ? Number(candidate.deliver) : 1
      built = buildSlotFrames(project, target.slot, { frames, place: { x: 0, y: 0, w: 1, h: 1 }, picture: { width: W * k, height: H * k }, whole: true })
    } else {
      built = buildSlotFrames(project, target.slot, { frames, place: candidate.place, picture: host.picture, looped: candidate.looped, blend: candidate.blend, same: Boolean(host.same && host.project) })
    }
    const inner = candidate.inner && candidate.inner.length ? layerSlotFrames(project, built, await Promise.all(candidate.inner.map((f) => host.loadFrame(f))), { blend: candidate.innerBlend }) : null
    // Dylan 2026-11-29: 特效版块就不能用特效扫光，这个地方应该就是生成 - the panel never adds a software sweep slot;
    // a sweep is whatever the generation drew (it arrives in the result's layers)
    const sweep = null
    return { project, built, sweep, inner }
  }

  /** The board's frames for the selected result: what 导出动画工程 will write, played at 24 fps. */
  async function previewFromPanel(host) {
    const plan = await planFromPanel(host)
    return previewFrames(plan.built, plan.sweep, plan.inner)
  }

  /**
   * 导出 Spine 工程 from the panel. host = { candidate, picture: {width, height, rgba}?, video: {width, height}?,
   * project (old project or null), description, name, version, loadFrame(frame), pickDirectory(), writeFile(dir, name,
   * bytes), say(text) }. The old project's first additive sequence slot takes the effect; without one a fresh one-slot
   * project is made.
   */
  async function exportFromPanel(host) {
    const { project, built, sweep, inner } = await planFromPanel(host)
    const pick = await host.pickDirectory()
    if (!pick || pick.canceled) return { canceled: true }
    ;(host.say || (() => {}))('正在打包图集')
    const result = await writeProject(project, [built, inner, sweep], { write: (name, data) => host.writeFile(pick.dir, name, typeof data === 'string' ? new TextEncoder().encode(data) : data) })
    return { canceled: false, dir: pick.dir, files: result.files, report: sizeReport(result.sizes), slot: built.slot, frames: built.frames.length, fresh: Boolean(project.fresh), version: project.version, notLoop: built.notLoop }
  }

  return { MODEL_FPS, parseAtlas, isProjectFiles, readProject, regionRgba, sequenceSlots, sourceSequence, buildSlotFrames, sweepSlotFrames, layerSlotFrames, writeProject, sizeReport, keyBlack, keySolid, previewFrames, defaultProject, thumbnail, describe, exportFromPanel, previewFromPanel, wantsSweep }
})
