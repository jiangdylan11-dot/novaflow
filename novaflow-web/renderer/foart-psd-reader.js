// Reads a Photoshop file in the page: the layer list (groups, names, places, visibility) and, on request, the
// pixels of one layer or of a whole group. The file is read in slices, so a 700 MB PSD costs its layer table
// first and each asked-for layer after; the bytes never leave the machine.
//   FoartPsd.read(file)                 -> doc { width, height, depth, layers:[{ id, name, path, kind, ... }] }
//   FoartPsd.layerRgba(doc, id)         -> { width, height, left, top, data } of one pixel layer (its mask applied)
//   FoartPsd.render(doc, id)            -> canvas of a layer, or of a group with its visible children composited
//   FoartPsd.summary(doc, limit)        -> a short text of the tree for 桃子
//   FoartPsd.find(doc, words)           -> layers whose name or path fits what was said
// 8-bit RGB / grayscale PSD and PSB. Layer styles and adjustment layers are not drawn (the layer's own pixels are).
;(function (root) {
  'use strict'
  const BIG_KEYS = new Set(['LMsk', 'Lr16', 'Lr32', 'Layr', 'Mt16', 'Mt32', 'Mtrn', 'Alph', 'FMsk', 'lnk2', 'FEid', 'FXid', 'PxSD'])
  const BLENDS = { norm: 'source-over', pass: 'source-over', mul: 'multiply', scrn: 'screen', over: 'overlay', lddg: 'lighter', div: 'color-dodge', dark: 'darken', lite: 'lighten', sLit: 'soft-light', hLit: 'hard-light', diff: 'difference' }
  const fail = (message) => { throw Object.assign(new Error(message), { psd: true }) }

  /** A window over the file: get(offset, length) answers a DataView, reading more of the file when it has to. */
  function windowOver(file) {
    let start = 0, view = new DataView(new ArrayBuffer(0))
    return async function get(offset, length) {
      if (offset < 0 || offset + length > file.size) fail('PSD 文件不完整')
      if (offset < start || offset + length > start + view.byteLength) {
        const size = Math.min(file.size - offset, Math.max(length, 1 << 20))
        view = new DataView(await file.slice(offset, offset + size).arrayBuffer()); start = offset
      }
      return new DataView(view.buffer, view.byteOffset + offset - start, length)
    }
  }
  const ascii = (view, at, length) => { let text = ''; for (let i = 0; i < length; i++) text += String.fromCharCode(view.getUint8(at + i)); return text }
  const utf16 = (view, at, count) => { let text = ''; for (let i = 0; i < count; i++) { const code = view.getUint16(at + i * 2); if (code) text += String.fromCharCode(code) } return text }
  const long = (view, at, big) => big ? view.getUint32(at) * 4294967296 + view.getUint32(at + 4) : view.getUint32(at)

  async function read(file) {
    const get = windowOver(file)
    const head = await get(0, 26)
    if (ascii(head, 0, 4) !== '8BPS') fail('这不是 Photoshop 文件')
    const version = head.getUint16(4), big = version === 2
    if (version !== 1 && version !== 2) fail('不认识的 PSD 版本')
    const channels = head.getUint16(12), height = head.getUint32(14), width = head.getUint32(18), depth = head.getUint16(22), mode = head.getUint16(24)
    let at = 26
    at += 4 + (await get(at, 4)).getUint32(0)                       // colour mode data
    at += 4 + (await get(at, 4)).getUint32(0)                       // image resources
    const sectionSize = long(await get(at, big ? 8 : 4), 0, big); at += big ? 8 : 4
    const doc = { file, name: String(file.name || ''), version, big, channels, width, height, depth, mode, layers: [], mergedAt: at + sectionSize, note: '' }
    if (depth !== 8) { doc.note = '这个 PSD 是 ' + depth + ' 位色深，目前只读得出整张合成图，读不出单个图层（在 Photoshop 里转成 8 位再存一份即可）'; return doc }
    if (![1, 3].includes(mode)) { doc.note = '这个 PSD 不是 RGB 或灰度模式，目前只读得出图层名字'; }
    if (!sectionSize) return doc
    const infoSize = long(await get(at, big ? 8 : 4), 0, big); at += big ? 8 : 4
    if (!infoSize) return doc
    const count = Math.abs((await get(at, 2)).getInt16(0)); at += 2
    const records = []
    for (let index = 0; index < count; index++) {
      const box = await get(at, 18)
      const top = box.getInt32(0), left = box.getInt32(4), bottom = box.getInt32(8), right = box.getInt32(12), channelCount = box.getUint16(16)
      at += 18
      const list = await get(at, channelCount * (big ? 10 : 6)), chans = []
      for (let c = 0; c < channelCount; c++) chans.push({ id: list.getInt16(c * (big ? 10 : 6)), length: long(list, c * (big ? 10 : 6) + 2, big) })
      at += channelCount * (big ? 10 : 6)
      const tail = await get(at, 16)
      if (ascii(tail, 0, 4) !== '8BIM') fail('PSD 图层表读不出来')
      const blend = ascii(tail, 4, 4).trim(), opacity = tail.getUint8(8), clipping = tail.getUint8(9), flags = tail.getUint8(10), extraSize = tail.getUint32(12)
      at += 16
      const extra = await get(at, extraSize), extraAt = at
      at += extraSize
      let p = 0
      const maskSize = extra.getUint32(p); p += 4
      let mask = null
      if (maskSize >= 18) mask = { top: extra.getInt32(p), left: extra.getInt32(p + 4), bottom: extra.getInt32(p + 8), right: extra.getInt32(p + 12), fill: extra.getUint8(p + 16), off: (extra.getUint8(p + 17) & 2) !== 0 }
      p += maskSize
      p += 4 + extra.getUint32(p)                                    // blending ranges
      const nameLength = extra.getUint8(p)
      let name = ascii(extra, p + 1, nameLength)
      p += Math.ceil((nameLength + 1) / 4) * 4
      let section = 0, text = false, smart = false, adjust = false
      while (p + 12 <= extraSize) {
        const key = ascii(extra, p + 4, 4), wide = big && BIG_KEYS.has(key), size = long(extra, p + 8, wide), dataAt = p + (wide ? 16 : 12)
        if (key === 'luni') name = utf16(extra, dataAt + 4, extra.getUint32(dataAt))
        else if (key === 'lsct' || key === 'lsdk') section = extra.getUint32(dataAt)
        else if (key === 'TySh') text = true
        else if (key === 'SoLd' || key === 'SoLE' || key === 'PlLd') smart = true
        else if (['levl', 'curv', 'hue2', 'brit', 'blnc', 'expA', 'vibA', 'blwh', 'phfl', 'mixr', 'clrL', 'nvrt', 'post', 'thrs', 'grdm', 'selc', 'SoCo', 'GdFl', 'PtFl'].includes(key)) adjust = true
        p = dataAt + size + (size % 2)
      }
      records.push({ name, top, left, bottom, right, chans, blend, opacity, clipping, hidden: (flags & 2) !== 0, mask, section, text, smart, adjust, extraAt })
    }
    // the pixels of every layer follow the table, in the same order
    for (const record of records) { record.dataAt = at; for (const chan of record.chans) at += chan.length }
    // stored bottom to top; read top to bottom, a folder record opens its group and the divider under it closes it
    const stack = [], rootChildren = []
    let serial = 0
    for (let index = records.length - 1; index >= 0; index--) {
      const record = records[index]
      if (record.section === 3) { stack.pop(); continue }
      const parent = stack[stack.length - 1] || null
      const layer = {
        id: 'L' + (++serial), name: record.name || '图层 ' + serial, kind: record.section === 1 || record.section === 2 ? 'group' : 'layer',
        parentId: parent ? parent.id : '', path: (parent ? parent.path + '/' : '') + (record.name || '图层 ' + serial),
        visible: !record.hidden, shown: !record.hidden && (!parent || parent.shown), opacity: record.opacity, blend: record.blend, clipping: record.clipping === 1,
        left: record.left, top: record.top, width: Math.max(0, record.right - record.left), height: Math.max(0, record.bottom - record.top),
        text: record.text, smart: record.smart, adjust: record.adjust && !(record.right - record.left), children: [], record,
      }
      doc.layers.push(layer); (parent ? parent.children : rootChildren).push(layer)
      if (layer.kind === 'group') stack.push(layer)
    }
    doc.children = rootChildren
    // a group's place is the box around what it holds
    const measure = (layer) => {
      if (layer.kind !== 'group') return layer.width && layer.height ? [layer.left, layer.top, layer.left + layer.width, layer.top + layer.height] : null
      let box = null
      for (const child of layer.children) { const b = measure(child); if (b) box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b }
      if (box) { layer.left = box[0]; layer.top = box[1]; layer.width = box[2] - box[0]; layer.height = box[3] - box[1] }
      return box
    }
    for (const layer of rootChildren) measure(layer)
    return doc
  }

  function unpackBits(source, at, end, target, offset, limit) {
    let out = offset
    while (at < end && out < limit) {
      const n = source[at++]
      if (n < 128) { const count = n + 1; for (let i = 0; i < count && out < limit; i++) target[out++] = source[at++] }
      else if (n > 128) { const count = 257 - n, value = source[at++]; for (let i = 0; i < count && out < limit; i++) target[out++] = value }
    }
  }
  async function inflate(bytes) {
    if (typeof root.DecompressionStream !== 'function') fail('这个浏览器解不开这个 PSD 的压缩方式')
    const stream = new Blob([bytes]).stream().pipeThrough(new root.DecompressionStream('deflate'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  }
  /** One channel's bytes -> width*height values. */
  async function plane(bytes, width, height, big) {
    const out = new Uint8Array(width * height)
    if (!width || !height || bytes.length < 2) return out
    const compression = (bytes[0] << 8) | bytes[1]
    if (compression === 0) out.set(bytes.subarray(2, 2 + out.length))
    else if (compression === 1) {
      const step = big ? 4 : 2
      let at = 2 + height * step
      for (let y = 0; y < height; y++) {
        let length = 0
        for (let i = 0; i < step; i++) length = length * 256 + bytes[2 + y * step + i]
        unpackBits(bytes, at, at + length, out, y * width, (y + 1) * width); at += length
      }
    } else {
      const raw = await inflate(bytes.subarray(2))
      out.set(raw.subarray(0, out.length))
      if (compression === 3) for (let y = 0; y < height; y++) for (let x = 1; x < width; x++) out[y * width + x] = (out[y * width + x] + out[y * width + x - 1]) & 255
    }
    return out
  }

  /** The pixels of one layer (not a group), straight alpha, its layer mask applied. */
  async function layerRgba(doc, id) {
    const layer = doc.layers.find(item => item.id === id)
    if (!layer || layer.kind !== 'layer') fail('PSD 里没有这个图层')
    const { width, height } = layer, record = layer.record
    if (!width || !height) return { width: 0, height: 0, left: layer.left, top: layer.top, data: new Uint8ClampedArray(0) }
    if (width * height > 8192 * 8192) fail('图层「' + layer.name + '」太大（' + width + '×' + height + '）')
    const total = record.chans.reduce((sum, chan) => sum + chan.length, 0)
    const bytes = new Uint8Array(await doc.file.slice(record.dataAt, record.dataAt + total).arrayBuffer())
    const data = new Uint8ClampedArray(width * height * 4)
    const gray = doc.mode === 1
    let at = 0, alphaSeen = false, maskPlane = null
    for (const chan of record.chans) {
      const part = bytes.subarray(at, at + chan.length); at += chan.length
      if (chan.id === -2 && record.mask) {
        const mw = Math.max(0, record.mask.right - record.mask.left), mh = Math.max(0, record.mask.bottom - record.mask.top)
        if (!record.mask.off && mw && mh) maskPlane = { values: await plane(part, mw, mh, doc.big), width: mw, height: mh }
        continue
      }
      if (chan.id < -1 || chan.id > 2) continue
      const values = await plane(part, width, height, doc.big)
      if (chan.id === -1) { alphaSeen = true; for (let i = 0; i < values.length; i++) data[i * 4 + 3] = values[i] }
      else if (gray && chan.id === 0) for (let i = 0; i < values.length; i++) { data[i * 4] = values[i]; data[i * 4 + 1] = values[i]; data[i * 4 + 2] = values[i] }
      else if (!gray) for (let i = 0; i < values.length; i++) data[i * 4 + chan.id] = values[i]
    }
    if (!alphaSeen) for (let i = 3; i < data.length; i += 4) data[i] = 255
    if (maskPlane) {
      const mask = record.mask
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const mx = x + layer.left - mask.left, my = y + layer.top - mask.top
        const value = mx >= 0 && my >= 0 && mx < maskPlane.width && my < maskPlane.height ? maskPlane.values[my * maskPlane.width + mx] : mask.fill
        if (value < 255) data[(y * width + x) * 4 + 3] = Math.round(data[(y * width + x) * 4 + 3] * value / 255)
      }
    }
    return { width, height, left: layer.left, top: layer.top, data }
  }

  const makeCanvas = (width, height) => {
    const canvas = root.document.createElement('canvas'); canvas.width = Math.max(1, width); canvas.height = Math.max(1, height); return canvas
  }
  async function paintLayer(doc, layer, onLayer) {
    const pixels = await layerRgba(doc, layer.id)
    if (!pixels.width) return null
    const canvas = makeCanvas(pixels.width, pixels.height)
    canvas.getContext('2d').putImageData(new root.ImageData(pixels.data, pixels.width, pixels.height), 0, 0)
    onLayer?.(layer,canvas,pixels.data)
    return canvas
  }
  /** Draw the children (top first in the list) onto ctx, whose origin is (originX, originY) in document pixels. */
  async function paintChildren(doc, children, ctx, originX, originY, everything, onLayer) {
    for (let index = children.length - 1; index >= 0; index--) {
      const child = children[index]
      if (child.clipping) continue                                 // drawn with the layer it is clipped to
      if (!everything && !child.visible) continue
      let picture = null, left = child.left, top = child.top
      if (child.kind === 'group') {
        if (!child.width || !child.height) continue
        picture = makeCanvas(child.width, child.height)
        await paintChildren(doc, child.children, picture.getContext('2d'), child.left, child.top, false, onLayer)
      } else {
        picture = await paintLayer(doc, child, onLayer)
      }
      if (!picture) continue
      // the layers above it that are clipped to it only show where it has pixels
      for (let above = index - 1; above >= 0 && children[above].clipping; above--) {
        const clip = children[above]
        if (!clip.visible || clip.kind !== 'layer') continue
        const top2 = await paintLayer(doc, clip, onLayer)
        if (!top2) continue
        const pc = picture.getContext('2d')
        pc.globalAlpha = clip.opacity / 255; pc.globalCompositeOperation = 'source-atop'
        pc.drawImage(top2, clip.left - left, clip.top - top); pc.globalAlpha = 1; pc.globalCompositeOperation = 'source-over'
      }
      ctx.globalAlpha = child.opacity / 255
      ctx.globalCompositeOperation = BLENDS[child.blend] || 'source-over'
      ctx.drawImage(picture, left - originX, top - originY)
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
    }
  }
  /** A canvas of one layer or one group (cropped to its own box). The asked-for item is drawn even when hidden. */
  async function render(doc, id) {
    const layer = doc.layers.find(item => item.id === id)
    if (!layer) fail('PSD 里没有这个图层')
    if (!layer.width || !layer.height) fail('「' + layer.name + '」里没有像素')
    if (layer.kind === 'layer') return { canvas: await paintLayer(doc, layer), left: layer.left, top: layer.top, layer }
    const canvas = makeCanvas(layer.width, layer.height)
    await paintChildren(doc, layer.children, canvas.getContext('2d'), layer.left, layer.top, false)
    return { canvas, left: layer.left, top: layer.top, layer }
  }
  /** The whole picture as Photoshop saved it (needs "maximise compatibility", else the layers are composited here). */
  async function renderWhole(doc, {onLayer}={}) {
    const canvas = makeCanvas(doc.width, doc.height)
    await paintChildren(doc, doc.children || [], canvas.getContext('2d'), 0, 0, false, onLayer)
    return { canvas, left: 0, top: 0, layer: null }
  }

  const plainName = (text) => String(text || '').toLowerCase().replace(/[\s_\-—·.／/\\]+/g, '')
  /** Layers that fit a word the user said: an exact name first, then a name that holds it, then a path that does. */
  function find(doc, words) {
    const want = plainName(words)
    if (!want) return []
    const usable = doc.layers.filter(layer => layer.width && layer.height)
    const byId = usable.filter(layer => layer.id.toLowerCase() === String(words).trim().toLowerCase())
    if (byId.length) return byId
    for (const test of [layer => plainName(layer.name) === want, layer => plainName(layer.path) === want, layer => plainName(layer.name).includes(want), layer => plainName(layer.path).includes(want)]) {
      const hits = usable.filter(test)
      if (hits.length) return hits
    }
    return []
  }

  /** The tree in a few lines: id, name, size and place; groups before their children. Cut to `limit` characters. */
  function summary(doc, limit = 2400) {
    const pixelLayers = doc.layers.filter(layer => layer.kind === 'layer').length, groups = doc.layers.length - pixelLayers
    const head = 'PSD ' + doc.width + '×' + doc.height + '，' + groups + ' 个组、' + pixelLayers + ' 个图层' + (doc.note ? '。' + doc.note : '')
    const lines = []
    const walk = (items, depth) => {
      for (const layer of items) {
        lines.push('  '.repeat(depth) + layer.id + (layer.kind === 'group' ? ' [组] ' : ' ') + layer.name + (layer.width ? ' ' + layer.width + '×' + layer.height + '@' + layer.left + ',' + layer.top : ' (空)') + (layer.visible ? '' : ' 隐藏') + (layer.text ? ' 文字' : ''))
        if (layer.kind === 'group') walk(layer.children, depth + 1)
      }
    }
    walk(doc.children || [], 0)
    let text = head, shown = 0
    for (const line of lines) { if (text.length + line.length + 1 > limit) break; text += '\n' + line; shown++ }
    if (shown < lines.length) text += '\n…还有 ' + (lines.length - shown) + ' 项没列出（按名字照样取得到）'
    return text
  }

  // The numbered contact sheet uses the same IDs as find(). Names and screen
  // position alone cannot distinguish two visually different numbered layers.
  function visibleLayers(doc) {
    const out = []
    const walk = children => {
      for (const item of children || []) {
        if (!item.visible) continue
        if (item.kind === 'group') walk(item.children)
        else if (item.width && item.height && !item.clipping && item.left < doc.width && item.top < doc.height &&
          item.left + item.width > 0 && item.top + item.height > 0) out.push(item)
      }
    }
    walk(doc.children)
    return out
  }

  function needsVisualIndex(doc, request) {
    const visible = visibleLayers(doc)
    if (!visible.length || /不(?:要|用|必|许)?(?:上传|看图|外发)|仅看图层名|只看图层名|只读结构|只列图层/i.test(request)) return false
    if (/看(?:一下|看)?(?:画面|图)|图案|视觉|长什么样|长啥样|颜色|外形|样式/.test(request)) return true
    if (/\bL\d+\b/i.test(request)) return false
    const counts = new Map()
    const stems = visible.map(layer => layer.name.toLowerCase().replace(/[\d\s_./-]+/g,''))
    for (const stem of stems) counts.set(stem,(counts.get(stem)||0)+1)
    return stems.filter(stem => !stem || counts.get(stem)>1).length*2 >= visible.length
  }

  // Group by centers on the original canvas. The layer stack is paint order,
  // often the reverse of reading order. Never use it to assign a neighbor.
  function alignment(doc) {
    const visible=visibleLayers(doc).filter(l=>l.width<doc.width*.8&&l.height<doc.height*.8)
    const lines=(axis,size,order)=>{
      const center=l=>l[axis]+l[size]/2, groups=[]
      for(const item of visible.sort((a,b)=>center(a)-center(b))){
        const group=groups.find(row=>row.every(l=>Math.abs(center(item)-center(l))<=Math.min(item[size],l[size])*.33))
        if(group)group.push(item)
        else groups.push([item])
      }
      return groups.filter(row=>row.length>1).map(row=>row.sort((a,b)=>a[order]-b[order]).map(l=>l.id))
    }
    return {leftToRight:lines('top','height','left'),topToBottom:lines('left','width','top')}
  }

  // A bounding box can overlap an asset that was cut around its neighbour.
  // Inspect the original alpha planes, never the contact sheet or layer names.
  // This is a composition fact only. It cannot select an object for an edit.
  function layerContact(doc) {
    const area=l=>l.width*l.height
    const eligible=doc.layers.filter(l=>l.shown&&l.kind==='layer'&&!l.clipping&&!l.parentId&&
      l.blend==='norm'&&l.opacity===255&&l.left>=0&&l.top>=0&&l.left+l.width<=doc.width&&
      l.top+l.height<=doc.height&&area(l)>=doc.width*doc.height*.04&&area(l)<=doc.width*doc.height*.6)
    if(eligible.length>12||doc.layers.some(l=>l.shown&&l.clipping))return null
    // Only describe one unambiguous, substantial intersection of peer layers.
    let pair
    for(const [i,front] of eligible.entries())for(const back of eligible.slice(i+1)){
      const x=Math.max(front.left,back.left),y=Math.max(front.top,back.top)
      const w=Math.min(front.left+front.width,back.left+back.width)-x
      const h=Math.min(front.top+front.height,back.top+back.height)-y
      const ratio=w*h/Math.min(area(front),area(back))
      if(w<8||h<8||ratio<.15||ratio>.9)continue
      if(pair)return null
      pair={front,back,x,y,w,h}
    }
    if(!pair)return null
    const {front,back,x,y,w,h}=pair
    if(w*h>2000000)return null
    let alpha,contact
    // Painting is back to front. Retain only one byte per shared pixel.
    function sample(layer,data) {
      if(layer!==front&&layer!==back)return
      if(layer===back)alpha=new Uint8Array(w*h)
      if(!alpha)return
      let shared=0,near=0,frontArea=0,backArea=0
      for(let j=0;j<h;j++){
        let offset=((y+j-layer.top)*layer.width+x-layer.left)*4+3
        for(let i=0;i<w;i++,offset+=4){
          const k=j*w+i,opaque=data[offset]>=128
          if(layer===back){alpha[k]=opaque;continue}
          backArea+=alpha[k]
          if(!opaque)continue
          frontArea++
          if(alpha[k])shared++
          else if(i>=2&&alpha[k-2]||i+2<w&&alpha[k+2]||j>=2&&alpha[k-2*w]||j+2<h&&alpha[k+2*w])near++
        }
      }
      if(layer===back)return
      alpha=null
      const smaller=Math.min(frontArea,backArea)
      if(smaller<w*h*.03||near<Math.max(16,Math.min(w,h)*.35)||shared>smaller*.01)return
      const middle=(x+w/2)/doc.width
      contact={front:front.id,back:back.id,shared,near,side:middle<.36?'左侧':middle>.64?'右侧':'中间'}
    }
    return {sample,result:()=>contact}
  }

  async function visualIndex(doc, current, {overviewOnly=false}={}) {
    const layers = visibleLayers(doc).sort((a,b)=>a.top-b.top||a.left-b.left)
    // The editor's mutation limit is not a limit on what we can inspect.
    // Fit a larger inventory in the same sheet, keeping labels legible and
    // the independent source/decode budgets. Never silently omit layers.
    const width=1152, row=114
    const columns=overviewOnly?6:Math.max(6, Math.ceil(layers.length/10))
    if (!layers.length || width/columns<112 || doc.width*doc.height>12000000 ||
      doc.layers.reduce((n,l)=>n+l.width*l.height,0)>32000000 || !current()) return null
    const step=width/columns
    const scale=Math.min(width/doc.width,620/doc.height,1)
    const h=Math.ceil(doc.height*scale)
    const canvas=makeCanvas(width,h+(overviewOnly?0:row*Math.ceil(layers.length/columns)))
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#151924';ctx.fillRect(0,0,canvas.width,canvas.height)
    // Encode only the reference sheet. Preserve every label and pixel dimension;
    // the original document is still used for extraction, never this preview.
    const snapshot=()=>{
      const webp=canvas.toDataURL('image/webp',0.92)
      return webp.startsWith('data:image/webp;')?webp:canvas.toDataURL('image/jpeg',0.91)
    }
    const pending=new Map(layers.map((layer,i)=>[layer.id,i]))
    ctx.textAlign='center';ctx.font='bold 20px sans-serif'
    const contact=overviewOnly?null:layerContact(doc)
    const drawTile=(layer,tile,pixels)=>{
      if(pixels)contact?.sample(layer,pixels)
      const i=pending.get(layer.id)
      if(i===undefined)return
      pending.delete(layer.id)
      const x=i%columns*step, y=h+Math.floor(i/columns)*row
      ctx.fillStyle='#465160';ctx.fillRect(x+2,y+2,step-4,row-31)
      const k=Math.min((step-8)/tile.width,(row-35)/tile.height,2)
      ctx.drawImage(tile,x+(step-k*tile.width)/2,y+(row-27-k*tile.height)/2,k*tile.width,k*tile.height)
      ctx.fillStyle='#fff';ctx.fillText(layer.id,x+step/2,y+row-7)
    }
    const whole=await renderWhole(doc,{onLayer:overviewOnly?undefined:drawTile})
    ctx.drawImage(whole.canvas,(width-doc.width*scale)/2,0,doc.width*scale,h)
    whole.canvas.width=1
    if(overviewOnly)return current()?{ids:[],dataUrl:snapshot()}:null
    // A visible layer may have no visible clipping base in the composite.
    for(const id of pending.keys()){
      if(!current())return null
      const {layer,canvas:tile}=await render(doc,id)
      drawTile(layer,tile)
      tile.width=1
    }
    const edge=contact?.result()
    return current()?{ids:layers.map(layer=>layer.id),dataUrl:snapshot(),...(edge?{edge}:{})}:null
  }

  root.FoartPsd = Object.freeze({ read, layerRgba, render, renderWhole, find, summary, needsVisualIndex, alignment, layerContact, visualIndex })
})(typeof window === 'undefined' ? globalThis : window)
