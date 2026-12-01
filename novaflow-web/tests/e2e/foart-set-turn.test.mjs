// 桃子的「整套动画特效」回合 (foart-set-turn.js): scale asked only when the evidence disagrees, ONE model call for the
// checklist, one "开始" to run it all, a report and one zip at the end; anything else goes back to 桃子 untouched.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import vm from 'node:vm'

const renderer = join(dirname(fileURLToPath(import.meta.url)), '../../renderer')
for (const name of ['spine-sequence-atlas.js', 'foart-spine-assemble.js', 'foart-spine-check.js', 'foart-set-plan.js', 'foart-set-runner.js', 'foart-set-turn.js']) vm.runInThisContext(readFileSync(join(renderer, name), 'utf8'), { filename: name })
const T = globalThis.FoartSetTurn

const flat = (w, h, c) => { const rgba = new Uint8Array(w * h * 4); for (let i = 0; i < rgba.length; i += 4) { rgba[i] = c[0]; rgba[i + 1] = c[1]; rgba[i + 2] = c[2]; rgba[i + 3] = 255 } return { rgba, width: w, height: h, cx: 100, cy: 100 } }
const psdDoc = { width: 1512, height: 3276, layers: ['icon/H1/H1', 'icon/H2/H2', 'btn/buy'].map((path) => ({ path, kind: 'layer', shown: true })) }
const REPLY = [
  'symbol | symbol | 图标动作 | 主介面2倍.psd | icon/H1/H1; icon/H2/H2 | -',
  'effect | symbol_remove | 图标消除 | - | - | G burst once 1.3: a frame of pink sugar glass lights up, then dissolves into sugar dust',
  'sweep | buy_sweep | 购买按钮扫光 | 主介面2倍.psd | btn/missing | -',
].join('\n')

function fakeHost({ uploads, reply = REPLY } = {}) {
  const said = [], asked = [], saved = [], progress = []
  const host = {
    uploads: () => uploads, ask: async (text) => { asked.push(text); if (reply instanceof Error) throw reply; return reply },
    say: (text) => said.push(text), user: (text) => said.push('我：' + text), clearUploads: () => {}, busy: () => {}, progress: (text) => progress.push(text),
    save: async (name, bytes) => saved.push({ name, bytes }),
    makers: ({ write }) => ({ picture: async () => flat(40, 44, [200, 80, 120]), sweep: async () => ({ frames: [flat(40, 44, [255, 255, 255])] }), screen: async () => null, write,
      effect: async () => ({ frames: Array.from({ length: 20 }, () => { const p = flat(64, 64, [255, 200, 90]); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.rgba[(y * 64 + x) * 4 + 3] = Math.round(255 * Math.max(0, 1 - Math.hypot(x - 31.5, y - 31.5) / 26)); return p }), blend: 'additive' }) }),
  }
  return { host, said, asked, saved, progress }
}
const docx = { name: '需求.docx', summary: 'Word 文档（2 个标题）：\n## 特效\n图标消除：消除特效（不循环）' }

test('a set request with files: one model call writes the checklist, 开始 runs it, a zip comes out', async () => {
  const { host, said, asked, saved } = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }] })
  const turn = T.create(host)
  assert.equal(await turn.handle('按文档做全套动画特效'), true)
  assert.equal(asked.length, 1)
  assert.ok(asked[0].includes('【需求文档】\n## 特效') && asked[0].includes('icon/H1/H1') && asked[0].includes('输出倍率：PSD ÷ 2'))
  assert.equal(turn.stage(), 'ready')
  assert.match(said.at(-1), /^输出：PSD ÷ 2（宽 756），依据：文件名写着 2 倍\n1\. 图标动作（图标动作）→ symbol\n2\. 图标消除（特效）→ symbol_remove，1 层：burst 一次 1\.3 秒\n共 2 项，要生成 1 段特效、0 段角色视频/)
  assert.match(said.at(-1), /有 1 项写得不能照做，先不做：.*btn\/missing/)
  assert.match(said.at(-1), /要现在开始吗？$/)
  assert.equal(await turn.handle('开始'), true)
  assert.equal(asked.length, 1)                                       // no second model call
  assert.match(said.at(-1), /^整套做完了：2 项成功。\n✓ 图标动作 → symbol/)
  assert.match(said.at(-1), /已打包：foart_需求_动画特效\.zip（2 个工程，6 个文件）/)
  assert.equal(turn.stage(), '')
  // the zip really holds the projects (stored entries with a central directory)
  const zip = saved[0].bytes, text = Buffer.from(zip).toString('latin1')
  for (const name of ['symbol/symbol.json', 'symbol/symbol.atlas', 'symbol/symbol.png', 'symbol_remove/symbol_remove.json']) assert.ok(text.includes(name), name)
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50); assert.equal(view.getUint16(zip.length - 12, true), 6)
  void inflateRawSync
})

test('the scale is asked once when name and document disagree, and the answer is used', async () => {
  const { host, said, asked } = fakeHost({ uploads: [{ ...docx, summary: docx.summary + '\n游戏分辨率：720*1280' }, { name: '主介面2倍.psd', psd: { ...psdDoc, height: 2688 } }] })
  const turn = T.create(host)
  await turn.handle('把整套动画特效做出来')
  assert.equal(asked.length, 0)
  assert.match(said.at(-1), /倍率的依据对不上：按文件名是 PSD ÷ 2（宽 756），按文档分辨率是 PSD ÷ 2\.1（宽 720）。按哪个出？/)
  assert.equal(await turn.handle('756'), true)
  assert.equal(asked.length, 1)
  assert.ok(asked[0].includes('输出倍率：PSD ÷ 2\n'))
  assert.match(said.at(-1), /^输出：PSD ÷ 2（宽 756），依据：你定的/)
  // 按文档 picks the other one
  const second = fakeHost({ uploads: [{ ...docx, summary: docx.summary + '\n游戏分辨率：720*1280' }, { name: '主介面2倍.psd', psd: { ...psdDoc, height: 2688 } }] })
  const turn2 = T.create(second.host)
  await turn2.handle('做全套特效'); await turn2.handle('按文档')
  assert.ok(second.asked[0].includes('输出倍率：PSD ÷ 2.1'))
})

test('what is not a set request, or a change of subject, goes back to 桃子', async () => {
  const { host, said, asked } = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }] })
  const turn = T.create(host)
  assert.equal(await turn.handle('帮我画一张海报'), null)
  assert.equal(await turn.handle('这个文档里有几条特效？'), null)
  await turn.handle('按文档做全套动画特效')
  assert.equal(await turn.handle('先帮我把图标抠出来'), null)        // not 开始: the checklist is dropped
  assert.equal(turn.stage(), '')
  await turn.handle('按文档做全套动画特效'); assert.equal(await turn.handle('算了'), true); assert.equal(said.at(-1), '好，这套先不做。')
  assert.equal(asked.length, 2)
  // a document alone: says what else is needed, no model call
  const alone = fakeHost({ uploads: [docx] }), t2 = T.create(alone.host)
  assert.equal(await t2.handle('按文档做全套动画特效'), true)
  assert.match(alone.said.at(-1), /还需要这款游戏的 PSD/); assert.equal(alone.asked.length, 0)
  // nothing handed over, the whole set asked for: 桃子 says what to give it and what it will do, no model call
  const empty = fakeHost({ uploads: [] })
  assert.equal(await T.create(empty.host).handle('做全套动画特效'), true)
  assert.match(empty.said.at(-1), /^可以做。把这款游戏的需求文档（Word）和 PSD/); assert.equal(empty.asked.length, 0)
  // an everyday sentence about "all effects" with nothing handed over is still not ours
  assert.equal(await T.create(fakeHost({ uploads: [] }).host).handle('把所有特效都删掉'), null)
})

test('a failed model call or an unusable checklist starts nothing', async () => {
  const failed = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }], reply: new Error('积分不足') }), turn = T.create(failed.host)
  await turn.handle('按文档做全套动画特效')
  assert.match(failed.said.at(-1), /清单没有写出来：积分不足。没有开始制作。/); assert.equal(turn.stage(), '')
  const junk = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }], reply: '好的，我来为您规划。' }), t2 = T.create(junk.host)
  await t2.handle('按文档做全套动画特效')
  assert.match(junk.said.at(-1), /模型写的清单用不了/); assert.equal(junk.saved.length, 0)
})

test('several PSDs: one model call each, told what is already planned; one call failing does not lose the rest', async () => {
  const two = { width: 1512, height: 3276, layers: ['op 1', 'op 1/big', 'op 1/big/big_wz'].map((path) => ({ path, kind: path.split('/').length < 3 ? 'group' : 'layer', shown: true })) }
  const replies = [REPLY.split('\n').slice(0, 2).join('\n'), new Error('本次回复未完成，已按实际用量结算。'), new Error('本次回复未完成，已按实际用量结算。'), 'effect | symbol_remove | 重复的 | - | - | G again once 1: a pink burst\nsweep | title_sweep | 标题扫光 | 大奖2倍.psd | op 1/big/big_wz | -']
  const { host, said, asked, progress } = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }, { name: '转场2倍.psd', psd: two }, { name: '大奖2倍.psd', psd: two }] })
  host.ask = async (text) => { asked.push(text); const reply = replies[asked.length - 1]; if (reply instanceof Error) throw reply; return reply }
  const turn = T.create(host)
  await turn.handle('按文档做全套动画特效')
  assert.equal(asked.length, 4)                                              // a call that fails is asked once more
  assert.equal(asked[1], asked[2])
  assert.ok(asked[0].includes('这次只写用到「主介面2倍.psd」的项（共 3 个 PSD，这是第 1 个）') && asked[0].includes('icon/H1/H1') && !asked[0].includes('op 1/big/big_wz'))
  assert.ok(asked[3].includes('已经排好的工程名，不要重复：symbol、symbol_remove') && asked[3].includes('不用 PSD 的通用项前面已经写过'))
  assert.deepEqual(progress.slice(0, 3), ['正在排清单（1 / 3）：主介面2倍.psd', '正在排清单（2 / 3）：转场2倍.psd', '正在排清单（3 / 3）：大奖2倍.psd'])
  // the repeated project is kept once; the PSD whose call failed is named
  assert.match(said.at(-1), /1\. 图标动作（图标动作）→ symbol\n2\. 图标消除（特效）→ symbol_remove[^\n]*\n3\. 标题扫光（扫光）→ title_sweep\n共 3 项/)
  assert.match(said.at(-1), /这几个 PSD 的清单没有写出来，先不做：转场2倍\.psd：本次回复未完成/)
  assert.equal(turn.stage(), 'ready')
})

// Local run 2026-11-30: the checklist model cannot see pictures and wrote "green girl / blue boy"; the video then drew a
// human girl in place of the blue dinosaur. Before a character video is made, the online model looks at the picture.
test('the run hands the makers a look() that asks the model with the character picture and keeps only a usable English sentence', async () => {
  const { host } = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }] })
  let look = null; const pictureAsks = []
  const plain = host.makers; host.makers = (options) => { look = options.look; return plain(options) }
  const turn = T.create(host)
  await turn.handle('按文档做全套动画特效'); await turn.handle('开始')
  assert.equal(typeof look, 'function')
  host.ask = async (text, pictures) => { pictureAsks.push([text, pictures]); return '"The blue baby dinosaur bounces lightly and waves its arms."' }
  assert.equal(await look('data:image/png;base64,AAAA', 'green girl drinks juice'), 'The blue baby dinosaur bounces lightly and waves its arms.')
  assert.ok(pictureAsks[0][0].includes('green girl drinks juice') && pictureAsks[0][0].includes('不要添加图里没有的'))
  assert.deepEqual(pictureAsks[0][1], ['data:image/png;base64,AAAA'])
  host.ask = async () => '好的，这是一只蓝色的小恐龙。'; assert.equal(await look('data:image/png;base64,AAAA', 'cheer'), '')
  host.ask = async () => { throw new Error('这条线路现在不能看图') }; assert.equal(await look('data:image/png;base64,AAAA', 'cheer'), '')
})

// Local run 2026-11-30: blind one-line effect descriptions gave a giant dollar coin for "icon win" and an invented
// "Free SPIN" text. The model now rewrites the description looking at the element, and looks at the result.
test('the makers also get seeEffect() and judgeEffect(): a sentence rewritten to the element that keeps what the layer draws, and a reason when the result is off', async () => {
  const { host } = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }] })
  let given = null; const plain = host.makers; host.makers = (options) => { given = options; return plain(options) }
  const turn = T.create(host)
  await turn.handle('按文档做全套动画特效'); await turn.handle('开始')
  const asks = []
  host.ask = async (text, pictures) => { asks.push([text, pictures]); return 'A soft golden halo pulses along the rounded outline of the candy, with tiny sparkles drifting outward.' }
  assert.match(await given.seeEffect('data:image/png;base64,AAAA', 'warm golden glow pulses behind winning icon'), /^A soft golden halo/)
  assert.ok(asks[0][0].includes('warm golden glow pulses behind winning icon') && asks[0][0].includes('必须保留这一层原本要画的东西'))
  host.ask = async () => 'OK'; assert.equal(await given.judgeEffect('data:image/png;base64,AAAA', 'a glow'), '')
  host.ask = async () => 'REDO：画面里出现了美元符号的金币'; assert.equal(await given.judgeEffect('data:image/png;base64,AAAA', 'a glow'), '画面里出现了美元符号的金币')
  host.ask = async () => { throw new Error('这条线路现在不能看图') }
  assert.deepEqual([await given.seeEffect('data:image/png;base64,AAAA', 'x'), await given.judgeEffect('data:image/png;base64,AAAA', 'x')], ['', ''])
})

// Live 2.0.512: the model ended its sentence with "no solid shapes" (a "no X" makes the generator draw X), and the judge
// called a layer's own "Free SPIN" lettering off-topic because the frames carry the layer itself.
test('a "no X" tail is cut from the rewritten effect sentence; the judge is shown the original element too', async () => {
  const { host } = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }] })
  let given = null; const plain = host.makers; host.makers = (options) => { given = options; return plain(options) }
  const turn = T.create(host)
  await turn.handle('按文档做全套动画特效'); await turn.handle('开始')
  host.ask = async () => 'Soft warm pink-gold glow hugging the heart outline, gentle pulsing halo, drifting tiny sparkles, smooth steady loop, no solid shapes.'
  assert.equal(await given.seeEffect('data:image/png;base64,AAAA', 'glow'), 'Soft warm pink-gold glow hugging the heart outline, gentle pulsing halo, drifting tiny sparkles, smooth steady loop.')
  const asks = []; host.ask = async (text, pictures) => { asks.push([text, pictures]); return 'OK' }
  await given.judgeEffect('data:image/png;base64,SHEET', 'glow', 'data:image/png;base64,ELEMENT')
  assert.ok(asks[0][0].startsWith('第一张图是游戏里原有的元素。它本身（它的形状、轮廓、上面本来就有的文字和图案）出现在特效帧里是正常的，不算问题。第二张图是一段做好的游戏特效里的三帧'))
  assert.deepEqual(asks[0][1], ['data:image/png;base64,ELEMENT', 'data:image/png;base64,SHEET'])
})

// Live 2.0.512: a candy game whose PSD has a layer called "Syringe" got "medical cross pattern" and "pale blue liquid".
// The theme is read from the main screen once, shown on the checklist, and handed to every checklist call.
test('the theme is read from the main screen once and goes into every checklist request', async () => {
  const { host, said, asked } = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }] })
  const shots = []
  host.screen = async (doc) => { shots.push(doc); return 'data:image/jpeg;base64,SHOT' }
  const plain = host.ask
  host.ask = async (text, pictures = []) => pictures.length ? '糖果甜品 | candy stripe pattern; lollipop swirl pattern; sugar crystal grains; glossy jelly highlight | pink, purple, warm gold' : plain(text)
  const turn = T.create(host)
  await turn.handle('按文档做全套动画特效')
  assert.deepEqual(shots, [psdDoc])
  assert.ok(asked[0].includes('这款游戏的题材、标志性纹样和几种主要颜色已经看图定好，照用，不要另想：糖果甜品 | candy stripe pattern'))
  assert.match(said.at(-1), /^题材和纹样（看主界面定的）：糖果甜品 \| candy stripe pattern; lollipop swirl pattern; sugar crystal grains; glossy jelly highlight \| pink, purple, warm gold\n输出：PSD ÷ 2/)
  // a reply that is not the one line asked for is not used
  const second = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }] })
  second.host.screen = async () => 'data:image/jpeg;base64,SHOT'
  const plain2 = second.host.ask
  second.host.ask = async (text, pictures = []) => pictures.length ? '这是一款糖果游戏。' : plain2(text)
  await T.create(second.host).handle('按文档做全套动画特效')
  assert.ok(!second.asked[0].includes('已经看图定好') && /^输出：PSD ÷ 2/.test(second.said.at(-1)))
})

// 2026-12-01 Dylan judged the stacked, artist-rewritten samples "非常的丑陋"; the short one-sentence description of a
// whole effect, generated once, is what looked good. So the makers get a pick between two candidates, and no rewrite.
test('the makers get pickEffect() (a pick between two candidates by eye) and no description rewrite', async () => {
  const { host } = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }] })
  let given = null; const made = host.makers; host.makers = (options) => { given = options; return made(options) }
  const turn = T.create(host)
  await turn.handle('按文档做全套动画特效'); await turn.handle('开始')
  assert.equal(given.polishEffect, undefined)
  const picks = []
  host.ask = async (text, pictures) => { picks.push([text, pictures]); return '2' }
  assert.equal(await given.pickEffect(['data:image/png;base64,A', 'data:image/png;base64,B'], 'a glow'), 1)
  assert.deepEqual(picks[0][1], ['data:image/png;base64,A', 'data:image/png;base64,B'])
  assert.ok(picks[0][0].includes('没有大面积曝光发白'))
  host.ask = async () => '候选 1 更好'; assert.equal(await given.pickEffect(['a', 'b'], 'x'), 0)
  host.ask = async () => { throw new Error('这条线路现在不能看图') }; assert.equal(await given.pickEffect(['a', 'b'], 'x'), 0)
})

// 2026-12-01: looking at the checklist the user said 「角色这次就别做了。我就想看下全套特效做的效果」
test('with the checklist ready, "no characters" or "effects only" drops those items and asks again', async () => {
  const { host, said } = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }] })
  host.ask = async () => REPLY
  const turn = T.create(host)
  await turn.handle('按文档做全套动画特效')
  const before = said.at(-1)
  assert.equal(await turn.handle('角色这次就别做了'), true)
  assert.equal(turn.stage(), 'ready')
  assert.ok(!/（角色动作）/.test(said.at(-1)) && /要现在开始吗？/.test(said.at(-1)) && /角色这次不做/.test(said.at(-1)))
  assert.ok(/0 段角色视频/.test(said.at(-1)))
  if (/（角色动作）/.test(before)) assert.ok(/去掉了 [1-9]/.test(said.at(-1)))
  assert.equal(await turn.handle('只做特效'), true)
  assert.ok(!/（图标动作）|（场景）/.test(said.at(-1)))
})

// 2026-12-02 用户：「直接存入指定的仓库不就好了。这样不就不需要反复确认下载」
test('each finished project goes into the warehouse folder as it is done; only what could not be stored is zipped', async () => {
  const run = async (store) => {
    const { host, said, saved } = fakeHost({ uploads: [docx, { name: '主介面2倍.psd', psd: psdDoc }] })
    const put = []
    if (store) host.store = async (path, files) => { put.push({ path, names: files.map((f) => f.name) }); return store(path) }
    const turn = T.create(host)
    await turn.handle('按文档做全套动画特效'); await turn.handle('开始')
    return { said, saved, put }
  }
  const ok = await run(() => ({ ok: true }))
  assert.ok(ok.put.length >= 4 && ok.saved.length === 0)
  // the checklist is written into the set folder when the run starts, the result when it ends
  assert.deepEqual([ok.put[0].path.length, ok.put[0].names, ok.put.at(-1).names], [1, ['制作清单.txt'], ['制作结果.txt']])
  assert.ok(ok.put.filter((p) => p.path.length === 2).every((p) => p.path.length === 2 && /_动画特效_\d{4}_\d{4}$/.test(p.path[0]) && p.names.includes(p.path[1] + '.json') && p.names.includes(p.path[1] + '.atlas')))
  assert.equal(new Set(ok.put.map((p) => p.path[0])).size, 1)
  assert.match(ok.said.at(-1), /已存进仓库的文件夹「[^」]+_动画特效_\d{4}_\d{4}」：\d+ 个工程/)
  assert.ok(!/已打包/.test(ok.said.at(-1)))
  // no folder connected: the zip as before, and a word on how to skip the download next time
  const none = await run(() => ({ ok: false, reason: 'disconnected' }))
  assert.equal(none.saved.length, 1)
  assert.match(none.said.at(-1), /已打包：foart_.*连接一个本地文件夹后，下次会做完一项就直接存进去/)
  // a host without a warehouse at all behaves as it always did
  const old = await run(null)
  assert.equal(old.saved.length, 1); assert.match(old.said.at(-1), /已打包：/)
  // one project failing to store: the rest stay in the warehouse, that one is zipped
  let n = 0
  const mixed = await run((path) => (path.length === 2 && ++n === 1 ? { ok: false, reason: 'error' } : { ok: true }))
  assert.equal(mixed.saved.length, 1)
  assert.match(mixed.said.at(-1), /已存进仓库的文件夹/); assert.match(mixed.said.at(-1), /另有 1 个没存进去，改成打包下载/)
})
