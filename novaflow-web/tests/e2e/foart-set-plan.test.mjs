// 整套动画特效的清单 (foart-set-plan.js): the reference project taken apart layer by layer, the output scale judged
// from the evidence (never fixed at PSD / 2), and the model's checklist checked before anything is generated.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const renderer = join(dirname(fileURLToPath(import.meta.url)), '../../renderer')
vm.runInThisContext(readFileSync(join(renderer, 'foart-set-plan.js'), 'utf8'), { filename: 'foart-set-plan.js' })
const P = globalThis.FoartSetPlan

// like the reference game's spin button: a still frame that fades, a 4-picture ring sequence on a turning bone
const reference = {
  skeleton: { spine: '4.2.19' }, bones: [{ name: 'root' }, { name: 'ro', parent: 'root' }],
  slots: [{ name: 'frame', bone: 'root', attachment: 'frame', blend: 'additive' }, { name: 'ro', bone: 'ro', blend: 'additive' }, { name: 'unused', bone: 'root' }],
  skins: [{ name: 'default', attachments: { frame: { frame: { width: 250, height: 230 } }, ro: Object.fromEntries(['a', 'b', 'c', 'd'].map((n) => ['ro_' + n, { width: 300, height: 300 }])) } }],
  animations: {
    idle: { slots: { frame: { rgba: [{ color: 'ffffffff' }, { time: 2, color: 'ffffff80' }] } } },
    loop: { slots: { ro: { attachment: [{ name: 'ro_a' }, { time: 0.1, name: 'ro_b' }, { time: 0.2, name: 'ro_c' }, { time: 0.3, name: 'ro_d' }, { time: 0.4, name: 'ro_a' }] } }, bones: { ro: { rotate: [{ value: 0 }, { time: 0.4, value: 90 }] } } },
    once: { slots: { ro: { attachment: [{ name: 'ro_a' }, { time: 0.1, name: 'ro_b' }, { time: 0.2, name: 'ro_c' }, { time: 0.3, name: null }] } } },
  },
}

test('a reference project is taken apart layer by layer', () => {
  const b = P.referenceBreakdown(JSON.stringify(reference), 'spin')
  assert.equal(b.ok, true)
  const by = Object.fromEntries(b.animations.map((a) => [a.name, a]))
  assert.deepEqual(by.loop.layers.map((l) => [l.slot, l.kind, l.frames, l.loop, l.blend, l.width, l.moves.join()]), [['frame', 'picture', 1, false, 'additive', 250, ''], ['ro', 'sequence', 4, true, 'additive', 300, 'rotate']])
  assert.deepEqual(by.once.layers.find((l) => l.slot === 'ro').loop, false)
  assert.equal(by.idle.layers[0].fades, true)
  assert.match(b.text, /动画 loop（0\.4 秒，2 层）：frame=单图 additive 250×230；ro=序列 4 帧 循环 additive 300×300 旋转/)
  assert.equal(P.referenceBreakdown('not json').ok, false)
})

test('the output scale follows the evidence and asks when it disagrees', () => {
  const psd = { name: '甜入心境_主介面2倍.psd', width: 1512, height: 3276 }
  assert.deepEqual(P.judgeScale({ psds: [psd] }), { divide: 2, width: 756, height: 1638, sure: true, reasons: ['文件名写着 2 倍'] })
  // the real case: the name says 2x, the document's 720x1280 fits the PSD's adaptation zone at 2.1x -> one question
  const conflict = P.judgeScale({ psds: [{ ...psd, zone: { width: 1512, height: 2684 } }], docText: '游戏分辨率：720*1280' })
  assert.equal(conflict.sure, false)
  assert.equal(conflict.divide, 2)
  assert.match(conflict.question, /PSD ÷ 2（宽 756）.*PSD ÷ 2\.1（宽 720）/)
  // name and document agree
  assert.equal(P.judgeScale({ psds: [{ name: 'main@2x.psd', width: 1440, height: 2560 }], docText: '分辨率 720×1280' }).sure, true)
  // only the document knows
  assert.deepEqual(P.judgeScale({ psds: [{ name: 'main.psd', width: 2160, height: 3840 }], docText: '游戏分辨率：720*1280' }).divide, 3)
  // nothing says: ask, never assume a half
  const blind = P.judgeScale({ psds: [{ name: 'main.psd', width: 756, height: 1638 }] })
  assert.equal(blind.sure, false); assert.equal(blind.divide, 1); assert.match(blind.question, /按原大出，还是缩小/)
  // a reference project's stage size counts too
  assert.equal(P.judgeScale({ psds: [{ name: 'main.psd', width: 1512, height: 3276 }], reference: { width: 756, height: 1638 } }).divide, 2)
})

const goodPlan = () => ({
  title: '甜入心境', scale: { divide: 2 },
  items: [
    { id: 'a', name: '图标消除', project: 'symbol_remove', kind: 'effect', layers: [{ name: 'burst', make: 'generate', description: 'a rounded square frame of pink sugar glass lights up, then dissolves into glittering sugar dust', loop: false, seconds: 1.3 }] },
    { id: 'b', name: '图标动作', project: 'symbol', kind: 'symbol', psd: 'main.psd', source: ['icon/H1/H1', 'icon/H2/H2'], animations: ['land', 'win', 'remove'] },
    { id: 'c', name: '主界面角色', project: 'main_scene', kind: 'character', psd: 'main.psd', source: ['BG/char'], actions: [{ name: 'idle', description: 'the penguin sips its drink, the dinosaur paddles', seconds: 3, loop: true }] },
  ],
})
const known = { psds: { 'main.psd': ['icon/H1/H1', 'icon/H2/H2', 'BG/char'] } }

test('a workable checklist passes and is described with its totals', () => {
  const checked = P.checkPlan(goodPlan(), known)
  assert.deepEqual(checked.problems, [])
  assert.deepEqual(P.generationCount(checked.items), { effects: 1, videos: 1, total: 2 })
  const text = P.describePlan(checked, { divide: 2, width: 756, reasons: ['文件名写着 2 倍'] })
  assert.match(text, /^输出：PSD ÷ 2（宽 756），依据：文件名写着 2 倍\n1\. 图标消除（特效）→ symbol_remove，1 层：burst 一次 1\.3 秒/)
  assert.match(text, /共 3 项，要生成 1 段特效、1 段角色视频$/)
})

test('a checklist that cannot be carried out says why, item by item', () => {
  const plan = goodPlan()
  plan.items[0].layers[0].description = '粉色糖霜爆开'
  plan.items[0].layers.push({ name: 'x', make: 'generate', description: 'a soft glow with no sparks' })
  plan.items[1].source = ['icon/H9/H9']
  plan.items[2].actions[0].name = '待机'
  plan.items.push({ id: 'd', name: '大奖', project: 'Big-Win', kind: 'popup', psd: 'main.psd' }, { id: 'e', name: '谜', project: 'x1', kind: 'magic' })
  const { ok, problems } = P.checkPlan(plan, known)
  assert.equal(ok, false)
  const all = problems.join('\n')
  for (const part of ['生成描述要写英文', '不要写「不要什么」', '图层不在 main.psd 里：icon/H9/H9', '动作的名字要用小写英文', '工程名要用小写英文、数字、下划线：Big-Win', '没有说用 PSD 里的哪个图层', '做法不认识：magic']) assert.ok(all.includes(part), part + '\n' + all)
  assert.deepEqual(P.checkPlan({ items: [] }).problems, ['清单是空的'])
})

test('the request to the model fits its limit and carries document, reference and layer names', () => {
  const text = P.planRequest({ request: '按文档做全套动画特效', doc: '## 特效\n图标消除：消除特效（不循环）'.repeat(400), reference: '动画 end（1.3 秒，2 层）', psds: [{ name: 'main.psd', summary: 'icon/H1/H1 204×173'.repeat(300) }, { name: 'free.psd', summary: 'BOMB/BOMB 256×308' }], scale: { divide: 2 } })
  assert.ok(text.length <= 11800)
  for (const part of ['一行一项', '输出倍率：PSD ÷ 2', '【需求文档】', '【参考工程，逐层】\n动画 end', '【PSD】\nmain.psd：', 'free.psd：\nBOMB/BOMB', '图标消除只做一个通用的']) assert.ok(text.includes(part), part)
})

test("the model's compact lines become a checklist that passes the check", () => {
  const reply = [
    '1. effect | symbol_remove | 图标消除 | - | - | G burst once 1.3: a rounded square frame of pink sugar glass lights up, then dissolves into glittering sugar dust',
    'symbol | symbol | 图标动作 | main.psd | icon/H1/H1; icon/H2/H2 | -',
    'effect | reel_ready | 重点轴 | main.psd | - | G light loop 1: a tall column of warm pink light flowing upward, a steady loop @icon/H1/H1 ; G pattern loop 1: a tall glowing column of candy stripe ornaments, a steady loop',
    'sweep | buy_sweep | 购买按钮扫光 | main.psd | BG/char | S shine @BG/char',
    'character | main_scene | 主界面角色 | main.psd | BG/char | A idle 3 loop: the penguin sips its drink ; A win 4.4 once: the dinosaur hops happily',
    '这一行不是清单 | 也不是 | 做法',
  ].join('\n')
  const parsed = P.parsePlanText(reply)
  assert.equal(parsed.items.length, 5)
  assert.deepEqual(parsed.skipped, ['这一行不是清单 | 也不是 | 做法'])
  assert.deepEqual(parsed.items[2].layers.map((l) => [l.name, l.loop, l.seconds, l.around]), [['light', true, 1, 'icon/H1/H1'], ['pattern', true, 1, '']])
  assert.deepEqual(parsed.items[3].layers[0], { name: 'shine', make: 'sweep', around: 'BG/char' })
  assert.deepEqual(parsed.items[4].actions.map((a) => [a.name, a.seconds, a.loop]), [['idle', 3, true], ['win', 4.4, false]])
  const checked = P.checkPlan(parsed, known)
  assert.deepEqual(checked.problems, [])
  assert.deepEqual(P.generationCount(checked.items), { effects: 3, videos: 2, total: 5 })
})

// 2.0.526 live checklist: the transition's title sweep pointed at "op 4/TITLE_EN" (really UI/TITLE_EN) and the whole item was dropped
test('a layer path with the wrong group is found by its name; a sweep on a missing layer drops only that layer', () => {
  const text = 'transition | free_transition | 免费转场 | t.psd | op 4/char | G fx once 2: candy sparkles fill the screen @op 4/nothing; S title_sweep @op 4/TITLE_EN; S gone @op 4/missing'
  const checked = P.checkPlan(P.parsePlanText(text), { psds: { 't.psd': ['op 4/char', 'UI/TITLE_EN'] } })
  assert.deepEqual(checked.problems, [])
  assert.deepEqual(checked.items[0].layers.map((l) => [l.name, l.make, l.around]), [['fx', 'generate', ''], ['title_sweep', 'sweep', 'UI/TITLE_EN']])
})
