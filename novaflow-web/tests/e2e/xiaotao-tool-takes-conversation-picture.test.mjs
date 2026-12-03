// 桃子 工具 (live 2.0.542): a new conversation uploaded mage.png, but PNG 压缩 still held badge.png from an earlier
// conversation; "这张图" ran on the tool's selected item, so the compression and the WebP conversion were done on badge.png.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const tools = readFileSync(new URL('../../renderer/xiaotao-foart-tools.js', import.meta.url), 'utf8')
const agent = readFileSync(new URL('../../renderer/xiaotao-art-agent.js', import.meta.url), 'utf8')

test('a tool run takes the picture this conversation brought, not what an earlier one left in the tool', () => {
  // this sentence's upload first, otherwise the conversation's latest one
  assert.match(tools, /const uploads=kind\?\(pick\('upload-'\)\.length\?pick\('upload-'\):pick\('conversation-'\)\):\[\];/)
  // it is put into the tool when missing and only it is processed; the same file is recognised by name and size
  assert.match(tools, /item=>item\.name===file\.name&&item\.inputBytes===file\.size/)
  assert.match(tools, /inputIds=ids;/)
  // "全部 / 批量" and an explicit inputIds still decide for themselves
  assert.match(tools, /else if\(op\.operation==='run'&&!op\.inputIds&&!\/全部\|批量\|所有\/\.test\(latestRequirements\)\)/)
  // conversation inputs are for finding the tool input only, never listed to the planner
  assert.match(tools, /\[\.\.\.materials\.values\(\)\]\.filter\(item=>!item\.id\.startsWith\('conversation-'\)\)/)
})

test('the agent keeps the conversation picture across sentences without attachments and drops it on a new conversation', () => {
  assert.match(agent, /if\(lastUploads\.length\)conversationInputs=lastUploads\.slice\(\);\n\s*tools\.setConversationInputs\?\.\(conversationInputs\);/)
  assert.match(agent, /lastUploads=\[\];conversationInputs=\[\];lastPreparedTask='';pendingIntent=null;/)
})
