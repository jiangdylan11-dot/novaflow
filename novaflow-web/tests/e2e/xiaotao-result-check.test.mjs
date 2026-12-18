// 桃子做完先看一眼 (xiaotao-result-check.js): 特效 / 生图 / 视频生成后用用户选的模型看结果 + 原图，跑题重做一次；
// 重做后还不行两个都留着说清楚；看不了图/答不明白不重做也不说看过；只对看图弱的模型给一次建议，从不换模型。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const renderer = join(dirname(fileURLToPath(import.meta.url)), '../../renderer')
const fakeCanvas = () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,AAAA' })
class FakeImage { set src(v) { this.width = 100; this.height = 80; setTimeout(() => this.onload && this.onload(), 0) } }
const sandbox = { document: { createElement: () => fakeCanvas(), querySelectorAll: () => [], querySelector: () => null }, Image: FakeImage, console, setTimeout }
sandbox.window = sandbox
vm.createContext(sandbox)
vm.runInContext(readFileSync(join(renderer, 'xiaotao-result-check.js'), 'utf8'), sandbox, { filename: 'xiaotao-result-check.js' })
const C = sandbox.NovaFlowXiaotaoResultCheck
const frame = { width: 64, height: 64 }

function panel({ withIcon = true } = {}) {
  let made = 0
  const state = { mode: withIcon ? 'picture' : 'video', icon: withIcon ? { cut: { width: 80, height: 80 } } : null, supplement: '金色光环', candidates: [], selectedCandidate: 0 }
  sandbox.NovaFlowAifxMvp = { isOpen: () => true, getState: () => state }
  return { run: async () => { made++; state.candidates.push({ id: made, frames: Array.from({ length: 10 }, () => frame) }); state.selectedCandidate = state.candidates.length - 1; return { action: 'effect_generate', phase: 'completed', message: '已生成 1 个新特效候选' } }, made: () => made }
}

test('an effect that passes the look is kept, the model is shown the picture and the three frames', async () => {
  const p = panel(), asks = []
  const r = await C.effectWithCheck({ run: p.run, ask: async (text, pictures) => { asks.push({ text, pictures }); return 'OK' }, intent: '给这个图标加一圈金色光' })
  assert.equal(p.made(), 1); assert.equal(r.checked, 'ok'); assert.match(r.checkNote, /我看过了：结果符合要求/); assert.equal(r.message, '已生成 1 个新特效候选')
  assert.equal(asks.length, 1); assert.equal(asks[0].pictures.length, 2); assert.match(asks[0].text, /给这个图标加一圈金色光/); assert.match(asks[0].text, /原图/)
})

test('an off-topic effect is redone once and the reason is told', async () => {
  const p = panel(), replies = ['REDO：出现了美元符号', 'OK']
  const r = await C.effectWithCheck({ run: p.run, ask: async () => replies.shift(), intent: '中奖光' })
  assert.equal(p.made(), 2); assert.equal(r.checked, 'redone'); assert.match(r.checkNote, /第一次的结果出现了美元符号，已经重做一次。重做的结果符合要求/)
})

test('still off after the redo: no third try, both stay, the user is told', async () => {
  const p = panel()
  const r = await C.effectWithCheck({ run: p.run, ask: async () => 'REDO: 大面积发白', intent: '爆开' })
  assert.equal(p.made(), 2); assert.equal(r.checked, 'still-off'); assert.match(r.checkNote, /几个结果都在特效版块的候选里/)
})

test('no eyes, an unclear answer or a failing look never triggers a redo and never claims a look', async () => {
  for (const ask of [async () => '', async () => '嗯，看起来还行', async () => 'OKAY maybe', async () => { throw new Error('offline') }]) {
    const p = panel(); const r = await C.effectWithCheck({ run: p.run, ask, intent: 'x' })
    assert.equal(p.made(), 1); assert.equal(r.checked, undefined); assert.equal(r.checkNote, undefined)
  }
  const p = panel(); const r = await C.effectWithCheck({ run: p.run, ask: null, intent: 'x' })
  assert.equal(p.made(), 1); assert.equal(r.checked, undefined)
  const p2 = panel(), replies = ['REDO 有文字', '']
  const r2 = await C.effectWithCheck({ run: p2.run, ask: async () => replies.shift(), intent: 'x' })
  assert.equal(p2.made(), 2); assert.match(r2.checkNote, /这次没能看成/)
})

test('without a picture only the frames are shown; a failed generation is not looked at', async () => {
  const p = panel({ withIcon: false }), asks = []
  await C.effectWithCheck({ run: p.run, ask: async (text, pictures) => { asks.push(pictures.length); return 'OK' }, intent: 'x' })
  assert.deepEqual(asks, [1])
  const failed = await C.effectWithCheck({ run: async () => ({ phase: 'failed' }), ask: async () => { throw new Error('should not ask') } })
  assert.equal(failed.phase, 'failed')
})

test('two candidates: the selected one is off, the other is fine -> 桃子 picks the fine one through the panel button, no regeneration', async () => {
  let made = 0
  const state = { mode: 'picture', icon: { cut: { width: 80, height: 80 } }, supplement: '中奖光', candidates: [{ id: 'old', frames: [frame] }], selectedCandidate: 0 }
  sandbox.NovaFlowAifxMvp = { isOpen: () => true, getState: () => state }
  const badges = []
  sandbox.document.querySelectorAll = (sel) => sel === '.aifx-candidate-index' ? badges : []
  const run = async () => {
    made++
    for (let k = 0; k < 2; k++) { const index = state.candidates.length; state.candidates.push({ id: 'n' + index, frames: [frame, frame, frame] }); badges.push({ textContent: String(index + 1), closest: () => ({ click: () => { state.selectedCandidate = index } }) }) }
    state.selectedCandidate = 1
    return { action: 'effect_generate', phase: 'completed', message: '已生成 2 个新特效候选' }
  }
  const replies = ['REDO：出现了金色 W 硬币', 'OK'], asks = []
  const r = await C.effectWithCheck({ run, ask: async (text) => { asks.push(text); return replies.shift() }, intent: '中奖特效' })
  sandbox.document.querySelectorAll = () => []
  assert.equal(made, 1); assert.equal(asks.length, 2); assert.equal(state.selectedCandidate, 2)
  assert.equal(r.checked, 'switched'); assert.match(r.checkNote, /第 2 个候选出现了金色 W 硬币，已换成第 3 个/)
})

test('a picture from 生图 is looked at with the first reference, and redone once when the subject is wrong', async () => {
  let made = 0
  sandbox.__NovaFlowArtGenerate = { selectedResult: () => made ? { imageUrl: 'data:image/png;base64,R' + made } : null, references: () => [{ dataUrl: 'data:image/png;base64,REF' }] }
  const reasons = [], run = async (reason) => { made++; reasons.push(reason); return { action: 'image_generate', phase: 'completed', message: '已生成' } }
  const replies = ['REDO：主体画成了猫', 'OK'], asks = []
  const r = await C.withCheck({ kind: 'image', run, ask: async (text, pictures) => { asks.push({ text, n: pictures.length }); return replies.shift() }, intent: '画一只小狗' })
  assert.equal(made, 2); assert.equal(r.checked, 'redone'); assert.match(r.checkNote, /主体画成了猫/); assert.deepEqual(reasons, [undefined, '主体画成了猫'])
  assert.equal(asks[0].n, 2); assert.match(asks[0].text, /刚生成的一张图/); assert.match(asks[0].text, /多手指/)
})

test('a video is only looked at when one was really produced; nothing on screen means no look and no redo', async () => {
  const none = await C.withCheck({ kind: 'video', run: async () => ({ action: 'media', phase: 'completed', results: [{ action: 'generate_video', resources: [] }] }), ask: async () => { throw new Error('should not ask') } })
  assert.equal(none.checked, undefined)
  let runs = 0
  const r = await C.withCheck({ kind: 'video', run: async () => { runs++; return { action: 'media', phase: 'completed', results: [{ action: 'generate_video', resources: [{ id: 'v1' }] }] } }, ask: async () => 'REDO 变形' })
  assert.equal(runs, 1); assert.equal(r.checked, undefined)
})

test('advice names the current GPT option without quoting older model benchmarks', () => {
  assert.match(C.advice('bytedance/doubao-seed-2.1-lite'), /建议.*GPT-6.2 Sol Saver/)
  assert.match(C.advice('deepseek/deepseek-v4.1-flash-1214'), /建议/)
  assert.doesNotMatch(C.advice('deepseek/deepseek-v4.1-flash-1214'), /实测|15 秒|0\.5 分/)
  assert.equal(C.advice('openai/gpt-6.2-sol-saver'), '')
  assert.equal(C.advice('xai/grok-4.7'), '')
})

test('the agent hands pictures, effects and videos straight to the user: no look, no redo (Dylan 2026-12-08)', () => {
  const agent = readFileSync(join(renderer, 'xiaotao-art-agent.js'), 'utf8')
  assert.ok(!agent.includes('generationChecked'))
  assert.ok(!agent.includes('checkNote'))
  assert.ok(agent.includes("op.action==='effect_generate')receipt=await tools.execute(op,"))
  const drawing=agent.slice(agent.indexOf('else if(!picture){'),agent.indexOf("op.action==='effect_generate')receipt=await tools.execute(op,"))
  assert.ok(drawing.includes("receipt=await plannerDrawingPrompt(op,message,{asIs:intent?.go===true,signal,beforeRun:"))
  assert.doesNotMatch(drawing,/resultLooker|checkResult|generateAgain/)
  assert.ok(agent.includes("generate_video'){const framed=state.provider==='api'?await frameworkPrompt(op):op;receipt=await dispatchTool(framed,"))
  const dispatch=agent.slice(agent.indexOf('async function dispatchTool('),agent.indexOf('// Ephemeral progress'))
  assert.match(dispatch,/if\(kind!=='generate_video'\|\|!retakeRequest\)return tools\.execute\(op,options\)/)
  assert.match(dispatch,/result=await executeMedia\(\)/)
  assert.doesNotMatch(dispatch,/resultLooker|checkResult|generateAgain/)
  // The look itself stays for reading the old effect before a restyle.
  assert.match(agent, /function resultLooker\(\)[\s\S]{0,1200}selectedModelPayload\(state\.modelId\)/)
  const html = readFileSync(join(renderer, 'index.html'), 'utf8')
  assert.ok(html.indexOf('xiaotao-result-check.js') > 0 && html.indexOf('xiaotao-result-check.js') < html.indexOf('xiaotao-art-agent.js'))
})

test('an effect placed around a picture is judged on the composite AND on the effect layer alone (a coin hidden under the icon still counts)', async () => {
  const state = { mode: 'picture', icon: { cut: { width: 80, height: 70 } }, supplement: '中奖光', candidates: [], selectedCandidate: 0 }
  sandbox.NovaFlowAifxMvp = { isOpen: () => true, getState: () => state }
  const run = async () => { state.candidates.push({ frames: [frame, frame, frame], place: { x: 0.2, y: 0.24, w: 0.6, h: 0.52 }, under: true }); return { action: 'effect_generate', phase: 'completed' } }
  const asks = []
  const r = await C.effectWithCheck({ run, ask: async (text, pictures) => { asks.push({ text, n: pictures.length }); return 'OK' }, intent: '中奖特效' })
  assert.equal(r.checked, 'ok'); assert.equal(asks[0].n, 3)
  assert.match(asks[0].text, /第三张图是同样三帧的特效层本身/); assert.match(asks[0].text, /被原图挡住的也算/); assert.match(asks[0].text, /发光的光环、光圈、光线、光点是特效本身，不算/)
})

test('the switch clicks the result row under the current picture in the 特效 resource list (the old candidate strip is hidden)', async () => {
  const state = { mode: 'picture', icon: { cut: { width: 80, height: 70 } }, supplement: '中奖光', candidates: [], selectedCandidate: 0 }
  sandbox.NovaFlowAifxMvp = { isOpen: () => true, getState: () => state }
  // resource list: [other picture card][its row] [current card][row 0][row 1]
  const el = (attrs, click) => ({ attrs, getAttribute: (k) => attrs[k] ?? null, hasAttribute: (k) => k in attrs, click, nextElementSibling: null })
  const list = [el({ 'data-res-id': 'a', 'data-current': '0' }), el({ 'data-res-kind': 'layer' }, () => { throw new Error('wrong row') }),
    el({ 'data-res-id': 'b', 'data-current': '1' }), el({ 'data-res-kind': 'layer' }, () => { state.selectedCandidate = 0 }), el({ 'data-res-kind': 'layer' }, () => { state.selectedCandidate = 1 })]
  list.forEach((node, i) => { node.nextElementSibling = list[i + 1] || null })
  sandbox.document.querySelector = (sel) => sel === '.aifx-res-card[data-res-id][data-current="1"]' ? list[2] : null
  const run = async () => { state.candidates.push({ frames: [frame, frame, frame] }, { frames: [frame, frame, frame] }); state.selectedCandidate = 0; return { action: 'effect_generate', phase: 'completed' } }
  const replies = ['REDO：爱心外多出一圈黑色实心描边。', 'OK']
  const r = await C.effectWithCheck({ run, ask: async () => replies.shift(), intent: '中奖特效' })
  sandbox.document.querySelector = () => null
  assert.equal(state.selectedCandidate, 1); assert.equal(r.checked, 'switched')
  assert.match(r.checkNote, /第 1 个候选爱心外多出一圈黑色实心描边，已换成第 2 个/)
})

