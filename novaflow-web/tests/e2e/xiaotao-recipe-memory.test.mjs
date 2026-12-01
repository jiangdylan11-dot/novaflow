// 经验库 (桃子优化方案 C, 2026-12-01): only a result the user adopts is kept, as one line of text in the existing
// memory service: the section, what was asked and the description that was really used. Same ask replaces, at most 6,
// and the model reads them as "my adopted results were written like this", not as preferences to copy.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createContext, runInContext } from 'node:vm'
import { createXiaotaoMemoryRoutes, createMemoryXiaotaoMemoryStore } from '../../packages/shared/src/xiaotao-memory.mjs'

class HttpError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code } }

async function client() {
  const routes = createXiaotaoMemoryRoutes({ store: createMemoryXiaotaoMemoryStore(), requireUser: async () => ({ id: 'u' }), HttpError })
  const ops = { list: ['GET', ''], save: ['POST', ''], delete: ['POST', '/delete'], settings: ['POST', '/settings'] }
  const server = async (op, body) => { try { const [method, tail] = ops[op]; return await routes.handle({ method, path: '/api/web/xiaotao/memory' + tail, headers: {}, body }) } catch (e) { return { ok: false, error: e.message } } }
  const sandbox = { console, electronAPI: { xiaotaoMemory: server } }
  sandbox.globalThis = sandbox
  createContext(sandbox)
  runInContext(await readFile(new URL('../../renderer/xiaotao-memory.js', import.meta.url), 'utf8'), sandbox)
  await sandbox.NovaFlowXiaotaoMemory.load()
  return sandbox.NovaFlowXiaotaoMemory
}

test('an adopted effect keeps the description that was really used, within the service limits', async () => {
  const memory = await client()
  const item = memory.fromAdoptedWork({ surface: 'effects', request: '给这个图标做一个中奖时的特效', description: '图标中奖瞬间：金色光芒从图标背后迸发，金色粒子向四周飞散，星光闪烁，一次性爆发' })
  assert.equal(item.category, 'art'); assert.match(item.slot, /^recipe\.effects\./); assert.equal(item.source, 'adopted')
  assert.match(item.text, /^采用过的特效写法（给这个图标做一个中奖时的特效）：图标中奖瞬间/)
  assert.ok(item.text.length <= 120)
  const long = memory.fromAdoptedWork({ surface: 'image', request: '画一颗红色的爱心糖果图标', description: 'x'.repeat(400) })
  assert.ok(long.text.length <= 120 && long.text.endsWith('…'))
  assert.equal(memory.fromAdoptedWork({ surface: 'video', request: '弹跳的爱心', description: '' }), null)
  assert.equal(memory.fromAdoptedWork({ surface: 'audio', request: '音乐', description: '欢快的钢琴' }), null)
  assert.equal(memory.fromAdoptedWork({ surface: 'image', request: '画图', description: '参考 https://example.com 的风格' }), null)
  const saved = await memory.save([item])
  assert.equal(saved.length, 1)
  assert.match(memory.summaryText(), /我亲自采用过的结果当时是这样写的（遇到同类要求时照这个方向写，按这次的要求改，不要照抄）：采用过的特效写法/)
  assert.doesNotMatch(memory.summaryText(), /画风画法：采用过的/)
})

test('the same ask replaces its old recipe, and only the newest six are kept so preferences are not pushed out', async () => {
  const memory = await client()
  await memory.save([{ category: 'art', slot: 'art.style', text: '喜欢厚涂', source: 'explicit' }])
  await memory.save([memory.fromAdoptedWork({ surface: 'effects', request: '中奖特效', description: '第一版描述内容' })])
  await memory.save([memory.fromAdoptedWork({ surface: 'effects', request: '中奖特效', description: '第二版描述内容' })])
  let recipes = memory.snapshot().items.filter((i) => i.slot.startsWith('recipe.'))
  assert.equal(recipes.length, 1); assert.match(recipes[0].text, /第二版/)
  for (let i = 0; i < 8; i++) { await memory.save([memory.fromAdoptedWork({ surface: 'image', request: '图标 ' + i, description: '描述内容 ' + i })]); await new Promise((r) => setTimeout(r, 3)); await memory.trimRecipes() }
  recipes = memory.snapshot().items.filter((i) => i.slot.startsWith('recipe.'))
  assert.equal(recipes.length, memory.RECIPE_LIMIT)
  assert.ok(memory.snapshot().items.some((i) => i.text === '喜欢厚涂'))
  assert.ok(recipes.some((i) => /描述内容 7/.test(i.text)) && !recipes.some((i) => /描述内容 0/.test(i.text)))
})

test('the agent records the work only on the user own adoption, from the section that made it', async () => {
  const agent = await readFile(new URL('../../renderer/xiaotao-art-agent.js', import.meta.url), 'utf8')
  assert.match(agent, /const work=purePositive&&memoryApi\(\)\?\.ready\?\.\(\)&&state\.activeTask\?\.status==='completed'/)
  assert.match(agent, /surface==='effects'\?root\.NovaFlowAifxMvp\?\.getState\?\.\(\)\?\.supplement/)
  assert.match(agent, /memoryApi\(\)\.trimRecipes\?\.\(\)/)
})
