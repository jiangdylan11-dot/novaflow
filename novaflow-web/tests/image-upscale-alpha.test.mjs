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
