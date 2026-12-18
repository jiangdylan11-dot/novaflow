// 桃子 视频加特效 (live 2.0.537): "给这个施法视频加特效…" names the video as 特效素材. The effect was made and checked,
// then the app opened 视频 and submitted a 文生视频 of its own ("正在准备请求…", a real H3 job on the node).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
require('../../renderer/xiaotao-upload.js')
const upload = globalThis.NovaFlowXiaotaoUpload
const agent = readFileSync(new URL('../../renderer/xiaotao-art-agent.js', import.meta.url), 'utf8')

const effectTurns = [
  '给这个施法视频加特效：冰晶旋风环绕法师旋转，脚下出现发光的冰蓝色法阵',
  '帮我在视频加特效里重新生成一次：特效描述改成冰晶旋风环绕法师旋转，脚下出现冰蓝色法阵',
]

test('a sentence about adding an effect to a video reads as a video task AND as an effects request', () => {
  for (const message of effectTurns) {
    assert.equal(upload.inferTask(message, [{ kind: 'video' }]).surface, 'video', message)
    assert.equal(upload.effectsPanelRequest(message), true, message)
    assert.equal(upload.videoRequestKind(message), '', message)
  }
  // a real video request stays a video request
  assert.equal(upload.effectsPanelRequest('帮我生成一段法师施法的视频，带冰晶特效'), false)
})

test('an effects turn never counts as wanting a video, so nothing submits a 文生视频 after the effect', () => {
  assert.match(agent, /const effectsTurn=intent\?\.surface==='video'&&uploadApi\(\)\?\.effectsPanelRequest\?\.\(message\)===true;/)
  assert.match(agent, /const resultSurface=!intent\?\.discussion&&!promptOnly&&!effectsTurn&&/)
  assert.match(agent, /const videoWanted=!effectsTurn&&!prepareOnly&&\(/)
  // both auto-submit paths (a promise in the reply, and the planner closing without the video) hang on videoWanted
  assert.match(agent, /if\(videoWanted&&videoReady&&!madeVideo\)/)
  assert.match(agent, /resultSurface==='video'&&videoWanted&&!madeNow&&!forcedVideo/)
})
