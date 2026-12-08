/*
 * NovaFlow skeleton lab — Spine's 编辑网格 on a mesh attachment, in place.
 *
 * The editor works on one model: every vertex has its place on the image (u, v in image
 * pixels, v down like Spine's uvs), its place in the world in the setup pose (x, y) and its
 * bone weights (null for an unweighted mesh, which hangs on the slot's bone). Adding,
 * deleting, moving, resetting, tracing or generating vertices only changes that model;
 * `toAttachment` turns it back into Spine 3.8 mesh data (uvs / vertices / triangles / hull).
 *
 * Triangulation is Delaunay in image space (the production auto-mesh core), with the
 * triangles outside the hull dropped. The hull is the first `hull` vertices, in order.
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  if (root && typeof root === 'object') root.NovaFlowMeshEdit = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'

  const fail = (msg) => { throw new Error(msg) }

  // ------------------------------------------------------------------ model <-> Spine data

  /** Bone weights of each vertex from Spine 3.8 weighted vertices ([n, bone, x, y, w, ...]). */
  function weightsOf(vertices, n) {
    const out = []
    let i = 0
    for (let k = 0; k < n; k++) {
      const c = vertices[i++]
      const w = []
      for (let j = 0; j < c; j++, i += 4) w.push([vertices[i], vertices[i + 3]])
      out.push(w)
    }
    return out
  }

  /**
   * A model from mesh JSON and the mesh's world vertices in the setup pose.
   * `size` = { width, height } of the image (the attachment's, or the region's original).
   */
  function fromAttachment(att, world, size) {
    const uvs = att.uvs || fail('网格没有 uvs')
    const n = uvs.length / 2
    const W = Number(size && size.width) || Number(att.width) || 1
    const H = Number(size && size.height) || Number(att.height) || 1
    const weighted = att.vertices.length > uvs.length
    const w = weighted ? weightsOf(att.vertices, n) : null
    const points = []
    for (let i = 0; i < n; i++) points.push({ u: uvs[i * 2] * W, v: uvs[i * 2 + 1] * H, x: world[i * 2], y: world[i * 2 + 1], w: w ? w[i] : null, src: i })
    const hull = Number(att.hull) || n
    // Spine's edges: pairs of vertex index × 2; the hull's own edges are implied, the rest are the user's
    const edges = []
    const E = att.edges || []
    for (let i = 0; i + 1 < E.length; i += 2) {
      const a = E[i] / 2, b = E[i + 1] / 2
      if (!Number.isInteger(a) || !Number.isInteger(b) || a === b || a >= n || b >= n) continue
      if (a < hull && b < hull && (Math.abs(a - b) === 1 || Math.abs(a - b) === hull - 1)) continue
      if (!edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) edges.push([a, b])
    }
    return { width: W, height: H, hull, points, tris: Array.from(att.triangles || []), weighted, edges }
  }

  const inv = (m, x, y) => {
    const det = m.a * m.d - m.b * m.c || 1
    const dx = x - m.worldX, dy = y - m.worldY
    return [(m.d * dx - m.b * dy) / det, (m.a * dy - m.c * dx) / det]
  }
  const r6 = (v) => Math.round(v * 1e6) / 1e6
  const r3 = (v) => Math.round(v * 1000) / 1000

  /**
   * Spine 3.8 mesh data from a model. `mats[i]` = setup world matrix of skeleton bone i
   * ({a, b, c, d, worldX, worldY}); `slotBone` = the slot's bone index (unweighted meshes).
   */
  function toAttachment(model, mats, slotBone) {
    const uvs = [], vertices = []
    for (const p of model.points) {
      uvs.push(r6(p.u / model.width), r6(p.v / model.height))
      if (model.weighted) {
        vertices.push(p.w.length)
        for (const [b, wt] of p.w) { const l = inv(mats[b], p.x, p.y); vertices.push(b, r3(l[0]), r3(l[1]), r6(wt)) }
      } else {
        const l = inv(mats[slotBone], p.x, p.y)
        vertices.push(r3(l[0]), r3(l[1]))
      }
    }
    // Spine writes the hull's edges, then the user's (vertex index × 2)
    const edges = []
    for (let i = 0; i < model.hull; i++) edges.push(i * 2, ((i + 1) % model.hull) * 2)
    for (const [a, b] of model.edges || []) edges.push(a * 2, b * 2)
    return { uvs, vertices, triangles: model.tris.slice(), hull: model.hull, edges }
  }

  // ------------------------------------------------------------------ geometry

  function pointInPoly(px, py, poly) {
    let inside = false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j]
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
    }
    return inside
  }

  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay
    const l2 = dx * dx + dy * dy
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0
    return Math.hypot(px - ax - t * dx, py - ay - t * dy)
  }

  function onPoly(px, py, poly, eps) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length]
      if (segDist(px, py, a[0], a[1], b[0], b[1]) <= eps) return true
    }
    return false
  }

  const hullUV = (m) => m.points.slice(0, m.hull).map((p) => [p.u, p.v])
  const hullXY = (m) => m.points.slice(0, m.hull).map((p) => [p.x, p.y])

  /**
   * Delaunay with the edges in `constraints` forced in (edge flips, Sloan's method), so a
   * concave outline keeps its own edges: a triangle never spans the gap between two fingers
   * and the inside never loses one. Returns triangles as [a, b, c] arrays.
   */
  function constrainedDelaunay(coords, constraints, core) {
    const { triangles } = core.triangulate(coords)
    const X = (i) => coords[2 * i], Y = (i) => coords[2 * i + 1]
    const orient = (a, b, c) => (X(b) - X(a)) * (Y(c) - Y(a)) - (Y(b) - Y(a)) * (X(c) - X(a))
    const tris = []
    for (let t = 0; t < triangles.length; t += 3) {
      const a = triangles[t], b = triangles[t + 1], c = triangles[t + 2]
      tris.push(orient(a, b, c) < 0 ? [a, c, b] : [a, b, c])
    }
    const K = coords.length / 2 + 1
    const key = (u, v) => u * K + v
    const em = new Map()
    tris.forEach((t, i) => { for (let e = 0; e < 3; e++) em.set(key(t[e], t[(e + 1) % 3]), i) })
    const third = (t, u, v) => t.find((x) => x !== u && x !== v)
    const crosses = (a, b, c, d) => {
      if (a === c || a === d || b === c || b === d) return false
      const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b)
      return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))
    }
    for (const [a, b] of constraints) {
      if (a === b || em.has(key(a, b)) || em.has(key(b, a))) continue
      const queue = []
      for (const k of em.keys()) {
        const u = Math.floor(k / K), v = k % K
        if (u < v || !em.has(key(v, u))) { if (crosses(a, b, u, v)) queue.push([u, v]) }
      }
      let guard = queue.length * 20 + 50
      while (queue.length && guard-- > 0) {
        const [u, v] = queue.shift()
        const t1 = em.get(key(u, v)), t2 = em.get(key(v, u))
        if (t1 == null || t2 == null) continue
        const p = third(tris[t1], u, v), q = third(tris[t2], v, u)
        const ou = orient(p, q, u), ov = orient(p, q, v)
        // only a convex pair can be flipped; try the edge again after the others moved
        if (!((ou > 0 && ov < 0) || (ou < 0 && ov > 0))) { queue.push([u, v]); continue }
        tris[t1] = [p, u, q]; tris[t2] = [q, v, p]
        em.delete(key(u, v)); em.delete(key(v, u))
        em.set(key(p, u), t1); em.set(key(u, q), t1); em.set(key(q, p), t1)
        em.set(key(q, v), t2); em.set(key(v, p), t2); em.set(key(p, q), t2)
        if (crosses(a, b, p, q)) queue.push([p, q])
      }
    }
    return tris
  }

  /** Triangles of the model: Delaunay in image space, the outline's edges kept, nothing outside it. */
  function triangulate(model, core) {
    const pts = model.points
    if (pts.length < 3) return []
    // a hair of shear settles the four-on-a-circle ties of a grid the same way in every cell (the
    // "/" diagonal, as Spine draws it); it is affine, so the triangles stay valid for the real points
    const coords = Float64Array.from(pts.flatMap((p) => [p.u + p.v * 1e-3, p.v]))
    const H = Math.min(model.hull, pts.length)
    const cons = []
    for (let i = 0; i < H; i++) cons.push([i, (i + 1) % H])
    for (const [a, b] of model.edges || []) if (a < pts.length && b < pts.length) cons.push([a, b])
    const tris = constrainedDelaunay(coords, cons, core)
    const poly = hullUV(model)
    const out = []
    for (const [a, b, c] of tris) {
      const A = pts[a], B = pts[b], C = pts[c]
      const area = (B.u - A.u) * (C.v - A.v) - (B.v - A.v) * (C.u - A.u)
      if (Math.abs(area) < 1e-9) continue
      if (!pointInPoly((A.u + B.u + C.u) / 3, (A.v + B.v + C.v) / 3, poly)) continue
      out.push(a, b, c)
    }
    return out
  }

  function bary(px, py, ax, ay, bx, by, cx, cy) {
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (!den) return null
    const l0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
    const l1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
    return [l0, l1, 1 - l0 - l1]
  }

  /** Weights mixed by barycentric amounts (negatives clamped), merged per bone, small ones dropped. */
  function blendWeights(ws, ls) {
    const cl = ls.map((l) => Math.max(0, l))
    const sum = cl.reduce((a, b) => a + b, 0) || 1
    const by = new Map()
    ws.forEach((w, i) => { for (const [b, wt] of w) by.set(b, (by.get(b) || 0) + wt * cl[i] / sum) })
    let list = [...by.entries()].filter(([, wt]) => wt >= 0.01)
    if (!list.length) list = [[ws[0][0][0], 1]]
    const tot = list.reduce((a, [, wt]) => a + wt, 0)
    return list.map(([b, wt]) => [b, wt / tot])
  }

  /**
   * What the mesh has at a point, from the triangle it falls in (or, outside the mesh, the
   * nearest triangle extended): `from` = 'world' (x, y -> u, v) or 'uv' (u, v -> x, y).
   */
  function sampleAt(model, px, py, from) {
    const pts = model.points, T = model.tris
    const key = from === 'uv' ? ['u', 'v'] : ['x', 'y']
    let best = null, bestD = Infinity
    for (let t = 0; t < T.length; t += 3) {
      const A = pts[T[t]], B = pts[T[t + 1]], C = pts[T[t + 2]]
      const l = bary(px, py, A[key[0]], A[key[1]], B[key[0]], B[key[1]], C[key[0]], C[key[1]])
      if (!l) continue
      const out = Math.max(0, -l[0], -l[1], -l[2])
      if (out === 0) { best = { tri: t, l, inside: true }; break }
      const cx = (A[key[0]] + B[key[0]] + C[key[0]]) / 3, cy = (A[key[1]] + B[key[1]] + C[key[1]]) / 3
      const d = Math.hypot(px - cx, py - cy)
      if (d < bestD) { bestD = d; best = { tri: t, l, inside: false } }
    }
    if (!best) {
      // no triangles: the nearest vertex
      let k = 0, d0 = Infinity
      pts.forEach((p, i) => { const d = Math.hypot(p[key[0]] - px, p[key[1]] - py); if (d < d0) { d0 = d; k = i } })
      const p = pts[k] || { u: 0, v: 0, x: 0, y: 0, w: null }
      return { u: from === 'uv' ? px : p.u, v: from === 'uv' ? py : p.v, x: from === 'uv' ? p.x : px, y: from === 'uv' ? p.y : py, w: p.w && p.w.slice(), inside: false }
    }
    const ids = [T[best.tri], T[best.tri + 1], T[best.tri + 2]].map((i) => pts[i])
    const mix = (k) => ids[0][k] * best.l[0] + ids[1][k] * best.l[1] + ids[2][k] * best.l[2]
    return {
      u: from === 'uv' ? px : mix('u'), v: from === 'uv' ? py : mix('v'),
      x: from === 'uv' ? mix('x') : px, y: from === 'uv' ? mix('y') : py,
      w: model.weighted ? blendWeights(ids.map((p) => p.w), best.l) : null,
      inside: best.inside,
    }
  }

  const clampUV = (m, p) => { p.u = Math.max(0, Math.min(m.width, p.u)); p.v = Math.max(0, Math.min(m.height, p.v)); return p }
  const copy = (m) => ({ ...m, points: m.points.map((p) => ({ ...p, w: p.w && p.w.map((x) => x.slice()) })), tris: m.tris.slice(), edges: (m.edges || []).map((e) => e.slice()) })
  // "the same place" in image pixels (uvs are stored to 6 decimals)
  const tolOf = (m) => Math.max(m.width, m.height) * 1e-5 + 1e-9

  /**
   * Where a vertex lands for a world point (Spine: vertices stop at the image bounds). Off the
   * image it goes to the nearest image edge and its world place follows that pixel, so the
   * picture never stretches while the mesh is edited.
   */
  function placeAt(model, x, y) {
    const s = sampleAt(model, x, y, 'world')
    const u = Math.max(0, Math.min(model.width, s.u)), v = Math.max(0, Math.min(model.height, s.v))
    if (u === s.u && v === s.v) return { u, v, x, y, w: s.w }
    const t = sampleAt(model, u, v, 'uv')
    return { u, v, x: t.x, y: t.y, w: t.w }
  }

  // ------------------------------------------------------------------ edits (all return a new model)

  /** 创建: a vertex where the pointer is (kept on the image); inside the hull an inner vertex, on or outside it the hull takes it. */
  function addPoint(model, x, y, core) {
    const m = copy(model)
    const q = placeAt(model, x, y)
    const p = { u: q.u, v: q.v, x: q.x, y: q.y, w: q.w, src: -1 }
    if (model.points.some((o) => Math.hypot(o.u - p.u, o.v - p.v) < 0.05)) fail('这里已经有顶点了（顶点不能超出图片）')
    const H = hullXY(model)
    const tol = tolOf(model)
    if (pointInPoly(p.x, p.y, H) && !onPoly(p.x, p.y, H, tol)) m.points.push(p)
    else {
      // into the hull, after the nearest hull edge
      let e = 0, d0 = Infinity
      for (let i = 0; i < H.length; i++) {
        const a = H[i], b = H[(i + 1) % H.length]
        const d = segDist(p.x, p.y, a[0], a[1], b[0], b[1])
        if (d < d0) { d0 = d; e = i }
      }
      m.points.splice(e + 1, 0, p)
      m.hull++
      m.edges = m.edges.map(([a, b]) => [a > e ? a + 1 : a, b > e ? b + 1 : b])
    }
    m.tris = triangulate(m, core)
    return m
  }

  /**
   * 创建 → drag from a vertex to a vertex (Spine): an edge the triangles must keep, so the mesh
   * bends along it. It has to stay inside the outline and cross no other edge.
   */
  function addEdge(model, a, b, core) {
    if (a === b) fail('同一个顶点')
    const P = model.points, H = model.hull
    if (!P[a] || !P[b]) fail('没有这个顶点')
    if (a < H && b < H && (Math.abs(a - b) === 1 || Math.abs(a - b) === H - 1)) return model
    if ((model.edges || []).some(([x, y]) => (x === a && y === b) || (x === b && y === a))) return model
    const A = P[a], B = P[b]
    const poly = hullUV(model)
    const eps = Math.max(model.width, model.height) * 1e-4
    for (const t of [0.2, 0.4, 0.6, 0.8]) {
      const u = A.u + (B.u - A.u) * t, v = A.v + (B.v - A.v) * t
      if (!pointInPoly(u, v, poly) && !onPoly(u, v, poly, eps)) fail('边要在外圈里面')
    }
    const o = (p, q, r) => (q.u - p.u) * (r.v - p.v) - (q.v - p.v) * (r.u - p.u)
    const cross = (p, q, r, s0) => { const d1 = o(p, q, r), d2 = o(p, q, s0), d3 = o(r, s0, p), d4 = o(r, s0, q); return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0)) }
    const segs = []
    for (let i = 0; i < H; i++) segs.push([i, (i + 1) % H])
    for (const e of model.edges || []) segs.push(e)
    for (const [c, d] of segs) {
      if (c === a || c === b || d === a || d === b) continue
      if (cross(A, B, P[c], P[d])) fail('边不能和别的边交叉')
    }
    const m = copy(model)
    m.edges.push([a, b])
    m.tris = triangulate(m, core)
    return m
  }

  /** 删除 on an edge: the edge goes, its vertices stay. */
  function removeEdge(model, k, core) {
    const m = copy(model)
    m.edges.splice(k, 1)
    m.tris = triangulate(m, core)
    return m
  }

  /** 删除: the hull keeps at least three vertices. */
  function removePoints(model, idxs, core) {
    const drop = new Set(idxs)
    const keptHull = model.points.slice(0, model.hull).filter((_, i) => !drop.has(i)).length
    if (keptHull < 3) fail('外圈至少要留 3 个顶点')
    const m = copy(model)
    const map = []
    let k = 0
    model.points.forEach((_, i) => { map[i] = drop.has(i) ? -1 : k++ })
    m.edges = m.edges.map(([a, b]) => [map[a], map[b]]).filter(([a, b]) => a >= 0 && b >= 0)
    m.points = m.points.filter((_, i) => !drop.has(i))
    m.hull = keptHull
    m.tris = triangulate(m, core)
    return m
  }

  /**
   * 修改: move vertices by a world delta. With `deform` the image goes with them (Spine's 变形);
   * without it they slide over the image, which stays where it is, and stop at its edges.
   */
  function movePoints(model, idxs, dx, dy, deform, core) {
    const m = copy(model)
    for (const i of idxs) {
      const p = m.points[i]
      if (deform) { p.x += dx; p.y += dy; continue }
      const q = placeAt(model, p.x + dx, p.y + dy)
      p.x = q.x; p.y = q.y; p.u = q.u; p.v = q.v
    }
    if (!deform) m.tris = triangulate(m, core)
    return m
  }

  /** New vertices at image positions (the hull first), placed in the world through the current mesh. */
  function rebuild(model, hullUVs, innerUVs, core) {
    const m = copy(model)
    // on the image first, then the world place of that pixel (never a stretched picture)
    const at = ([u0, v0]) => {
      const u = Math.max(0, Math.min(m.width, u0)), v = Math.max(0, Math.min(m.height, v0))
      const s = sampleAt(model, u, v, 'uv')
      return { u, v, x: s.x, y: s.y, w: s.w, src: -1 }
    }
    m.points = [...hullUVs.map(at), ...(innerUVs || []).map(at)]
    m.hull = hullUVs.length
    m.edges = []
    m.tris = triangulate(m, core)
    return m
  }

  /** 重置: the image's rectangle, four vertices. */
  function reset(model, core) {
    const W = model.width, H = model.height
    return rebuild(model, [[0, 0], [W, 0], [W, H], [0, H]], [], core)
  }

  /** 新建: a hull through world points clicked in order (kept on the image; points that land together count once). */
  function newHull(model, worldPts, core) {
    if (worldPts.length < 3) fail('外圈至少要 3 个点')
    const uv = []
    for (const [x, y] of worldPts) {
      const q = placeAt(model, x, y)
      if (!uv.some(([u, v]) => Math.hypot(u - q.u, v - q.v) < 0.05)) uv.push([q.u, q.v])
    }
    if (uv.length < 3) fail('外圈至少要 3 个点（图片外的点会落到图片边上）')
    return rebuild(model, uv, [], core)
  }

  const TRACE_DEFAULTS = Object.freeze({ detail: 60, concavity: 50, refine: 50, threshold: 8, padding: 0 })

  const polyArea = (P) => { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return a / 2 }

  function convexHull(P) {
    const pts = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    const lo = [], hi = []
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p) }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p) }
    return lo.slice(0, -1).concat(hi.slice(0, -1))
  }

  /**
   * Spine's 描绘 (Trace): the outline of the image's opaque pixels, as image points.
   *   detail     0-100  how closely the outline follows the edge (more = more vertices)
   *   concavity  0-100  how far it goes into dents and gaps (0 = the convex hull)
   *   refine     0-100  how much the edges are pushed out to cover the pixels a straight edge cuts
   *   threshold  0-255  alpha at or under which a pixel counts as empty
   *   padding    px     the outline stands this far off the art
   * Pieces that do not touch each get their own outline, joined by thin bridges into the one hull a
   * mesh has (Spine: four separate coins = four tight outlines, not their bounding box). With
   * `bridge: false` the pieces are grown together into one blob instead (自动蒙皮).
   */
  function traceOutline(rgba, W, H, core, opts) {
    const o = { ...TRACE_DEFAULTS, ...(opts || {}) }
    let mask = core.alphaMask(rgba, W, H, Math.max(0, Math.min(254, Math.round(o.threshold))))
    mask = core.fillHoles(mask, W, H)
    let count = core.largestComponents(mask, W, H, 0.002)
    mask = count.mask
    if (!count.count) fail('这张图没有不透明的地方（降低 Alpha 阈值试试）')
    const N = W * H
    const grow = (m, r) => {
      if (r < 0.5) return m
      const away = core.edt(m, W, H, { invert: true }).dist
      const out = new Uint8Array(N)
      for (let i = 0; i < N; i++) out[i] = m[i] || away[i] <= r ? 1 : 0
      return out
    }
    const shrink = (m, r) => {
      if (r < 0.5) return m
      const d = core.edt(m, W, H).dist
      const out = new Uint8Array(N)
      for (let i = 0; i < N; i++) out[i] = m[i] && d[i] > r ? 1 : 0
      return out
    }
    const size = Math.max(W, H)
    // 凹度: dents and gaps narrower than this are bridged
    const close = Math.pow(1 - Math.max(0, Math.min(100, o.concavity)) / 100, 2) * size * 0.08
    let m = close >= 1 ? core.fillHoles(shrink(grow(mask, close), close), W, H) : mask
    if (o.bridge === false) {
      // separate pieces: grow just enough to make one
      for (let r = Math.max(2, close * 1.5); core.largestComponents(m, W, H, 0).count > 1 && r < size; r *= 1.6) {
        m = core.fillHoles(shrink(grow(mask, r), r), W, H)
      }
      if (core.largestComponents(m, W, H, 0).count > 1) m = core.largestComponents(m, W, H, 1).mask
    }
    // 填充
    m = grow(m, Math.max(0, Number(o.padding) || 0))
    const rings = core.traceContours(m, W, H)
    if (!rings.length) fail('轮廓太小')
    const pieces = []
    for (const r of rings) {
      const P = traceRing(r, size, o, core)
      if (P) pieces.push(P)
    }
    if (!pieces.length) fail('轮廓太小（提高细节试试）')
    const clamp = (P) => P.map(([x, y]) => [Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y))])
    return clamp(pieces.length > 1 ? bridgePieces(pieces) : pieces[0])
  }

  /** One piece's pixel ring → its simplified outline (凹度 0 = convex hull; 细节, 精致度). */
  function traceRing(raw, size, o, core) {
    let ring = []
    for (let i = 0; i < raw.length; i += 2) ring.push([raw[i] + 0.5, raw[i + 1] + 0.5])
    if (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop()
    if (ring.length < 3) return null
    if (polyArea(ring) < 0) ring.reverse()
    if (o.concavity <= 0) { const hull = convexHull(ring); return hull.length >= 3 ? hull : null }
    // 细节: the simplification tolerance (0 → a quarter of the piece, 100 → under a pixel at 1000 px), set so
    // big_9 (four coins) at Spine's 20/50/50 gives 29 vertices like Spine's 28; by the piece's own size, so a coin among others gets the corners it would alone
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [x, y] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    const piece = Math.max(1, Math.min(size, Math.max(x1 - x0, y1 - y0)))
    let eps = o.eps != null ? Math.max(0.35, o.eps) : Math.max(0.35, piece * 0.25 * Math.pow(0.03, Math.max(0, Math.min(100, o.detail)) / 100))
    // keep the contour index of each kept point, so the edges know the pixels they cut
    const flat = []
    for (const [x, y] of ring) flat.push(x, y)
    flat.push(ring[0][0], ring[0][1])
    let keep = []
    // a small piece the tolerance flattens to a line: a finer tolerance for it, so it keeps a few corners
    for (let tries = 0; keep.length < 3 && tries < 12; tries++, eps = Math.max(0.35, eps / 2)) {
      const simp = core.dpSimplify(flat, eps)
      keep = []
      for (let i = 0, k = 0; i < simp.length / 2 && k < ring.length; i++) {
        while (k < ring.length && (ring[k][0] !== simp[2 * i] || ring[k][1] !== simp[2 * i + 1])) k++
        if (k < ring.length && keep[keep.length - 1] !== k) keep.push(k)
      }
      if (eps <= 0.35) break
    }
    if (keep.length < 3) { const hull = convexHull(ring); return hull.length >= 3 ? hull : null }
    let P = keep.map((k) => ring[k].slice())
    // 精致度: push every edge out by the farthest contour pixel it cuts off
    const f = Math.max(0, Math.min(100, o.refine)) / 100
    if (f > 0) {
      const n = keep.length
      const dev = new Float64Array(n), nx = new Float64Array(n), ny = new Float64Array(n)
      for (let i = 0; i < n; i++) {
        const A = P[i], B = P[(i + 1) % n]
        const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1
        // with the ring's area positive the outside is on the left of each edge
        nx[i] = -(B[1] - A[1]) / L; ny[i] = (B[0] - A[0]) / L
        let d = 0
        for (let k = keep[i]; k !== keep[(i + 1) % n]; k = (k + 1) % ring.length) {
          const q = ring[k]
          d = Math.max(d, (q[0] - A[0]) * nx[i] + (q[1] - A[1]) * ny[i])
        }
        dev[i] = (d + 0.5) * f
      }
      P = P.map((V, i) => {
        const j = (i - 1 + n) % n
        // where the two pushed edges meet; nearly straight corners just add the pushes
        const den = nx[j] * ny[i] - ny[j] * nx[i]
        if (Math.abs(den) < 0.15) return [V[0] + (nx[j] * dev[j] + nx[i] * dev[i]) / 2 * 2 / (1 + (nx[j] * nx[i] + ny[j] * ny[i])), V[1] + (ny[j] * dev[j] + ny[i] * dev[i]) / (1 + (nx[j] * nx[i] + ny[j] * ny[i]))]
        const tx = (dev[j] * ny[i] - dev[i] * ny[j]) / den, ty = (nx[j] * dev[i] - nx[i] * dev[j]) / den
        const lim = 3 * Math.max(dev[i], dev[j]) + 0.5
        const len = Math.hypot(tx, ty)
        return len > lim ? [V[0] + tx / len * lim, V[1] + ty / len * lim] : [V[0] + tx, V[1] + ty]
      })
    }
    return P
  }

  const segCross = (a, b, c, d) => {
    const cr = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
    const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d)
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  }
  /** A segment crosses none of the outlines' edges (the edges at its own two ends excepted). */
  function segClear(a, b, polys, skip) {
    for (const P of polys) {
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const p = P[j], q = P[i]
        if (skip(p) || skip(q)) continue
        if (segCross(a, b, p, q)) return false
      }
    }
    return true
  }

  /**
   * Thin bridges (Spine's Trace): the outline so far reaches the nearest free piece along the shortest
   * clear segment between their vertices, goes once round that piece and comes back beside the way
   * it went - the return leg starts and ends a bridge width along the edges next to the two vertices.
   * Each bridge adds two vertices.
   */
  function bridgePieces(pieces) {
    // the largest piece first; the others join in order of distance
    const rest = pieces.slice().sort((a, b) => Math.abs(polyArea(b)) - Math.abs(polyArea(a)))
    let out = rest.shift()
    while (rest.length) {
      let best = null
      const polys = [out, ...rest]
      for (let r = 0; r < rest.length; r++) {
        const B = rest[r]
        for (let i = 0; i < out.length; i++) {
          for (let j = 0; j < B.length; j++) {
            const d = Math.hypot(out[i][0] - B[j][0], out[i][1] - B[j][1])
            if (best && d >= best.d) continue
            const a = out[i], b = B[j]
            if (!segClear(a, b, polys, (p) => p === a || p === b)) continue
            best = { d, r, i, j }
          }
        }
      }
      if (!best) best = { d: 0, r: 0, i: 0, j: 0 } // nothing clear: join anyway rather than drop art
      const B = rest.splice(best.r, 1)[0]
      out = spliceBridge(out, best.i, B, best.j)
    }
    return out
  }

  function spliceBridge(A, i, B, j) {
    const a = A[i], b = B[j]
    const along = (p, q, w) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]); const t = L > 1e-9 ? Math.min(0.45, w / L) : 0; return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] }
    const w = Math.max(1, Math.min(3, Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.05))
    const nA = A.length, nB = B.length
    const walkB = []
    for (let k = 0; k < nB; k++) walkB.push(B[(j + k) % nB])
    // both outlines run the same way round, so the union's boundary walks B in its own order
    const candidates = [
      // out a → b, round B, back from beside b (on the edge before b) to beside a (on the edge after a)
      () => [...A.slice(0, i + 1), ...walkB, along(b, B[(j - 1 + nB) % nB], w), along(a, A[(i + 1) % nA], w), ...A.slice(i + 1)],
      // the mirror: leave from beside a and come back to a itself
      () => [...A.slice(0, i), along(a, A[(i - 1 + nA) % nA], w), along(b, B[(j + 1) % nB], w), ...walkB.slice(1), b, a, ...A.slice(i + 1)],
    ]
    let first = null
    for (const make of candidates) {
      const P = make()
      first = first || P
      if (simplePolygon(P)) return P
    }
    return first
  }

  function simplePolygon(P) {
    const n = P.length
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n]
      for (let k = i + 2; k < n; k++) {
        if (i === 0 && k === n - 1) continue
        if (segCross(a, b, P[k], P[(k + 1) % n])) return false
      }
    }
    return true
  }

  /** 描绘 → 确定: the hull becomes the traced outline (inner vertices go, like Spine). */
  function trace(model, rgba, core, opts) {
    const W = Math.round(model.width), H = Math.round(model.height)
    const pts = traceOutline(rgba, W, H, core, opts)
    if (pts.length < 3) fail('轮廓太小')
    return rebuild(model, pts, [], core)
  }

  /**
   * 生成 (Spine's Generate): rows and columns at even spacing over the outline's box. Each click
   * is one more division of the long side; the short side has round(points along the long side ×
   * short / long) points, so a wide picture gets columns first and rows join in once the columns
   * are dense enough. The last click's grid points (outline points on a straight stretch
   * included) are laid out again at the new spacing; corners and hand-placed vertices stay. Grid
   * points on the outline join it, the others fill the inside clear of the outline.
   */
  function generate(model, core) {
    const P = model.points, N = model.hull
    const poly = hullUV(model)
    if (Math.abs(polyArea(poly)) < 4) fail('外圈太小')
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [u, v] of poly) { x0 = Math.min(x0, u); y0 = Math.min(y0, v); x1 = Math.max(x1, u); y1 = Math.max(y1, v) }
    const bw = x1 - x0, bh = y1 - y0
    const wide = bw >= bh, L = Math.max(bw, bh), S = Math.min(bw, bh)
    const tol = tolOf(model)
    // grid n: n points along the long side
    const dims = (n) => { const s = Math.max(2, Math.round(n * S / L)); return wide ? [n, s] : [s, n] }
    const onGrid = (p, n) => {
      const [nu, nv] = dims(n)
      const fu = (p.u - x0) / bw * (nu - 1), fv = (p.v - y0) / bh * (nv - 1)
      return Math.abs(fu - Math.round(fu)) * bw / (nu - 1) <= tol && Math.abs(fv - Math.round(fv)) * bh / (nv - 1) <= tol
    }
    // what the last click may have laid: inner points and outline points on a straight stretch
    const straight = (i) => { const a = P[(i - 1 + N) % N], b = P[(i + 1) % N], p = P[i]; return segDist(p.u, p.v, a.u, a.v, b.u, b.v) <= tol }
    const cand = []
    P.forEach((p, i) => { if (i >= N || straight(i)) cand.push(i) })
    const maxN = Math.max(3, Math.floor(L / 2) + 1) // spacing of at least 2 px
    let cur = 2, best = 0
    for (let n = 3; n <= maxN && cand.length; n++) {
      let c = 0
      for (const i of cand) if (onGrid(P[i], n)) c++
      if (c > best) { best = c; cur = n }
    }
    // a few hand-placed points that happen to sit on some grid are not a grid
    if (best < Math.max(1, cand.length / 2)) cur = 2
    const drop = new Set(cur > 2 ? cand.filter((i) => onGrid(P[i], cur)) : [])
    const hullKeep = [], innerKeep = []
    P.forEach((_, i) => { if (!drop.has(i)) (i < N ? hullKeep : innerKeep).push(i) })
    const ring = hullKeep.map((i) => [P[i].u, P[i].v])
    const kept = [...hullKeep, ...innerKeep].map((i) => P[i])
    const fresh = (u, v) => { const s = sampleAt(model, u, v, 'uv'); return { u, v, x: s.x, y: s.y, w: s.w, src: -1 } }
    const old = (i) => ({ ...P[i], w: P[i].w && P[i].w.map((x) => x.slice()) })
    const build = (n) => {
      const [nu, nv] = dims(n)
      const du = bw / (nu - 1), dv = bh / (nv - 1)
      const gap = Math.min(du, dv) * 0.35
      const onEdge = ring.map(() => [])
      const inner = []
      let slots = 0 // grid places on or inside the outline (kept vertices aside): how dense this level is
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const u = i === nu - 1 ? x1 : x0 + i * du, v = j === nv - 1 ? y1 : y0 + j * dv
        let e = 0, d = Infinity
        for (let k = 0; k < ring.length; k++) { const a = ring[k], b = ring[(k + 1) % ring.length]; const dk = segDist(u, v, a[0], a[1], b[0], b[1]); if (dk < d) { d = dk; e = k } }
        const on = d <= tol
        if (!on && !(d >= gap && pointInPoly(u, v, ring))) continue
        slots++
        if (kept.some((p) => Math.hypot(p.u - u, p.v - v) < gap)) continue
        if (on) {
          const a = ring[e], b = ring[(e + 1) % ring.length]
          onEdge[e].push([((u - a[0]) * (b[0] - a[0]) + (v - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2), u, v])
        } else inner.push([u, v])
      }
      if (!inner.length && !onEdge.some((x) => x.length)) return { slots, fresh: 0 }
      const points = [], map = new Map()
      hullKeep.forEach((i, k) => {
        map.set(i, points.length); points.push(old(i))
        for (const [, u, v] of onEdge[k].sort((a, b) => a[0] - b[0])) points.push(fresh(u, v))
      })
      const hull = points.length
      for (const i of innerKeep) { map.set(i, points.length); points.push(old(i)) }
      for (const [u, v] of inner) points.push(fresh(u, v))
      const edges = (model.edges || []).filter(([a, b]) => map.has(a) && map.has(b)).map(([a, b]) => [map.get(a), map.get(b)])
      const m = { ...model, points, hull, edges, tris: [] }
      m.tris = triangulate(m, core)
      return { slots, fresh: points.length - kept.length, m }
    }
    // one division more; a level no denser here than the last (a narrow outline) gives way to the next
    const before = build(cur).slots
    for (let n = cur + 1; n <= maxN && n <= cur + 60; n++) {
      const r = build(n)
      if (r.fresh && r.slots > before) return r.m
    }
    fail('已经是最密了')
  }

  /**
   * 自动蒙皮: a generated mesh ({ vertices in image px, triangles, hull }, boundary first)
   * placed in the world through the current mesh.
   */
  function fromImageMesh(model, mesh) {
    const m = copy(model)
    const v = mesh.vertices
    m.points = []
    for (let i = 0; i < v.length / 2; i++) {
      const s = sampleAt(model, v[i * 2], v[i * 2 + 1], 'uv')
      m.points.push(clampUV(m, { u: v[i * 2], v: v[i * 2 + 1], x: s.x, y: s.y, w: s.w, src: -1 }))
    }
    m.hull = mesh.hull
    m.tris = Array.from(mesh.triangles)
    m.edges = []
    return m
  }

  // ------------------------------------------------------------------ weights (编辑权重)
  //
  // A vertex's weights are [[bone, weight], ...] summing to one. Painting one bone moves
  // weight to or from it; the other bones of the vertex share the rest in their old ratio.

  /** An unweighted mesh as a weighted one: every vertex fully on the slot's bone. */
  function toWeighted(model, slotBone) {
    if (model.weighted) return model
    const m = copy(model)
    m.weighted = true
    for (const p of m.points) p.w = [[slotBone, 1]]
    return m
  }

  /**
   * Every bone taken off (Spine): a weighted mesh back to a plain one on the slot's bone.
   * The points keep where they are in the setup pose; toAttachment writes them in the slot bone's space.
   */
  function toUnweighted(model) {
    if (!model.weighted) return model
    const m = copy(model)
    m.weighted = false
    for (const p of m.points) p.w = null
    return m
  }

  /** Set one bone's weight on a vertex; the others keep their ratio and fill the rest. */
  function setWeight(w, bone, value) {
    const v = Math.max(0, Math.min(1, value))
    const others = w.filter(([b]) => b !== bone)
    const rest = others.reduce((a, [, x]) => a + x, 0)
    // nothing else on the vertex: it stays fully on this bone (weight has nowhere to go)
    if (!others.length) return [[bone, 1]]
    const out = rest > 1e-9 ? others.map(([b, x]) => [b, x / rest * (1 - v)]) : others.map(([b]) => [b, (1 - v) / others.length])
    if (v > 1e-4) out.push([bone, v])
    return out.filter(([, x]) => x > 1e-4)
  }

  /**
   * Brush on weights: `hits` = [[vertex, falloff 0..1]]. mode 'add' / 'sub' moves `amount`
   * toward 1 / 0 (scaled by falloff), 'set' moves toward `amount` itself. A bone the vertex
   * does not have yet joins it when weight is added.
   */
  function paintWeights(model, hits, bone, mode, amount) {
    const m = copy(model)
    for (const [i, f] of hits) {
      const p = m.points[i]
      const has = p.w.some(([b]) => b === bone)
      const cur = has ? p.w.find(([b]) => b === bone)[1] : 0
      const target = mode === 'add' ? 1 : mode === 'sub' ? 0 : amount
      const k = mode === 'set' ? f : Math.min(1, amount * f)
      const next = cur + (target - cur) * k
      if (Math.abs(next - cur) < 1e-5) continue
      p.w = setWeight(has ? p.w : [...p.w, [bone, 0]], bone, next)
    }
    return m
  }

  /** 平滑: every weight halfway to the mean of its neighbours (by the triangles). */
  function smoothWeights(model, idxs) {
    const n = model.points.length
    const adj = Array.from({ length: n }, () => new Set())
    const T = model.tris
    for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) { const a = T[t + e], b = T[t + (e + 1) % 3]; adj[a].add(b); adj[b].add(a) }
    const m = copy(model)
    for (const i of idxs || model.points.map((_, k) => k)) {
      if (!adj[i].size) continue
      const acc = new Map()
      for (const [b, x] of model.points[i].w) acc.set(b, (acc.get(b) || 0) + x * 0.5)
      for (const j of adj[i]) for (const [b, x] of model.points[j].w) acc.set(b, (acc.get(b) || 0) + x * 0.5 / adj[i].size)
      const list = [...acc.entries()].filter(([, x]) => x > 1e-4)
      const tot = list.reduce((a, [, x]) => a + x, 0) || 1
      m.points[i].w = list.map(([b, x]) => [b, x / tot])
    }
    return m
  }

  /** 修剪: influences under `min` go, the rest share their weight (only `idxs` when given). */
  function pruneWeights(model, min, idxs) {
    const m = copy(model)
    const only = idxs ? new Set(idxs) : null
    for (const [i, p] of m.points.entries()) {
      if (only && !only.has(i)) continue
      const keep = p.w.filter(([, x]) => x >= min)
      const list = keep.length ? keep : [p.w.reduce((a, b) => (b[1] > a[1] ? b : a))]
      const tot = list.reduce((a, [, x]) => a + x, 0) || 1
      p.w = list.map(([b, x]) => [b, x / tot])
    }
    return m
  }

  /**
   * 删除 a bone from the binding: its weight goes to the other bones of each vertex; a
   * vertex that had only this bone moves fully onto `fallback`.
   */
  function removeBone(model, bone, fallback) {
    const m = copy(model)
    for (const p of m.points) {
      if (!p.w.some(([b]) => b === bone)) continue
      const others = p.w.filter(([b]) => b !== bone)
      const tot = others.reduce((x, [, w]) => x + w, 0)
      p.w = tot > 1e-9 ? others.map(([b, w]) => [b, w / tot]) : [[typeof fallback === 'function' ? fallback(p) : fallback, 1]]
    }
    return m
  }

  /**
   * The bones of a weighted mesh in list order. Spine's 权重 list is kept as the order every
   * vertex lists its bones in; a file whose vertices disagree falls back to first appearance.
   */
  function boneOrder(model) {
    const first = new Map(), after = new Map()
    for (const p of model.points) {
      const bs = (p.w || []).map(([b]) => b)
      for (const b of bs) if (!first.has(b)) { first.set(b, first.size); after.set(b, new Set()) }
      for (let i = 1; i < bs.length; i++) after.get(bs[i - 1]).add(bs[i])
    }
    const indeg = new Map([...first.keys()].map((b) => [b, 0]))
    for (const set of after.values()) for (const b of set) indeg.set(b, indeg.get(b) + 1)
    const out = [], ready = [...indeg].filter(([, d]) => !d).map(([b]) => b)
    while (ready.length) {
      ready.sort((a, b) => first.get(a) - first.get(b))
      const b = ready.shift()
      out.push(b)
      for (const c of after.get(b)) { indeg.set(c, indeg.get(c) - 1); if (!indeg.get(c)) ready.push(c) }
    }
    return out.length === first.size ? out : [...first.keys()]
  }

  /** Every vertex lists its bones in `order` (bones not in it go last). */
  function orderInfluences(model, order) {
    const rank = new Map(order.map((b, i) => [b, i]))
    const r = (b) => (rank.has(b) ? rank.get(b) : 1e6 + b)
    const m = copy(model)
    for (const p of m.points) if (p.w) p.w.sort((a, b) => r(a[0]) - r(b[0]))
    return m
  }

  /** 直接: one bone's weight on the picked vertices moved by `delta`, or set to `value` (0..1). */
  function nudgeWeights(model, idxs, bone, delta, value) {
    const m = copy(model)
    for (const i of idxs) {
      const p = m.points[i]
      if (!p) continue
      const has = p.w.some(([b]) => b === bone)
      const cur = has ? p.w.find(([b]) => b === bone)[1] : 0
      const next = value != null ? value : cur + delta
      if (Math.abs(next - cur) < 1e-6) continue
      p.w = setWeight(has ? p.w : [...p.w, [bone, 0]], bone, next)
    }
    return m
  }

  /** The mean weight of `bone` over the vertices `idxs` (null when none of them has it). */
  function meanWeight(model, idxs, bone) {
    let sum = 0, n = 0, any = false
    for (const i of idxs) {
      const p = model.points[i]
      if (!p) continue
      const e = p.w.find(([b]) => b === bone)
      if (e) any = true
      sum += e ? e[1] : 0; n++
    }
    return any && n ? sum / n : null
  }

  /** How many vertices each bone moves: Map(bone → count). */
  function boneCounts(model) {
    const out = new Map()
    for (const p of model.points) for (const [b, w] of p.w || []) if (w > 1e-4) out.set(b, (out.get(b) || 0) + 1)
    return out
  }

  /** Each new vertex's source vertex (or -1): what keeps the deform keys of kept vertices. */
  const remapOf = (model) => model.points.map((p) => p.src)

  return { fromAttachment, toAttachment, triangulate, sampleAt, placeAt, addPoint, removePoints, movePoints, reset, newHull, trace, generate, remapOf, pointInPoly,
    fromImageMesh, toWeighted, toUnweighted, setWeight, paintWeights, smoothWeights, pruneWeights, removeBone, boneCounts,
    traceOutline, TRACE_DEFAULTS, constrainedDelaunay, boneOrder, orderInfluences, nudgeWeights, meanWeight, addEdge, removeEdge }
})
