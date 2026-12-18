/*
 * NovaFlow — 骨骼结构编辑（测试线）.
 *
 * Pure operations on a Spine 3.8 skeleton JSON object (the shape the 动画 section
 * keeps after `normalizeToSpine38`). Every op takes the parsed skeleton, works on
 * a deep copy and returns `{ json, ... }`, so the caller can keep the old object
 * for undo and simply reload the new one.
 *
 * Index rules that keep weighted meshes valid:
 * - new bones are always APPENDED (weighted vertices store bone indices, so
 *   inserting would silently rebind every mesh after the insertion point);
 * - a bone delete remaps every remaining weighted vertex; weight on a deleted bone
 *   goes to the vertex's other bones (or the deleted bone's parent), as in Spine.
 *
 * Ops that move an attachment between bones (re-hang a slot, move an attachment
 * to another slot) need the setup-pose world matrices of the bones involved; the
 * caller passes them as `{ a, b, c, d, worldX, worldY }` read from the runtime.
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  if (root && typeof root === 'object') root.NovaFlowSpineStructureOps = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'

  const CONSTRAINT_KINDS = ['ik', 'transform', 'path']
  /**
   * Skin placeholders nobody has filled yet. Spine JSON cannot hold an empty
   * placeholder (its own export drops them), so they wait here and the export
   * strips this key; a filled placeholder is just a key in the skins.
   */
  const EMPTY_PLACEHOLDERS = 'nfPlaceholders'
  const emptyPlaceholders = (json, slot) => ((json[EMPTY_PLACEHOLDERS] || {})[slot] || [])
  function setEmptyPlaceholders(json, slot, list) {
    json[EMPTY_PLACEHOLDERS] = json[EMPTY_PLACEHOLDERS] || {}
    json[EMPTY_PLACEHOLDERS][slot] = list
  }

  const clone = (v) => JSON.parse(JSON.stringify(v))
  const fail = (msg) => { throw new Error(msg) }
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d)
  const round = (v) => Math.round(v * 100) / 100

  /** Deep copy + normalise the containers every op relies on. */
  function prepare(json) {
    if (!json || typeof json !== 'object') fail('骨架数据为空')
    const out = clone(json)
    out.bones = Array.isArray(out.bones) ? out.bones : []
    out.slots = Array.isArray(out.slots) ? out.slots : []
    for (const k of CONSTRAINT_KINDS) out[k] = Array.isArray(out[k]) ? out[k] : []
    if (out.skins && !Array.isArray(out.skins) && typeof out.skins === 'object') {
      out.skins = Object.keys(out.skins).map((name) => ({ name, attachments: out.skins[name] }))
    }
    out.skins = Array.isArray(out.skins) ? out.skins : []
    if (!out.skins.some((s) => s && s.name === 'default')) out.skins.unshift({ name: 'default', attachments: {} })
    for (const s of out.skins) s.attachments = s.attachments || {}
    out.animations = out.animations && typeof out.animations === 'object' ? out.animations : {}
    return out
  }

  /** Drop the empty arrays `prepare` added so the export stays close to the input. */
  /** Lab-only: images left out of the export, [skin, slot, name] (stripped by `exportable`). */
  const NO_EXPORT = 'nfNoExport'

  function tidy(json) {
    for (const k of CONSTRAINT_KINDS) if (Array.isArray(json[k]) && !json[k].length) delete json[k]
    if (json.events && typeof json.events === 'object' && !Object.keys(json.events).length) delete json.events
    syncMeshLinks(json)
    if (Array.isArray(json[NO_EXPORT])) {
      json[NO_EXPORT] = json[NO_EXPORT].filter(([sk, sl, n]) => { const skin = json.skins.find((x) => x.name === sk); return skin && skin.attachments[sl] && skin.attachments[sl][n] })
      if (!json[NO_EXPORT].length) delete json[NO_EXPORT]
    }
    for (const s of json.skins) {
      for (const k of ['bones', ...CONSTRAINT_KINDS]) if (Array.isArray(s[k]) && !s[k].length) delete s[k]
    }
    const ph = json[EMPTY_PLACEHOLDERS]
    if (ph) {
      for (const slot of Object.keys(ph)) {
        // a placeholder some skin has filled lives in the skins themselves
        ph[slot] = [...new Set(ph[slot] || [])].filter((n) => findSlot(json, slot)
          && !json.skins.some((sk) => sk.name !== 'default' && sk.attachments[slot] && sk.attachments[slot][n]))
        if (!ph[slot].length) delete ph[slot]
      }
      if (!Object.keys(ph).length) delete json[EMPTY_PLACEHOLDERS]
    }
    return json
  }

  const findBone = (json, name) => json.bones.find((b) => b.name === name) || null
  const findSlot = (json, name) => json.slots.find((s) => s.name === name) || null
  const findSkin = (json, name) => json.skins.find((s) => s.name === name) || null
  const boneIndex = (json, name) => json.bones.findIndex((b) => b.name === name)
  const findConstraint = (json, kind, name) => (json[kind] || []).find((c) => c.name === name) || null

  function requireBone(json, name) { return findBone(json, name) || fail(`找不到骨骼：${name}`) }
  function requireSlot(json, name) { return findSlot(json, name) || fail(`找不到插槽：${name}`) }
  function requireSkin(json, name) { return findSkin(json, name) || fail(`找不到皮肤：${name}`) }

  function constraintNames(json) {
    const set = new Set()
    for (const k of CONSTRAINT_KINDS) for (const c of json[k] || []) set.add(c.name)
    return set
  }

  /**
   * Spine-style copy names: `hand` → `hand2`, `leg1` → `leg2` (or the next free
   * number). `plain` returns `base` itself while it is still free.
   */
  function uniqueName(taken, base, plain = false) {
    if (plain && !taken.has(base)) return base
    const m = /^(.*?)(\d+)$/.exec(base)
    const stem = m ? m[1] : base
    let i = m ? Number(m[2]) + 1 : 2
    while (taken.has(stem + i)) i++
    return stem + i
  }

  function nextOrder(json) {
    let max = -1
    for (const k of CONSTRAINT_KINDS) for (const c of json[k] || []) max = Math.max(max, num(c.order, 0))
    return max + 1
  }

  function children(json, name) { return json.bones.filter((b) => b.parent === name).map((b) => b.name) }

  /** The bone and every descendant, in skeleton (parent-first) order. */
  function branch(json, name) {
    const set = new Set([name])
    for (const b of json.bones) if (b.parent && set.has(b.parent)) set.add(b.name)
    return json.bones.filter((b) => set.has(b.name)).map((b) => b.name)
  }

  function isDescendant(json, name, ancestor) {
    let b = findBone(json, name)
    while (b && b.parent) {
      if (b.parent === ancestor) return true
      b = findBone(json, b.parent)
    }
    return false
  }

  // ---------------------------------------------------------------- vertices

  function vertexCount(att) {
    if (Array.isArray(att.uvs)) return att.uvs.length / 2
    if (Number.isFinite(Number(att.vertexCount))) return Number(att.vertexCount)
    return 0
  }

  function isWeighted(att) {
    if (!att || !Array.isArray(att.vertices)) return false
    const n = vertexCount(att)
    return n > 0 && att.vertices.length !== n * 2
  }

  /** Visit each bone index of a weighted vertex list; `fn` returns the new index. */
  function mapWeights(vertices, fn) {
    let i = 0
    while (i < vertices.length) {
      const n = vertices[i++]
      for (let k = 0; k < n; k++, i += 4) vertices[i] = fn(vertices[i])
    }
  }

  function weightBones(att) {
    const set = new Set()
    if (isWeighted(att)) mapWeights(att.vertices, (b) => { set.add(b); return b })
    return set
  }

  function forEachAttachment(json, fn) {
    for (const skin of json.skins) {
      for (const slot of Object.keys(skin.attachments)) {
        const map = skin.attachments[slot]
        for (const name of Object.keys(map || {})) fn(map[name], { skin, slot, name })
      }
    }
  }

  // ---------------------------------------------------------------- matrices

  const angleOf = (m) => Math.atan2(m.c, m.a) * 180 / Math.PI

  function toWorld(m, x, y) { return [m.a * x + m.b * y + m.worldX, m.c * x + m.d * y + m.worldY] }

  function toLocal(m, wx, wy) {
    const det = m.a * m.d - m.b * m.c
    if (!det) return [0, 0]
    const x = wx - m.worldX
    const y = wy - m.worldY
    return [(m.d * x - m.b * y) / det, (m.a * y - m.c * x) / det]
  }

  /** Keep an attachment where it is on screen while it moves from bone `from` to bone `to`. */
  function rebaseAttachment(att, from, to) {
    if (!att || !from || !to || isWeighted(att)) return
    const type = att.type || 'region'
    const move = (x, y) => { const w = toWorld(from, x, y); return toLocal(to, w[0], w[1]) }
    if (type === 'region' || type === 'point') {
      const p = move(num(att.x, 0), num(att.y, 0))
      att.x = round(p[0])
      att.y = round(p[1])
      att.rotation = round(num(att.rotation, 0) + angleOf(from) - angleOf(to))
      if (type === 'region') {
        const sx = Math.hypot(from.a, from.c) / (Math.hypot(to.a, to.c) || 1)
        const sy = Math.hypot(from.b, from.d) / (Math.hypot(to.b, to.d) || 1)
        if (Math.abs(sx - 1) > 1e-4) att.scaleX = round(num(att.scaleX, 1) * sx * 1000) / 1000
        if (Math.abs(sy - 1) > 1e-4) att.scaleY = round(num(att.scaleY, 1) * sy * 1000) / 1000
      }
      return
    }
    if (Array.isArray(att.vertices)) {
      for (let i = 0; i + 1 < att.vertices.length; i += 2) {
        const p = move(att.vertices[i], att.vertices[i + 1])
        att.vertices[i] = round(p[0])
        att.vertices[i + 1] = round(p[1])
      }
    }
  }

  // ---------------------------------------------------------------- bones

  function addBone(input, opts) {
    const json = prepare(input)
    const o = opts || {}
    const name = String(o.name || '').trim() || fail('骨骼名称不能为空')
    if (findBone(json, name)) fail(`骨骼已存在：${name}`)
    const parent = o.parent ? requireBone(json, o.parent).name : (json.bones[0] && json.bones[0].name)
    if (!parent && json.bones.length) fail('需要父骨骼')
    const bone = { name }
    if (parent) bone.parent = parent
    for (const k of ['length', 'x', 'y', 'rotation']) if (num(o[k], 0)) bone[k] = round(num(o[k], 0))
    json.bones.push(bone)
    return { json: tidy(json), bone: name }
  }

  const BONE_PROPS = ['length', 'x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY']
  /** Spine's bone looks offered in the editor (a short pick, Dylan 2026-12-08); 'bone' = the usual shape. */
  const BONE_ICONS = Object.freeze(['bone', 'cross', 'circle', 'square', 'triangle', 'diamond', 'arrowsH', 'arrowLeft', 'arrowRight', 'arrowsV', 'arrowUp', 'arrowDown', 'move', 'rotate', 'star'])

  function setBoneProps(input, name, props) {
    const json = prepare(input)
    const bone = requireBone(json, name)
    for (const k of BONE_PROPS) {
      if (props[k] === undefined) continue
      const v = num(props[k], NaN)
      if (!Number.isFinite(v)) fail(`${k} 不是数字`)
      const def = k.startsWith('scale') ? 1 : 0
      if (v === def) delete bone[k]
      else bone[k] = round(v * 1000) / 1000
    }
    if (props.transform !== undefined) {
      if (!props.transform || props.transform === 'normal') delete bone.transform
      else bone.transform = props.transform
    }
    if (props.color !== undefined) {
      if (props.color) bone.color = props.color
      else delete bone.color
    }
    // Spine's bone icon (editor only: the 3.8 export leaves it out)
    if (props.icon !== undefined) {
      if (props.icon && !BONE_ICONS.includes(props.icon)) fail(`没有这个骨骼图标：${props.icon}`)
      if (props.icon && props.icon !== 'bone') bone.icon = props.icon
      else delete bone.icon
    }
    return { json: tidy(json) }
  }

  /**
   * Spine's 拆分 (Split, user 2026-12-13): the bone becomes `count` shorter bones along its own
   * length. The bone keeps its name, children, slots, weights and keys and takes the first piece;
   * the new pieces come after it (`bone2`, `bone3`, ... appended, so weighted vertices keep their
   * bone indices) with no keys. `nested`: each piece is a child of the one before (a chain);
   * otherwise every piece hangs on the bone's parent, placed and turned like the bone. `fibonacci`:
   * the pieces get shorter along the bone (5, 3, 2, 1, 1 ...); otherwise equal lengths.
   * Nested: the bone's child bones move to the last piece, where they stay put (the chain goes on
   * through them); its slots stay on the first piece.
   */
  function splitBone(input, name, opts) {
    const json = prepare(input)
    const o = opts || {}
    const src = requireBone(json, name)
    if (!src.parent) fail('根骨骼不能拆分')
    const count = Math.round(num(o.count, 0))
    if (!(count >= 2 && count <= 100)) fail('拆分数量要在 2 到 100 之间')
    const length = num(src.length, 0)
    if (!(length > 0)) fail('骨骼长度为 0，不能拆分；先设置长度')
    let parts = new Array(count).fill(1)
    if (o.fibonacci) { parts = [1, 1]; while (parts.length < count) parts.push(parts.at(-1) + parts.at(-2)); parts = parts.slice(0, count).reverse() }
    const total = parts.reduce((a, b) => a + b, 0)
    const lengths = parts.map((p) => length * p / total)
    const r3 = (v) => Math.round(v * 1000) / 1000
    const taken = new Set(json.bones.map((b) => b.name))
    const made = []
    // where a point `d` along the bone sits in its parent's space (Spine: bone x axis = rotation + shearX, scaled by scaleX)
    const ang = (num(src.rotation, 0) + num(src.shearX, 0)) * Math.PI / 180, sx = num(src.scaleX, 1)
    src.length = r3(lengths[0])
    const kids = children(json, src.name)
    let prev = src.name, along = lengths[0], lastAt = 0
    for (let i = 1; i < count; i++) {
      const bone = { name: uniqueName(taken, src.name) }
      taken.add(bone.name)
      if (o.nested) {
        bone.parent = prev
        bone.x = r3(lengths[i - 1])
      } else {
        bone.parent = src.parent
        for (const k of ['rotation', 'scaleX', 'scaleY', 'shearX', 'shearY', 'transform']) if (src[k] !== undefined) bone[k] = src[k]
        bone.x = r3(num(src.x, 0) + along * Math.cos(ang) * sx)
        bone.y = r3(num(src.y, 0) + along * Math.sin(ang) * sx)
        for (const k of ['x', 'y']) if (!bone[k]) delete bone[k]
      }
      bone.length = r3(lengths[i])
      if (src.color) bone.color = src.color
      if (src.icon) bone.icon = src.icon
      json.bones.push(bone)
      made.push(bone.name)
      prev = bone.name
      lastAt = along
      along += lengths[i]
    }
    let out = json
    if (o.nested) {
      for (const kid of kids) {
        out = reparentBone(out, kid, prev).json
        const k = requireBone(out, kid)
        k.x = r3(num(k.x, 0) - lastAt)
        if (!k.x) delete k.x
      }
    }
    return { json: tidy(out), bone: name, bones: made }
  }

  /**
   * Copy a bone (optionally with its whole branch, its slots + attachments, the
   * constraints that drive it and every animation key) next to the original.
   */
  function duplicateBone(input, name, opts) {
    const json = prepare(input)
    const o = { children: true, slots: true, constraints: true, animation: true, ...(opts || {}) }
    const src = requireBone(json, name)
    if (!src.parent) fail('根骨骼不能复制')
    const names = o.children ? branch(json, name) : [name]
    const set = new Set(names)

    const takenBones = new Set(json.bones.map((b) => b.name))
    const boneMap = new Map()
    for (const n of names) {
      const copyName = uniqueName(takenBones, n)
      takenBones.add(copyName)
      boneMap.set(n, copyName)
    }
    const indexMap = new Map()
    for (const n of names) {
      const copy = clone(findBone(json, n))
      copy.name = boneMap.get(n)
      if (copy.parent && boneMap.has(copy.parent)) copy.parent = boneMap.get(copy.parent)
      indexMap.set(boneIndex(json, n), json.bones.length)
      json.bones.push(copy)
    }

    // an IK target outside the branch gets its own copy (same parent, its keys
    // too), so the copied limb can be posed on its own; a target above the branch
    // and transform/path targets (usually shared controllers) stay shared
    if (o.constraints) {
      for (const c of json.ik.slice()) {
        const inside = (c.bones || []).filter((b) => set.has(b))
        if (!inside.length || (c.bones.length === 2 && inside.length === 1 && inside[0] === c.bones[0])) continue
        if (boneMap.has(c.target) || isDescendant(json, name, c.target)) continue
        const t = findBone(json, c.target)
        if (!t || !t.parent) continue
        const copy = clone(t)
        copy.name = uniqueName(takenBones, t.name)
        takenBones.add(copy.name)
        boneMap.set(t.name, copy.name)
        indexMap.set(boneIndex(json, t.name), json.bones.length)
        json.bones.push(copy)
      }
    }

    // slots: the ones on the copied bones, plus slots whose mesh weights sit
    // mostly on them (a Photoshop rig hangs every slot on root and binds the
    // image by weights, so copying an arm must bring the arm mesh along). Copies
    // go in one block right above the last original, stacking like the original.
    const slotMap = new Map()
    if (o.slots) {
      const takenSlots = new Set(json.slots.map((s) => s.name))
      const setIdx = new Set(names.map((n) => boneIndex(json, n)))
      const share = (slot) => {
        let inside = 0
        let total = 0
        for (const skin of json.skins) {
          for (const att of Object.values(skin.attachments[slot] || {})) {
            if (!isWeighted(att)) continue
            let i = 0
            const v = att.vertices
            while (i < v.length) {
              const n = v[i++]
              for (let k = 0; k < n; k++, i += 4) {
                total += v[i + 3]
                if (setIdx.has(v[i])) inside += v[i + 3]
              }
            }
          }
        }
        return total ? inside / total : 0
      }
      const originals = json.slots.filter((s) => set.has(s.bone) || share(s.name) >= 0.5)
      if (originals.length) {
        const copies = originals.map((s) => {
          const copy = clone(s)
          copy.name = uniqueName(takenSlots, s.name)
          takenSlots.add(copy.name)
          if (boneMap.has(s.bone)) copy.bone = boneMap.get(s.bone)
          slotMap.set(s.name, copy.name)
          return copy
        })
        const last = json.slots.lastIndexOf(originals[originals.length - 1])
        json.slots.splice(last + 1, 0, ...copies)
        for (const skin of json.skins) {
          for (const [from, to] of slotMap) {
            if (!skin.attachments[from]) continue
            const atts = clone(skin.attachments[from])
            for (const key of Object.keys(atts)) {
              const att = atts[key]
              if (isWeighted(att)) mapWeights(att.vertices, (b) => (indexMap.has(b) ? indexMap.get(b) : b))
              if (att && att.type === 'clipping' && slotMap.has(att.end)) att.end = slotMap.get(att.end)
            }
            skin.attachments[to] = atts
          }
        }
        for (const [from, to] of slotMap) if (emptyPlaceholders(json, from).length) setEmptyPlaceholders(json, to, emptyPlaceholders(json, from).slice())
      }
    }

    // constraints that drive any copied bone come along for the copies; the
    // target follows when it was copied too, otherwise the copy shares it. Each
    // copy is solved right after its original so chains that rely on order (a
    // transform moving an IK target before the IK runs) behave the same.
    const constraintMap = []
    if (o.constraints) {
      const taken = constraintNames(json)
      const all = []
      for (const kind of CONSTRAINT_KINDS) for (const c of json[kind]) all.push({ kind, c })
      all.sort((x, y) => num(x.c.order, 0) - num(y.c.order, 0))
      const sequence = []
      for (const { kind, c } of all) {
        sequence.push(c)
        let bones = (c.bones || []).filter((b) => boneMap.has(b))
        if (!bones.length) continue
        // two-bone IK: copying only the child gives a one-bone IK on the copy;
        // copying only the parent (no children) cannot keep the chain, skip it
        if (kind === 'ik' && bones.length === 1 && c.bones.length === 2 && bones[0] === c.bones[0]) continue
        const copy = clone(c)
        copy.name = uniqueName(taken, c.name)
        taken.add(copy.name)
        copy.bones = bones.map((b) => boneMap.get(b))
        if (kind === 'path') { if (slotMap.has(c.target)) copy.target = slotMap.get(c.target) }
        else if (boneMap.has(c.target)) copy.target = boneMap.get(c.target)
        json[kind].push(copy)
        sequence.push(copy)
        constraintMap.push({ kind, from: c.name, to: copy.name })
      }
      if (constraintMap.length) sequence.forEach((c, i) => { c.order = i })
    }

    // skin-scoped bones / constraints stay in the same skins
    for (const skin of json.skins) {
      if (Array.isArray(skin.bones)) for (const [from, to] of boneMap) if (skin.bones.includes(from)) skin.bones.push(to)
      for (const { kind, from, to } of constraintMap) {
        if (Array.isArray(skin[kind]) && skin[kind].includes(from)) skin[kind].push(to)
      }
    }

    if (o.animation) {
      for (const anim of Object.values(json.animations)) {
        if (anim.bones) for (const [from, to] of boneMap) if (anim.bones[from]) anim.bones[to] = clone(anim.bones[from])
        if (anim.slots) for (const [from, to] of slotMap) if (anim.slots[from]) anim.slots[to] = clone(anim.slots[from])
        if (anim.deform) {
          for (const skinKeys of Object.values(anim.deform)) {
            for (const [from, to] of slotMap) if (skinKeys[from]) skinKeys[to] = clone(skinKeys[from])
          }
        }
        for (const { kind, from, to } of constraintMap) {
          if (anim[kind] && anim[kind][from]) anim[kind][to] = clone(anim[kind][from])
        }
      }
    }

    return {
      json: tidy(json),
      bone: boneMap.get(name),
      bones: [...boneMap.values()],
      slots: [...slotMap.values()],
      constraints: constraintMap.map((c) => c.to),
    }
  }

  function renameBone(input, name, next) {
    const json = prepare(input)
    const to = String(next || '').trim() || fail('名称不能为空')
    const bone = requireBone(json, name)
    if (to === name) return { json: tidy(json) }
    if (findBone(json, to)) fail(`骨骼已存在：${to}`)
    bone.name = to
    for (const b of json.bones) if (b.parent === name) b.parent = to
    for (const s of json.slots) if (s.bone === name) s.bone = to
    for (const kind of CONSTRAINT_KINDS) {
      for (const c of json[kind]) {
        c.bones = (c.bones || []).map((b) => (b === name ? to : b))
        if (kind !== 'path' && c.target === name) c.target = to
      }
    }
    for (const skin of json.skins) if (Array.isArray(skin.bones)) skin.bones = skin.bones.map((b) => (b === name ? to : b))
    for (const anim of Object.values(json.animations)) {
      if (anim.bones && anim.bones[name]) { anim.bones[to] = anim.bones[name]; delete anim.bones[name] }
    }
    return { json: tidy(json), bone: to }
  }

  /**
   * Spine's bone delete on weighted meshes: each vertex drops its influences on the deleted
   * bones and the rest are renormalised (in the setup pose every influence points at the same
   * spot, so the vertex stays put). A vertex left with no bone goes to `fallback` (the nearest
   * kept ancestor) at its setup-pose spot. Deform keys follow the new influence layout.
   * Returns how many attachments changed.
   */
  function dropWeights(json, goneIdx, fallback, matrices) {
    let worlds = null
    const W = (bi) => {
      const b = json.bones[bi]
      if (matrices && b && matrices[b.name]) return matrices[b.name]
      worlds = worlds || setupWorlds(json)
      return (b && worlds.get(b.name)) || { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 }
    }
    const fIdx = boneIndex(json, fallback)
    const F = W(fIdx)
    const det = F.a * F.d - F.b * F.c || 1
    const linLocal = (x, y) => [(F.d * x - F.b * y) / det, (F.a * y - F.c * x) / det]
    const r3 = (v) => Math.round(v * 1000) / 1000
    let changed = 0
    forEachAttachment(json, (att, at) => {
      if (!isWeighted(att)) return
      let hit = false
      for (const b of weightBones(att)) if (goneIdx.has(b)) { hit = true; break }
      if (!hit) return
      changed++
      const v = att.vertices, n = vertexCount(att)
      const out = [], plan = [] // plan[vertex] = list of { from: old influence index } or { move: [{ inf, w }] }
      let i = 0, inf = 0
      for (let k = 0; k < n; k++) {
        const cnt = v[i++]
        const keep = [], drop = []
        for (let j = 0; j < cnt; j++, i += 4, inf++) {
          const e = { inf, bi: v[i], x: v[i + 1], y: v[i + 2], w: num(v[i + 3], 0) }
          ;(goneIdx.has(e.bi) ? drop : keep).push(e)
        }
        const kw = keep.reduce((t, e) => t + e.w, 0)
        if (keep.length && kw > 1e-6) {
          out.push(keep.length)
          for (const e of keep) out.push(e.bi, e.x, e.y, r3(e.w / kw))
          plan.push({ keep: keep.map((e) => e.inf) })
        } else {
          let dw = drop.reduce((t, e) => t + e.w, 0) || 1, px = 0, py = 0
          for (const e of drop) { const p = toWorld(W(e.bi), e.x, e.y); px += p[0] * e.w / dw; py += p[1] * e.w / dw }
          const l = toLocal(F, px, py)
          out.push(1, fIdx, r3(l[0]), r3(l[1]), 1)
          plan.push({ move: drop.map((e) => ({ inf: e.inf, w: e.w / dw, M: W(e.bi) })) })
        }
      }
      const oldLen = inf * 2
      att.vertices = out
      const names = new Set([at.name])
      const map = at.skin.attachments[at.slot] || {}
      for (const [nm, a2] of Object.entries(map)) if (a2 && a2.type === 'linkedmesh' && a2.parent === at.name) names.add(nm)
      for (const anim of Object.values(json.animations)) {
        const bySlot = anim.deform && anim.deform[at.skin.name] && anim.deform[at.skin.name][at.slot]
        if (!bySlot) continue
        for (const nm of names) {
          const list = bySlot[nm]
          if (!Array.isArray(list)) continue
          for (const key of list) {
            const full = new Array(oldLen).fill(0)
            if (Array.isArray(key.vertices)) key.vertices.forEach((x, j) => { full[num(key.offset, 0) + j] = num(x, 0) })
            const nv = []
            for (const p of plan) {
              if (p.keep) for (const q of p.keep) nv.push(full[q * 2], full[q * 2 + 1])
              else {
                let dx = 0, dy = 0
                for (const m of p.move) { const ox = full[m.inf * 2], oy = full[m.inf * 2 + 1]; dx += (m.M.a * ox + m.M.b * oy) * m.w; dy += (m.M.c * ox + m.M.d * oy) * m.w }
                const l = linLocal(dx, dy)
                nv.push(r3(l[0]), r3(l[1]))
              }
            }
            const first = nv.findIndex((x) => Math.abs(x) > 1e-4)
            delete key.offset
            delete key.vertices
            if (first >= 0) {
              let last = nv.length - 1
              while (last > first && Math.abs(nv[last]) <= 1e-4) last--
              if (first) key.offset = first
              key.vertices = nv.slice(first, last + 1)
            }
          }
        }
      }
    })
    return changed
  }

  /**
   * Delete a bone with its branch, the slots on it and every constraint touching it. Meshes
   * weighted to the deleted bones keep their shape (see `dropWeights`); `matrices` are the
   * setup world matrices from the runtime (optional, computed from the bones otherwise).
   */
  function deleteBone(input, name, matrices) {
    const json = prepare(input)
    const bone = requireBone(json, name)
    if (!bone.parent) fail('根骨骼不能删除')
    const gone = new Set(branch(json, name))
    const goneSlots = new Set(json.slots.filter((s) => gone.has(s.bone)).map((s) => s.name))
    const goneIdx = new Set([...gone].map((n) => boneIndex(json, n)))

    const reweighted = dropWeights(json, goneIdx, bone.parent, matrices)

    const remap = new Map()
    let n = 0
    json.bones.forEach((b, i) => { if (!gone.has(b.name)) remap.set(i, n++) })
    json.bones = json.bones.filter((b) => !gone.has(b.name))
    json.slots = json.slots.filter((s) => !goneSlots.has(s.name))

    const goneConstraints = []
    for (const kind of CONSTRAINT_KINDS) {
      json[kind] = json[kind].filter((c) => {
        const hit = (c.bones || []).some((b) => gone.has(b))
          || (kind === 'path' ? goneSlots.has(c.target) : gone.has(c.target))
        if (hit) goneConstraints.push({ kind, name: c.name })
        return !hit
      })
    }
    for (const skin of json.skins) {
      for (const s of goneSlots) delete skin.attachments[s]
      if (Array.isArray(skin.bones)) skin.bones = skin.bones.filter((b) => !gone.has(b))
      for (const { kind, name: c } of goneConstraints) if (Array.isArray(skin[kind])) skin[kind] = skin[kind].filter((x) => x !== c)
    }
    forEachAttachment(json, (att) => {
      if (isWeighted(att)) mapWeights(att.vertices, (b) => remap.get(b))
      if (att && att.type === 'clipping' && goneSlots.has(att.end)) delete att.end
    })
    for (const anim of Object.values(json.animations)) {
      if (anim.bones) for (const b of gone) delete anim.bones[b]
      if (anim.slots) for (const s of goneSlots) delete anim.slots[s]
      if (anim.deform) for (const skinKeys of Object.values(anim.deform)) for (const s of goneSlots) delete skinKeys[s]
      for (const { kind, name: c } of goneConstraints) if (anim[kind]) delete anim[kind][c]
      if (Array.isArray(anim.drawOrder)) {
        for (const key of anim.drawOrder) if (key.offsets) key.offsets = key.offsets.filter((o) => !goneSlots.has(o.slot))
      }
    }
    return { json: tidy(json), bones: [...gone], slots: [...goneSlots], constraints: goneConstraints.map((c) => c.name), reweighted }
  }

  /** Local transform (normal inheritance) that gives world matrix `W` under parent world matrix `P`. */
  function localFromWorld(W, P) {
    const det = P.a * P.d - P.b * P.c
    if (!det) fail('父骨骼缩放为 0')
    const la = (P.d * W.a - P.b * W.c) / det
    const lb = (P.d * W.b - P.b * W.d) / det
    const lc = (P.a * W.c - P.c * W.a) / det
    const ld = (P.a * W.d - P.c * W.b) / det
    const [x, y] = toLocal(P, W.worldX, W.worldY)
    const deg = 180 / Math.PI
    const rotation = Math.atan2(lc, la) * deg
    let scaleY = Math.hypot(lb, ld)
    let shearY = Math.atan2(ld, lb) * deg - rotation - 90
    if (la * ld - lb * lc < 0) { scaleY = -scaleY; shearY -= 180 }
    shearY = ((shearY % 360) + 540) % 360 - 180
    return { x, y, rotation, scaleX: Math.hypot(la, lc), scaleY, shearX: 0, shearY: Math.abs(shearY) < 1e-3 ? 0 : shearY }
  }

  /** World matrix of local `props` under parent world matrix `P` (normal inheritance, Spine 3.8). */
  function worldFromLocal(P, props) {
    const r = Math.PI / 180
    const rot = num(props.rotation, 0), sx = num(props.scaleX, 1), sy = num(props.scaleY, 1)
    const la = Math.cos((rot + num(props.shearX, 0)) * r) * sx
    const lb = Math.cos((rot + 90 + num(props.shearY, 0)) * r) * sy
    const lc = Math.sin((rot + num(props.shearX, 0)) * r) * sx
    const ld = Math.sin((rot + 90 + num(props.shearY, 0)) * r) * sy
    const [wx, wy] = toWorld(P, num(props.x, 0), num(props.y, 0))
    return { a: P.a * la + P.b * lc, b: P.a * lb + P.b * ld, c: P.c * la + P.d * lc, d: P.c * lb + P.d * ld, worldX: wx, worldY: wy }
  }

  function writeLocal(bone, props) {
    for (const k of BONE_PROPS) {
      if (props[k] === undefined) continue
      const def = k.startsWith('scale') ? 1 : 0
      const v = Math.round(props[k] * 1000) / 1000
      if (Math.abs(v - def) < 1e-3) delete bone[k]
      else bone[k] = k === 'x' || k === 'y' || k === 'rotation' ? round(v) : v
    }
  }

  /**
   * Spine's bone compensation: give each named bone the local transform that
   * keeps world matrix `worlds[name]` under the (new) parent matrix
   * `parents[name]`. Used after a parent moved so its children stay put.
   */
  function keepWorld(input, worlds, parents) {
    const json = prepare(input)
    for (const name of Object.keys(worlds)) {
      const bone = requireBone(json, name)
      if (!parents[name]) continue
      const keepLength = bone.length
      writeLocal(bone, localFromWorld(worlds[name], parents[name]))
      if (keepLength !== undefined) bone.length = keepLength
    }
    return { json: tidy(json) }
  }

  /**
   * Spine "Set Parent": hang a bone (with its branch) under another bone and keep
   * its setup-pose world transform. `matrices` holds the setup world matrix of
   * the bone and the new parent. A parent that sits later in the bone list moves
   * the branch after it, so weighted vertices are remapped.
   */
  function reparentBone(input, name, parent, matrices) {
    const json = prepare(input)
    const bone = requireBone(json, name)
    requireBone(json, parent)
    if (!bone.parent) fail('根骨骼不能换父级')
    if (parent === bone.parent) return { json: tidy(json) }
    const moving = branch(json, name)
    if (moving.includes(parent)) fail('不能挂到自己的子骨骼下')
    const W = matrices && matrices[name]
    const P = matrices && matrices[parent]
    if (W && P) writeLocal(bone, localFromWorld(W, P))
    bone.parent = parent
    const pIdx = boneIndex(json, parent)
    const bIdx = boneIndex(json, name)
    if (pIdx > bIdx) {
      const set = new Set(moving)
      const old = json.bones.slice()
      const rest = old.filter((b) => !set.has(b.name))
      const at = rest.findIndex((b) => b.name === parent)
      const next = [...rest.slice(0, at + 1), ...old.filter((b) => set.has(b.name)), ...rest.slice(at + 1)]
      const remap = new Map(old.map((b, i) => [i, next.indexOf(b)]))
      json.bones = next
      forEachAttachment(json, (att) => { if (isWeighted(att)) mapWeights(att.vertices, (b) => remap.get(b)) })
    }
    return { json: tidy(json) }
  }

  // ---------------------------------------------------------------- slots

  /** New point bone at the image centre, in the slot parent's local space.
   * Append it to keep weighted indices stable; rebase the complete slot across
   * skins so the picture stays put. Existing mesh weights remain untouched.
   */
  function addBoneForSlot(input, slotName, center, matrices) {
    const slot = requireSlot(input, slotName)
    const parent = matrices && matrices[slot.bone]
    if (!parent || Math.abs(parent.a * parent.d - parent.b * parent.c) < 1e-12) fail('父骨骼缩放为 0，无法保持图片位置')
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) fail('当前插槽没有可用的图片中心')
    const name = uniqueName(new Set(input.bones.map((b) => b.name)), slotName, true)
    const added = addBone(input, { name, parent: slot.bone, x: center.x, y: center.y })
    const bone = requireBone(added.json, name)
    const world = worldFromLocal(parent, bone)
    const result = setSlotProps(added.json, slotName, { bone: name }, { ...matrices, [name]: world })
    return { ...result, bone: name, slot: slotName }
  }

  /** Spine "New Slot": an empty slot on a bone, drawn on top of everything. */
  function addSlot(input, bone, name) {
    const json = prepare(input)
    requireBone(json, bone)
    const taken = new Set(json.slots.map((s) => s.name))
    const n = String(name || '').trim() ? String(name).trim() : uniqueName(taken, `${bone}_slot`, true)
    if (taken.has(n)) fail(`插槽已存在：${n}`)
    json.slots.push({ name: n, bone })
    return { json: tidy(json), slot: n }
  }

  // ---------------------------------------------------------------- 剪裁 (Spine's clipping)
  //
  // A clipping attachment is a polygon in its slot (unweighted vertices in the slot bone's space,
  // or weighted ones). It clips every slot drawn after its own slot up to and including `end`
  // (no end = to the top of the draw order); where it sits is its slot's place in the draw order.

  const CLIP_COLOR = 'ce3a3aff'

  /** A new clipping in `slot` (default skin), shown by the slot like any new attachment in Spine. */
  function createClipping(input, slot, opts) { return createPolygon(input, slot, opts, 'clipping') }
  function createBoundingBox(input, slot, opts) { return createPolygon(input, slot, opts, 'boundingbox') }
  function createPolygon(input, slot, opts, type) {
    const json = prepare(input)
    const s = requireSlot(json, slot)
    const o = opts || {}
    const skin = requireSkin(json, 'default')
    const taken = new Set()
    for (const sk of json.skins) for (const k of Object.keys(sk.attachments[slot] || {})) taken.add(k)
    const n = uniqueName(taken, String(o.name || type).trim() || type, true)
    const att = { type, vertexCount: 0, vertices: [] }
    if (type === 'boundingbox') att.color = '78cc38ff'
    if (Array.isArray(o.vertices) && o.vertices.length >= 6) { att.vertexCount = o.vertices.length / 2; att.vertices = o.vertices.map((x) => Math.round(x * 1000) / 1000) }
    if (type === 'clipping' && o.end) { requireSlot(json, o.end); att.end = o.end }
    skin.attachments[slot] = skin.attachments[slot] || {}
    skin.attachments[slot][n] = att
    s.attachment = n
    return { json: tidy(json), attachment: n }
  }

  // ---------------------------------------------------------------- 路径 (Spine's path attachment)
  //
  // A path is a chain of cubic Bezier curves. Its vertices come in threes per point: the point's
  // in-handle, the point, its out-handle (x, y each, in the slot bone's space, or weighted).
  // An open path ignores the first in-handle and the last out-handle. `lengths` = each curve's
  // cumulative length (the runtime uses them when 恒定速度 is off), from the setup pose.

  function bezierLength(x1, y1, cx1, cy1, cx2, cy2, x2, y2) {
    let len = 0, px = x1, py = y1
    const N = 32
    for (let i = 1; i <= N; i++) {
      const t = i / N, u = 1 - t
      const x = u * u * u * x1 + 3 * u * u * t * cx1 + 3 * u * t * t * cx2 + t * t * t * x2
      const y = u * u * u * y1 + 3 * u * u * t * cy1 + 3 * u * t * t * cy2 + t * t * t * y2
      len += Math.hypot(x - px, y - py)
      px = x; py = y
    }
    return len
  }

  /** Cumulative curve lengths of a path from its points (flat x, y; three vertices per point). */
  function pathLengths(flat, closed) {
    const n = Math.floor(flat.length / 6)
    const P = (i, k) => [flat[(i * 3 + k) * 2], flat[(i * 3 + k) * 2 + 1]]
    const out = []
    let total = 0
    for (let i = 0; i < n; i++) {
      if (i + 1 >= n && !closed) { out.push(Math.round(total * 1000) / 1000); continue }
      const j = (i + 1) % n
      const a = P(i, 1), c1 = P(i, 2), c2 = P(j, 0), b = P(j, 1)
      total += bezierLength(a[0], a[1], c1[0], c1[1], c2[0], c2[1], b[0], b[1])
      out.push(Math.round(total * 1000) / 1000)
    }
    return out
  }

  /** A path's vertices in the world at setup (`mats`: bone name → setup world matrix), else in its bone's space. */
  function pathSetupWorld(json, slotName, att, mats) {
    const v = att.vertices || []
    const s = findSlot(json, slotName)
    if (!isWeighted(att)) {
      const m = mats && s && mats[s.bone]
      const out = []
      for (let i = 0; i + 1 < v.length; i += 2) { const w = m ? toWorld(m, v[i], v[i + 1]) : [v[i], v[i + 1]]; out.push(w[0], w[1]) }
      return out
    }
    const out = []
    for (let i = 0; i < v.length;) {
      const n = v[i++]
      let x = 0, y = 0
      for (let k = 0; k < n; k++, i += 4) {
        const b = json.bones[v[i]]
        const m = mats && b && mats[b.name]
        const w = m ? toWorld(m, v[i + 1], v[i + 2]) : [v[i + 1], v[i + 2]]
        x += w[0] * v[i + 3]; y += w[1] * v[i + 3]
      }
      out.push(x, y)
    }
    return out
  }

  function refreshPathLengths(json, slotName, att, mats) {
    att.lengths = pathLengths(pathSetupWorld(json, slotName, att, mats), !!att.closed)
  }

  /** A new, empty path in `slot` (default skin), shown by the slot; its points are clicked in after. */
  function createPath(input, slot, opts) {
    const json = prepare(input)
    const s = requireSlot(json, slot)
    const o = opts || {}
    const skin = requireSkin(json, 'default')
    const taken = new Set()
    for (const sk of json.skins) for (const k of Object.keys(sk.attachments[slot] || {})) taken.add(k)
    const n = uniqueName(taken, String(o.name || 'path').trim() || 'path', true)
    const att = { type: 'path', vertexCount: 0, vertices: [], lengths: [] }
    skin.attachments[slot] = skin.attachments[slot] || {}
    skin.attachments[slot][n] = att
    s.attachment = n
    return { json: tidy(json), attachment: n }
  }

  /**
   * A path's points (`vertices`: flat x, y in the slot bone's space, three per point; a new count
   * drops its deform keys and turns a weighted path into an unweighted one), 闭合 (`closed`),
   * 恒定速度 (`constantSpeed`) and colour. `mats` (setup world matrices) make `lengths` exact.
   */
  function setPath(input, skinName, slot, name, props, mats) {
    const json = prepare(input)
    const skin = requireSkin(json, skinName)
    const att = (skin.attachments[slot] || {})[name]
    if (!att || att.type !== 'path') fail(`不是路径：${name}`)
    const p = props || {}
    let reshape = false
    if (p.vertices !== undefined) {
      const v = Array.from(p.vertices, (x) => Math.round(Number(x) * 1000) / 1000)
      if (v.length % 6 || v.some((x) => !Number.isFinite(x))) fail('路径顶点不对')
      const same = !isWeighted(att) && (Number(att.vertexCount) || 0) * 2 === v.length
      att.vertexCount = v.length / 2
      att.vertices = v
      reshape = true
      if (!same) {
        for (const a of Object.values(json.animations)) {
          const d = a.deform && a.deform[skinName] && a.deform[skinName][slot]
          if (d && d[name]) delete d[name]
        }
      }
    }
    if (p.closed !== undefined) { if (p.closed) att.closed = true; else delete att.closed; reshape = true }
    if (p.constantSpeed !== undefined) { if (p.constantSpeed === false) att.constantSpeed = false; else delete att.constantSpeed }
    if (p.color !== undefined) {
      const c = String(p.color || '').toLowerCase()
      if (c && c !== 'ffffffff') att.color = c
      else delete att.color
    }
    if (reshape) refreshPathLengths(json, slot, att, mats)
    return { json: tidy(json) }
  }

  /**
   * A clipping's polygon (`vertices`: flat x, y in the slot bone's space; a new count drops its
   * deform keys), its 结束插槽 (`end`, '' = to the top) and its colour.
   */
  function setClipping(input, skinName, slot, name, props) { return setPolygon(input, skinName, slot, name, props, 'clipping') }
  function setBoundingBox(input, skinName, slot, name, props) { return setPolygon(input, skinName, slot, name, props, 'boundingbox') }
  function setPolygon(input, skinName, slot, name, props, type) {
    const json = prepare(input)
    const skin = requireSkin(json, skinName)
    const att = (skin.attachments[slot] || {})[name]
    const word = type === 'boundingbox' ? '边界框' : '剪裁'
    if (!att || att.type !== type) fail(`不是${word}：${name}`)
    const p = props || {}
    if (p.vertices !== undefined) {
      const v = Array.from(p.vertices, (x) => Math.round(Number(x) * 1000) / 1000)
      if (v.length % 2 || v.some((x) => !Number.isFinite(x))) fail(`${word}顶点不对`)
      const same = att.vertices && att.vertices.length === v.length && (Number(att.vertexCount) || 0) * 2 === v.length
      att.vertexCount = v.length / 2
      att.vertices = v
      if (!same) {
        for (const a of Object.values(json.animations)) {
          const d = a.deform && a.deform[skinName] && a.deform[skinName][slot]
          if (d && d[name]) delete d[name]
        }
      }
    }
    if (type === 'clipping' && p.end !== undefined) {
      if (p.end) { requireSlot(json, p.end); att.end = p.end } else delete att.end
    }
    if (p.color !== undefined) {
      const c = String(p.color || '').toLowerCase()
      if (c && (type === 'boundingbox' || c !== CLIP_COLOR)) att.color = c
      else delete att.color
    }
    return { json: tidy(json) }
  }

  /** Copy a slot (attachments in every skin, keys) directly above the original. */
  function duplicateSlot(input, name, opts) {
    const json = prepare(input)
    const o = { animation: true, ...(opts || {}) }
    const src = requireSlot(json, name)
    const copy = clone(src)
    copy.name = uniqueName(new Set(json.slots.map((s) => s.name)), name)
    json.slots.splice(json.slots.indexOf(src) + 1, 0, copy)
    for (const skin of json.skins) {
      if (skin.attachments[name]) skin.attachments[copy.name] = clone(skin.attachments[name])
    }
    if (emptyPlaceholders(json, name).length) setEmptyPlaceholders(json, copy.name, emptyPlaceholders(json, name).slice())
    if (o.animation) {
      for (const anim of Object.values(json.animations)) {
        if (anim.slots && anim.slots[name]) anim.slots[copy.name] = clone(anim.slots[name])
        if (anim.deform) for (const skinKeys of Object.values(anim.deform)) if (skinKeys[name]) skinKeys[copy.name] = clone(skinKeys[name])
      }
    }
    return { json: tidy(json), slot: copy.name }
  }

  function renameSlot(input, name, next) {
    const json = prepare(input)
    const to = String(next || '').trim() || fail('名称不能为空')
    const slot = requireSlot(json, name)
    if (to === name) return { json: tidy(json) }
    if (findSlot(json, to)) fail(`插槽已存在：${to}`)
    slot.name = to
    for (const skin of json.skins) {
      if (skin.attachments[name]) { skin.attachments[to] = skin.attachments[name]; delete skin.attachments[name] }
    }
    forEachAttachment(json, (att) => { if (att && att.type === 'clipping' && att.end === name) att.end = to })
    if (emptyPlaceholders(json, name).length) { setEmptyPlaceholders(json, to, emptyPlaceholders(json, name)); delete json[EMPTY_PLACEHOLDERS][name] }
    for (const c of json.path) if (c.target === name) c.target = to
    for (const anim of Object.values(json.animations)) {
      if (anim.slots && anim.slots[name]) { anim.slots[to] = anim.slots[name]; delete anim.slots[name] }
      if (anim.deform) {
        for (const skinKeys of Object.values(anim.deform)) {
          if (skinKeys[name]) { skinKeys[to] = skinKeys[name]; delete skinKeys[name] }
        }
      }
      if (Array.isArray(anim.drawOrder)) {
        for (const key of anim.drawOrder) for (const off of key.offsets || []) if (off.slot === name) off.slot = to
      }
    }
    return { json: tidy(json), slot: to }
  }

  function deleteSlot(input, name) {
    const json = prepare(input)
    requireSlot(json, name)
    if (json.path.some((c) => c.target === name)) fail('有路径约束用着这个插槽')
    json.slots = json.slots.filter((s) => s.name !== name)
    for (const skin of json.skins) delete skin.attachments[name]
    if (json[EMPTY_PLACEHOLDERS]) delete json[EMPTY_PLACEHOLDERS][name]
    forEachAttachment(json, (att) => { if (att && att.type === 'clipping' && att.end === name) delete att.end })
    for (const anim of Object.values(json.animations)) {
      if (anim.slots) delete anim.slots[name]
      if (anim.deform) for (const skinKeys of Object.values(anim.deform)) delete skinKeys[name]
      if (Array.isArray(anim.drawOrder)) {
        for (const key of anim.drawOrder) if (key.offsets) key.offsets = key.offsets.filter((o) => o.slot !== name)
      }
    }
    return { json: tidy(json) }
  }

  const HEX = /^[0-9a-fA-F]{8}$/

  /**
   * Setup-pose slot settings. `bone` re-hangs the slot; pass `matrices`
   * ({ boneName: {a,b,c,d,worldX,worldY} }) so unweighted attachments stay put.
   */
  function setSlotProps(input, name, props, matrices) {
    const json = prepare(input)
    const slot = requireSlot(json, name)
    if (props.attachment !== undefined) {
      if (props.attachment) slot.attachment = String(props.attachment)
      else delete slot.attachment
    }
    if (props.color !== undefined) {
      const c = String(props.color || '').replace('#', '')
      if (!c || c.toLowerCase() === 'ffffffff') delete slot.color
      else if (HEX.test(c)) slot.color = c.toLowerCase()
      else fail('颜色格式应为 RRGGBBAA')
    }
    if (props.dark !== undefined) {
      const c = String(props.dark || '').replace('#', '')
      if (!c) {
        delete slot.dark
        // 双色 keys need the slot's 填入黑色 (the runtime has no dark colour to write into): they go back to colour keys
        for (const an of Object.values(json.animations || {})) {
          const tl = an.slots && an.slots[name]
          if (tl && Array.isArray(tl.twoColor)) {
            const list = Array.isArray(tl.color) ? tl.color : []
            for (const k of tl.twoColor) {
              const { light, dark, ...rest } = k
              const i = list.findIndex((x) => Math.abs(num(x.time, 0) - num(k.time, 0)) < 1e-4)
              const key = { ...rest, color: String(light || 'ffffffff').toLowerCase() }
              if (i >= 0) list[i] = key; else list.push(key)
            }
            list.sort((x, y) => num(x.time, 0) - num(y.time, 0))
            tl.color = list
            delete tl.twoColor
          }
        }
      } else if (/^[0-9a-fA-F]{6}$/.test(c)) slot.dark = c.toLowerCase()
      else fail('暗色格式应为 RRGGBB')
    }
    if (props.blend !== undefined) {
      if (!props.blend || props.blend === 'normal') delete slot.blend
      else if (['additive', 'multiply', 'screen'].includes(props.blend)) slot.blend = props.blend
      else fail(`未知混合模式：${props.blend}`)
    }
    if (props.bone !== undefined && props.bone !== slot.bone) {
      requireBone(json, props.bone)
      const from = matrices && matrices[slot.bone]
      const to = matrices && matrices[props.bone]
      for (const skin of json.skins) {
        const map = skin.attachments[name] || {}
        for (const key of Object.keys(map)) rebaseAttachment(map[key], from, to)
      }
      slot.bone = props.bone
    }
    return { json: tidy(json) }
  }

  /** Move a slot in the setup draw order: `to` is the new index (0 = drawn first / bottom). */
  function moveSlot(input, name, to) {
    const json = prepare(input)
    const slot = requireSlot(json, name)
    const from = json.slots.indexOf(slot)
    const target = Math.max(0, Math.min(json.slots.length - 1, Math.round(num(to, from))))
    const order = json.slots.map((x) => x.name)
    order.splice(from, 1)
    order.splice(target, 0, name)
    return { ...reorderSlots(json, order), index: target }
  }

  // ---------------------------------------------------------------- draw order
  //
  // Spine 3.8 keeps a draw-order key as offsets from the setup order:
  // { time, offsets: [{ slot, offset }] } in setup order; no offsets = the setup order.

  /** A key's offsets → the full order (slot names, bottom first), as the 3.8 reader builds it. */
  function decodeDrawOrder(setup, offsets) {
    const n = setup.length
    const order = new Array(n).fill(-1)
    const unchanged = []
    let orig = 0
    for (const o of offsets || []) {
      const idx = setup.indexOf(o.slot)
      if (idx < 0) continue
      while (orig !== idx) unchanged.push(orig++)
      order[orig + num(o.offset, 0)] = orig++
    }
    while (orig < n) unchanged.push(orig++)
    for (let i = n - 1; i >= 0; i--) if (order[i] === -1) order[i] = unchanged.pop()
    return order.map((i) => setup[i])
  }

  /** A full order → the offsets of the slots that moved (all of them if that is what it takes). */
  function encodeDrawOrder(setup, order) {
    const moved = setup.map((name, i) => ({ slot: name, offset: order.indexOf(name) - i })).filter((o) => o.offset)
    const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
    if (same(decodeDrawOrder(setup, moved), order)) return moved
    return setup.map((name, i) => ({ slot: name, offset: order.indexOf(name) - i }))
  }

  /** Whether the 3.8 reader builds a full order from these offsets (it crashes or leaves holes otherwise). */
  function drawOrderValid(setup, offsets) {
    const taken = new Set()
    let last = -1
    for (const o of offsets || []) {
      const idx = setup.indexOf(o && o.slot)
      const at = idx + Number(o && o.offset)
      if (idx <= last || !Number.isInteger(at) || at < 0 || at >= setup.length || taken.has(at)) return false
      last = idx; taken.add(at)
    }
    return true
  }

  /** decodeDrawOrder that always gives a full order: an offset that cannot be honoured leaves its slot in setup order. */
  function safeDrawOrder(setup, offsets) {
    const n = setup.length
    const order = new Array(n).fill(-1)
    const placed = new Set()
    for (const o of offsets || []) {
      const idx = setup.indexOf(o && o.slot)
      const at = idx + Number(o && o.offset)
      if (idx < 0 || placed.has(idx) || !Number.isInteger(at) || at < 0 || at >= n || order[at] !== -1) continue
      order[at] = idx; placed.add(idx)
    }
    let free = 0
    for (let i = 0; i < n; i++) {
      if (placed.has(i)) continue
      while (order[free] !== -1) free++
      order[free] = i
    }
    return order.map((i) => setup[i])
  }

  /**
   * Draw-order keys are offsets from the setup order, so a slot added or deleted anywhere shifts
   * what every key means - or leaves offsets the runtime cannot read: two slots on one place, and
   * playing that key stopped the whole stage (user 2026-11-23, blue.foart 的 skill). `after` comes
   * back with every key showing the order it showed in `before` (new slots sit above their setup
   * neighbour) and unreadable keys repaired; the same object when nothing had to change.
   */
  function keepDrawOrder(before, after) {
    if (!after || !Array.isArray(after.slots) || !after.animations || typeof after.animations !== 'object') return after
    const cur = after.slots.map((s) => s.name)
    const old = before && Array.isArray(before.slots) ? before.slots.map((s) => s.name) : cur
    // same count = reordered or renamed: those rewrite their keys themselves
    const rebase = old.length !== cur.length
    // the order a key showed on the setup it was made on, with the slots added since above their setup neighbour
    const carry = (from, offsets) => {
      const full = safeDrawOrder(from, offsets).filter((n) => cur.includes(n))
      cur.forEach((n, i) => {
        if (from.includes(n)) return
        let j = i - 1
        while (j >= 0 && !full.includes(cur[j])) j--
        full.splice(j >= 0 ? full.indexOf(cur[j]) + 1 : 0, 0, n)
      })
      return encodeDrawOrder(cur, full)
    }
    // An unreadable key was made before some slots were added: the fewest slots (never ones the key
    // names) whose absence makes it readable again are the ones added since.
    const madeOn = (offsets) => {
      const named = new Set(offsets.map((o) => o && o.slot))
      const free = cur.filter((n) => !named.has(n))
      let tries = 0
      const pick = (start, left, gone) => {
        if (!left) { tries++; const from = cur.filter((n) => !gone.has(n)); return drawOrderValid(from, offsets) ? from : null }
        for (let i = start; i <= free.length - left && tries < 20000; i++) {
          gone.add(free[i])
          const hit = pick(i + 1, left - 1, gone)
          gone.delete(free[i])
          if (hit) return hit
        }
        return null
      }
      for (let size = 1; size <= Math.min(free.length, 6) && tries < 20000; size++) { const hit = pick(0, size, new Set()); if (hit) return hit }
      return cur
    }
    const fix = (k) => {
      if (!k || !Array.isArray(k.offsets)) return null
      if (!rebase) return drawOrderValid(cur, k.offsets) ? null : carry(madeOn(k.offsets), k.offsets)
      const off = carry(old, k.offsets)
      return JSON.stringify(off) === JSON.stringify(k.offsets) ? null : off
    }
    let out = after
    for (const [name, a] of Object.entries(after.animations)) {
      if (!a || !Array.isArray(a.drawOrder)) continue
      a.drawOrder.forEach((k, i) => {
        const off = fix(k)
        if (!off) return
        if (out === after) out = { ...after, animations: { ...after.animations } }
        if (out.animations[name] === a) out.animations[name] = { ...a, drawOrder: a.drawOrder.slice() }
        const nk = { ...k }
        if (off.length) nk.offsets = off
        else delete nk.offsets
        out.animations[name].drawOrder[i] = nk
      })
    }
    return out
  }

  /**
   * The setup draw order as `order` (slot names, bottom first). Draw-order keys are offsets
   * from the setup order, so every key is rewritten to keep showing the same order.
   */
  function reorderSlots(input, order) {
    const json = prepare(input)
    const before = json.slots.map((x) => x.name)
    if (order.length !== before.length || order.some((n) => !before.includes(n))) fail('绘制顺序要包含全部插槽')
    for (const a of Object.values(json.animations)) {
      if (!Array.isArray(a.drawOrder)) continue
      for (const k of a.drawOrder) {
        const full = decodeDrawOrder(before, k.offsets)
        const off = encodeDrawOrder(order, full)
        if (off.length) k.offsets = off
        else delete k.offsets
      }
    }
    json.slots = order.map((n) => json.slots.find((x) => x.name === n))
    return { json: tidy(json) }
  }

  /** Spine's draw-order key: the slots drawn in `order` (bottom first) from `time` on. */
  function keyDrawOrder(input, anim, time, order) {
    const json = prepare(input)
    const a = animationOf(json, anim)
    const setup = json.slots.map((x) => x.name)
    if (order.length !== setup.length || order.some((n) => !setup.includes(n))) fail('绘制顺序要包含全部插槽')
    const off = encodeDrawOrder(setup, order)
    a.drawOrder = Array.isArray(a.drawOrder) ? a.drawOrder : []
    upsertKey(a.drawOrder, time, off.length ? { offsets: off } : {})
    const i = a.drawOrder.findIndex((k) => sameTime(k.time, keyTime(time)))
    if (i >= 0 && !off.length) delete a.drawOrder[i].offsets
    return { json: tidy(json) }
  }

  /**
   * Spine's image compensation: a bone moved from world matrix `from` to `to`;
   * the unweighted attachments of the named slots are moved back so they stay
   * where they were on screen.
   */
  function compensateImages(input, slots, from, to) {
    const json = prepare(input)
    for (const skin of json.skins) {
      for (const slot of slots) {
        for (const att of Object.values(skin.attachments[slot] || {})) rebaseAttachment(att, from, to)
      }
    }
    return { json: tidy(json) }
  }

  // ---------------------------------------------------------------- attachments

  function attachmentsOf(json, skin, slot) {
    const s = requireSkin(json, skin)
    return s.attachments[slot] || null
  }

  /** Add a region attachment (an image the atlas holds as `path`) to a slot in a skin. */
  function addRegionAttachment(input, skin, slot, opts) {
    const json = prepare(input)
    const s = requireSkin(json, skin)
    const sl = requireSlot(json, slot)
    const o = opts || {}
    const taken = new Set()
    for (const sk of json.skins) for (const k of Object.keys(sk.attachments[slot] || {})) taken.add(k)
    const name = uniqueName(taken, String(o.name || o.path || '').trim() || fail('需要图片名'), true)
    const att = { width: Math.round(num(o.width, 1)), height: Math.round(num(o.height, 1)) }
    if (o.path && o.path !== name) att.path = o.path
    if (num(o.x, 0)) att.x = round(num(o.x, 0))
    if (num(o.y, 0)) att.y = round(num(o.y, 0))
    if (num(o.rotation, 0)) att.rotation = round(num(o.rotation, 0))
    s.attachments[slot] = s.attachments[slot] || {}
    s.attachments[slot][name] = att
    if (o.show !== false) sl.attachment = name
    return { json: tidy(json), attachment: name }
  }

  const ATT_PROPS = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'width', 'height']

  function setAttachmentProps(input, skin, slot, name, props) {
    const json = prepare(input)
    const map = attachmentsOf(json, skin, slot) || fail('这个皮肤里没有该插槽的附件')
    const att = map[name] || fail(`找不到附件：${name}`)
    for (const k of ATT_PROPS) {
      if (props[k] === undefined) continue
      const v = num(props[k], NaN)
      if (!Number.isFinite(v)) fail(`${k} 不是数字`)
      att[k] = round(v * 1000) / 1000
    }
    if (props.path !== undefined) {
      if (props.path && props.path !== name) att.path = props.path
      else delete att.path
    }
    return { json: tidy(json) }
  }

  /**
   * Rename an attachment key in every skin (the key is the placeholder the slot
   * and the attachment keys refer to). The image stays: `path` keeps the old name.
   */
  function renameAttachment(input, slot, name, next) {
    const json = prepare(input)
    const to = String(next || '').trim() || fail('名称不能为空')
    if (to === name) return { json: tidy(json) }
    let found = false
    for (const skin of json.skins) {
      const map = skin.attachments[slot]
      if (!map || !map[name]) continue
      if (map[to]) fail(`皮肤「${skin.name}」里已有附件：${to}`)
      const att = map[name]
      const type = att.type || 'region'
      if ((type === 'region' || type === 'mesh' || type === 'linkedmesh') && !att.path) att.path = name
      map[to] = att
      delete map[name]
      found = true
    }
    const empties = emptyPlaceholders(json, slot)
    if (empties.includes(name)) {
      if (empties.includes(to)) fail(`占位符已存在：${to}`)
      setEmptyPlaceholders(json, slot, empties.map((n) => (n === name ? to : n)))
      found = true
    }
    if (!found) fail(`找不到附件：${name}`)
    forEachAttachment(json, (att, at) => {
      if (at.slot === slot && att && att.type === 'linkedmesh' && att.parent === name) att.parent = to
    })
    const s = findSlot(json, slot)
    if (s && s.attachment === name) s.attachment = to
    if (Array.isArray(json[NO_EXPORT])) for (const e of json[NO_EXPORT]) if (e[1] === slot && e[2] === name) e[2] = to
    if (Array.isArray(json[MESH_LINKS])) for (const l of json[MESH_LINKS]) for (const e of l) if (Array.isArray(e) && e[1] === slot && e[2] === name) e[2] = to
    for (const anim of Object.values(json.animations)) {
      const keys = anim.slots && anim.slots[slot] && anim.slots[slot].attachment
      if (Array.isArray(keys)) for (const k of keys) if (k.name === name) k.name = to
      if (anim.deform) {
        for (const skinKeys of Object.values(anim.deform)) {
          if (skinKeys[slot] && skinKeys[slot][name]) { skinKeys[slot][to] = skinKeys[slot][name]; delete skinKeys[slot][name] }
        }
      }
    }
    return { json: tidy(json), attachment: to }
  }

  /**
   * Drop animation keys that point at attachments no longer in the project: attachment keys
   * naming something no skin (or empty placeholder) of that slot holds, and deform keys of an
   * attachment the skin no longer has. The previous image then holds until the next key.
   * Works in place; `slots` limits it to those slot names.
   */
  function pruneDeadKeys(json, slots) {
    const only = slots ? new Set(slots) : null
    const live = (slot, name) => emptyPlaceholders(json, slot).includes(name)
      || json.skins.some((sk) => sk && sk.attachments && sk.attachments[slot] && sk.attachments[slot][name])
    let removed = 0
    for (const anim of Object.values(json.animations || {})) {
      for (const [slot, tl] of Object.entries(anim.slots || {})) {
        if (only && !only.has(slot)) continue
        if (!tl || !Array.isArray(tl.attachment)) continue
        const keep = tl.attachment.filter((k) => !k || k.name == null || live(slot, k.name))
        if (keep.length === tl.attachment.length) continue
        removed += tl.attachment.length - keep.length
        if (keep.length) tl.attachment = keep
        else delete tl.attachment
        if (!Object.keys(tl).length) delete anim.slots[slot]
      }
      for (const [skinName, bySlot] of Object.entries(anim.deform || {})) {
        const sk = json.skins.find((x) => x && x.name === skinName)
        for (const [slot, byName] of Object.entries(bySlot || {})) {
          if (only && !only.has(slot)) continue
          const dead = Object.keys(byName || {}).filter((name) => !(sk && sk.attachments && sk.attachments[slot] && sk.attachments[slot][name]))
          if (!dead.length) continue
          for (const name of dead) delete byName[name]
          removed += dead.length
          if (!Object.keys(byName).length) delete bySlot[slot]
        }
      }
    }
    return removed
  }

  function deleteAttachment(input, skin, slot, name, opts) {
    const json = prepare(input)
    const keep = !!(opts && opts.keepPlaceholder)
    const s = requireSkin(json, skin)
    const map = s.attachments[slot]
    if (!map || !map[name]) fail(`找不到附件：${name}`)
    for (const sk of json.skins) {
      for (const [k, att] of Object.entries(sk.attachments[slot] || {})) {
        if (att && att.type === 'linkedmesh' && att.parent === name && (att.skin || 'default') === skin && !(sk.name === skin && k === name)) {
          fail(`皮肤「${sk.name}」的「${k}」链接着它，先删那个`)
        }
      }
    }
    delete map[name]
    if (!Object.keys(map).length) delete s.attachments[slot]
    const stillSomewhere = json.skins.some((sk) => sk.attachments[slot] && sk.attachments[slot][name])
    const sl = findSlot(json, slot)
    if (keep && !json.skins.some((sk) => sk.name !== 'default' && sk.attachments[slot] && sk.attachments[slot][name])) {
      setEmptyPlaceholders(json, slot, [...emptyPlaceholders(json, slot), name])
    }
    if (!keep && !stillSomewhere && sl && sl.attachment === name) delete sl.attachment
    for (const anim of Object.values(json.animations)) {
      if (anim.deform && anim.deform[skin] && anim.deform[skin][slot]) {
        delete anim.deform[skin][slot][name]
        if (!Object.keys(anim.deform[skin][slot]).length) delete anim.deform[skin][slot]
      }
    }
    pruneDeadKeys(json, [slot])
    return { json: tidy(json) }
  }

  /**
   * Copy (or move) an attachment from one slot to another inside a skin. The
   * target slot's bone may differ: pass `matrices` so it stays in place.
   */
  function transferAttachment(input, skin, fromSlot, name, toSlot, opts, matrices) {
    const json = prepare(input)
    const o = { move: false, show: true, ...(opts || {}) }
    const s = requireSkin(json, skin)
    const from = requireSlot(json, fromSlot)
    const to = requireSlot(json, toSlot)
    if (fromSlot === toSlot) fail('同一个插槽')
    const att = s.attachments[fromSlot] && s.attachments[fromSlot][name]
    if (!att) fail(`找不到附件：${name}`)
    if (att.type === 'linkedmesh') fail('链接网格不能单独搬到别的插槽')
    const copy = clone(att)
    const type = copy.type || 'region'
    if ((type === 'region' || type === 'mesh') && !copy.path) copy.path = name
    if (from.bone !== to.bone) {
      if (isWeighted(copy)) {
        // weights are absolute bone indices, the slot bone does not matter
      } else rebaseAttachment(copy, matrices && matrices[from.bone], matrices && matrices[to.bone])
    }
    s.attachments[toSlot] = s.attachments[toSlot] || {}
    const key = uniqueName(new Set(Object.keys(s.attachments[toSlot])), name, true)
    s.attachments[toSlot][key] = copy
    if (o.show) to.attachment = key
    let json2 = json
    if (o.move) json2 = prepare(deleteAttachment(json, skin, fromSlot, name).json)
    return { json: tidy(json2), attachment: key }
  }

  // ---------------------------------------------------------------- skin placeholders
  //
  // Spine's skin placeholder: a name under a slot (the key in skin.attachments)
  // that each skin fills with its own attachment. The slot (and attachment keys)
  // point at the placeholder; the active skin decides what is drawn.

  function isPlaceholder(json, slot, name) {
    return emptyPlaceholders(json, slot).includes(name)
      || json.skins.some((s) => s.name !== 'default' && s.attachments[slot] && s.attachments[slot][name])
  }

  /** Placeholders of a slot with what each skin holds: [{ name, skins: { skinName: attachment } }]. */
  function placeholderList(input, slot) {
    // read only, and asked once per slot while the tree is drawn: no copy of the project
    const json = input && Array.isArray(input.skins) ? input : prepare(input)
    const names = new Set(emptyPlaceholders(json, slot))
    for (const s of json.skins) if (s.name !== 'default') for (const k of Object.keys(s.attachments[slot] || {})) names.add(k)
    return [...names].map((name) => {
      const skins = {}
      for (const s of json.skins) if (s.attachments[slot] && s.attachments[slot][name]) skins[s.name] = s.attachments[slot][name]
      return { name, skins }
    })
  }

  function addPlaceholder(input, slot, name) {
    const json = prepare(input)
    requireSlot(json, slot)
    const taken = new Set(emptyPlaceholders(json, slot))
    for (const s of json.skins) for (const k of Object.keys(s.attachments[slot] || {})) taken.add(k)
    const n = String(name || '').trim() ? String(name).trim() : uniqueName(taken, slot, true)
    if (taken.has(n)) fail(`插槽里已有：${n}`)
    setEmptyPlaceholders(json, slot, [...emptyPlaceholders(json, slot), n])
    return { json: tidy(json), placeholder: n }
  }

  /**
   * Put an image into a placeholder for one skin. When another skin already
   * holds a mesh there, this skin gets a linked mesh of it (same shape, weights
   * and deform keys, its own image) — Spine's way; a region keeps the other
   * skin's placement. `image` = { path, width, height[, x, y, rotation] }.
   */
  function fillPlaceholder(input, skin, slot, name, image) {
    const json = prepare(input)
    const s = requireSkin(json, skin)
    requireSlot(json, slot)
    if (!isPlaceholder(json, slot, name) && !json.skins.some((x) => x.attachments[slot] && x.attachments[slot][name])) fail(`找不到占位符：${name}`)
    const o = image || {}
    const path = String(o.path || '').trim() || fail('需要图片')
    const size = { width: Math.round(num(o.width, 1)), height: Math.round(num(o.height, 1)) }
    const own = s.attachments[slot] && s.attachments[slot][name]
    let att
    if (own && (own.type === 'mesh' || own.type === 'linkedmesh')) {
      att = own
      att.path = path
      Object.assign(att, size)
    } else {
      // the template: a mesh anywhere wins (so skins share one mesh), then a region
      let tpl = null
      for (const x of json.skins) {
        if (x.name === skin) continue
        const a = x.attachments[slot] && x.attachments[slot][name]
        if (!a) continue
        if (a.type === 'mesh') { tpl = { skin: x.name, att: a }; break }
        if (!tpl) tpl = { skin: x.name, att: a }
      }
      if (tpl && tpl.att.type === 'mesh') {
        att = { type: 'linkedmesh', parent: name, path, ...size }
        if (tpl.skin !== 'default') att.skin = tpl.skin
      } else if (tpl && tpl.att.type === 'linkedmesh') {
        att = { ...clone(tpl.att), path, ...size }
      } else if (tpl && (tpl.att.type || 'region') === 'region') {
        att = { ...clone(tpl.att), path, ...size }
      } else if (own && (own.type || 'region') === 'region') {
        att = { ...own, path, ...size }
      } else {
        att = { path, ...size }
        for (const k of ['x', 'y', 'rotation']) if (num(o[k], 0)) att[k] = round(num(o[k], 0))
      }
    }
    s.attachments[slot] = s.attachments[slot] || {}
    s.attachments[slot][name] = att
    return { json: tidy(json) }
  }

  /** Take a placeholder's content out of one skin; the placeholder itself stays. */
  function clearPlaceholder(input, skin, slot, name) {
    return deleteAttachment(input, skin, slot, name, { keepPlaceholder: true })
  }

  /**
   * Turn a default-skin attachment into a skin placeholder of one skin: that
   * skin takes the original and default no longer draws it. Every other skin
   * stays as it was and fills the placeholder with its own image later.
   */
  function convertToPlaceholder(input, slot, name, skin) {
    const json = prepare(input)
    const def = findSkin(json, 'default')
    const att = def.attachments[slot] && def.attachments[slot][name]
    if (!att) fail(`default 皮肤里没有：${name}`)
    if (att.type === 'linkedmesh') fail('链接网格要从它的原网格转')
    if (!json.skins.some((x) => x.name !== 'default')) fail('先新建皮肤')
    if (!skin || skin === 'default') fail('请先选择目标非 default 皮肤')
    const owner = json.skins.find((x) => x.name === skin) || fail(`找不到皮肤：${skin}`)
    if (owner.attachments[slot] && owner.attachments[slot][name]) fail(`皮肤 ${skin} 已有 ${slot} / ${name}`)
    forEachAttachment(json, (a, at) => {
      if (at.slot === slot && a && a.type === 'linkedmesh' && a.parent === name && !a.skin) a.skin = owner.name
    })
    owner.attachments[slot] = owner.attachments[slot] || {}
    owner.attachments[slot][name] = att
    for (const anim of Object.values(json.animations)) {
      const d = anim.deform && anim.deform.default && anim.deform.default[slot] && anim.deform.default[slot][name]
      if (!d) continue
      anim.deform[owner.name] = anim.deform[owner.name] || {}
      anim.deform[owner.name][slot] = anim.deform[owner.name][slot] || {}
      if (!anim.deform[owner.name][slot][name]) anim.deform[owner.name][slot][name] = d
      delete anim.deform.default[slot][name]
      if (!Object.keys(anim.deform.default[slot]).length) delete anim.deform.default[slot]
    }
    delete def.attachments[slot][name]
    if (!Object.keys(def.attachments[slot]).length) delete def.attachments[slot]
    return { json: tidy(json), owner: owner.name }
  }

  function convertToPlaceholders(input, items, skin) {
    let json = prepare(input)
    if (!Array.isArray(items) || !items.length) fail('\u8bf7\u5148\u9009\u62e9\u9644\u4ef6')
    const def = findSkin(json, 'default'), seen = new Set(), selected = []
    for (const item of items) {
      if (!item || item.skin !== 'default' || typeof item.slot !== 'string' || typeof item.name !== 'string') fail('\u53ea\u80fd\u8f6c\u6362 default \u76ae\u80a4\u7684\u666e\u901a\u9644\u4ef6')
      requireSlot(json, item.slot)
      const id = JSON.stringify([item.slot, item.name])
      if (seen.has(id)) fail('\u9009\u62e9\u4e2d\u6709\u91cd\u590d\u9644\u4ef6')
      seen.add(id)
      const att = def.attachments[item.slot] && def.attachments[item.slot][item.name]
      if (!att) fail(`\u627e\u4e0d\u5230\u9644\u4ef6\uff1a${item.slot} / ${item.name}`)
      if (att.type === 'linkedmesh') fail('\u94fe\u63a5\u7f51\u683c\u8981\u4ece\u5b83\u7684\u539f\u7f51\u683c\u8f6c')
      if (['clipping','boundingbox','path'].includes(att.type)) fail(`\u6b64\u9644\u4ef6\u7c7b\u578b\u4e0d\u80fd\u6279\u91cf\u8f6c\u6362\uff1a${item.name}`)
      if (isPlaceholder(json, item.slot, item.name)) fail(`\u5df2\u5b58\u5728\u76ae\u80a4\u5360\u4f4d\u7b26\uff1a${item.slot} / ${item.name}`)
      selected.push({ slot: item.slot, name: item.name })
    }
    for (const item of selected) json = convertToPlaceholder(json, item.slot, item.name, skin).json
    return { json, placeholders: selected }
  }

  /** Remove a placeholder from every skin. */
  function deletePlaceholder(input, slot, name) {
    const json = prepare(input)
    requireSlot(json, slot)
    if (!isPlaceholder(json, slot, name)) fail(`找不到占位符：${name}`)
    forEachAttachment(json, (a, at) => {
      if (at.slot === slot && at.name !== name && a && a.type === 'linkedmesh' && a.parent === name) fail(`「${at.name}」链接着它`)
    })
    for (const s of json.skins) {
      if (s.attachments[slot]) {
        delete s.attachments[slot][name]
        if (!Object.keys(s.attachments[slot]).length) delete s.attachments[slot]
      }
    }
    setEmptyPlaceholders(json, slot, emptyPlaceholders(json, slot).filter((n) => n !== name))
    const sl = findSlot(json, slot)
    if (sl.attachment === name) delete sl.attachment
    for (const anim of Object.values(json.animations)) {
      if (anim.deform) for (const skinKeys of Object.values(anim.deform)) if (skinKeys[slot]) delete skinKeys[slot][name]
    }
    pruneDeadKeys(json, [slot])
    return { json: tidy(json) }
  }

  /** The JSON a Spine runtime gets: the lab-only empty placeholders removed. */
  function exportable(input) {
    const json = clone(input)
    // keys left over from attachments deleted before the delete cleaned them up (empty placeholders still count)
    if (Array.isArray(json.skins)) pruneDeadKeys(json)
    delete json[EMPTY_PLACEHOLDERS]
    delete json[MESH_LINKS]
    for (const b of json.bones || []) delete b.icon
    // Spine's 导出 unticked: the image (and linked meshes drawing from it) stays out of the export
    const drop = Array.isArray(json[NO_EXPORT]) ? json[NO_EXPORT] : []
    delete json[NO_EXPORT]
    const gone = (skin, slot, name) => drop.some(([a, b, c]) => a === skin && b === slot && c === name)
    for (const skin of json.skins || []) {
      for (const [slot, map] of Object.entries(skin.attachments || {})) {
        for (const [name, att] of Object.entries(map)) {
          const linkedGone = att.type === 'linkedmesh' && gone(att.skin || 'default', slot, att.parent)
          if (!gone(skin.name, slot, name) && !linkedGone) continue
          delete map[name]
          for (const a of Object.values(json.animations || {})) {
            const d = a.deform && a.deform[skin.name] && a.deform[skin.name][slot]
            if (d) delete d[name]
            if (skin.name === 'default') for (const k of (a.slots && a.slots[slot] && a.slots[slot].attachment) || []) if (k.name === name) k.name = null
          }
          if (skin.name === 'default') for (const sl of json.slots || []) if (sl.name === slot && sl.attachment === name) delete sl.attachment
        }
        if (!Object.keys(map).length) delete skin.attachments[slot]
      }
    }
    return json
  }

  /** What the editor's runtime reads: the lab-only fields go, every image stays (导出 only affects the export). */
  function editorData(input) {
    const json = clone(keepDrawOrder(input, input))
    delete json[EMPTY_PLACEHOLDERS]
    delete json[NO_EXPORT]
    delete json[MESH_LINKS]
    return globalThis.NovaFlowMotionAnimation?.expandAxisCurves(json) || json
  }

  /** Spine's 导出 on an image: false keeps it in the editor but out of the export. */
  function setAttachmentExport(input, skin, slot, name, on) {
    const json = prepare(input)
    const map = attachmentsOf(json, skin, slot) || fail('这个皮肤里没有该插槽的附件')
    if (!map[name]) fail(`找不到附件：${name}`)
    const list = (Array.isArray(json[NO_EXPORT]) ? json[NO_EXPORT] : []).filter(([a, b, c]) => !(a === skin && b === slot && c === name))
    if (!on) list.push([skin, slot, name])
    json[NO_EXPORT] = list
    return { json: tidy(json) }
  }

  function isExported(json, skin, slot, name) {
    return !(Array.isArray(json[NO_EXPORT]) && json[NO_EXPORT].some(([a, b, c]) => a === skin && b === slot && c === name))
  }

  // ---------------------------------------------------------------- 复制网格 / 粘贴网格

  /**
   * 复制网格 → 粘贴 (Dylan 2026-12-07): the copied mesh's vertices, weights, triangles, uvs, hull
   * and edges go onto other images / meshes, each keeping its own picture. 锁定顶点 keeps them
   * linked like Spine's linked mesh, across slots too: [source, copy] pairs of [skin, slot, name]
   * here (lab-only, stripped by `exportable` / `editorData`). Every op's tidy puts the source's
   * geometry back on its locked copies; the editor edits the source when a locked copy is opened.
   */
  const MESH_LINKS = 'nfMeshLinks'
  const sameRef = (a, b) => !!(a && b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2])
  const attAt = (json, ref) => { const sk = (json.skins || []).find((x) => x.name === ref[0]); return (sk && sk.attachments && sk.attachments[ref[1]] && sk.attachments[ref[1]][ref[2]]) || null }

  /**
   * The source's geometry, as is: like Spine's linked mesh, an unweighted copy reads the vertices in
   * its own slot bone's space (copies on other bones stay where their bones are), a weighted one
   * follows the same bones as the source.
   */
  function meshGeometryOf(src) {
    const out = { uvs: clone(src.uvs || []), triangles: clone(src.triangles || []), vertices: clone(src.vertices || []), hull: src.hull }
    if (Array.isArray(src.edges) && src.edges.length) out.edges = clone(src.edges)
    return out
  }
  const GEO_KEYS = ['uvs', 'triangles', 'vertices', 'hull', 'edges']
  const sameGeometry = (att, geo) => att.type === 'mesh' && GEO_KEYS.every((k) => JSON.stringify(att[k]) === JSON.stringify(geo[k]))

  /** `geo` onto the attachment at `ref` (an image becomes a mesh); its deform keys go when the vertex layout changes. */
  function putMesh(json, ref, geo) {
    const map = attachmentsOf(json, ref[0], ref[1])
    const old = map[ref[2]]
    const layout = old.type === 'mesh' ? influenceCounts(old).join(',') : null
    const next = { ...old, type: 'mesh', ...geo }
    if (!geo.edges) delete next.edges
    // a region's placement lives in the vertices now
    for (const k of ['x', 'y', 'scaleX', 'scaleY', 'rotation']) delete next[k]
    map[ref[2]] = next
    if (layout !== influenceCounts(next).join(',')) {
      for (const an of Object.values(json.animations || {})) {
        const d1 = an.deform && an.deform[ref[0]]
        if (d1 && d1[ref[1]]) { delete d1[ref[1]][ref[2]]; if (!Object.keys(d1[ref[1]]).length) delete d1[ref[1]] }
        if (d1 && !Object.keys(d1).length) delete an.deform[ref[0]]
        if (an.deform && !Object.keys(an.deform).length) delete an.deform
      }
    }
  }

  /** The locked copies follow their source; a link whose ends are gone or no longer meshes is dropped. */
  function syncMeshLinks(json) {
    if (!Array.isArray(json[MESH_LINKS])) return
    json[MESH_LINKS] = json[MESH_LINKS].filter((l) => {
      const [s, d] = Array.isArray(l) ? l : []
      const a = Array.isArray(s) && attAt(json, s), b = Array.isArray(d) && attAt(json, d)
      if (!a || !b || a.type !== 'mesh' || b.type !== 'mesh' || sameRef(s, d)) return false
      const geo = meshGeometryOf(a)
      if (!sameGeometry(b, geo)) putMesh(json, d, geo)
      return true
    })
    if (!json[MESH_LINKS].length) delete json[MESH_LINKS]
  }

  /** The mesh a locked copy follows, [skin, slot, name], or null. */
  function meshLinkSource(json, skin, slot, name) {
    const l = Array.isArray(json && json[MESH_LINKS]) && json[MESH_LINKS].find((x) => Array.isArray(x) && sameRef(x[1], [skin, slot, name]))
    return l ? l[0].slice() : null
  }

  /**
   * 粘贴网格: the mesh at `src` ([skin, slot, name]) onto `targets` (images or meshes). `lock` =
   * 锁定顶点 (they keep following it), otherwise independent copies (an old lock on a target goes).
   */
  function pasteMesh(input, src, targets, lock) {
    const json = prepare(input)
    let links = Array.isArray(json[MESH_LINKS]) ? json[MESH_LINKS] : []
    // a locked copy as the source: the mesh it follows is the one they all follow
    let root = src
    for (let i = 0; i < 32; i++) { const l = links.find((x) => sameRef(x[1], root)); if (!l) break; root = l[0] }
    const s = attAt(json, root) || fail('复制的网格已经不在了')
    if (s.type !== 'mesh') fail('复制的不是网格')
    let count = 0
    for (const t of targets || []) {
      if (sameRef(t, src) || sameRef(t, root)) continue
      const a = attAt(json, t) || fail(`找不到附件：${t[2]}`)
      if (!['region', 'mesh'].includes(a.type || 'region')) fail(`「${t[2]}」不是图片或网格`)
      putMesh(json, t, meshGeometryOf(s))
      links = links.filter((x) => !sameRef(x[1], t))
      if (lock) {
        // the target's own locked copies follow the source now
        for (const x of links) if (sameRef(x[0], t)) x[0] = root.slice()
        links.push([root.slice(), t.slice()])
      }
      count++
    }
    if (!count) fail('选中的附件里没有别的图片或网格')
    json[MESH_LINKS] = links
    return { json: tidy(json), count, source: root.slice() }
  }

  // ---------------------------------------------------------------- keys

  function animationOf(json, anim) {
    return json.animations[anim] || fail(`找不到动画：${anim}`)
  }

  function upsertKey(list, time, value) {
    // Spine writes key times with 4 decimals
    const t = Math.round(num(time, 0) * 10000) / 10000
    const i = list.findIndex((k) => Math.abs(num(k.time, 0) - t) < 1e-4)
    const key = t ? { time: t, ...value } : { ...value }
    if (i >= 0) {
      const previous = list[i]
      list[i] = key
      for (const ck of ['curve', 'c2', 'c3', 'c4', 'nfCurves']) if (previous[ck] !== undefined) list[i][ck] = clone(previous[ck])
    } else {
      list.push(key)
      list.sort((a, b) => num(a.time, 0) - num(b.time, 0))
    }
  }

  function removeKey(list, time) {
    const t = num(time, 0)
    const i = list.findIndex((k) => Math.abs(num(k.time, 0) - t) < 1e-4)
    if (i >= 0) list.splice(i, 1)
    return i >= 0
  }

  /**
   * Key a bone at `time` from absolute local values (what the user posed):
   * rotation → rotate, x/y → translate, scaleX/scaleY → scale, shearX/shearY →
   * shear. Spine 3.8 stores rotate/translate/shear as offsets from the setup
   * pose and scale as a factor of it.
   */
  function keyBone(input, anim, name, time, local) {
    const json = prepare(input)
    const b = requireBone(json, name)
    const a = animationOf(json, anim)
    const v = local || {}
    const setup = (k, d) => num(b[k], d)
    const r3 = (x) => Math.round(x * 1000) / 1000
    a.bones = a.bones || {}
    const tl = (a.bones[name] = a.bones[name] || {})
    const put = (kind, value) => { tl[kind] = tl[kind] || []; upsertKey(tl[kind], time, value) }
    if (v.rotation !== undefined) put('rotate', { angle: r3(num(v.rotation, 0) - setup('rotation', 0)) })
    if (v.x !== undefined || v.y !== undefined) {
      put('translate', { x: r3(num(v.x, setup('x', 0)) - setup('x', 0)), y: r3(num(v.y, setup('y', 0)) - setup('y', 0)) })
    }
    if (v.scaleX !== undefined || v.scaleY !== undefined) {
      const f = (k) => { const s0 = setup(k, 1); return s0 ? r3(num(v[k], s0) / s0) : 1 }
      put('scale', { x: f('scaleX'), y: f('scaleY') })
    }
    if (v.shearX !== undefined || v.shearY !== undefined) {
      put('shear', { x: r3(num(v.shearX, setup('shearX', 0)) - setup('shearX', 0)), y: r3(num(v.shearY, setup('shearY', 0)) - setup('shearY', 0)) })
    }
    return { json: tidy(json) }
  }

  /** Key times of a bone in an animation: { rotate: [t], translate: [t], scale: [t], shear: [t] }. */
  function boneKeys(json, anim, name) {
    const a = json && json.animations && json.animations[anim]
    const tl = (a && a.bones && a.bones[name]) || {}
    const out = {}
    for (const k of ['rotate', 'translate', 'scale', 'shear']) out[k] = (Array.isArray(tl[k]) ? tl[k] : []).map((x) => num(x.time, 0))
    return out
  }

  /**
   * Key a mesh deform (Spine's 网格变形 in animate mode). `offsets` are the
   * Spine 3.8 deform values: per vertex x/y for an unweighted mesh, per bone
   * influence x/y for a weighted one, all relative to the setup mesh. Stored the
   * way Spine exports them: zeros trimmed into `offset`, an all-zero key has no
   * vertices.
   */
  function keyDeform(input, anim, skin, slot, attachment, time, offsets) {
    const json = prepare(input)
    requireSkin(json, skin)
    requireSlot(json, slot)
    const a = animationOf(json, anim)
    const v = Array.from(offsets || [], (x) => Math.round(num(x, 0) * 1000) / 1000)
    let first = v.findIndex((x) => Math.abs(x) > 1e-4)
    const key = {}
    if (first >= 0) {
      let last = v.length - 1
      while (last > first && Math.abs(v[last]) <= 1e-4) last--
      if (first) key.offset = first
      key.vertices = v.slice(first, last + 1)
    }
    a.deform = a.deform || {}
    a.deform[skin] = a.deform[skin] || {}
    a.deform[skin][slot] = a.deform[skin][slot] || {}
    const list = (a.deform[skin][slot][attachment] = a.deform[skin][slot][attachment] || [])
    upsertKey(list, time, key)
    // upsertKey merged into an old key: an all-zero key must drop old vertices
    const i = list.findIndex((k) => Math.abs(num(k.time, 0) - (Math.round(num(time, 0) * 10000) / 10000)) < 1e-4)
    if (i >= 0 && first < 0) { delete list[i].vertices; delete list[i].offset }
    return { json: tidy(json) }
  }

  /**
   * Setup mode: move a mesh's vertices for good (Spine: transform mesh vertices in setup mode).
   * `offsets` use the deform layout (per vertex x/y, or per bone influence x/y for a weighted
   * mesh) and are added to the mesh's own vertices; the UVs stay, so the image follows the
   * shape. A linked mesh edits the mesh it links to. Deform keys stay offsets from this shape.
   */
  function moveMeshVertices(input, skin, slot, name, offsets, mats) {
    const json = prepare(input)
    let map = attachmentsOf(json, skin, slot) || fail('这个皮肤里没有该插槽的附件')
    let att = map[name] || fail(`找不到附件：${name}`)
    if (att.type === 'linkedmesh') {
      const owner = att.skin || 'default'
      map = attachmentsOf(json, owner, slot) || fail('找不到链接的网格')
      att = map[att.parent] || fail(`找不到链接的网格：${att.parent}`)
    }
    if (!['mesh', 'clipping', 'boundingbox', 'path'].includes(att.type)) fail('只有网格、剪裁、边界框和路径能移动顶点')
    const off = Array.from(offsets || [], (x) => num(x, 0))
    const r3 = (v) => Math.round(v * 1000) / 1000
    const v = att.vertices
    if (isWeighted(att)) {
      let f = 0
      for (let i = 0; i < v.length;) {
        const n = v[i++]
        for (let k = 0; k < n; k++, f++, i += 4) {
          if (off[f * 2]) v[i + 1] = r3(v[i + 1] + off[f * 2])
          if (off[f * 2 + 1]) v[i + 2] = r3(v[i + 2] + off[f * 2 + 1])
        }
      }
    } else {
      for (let i = 0; i < v.length; i++) if (off[i]) v[i] = r3(v[i] + off[i])
    }
    if (att.type === 'path') refreshPathLengths(json, slot, att, mats)
    return { json: tidy(json) }
  }

  /** After the editor wrote a path's vertices itself: its curve lengths again (setup pose). */
  function updatePathLengths(input, skin, slot, name, mats) {
    const json = prepare(input)
    const att = (attachmentsOf(json, skin, slot) || {})[name]
    if (att && att.type === 'path') refreshPathLengths(json, slot, att, mats)
    return { json: tidy(json) }
  }

  /** The mesh a mesh / linked mesh draws its shape from: { map, att, skin, name }. */
  function meshOwner(json, skin, slot, name) {
    let map = attachmentsOf(json, skin, slot) || fail('这个皮肤里没有该插槽的附件')
    let att = map[name] || fail(`找不到附件：${name}`)
    if (att.type === 'linkedmesh') {
      skin = att.skin || 'default'
      name = att.parent
      map = attachmentsOf(json, skin, slot) || fail('找不到链接的网格')
      att = map[name] || fail(`找不到链接的网格：${name}`)
    }
    return { map, att, skin, name }
  }

  /** Per vertex: how many bone influences it has (1 for an unweighted mesh). */
  function influenceCounts(att) {
    const n = vertexCount(att)
    if (!isWeighted(att)) return new Array(n).fill(1)
    const out = []
    let i = 0
    for (let k = 0; k < n; k++) { const c = att.vertices[i]; out.push(c); i += 1 + c * 4 }
    return out
  }

  /**
   * Spine's 编辑网格 result: new uvs / vertices / triangles / hull for a mesh (a linked mesh edits
   * the mesh it links to). `remap[i]` = the old index of new vertex i, or -1 for a new vertex:
   * deform keys keep the offsets of kept vertices and start new ones at zero.
   */
  function setMesh(input, skin, slot, name, mesh, remap) {
    const json = prepare(input)
    const o = meshOwner(json, skin, slot, name)
    if (o.att.type !== 'mesh' && o.att.type !== 'path') fail('只有网格能编辑顶点')
    const oldCounts = influenceCounts(o.att)
    if (o.att.type === 'path') {
      // a path's weights (绑定 / 编辑权重): only its vertices change, the points stay where they are
      o.att.vertices = Array.from(mesh.vertices)
    } else {
      o.att.uvs = Array.from(mesh.uvs)
      o.att.vertices = Array.from(mesh.vertices)
      o.att.triangles = Array.from(mesh.triangles)
      o.att.hull = mesh.hull
      // Spine's nonessential edges (hull + the user's), when the editor sends them
      if (Array.isArray(mesh.edges) && mesh.edges.length) o.att.edges = Array.from(mesh.edges)
      else delete o.att.edges
    }
    const newCounts = influenceCounts(o.att)
    const map = remap || newCounts.map((_, i) => (i < oldCounts.length ? i : -1))
    const oldStart = []
    let acc = 0
    for (const c of oldCounts) { oldStart.push(acc); acc += c * 2 }
    const oldLen = acc
    for (const a of Object.values(json.animations)) {
      const list = a.deform && a.deform[o.skin] && a.deform[o.skin][slot] && a.deform[o.skin][slot][o.name]
      if (!Array.isArray(list)) continue
      for (const k of list) {
        const full = new Array(oldLen).fill(0)
        if (Array.isArray(k.vertices)) k.vertices.forEach((v, i) => { full[num(k.offset, 0) + i] = num(v, 0) })
        const out = []
        newCounts.forEach((c, i) => {
          const from = map[i]
          if (from >= 0 && from < oldCounts.length && oldCounts[from] === c) for (let j = 0; j < c * 2; j++) out.push(full[oldStart[from] + j])
          else for (let j = 0; j < c * 2; j++) out.push(0)
        })
        let first = out.findIndex((v) => Math.abs(v) > 1e-4)
        delete k.offset
        delete k.vertices
        if (first >= 0) {
          let last = out.length - 1
          while (last > first && Math.abs(out[last]) <= 1e-4) last--
          if (first) k.offset = first
          k.vertices = out.slice(first, last + 1)
        }
      }
    }
    return { json: tidy(json), skin: o.skin, name: o.name }
  }

  /** Spine's region → mesh: the image's rectangle as a four-vertex mesh in the same place. */
  function regionToMesh(input, skin, slot, name) {
    const json = prepare(input)
    const map = attachmentsOf(json, skin, slot) || fail('这个皮肤里没有该插槽的附件')
    const att = map[name] || fail(`找不到附件：${name}`)
    if ((att.type || 'region') !== 'region') fail('只有普通图片能转成网格')
    const w = num(att.width, 1), h = num(att.height, 1)
    const sx = num(att.scaleX, 1), sy = num(att.scaleY, 1)
    const rad = num(att.rotation, 0) * Math.PI / 180
    const cs = Math.cos(rad), sn = Math.sin(rad)
    const corners = [[0, 0], [w, 0], [w, h], [0, h]]
    const vertices = []
    for (const [pu, pv] of corners) {
      const lx = (pu - w / 2) * sx, ly = (h / 2 - pv) * sy
      vertices.push(round((num(att.x, 0) + lx * cs - ly * sn) * 1000) / 1000, round((num(att.y, 0) + lx * sn + ly * cs) * 1000) / 1000)
    }
    const mesh = { type: 'mesh', path: att.path || name, uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3], vertices, hull: 4, width: w, height: h }
    if (att.color) mesh.color = att.color
    map[name] = mesh
    return { json: tidy(json) }
  }

  /**
   * An attachment now shows a picture of another size (换图, or the file changed in the image
   * folder): it takes the new picture's own size, as in Spine. Pixels keep their density
   * (attachment size / old picture size), so an export made at another scale stays at that scale.
   * Region: width/height. Mesh: the vertices (and deform keys) scale along the picture's own axes
   * around its centre, UVs unchanged, so the new picture is not stretched into the old shape.
   * A linked mesh shares its parent's vertices and stays as it is.
   */
  /**
   * 素材缩放: pictures stored again at another pixel size, nothing on the stage moving. `sizes`:
   * picture name → { ow, oh, nw, nh } (old and new pixel size). A region takes the new pixel size as
   * its width / height and its own scale makes up the rest (Spine's attachment scale), so what it
   * shows (width × scale) stays; a mesh / linked mesh keeps its vertices and UVs, only its recorded
   * picture size follows. Every skin; a picture is matched as Spine reads it (path, name, key).
   */
  function resizeAttachmentPictures(input, sizes) {
    const json = prepare(input)
    const r6 = (v) => Math.round(v * 1e6) / 1e6
    let regions = 0, meshes = 0
    for (const sk of json.skins) for (const map of Object.values(sk.attachments || {})) for (const [key, att] of Object.entries(map || {})) {
      const type = att && (att.type || 'region')
      if (type !== 'region' && type !== 'mesh' && type !== 'linkedmesh') continue
      const s = sizes.get(att.path || att.name || key)
      if (!s || !(s.ow > 0 && s.oh > 0 && s.nw > 0 && s.nh > 0)) continue
      if (type === 'region') {
        const aw = num(att.width, s.ow), ah = num(att.height, s.oh)
        att.scaleX = r6(num(att.scaleX, 1) * aw / s.nw)
        att.scaleY = r6(num(att.scaleY, 1) * ah / s.nh)
        att.width = s.nw
        att.height = s.nh
        regions++
      } else {
        if (att.width != null) att.width = r6(num(att.width, s.ow) * s.nw / s.ow)
        if (att.height != null) att.height = r6(num(att.height, s.oh) * s.nh / s.oh)
        meshes++
      }
    }
    return { json: tidy(json), regions, meshes }
  }

  function fitAttachmentToImage(input, skin, slot, name, ow, oh, nw, nh) {
    const json = prepare(input)
    const map = attachmentsOf(json, skin, slot) || fail('这个皮肤里没有该插槽的附件')
    const att = map[name] || fail(`找不到附件：${name}`)
    const sx = num(nw, 0) / num(ow, 0), sy = num(nh, 0) / num(oh, 0)
    if (!(sx > 0 && sy > 0 && Number.isFinite(sx) && Number.isFinite(sy)) || (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6)) return { json: tidy(json) }
    const type = att.type || 'region'
    const r3 = (v) => Math.round(v * 1000) / 1000
    if (type === 'region') {
      att.width = r3(num(att.width, num(ow, 0)) * sx)
      att.height = r3(num(att.height, num(oh, 0)) * sy)
      return { json: tidy(json) }
    }
    if (type !== 'mesh' || !Array.isArray(att.uvs) || !Array.isArray(att.vertices)) return { json: tidy(json) }
    const n = att.uvs.length / 2, weighted = isWeighted(att)
    const worlds = weighted ? setupWorlds(json) : null
    const boneAt = (i) => worlds.get(json.bones[i] && json.bones[i].name)
    // where each vertex sits: the slot bone's space (unweighted) or the world (weighted)
    const pos = []
    if (weighted) {
      for (let i = 0, v = att.vertices; i < v.length;) {
        const k = v[i++]; let x = 0, y = 0
        for (let j = 0; j < k; j++, i += 4) { const m = boneAt(v[i]); if (!m) return { json: tidy(json) }; const [wx, wy] = toWorld(m, v[i + 1], v[i + 2]); x += wx * v[i + 3]; y += wy * v[i + 3] }
        pos.push([x, y])
      }
    } else for (let i = 0; i < n; i++) pos.push([num(att.vertices[i * 2], 0), num(att.vertices[i * 2 + 1], 0)])
    if (pos.length !== n || n < 3) return { json: tidy(json) }
    // least-squares affine picture → position: p = A·(u, v) + t
    let suu = 0, suv = 0, svv = 0, su = 0, sv = 0
    const bx = [0, 0, 0], by = [0, 0, 0]
    for (let i = 0; i < n; i++) {
      const u = num(att.uvs[i * 2], 0), v = num(att.uvs[i * 2 + 1], 0), [x, y] = pos[i]
      suu += u * u; suv += u * v; svv += v * v; su += u; sv += v
      bx[0] += u * x; bx[1] += v * x; bx[2] += x; by[0] += u * y; by[1] += v * y; by[2] += y
    }
    const M = [[suu, suv, su], [suv, svv, sv], [su, sv, n]]
    const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    const D = det3(M)
    if (Math.abs(D) < 1e-12) return { json: tidy(json) }
    const solve = (b) => [0, 1, 2].map((c) => det3(M.map((row, r) => row.map((x, k) => (k === c ? b[r] : x)))) / D)
    const [ax, bxv, tx] = solve(bx), [ay, byv, ty] = solve(by)
    const det = ax * byv - bxv * ay
    if (Math.abs(det) < 1e-9) return { json: tidy(json) }
    // L = A·diag(sx, sy)·A⁻¹; the picture's centre (0.5, 0.5) stays put
    const ia = byv / det, ib = -bxv / det, ic = -ay / det, id = ax / det
    const L = { a: ax * sx * ia + bxv * sy * ic, b: ax * sx * ib + bxv * sy * id, c: ay * sx * ia + byv * sy * ic, d: ay * sx * ib + byv * sy * id }
    const cx = ax * 0.5 + bxv * 0.5 + tx, cy = ay * 0.5 + byv * 0.5 + ty
    const lin = (x, y) => [L.a * x + L.b * y, L.c * x + L.d * y]
    const point = (x, y) => { const [dx, dy] = lin(x - cx, y - cy); return [cx + dx, cy + dy] }
    // a bone-space vector/point through the world map and back
    const viaBone = (m, x, y, isPoint) => {
      const [wx, wy] = isPoint ? toWorld(m, x, y) : [m.a * x + m.b * y, m.c * x + m.d * y]
      const [px, py] = isPoint ? point(wx, wy) : lin(wx, wy)
      if (isPoint) return toLocal(m, px, py)
      const dt = m.a * m.d - m.b * m.c || 1
      return [(m.d * px - m.b * py) / dt, (m.a * py - m.c * px) / dt]
    }
    const v = att.vertices
    if (weighted) {
      for (let i = 0; i < v.length;) { const k = v[i++]; for (let j = 0; j < k; j++, i += 4) { const [x, y] = viaBone(boneAt(v[i]), v[i + 1], v[i + 2], true); v[i + 1] = r3(x); v[i + 2] = r3(y) } }
    } else for (let i = 0; i < n; i++) { const [x, y] = point(v[i * 2], v[i * 2 + 1]); v[i * 2] = r3(x); v[i * 2 + 1] = r3(y) }
    if (att.width != null) att.width = r3(num(att.width, 0) * sx)
    if (att.height != null) att.height = r3(num(att.height, 0) * sy)
    // deform keys are offsets in the same spaces: only the linear part applies
    const bonesOf = []
    if (weighted) for (let i = 0; i < v.length;) { const k = v[i++]; for (let j = 0; j < k; j++, i += 4) bonesOf.push(v[i]) }
    for (const a of Object.values(json.animations || {})) {
      const keys = a && a.deform && a.deform[skin] && a.deform[skin][slot] && a.deform[skin][slot][name]
      if (!Array.isArray(keys)) continue
      for (const key of keys) {
        if (!Array.isArray(key.vertices)) continue
        const total = weighted ? bonesOf.length * 2 : n * 2
        const full = new Array(total).fill(0)
        key.vertices.forEach((x, f) => { const at = num(key.offset, 0) + f; if (at < total) full[at] = num(x, 0) })
        for (let e = 0; e * 2 < total; e++) {
          const m = weighted ? boneAt(bonesOf[e]) : null
          const [x, y] = weighted ? (m ? viaBone(m, full[e * 2], full[e * 2 + 1], false) : [full[e * 2], full[e * 2 + 1]]) : lin(full[e * 2], full[e * 2 + 1])
          full[e * 2] = r3(x); full[e * 2 + 1] = r3(y)
        }
        let first = full.findIndex((x) => Math.abs(x) > 1e-4), last = total - 1
        if (first < 0) { delete key.vertices; delete key.offset; continue }
        while (last > first && Math.abs(full[last]) <= 1e-4) last--
        if (first) key.offset = first; else delete key.offset
        key.vertices = full.slice(first, last + 1)
      }
    }
    return { json: tidy(json) }
  }

  /** World matrices of every bone in the setup pose (normal inheritance, parents first). */
  function setupWorlds(json) {
    const out = new Map(), I = { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 }
    const byName = new Map(json.bones.map((b) => [b.name, b]))
    const walk = (b) => { if (out.has(b.name)) return out.get(b.name); const P = b.parent && byName.has(b.parent) ? walk(byName.get(b.parent)) : I; const W = worldFromLocal(P, b); out.set(b.name, W); return W }
    for (const b of json.bones) walk(b)
    return out
  }

  /**
   * Spine's 网格 untick: the mesh becomes a plain image again, placed where its picture sits
   * (a least-squares affine fit of picture corners to the vertices; weighted vertices are
   * skinned by the setup pose first). Its deform keys go with it.
   */
  function meshToRegion(input, skin, slot, name) {
    const json = prepare(input)
    const map = attachmentsOf(json, skin, slot) || fail('这个皮肤里没有该插槽的附件')
    const att = map[name] || fail(`找不到附件：${name}`)
    let src = att
    if (att.type === 'linkedmesh') { const pm = attachmentsOf(json, att.skin || skin, slot); src = (pm && pm[att.parent]) || fail('找不到链接网格的来源') }
    if (src.type !== 'mesh') fail('只有网格能转回图片')
    const w = num(src.width, 1), h = num(src.height, 1), uvs = src.uvs || [], n = uvs.length / 2, v = src.vertices || []
    if (n < 3) fail('网格顶点太少')
    const slotRec = json.slots.find((s) => s.name === slot) || fail(`找不到插槽：${slot}`)
    const worlds = setupWorlds(json), SB = worlds.get(slotRec.bone) || fail('找不到插槽的骨骼')
    const pts = []
    if (v.length === n * 2) for (let i = 0; i < n; i++) pts.push([num(v[i * 2], 0), num(v[i * 2 + 1], 0)])
    else {
      let k = 0
      for (let i = 0; i < n; i++) {
        const cnt = v[k++]; let wx = 0, wy = 0
        for (let j = 0; j < cnt; j++) { const bi = v[k++], x = v[k++], y = v[k++], wt = v[k++]; const B = worlds.get((json.bones[bi] || {}).name) || SB; wx += (B.a * x + B.b * y + B.worldX) * wt; wy += (B.c * x + B.d * y + B.worldY) * wt }
        pts.push(toLocal(SB, wx, wy))
      }
    }
    // p = A q + t with q the picture point of the vertex ((u-½)w, (½-v)h): normal equations
    let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, s1 = 0, px = [0, 0, 0], py = [0, 0, 0]
    for (let i = 0; i < n; i++) {
      const qx = (num(uvs[i * 2], 0) - 0.5) * w, qy = (0.5 - num(uvs[i * 2 + 1], 0)) * h
      sxx += qx * qx; sxy += qx * qy; syy += qy * qy; sx += qx; sy += qy; s1 += 1
      px[0] += qx * pts[i][0]; px[1] += qy * pts[i][0]; px[2] += pts[i][0]
      py[0] += qx * pts[i][1]; py[1] += qy * pts[i][1]; py[2] += pts[i][1]
    }
    const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, s1]]
    const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    const D = det3(M)
    if (Math.abs(D) < 1e-9) fail('网格顶点共线，算不出图片的位置')
    const solve = (r) => [0, 1, 2].map((col) => { const m = M.map((row) => row.slice()); for (let i = 0; i < 3; i++) m[i][col] = r[i]; return det3(m) / D })
    const [a, b, tx] = solve(px), [c, d, ty] = solve(py)
    const deg = 180 / Math.PI, r2 = (x) => Math.round(x * 100) / 100
    const flip = a * d - b * c < 0
    const region = { x: r2(tx), y: r2(ty), rotation: r2(Math.atan2(c, a) * deg), scaleX: r2(Math.hypot(a, c)), scaleY: r2(flip ? -Math.hypot(b, d) : Math.hypot(b, d)), width: w, height: h }
    if (src.path && src.path !== name) region.path = src.path
    if (att.color) region.color = att.color
    for (const k of ['x', 'y', 'rotation']) if (!region[k]) delete region[k]
    for (const k of ['scaleX', 'scaleY']) if (region[k] === 1) delete region[k]
    map[name] = region
    for (const an of Object.values(json.animations || {})) { const d1 = an.deform && an.deform[skin]; if (d1 && d1[slot]) { delete d1[slot][name]; if (!Object.keys(d1[slot]).length) delete d1[slot] } }
    return { json: tidy(json) }
  }

  /** Key which attachment a slot shows at `time` (`name` null = hide). */
  function keyAttachment(input, anim, slot, time, name) {
    const json = prepare(input)
    requireSlot(json, slot)
    const a = animationOf(json, anim)
    a.slots = a.slots || {}
    a.slots[slot] = a.slots[slot] || {}
    a.slots[slot].attachment = a.slots[slot].attachment || []
    upsertKey(a.slots[slot].attachment, time, { name: name || null })
    return { json: tidy(json) }
  }

  /**
   * Key a slot's colour. With `dark` (RRGGBB, the slot has 填入黑色) the key goes into Spine's 双色
   * (twoColor: light + dark) track, as Spine keys a tint-black slot; its plain colour keys move in with
   * the setup dark colour, so one track drives the slot.
   */
  function keyColor(input, anim, slot, time, color, dark) {
    const json = prepare(input)
    const s = requireSlot(json, slot)
    const c = String(color || '').replace('#', '')
    if (!HEX.test(c)) fail('颜色格式应为 RRGGBBAA')
    const a = animationOf(json, anim)
    a.slots = a.slots || {}
    const tl = a.slots[slot] = a.slots[slot] || {}
    if (dark == null || dark === '') {
      tl.color = tl.color || []
      upsertKey(tl.color, time, { color: c.toLowerCase() })
      return { json: tidy(json) }
    }
    const d = String(dark).replace('#', '')
    if (!/^[0-9a-fA-F]{6}$/.test(d)) fail('暗色格式应为 RRGGBB')
    if (!s.dark) fail('先在设置模式里开启「填入黑色」')
    const two = Array.isArray(tl.twoColor) ? tl.twoColor : []
    if (Array.isArray(tl.color)) {
      for (const k of tl.color) {
        const { color: light, ...rest } = k
        if (two.some((x) => Math.abs(num(x.time, 0) - num(k.time, 0)) < 1e-4)) continue
        two.push({ ...rest, light: String(light || 'ffffffff').toLowerCase(), dark: s.dark })
      }
      two.sort((x, y) => num(x.time, 0) - num(y.time, 0))
      delete tl.color
    }
    tl.twoColor = two
    upsertKey(tl.twoColor, time, { light: c.toLowerCase(), dark: d.toLowerCase() })
    return { json: tidy(json) }
  }

  /** Remove one key; `path` = ['slots', slot, 'attachment'] / ['ik', name] / … */
  function removeKeyAt(input, anim, path, time) {
    const json = prepare(input)
    const a = animationOf(json, anim)
    let node = a
    for (const p of path.slice(0, -1)) { node = node && node[p] }
    const leaf = path[path.length - 1]
    const list = node && node[leaf]
    if (!Array.isArray(list) || !removeKey(list, time)) fail('这个时间没有关键帧')
    if (!list.length) delete node[leaf]
    return { json: tidy(json) }
  }

  function slotKeys(json, anim, slot) {
    const a = json.animations && json.animations[anim]
    const s = a && a.slots && a.slots[slot]
    return {
      attachment: (s && Array.isArray(s.attachment) ? s.attachment : []).map((k) => ({ time: num(k.time, 0), name: k.name == null ? null : k.name })),
      color: (s && Array.isArray(s.color) ? s.color : []).map((k) => ({ time: num(k.time, 0), color: k.color })),
    }
  }

  // ---------------------------------------------------------------- dopesheet (key editing)
  //
  // A key track is addressed by a path into the animation:
  //   ['bones', bone, 'rotate'|'translate'|'scale'|'shear'], ['slots', slot, 'attachment'|'color'],
  //   ['ik', name], ['transform', name], ['deform', skin, slot, attachment], ['drawOrder'].
  // A key is { path, time }; times are seconds.

  const sameTime = (a, b) => Math.abs(num(a, 0) - num(b, 0)) < 1e-4
  const keyTime = (t) => Math.max(0, Math.round(num(t, 0) * 10000) / 10000)

  function trackList(a, path) {
    if (path[0] === 'events') {
      const l = (Array.isArray(a.events) ? a.events : []).filter((k) => k.name === path[1])
      return l.length ? l : null
    }
    let node = a
    for (const p of path.slice(0, -1)) { node = node && node[p] }
    const v = node && node[path[path.length - 1]]
    return Array.isArray(v) ? v : null
  }

  function setTrack(a, path, list) {
    if (path[0] === 'events') {
      for (const k of list) k.name = path[1]
      const all = [...(Array.isArray(a.events) ? a.events : []).filter((k) => k.name !== path[1]), ...list].sort((x, y) => num(x.time, 0) - num(y.time, 0))
      if (all.length) a.events = all
      else delete a.events
      return
    }
    let node = a
    for (const p of path.slice(0, -1)) { node[p] = node[p] || {}; node = node[p] }
    const leaf = path[path.length - 1]
    if (list.length) node[leaf] = list
    else {
      delete node[leaf]
      // drop the containers the track left empty
      for (let i = path.length - 1; i > 0; i--) {
        let parent = a
        for (const p of path.slice(0, i - 1)) parent = parent[p]
        const key = path[i - 1]
        if (parent[key] && typeof parent[key] === 'object' && !Array.isArray(parent[key]) && !Object.keys(parent[key]).length) delete parent[key]
        else break
      }
    }
  }

  /** Every key track of an animation: [{ path, times }]. */
  function keyTracks(json, anim) {
    const a = json && json.animations && json.animations[anim]
    if (!a) return []
    const out = []
    const push = (path, list) => { if (Array.isArray(list) && list.length) out.push({ path, times: list.map((k) => num(k.time, 0)) }) }
    for (const [bone, tl] of Object.entries(a.bones || {})) for (const k of ['rotate', 'translate', 'scale', 'shear']) push(['bones', bone, k], tl[k])
    for (const [slot, tl] of Object.entries(a.slots || {})) for (const k of ['attachment', 'color', 'twoColor']) push(['slots', slot, k], tl[k])
    for (const kind of ['ik', 'transform', 'path']) for (const [name, list] of Object.entries(a[kind] || {})) {
      if (Array.isArray(list)) push([kind, name], list)
      else for (const [k, l] of Object.entries(list || {})) push([kind, name, k], l)
    }
    for (const [skin, slots] of Object.entries(a.deform || {})) for (const [slot, atts] of Object.entries(slots || {})) for (const [att, list] of Object.entries(atts || {})) push(['deform', skin, slot, att], list)
    push(['drawOrder'], a.drawOrder)
    if (Array.isArray(a.events)) for (const n of new Set(a.events.map((k) => k.name))) push(['events', n], a.events.filter((k) => k.name === n))
    return out
  }

  function groupKeys(keys) {
    const by = new Map()
    for (const k of keys || []) {
      const id = JSON.stringify(k.path)
      if (!by.has(id)) by.set(id, { path: k.path, times: [] })
      by.get(id).times.push(num(k.time, 0))
    }
    return [...by.values()]
  }

  /** The animation's loop length: its last key over every track (Spine: frame 0 to the highest keyed frame). */
  function animationEnd(a) {
    let end = 0
    const scan = (list) => { if (Array.isArray(list)) for (const k of list) end = Math.max(end, num(k.time, 0)) }
    for (const tl of Object.values(a.bones || {})) for (const l of Object.values(tl)) scan(l)
    for (const tl of Object.values(a.slots || {})) for (const l of Object.values(tl)) scan(l)
    for (const kind of ['ik', 'transform', 'path']) for (const v of Object.values(a[kind] || {})) { if (Array.isArray(v)) scan(v); else for (const l of Object.values(v || {})) scan(l) }
    for (const sk of Object.values(a.deform || {})) for (const sl of Object.values(sk || {})) for (const l of Object.values(sl || {})) scan(l)
    scan(a.drawOrder)
    scan(a.events)
    return end
  }

  const NUMERIC_KEY_FIELDS = ['angle', 'x', 'y', 'mix', 'softness', 'rotateMix', 'translateMix', 'scaleMix', 'shearMix', 'position', 'spacing']

  /** A key's value between two keys; separate axis curves can supply their own progress. */
  function lerpKey(k0, k1, f, axes) {
    const out = {}
    for (const [key, v] of Object.entries(k0)) {
      if (['time', 'curve', 'c2', 'c3', 'c4', 'nfCurves', 'nf4'].includes(key)) continue
      const w = k1[key]
      if (NUMERIC_KEY_FIELDS.includes(key) && typeof v === 'number') out[key] = v + (num(w, v) - v) * (axes && axes[key] != null ? axes[key] : f)
      else if ((key === 'color' || key === 'light' || key === 'dark') && typeof v === 'string' && typeof w === 'string' && v.length === w.length) {
        let hex = ''
        for (let i = 0; i < v.length; i += 2) {
          const a0 = parseInt(v.slice(i, i + 2), 16), a1 = parseInt(w.slice(i, i + 2), 16)
          hex += Math.round(a0 + (a1 - a0) * f).toString(16).padStart(2, '0')
        }
        out[key] = hex
      } else out[key] = clone(v)
    }
    if (Array.isArray(k0.vertices) || Array.isArray(k1.vertices)) {
      const full = (k) => { const arr = []; const o = num(k.offset, 0); (k.vertices || []).forEach((x, i) => { arr[o + i] = x }); return arr }
      const a0 = full(k0), a1 = full(k1)
      const n = Math.max(a0.length, a1.length)
      const vs = []
      for (let i = 0; i < n; i++) vs.push(Math.round((num(a0[i], 0) + (num(a1[i], 0) - num(a0[i], 0)) * f) * 1000) / 1000)
      delete out.offset
      if (vs.some((x) => Math.abs(x) > 1e-4)) out.vertices = vs
      else delete out.vertices
    }
    return out
  }

  const CURVE_FIELDS = ['curve', 'c2', 'c3', 'c4', 'nfCurves', 'nf4']
  const curveControls = (key) => Array.isArray(key.curve) ? key.curve.slice(0, 4)
    : typeof key.curve === 'number' ? [key.curve, num(key.c2, 0), num(key.c3, 1), num(key.c4, 1)] : [0, 0, 1, 1]

  /** Restrict a cubic to [a,b] in time using de Casteljau, retaining its actual easing. */
  function curveSlice(c, a, b) {
    const mix = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t)
    const split = (p, t) => {
      const A = mix(p[0], p[1], t), B = mix(p[1], p[2], t), C = mix(p[2], p[3], t)
      const D = mix(A, B, t), E = mix(B, C, t), F = mix(D, E, t)
      return [[p[0], A, D, F], [F, E, C, p[3]]]
    }
    const param = (x) => {
      if (x <= 0 || x >= 1) return Math.max(0, Math.min(1, x))
      let lo = 0, hi = 1
      for (let i = 0; i < 48; i++) {
        const t = (lo + hi) / 2, s = 1 - t
        if (3 * s * s * t * c[0] + 3 * s * t * t * c[2] + t * t * t < x) lo = t
        else hi = t
      }
      return (lo + hi) / 2
    }
    const ta = param(a), tb = param(b)
    let p = [[0, 0], [c[0], c[1]], [c[2], c[3]], [1, 1]]
    if (tb < 1) p = split(p, tb)[0]
    if (ta > 0) p = split(p, ta / tb)[1]
    const dx = p[3][0] - p[0][0], dy = p[3][1] - p[0][1]
    const flat = p.every(q => Math.abs(q[1] - p[0][1]) < 1e-10)
    return { start: p[0][1], end: p[3][1], degenerate: Math.abs(dy) < 1e-10 && !flat,
      c: flat ? [0, 0, 1, 1] : [(p[1][0] - p[0][0]) / dx, (p[1][1] - p[0][1]) / dy, (p[2][0] - p[0][0]) / dx, (p[2][1] - p[0][1]) / dy] }
  }

  /** Split the segment crossing the loop seam, rather than restarting or linearising its curve. */
  function loopSeamKeys(last, first, end, path) {
    const t0 = num(last.time, 0), span = end - t0 + num(first.time, 0), cut = (end - t0) / span
    const A = clone(last), B = clone(first)
    if (path[0] === 'bones') {
      const fields = path[2] === 'rotate' ? ['angle'] : ['x', 'y'], fallback = path[2] === 'scale' ? 1 : 0
      for (const field of fields) { A[field] = num(A[field], fallback); B[field] = num(B[field], fallback) }
    }
    const controls = { shared: curveControls(A), ...(A.nfCurves || {}) }
    const parts = [0, cut, 1]
    // An overshooting curve can return to the same value at the cut. Add a point so each
    // half remains expressible as Spine's normalised time/value cubic (no division by zero).
    if (A.curve !== 'stepped') for (let i = 0; i < parts.length - 1; i++) {
      if (Object.values(controls).some(c => curveSlice(c, parts[i], parts[i + 1]).degenerate)) {
        parts.splice(i + 1, 0, (parts[i] + parts[i + 1]) / 2); i--
      }
    }
    const out = []
    for (let i = 0; i < parts.length - 1; i++) {
      const slices = Object.fromEntries(Object.entries(controls).map(([name, c]) => [name, curveSlice(c, parts[i], parts[i + 1])]))
      const axes = Object.fromEntries(Object.entries(slices).filter(([name]) => name !== 'shared').map(([name, s]) => [name, s.start]))
      const key = i ? lerpKey(A, B, A.curve === 'stepped' ? 0 : slices.shared.start, A.curve === 'stepped' ? null : axes) : last
      for (const field of CURVE_FIELDS) delete key[field]
      if (A.curve === 'stepped') key.curve = 'stepped'
      else {
        if (A.curve !== undefined) [key.curve, key.c2, key.c3, key.c4] = slices.shared.c
        if (A.nfCurves) key.nfCurves = Object.fromEntries(Object.keys(A.nfCurves).map(name => [name, slices[name].c]))
      }
      const time = t0 + span * parts[i]
      key.time = keyTime(time >= end - 1e-9 ? time - end : time)
      if (i) out.push(key)
    }
    return out
  }

  // Consecutive offset gestures work from the authored keys, not from seam keys generated
  // by the previous gesture. Object identity and the track signature invalidate this after
  // other edits; the cache never enters saved projects, exports, or undo snapshots.
  const offsetOrigins = new WeakMap()

  /**
   * Move keys by `dt` seconds (Spine: drag keys in the dopesheet). A moved key
   * that lands on a key that stayed replaces it. Options:
   *   shift  — Spine's 移位: the keys after the moved ones move with them;
   *   offset — Spine's 偏移 for loops: keys wrap inside 0..end, and the track gets
   *            keys at 0 and at the end with the value at the seam.
   */
  function moveKeys(input, anim, keys, dt, opts) {
    const o = opts || {}
    const json = prepare(input)
    const a = animationOf(json, anim)
    const end = animationEnd(a)
    const moved = []
    const previous = offsetOrigins.get(input)
    const origins = previous && previous.anim === anim && sameTime(previous.end, end) ? new Map(previous.tracks) : new Map()
    for (const g of groupKeys(keys)) {
      let list = trackList(a, g.path)
      if (!list) continue
      const id = JSON.stringify(g.path)
      const last = Math.max(...g.times)
      let going = list.filter((k) => g.times.some((t) => sameTime(k.time, t)) || (o.shift && num(k.time, 0) > last + 1e-4))
      if (o.offset && end > 0) {
        let delta = dt, origin = null
        if (going.length === list.length) {
          const old = origins.get(id)
          const valid = old && old.signature === JSON.stringify(list)
          const source = clone(valid ? old.source : list)
          delta = Math.round(((valid ? old.phase : 0) + dt) * 1e10) / 1e10
          origin = { source, phase: delta }
          list = clone(source); going = list.slice()
        }
        origins.delete(id)
        const remember = () => {
          if (origin) origins.set(id, { ...origin, signature: JSON.stringify(trackList(a, g.path)) })
        }
        if (Math.abs(delta % end) < 1e-9) {
          setTrack(a, g.path, list)
          for (const k of going) moved.push({ path: g.path, time: num(k.time, 0) })
          remember()
          continue
        }
        // a loop: the key at the end is the key at 0 again, so it is dropped and rebuilt
        const hasStart = list.some((k) => sameTime(k.time, 0))
        let ring = list.filter((k) => !(hasStart && sameTime(k.time, end)))
        going = going.filter((k) => ring.includes(k))
        for (const k of going) {
          let t = (num(k.time, 0) + delta) % end
          if (t < 0) t += end
          if (end - t < 1e-4) t = 0
          k.time = keyTime(t)
          moved.push({ path: g.path, time: k.time })
        }
        ring = [...ring.filter((k) => !going.includes(k) && !going.some((m) => sameTime(m.time, k.time))), ...going]
          .sort((x, y) => num(x.time, 0) - num(y.time, 0))
        if (ring.length) {
          // the value at the seam: the key at 0, or between the last key and the first one round the loop
          let seam = ring.find((k) => sameTime(k.time, 0))
          if (!seam) {
            const lastK = ring[ring.length - 1], firstK = ring[0]
            ring.push(...loopSeamKeys(lastK, firstK, end, g.path))
            ring.sort((x, y) => num(x.time, 0) - num(y.time, 0))
            seam = ring.find((k) => sameTime(k.time, 0))
          }
          const atEnd = { ...clone(seam), time: keyTime(end) }
          for (const ck of ['curve', 'c2', 'c3', 'c4', 'nfCurves']) delete atEnd[ck]
          ring.push(atEnd)
          for (const k of ring) if (sameTime(k.time, 0)) delete k.time
        }
        setTrack(a, g.path, ring)
        remember()
        continue
      }
      for (const k of going) {
        const t = keyTime(num(k.time, 0) + dt)
        if (t) k.time = t
        else delete k.time
        moved.push({ path: g.path, time: t })
      }
      const staying = list.filter((k) => !going.includes(k) && !going.some((m) => sameTime(m.time, k.time)))
      setTrack(a, g.path, [...staying, ...going].sort((x, y) => num(x.time, 0) - num(y.time, 0)))
    }
    tidy(json)
    if (o.offset && origins.size) offsetOrigins.set(json, { anim, end, tracks: origins })
    return { json, keys: moved }
  }

  /**
   * Spine's scale keys: the picked keys stretched about `pivot` (seconds) by `factor`, each
   * landing on a frame (`opts.snap`, seconds) - the dopesheet's drag on an end of the selection.
   * Picked keys that land on one frame merge (the later wins); unpicked keys there give way.
   */
  function scaleKeys(input, anim, keys, pivot, factor, opts) {
    const o = opts || {}, snap = o.snap > 0 ? o.snap : 0
    const json = prepare(input)
    const a = animationOf(json, anim)
    const moved = []
    for (const g of groupKeys(keys)) {
      const list = trackList(a, g.path)
      if (!list) continue
      const going = list.filter((k) => g.times.some((t) => sameTime(k.time, t)))
      const placed = new Map()
      for (const k of going) {
        let t = pivot + (num(k.time, 0) - pivot) * factor
        if (snap) t = Math.round(t / snap) * snap
        t = keyTime(t)
        const nk = { ...k }
        if (t) nk.time = t; else delete nk.time
        placed.set(t.toFixed(4), nk)
      }
      const out = [...placed.values()]
      const staying = list.filter((k) => !going.includes(k) && !out.some((m) => sameTime(m.time, k.time)))
      setTrack(a, g.path, [...staying, ...out].sort((x, y) => num(x.time, 0) - num(y.time, 0)))
      for (const k of out) moved.push({ path: g.path, time: num(k.time, 0) })
    }
    return { json: tidy(json), keys: moved }
  }

  /**
   * Spine's 调整: change every selected key of a bone by the same amount instead of keying
   * the frame. `deltas` = { boneName: { rotation, x, y, scaleX, scaleY, shearX, shearY } }
   * in local terms (scale as a difference of local scale).
   */
  function adjustKeys(input, anim, keys, deltas) {
    const json = prepare(input)
    const a = animationOf(json, anim)
    let n = 0
    for (const g of groupKeys(keys)) {
      if (g.path[0] !== 'bones') continue
      const d = deltas[g.path[1]]
      if (!d) continue
      const bone = findBone(json, g.path[1])
      const list = trackList(a, g.path)
      if (!list || !bone) continue
      const kind = g.path[2]
      for (const k of list) {
        if (!g.times.some((t) => sameTime(k.time, t))) continue
        const r3 = (v) => Math.round(v * 1000) / 1000
        if (kind === 'rotate' && d.rotation) { k.angle = r3(num(k.angle, 0) + d.rotation); n++ }
        if (kind === 'translate' && (d.x || d.y)) { k.x = r3(num(k.x, 0) + num(d.x, 0)); k.y = r3(num(k.y, 0) + num(d.y, 0)); n++ }
        if (kind === 'scale' && (d.scaleX || d.scaleY)) {
          const sx0 = num(bone.scaleX, 1) || 1, sy0 = num(bone.scaleY, 1) || 1
          k.x = r3(num(k.x, 1) + num(d.scaleX, 0) / sx0); k.y = r3(num(k.y, 1) + num(d.scaleY, 0) / sy0); n++
        }
        if (kind === 'shear' && (d.shearX || d.shearY)) { k.x = r3(num(k.x, 0) + num(d.shearX, 0)); k.y = r3(num(k.y, 0) + num(d.shearY, 0)); n++ }
      }
    }
    return { json: tidy(json), adjusted: n }
  }

  function deleteKeys(input, anim, keys) {
    const json = prepare(input)
    const a = animationOf(json, anim)
    let n = 0
    for (const g of groupKeys(keys)) {
      const list = trackList(a, g.path)
      if (!list) continue
      const kept = list.filter((k) => !g.times.some((t) => sameTime(k.time, t)))
      n += list.length - kept.length
      setTrack(a, g.path, kept)
    }
    return { json: tidy(json), deleted: n }
  }

  /** Copy keys: values relative to the earliest copied key (Spine: Ctrl+C in the dopesheet). */
  function copyKeys(json, anim, keys) {
    const a = json && json.animations && json.animations[anim]
    if (!a) return []
    const clip = []
    for (const g of groupKeys(keys)) {
      const list = trackList(a, g.path) || []
      for (const k of list) if (g.times.some((t) => sameTime(k.time, t))) clip.push({ path: g.path, time: num(k.time, 0), key: clone(k) })
    }
    const t0 = Math.min(...clip.map((c) => c.time))
    return clip.map((c) => { const key = c.key; delete key.time; return { path: c.path, offset: c.time - t0, key } })
  }

  /** Paste a clip at `time` (Spine: Ctrl+V pastes at the timeline position); same tracks. */
  function pasteKeys(input, anim, clip, time) {
    const json = prepare(input)
    const a = animationOf(json, anim)
    const out = []
    for (const c of clip || []) {
      const list = trackList(a, c.path) || []
      const t = keyTime(num(time, 0) + num(c.offset, 0))
      const key = clone(c.key)
      upsertKey(list, t, key)
      // upsertKey keeps an old curve; a pasted key brings its own
      const i = list.findIndex((k) => sameTime(k.time, t))
      if (i >= 0) {
        for (const ck of ['curve', 'c2', 'c3', 'c4', 'nfCurves']) delete list[i][ck]
        for (const ck of ['curve', 'c2', 'c3', 'c4', 'nfCurves']) if (key[ck] !== undefined) list[i][ck] = key[ck]
      }
      setTrack(a, c.path, list)
      out.push({ path: c.path, time: t })
    }
    return { json: tidy(json), keys: out }
  }

  // what a key track belongs to and what it keys: bone A 平移 -> owner bones/A, kind translate
  const clipOwner = (p) => p[0] === 'deform' ? ['slots', p[2]] : p[0] === 'drawOrder' ? null : [p[0], p[1]]
  const clipKind = (p) => p[0] === 'deform' ? 'deform' : p[0] === 'bones' || p[0] === 'slots' ? p[2] : p[0] === 'path' ? 'path:' + p[2] : p[0]
  const samePath = (a, b) => JSON.stringify(a) === JSON.stringify(b)

  /**
   * A copied clip moved onto other tracks of the same kind (slot_1 附件 -> slot_2 附件, bone A 平移 -> bone B 平移).
   * `target.path`: one track picked in the dopesheet - every copied key of that kind lands on it.
   * `target.owners`: the picked bones / slots / constraints ([['bones', 'B'], ['slots', 's2']]) - each copied
   * owner goes to a picked owner of its sort (one source -> every pick, several -> in order); owners
   * already picked stay where they are. Returns { clip, skipped }.
   */
  function retargetClip(input, clip, target) {
    const src = clip || []
    if (!target) return { clip: src, skipped: 0 }
    if (target.path) {
      const tp = target.path, kind = clipKind(tp)
      if (tp[0] === 'drawOrder') { const out = src.filter((c) => c.path[0] === 'drawOrder'); return { clip: out, skipped: src.length - out.length } }
      // a mesh's keys only fit the same mesh (its vertex list)
      const fits = src.filter((c) => clipKind(c.path) === kind && c.path[0] === tp[0] && (kind !== 'deform' || c.path[3] === tp[3]))
      // keys from several owners would land on one frame of one track: the first owner's keys go
      const first = fits.length ? JSON.stringify(clipOwner(fits[0].path)) : null
      const out = fits.filter((c) => JSON.stringify(clipOwner(c.path)) === first).map((c) => ({ ...c, path: tp.slice() }))
      return { clip: out, skipped: src.length - out.length }
    }
    const owners = (target.owners || []).filter(Boolean)
    if (!owners.length) return { clip: src, skipped: 0 }
    const json = input && input.skins && src.some((c) => c.path[0] === 'deform') ? prepare(input) : null
    const hasAtt = (skin, slot, att) => !json || json.skins.some((s) => s.name === skin && s.attachments[slot] && s.attachments[slot][att])
    const sources = []
    for (const c of src) { const o = clipOwner(c.path); if (o && !sources.some((s) => samePath(s, o))) sources.push(o) }
    const map = new Map() // source owner id -> target owners
    for (const sort of [...new Set(sources.map((o) => o[0]))]) {
      const from = sources.filter((o) => o[0] === sort), to = owners.filter((o) => o[0] === sort)
      if (!to.length || from.every((o) => to.some((t) => samePath(t, o)))) continue // nothing of this sort picked, or already there
      if (from.length === 1) map.set(JSON.stringify(from[0]), to)
      else from.forEach((o, i) => map.set(JSON.stringify(o), to[i] ? [to[i]] : []))
    }
    const out = []
    let skipped = 0
    for (const c of src) {
      const o = clipOwner(c.path), to = o && map.get(JSON.stringify(o))
      if (!to) { out.push(c); continue }
      if (!to.length) { skipped++; continue }
      for (const t of to) {
        if (c.path[0] === 'deform') {
          // a mesh's keys only fit the same mesh in the other slot
          if (!hasAtt(c.path[1], t[1], c.path[3])) { skipped++; continue }
          out.push({ ...c, path: ['deform', c.path[1], t[1], c.path[3]] })
        } else out.push({ ...c, path: [...t, ...c.path.slice(2)] })
      }
    }
    return { clip: out, skipped }
  }

  /** Interpolation from a key to the next: 'linear', 'stepped' or 'ease' (Spine's bezier presets). */
  function setKeyCurve(input, anim, keys, kind) {
    const json = prepare(input)
    const a = animationOf(json, anim)
    for (const g of groupKeys(keys)) {
      if (g.path[0] === 'events') continue // events fire, they have no curve
      const list = trackList(a, g.path)
      if (!list) continue
      for (const k of list) {
        if (!g.times.some((t) => sameTime(k.time, t))) continue
        for (const ck of ['curve', 'c2', 'c3', 'c4', 'nfCurves']) delete k[ck]
        if (kind === 'stepped') k.curve = 'stepped'
        else if (kind === 'ease') { k.curve = 0.25; k.c2 = 0; k.c3 = 0.75; k.c4 = 1 }
      }
    }
    return { json: tidy(json) }
  }

  /**
   * Spine 3.8 key curve: a bezier from the key to the next one in normalised
   * space, handles (cx1, cy1) and (cx2, cy2); stored as curve / c2 / c3 / c4.
   */
  function setKeyBezier(input, anim, keys, c) {
    const json = prepare(input)
    const a = animationOf(json, anim)
    const r4 = (v) => Math.round(v * 10000) / 10000
    const [c1, c2, c3, c4] = [Math.min(1, Math.max(0, num(c[0], 0))), num(c[1], 0), Math.min(1, Math.max(0, num(c[2], 1))), num(c[3], 1)]
    const linear = Math.abs(c1) < 1e-4 && Math.abs(c2) < 1e-4 && Math.abs(c3 - 1) < 1e-4 && Math.abs(c4 - 1) < 1e-4
    for (const g of groupKeys(keys)) {
      if (g.path[0] === 'events') continue // events fire, they have no curve
      const list = trackList(a, g.path)
      if (!list) continue
      for (const k of list) {
        if (!g.times.some((t) => sameTime(k.time, t))) continue
        for (const ck of ['curve', 'c2', 'c3', 'c4', 'nfCurves']) delete k[ck]
        if (!linear) { k.curve = r4(c1); k.c2 = r4(c2); k.c3 = r4(c3); k.c4 = r4(c4) }
      }
    }
    return { json: tidy(json) }
  }

  /** { kind: 'linear' | 'stepped' | 'bezier', c: [cx1, cy1, cx2, cy2] } of a key. */
  function keyBezier(json, anim, key) {
    const a = json && json.animations && json.animations[anim]
    const list = a && trackList(a, key.path)
    const k = list && list.find((x) => sameTime(x.time, key.time))
    if (k?.nfCurves) return { kind: 'bezier', c: clone(k.nfCurves.x || k.nfCurves.y) }
    if (!k || k.curve === undefined) return { kind: 'linear', c: [0, 0, 1, 1] }
    if (k.curve === 'stepped') return { kind: 'stepped', c: [0, 0, 1, 1] }
    return { kind: 'bezier', c: [num(k.curve, 0), num(k.c2, 0), num(k.c3, 1), num(k.c4, 1)] }
  }

  /** The time of the key after `key` on its track (the curve runs from one to the other), or null. */
  function nextKeyTime(json, anim, key) {
    const a = json && json.animations && json.animations[anim]
    const list = a && trackList(a, key.path)
    if (!list) return null
    const later = list.map((k) => num(k.time, 0)).filter((t) => t > num(key.time, 0) + 1e-4).sort((x, y) => x - y)
    return later.length ? later[0] : null
  }

  function keyCurve(json, anim, key) {
    const a = json && json.animations && json.animations[anim]
    const list = a && trackList(a, key.path)
    const k = list && list.find((x) => sameTime(x.time, key.time))
    if (k?.nfCurves) return 'ease'
    if (!k || k.curve === undefined) return 'linear'
    return k.curve === 'stepped' ? 'stepped' : 'ease'
  }

  // ---------------------------------------------------------------- skins

  function createSkin(input, name, opts) {
    const json = prepare(input)
    const n = String(name || '').trim() || fail('皮肤名称不能为空')
    if (findSkin(json, n)) fail(`皮肤已存在：${n}`)
    const o = opts || {}
    const skin = { name: n, attachments: {} }
    if (o.copyFrom) {
      const src = requireSkin(json, o.copyFrom)
      skin.attachments = clone(src.attachments)
      for (const k of ['bones', ...CONSTRAINT_KINDS]) if (Array.isArray(src[k])) skin[k] = src[k].slice()
      // linked meshes that pointed into the source skin now point into the copy
      for (const slot of Object.keys(skin.attachments)) {
        for (const att of Object.values(skin.attachments[slot])) {
          if (att && att.type === 'linkedmesh' && att.skin === o.copyFrom) att.skin = n
        }
      }
      for (const anim of Object.values(json.animations)) {
        if (anim.deform && anim.deform[o.copyFrom]) anim.deform[n] = clone(anim.deform[o.copyFrom])
      }
    }
    json.skins.push(skin)
    return { json: tidy(json), skin: n }
  }

  function renameSkin(input, name, next) {
    const json = prepare(input)
    const to = String(next || '').trim() || fail('名称不能为空')
    if (name === 'default') fail('default 皮肤不能改名')
    const skin = requireSkin(json, name)
    if (to === name) return { json: tidy(json) }
    if (findSkin(json, to)) fail(`皮肤已存在：${to}`)
    skin.name = to
    forEachAttachment(json, (att) => { if (att && att.type === 'linkedmesh' && att.skin === name) att.skin = to })
    for (const anim of Object.values(json.animations)) {
      if (anim.deform && anim.deform[name]) { anim.deform[to] = anim.deform[name]; delete anim.deform[name] }
    }
    return { json: tidy(json), skin: to }
  }

  function deleteSkin(input, name) {
    return deleteSkins(input, [name])
  }

  /** Delete a selected skin group atomically; links from surviving skins must stay valid. */
  function deleteSkins(input, names) {
    const json = prepare(input)
    const gone = new Set(names)
    if (gone.has('default')) fail('default 皮肤不能删除')
    for (const name of gone) requireSkin(json, name)
    let linked = null
    forEachAttachment(json, (att, at) => {
      if (!gone.has(at.skin.name) && att && att.type === 'linkedmesh' && gone.has(att.skin || 'default')) linked = at
    })
    if (linked) fail(`皮肤「${linked.skin.name}」的「${linked.name}」链接着这个皮肤`)
    json.skins = json.skins.filter((s) => !gone.has(s.name))
    for (const anim of Object.values(json.animations)) if (anim.deform) for (const name of gone) delete anim.deform[name]
    return { json: tidy(json) }
  }

  /** Copy one slot's attachment into another skin (same slot, same key). */
  function copyAttachmentToSkin(input, fromSkin, slot, name, toSkin) {
    const json = prepare(input)
    const src = requireSkin(json, fromSkin)
    const dst = requireSkin(json, toSkin)
    if (fromSkin === toSkin) fail('同一个皮肤')
    const att = src.attachments[slot] && src.attachments[slot][name]
    if (!att) fail(`找不到附件：${name}`)
    let copy
    if (att.type === 'mesh') {
      // Spine's way: a linked mesh shares the shape, weights and deform keys of
      // the original and may draw another image
      copy = { type: 'linkedmesh', parent: name, path: att.path || name }
      if (fromSkin !== 'default') copy.skin = fromSkin
      for (const k of ['width', 'height', 'color']) if (att[k] !== undefined) copy[k] = att[k]
    } else {
      copy = clone(att)
      if (copy.type === 'linkedmesh' && !copy.skin && fromSkin !== 'default') copy.skin = fromSkin
    }
    dst.attachments[slot] = dst.attachments[slot] || {}
    dst.attachments[slot][name] = copy
    return { json: tidy(json) }
  }

  /**
   * Spine's attachment 复制, in the same slot and skin, named like Spine (`arm` -> `arm2`).
   * A mesh copies two ways: an independent mesh with its own vertices (opts.animation also
   * copies its deform keys), or with opts.linked a linked mesh that uses the original's
   * vertices and deform keys and may draw another image. A linked copy of a linked mesh
   * links to the same source mesh.
   */
  function duplicateAttachment(input, skin, slot, name, opts) {
    const o = opts || {}
    const json = prepare(input)
    const map = attachmentsOf(json, skin, slot) || fail('这个皮肤里没有该插槽的附件')
    const att = map[name] || fail(`找不到附件：${name}`)
    const type = att.type || 'region'
    const taken = new Set()
    for (const sk of json.skins) for (const k of Object.keys(sk.attachments[slot] || {})) taken.add(k)
    const next = uniqueName(taken, name)
    let copy
    if (o.linked) {
      if (type !== 'mesh' && type !== 'linkedmesh') fail('只有网格能做链接网格')
      const parent = type === 'linkedmesh' ? att.parent : name
      const parentSkin = type === 'linkedmesh' ? att.skin || 'default' : skin
      copy = { type: 'linkedmesh', parent, path: att.path || name }
      if (parentSkin !== 'default') copy.skin = parentSkin
      for (const k of ['width', 'height', 'color']) if (att[k] !== undefined) copy[k] = att[k]
    } else {
      copy = clone(att)
      // the copy keeps drawing the same image under its new name
      if (type !== 'boundingbox' && type !== 'path' && type !== 'point' && type !== 'clipping' && !copy.path) copy.path = name
    }
    map[next] = copy
    let keys = 0
    if (!o.linked && o.animation && type === 'mesh') {
      for (const a of Object.values(json.animations || {})) {
        const d = a.deform && a.deform[skin] && a.deform[skin][slot]
        if (d && Array.isArray(d[name]) && d[name].length) { d[next] = clone(d[name]); keys += d[name].length }
      }
    }
    return { json: tidy(json), attachment: next, keys }
  }

  /** Whether a mesh has deform keys in any animation (its 复制 asks about them, like Spine). */
  function hasDeformKeys(json, skin, slot, name) {
    for (const a of Object.values(json.animations || {})) {
      const d = a.deform && a.deform[skin] && a.deform[skin][slot]
      if (d && Array.isArray(d[name]) && d[name].length) return true
    }
    return false
  }

  // ---------------------------------------------------------------- events (Spine 3.8)
  //
  // The skeleton lists its events with their values ("events": { name: { int, float, string,
  // audio, volume, balance } }, defaults left out); an animation keys them in "events":
  // [{ time, name }] (a key may carry its own values; ours use the event's).

  const EVENT_DEFAULTS = { int: 0, float: 0, string: '', audio: '', volume: 1, balance: 0 }

  function createEvent(input, name) {
    const json = prepare(input)
    json.events = json.events && typeof json.events === 'object' ? json.events : {}
    const n = uniqueName(new Set(Object.keys(json.events)), String(name || '').trim() || 'event', true)
    json.events[n] = {}
    return { json: tidy(json), event: n }
  }

  function setEventProps(input, name, props) {
    const json = prepare(input)
    const e = (json.events || {})[name] || fail(`找不到事件：${name}`)
    for (const k of Object.keys(EVENT_DEFAULTS)) {
      if (props[k] === undefined) continue
      let v = props[k]
      if (k === 'int') v = Math.round(num(v, 0))
      else if (k === 'string' || k === 'audio') v = String(v == null ? '' : v)
      else { v = num(v, NaN); if (!Number.isFinite(v)) fail(`${k} 不是数字`) }
      if (v === EVENT_DEFAULTS[k]) delete e[k]
      else e[k] = v
    }
    if (!e.audio) { delete e.volume; delete e.balance }
    return { json: tidy(json) }
  }

  function renameEvent(input, name, next) {
    const json = prepare(input)
    const to = String(next || '').trim() || fail('名称不能为空')
    const events = json.events || {}
    if (!events[name]) fail(`找不到事件：${name}`)
    if (to === name) return { json: tidy(json), event: name }
    if (events[to]) fail(`已有事件：${to}`)
    json.events = Object.fromEntries(Object.entries(events).map(([k, v]) => [k === name ? to : k, v]))
    for (const a of Object.values(json.animations)) for (const k of Array.isArray(a.events) ? a.events : []) if (k.name === name) k.name = to
    return { json: tidy(json), event: to }
  }

  /** Delete an event and its keys in every animation. */
  function deleteEvent(input, name) {
    const json = prepare(input)
    if (!(json.events || {})[name]) fail(`找不到事件：${name}`)
    delete json.events[name]
    let keys = 0
    for (const a of Object.values(json.animations)) {
      if (!Array.isArray(a.events)) continue
      const kept = a.events.filter((k) => k.name !== name)
      keys += a.events.length - kept.length
      if (kept.length) a.events = kept
      else delete a.events
    }
    return { json: tidy(json), keys }
  }

  /** Spine's event key: the event fires at `time` with its values. */
  function keyEvent(input, anim, name, time, props) {
    const json = prepare(input)
    if (!(json.events || {})[name]) fail(`找不到事件：${name}`)
    const a = animationOf(json, anim)
    const t = keyTime(time)
    const list = Array.isArray(a.events) ? a.events : []
    let key = list.find((k) => k.name === name && sameTime(k.time, t))
    if (!key) {
      key = t ? { time: t, name } : { name }
      list.push(key)
      list.sort((x, y) => num(x.time, 0) - num(y.time, 0))
    }
    for (const k of ['int', 'float', 'string', 'volume', 'balance']) if (props && props[k] !== undefined) {
      const value = k === 'string' ? String(props[k]) : Number(props[k])
      if (k !== 'string' && !Number.isFinite(value)) fail('事件参数必须是有限数字')
      key[k] = k === 'int' ? Math.round(value) : k === 'volume' ? Math.max(0, Math.min(1, value)) : k === 'balance' ? Math.max(-1, Math.min(1, value)) : value
    }
    a.events = list
    return { json: tidy(json) }
  }

  /** Bones / constraints that only exist while a skin is active (Spine 3.8 "skin required"). */
  function setSkinMembership(input, skinName, kind, name, on) {
    const json = prepare(input)
    const skin = requireSkin(json, skinName)
    if (kind === 'bones') requireBone(json, name)
    else if (!findConstraint(json, kind, name)) fail(`找不到约束：${name}`)
    const list = Array.isArray(skin[kind]) ? skin[kind] : []
    const has = list.includes(name)
    if (on && !has) list.push(name)
    if (!on && has) list.splice(list.indexOf(name), 1)
    skin[kind] = list
    const used = json.skins.some((s) => Array.isArray(s[kind]) && s[kind].includes(name))
    const item = kind === 'bones' ? findBone(json, name) : findConstraint(json, kind, name)
    if (used) item.skin = true
    else delete item.skin
    return { json: tidy(json) }
  }

  // ---------------------------------------------------------------- constraints

  function checkTargetCycle(json, bones, target) {
    for (const b of bones) {
      if (b === target) fail('目标骨骼不能是被约束的骨骼')
      if (isDescendant(json, target, b)) fail(`目标「${target}」是「${b}」的子骨骼，会循环`)
    }
  }

  /**
   * IK with one bone, or two where the second is a child of the first.
   * `target` may be omitted together with `targetAt` ({x,y} in the parent's
   * local space of the new target, usually root) to create a target bone.
   */
  function createIk(input, opts) {
    const json = prepare(input)
    const o = opts || {}
    const bones = (o.bones || []).map((b) => requireBone(json, b).name)
    if (bones.length < 1 || bones.length > 2) fail('IK 需要 1 或 2 根骨骼')
    if (bones.length === 2 && findBone(json, bones[1]).parent !== bones[0]) fail('第二根骨骼必须是第一根的子骨骼')
    const takenC = constraintNames(json)
    const name = o.name ? String(o.name).trim() : uniqueName(takenC, `${bones[bones.length - 1]}_ik`, true)
    if (takenC.has(name)) fail(`约束名已存在：${name}`)
    let target = o.target
    let createdTarget = null
    if (!target) {
      const parent = o.targetParent || json.bones[0].name
      requireBone(json, parent)
      target = uniqueName(new Set(json.bones.map((b) => b.name)), `${bones[bones.length - 1]}_target`, true)
      const at = o.targetAt || { x: 0, y: 0 }
      const tb = { name: target, parent }
      if (round(num(at.x, 0))) tb.x = round(num(at.x, 0))
      if (round(num(at.y, 0))) tb.y = round(num(at.y, 0))
      json.bones.push(tb)
      createdTarget = target
    }
    requireBone(json, target)
    checkTargetCycle(json, bones, target)
    const c = { name, order: nextOrder(json), bones, target }
    if (num(o.mix, 1) !== 1) c.mix = num(o.mix, 1)
    if (num(o.softness, 0)) c.softness = num(o.softness, 0)
    if (o.bendPositive === false) c.bendPositive = false
    if (o.compress) c.compress = true
    if (o.stretch) c.stretch = true
    if (o.uniform) c.uniform = true
    json.ik.push(c)
    return { json: tidy(json), constraint: name, target, createdTarget }
  }

  const TRANSFORM_DEFAULTS = {
    rotation: 0, x: 0, y: 0, scaleX: 0, scaleY: 0, shearY: 0,
    rotateMix: 1, translateMix: 1, scaleMix: 1, shearMix: 1, local: false, relative: false,
  }

  function createTransform(input, opts) {
    const json = prepare(input)
    const o = opts || {}
    const bones = [...new Set((o.bones || []).map((b) => requireBone(json, b).name))]
    if (!bones.length) fail('至少选一根被约束的骨骼')
    const target = requireBone(json, o.target || fail('需要目标骨骼')).name
    checkTargetCycle(json, bones, target)
    const takenC = constraintNames(json)
    const name = o.name ? String(o.name).trim() : uniqueName(takenC, `${bones[0]}_transform`, true)
    if (takenC.has(name)) fail(`约束名已存在：${name}`)
    const c = { name, order: nextOrder(json), bones, target }
    for (const [k, d] of Object.entries(TRANSFORM_DEFAULTS)) {
      if (o[k] === undefined) continue
      const v = typeof d === 'boolean' ? !!o[k] : num(o[k], d)
      if (v !== d) c[k] = v
    }
    json.transform.push(c)
    return { json: tidy(json), constraint: name }
  }

  /**
   * Offsets that keep `bone` where it is when a world (non-local, absolute)
   * transform constraint to `target` is switched on — Spine 3.8
   * applyAbsoluteWorld solved for the offsets. Both are setup world matrices.
   */
  function transformOffsets(bone, target) {
    const deg = 180 / Math.PI
    const norm = (v) => ((v % 360) + 540) % 360 - 180
    const [x, y] = toLocal(target, bone.worldX, bone.worldY)
    const rot = norm((Math.atan2(bone.c, bone.a) - Math.atan2(target.c, target.a)) * deg)
    const shear = norm(((Math.atan2(bone.d, bone.b) - Math.atan2(bone.c, bone.a))
      - (Math.atan2(target.d, target.b) - Math.atan2(target.c, target.a))) * deg)
    const r3 = (v) => Math.round(v * 1000) / 1000
    return {
      rotation: r3(rot),
      x: round(x),
      y: round(y),
      scaleX: r3(Math.hypot(bone.a, bone.c) - Math.hypot(target.a, target.c)),
      scaleY: r3(Math.hypot(bone.b, bone.d) - Math.hypot(target.b, target.d)),
      shearY: r3(shear),
    }
  }

  const IK_PROPS = { mix: 1, softness: 0, bendPositive: true, compress: false, stretch: false, uniform: false }

  // Spine 3.8 path constraint: bones follow a path attachment in the target slot
  const PATH_DEFAULTS = { positionMode: 'percent', spacingMode: 'length', rotateMode: 'tangent', rotation: 0, position: 0, spacing: 0, rotateMix: 1, translateMix: 1 }
  const PATH_MODES = { positionMode: ['fixed', 'percent'], spacingMode: ['length', 'fixed', 'percent'], rotateMode: ['tangent', 'chain', 'chainScale'] }

  /** The bones that place a slot's path: the slot's bone, or the weight bones of a weighted path. */
  function pathTargetBones(json, slotName) {
    const s = findSlot(json, slotName)
    const out = new Set(s ? [s.bone] : [])
    for (const skin of json.skins) for (const att of Object.values(skin.attachments[slotName] || {})) {
      if (att && att.type === 'path') for (const i of weightBones(att)) if (json.bones[i]) out.add(json.bones[i].name)
    }
    return out
  }

  function checkPathCycle(json, bones, slotName) {
    for (const t of pathTargetBones(json, slotName)) {
      for (const b of bones) if (t === b || isDescendant(json, t, b)) fail(`路径所在的骨骼「${t}」跟着「${b}」动，会循环`)
    }
  }

  /** Path bones in tree order, parent first (Spine): the first one sits at the start of the path. */
  function treeOrder(json, bones) {
    const at = new Map(json.bones.map((b, i) => [b.name, i]))
    return bones.slice().sort((a, b) => at.get(a) - at.get(b))
  }

  function hasPath(json, slotName) {
    return json.skins.some((sk) => Object.values(sk.attachments[slotName] || {}).some((a) => a && a.type === 'path'))
  }

  /** Bones that follow the path in `target` (a slot holding a path attachment), Spine's 新建路径约束. */
  function createPathConstraint(input, opts) {
    const json = prepare(input)
    const o = opts || {}
    const bones = treeOrder(json, [...new Set((o.bones || []).map((b) => requireBone(json, b).name))])
    if (!bones.length) fail('至少选一根被约束的骨骼')
    const target = requireSlot(json, o.target || fail('需要路径所在的插槽')).name
    if (!hasPath(json, target)) fail(`插槽「${target}」里没有路径`)
    checkPathCycle(json, bones, target)
    const takenC = constraintNames(json)
    const name = o.name ? String(o.name).trim() : uniqueName(takenC, `${bones[0]}_path`, true)
    if (takenC.has(name)) fail(`约束名已存在：${name}`)
    const c = { name, order: nextOrder(json), bones, target }
    for (const [k, d] of Object.entries(PATH_DEFAULTS)) {
      if (o[k] === undefined) continue
      const v = typeof d === 'string' ? String(o[k]) : num(o[k], d)
      if (v !== d) c[k] = v
    }
    json.path.push(c)
    return { json: tidy(json), constraint: name }
  }

  function setConstraintProps(input, kind, name, props) {
    const json = prepare(input)
    if (!CONSTRAINT_KINDS.includes(kind)) fail('不认识的约束')
    const c = findConstraint(json, kind, name) || fail(`找不到约束：${name}`)
    const defs = kind === 'ik' ? IK_PROPS : kind === 'path' ? PATH_DEFAULTS : TRANSFORM_DEFAULTS
    for (const [k, d] of Object.entries(defs)) {
      if (props[k] === undefined) continue
      if (typeof d === 'string') {
        const v = String(props[k])
        if (!PATH_MODES[k].includes(v)) fail(`${k} 不对：${v}`)
        if (v === d) delete c[k]
        else c[k] = v
        continue
      }
      const v = typeof d === 'boolean' ? !!props[k] : num(props[k], NaN)
      if (typeof d !== 'boolean' && !Number.isFinite(v)) fail(`${k} 不是数字`)
      if (v === d) delete c[k]
      else c[k] = v
    }
    if (kind === 'path' && props.target !== undefined && props.target !== c.target) {
      const t = requireSlot(json, props.target).name
      if (!hasPath(json, t)) fail(`插槽「${t}」里没有路径`)
      checkPathCycle(json, c.bones, t)
      c.target = t
    } else if (props.target !== undefined && props.target !== c.target) {
      requireBone(json, props.target)
      checkTargetCycle(json, c.bones, props.target)
      c.target = props.target
    }
    if (props.bones !== undefined) {
      const bones = [...new Set(props.bones.map((b) => requireBone(json, b).name))]
      if (!bones.length) fail('至少选一根被约束的骨骼')
      if (kind === 'ik') {
        if (bones.length > 2) fail('IK 需要 1 或 2 根骨骼')
        if (bones.length === 2 && findBone(json, bones[1]).parent !== bones[0]) fail('第二根骨骼必须是第一根的子骨骼')
      }
      if (kind === 'path') checkPathCycle(json, bones, c.target)
      else checkTargetCycle(json, bones, c.target)
      c.bones = kind === 'path' ? treeOrder(json, bones) : bones
    }
    if (props.order !== undefined) {
      // move to a position in the shared constraint order, renumbering the rest
      const all = []
      for (const k of CONSTRAINT_KINDS) for (const x of json[k]) all.push(x)
      all.sort((a, b) => num(a.order, 0) - num(b.order, 0))
      all.splice(all.indexOf(c), 1)
      all.splice(Math.max(0, Math.min(all.length, Math.round(num(props.order, 0)))), 0, c)
      all.forEach((x, i) => { x.order = i })
    }
    return { json: tidy(json) }
  }

  function renameConstraint(input, kind, name, next) {
    const json = prepare(input)
    const to = String(next || '').trim() || fail('名称不能为空')
    const c = findConstraint(json, kind, name) || fail(`找不到约束：${name}`)
    if (to === name) return { json: tidy(json) }
    if (constraintNames(json).has(to)) fail(`约束名已存在：${to}`)
    c.name = to
    for (const skin of json.skins) if (Array.isArray(skin[kind])) skin[kind] = skin[kind].map((x) => (x === name ? to : x))
    for (const anim of Object.values(json.animations)) {
      if (anim[kind] && anim[kind][name]) { anim[kind][to] = anim[kind][name]; delete anim[kind][name] }
    }
    return { json: tidy(json), constraint: to }
  }

  function deleteConstraint(input, kind, name) {
    const json = prepare(input)
    if (!findConstraint(json, kind, name)) fail(`找不到约束：${name}`)
    json[kind] = json[kind].filter((c) => c.name !== name)
    for (const skin of json.skins) if (Array.isArray(skin[kind])) skin[kind] = skin[kind].filter((x) => x !== name)
    for (const anim of Object.values(json.animations)) if (anim[kind]) delete anim[kind][name]
    return { json: tidy(json) }
  }

  /**
   * One-click solve order. A constraint must run after every constraint that
   * moves (directly or through a parent) its target or an ancestor of the bones
   * it drives: e.g. a transform that carries an IK target runs before that IK, an
   * IK on the shoulder before the IK on the forearm. Two constraints driving the
   * same bone keep their current relative order (the later one wins, so that is
   * the user's call), and so does everything unrelated. Cycles cannot be solved;
   * they keep their current order and are reported.
   */
  function autoOrderConstraints(input) {
    const json = prepare(input)
    const parent = new Map(json.bones.map((b) => [b.name, b.parent || null]))
    const ancestors = (b) => {
      const out = []
      let x = parent.get(b)
      while (x) { out.push(x); x = parent.get(x) }
      return out
    }
    const slotBone = new Map(json.slots.map((x) => [x.name, x.bone]))
    const all = []
    for (const kind of CONSTRAINT_KINDS) for (const c of json[kind]) all.push({ kind, c })
    all.sort((a, b) => num(a.c.order, 0) - num(b.c.order, 0))
    const writes = all.map((x) => new Set((x.c.bones || []).flatMap((b) => branch(json, b))))
    const owns = all.map((x) => new Set(x.c.bones || []))
    const reads = all.map((x) => {
      const targets = []
      if (x.kind === 'path') {
        targets.push(slotBone.get(x.c.target))
        // a weighted path is placed by its weight bones, not by the slot bone
        for (const skin of json.skins) {
          for (const att of Object.values(skin.attachments[x.c.target] || {})) {
            for (const i of weightBones(att)) if (json.bones[i]) targets.push(json.bones[i].name)
          }
        }
      } else targets.push(x.c.target)
      const set = new Set()
      for (const t of targets) if (t) { set.add(t); for (const a of ancestors(t)) set.add(a) }
      for (const b of x.c.bones || []) for (const a of ancestors(b)) set.add(a)
      for (const b of owns[all.indexOf(x)] || []) set.delete(b)
      return set
    })
    const n = all.length
    const before = all.map(() => new Set())
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j) continue
        let dep = false
        for (const b of reads[i]) if (writes[j].has(b)) { dep = true; break }
        // same bone driven twice: keep the current order between the two
        if (!dep && j < i) for (const b of owns[i]) if (owns[j].has(b)) { dep = true; break }
        if (dep) before[i].add(j)
      }
    }
    const placed = []
    const done = new Set()
    const cycles = []
    while (placed.length < n) {
      let pick = -1
      for (let i = 0; i < n; i++) {
        if (done.has(i)) continue
        if ([...before[i]].every((j) => done.has(j))) { pick = i; break }
      }
      if (pick < 0) {
        pick = [...Array(n).keys()].find((i) => !done.has(i))
        cycles.push(all[pick].c.name)
      }
      done.add(pick)
      placed.push(pick)
    }
    let changed = 0
    placed.forEach((i, pos) => {
      if (i !== pos) changed++
      all[i].c.order = pos
    })
    return { json: tidy(json), changed, cycles, order: placed.map((i) => all[i].c.name) }
  }

  /** Key a constraint's mixes at `time` (IK: mix/softness/bendPositive; transform: the four mixes). */
  function keyConstraint(input, anim, kind, name, time, values) {
    const json = prepare(input)
    const c = findConstraint(json, kind, name) || fail(`找不到约束：${name}`)
    const a = animationOf(json, anim)
    if (kind === 'path') {
      // three timelines (Spine 3.8): position, spacing, mix (rotate + translate); only the given ones are keyed
      const v = values || {}
      a.path = a.path || {}
      const tl = (a.path[name] = a.path[name] && !Array.isArray(a.path[name]) ? a.path[name] : {})
      const r4 = (x) => Math.round(x * 10000) / 10000
      if (v.position !== undefined) { tl.position = tl.position || []; upsertKey(tl.position, time, { position: r4(num(v.position, 0)) }) }
      if (v.spacing !== undefined) { tl.spacing = tl.spacing || []; upsertKey(tl.spacing, time, { spacing: r4(num(v.spacing, 0)) }) }
      if (v.rotateMix !== undefined || v.translateMix !== undefined) {
        tl.mix = tl.mix || []
        upsertKey(tl.mix, time, { rotateMix: r4(num(v.rotateMix, num(c.rotateMix, 1))), translateMix: r4(num(v.translateMix, num(c.translateMix, 1))) })
      }
      return { json: tidy(json) }
    }
    a[kind] = a[kind] || {}
    a[kind][name] = a[kind][name] || []
    const v = values || {}
    const key = {}
    if (kind === 'ik') {
      const mix = num(v.mix, num(c.mix, 1))
      if (mix !== 1) key.mix = mix
      const soft = num(v.softness, num(c.softness, 0))
      if (soft) key.softness = soft
      const bend = v.bendPositive !== undefined ? !!v.bendPositive : c.bendPositive !== false
      if (!bend) key.bendPositive = false
      // 3.8 keys compress / stretch too (uniform is setup only)
      if (v.compress !== undefined ? !!v.compress : !!c.compress) key.compress = true
      if (v.stretch !== undefined ? !!v.stretch : !!c.stretch) key.stretch = true
    } else if (kind === 'transform') {
      for (const k of ['rotateMix', 'translateMix', 'scaleMix', 'shearMix']) {
        const m = num(v[k], num(c[k], 1))
        if (m !== 1) key[k] = m
      }
    } else fail('只支持 IK 和变换约束')
    upsertKey(a[kind][name], time, key)
    return { json: tidy(json) }
  }

  // ---------------------------------------------------------------- animations

  function createAnimation(input, name) {
    const json = prepare(input)
    const taken = new Set(Object.keys(json.animations))
    const n = String(name || '').trim() || uniqueName(taken, 'animation', true)
    if (taken.has(n)) fail(`动画已存在：${n}`)
    json.animations[n] = {}
    return { json: tidy(json), animation: n }
  }

  function renameAnimation(input, name, next) {
    const json = prepare(input)
    const to = String(next || '').trim() || fail('名称不能为空')
    animationOf(json, name)
    if (to === name) return { json: tidy(json), animation: to }
    if (json.animations[to]) fail(`动画已存在：${to}`)
    // keep the key order of the object (= list order in the tree)
    const out = {}
    for (const [k, v] of Object.entries(json.animations)) out[k === name ? to : k] = v
    json.animations = out
    return { json: tidy(json), animation: to }
  }

  function deleteAnimation(input, name) {
    const json = prepare(input)
    animationOf(json, name)
    delete json.animations[name]
    return { json: tidy(json) }
  }

  // Scale timestamps in a duplicate, never splice the track. In particular,
  // simultaneous events must survive and curves stay in segment-local space.
  // Offer a single unambiguous body pulse, never an arbitrary limb. A rig
  // with several plausible controllers needs a more specific user selection.
  function poseControls(json, name) {
    const anim = json.animations?.[name], roots = new Set((json.bones || []).filter(b => !b.parent).map(b => b.name))
    const slots = json.slots || [], lights = []
    const body = new Set(slots.filter(s => !s.blend || s.blend === 'normal').map(s => s.bone))
    const peaks = []
    for (const b of json.bones || []) {
      if (b.parent && !roots.has(b.parent)) continue
      const keys = anim?.bones?.[b.name]?.scale
      if (!body.has(b.name) || !Array.isArray(keys) || keys.length < 3) continue
      if (!keys.every(k => Number.isFinite(k.x) && k.x === k.y && k.x > 0 && k.x <= 1.6)) continue
      if ((keys[0].time || 0) !== 0 || keys[0].x !== 1 || keys.at(-1).x !== 1) continue
      const peak = Math.max(...keys.map(k => k.x)), index = keys.findIndex(k => k.x === peak)
      if (peak <= 1 || peak >= 1.6 || keys.filter(k => k.x === peak).length !== 1) continue
      peaks.push({ bone: b.name, index, peak, frame: Math.round(keys[index].time * 30) })
    }
    // Only additive light *behind* the body is eligible. Keep foreground
    // glints, ordinary slots, colour channels and attachment switches intact.
    for (const s of slots) {
      if (s.blend !== 'additive') break
      if (!/backlight|back_glow|背光|底光/i.test(s.name)) continue
      const colors = anim?.slots?.[s.name]?.color
      if (!colors?.length || !colors.every(k => /^[0-9a-f]{8}$/i.test(k.color)) || (colors[0].time || 0) !== 0) return { pulse: peaks.length === 1 ? peaks[0] : null, lights: [] }
      lights.push(s.name)
    }
    return { pulse: peaks.length === 1 ? peaks[0] : null, lights }
  }

  function poseCopy(input, name, action) {
    const { pulse, lights } = poseControls(input, name)
    const out = duplicateAnimation(input, name), anim = out.json.animations[out.animation]
    const percent = action?.percent
    if (action?.mode === 'bounce' && pulse && Number.isSafeInteger(percent) && percent >= 105 && percent <= 160) {
      const k = anim.bones[pulse.bone].scale[pulse.index]
      if (k.x !== pulse.peak || percent / 100 <= k.x || percent / 100 - k.x > .301) fail('弹起幅度超出当前动作可调范围')
      k.x = k.y = percent / 100
      return { ...out, keys: 1, frame: pulse.frame, percent }
    }
    if (action?.mode === 'backlight' && lights.length && Number.isSafeInteger(percent) && percent >= 15 && percent <= 75) {
      let keys = 0
      for (const slot of lights) for (const k of anim.slots[slot].color) {
        const value = parseInt(k.color.slice(6), 16), alpha = Math.round(value * (1 - percent / 100))
        if (value === alpha) continue
        k.color = k.color.slice(0, 6) + alpha.toString(16).padStart(2, '0')
        keys++
      }
      if (keys) return { ...out, keys, lights: lights.length, percent }
    }
    fail('当前动作没有匹配的可调整轨道，未创建副本')
  }

  function retimeCopy(input, name, timing) {
    if (!Object.hasOwn(input?.animations || {}, name)) fail('没有找到要调时的动作')
    const out = duplicateAnimation(input, name)
    const anim = out.json.animations[out.animation]
    const tracks = keyTracks(out.json, out.animation)
    const keys = new Set()
    let length = 0
    for (const { path } of tracks) {
      for (const key of trackList(anim, path)) {
        const time = key.time ?? 0
        if (!Number.isFinite(time) || time < 0) fail('原动作有无法识别的时间点')
        keys.add(key)
        length = Math.max(length, time)
      }
    }
    // Unknown timelines cannot silently remain at the previous speed.
    const check = node => {
      if (!node || typeof node !== 'object' || keys.has(node)) return
      if (typeof node.time === 'number') fail('当前动作含暂不支持调时的轨道')
      for (const value of Object.values(node)) check(value)
    }
    check(anim)
    if (!length) fail('当前动作没有可调整的持续时间')
    const seconds = timing?.seconds, speed = timing?.speed
    // Redistribute lead-in and follow-through around an authored key.
    // The two intervals stay monotone, including simultaneous event tracks.
    if (timing?.anchor != null || timing?.at != null) {
      const { anchor, at } = timing
      if (seconds != null || speed != null || !Number.isFinite(anchor) || !Number.isFinite(at) ||
        at < 1 / 30 || at > length - 1 / 30 + 1e-6 || Math.abs(at - anchor) < 1e-5)
        fail('请选择首尾之间两个不同的时间点')
      const hit = Array.from(keys).find(k => Math.abs(k.time - anchor) < .0001)?.time
      if (!(hit > 0 && hit < length)) fail('原时间点没有可用于分段调时的中间关键帧')
      const mapTime = t => t <= hit ? t / hit * at : at + (t - hit) / (length - hit) * (length - at)
      let moved = 0
      for (const key of keys) if (key.time && key.time < length) {
        key.time = mapTime(key.time)
        moved++
      }
      return { ...out, from: length, seconds: length, keys: moved, mapTime }
    }
    if ((speed == null) === (seconds == null) || !Number.isFinite(speed ?? seconds) || (speed ?? seconds) <= 0) fail('请指定目标秒数或正数倍速')
    const target = seconds ?? (length / speed)
    if (target < 1 / 30 || target > 300) fail('目标时长超出了编辑器可用范围')
    if (Math.abs(length - target) < 0.00001) fail('当前动作已经是这个时长')
    for (const key of keys) if (key.time) key.time = (key.time / length) * target
    return { ...out, from: length, seconds: target, keys: keys.size }
  }

  function duplicateAnimation(input, name) {
    const json = prepare(input)
    const src = animationOf(json, name)
    const n = uniqueName(new Set(Object.keys(json.animations)), name)
    json.animations[n] = clone(src)
    return { json: tidy(json), animation: n }
  }

  // ---------------------------------------------------------------- summary

  /** Plain overview the UI lists from. */
  function describe(input) {
    const json = prepare(input)
    const constraints = []
    for (const kind of CONSTRAINT_KINDS) {
      for (const c of json[kind]) constraints.push({ kind, name: c.name, order: num(c.order, 0), bones: (c.bones || []).slice(), target: c.target })
    }
    constraints.sort((a, b) => a.order - b.order)
    return {
      bones: json.bones.map((b) => ({ name: b.name, parent: b.parent || null })),
      slots: json.slots.map((s) => ({ name: s.name, bone: s.bone, attachment: s.attachment || null })),
      skins: json.skins.map((s) => s.name),
      animations: Object.keys(json.animations),
      constraints,
    }
  }

  return {
    // bones
    BONE_ICONS, addBone, setBoneProps, duplicateBone, renameBone, deleteBone, reparentBone, keepWorld, localFromWorld, worldFromLocal, branch, children,
    // animations
    createAnimation, renameAnimation, deleteAnimation, duplicateAnimation, retimeCopy, poseControls, poseCopy,
    // slots + attachments
    addSlot, addBoneForSlot, duplicateSlot, renameSlot, compensateImages, deleteSlot, setSlotProps, moveSlot,
    addRegionAttachment, setAttachmentProps, renameAttachment, deleteAttachment, transferAttachment,
    // keys
    keyAttachment, keyColor, keyConstraint, keyBone, keyDeform, moveMeshVertices, setMesh, regionToMesh, meshToRegion, fitAttachmentToImage, resizeAttachmentPictures, boneKeys, removeKeyAt, slotKeys,
    reorderSlots, keyDrawOrder, decodeDrawOrder, encodeDrawOrder, keepDrawOrder, createClipping, setClipping, createBoundingBox, setBoundingBox,
    createPath, setPath, updatePathLengths, pathLengths,
    // dopesheet
    keyTracks, moveKeys, scaleKeys, adjustKeys, deleteKeys, copyKeys, pasteKeys, retargetClip, setKeyCurve, keyCurve, setKeyBezier, keyBezier, nextKeyTime,
    // skins
    splitBone, createSkin, renameSkin, deleteSkin, deleteSkins, copyAttachmentToSkin, duplicateAttachment, hasDeformKeys,
    createEvent, setEventProps, renameEvent, deleteEvent, keyEvent, setSkinMembership,
    // skin placeholders
    isPlaceholder, placeholderList, addPlaceholder, fillPlaceholder, clearPlaceholder, convertToPlaceholder, convertToPlaceholders, deletePlaceholder, exportable, pruneDeadKeys,
    // constraints
    createIk, createTransform, createPathConstraint, transformOffsets, autoOrderConstraints, setConstraintProps, renameConstraint, deleteConstraint,
    // helpers
    pasteMesh, meshLinkSource,
    describe, prepare, tidy, isWeighted, weightBones, toLocal, toWorld, rebaseAttachment, setAttachmentExport, isExported, editorData,
  }
})
