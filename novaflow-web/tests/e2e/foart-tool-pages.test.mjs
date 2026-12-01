// 说明书分页 (桃子优化方案 D, 2026-12-01): the planner gets the shared rules plus only the page(s) of the open section
// and of the sections this sentence names; nothing recognisable = the whole brief. The whole brief is unchanged text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FOART_TOOL_SYSTEM, FOART_TOOL_CHUNKS, FOART_TOOL_PAGES, FOART_TOOL_SCHEMA, foartToolPages, foartToolSystemFor } from '../../packages/shared/src/foart-tool-plan.mjs'

const ctx = (extra = {}) => ({ schema: FOART_TOOL_SCHEMA, controls: [], ...extra })

test('every chunk is tagged with a known page and the whole brief is all chunks in order', () => {
  for (const [tag] of FOART_TOOL_CHUNKS) assert.ok(tag === 'core' || FOART_TOOL_PAGES.includes(tag), tag)
  assert.ok(FOART_TOOL_SYSTEM.endsWith(FOART_TOOL_CHUNKS.map(([, text]) => text).join('')))
  for (const page of FOART_TOOL_PAGES) assert.ok(FOART_TOOL_CHUNKS.some(([tag]) => tag === page), page + ' has rules')
})

test('the open section decides the page; a named section is added; unknown = whole brief', () => {
  assert.deepEqual(foartToolPages(ctx({ art: { surface: 'drawing' } }), '画一颗红色爱心糖果图标'), ['art'])
  assert.deepEqual(foartToolPages(ctx({ effects: { active: true } }), '给这个图标做一个中奖时的特效'), ['effects'])
  assert.deepEqual(foartToolPages(ctx({ media: { active: true } }), '做一段 3 秒的视频'), ['media'])
  assert.deepEqual(foartToolPages(ctx({ animation: {} }), '给角色做个待机动作'), ['animation'])
  assert.deepEqual(foartToolPages(ctx({ productionTools: [{ active: true }] }), '把这张 PNG 压缩一下'), ['tools'])
  assert.deepEqual(foartToolPages(ctx({ art: { surface: 'drawing' } }), '先画一张图然后做成视频'), ['art', 'media'])
  assert.deepEqual(foartToolPages(ctx({ art: { surface: 'inactive' } }), '你好'), FOART_TOOL_PAGES)
  assert.equal(foartToolSystemFor(ctx(), '你好'), FOART_TOOL_SYSTEM)
})

test('a paged brief keeps the shared rules, its own page, says how to reach the others, and is much shorter', () => {
  const effects = foartToolSystemFor(ctx({ effects: { active: true } }), '给这个图标做一个中奖时的特效')
  assert.match(effects, /Return one JSON object/)
  assert.match(effects, /特效 \(surface effects\):/)
  assert.doesNotMatch(effects, /UI theme switch:/)
  assert.doesNotMatch(effects, /media\.operation uses/)
  assert.match(effects, /To work in a section that is not open, open it first/)
  assert.ok(effects.length < FOART_TOOL_SYSTEM.length * 0.35, effects.length)
  const drawing = foartToolSystemFor(ctx({ art: { surface: 'drawing' } }), '画一颗红色爱心')
  assert.match(drawing, /Drawing model lines:/); assert.match(drawing, /UI theme switch:/); assert.doesNotMatch(drawing, /特效 \(surface effects\):/)
  assert.ok(drawing.length < FOART_TOOL_SYSTEM.length * 0.6, drawing.length)
})

test('the server planner uses the paged brief for the request context', () => {
  for (const path of ['../../packages/shared/src/companion-chat.mjs', '../../supabase/functions/_art-shared/companion-chat.mjs']) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8')
    assert.match(source, /const system=foart\?foartToolSystemFor\(foart,payload\.message\)/)
  }
})
