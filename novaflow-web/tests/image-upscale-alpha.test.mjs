import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const source = fs.readFileSync(new URL('../renderer/spine-split-runtime.js', import.meta.url), 'utf8')

function functionBody(name) {
  const start = source.indexOf(`function ${name}(`)
  assert.ok(start >= 0, `${name} exists`)
  const next = source.indexOf('\n  }\n', start)
  return source.slice(start, next)
}

// 高清放大's workflow loads the picture with LoadImage, which hands the upscaler RGB only. A
// transparent picture came back opaque, with the colour hidden under its transparent pixels blown
// up (a black square, or a cut-out's old background as an orange swirl). The page keeps the alpha.
test('高清放大 uploads an edge-filled picture and puts the original alpha back on the result', () => {
  const run = functionBody('runSeedVr2ImageUpscale')
  assert.match(run, /prepareImageUpscaleSource\(dataUrl\)/)
  assert.match(run, /await uploadDataUrl\(baseUrl, .*, prepared\.dataUrl\)/)
  assert.match(run, /restoreImageUpscaleAlpha\(resultDataUrl, prepared\.img\)/)
  assert.doesNotMatch(run, /return await runWorkflowTask/)
})

test('an opaque picture goes up unchanged; only see-through pixels are refilled', () => {
  const prepare = functionBody('prepareImageUpscaleSource')
  assert.match(prepare, /if \(!transparent\) return \{ dataUrl, img: null \}/)
  assert.match(prepare, /px\[i \+ 3\] >= IMAGE_UPSCALE_FILL_ALPHA/)
  assert.match(prepare, /o\[i \+ 3\] = 255/)
  const restore = functionBody('restoreImageUpscaleAlpha')
  assert.match(restore, /if \(!sourceImg\) return resultDataUrl/)
  assert.match(restore, /drawImage\(sourceImg, 0, 0, width, height\)/)
})

// The node's gateway answers 400 when an upload's name, type and bytes disagree, and the page then
// cancels the task (2026-12-02: 高清放大 on a see-through WebP closed after ~3 s with no result,
// because the alpha fix re-encodes it as PNG under the .webp name). Uploads take their real format.
test('uploads are named after the picture they really are', () => {
  const start = source.indexOf('function uploadNameMatchingBytes(')
  const end = source.indexOf('\n  }', start)
  const dataUrlToBase64 = (d) => String(d).slice(String(d).indexOf('base64,') + 7)
  const fn = new Function('dataUrlToBase64', `${source.slice(start, end)}\n  }\n  return uploadNameMatchingBytes`)(dataUrlToBase64)
  const url = (bytes, mime) => `data:${mime};base64,` + Buffer.from(bytes).toString('base64')
  const png = url([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13], 'image/png')
  const webp = url([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBPVP8 ')], 'image/jpeg')
  const jpg = url([0xff, 0xd8, 0xff, 0xe0, 0, 16], 'image/jpeg')
  assert.deepEqual(fn('hero.webp', png), { name: 'hero.png', mime: 'image/png' })
  assert.deepEqual(fn('photo.jpg', webp), { name: 'photo.webp', mime: 'image/webp' })
  assert.deepEqual(fn('photo.jpeg', jpg), { name: 'photo.jpeg', mime: 'image/jpeg' })
  assert.deepEqual(fn('source', png), { name: 'source.png', mime: 'image/png' })
  assert.deepEqual(fn('a.png', 'data:image/png;base64,'), { name: 'a.png', mime: '' })
  for (const name of ['uploadDataUrlDirect', 'uploadImageDirect']) assert.match(functionBody(name), /uploadNameMatchingBytes\(/)
})

// 局部编辑 and the other repair tools write their result as layers; the 原图 resource never changes.
// 高清放大 read that resource, so an edited picture came back enlarged without its edit (2026-12-03,
// live 2.0.544). It now enlarges what the board shows, the same rule 导出 follows.
test('高清放大 enlarges the layered picture the board shows, not the untouched import', () => {
  const run = functionBody('executeImageUpscaleTool')
  assert.match(run, /await currentSplitCanvasExportSource\(\)/)
  assert.match(run, /board\.mode === 'parts' \? board\.dataUrl : state\.source\.dataUrl/)
  assert.match(run, /runSeedVr2ImageUpscale\(upscaleInput,/)
})
