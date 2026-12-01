// 照清单逐项做（2026-11-30）。清单（foart-set-plan.js 校验过的 items）里每一项做成一个多层 Spine 工程：
// 取图、生成特效层、扫光、角色动作这些「怎么做出来」由 env 提供（页面里接软件现有功能，测试里用假的），
// 这里只管：每种做法怎么搭骨骼和关键帧、序列怎么排时间、做完放进界面自检、能修的自动修、不行重做一次。
//
//   const result = await FoartSetRunner.run(items, env, { onItem })
//   env = {
//     picture(psd, path)            -> { rgba, width, height, cx, cy }   输出倍率下的图和它在界面里的中心
//     effect({ description, loop, seconds, around, size, retry }) -> { frames:[图], blend, dx, dy, scale }  生成一层特效（dx,dy = 相对 around 中心）
//     sweep(picture)                -> { frames:[图] }                   这张图上的扫光（和图同心）
//     clip({ description, seconds, loop, source }) -> { frames:[图], dx, dy, fps }  角色动作，抠好的序列
//     screen()                      -> { rgba, width, height } | null    真实界面（自检发白用）
//     write(project, fileName, data)                                     写文件
//     say(text)                                                          进度
//   }
;(function (root) {
  'use strict'
  const HALF_CELL = 0.5
  const need = (name) => { const m = root[name]; if (!m) throw new Error('模块没有加载：' + name); return m }

  /** 一段序列按时长排：count 张图铺满 seconds 秒；循环的最后回到第一张。返回 [[t, i]]。 */
  function spread(count, seconds, loop) {
    const keys = []
    const step = seconds / count
    for (let i = 0; i < count; i++) keys.push([Math.round(i * step * 1000) / 1000, i])
    if (loop) keys.push([Math.round(seconds * 1000) / 1000, 0]); else keys.push([Math.round(seconds * 1000) / 1000, -1])
    return keys
  }
  /** 生成出来的帧太多就按时长抽：每秒 fps 张（默认 15）。 */
  function thin(frames, seconds, fps = 15) {
    const want = Math.max(3, Math.min(frames.length, Math.round(seconds * fps)))
    if (want >= frames.length) return frames
    return Array.from({ length: want }, (_, i) => frames[Math.min(frames.length - 1, Math.round(i * frames.length / want))])
  }
  function squashLand(p, animation, bone, k = 1) {
    p.keys(animation, bone, 'scale', [[0, 1, 1], [0.07, 1 + 0.14 * k, 1 - 0.16 * k], [0.17, 1 - 0.05 * k, 1 + 0.07 * k], [0.27, 1 + 0.02 * k, 1 - 0.02 * k], [0.37, 1, 1]])
    p.keys(animation, bone, 'translate', [[0, 0, 0], [0.07, 0, 0], [0.17, 0, 7 * k], [0.27, 0, 0]])
  }

  // ---- 每种做法 ------------------------------------------------------------------------------------------------
  // 自检不过要重拼时，已经生成好的东西不再生成一遍（生成一段要算力和积分）；只有点名「换个种子重做」的那一层才重来。
  const once = (state, key, make) => { const kept = state && (state.made || (state.made = {})); if (!kept) return make(); return kept[key] || (kept[key] = make().catch((error) => { delete kept[key]; throw error })) }

  /**
   * 让一段不闭合的序列首尾相接：最后 k 张叠回开头（开头几张 = 结尾渐渐变成开头），总数少 k 张。
   * 生成的「循环」经常并不闭合（最后一张跳回第一张）；重新生成一遍多半还是不闭合，叠一下才是对症的修法。
   */
  function closeLoop(frames) {
    const n = frames.length, k = Math.min(6, Math.floor(n / 3))
    if (k < 1 || frames.some((f) => f.width !== frames[0].width || f.height !== frames[0].height)) return frames
    const head = []
    for (let i = 0; i < k; i++) {
      const a = frames[n - k + i], b = frames[i], t = (i + 1) / (k + 1), out = new Uint8Array(b.rgba.length)
      for (let o = 0; o < out.length; o += 4) {
        const aa = a.rgba[o + 3] * (1 - t), ba = b.rgba[o + 3] * t, alpha = aa + ba
        if (alpha < 1) continue
        out[o] = (a.rgba[o] * aa + b.rgba[o] * ba) / alpha; out[o + 1] = (a.rgba[o + 1] * aa + b.rgba[o + 1] * ba) / alpha; out[o + 2] = (a.rgba[o + 2] * aa + b.rgba[o + 2] * ba) / alpha; out[o + 3] = alpha
      }
      head.push({ ...b, rgba: out })
    }
    return [...head, ...frames.slice(k, n - k)]
  }

  /**
   * 能不能「围着这张图」去生成：一个完整的东西（图标、按钮、标题）才行。散开或镂空的一片（满屏的金币层、转轴的格子、底光）
   * 给特效版块当主体，会被重画成一个大徽章、一个光圈或一堆色块（正式站 2.0.530 实跑：大奖的金币雨成了一枚大星星圆牌，
   * 矩阵幕布成了一圈白方块）。这种就不带图做，只照它的大小和位置铺。limit = 多宽以上算「一片」。
   */
  const whole = (picture, limit) => {
    if (!picture) return false
    if (limit && Math.max(picture.width, picture.height) > limit) return false
    const step = Math.max(1, Math.floor(Math.sqrt(picture.width * picture.height / 4096)))
    let filled = 0, total = 0
    for (let y = 0; y < picture.height; y += step) for (let x = 0; x < picture.width; x += step) { total++; if (picture.rgba[(y * picture.width + x) * 4 + 3] > 40) filled++ }
    return total > 0 && filled / total >= 0.35
  }
  const makers = {
    /** 图标自身：落下回弹 land / 中奖跳动 win / 消除 remove，所有图标是同一个插槽的可换图。 */
    async symbol(item, env, S) {
      const p = S.create(item.project), pictures = []
      for (const path of item.source) pictures.push({ path, name: path.split('/').pop(), picture: await env.picture(item.psd, path) })
      const tall = Math.max(...pictures.map((x) => x.picture.height))
      p.bone('base', { y: -tall * HALF_CELL }); p.bone('mid', { parent: 'base', y: tall * HALF_CELL })
      p.slot('sym', 'mid', pictures[0].picture, { region: pictures[0].name })
      for (const x of pictures.slice(1)) p.attachment('sym', x.name, x.picture)
      p.still('idle'); squashLand(p, 'land', 'base')
      p.keys('win', 'mid', 'scale', [...p.ease(0, 0.12, [1, 1], [1.13, 1.13]), ...p.ease(0.12, 0.27, [1.13, 1.13], [1, 1], 'io').slice(1), ...p.ease(0.27, 0.4, [1, 1], [1.07, 1.07]).slice(1), ...p.ease(0.4, 0.55, [1.07, 1.07], [1, 1], 'io').slice(1), [1, 1, 1]])
      p.keys('win', 'mid', 'rotate', [[0, 0], [0.12, 4], [0.27, -3], [0.4, 2], [0.55, 0], [1, 0]])
      p.keys('remove', 'mid', 'scale', [...p.ease(0, 0.08, [1, 1], [1.2, 1.2]), ...p.ease(0.08, 0.2, [1.2, 1.2], [0.2, 0.2], 'in').slice(1)])
      p.color('remove', 'sym', [[0, 'ffffffff'], [0.08, 'ffffffff'], [0.2, 'ffffff00']])
      return { project: p, loops: {}, cutouts: [], anchor: pictures[0].picture }
    },
    /** 特效：每层一个插槽，同一个动画里一起播；循环层首尾相接，一次性的播完就没。 */
    async effect(item, env, S, state) {
      const p = S.create(item.project), animation = item.project, made = [], missed = []
      let anchor = null, entered = 0
      // 编排（参考工程的做法）：循环的几层用同一个周期，才接得上；一次性的几层一层接一层进场（各差 0.12 秒），
      // 每层自己一根骨骼：进场从小放大，末尾淡出；放射光慢慢转。几层同时从头硬播，看着就是一团乱（本机实跑的观感）。
      const period = Math.max(0, ...item.layers.filter((l) => l.loop && l.make !== 'sweep').map((l) => l.seconds || 1))
      const onIcon = !item.layers.some((l) => l.around) && /图标|中奖|icon|symbol/i.test(item.name + ' ' + item.project)   // 只有图标自己的特效才围着图标；按钮、转轴上的不能套成图标的形状
      for (const layer of item.layers) {
        // 一直亮着的图标光（中奖常亮）没写围着哪张图：就围着这款游戏的第一个图标做。不带图做出来是一个圆环 / 圆盘盖在图标上
        // （正式站 2.0.526 实跑：桃子的清单漏写了 @，中奖光成了一个白圈压在爱心上）；围着真图标做才贴边、才是用户认可的那种。
        const around = layer.around ? await env.picture(item.psd, layer.around) : onIcon && layer.loop && layer.make !== 'sweep' && typeof state.symbol === 'function' ? await state.symbol() : null
        anchor = anchor || around
        const seconds = layer.loop && layer.make !== 'sweep' ? period || 1 : layer.seconds || (layer.loop ? 1 : 1.3)
        if (layer.make === 'sweep') {
          if (!around) continue
          // 点了方案的（沿轮廓跑的那些）是一圈圈循环的光：2 秒一圈，首尾相接；没点方案 = 一道流光扫一次
          if (layer.scheme) {
            const out = await env.sweep(around, { scheme: layer.scheme, frames: 40 }), turn = Math.max(period, 2)
            const keys = p.sequenceSlot(layer.name, 'root', out.frames, { blend: 'additive', times: out.frames.map((_, i) => i / out.frames.length * turn) })
            p.attach(animation, layer.name, [...keys, [turn, keys[0][1]]])
            made.push({ layer, slot: layer.name, loop: false })
            continue
          }
          const out = await env.sweep(around)
          const keys = p.sequenceSlot(layer.name, 'root', out.frames, { blend: 'additive', times: spread(out.frames.length, seconds, false).slice(0, -1).map((k) => k[0]) })
          p.attach(animation, layer.name, [...keys, [seconds, null]])
          made.push({ layer, slot: layer.name, loop: false })
          continue
        }
        const cell = typeof state.cell === 'function' ? await state.cell() : 0
        const hug = whole(around, cell ? cell * 3.2 : 0)                                    // 围着它做，还是只照它的大小铺
        const size = hug ? 0 : around ? Math.max(around.width, around.height) : cell       // 通用特效按这款游戏的格子大小出
        const retry = state.retry[layer.name] || 0
        // 一层生成失败（算力服务一时不应）先再试一次；还不行就跳过这一层，其余几层照做，不让整项白费（本机实跑：三层做好两层，第三层超时，整项作废）
        let out = null
        for (let attempt = 0; attempt < 2 && !out; attempt++) {
          try { out = await once(state, 'effect ' + layer.name + ' ' + retry, () => env.effect({ description: layer.description, loop: layer.loop, seconds, around: hug ? around : null, size, retry, range: 'tight' })) }   // 单个图标 / 按钮上的特效：范围紧贴，落在它自己那一格里
          catch (error) { if (/已停止/.test(String(error?.message || error))) throw error; if (attempt) missed.push(layer.name + '（' + String(error?.message || error).slice(0, 40) + '）'); else await new Promise((done) => setTimeout(done, typeof env.pause === 'number' ? env.pause : 8000)) }
        }
        if (!out) continue
        const frames = thin(out.frames, seconds)
        // 混合方式听特效版块的（它按画面内容定：实心的正常、光的叠加）。这里试过「描述里是颗粒就强制正常混合」：
        // 版块按叠加给的帧拿去正常混合，颗粒外面那层薄光会变成一整块不透明的色盘（本机实跑：一个洋红圆盘），所以不强制。
        // 一个特效里叠加的层只让第一层全亮，后面的压到六成：三层叠加摞在同一处就是一片白（用户：「也不能全是这样的曝光叠加处理」）。
        const blend = (state.blend[layer.name]) || layer.blend || out.blend || 'additive'
        const dim = blend === 'additive' && made.some((m) => m.blend === 'additive')
        const closed = layer.loop && state.close && state.close[layer.name] ? closeLoop(frames) : frames
        const fixed = state.fade[layer.name] ? closed.map((f) => need('FoartSpineCheck').fadeEdge(f)) : closed
        const times = spread(fixed.length, seconds, layer.loop)
        const start = layer.loop ? 0 : 0.12 * entered++
        p.bone(layer.name)
        const keys = p.sequenceSlot(layer.name, layer.name, fixed, { blend, times: times.slice(0, -1).map((k) => k[0] + start), scale: out.scale || 1, x: out.dx || 0, y: -(out.dy || 0) })
        p.attach(animation, layer.name, [...keys, [times[times.length - 1][0] + start, layer.loop ? keys[0][1] : null]])
        if (!layer.loop) {
          p.keys(animation, layer.name, 'scale', [[start, 0.72, 0.72], ...p.ease(start, start + 0.18, [0.72, 0.72], [1, 1]).slice(1)])
          p.color(animation, layer.name, [[start, 'ffffffff'], [start + seconds * 0.7, 'ffffffff'], [start + seconds, 'ffffff00']])
        } else if (/radia|sunburst|(?:^|_)rays?(?:_|$)/i.test(layer.name)) { p.keys(animation, layer.name, 'rotate', [[0, 0], [seconds / 2, -180], [seconds, -360]]); p.color(animation, layer.name, [[0, 'ffffff8c']]) }   // 放射光是衬在后面的气氛，叠加在亮底上全亮会把图标盖成一片白：压到五成半
        if (dim && layer.loop && !/radia|sunburst|(?:^|_)rays?(?:_|$)/i.test(layer.name)) p.color(animation, layer.name, [[0, 'ffffff99']])
        made.push({ layer, slot: layer.name, loop: layer.loop, blend })
      }
      if (!made.length) throw new Error(missed.length ? '每一层都没生成出来：' + missed[0] : '没有可做的层')
      return { project: p, loops: { [animation]: made.filter((m) => m.loop).map((m) => m.slot) }, cutouts: [], anchor, missed }
    },
    /** 图上的扫光：一个叠加插槽，扫一次停一会儿，循环用。 */
    async sweep(item, env, S) {
      const p = S.create(item.project), picture = await env.picture(item.psd, item.source[0]), scheme = ((item.layers || []).find((l) => l.scheme) || {}).scheme
      if (scheme) {                                                        // 点了方案：沿轮廓一圈圈转的光，2 秒一圈
        const out = await env.sweep(picture, { scheme, frames: 40 }), keys = p.sequenceSlot('sweep', 'root', out.frames, { blend: 'additive', times: out.frames.map((_, i) => i / out.frames.length * 2) })
        p.attach('sweep', 'sweep', [...keys, [2, keys[0][1]]])
        return { project: p, loops: {}, cutouts: [], anchor: picture }
      }
      const out = await env.sweep(picture)
      const keys = p.sequenceSlot('sweep', 'root', out.frames, { blend: 'additive', fps: 30 })
      p.attach('sweep', 'sweep', [...keys, [out.frames.length / 30, null], [2, null]])
      return { project: p, loops: {}, cutouts: [], anchor: picture }
    },
    /** 角色动作：每个动作一段抠好的序列，同一个插槽换图；循环动作首尾相接。 */
    async character(item, env, S, state) {
      const p = S.create(item.project), source = await env.picture(item.psd, item.source.length > 1 ? item.source : item.source[0])   // 一个角色画在几层上：合成一张
      p.bone('chars'); p.slot('chars', 'chars', null)
      const loops = {}, cutouts = []
      for (const action of item.actions) {
        const out = await once(state, 'clip ' + action.name, () => env.clip({ description: action.description, seconds: action.seconds, loop: action.loop, source }))
        const fps = out.fps || 15, names = out.frames.map((frame, i) => p.attachment('chars', action.name + '_' + String(i).padStart(2, '0'), frame, { x: out.dx || 0, y: -(out.dy || 0) }))
        p.attach(action.name, 'chars', [...names.map((n, i) => [i / fps, n]), [names.length / fps, names[0]]])
        loops[action.name] = false; cutouts.push(...names)
      }
      return { project: p, loops, cutouts, anchor: source }
    },
    /** 弹窗：组里每个图层一根骨骼，进场（大的光片放大淡入、其余依次弹出）→ 循环（呼吸 / 浮动 / 明暗）→ 退场；可带角色动作和特效层。 */
    async popup(item, env, S, state = { blend: {} }) {
      const p = S.create(item.project), layers = []
      for (const path of item.source) layers.push({ path, name: (path.split('/').pop() || 'layer').replace(/[^A-Za-z0-9_]/g, '_') || 'layer', picture: await env.picture(item.psd, path) })
      const cx = layers.reduce((s, l) => s + l.picture.cx, 0) / layers.length, cy = layers.reduce((s, l) => s + l.picture.cy, 0) / layers.length
      const widest = Math.max(...layers.map((l) => l.picture.width))
      p.bone('all')
      // 里面会动的角色：动作写了 @哪一层 的，用那一层的图去生成 + 抠图；循环的那个定下 loop 的长度
      const byPath = (path) => layers.find((l) => l.path === path)
      const clips = []
      for (const action of item.actions || []) {
        const layer = byPath(action.on)
        if (layer) clips.push({ action, layer, out: await once(state, 'clip ' + action.name + ' ' + action.on, () => env.clip({ description: action.description, seconds: action.seconds, loop: action.loop, source: layer.picture })) })
      }
      const moving = clips.find((c) => c.action.loop)
      const used = new Set(), L = moving ? moving.out.frames.length / (moving.out.fps || 15) : 2
      layers.forEach((l, i) => {
        let name = l.name; while (used.has(name)) name += '_' + i; used.add(name); l.slot = name
        const big = l.picture.width >= widest * 0.8 && i < layers.length / 2
        l.big = big
        p.bone(name, { parent: 'all', x: l.picture.cx - cx, y: cy - l.picture.cy }); p.slot(name, name, l.picture)
        const t0 = Math.min(0.6, 0.05 + 0.07 * i), t1 = t0 + 0.4
        if (big) p.keys('in', name, 'scale', [[0, 0.6, 0.6], [t0, 0.6, 0.6], ...p.ease(t0, t1, [0.6, 0.6], [1, 1]).slice(1)])
        else p.keys('in', name, 'scale', [[0, 0, 0], [t0, 0, 0], ...p.ease(t0, t1, [0, 0], [1, 1], 'back').slice(1)])
        p.color('in', name, [[0, 'ffffff00'], [t0, 'ffffff00'], [Math.min(t1, t0 + 0.15), 'ffffffff']])
        if (big) p.color('loop', name, [[0, 'ffffffff'], [L / 2, 'ffffffcc'], [L, 'ffffffff']])
        else if (i % 2) p.keys('loop', name, 'scale', [...p.ease(0, L / 2, [1, 1], [1.03, 1.03], 'io'), ...p.ease(L / 2, L, [1.03, 1.03], [1, 1], 'io').slice(1)])
        else p.keys('loop', name, 'translate', [[0, 0, 0], [L / 2, 0, 8], [L, 0, 0]])
        p.color('out', name, [[0, 'ffffffff'], [0.35, 'ffffff00']])
      })
      const cutouts = []
      for (const c of clips) {
        const fps = c.out.fps || 15, slot = c.layer.slot
        const names = c.out.frames.map((frame, i) => p.attachment(slot, slot + '_' + c.action.name + '_' + String(i).padStart(2, '0'), frame, { x: c.out.dx || 0, y: -(c.out.dy || 0) }))
        p.attach(c === moving ? 'loop' : c.action.name, slot, [...names.map((n, i) => [i / fps, n]), [names.length / fps, slot]])
        cutouts.push(...names)
      }
      // 特效层：扫光贴在它那一层上；生成的（金币、彩带、光…）围着某一层或铺在整个弹窗上。循环的进 loop，一次性的进 in。
      for (const layer of item.layers || []) {
        const on = byPath(layer.around), bone = on ? on.slot : 'all'
        let name = layer.name; while (used.has(name)) name += '_fx'; used.add(name)
        if (layer.make === 'sweep') {
          if (!on) continue
          if (layer.scheme) {                                              // 点了方案：沿轮廓的光，跟着 loop 一圈圈转
            const out = await env.sweep(on.picture, { scheme: layer.scheme, frames: 40 }), keys = p.sequenceSlot(name, bone, out.frames, { blend: 'additive', times: out.frames.map((_, i) => i / out.frames.length * L) })
            p.attach('loop', name, [...keys, [L, keys[0][1]]]); p.place(name, { above: on.slot })
            continue
          }
          const out = await env.sweep(on.picture), keys = p.sequenceSlot(name, bone, out.frames, { blend: 'additive', fps: 30 })
          p.attach('loop', name, [...keys, [out.frames.length / 30, null]])
          p.place(name, { above: on.slot })
          continue
        }
        const seconds = layer.loop ? L : layer.seconds || 1.3
        const hug = Boolean(on) && whole(on.picture, widest * 0.85)                // 标题、角色可以围着做；满屏的金币层、底光只照它的位置铺
        const out = await once(state, 'effect ' + name, () => env.effect({ description: layer.description, loop: layer.loop, seconds, around: hug ? on.picture : null, size: hug ? 0 : Math.round(widest * 0.6), retry: 0, range: hug ? 'standard' : 'wide' }))   // 弹窗里的：围着某一层的标准，铺满弹窗的要宽
        const frames = thin(out.frames, seconds), times = spread(frames.length, seconds, layer.loop)
        const keys = p.sequenceSlot(name, bone, frames, { blend: state.blend[name] || layer.blend || (hug ? out.blend : 'normal') || 'additive', times: times.slice(0, -1).map((k) => k[0]), scale: out.scale || 1, x: out.dx || 0, y: -(out.dy || 0) })
        p.attach(layer.loop ? 'loop' : 'in', name, [...keys, [times[times.length - 1][0], layer.loop ? keys[0][1] : null]])
        // 铺满弹窗的那层压在弹窗自己的底光上：叠加会被底光冲白（实跑：金币成了白片），所以用正常混合
        // 层次：围着某一层的垫在它正下面；铺满弹窗的（金币雨、彩带）垫在底光之上、角色和标题之下，不挡字
        const front = (hug ? on : null) || layers.find((l) => !l.big)
        if (front) p.place(name, { below: front.slot })
        p.color('out', name, [[0, 'ffffffff'], [0.35, 'ffffff00']])
      }
      p.keys('out', 'all', 'scale', p.ease(0, 0.35, [1, 1], [0.8, 0.8], 'in'))
      return { project: p, loops: {}, cutouts, anchor: { cx, cy, width: widest, height: 0 }, store: (region) => { const l = layers.find((x) => x.slot === region); return l && l.picture.width >= widest * 0.8 ? 0.5 : 1 } }
    },
  }
  /** 场景：有角色动作的照角色做；否则列出的每一层（水流、漂浮物、气泡）一根骨骼，自己缓慢浮动，4 秒一圈首尾相接。 */
  makers.scene = async (item, env, S, state) => {
    if ((item.actions || []).length) return makers.character(item, env, S, state)
    const p = S.create(item.project), layers = [], used = new Set(), L = 4
    for (const path of item.source) layers.push({ path, picture: await env.picture(item.psd, path) })
    const cx = layers.reduce((s, l) => s + l.picture.cx, 0) / layers.length, cy = layers.reduce((s, l) => s + l.picture.cy, 0) / layers.length
    layers.forEach((l, i) => {
      let name = (l.path.split('/').pop() || 'layer').replace(/[^A-Za-z0-9_]/g, '_') || 'layer'; while (used.has(name)) name += '_' + i; used.add(name)
      p.bone(name, { x: l.picture.cx - cx, y: cy - l.picture.cy }); p.slot(name, name, l.picture)
      const turn = i % 2 ? -1 : 1, band = l.picture.width > l.picture.height * 2          // 横长的（水面、波浪）左右荡，其余上下浮
      const far = band ? [turn * (6 + 2 * (i % 3)), 0] : [0, turn * (5 + 2 * (i % 3))], near = [-far[0], -far[1]]
      p.keys('idle', name, 'translate', [...p.ease(0, L / 2, near, far, 'io'), ...p.ease(L / 2, L, far, near, 'io').slice(1)])
      if (!band) p.keys('idle', name, 'rotate', [[0, -2 * turn], [L / 2, 2 * turn], [L, -2 * turn]])
    })
    return { project: p, loops: {}, cutouts: [], anchor: { cx, cy, width: Math.max(...layers.map((l) => l.picture.width)), height: 0 } }
  }
  makers.transition = makers.popup

  // ---- 自检 + 修 ----------------------------------------------------------------------------------------------
  const SAY = { 'edge-cut': '边缘被切', 'loop-pumps': '循环忽大忽小', 'blow-out': '在亮底上发白', 'dark-rim': '抠图有黑边', 'screen-rim': '边上留着幕布色' }
  async function buildChecked(item, env, state) {
    const S = need('FoartSpineAssemble'), C = need('FoartSpineCheck')
    const make = makers[item.kind]
    if (!make) throw new Error('这种做法还不会：' + item.kind)
    const fixes = []
    for (let round = 0; round < 3; round++) {
      const built = await make(item, env, S, state)
      const screen = typeof env.screen === 'function' ? await env.screen() : null
      const anchor = built.anchor || {}
      const target = screen && anchor.cx != null ? { width: screen.width, height: screen.height, originX: anchor.cx, originY: anchor.cy } : null
      const found = C.inspect(built.project.json(), built.project.pictures(), { loops: built.loops, cutouts: built.cutouts, ...(target ? { background: screen, target } : {}) })
      const lost = (built.missed || []).length ? ['有 ' + built.missed.length + ' 层没做出来：' + built.missed.join('、')] : []
      if (found.ok) return { built, fixes, issues: lost }
      let changed = false
      for (const issue of found.issues) {
        const slot = (built.project.json().slots.find((s) => issue.where.startsWith(s.name + '_') || issue.where === s.name || issue.where.endsWith(' / ' + s.name)) || {}).name
        if (issue.fix === 'fade-edge' && slot && !state.fade[slot]) { state.fade[slot] = true; changed = true; fixes.push(slot + ' ' + SAY[issue.kind] + '，已往边上淡出') }
        else if (issue.fix === 'normal-blend') {
          for (const s of built.project.json().slots) if ((s.blend || 'normal') !== 'normal' && !state.blend[s.name]) { state.blend[s.name] = 'normal'; changed = true; fixes.push(s.name + ' ' + SAY[issue.kind] + '，已改成正常混合') }
        } else if (issue.kind === 'loop-pumps' && slot && !state.close[slot]) { state.close[slot] = true; changed = true; fixes.push(slot + ' 循环首尾接不上，已把结尾叠回开头')
        } else if (issue.fix === 'regenerate' && slot && !(state.retry[slot] > 0)) { state.retry[slot] = 1; changed = true; fixes.push(slot + ' ' + SAY[issue.kind] + '，已换一个种子重做') }
      }
      if (!changed) return { built, fixes, issues: [...lost, ...found.issues.map((i) => (SAY[i.kind] || i.kind) + '：' + i.where)] }
    }
    return { built: await make(item, env, S, state), fixes, issues: ['修了两轮还有问题，请看一下成品'] }
  }

  /**
   * 跑整张清单。options：onItem({ index, total, item, stage })；pages 'png'（默认，用户 2026-11-30：图集出 PNG）|'webp'；signal。
   * 一项失败不拖累其余：记下原因继续。返回 { done:[{ item, files, fixes, issues, summary }], failed:[{ item, reason }] }。
   */
  async function run(items, env, options = {}) {
    const done = [], failed = [], say = env.say || (() => {})
    // 格子大小 = 清单里图标那一项的图的中位边长；通用特效（不围着哪张图）按它定大小。没有图标项 = 用默认大小。
    let cell = null
    const cellOf = async () => {
      if (cell !== null) return cell
      cell = 0
      // 所有图标项的图一起取中位数：只看第一项会被「一项里只有炸弹和大字」带偏（本机实跑：通用特效做成了 989 宽，铺满全屏）
      const sides = []
      for (const symbols of items.filter((i) => i.kind === 'symbol' && i.psd && i.source && i.source.length)) {
        for (const path of symbols.source.slice(0, 16)) { try { const picture = await env.picture(symbols.psd, path); sides.push(Math.max(picture.width, picture.height)) } catch { /* 这一层读不出来就不算 */ } }
      }
      sides.sort((x, y) => x - y); cell = sides[sides.length >> 1] || 0
      return cell
    }
    let symbol
    const symbolOf = async () => {
      if (symbol !== undefined) return symbol
      symbol = null
      for (const symbols of items.filter((i) => i.kind === 'symbol' && i.psd && i.source && i.source.length)) {
        try { symbol = await env.picture(symbols.psd, symbols.source[0]); break } catch { /* 读不出来就看下一项 */ }
      }
      return symbol
    }
    for (const [index, item] of items.entries()) {
      if (options.signal && options.signal.aborted) { failed.push({ item, reason: '已停止' }); continue }
      options.onItem?.({ index, total: items.length, item, stage: 'start' })
      say('（' + (index + 1) + ' / ' + items.length + '）正在做：' + item.name)
      try {
        const state = { fade: {}, blend: {}, retry: {}, close: {}, cell: cellOf, symbol: symbolOf }
        const { built, fixes, issues } = await buildChecked(item, env, state)
        const files = []
        const result = await built.project.write({ pages: options.pages === 'webp' ? 'webp' : 'png', store: built.store, signal: options.signal, write: async (name, data) => { files.push(name); await env.write(item.project, name, data) } })
        done.push({ item, files, fixes, issues, summary: built.project.summary(), pages: result.pages })
        options.onItem?.({ index, total: items.length, item, stage: 'done', fixes, issues })
      } catch (error) {
        failed.push({ item, reason: String(error?.message || error) })
        options.onItem?.({ index, total: items.length, item, stage: 'failed', reason: String(error?.message || error) })
      }
    }
    return { done, failed }
  }
  /** 跑完以后说给用户的话。 */
  function report(result) {
    const lines = result.done.map((d) => '✓ ' + d.item.name + ' → ' + d.item.project + '（' + d.summary.slots.length + ' 层，' + d.summary.animations.map((a) => a.name + ' ' + a.seconds + ' 秒').join('、') + '）' +
      (d.fixes.length ? '；自动修了：' + d.fixes.join('，') : '') + (d.issues.length ? '；还要你看一下：' + d.issues.join('，') : ''))
    for (const f of result.failed) lines.push('✗ ' + f.item.name + ' 没做出来：' + f.reason)
    return lines.join('\n')
  }

  const api = Object.freeze({ run, report, spread, thin, closeLoop, kinds: Object.keys(makers) })
  if (typeof module === 'object' && module.exports) module.exports = api
  root.FoartSetRunner = api
})(typeof window === 'undefined' ? globalThis : window)
