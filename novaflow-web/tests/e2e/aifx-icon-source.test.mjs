// AI 特效：素材是一张图（图标）时，按一句话挑动作 —— node --test novaflow-web/tests/e2e/aifx-icon-source.test.mjs
// 2026-11-26 用户：特效版块不该要求先有模板；只有一张图 + 一句话也要能起头，效果库里没有就直接画。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInThisContext } from 'node:vm'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import test from 'node:test'

const here = path.dirname(fileURLToPath(import.meta.url))
const renderer = path.resolve(here, '../../renderer')
for (const name of ['sweep-light.core.js', 'aifx-template-maker.core.js', 'aifx-template-maker.fx.js']) runInThisContext(readFileSync(path.join(renderer, name), 'utf8'), { filename: name })
const FX = globalThis.NovaFlowFxMaker
const runtime = readFileSync(path.join(renderer, 'aifx-repaint-runtime.js'), 'utf8')

// the picker as the panel ships it: the table, the element words and pickIconMotion, lifted out of the runtime file
const start = runtime.indexOf('  const ICON_INTENTS = [')
const end = runtime.indexOf('  const iconPickLabel = ')
assert.ok(start > 0 && end > start, 'the panel still has its icon motion picker')
const block = runtime.slice(start, end).replace(/^  const clearIcon = [\s\S]*?^  }\r?\n/m, '')
const pick = new Function('window', block + '\nreturn { pickIconMotion, ICON_INTENTS, ICON_DRAW }')({ NovaFlowFxMaker: FX })

test('every motion the table names exists in the effect library and is offered', () => {
  const missing = []
  for (const intent of pick.ICON_INTENTS) {
    for (const key of ['pick', 'fire', 'ice', 'bolt', 'water']) {
      const id = intent[key]
      if (!id) continue
      let effect = null
      try { effect = FX.effectOf(id) } catch { effect = null }
      if (!effect || effect.id !== id || effect.retired || effect.needsBase) missing.push(id)
    }
  }
  assert.equal(missing.join(' / '), '', 'motions the picker would fall through on')
})

test('a sentence picks a library motion; the element changes which one', () => {
  assert.deepEqual(pick.pickIconMotion('被火属性技能击中'), { route: 'lib', id: 'fibreburst' })
  assert.deepEqual(pick.pickIconMotion('被冰系技能击中'), { route: 'lib', id: 'iceburst' })
  assert.deepEqual(pick.pickIconMotion('被雷电击中'), { route: 'lib', id: 'thunderburst' })
  assert.deepEqual(pick.pickIconMotion('受击'), { route: 'lib', id: 'ragburst' })
  assert.deepEqual(pick.pickIconMotion('图标升级了'), { route: 'lib', id: 'raysup' })
  assert.deepEqual(pick.pickIconMotion('图标被冻住'), { route: 'lib', id: 'freeze' })
})

test('nothing in the library fits: the model draws it straight from the sentence', () => {
  assert.deepEqual(pick.pickIconMotion('一串彩虹泡泡往上飘'), { route: 'draw', id: 'free-draw-cloud' })
  assert.deepEqual(pick.pickIconMotion(''), { route: 'draw', id: 'free-draw-cloud' })
})

test('a motion chosen by hand wins over the sentence, and 直接画 can be forced', () => {
  assert.deepEqual(pick.pickIconMotion('被火属性技能击中', 'freeze'), { route: 'lib', id: 'freeze' })
  assert.deepEqual(pick.pickIconMotion('被火属性技能击中', pick.ICON_DRAW), { route: 'draw', id: 'free-draw-cloud' })
  // a stale choice (an effect that is gone) falls back to the sentence
  assert.deepEqual(pick.pickIconMotion('受击', 'no-such-effect'), { route: 'lib', id: 'ragburst' })
})

test('the cloud under 直接画 is internal: hidden from both lists, centred, clears at the end', () => {
  const cloud = FX.effectOf('free-draw-cloud')
  assert.equal(cloud.id, 'free-draw-cloud')
  assert.equal(cloud.retired, true)
  assert.equal(cloud.centered, true)
  assert.equal(cloud.lifecycle, 'once')
})

test('the panel is laid out like 视频: tools on the left, 资源列表 on the right, results listed under their material', () => {
  // left: 特效生成 open, 模板制作 / 模板库 as tool rows; no template upload box in front of generation any more
  const order = ['data-aifx-section="mode"', 'data-action="open-template-maker"', 'data-action="tool-template-library"'].map((mark) => runtime.indexOf(mark))
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), String(order))
  assert.doesNotMatch(runtime, /data-aifx-section="template"/)
  assert.match(runtime, /sectionOpen: \{ mode: true \}/)
  // right: the list takes uploads and holds the generated layers; the old strip under the board stays hidden
  assert.match(runtime, /class="aifx-resources" data-resources/)
  assert.match(runtime, /data-action="pick-template" type="button"[^>]*>上传资源</)
  assert.match(runtime, /host\.hidden = true\s+host\.innerHTML = ''\s+renderResources\(\)/)
  // board: 叠在素材上 / 只看特效, and both drawing paths honour it
  assert.match(runtime, /data-board-view-pick="effect">只看特效</)
  assert.equal(runtime.split("state.boardView !== 'effect'").length - 1, 2)
})
