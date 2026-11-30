// Foart 多层 Spine 工程组装（2026-11-30，甜入心境整套动画特效那次手工流程落进产品）。
// 一个工程 = 骨骼 + 插槽（单图 / 序列帧）+ 关键帧（位移、旋转、缩放、插槽颜色、换图）+ 打包图集。
// 特效版块的导出只会往一个插槽里填一段序列；整套老虎机素材每个都是 2~6 层、带骨骼动作的工程（灵猴的做法）。
//
//   const p = FoartSpineAssemble.create('bomb')
//   p.bone('base', { y: -55 }); p.bone('mid', { parent: 'base', y: 55 })
//   p.slot('bomb', 'mid', picture)                           // picture = { rgba, width, height }
//   const keys = p.sequenceSlot('explode', 'root', frames, { blend: 'additive', fps: 15 })   // 序列帧一格一张
//   p.attach('trigger', 'explode', keys.map(([t, n]) => [t + 1.6, n]))
//   p.keys('idle', 'base', 'translate', [[0, 0, 0], [0.24, 0, 16], [0.48, 0, 0]])
//   await p.write({ write: (name, bytes) => ..., pages: 'webp', store: { explode_00: 0.5 } })
//
// 坐标：Spine 的 y 朝上。时间单位秒，关键帧之间线性（缓动用 ease() 插出中间帧，运行时不用解曲线）。
(function (root, factory) {
  const api = factory(root)
  if (typeof module === 'object' && module.exports) module.exports = api
  root.FoartSpineAssemble = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict'
  const r3 = (v) => Math.round(Number(v) * 1000) / 1000
  const VERSIONS = { '3.8': '3.8.99', '4.0': '4.0.64', '4.1': '4.1.24', '4.2': '4.2.19' }
  const BLENDS = ['normal', 'additive', 'multiply', 'screen']
  const EASE = {
    linear: (u) => u,
    out: (u) => 1 - (1 - u) ** 3,
    in: (u) => u ** 3,
    io: (u) => 3 * u * u - 2 * u ** 3,
    back: (u) => 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2,      // 冲过头再回来（弹出）
  }
  /** 一段缓动拆成线性关键帧：[[t, ...values]]，每 step 秒一个。 */
  function ease(t0, t1, from, to, kind = 'out', step = 1 / 15) {
    const f = EASE[kind] || EASE.out, n = Math.max(1, Math.round((t1 - t0) / step)), out = []
    for (let i = 0; i <= n; i++) {
      const u = i / n, k = f(u)
      out.push([t0 + (t1 - t0) * u, ...from.map((a, c) => a + (to[c] - a) * k)])
    }
    return out
  }
  const isPicture = (p) => p && Number.isInteger(p.width) && Number.isInteger(p.height) && p.width > 0 && p.height > 0 && p.rgba && p.rgba.length === p.width * p.height * 4
  const hex = (c) => {
    const s = String(c || 'ffffffff').replace(/^#/, '').toLowerCase()
    if (!/^[0-9a-f]{8}$/.test(s)) throw new Error('插槽颜色要写成 8 位十六进制（rrggbbaa）：' + c)
    return s
  }

  function create(name, options = {}) {
    const projectName = String(name || '').trim()
    if (!/^[A-Za-z0-9_][A-Za-z0-9_\-]*$/.test(projectName)) throw new Error('工程名只能用英文、数字、下划线：' + name)
    const version = VERSIONS[String(options.version || '4.2').slice(0, 3)]
    if (!version) throw new Error('不支持的 Spine 版本：' + options.version)
    const bones = [{ name: 'root' }], slots = [], attachments = {}, pictures = new Map(), animations = {}
    const boneNames = new Set(['root']), slotNames = new Set()
    const needBone = (b) => { if (!boneNames.has(b)) throw new Error('没有这根骨骼：' + b); return b }
    const needSlot = (s) => { if (!slotNames.has(s)) throw new Error('没有这个插槽：' + s); return s }
    const anim = (a) => {
      const key = String(a || '').trim()
      if (!key) throw new Error('动画要有名字')
      return animations[key] || (animations[key] = {})
    }
    function addPicture(region, picture) {
      if (!isPicture(picture)) throw new Error('图片要给 { rgba, width, height }：' + region)
      const had = pictures.get(region)
      if (had && had !== picture) throw new Error('图片名重复：' + region)
      pictures.set(region, picture)
    }
    const api = {
      name: projectName,
      ease,
      bone(boneName, { parent = 'root', x = 0, y = 0, rotation = 0, scaleX = 1, scaleY = 1 } = {}) {
        if (boneNames.has(boneName)) throw new Error('骨骼名重复：' + boneName)
        const b = { name: boneName, parent: needBone(parent) }
        if (x) b.x = r3(x); if (y) b.y = r3(y); if (rotation) b.rotation = r3(rotation)
        if (scaleX !== 1) b.scaleX = r3(scaleX); if (scaleY !== 1) b.scaleY = r3(scaleY)
        bones.push(b); boneNames.add(boneName)
        return boneName
      },
      /** 单图插槽。region = 图集里的名字（默认同插槽名）；visible:false = 初始不显示（等动画里换图）。 */
      slot(slotName, bone, picture, { blend = 'normal', color = null, region = slotName, x = 0, y = 0, width = 0, height = 0, visible = true } = {}) {
        if (slotNames.has(slotName)) throw new Error('插槽名重复：' + slotName)
        if (!BLENDS.includes(blend)) throw new Error('混合模式只有 normal / additive / multiply / screen：' + blend)
        const s = { name: slotName, bone: needBone(bone) }
        if (picture && visible) s.attachment = region
        if (blend !== 'normal') s.blend = blend
        if (color) s.color = hex(color)
        slots.push(s); slotNames.add(slotName); attachments[slotName] = {}
        if (picture) api.attachment(slotName, region, picture, { x, y, width, height })
        return slotName
      },
      /** 改一个插槽的前后层次：放到 below 这个插槽的正下面，或 above 这个插槽的正上面。 */
      place(slotName, { below = '', above = '' } = {}) {
        const moved = slots.splice(slots.findIndex((x) => x.name === needSlot(slotName)), 1)[0]
        const at = slots.findIndex((x) => x.name === needSlot(below || above))
        slots.splice(below ? at : at + 1, 0, moved)
        return api
      },
      /** 给插槽再加一张可换的图。width / height = 显示尺寸（不给就是图片本身大小，存小图显示原大时用）。 */
      attachment(slotName, region, picture, { x = 0, y = 0, width = 0, height = 0 } = {}) {
        needSlot(slotName); addPicture(region, picture)
        const a = { width: Math.round(width || picture.width), height: Math.round(height || picture.height) }
        if (x) a.x = r3(x); if (y) a.y = r3(y)
        attachments[slotName][region] = a
        return region
      },
      /**
       * 序列帧插槽：frames 一格一张（{rgba,width,height}），按 fps 排；times 给了就按各自的时间。
       * 返回 [[时间, 图名]]，自己决定放进哪个动画、从哪一秒开始（attach）。
       */
      sequenceSlot(slotName, bone, frames, { blend = 'additive', prefix = slotName, fps = 15, times = null, scale = 1, x = 0, y = 0 } = {}) {
        if (!Array.isArray(frames) || !frames.length) throw new Error('序列帧是空的：' + slotName)
        api.slot(slotName, bone, null, { blend })
        const digits = Math.max(2, String(frames.length - 1).length)
        return frames.map((frame, i) => {
          const region = prefix + '_' + String(i).padStart(digits, '0')
          api.attachment(slotName, region, frame, { x, y, width: frame.width * scale, height: frame.height * scale })
          return [times ? Number(times[i]) || 0 : i / fps, region]
        })
      },
      /** 骨骼关键帧。kind：translate / scale = [t, x, y]；rotate = [t, 度]。 */
      keys(animation, bone, kind, list) {
        if (!['translate', 'scale', 'rotate', 'shear'].includes(kind)) throw new Error('骨骼关键帧只有 translate / scale / rotate / shear：' + kind)
        const all = anim(animation).bones || (anim(animation).bones = {})
        const line = (all[needBone(bone)] || (all[bone] = {}))[kind] || (all[bone][kind] = [])
        for (const k of list) {
          const e = k[0] ? { time: r3(k[0]) } : {}
          if (kind === 'rotate') e.value = r3(k[1]); else { e.x = r3(k[1]); e.y = r3(k[2]) }
          line.push(e)
        }
        line.sort((a, b) => (a.time || 0) - (b.time || 0))
        return api
      },
      /** 插槽颜色（含透明度）关键帧：[[t, 'rrggbbaa']]。 */
      color(animation, slotName, list) {
        const all = anim(animation).slots || (anim(animation).slots = {})
        const line = (all[needSlot(slotName)] || (all[slotName] = {})).rgba || (all[slotName].rgba = [])
        for (const [t, c] of list) line.push({ ...(t ? { time: r3(t) } : {}), color: hex(c) })
        line.sort((a, b) => (a.time || 0) - (b.time || 0))
        return api
      },
      /** 换图关键帧：[[t, 图名 或 null（不显示）]]。 */
      attach(animation, slotName, list) {
        const all = anim(animation).slots || (anim(animation).slots = {})
        const line = (all[needSlot(slotName)] || (all[slotName] = {})).attachment || (all[slotName].attachment = [])
        for (const [t, region] of list) {
          if (region != null && !attachments[slotName][region]) throw new Error('插槽「' + slotName + '」没有这张图：' + region)
          line.push({ ...(t ? { time: r3(t) } : {}), name: region == null ? null : region })
        }
        line.sort((a, b) => (a.time || 0) - (b.time || 0))
        return api
      },
      /** 一个不动的动画（比如 idle 只为了有这个名字）。 */
      still(animation) { anim(animation); return api },
      duration(animation) {
        let end = 0
        const a = animations[animation] || {}
        for (const group of [a.bones, a.slots]) for (const lines of Object.values(group || {})) for (const line of Object.values(lines)) for (const k of line) end = Math.max(end, k.time || 0)
        return end
      },
      /** 工程的骨骼数据（Spine json）。images 相对路径是 './'（图集和 json 放一起）。 */
      json() {
        return {
          skeleton: { spine: version, fps: 30, images: './', audio: '' },
          bones: bones.map((b) => ({ ...b })), slots: slots.map((s) => ({ ...s })),
          skins: [{ name: 'default', attachments: JSON.parse(JSON.stringify(attachments)) }],
          animations: JSON.parse(JSON.stringify(animations)),
        }
      },
      pictures: () => new Map(pictures),
      summary() {
        return {
          name: projectName, bones: bones.length, slots: slots.map((s) => ({ name: s.name, blend: s.blend || 'normal', pictures: Object.keys(attachments[s.name]).length })),
          animations: Object.keys(animations).map((a) => ({ name: a, seconds: r3(api.duration(a)) })), pictures: pictures.size,
        }
      },
      /**
       * 写出工程：<name>.json + <name>.atlas + 页图。
       *   write(fileName, bytes|string)   必给
       *   pages   'png'（默认，预乘）/ 'webp'（体积小、不预乘；Spine 编辑器打不开 webp，运行时能用）
       *   premultiply  false = PNG 也不预乘
       *   store   { 图名: 0.1~1 } 或 (图名) => 比例：这张图存小，显示尺寸不变（大光片、背景）
       *   quality webp 质量 0~1（默认 0.88）
       */
      async write(options = {}) {
        const A = root.NovaFlowSequenceAtlas
        if (!A || typeof A.createWriter !== 'function') throw new Error('图集打包没有加载')
        if (typeof options.write !== 'function') throw new Error('没有给写文件的方法')
        if (!pictures.size) throw new Error('工程里没有图片')
        for (const s of slots) if (!Object.keys(attachments[s.name]).length) throw new Error('插槽「' + s.name + '」没有图片')
        const json = api.json(), files = []
        const storeOf = typeof options.store === 'function' ? options.store : (region) => (options.store || {})[region]
        // 预乘（atlas 里 pma: true）默认开：用户 2026-11-30「输出的东西需要是开预乘的，否则很多叠加效果就没了」。
        // webp 页不做预乘（有损压缩会把预乘后的暗边压坏），所以要 webp 就是不预乘。
        const pages = options.pages === 'webp' ? 'webp' : 'png', premultiply = pages === 'png' && options.premultiply !== false
        const write = async (fileName, data) => {
          if (/\.json$/.test(fileName)) data = JSON.stringify(json)      // 打包器会把附件尺寸改成图片尺寸：用自己的
          files.push(fileName)
          await options.write(fileName, data)
        }
        const writer = A.createWriter({
          baseName: projectName, exactBaseName: true, packed: true, version: version.slice(0, 3), write, signal: options.signal,
          settings: { ...(options.settings || {}), dedupe: false, scale: 100, premultiplyAlpha: premultiply },
          ...(pages === 'webp' ? { pageFormat: 'webp', pageQuality: options.quality } : {}),
        })
        let stored = 0
        for (const [region, picture] of pictures) {
          let { rgba, width, height } = picture
          if (!(rgba instanceof Uint8Array)) rgba = new Uint8Array(rgba.buffer ? rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.byteLength) : rgba)
          const k = Number(storeOf(region))
          if (k > 0 && k < 1) {
            const small = A.resample(rgba, width, height, Math.max(10, Math.round(k * 100)))
            const w = Math.max(1, Math.round(width * Math.max(10, Math.round(k * 100)) / 100)), h = Math.max(1, Math.round(height * Math.max(10, Math.round(k * 100)) / 100))
            rgba = small.rgba || small; width = small.width || w; height = small.height || h; stored += 1
          }
          await writer.addRgba(rgba, width, height, region)
        }
        const result = await writer.finish(json)
        return { name: projectName, files, pages: result.pages, pictures: pictures.size, storedSmaller: stored, format: pages, premultiplied: premultiply, json }
      },
    }
    return api
  }

  return { create, ease, VERSIONS, BLENDS }
})
