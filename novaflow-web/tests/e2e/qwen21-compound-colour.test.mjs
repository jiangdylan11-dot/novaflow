// 桃子 writes 「粉红色爱心」: that is pink, not red. The Qwen 2.1 rewrite check demanded the English word "red" and
// rejected the rewrite (live 2.0.517, 5 of 6 桃子 picture turns failed with "lost an explicit color", ~0.5 credits each).
import test from 'node:test'
import assert from 'node:assert/strict'
import { compileQwen21NativeRewrite } from '../../packages/shared/src/qwen21-native-rewrite.mjs'

const run = (prompt, display, model) => compileQwen21NativeRewrite({ output_text: JSON.stringify({ display_prompt: display, model_prompt: model }) },
  { kind: 'qwen21-native', input: { currentPrompt: prompt, requirements: '' } }, () => true)

test('a compound colour is checked as itself, not as its base colour', () => {
  assert.doesNotThrow(() => run('糖果风格的老虎机爱心图标，主体是一颗粉红色爱心，背景是柔和的马卡龙粉紫渐变。',
    '糖果风格的老虎机图标，一颗粉红色爱心，马卡龙粉紫渐变背景。', 'Candy style slot machine icon, a glossy pink heart on a soft macaron pink-purple gradient background.'))
  assert.doesNotThrow(() => run('金黄色的光芒围着一个乳白色的盘子。', '金黄色光芒围绕一个乳白色盘子。', 'Golden light around a cream coloured plate, game art style.'))
})

test('a plain colour still has to survive the rewrite', () => {
  assert.throws(() => run('一颗红色爱心，游戏图标风格。', '一颗红色爱心，游戏图标风格。', 'A glossy pink heart, game icon style, centered, clean background.'), /lost an explicit color/)
  assert.throws(() => run('一只蓝色的小鸟站在树枝上。', '一只小鸟站在树枝上。', 'A small blue bird standing on a branch, soft light.'), /lost an explicit color/)
})

test('一个 in the request and 一颗 in the rewrite are the same count', () => {
  assert.doesNotThrow(() => run('画一个糖果风格的老虎机爱心图标，游戏图标风格。', '游戏图标风格，一颗糖果风格的老虎机爱心图标。', 'Game icon style, a candy style slot machine heart icon, glossy, centered.'))
  assert.throws(() => run('画三颗爱心糖果。', '画一颗爱心糖果。', 'One heart candy, game icon style, centered on a clean background.'), /lost an explicit quantity/)
})
