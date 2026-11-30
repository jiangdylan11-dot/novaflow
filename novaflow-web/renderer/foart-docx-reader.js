// 读 Word 需求文档（.docx）。桃子接「按文档做整套动画特效」时要先看懂文档；以前只收图片 / 视频 / 音频 / PSD / Spine。
// .docx = zip 包里的 word/document.xml。只取文字：段落（带标题级别）和表格（一行一条），图片不读。在页面里读，不上传。
//   const doc = await FoartDocx.read(file)        // file = File / Blob / ArrayBuffer / Uint8Array
//   doc.blocks   [{ type:'heading', level, text } | { type:'paragraph', text } | { type:'table', rows:[[格…]] }]
//   doc.text     给模型看的纯文本（标题前加 #，表格一行用 | 隔开）
;(function (root) {
  'use strict'
  const u16 = (b, o) => b[o] | (b[o + 1] << 8)
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

  async function bytesOf(input) {
    if (input instanceof Uint8Array) return input
    if (input instanceof ArrayBuffer) return new Uint8Array(input)
    if (input && typeof input.arrayBuffer === 'function') return new Uint8Array(await input.arrayBuffer())
    throw new Error('读不了这个文件')
  }
  async function inflateRaw(data) {
    if (typeof DecompressionStream !== 'function') throw new Error('当前浏览器不能解压 Word 文档，请更新浏览器')
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  }
  /** zip 里按名字取一个文件（走末尾的中央目录）。 */
  async function zipEntry(bytes, wanted) {
    let end = -1
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) if (u32(bytes, i) === 0x06054b50) { end = i; break }
    if (end < 0) throw new Error('这不是 Word 文档（.docx）')
    const count = u16(bytes, end + 10)
    let at = u32(bytes, end + 16)
    for (let n = 0; n < count && at + 46 <= bytes.length && u32(bytes, at) === 0x02014b50; n++) {
      const method = u16(bytes, at + 10), packed = u32(bytes, at + 20), nameLength = u16(bytes, at + 28), extra = u16(bytes, at + 30), comment = u16(bytes, at + 32), local = u32(bytes, at + 42)
      const name = new TextDecoder('utf-8').decode(bytes.subarray(at + 46, at + 46 + nameLength))
      if (name === wanted) {
        const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28), data = bytes.subarray(start, start + packed)
        if (method === 0) return data
        if (method === 8) return inflateRaw(data)
        throw new Error('Word 文档的压缩方式不支持')
      }
      at += 46 + nameLength + extra + comment
    }
    return null
  }
  const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&')
  function paragraph(xml) {
    const style = /<w:pStyle\s+w:val="([^"]+)"/.exec(xml), outline = /<w:outlineLvl\s+w:val="(\d+)"/.exec(xml)
    let text = ''
    for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>/g)) text += m[1] != null ? unescape(m[1]) : ' '
    text = text.replace(/\s+/g, ' ').trim()
    let level = 0
    if (outline) level = Number(outline[1]) + 1
    else if (style) { const h = /^(?:heading|标题|title)\s*(\d)?$/i.exec(style[1]) || /^(\d)$/.exec(style[1]); if (h) level = Number(h[1] || 1) }
    return { text, level: Math.min(6, level) }
  }
  function blocksOf(xml) {
    const body = (/<w:body>([\s\S]*)<\/w:body>/.exec(xml) || [0, xml])[1], blocks = []
    // top-level paragraphs and tables in document order (a table's own paragraphs belong to its cells)
    const re = /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>/g
    for (const m of body.matchAll(re)) {
      const part = m[0]
      if (part.startsWith('<w:tbl>')) {
        const rows = []
        for (const row of part.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)) {
          const cells = [...row[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((cell) => [...cell[0].matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((p) => paragraph(p[0]).text).filter(Boolean).join(' / '))
          if (cells.some(Boolean)) rows.push(cells)
        }
        if (rows.length) blocks.push({ type: 'table', rows })
      } else {
        const p = paragraph(part)
        if (p.text) blocks.push(p.level ? { type: 'heading', level: p.level, text: p.text } : { type: 'paragraph', text: p.text })
      }
    }
    return blocks
  }
  function textOf(blocks, limit = 12000) {
    const lines = []
    for (const b of blocks) {
      if (b.type === 'heading') lines.push('#'.repeat(b.level) + ' ' + b.text)
      else if (b.type === 'paragraph') lines.push(b.text)
      else for (const row of b.rows) lines.push('| ' + row.join(' | ') + ' |')
    }
    const text = lines.join('\n')
    return text.length > limit ? text.slice(0, limit) + '\n…（文档太长，后面的没有读）' : text
  }
  async function read(input, options = {}) {
    const xml = await zipEntry(await bytesOf(input), 'word/document.xml')
    if (!xml) throw new Error('Word 文档里没有正文')
    const blocks = blocksOf(new TextDecoder('utf-8').decode(xml))
    return { blocks, text: textOf(blocks, options.limit), headings: blocks.filter((b) => b.type === 'heading').map((b) => b.text) }
  }
  const api = Object.freeze({ read, blocksOf, textOf })
  if (typeof module === 'object' && module.exports) module.exports = api
  root.FoartDocx = api
})(typeof window === 'undefined' ? globalThis : window)
