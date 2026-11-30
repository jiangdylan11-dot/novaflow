// 读 Word 需求文档 (foart-docx-reader.js): headings, paragraphs and tables of word/document.xml, in document order.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import vm from 'node:vm'

const renderer = join(dirname(fileURLToPath(import.meta.url)), '../../renderer')
vm.runInThisContext(readFileSync(join(renderer, 'foart-docx-reader.js'), 'utf8'), { filename: 'foart-docx-reader.js' })
const D = globalThis.FoartDocx

// a minimal zip: entries deflated (method 8) or stored (0), with a central directory
function zip(entries, method = 8) {
  const parts = [], central = []; let offset = 0
  const le = (n, size) => { const b = Buffer.alloc(size); size === 2 ? b.writeUInt16LE(n) : b.writeUInt32LE(n >>> 0); return b }
  for (const [name, text] of entries) {
    const raw = Buffer.from(text, 'utf8'), data = method === 8 ? deflateRawSync(raw) : raw, n = Buffer.from(name, 'utf8')
    const local = Buffer.concat([le(0x04034b50, 4), le(20, 2), le(0, 2), le(method, 2), le(0, 2), le(0, 2), le(0, 4), le(data.length, 4), le(raw.length, 4), le(n.length, 2), le(0, 2), n, data])
    central.push(Buffer.concat([le(0x02014b50, 4), le(20, 2), le(20, 2), le(0, 2), le(method, 2), le(0, 2), le(0, 2), le(0, 4), le(data.length, 4), le(raw.length, 4), le(n.length, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(offset, 4), n]))
    parts.push(local); offset += local.length
  }
  const dir = Buffer.concat(central)
  return new Uint8Array(Buffer.concat([...parts, dir, le(0x06054b50, 4), le(0, 2), le(0, 2), le(entries.length, 2), le(entries.length, 2), le(dir.length, 4), le(offset, 4), le(0, 2)]))
}
const p = (text, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const cell = (...texts) => `<w:tc>${texts.map((t) => p(t)).join('')}</w:tc>`
const document = `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${p('甜入心境-美术需求文档')}${p('动画', '2')}${p('SCATTER符号', 'Heading3')}${p('触发技能动画（不循环）：棒棒糖正反旋转各两圈')}${p('时长：3～5s &amp; 应用场景')}<w:tbl><w:tr>${cell('序号')}${cell('名称')}</w:tr><w:tr>${cell('1')}${cell('购买按钮', '中：购买免费游戏')}</w:tr></w:tbl>${p('特效', '2')}</w:body></w:document>`

for (const method of [8, 0]) test('a docx is read as headings, paragraphs and table rows (zip method ' + method + ')', async () => {
  const doc = await D.read(zip([['[Content_Types].xml', '<x/>'], ['word/document.xml', document]], method))
  assert.deepEqual(doc.headings, ['动画', 'SCATTER符号', '特效'])
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'heading', 'heading', 'paragraph', 'paragraph', 'table', 'heading'])
  assert.deepEqual(doc.blocks[5].rows, [['序号', '名称'], ['1', '购买按钮 / 中：购买免费游戏']])
  assert.equal(doc.text, ['甜入心境-美术需求文档', '## 动画', '### SCATTER符号', '触发技能动画（不循环）：棒棒糖正反旋转各两圈', '时长：3～5s & 应用场景', '| 序号 | 名称 |', '| 1 | 购买按钮 / 中：购买免费游戏 |', '## 特效'].join('\n'))
})

test('a file that is not a docx is refused in words', async () => {
  await assert.rejects(() => D.read(new Uint8Array(64)), /不是 Word 文档/)
  await assert.rejects(() => D.read(zip([['other.xml', '<x/>']])), /没有正文/)
})

test('a long document is cut with a note', async () => {
  const long = `<w:document><w:body>${Array.from({ length: 400 }, (_, i) => p('第 ' + i + ' 条需求，文字文字文字文字文字文字')).join('')}</w:body></w:document>`
  const doc = await D.read(zip([['word/document.xml', long]]), { limit: 500 })
  assert.ok(doc.text.length < 540 && doc.text.endsWith('后面的没有读）'))
})

test('桃子 describes a staged docx and a Spine project layer by layer', async () => {
  for (const name of ['foart-set-plan.js', 'xiaotao-project-files.js']) vm.runInThisContext(readFileSync(join(renderer, name), 'utf8'), { filename: name })
  const F = globalThis.FoartXiaotaoFiles
  const bytes = zip([['word/document.xml', document]])
  const doc = await F.describe({ name: '需求.docx', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) })
  assert.equal(doc.kind, 'doc')
  assert.deepEqual(doc.headings, ['动画', 'SCATTER符号', '特效'])
  assert.ok(doc.text.includes('棒棒糖正反旋转各两圈'))
  const spine = JSON.stringify({ skeleton: { spine: '4.2.19' }, bones: [{ name: 'root' }], slots: [{ name: 'fx', bone: 'root', blend: 'additive' }],
    skins: [{ name: 'default', attachments: { fx: { a: { width: 40, height: 30 }, b: { width: 40, height: 30 }, c: { width: 40, height: 30 } } } }],
    animations: { loop: { slots: { fx: { attachment: [{ name: 'a' }, { time: 0.1, name: 'b' }, { time: 0.2, name: 'c' }, { time: 0.3, name: 'a' }] } } } } })
  const read = await F.describe({ name: 'btn.json', text: async () => spine })
  assert.match(read.text, /逐层：\n动画 loop（0\.3 秒，1 层）：fx=序列 3 帧 循环 additive 40×30/)
  assert.equal(read.layers[0].layers[0].loop, true)
  const upload = readFileSync(join(renderer, 'xiaotao-upload.js'), 'utf8'), agent = readFileSync(join(renderer, 'xiaotao-art-agent.js'), 'utf8')
  assert.ok(upload.includes("format('docx', 'tool'") && agent.includes('psd|json|atlas|docx'))
})
