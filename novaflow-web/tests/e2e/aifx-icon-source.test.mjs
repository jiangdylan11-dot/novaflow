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
      if (!id || id === pick.ICON_DRAW) continue   // 'draw' = no library motion: the sentence is drawn directly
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
  assert.deepEqual(pick.pickIconMotion('图标升级了'), { route: 'lib', id: 'holy-tide' })
  assert.deepEqual(pick.pickIconMotion('光芒往上迸射'), { route: 'lib', id: 'raysup' })
  assert.deepEqual(pick.pickIconMotion('在图标周围循环环绕的光，类似法阵和扩散光效'), { route: 'lib', id: 'holy-twin' })
  assert.deepEqual(pick.pickIconMotion('金色法阵'), { route: 'lib', id: 'magic' })
  assert.deepEqual(pick.pickIconMotion('图标被冻住'), { route: 'lib', id: 'freeze' })
  // 2026-11-28 用户的按钮和信息栏：说了沿着边框走的，用沿边的动作
  assert.deepEqual(pick.pickIconMotion('青色火焰沿着按钮的边框向上燃烧，循环'), { route: 'lib', id: 'edge-fire' })
  assert.deepEqual(pick.pickIconMotion('电光沿着边框流动，迸出金色火花'), { route: 'lib', id: 'edge-bolt' })
  assert.deepEqual(pick.pickIconMotion('一道流光沿着轮廓跑一圈'), { route: 'lib', id: 'edge-meteor' })
  // 说了要盖住整个图标的爆开：范围放到图形外面
  assert.ok(runtime.includes("project.params.reach = 1.8"))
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
  // 2026-11-26: nothing folds on the left - the model picker, then 模板制作 / 模板库 / 风格库 as plain rows (like 工具), no icons
  // 2026-11-29 用户：「模板制作如果没什么用，可以直接拿掉」—— no entry to it in 特效 any more (left row, 精调, the library's 编辑)
  assert.ok(!runtime.includes('data-action="open-template-maker"') && !runtime.includes('<button class="aifx-button aifx-dock-button" data-action="tune-icon-motion"'))
  assert.ok(runtime.includes('onEdit: null,'))
  const order = ['data-action="tool-template-library"', 'data-action="open-style-library"', 'class="aifx-dock"', 'data-aifx-material-model', 'data-action="candidates"'].map((mark) => runtime.indexOf(mark))
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), String(order))
  assert.doesNotMatch(runtime, /data-aifx-section="template"/)
  const left = runtime.slice(runtime.indexOf('<aside class="aifx-side">'), runtime.indexOf('</aside>'))
  assert.doesNotMatch(left, /data-section-toggle|aifx-section-header|<i class="fas/)
  assert.equal((left.match(/class="aifx-tool-row"/g) || []).length, 2)
  // right: the list takes uploads and holds the generated layers; the old strip under the board stays hidden
  assert.match(runtime, /class="aifx-resources" data-resources/)
  // each generated layer is a row of its own in the list (2026-11-26: no thumbnails hung under the material)
  assert.match(runtime, /row\.setAttribute\('data-res-kind', 'layer'\)/)
  assert.doesNotMatch(runtime, /aifx-res-layers/)
  // the left column has no generate button, 数量 or sentence box: those are in the dock under the board
  const side = runtime.slice(runtime.indexOf('<aside class="aifx-side">'), runtime.indexOf('</aside>'))
  assert.doesNotMatch(side, /data-action="generate"|data-action="candidates"|data-action="prompt-supplement"/)
  const dock = runtime.slice(runtime.indexOf('<section class="aifx-dock"'), runtime.indexOf('<section class="aifx-timeline">'))
  for (const mark of ['data-action="generate"', 'data-action="candidates"', 'data-action="prompt-supplement"', 'data-icon-motion', 'data-source-kind']) assert.ok(dock.includes(mark), mark)
  assert.match(runtime, /data-action="pick-template" type="button"[^>]*>上传资源</)
  assert.match(runtime, /host\.hidden = true\s+host\.innerHTML = ''\s+renderResources\(\)/)
  // board: 叠在素材上 / 只看特效, and all three drawing paths (clip, picture, motion video) honour it
  assert.ok(runtime.includes('data-board-view-pick="effect" title="只看生成出来的特效这一层">结果</button>'))
  assert.ok(runtime.split("state.boardView !== 'effect'").length - 1 >= 3)
})

// 第二步：素材是一段动作视频。生成的是只含特效的一层，原视频只当动作参考。
test('a motion video asks for an effect-only layer that follows the motion', () => {
  const from = runtime.indexOf('  const motionPrompt = ')
  const to = runtime.indexOf('  /** 动作视频：原视频既是底也是动作参考')
  assert.ok(from > 0 && to > from, 'the panel still writes the motion prompt')
  const motionPrompt = new Function(runtime.slice(from, to) + '; return motionPrompt')()
  const text = motionPrompt('a blazing fire slash trail.')
  assert.match(text, /summary: \[video editing\] The target video is an edited version of <Video 1>/)
  assert.match(text, /replaced with a pure flat black screen; only a visual effect remains: a blazing fire slash trail\. The effect follows the path, speed and timing/)
  assert.match(text, /no character, no weapon, no hands and no scenery/)
  // QA 2026-11-27: with an ice material the layer came back as an ice statue of the character
  assert.ok(text.includes('it never takes the shape, outline or silhouette of <Subject 1> and is never a statue or copy of it'))
  assert.match(text, /leaving the screen pure black\./)
  for (const field of ['subject_definitions:', 'summary:', 'retention_analysis:', 'detailed_description:', 'overall_soundscape:', 'non_diegetic_music:']) assert.ok(text.includes(field), field)
  // the run: the clip is both the plate and the motion reference, fully redrawn, never tinted
  assert.ok(runtime.includes("return { motionReference: state.source.uploadedName, denoise: 1, steps: AIFX_STEPS, tint: '', desaturate: 0, referenceParts: [], prompt: skillShowsSubject(state.supplement) || skillShowsSubject(english) ? skillPrompt(english) : state.motion.shown ? keepPrompt(english, { material, pictures }) : state.motion.ground ? groundPrompt(english, { material }) : state.motion.bare ? barePrompt(english, { material, pictures, place: state.motion.subject"))
  // a style goes in with the motion (2026-11-27): words name the material, pictures are named <Picture N> and kept out of frame
  const styled = motionPrompt('a slash trail', { material: 'made of cracked blue ice.' })
  assert.ok(styled.includes('only a visual effect remains: a slash trail. Material and look of the effect: made of cracked blue ice. The effect follows'))
  const pictured = motionPrompt('a slash trail', { pictures: 2 })
  assert.ok(pictured.includes('takes its material, colours and texture from <Picture 1> and <Picture 2>; they are only a material reference and must not appear in the video.'))
  assert.ok(!motionPrompt('a slash trail').includes('Material and look'))
  // a dark scene behind a character is not a black plate; the guess can be corrected by hand
  assert.match(runtime, /\* \(data\[i \+ 3\] \/ 255\) < 24\) dark \+= 1/)
  // what 模板制作 and 模板库 hand over is a black plate by definition, never guessed
  assert.ok(runtime.includes("await adoptSource(base64ToBlob(item.data, item.mime), item.fileName, { kind: 'clip' })"))
  assert.ok(runtime.includes("await adoptSource(blob, (asciiPart(info.name) || 'template') + '.mp4', { kind: 'clip' })"))
  // the material in use leads the dock's reference row
  assert.match(runtime, /slot\.className = 'aifx-material-tile aifx-source-tile'/)
  // the nudge moves the exported sequence too
  assert.match(runtime, /const from = frames\[index - shift\]/)
})

// Dylan, 2026-11-26: 自动适配 is not wanted; the top-right corner holds just 对比 and 结果.
test('the board has no zoom bar; 对比 / 结果 sit top-right and are always shown', () => {
  // the bar is not in the page at all: hidden by a class, the page's own styling brought it back after a section switch
  assert.ok(!runtime.includes('data-board-zoom>'))
  assert.ok(runtime.includes('const BOARD_ZOOM = false'))
  assert.ok(runtime.includes("if (!BOARD_ZOOM || !frameCount()) return"))
  assert.ok(runtime.includes("put(button, 'textContent', '对比')"))
  assert.ok(runtime.includes("put(refs.boardView, 'hidden', false)"))
  assert.ok(runtime.includes('.aifx-board-view { left: auto; right: calc(var(--aifx-res-w) + 7px); }'))
  // every draw still starts from a clean transform
  assert.match(runtime, /ctx\.setTransform\(1, 0, 0, 1, 0, 0\)\s+ctx\.clearRect\(0, 0, width, height\)/)
})

// 游戏里直接能用：结果可以裁好送出去、存起来、细调
test('a generated layer can be trimmed out, stored and sent on; a picture\'s motion can be fine-tuned', () => {
  // export and 送到骨骼动画 share the same frames: nudged, keyed, cropped to one box, trailing empties dropped, leading kept
  assert.match(runtime, /const trim = transparent && options\.trim !== false \? trimSequence\(sheets\) : null/)
  assert.match(runtime, /const frames = canvases\.slice\(0, last \+ 1\)\.map\(/)
  assert.ok(runtime.includes('const out = scaleSheets(trim ? trim.frames : sheets, deliverScale()).frames'))
  // names that go into a project are ASCII and never start with novaflow / nf
  assert.match(runtime, /\.replace\(\/\^\(novaflow\|nf\)\[_-\]\*\/i, ''\) \|\| 'effect'/)
  assert.ok(runtime.includes('editor.receiveEffectFrames(files, { name, write: fresh })'))
  const editor = readFileSync(path.join(renderer, 'spine-skeleton-editor.js'), 'utf8')
  assert.match(editor, /receiveEffectFrames: async \(files, options = \{\}\) => \{/)
  assert.match(editor, /frameCardsReset\('sequence', names\)\s+state\.leftOpen = 'sequence'/)
  // 存入模板库 / 精调 sit in the dock; a tuned motion wins over the sentence until another is chosen
  const dock = runtime.slice(runtime.indexOf('<section class="aifx-dock"'), runtime.indexOf('<section class="aifx-timeline">'))
  for (const mark of ['data-action="save-result-template"', 'data-action="send-result-skeleton"']) assert.ok(dock.includes(mark), mark)
  assert.ok(runtime.includes('const tuned = own ? icon.cache[icon.choice] : null'))
})

// Dylan, 2026-11-26: "就这么 3 种情况…现在的逻辑混乱又复杂" - one picture + words, one video + words, one black-plate
// effect + words + references. Three modes above the board; no 素材 / 动作 / 精调 to understand in the dock.
test('three modes above the board; the dock is 数量, 生成, labelled input slots and the sentence', () => {
  const modes = runtime.slice(runtime.indexOf('<div class="aifx-modes" data-modes>'), runtime.indexOf('<div class="aifx-board-view"'))
  assert.deepEqual([...modes.matchAll(/data-mode="(\w+)"[^>]*>([^<]+)</g)].map((m) => m[1] + ':' + m[2]), ['picture:图片加特效', 'video:视频加特效', 'restyle:特效换风格'])
  const dock = runtime.slice(runtime.indexOf('<section class="aifx-dock"'), runtime.indexOf('<section class="aifx-timeline">'))
  // the two dropdowns and 精调 stay in the page for the code that reads them, never shown
  assert.match(dock, /class="aifx-dock-pair aifx-hidden" data-source-kind-row/)
  assert.match(dock, /class="aifx-dock-pair aifx-hidden" data-icon-row/)
  assert.match(dock, /<select class="aifx-select aifx-dock-count" data-action="candidates"/)
  // a material coming in picks the mode; a tab decides how a video is used
  assert.match(runtime, /if \(!options\.keepIcon\) state\.mode = moving \? 'video' : 'restyle'/)
  assert.match(runtime, /state\.mode = 'picture'\s+const owner = options\.resource \|\| activeResourceEntry\(\)/)
  assert.match(runtime, /if \(state\.source && !state\.icon && mode !== 'picture'\) setSourceKind\(mode === 'video' \? 'motion' : 'clip'\)/)
  // the first slot is the mode's own material or a box to put one in; references are not offered for a video
  // the picture is the 底图: a 风格 reference is a picture too, so plain 图片 would not tell them apart
  assert.match(runtime, /\{ id: 'picture', label: '图片加特效', slot: '底图'/)
  assert.match(runtime, /\{ id: 'video', label: '视频加特效', slot: '视频'/)
  // a black-plate effect is a video: its box is called 视频 (the user asked where a video would be uploaded otherwise)
  assert.match(runtime, /\{ id: 'restyle', label: '特效换风格', slot: '视频'/)
  // 风格 is offered in every mode, 视频加特效 included
  assert.ok(!runtime.includes('.aifx-dock[data-mode="video"] [data-material-items]'))
  // 生成 waits for a material that fits the mode; a run started without the panel follows its material
  assert.match(runtime, /\|\| !chosen \|\| !modeFits\(\)\)/)
  assert.match(runtime, /if \(!modeFits\(\)\) state\.mode = state\.icon \? 'picture' : state\.motion \? 'video' : 'restyle'/)
  // the reminder about references no longer takes a line of its own (it squeezed the prompt box)
  assert.match(runtime, /\.aifx-dock \.aifx-material-status \{ display: none !important; \}/)
  // sizes measured off 视频
  assert.match(runtime, /height: 28px; min-height: 28px; padding: 0 26px 0 8px;/)
  assert.match(runtime, /min-width: 104px; padding: 0 10px; border-radius: 7px; font-size: 12px; font-weight: 600;/)
})

// Dylan, 2026-11-26: 模板库 is a video-like resource, 风格库 an image-like reference - different kinds must look different.
test('every resource carries a coloured kind chip, the same set in the list and in the input slots', () => {
  assert.match(runtime, /const KIND_CHIPS = \{ icon: '底图', motion: '视频', clip: '特效', layer: '结果', preset: '风格', upload: '风格', project: '工程' \}/)
  for (const kind of ['icon', 'motion', 'clip', 'layer', 'preset', 'upload', 'project']) assert.ok(runtime.includes('.aifx-kind[data-kind="' + kind + '"] { background: #'), kind)
  assert.match(runtime, /meta\.append\(kindChip\(entry\.kind\), /)
  assert.match(runtime, /facts\.append\(kindChip\('layer'\), /)
  assert.match(runtime, /number\.append\(kindChip\(item\.kind === 'preset' \? 'preset' : 'upload'\), /)
  // a video switched between 视频 and 特效 redraws its row
  assert.match(runtime, /entry\.id \+ ':' \+ entry\.kind \+ ':' \+ resultsOf\(entry\)\.length/)
})

// Dylan, 2026-11-26: three kinds of input box - 图片, 模板, 风格. In 图片加特效 the 模板 is optional: none = the motion
// is picked from the sentence; one handed over by 模板库 / 模板制作 is used as this picture's motion.
test('图片加特效 takes an optional 模板; a template handed over there does not replace the picture', () => {
  assert.ok(runtime.includes("if (options.kind === 'clip' && !options.keepIcon && !options.resource && state.mode === 'picture' && state.icon) {"))
  assert.ok(runtime.includes('return setIconUserTemplate(blob, fileName)'))
  assert.ok(runtime.includes('const own = icon.choice === ICON_TUNED || icon.choice === ICON_USER'))
  assert.ok(runtime.includes("const wantTemplate = info.id === 'picture' && Boolean(entry) && Boolean(state.icon)"))
  assert.ok(runtime.includes('<span class="aifx-slot-name">视频</span>'))
  assert.ok(!runtime.includes('<span class="aifx-slot-name">模板</span>'))
  // a PNG sequence or an animated picture works there too, as it does for 上传资源
  assert.ok(runtime.includes("input.accept = 'video/mp4,video/webm,image/gif,image/apng,image/png'"))
  assert.ok(runtime.includes("return setIconUserTemplate(await sequenceToBlackClip(ordered), stem + '.webm')"))
  // the plus is drawn (a 12px cross, 视频's size), never the character: the page swaps a "+" for a larger glyph
  assert.ok(runtime.includes('<span class="aifx-slot-plus"></span><span class="aifx-slot-name">风格</span>'))
  assert.ok(!runtime.includes('<span class="aifx-slot-plus">+</span>'))
  // both upload boxes draw the same plus and label; the shared dropzone's own icon and title are hidden in the dock
  assert.ok(runtime.includes('.aifx-material-add > .nf-upload-dropzone__title { display: none !important; }'))
})

// Dylan, 2026-11-26: 以这版为准再生成 reads the same as 生成特效, and 提前 / 延后 is not needed. Neither is shown.
test('the dock shows no 以这版为准再生成 and no 提前 / 延后', () => {
  assert.ok(runtime.includes('<button class="aifx-seed-lock aifx-hidden" data-action="lock-seed" type="button" hidden></button>'))
  assert.ok(runtime.includes('<span class="aifx-board-nudge aifx-hidden" data-board-nudge hidden>'))
  assert.ok(runtime.includes('.aifx-hidden { display: none !important; }'))
})

// Dylan, 2026-11-26: 存入模板库 is out in the dock, so the library dialog no longer carries its own 点击存储 card.
test('the template library has no save card of its own; the dock button stores a result or the effect clip in hand', () => {
  assert.ok(!runtime.includes('grid.appendChild(add)'))
  assert.ok(runtime.includes("if (!(candidate && state.result) && state.source && !state.icon) {"))
  assert.ok(runtime.includes("put(refs.saveResultTemplate, 'hidden', !(viewingResult || (state.source && !state.icon)))"))
})

// Dylan, 2026-11-26: 特效 → 视频 → 特效 and the dock came back scrambled. 视频's prompt-frame finder picks, by position, the
// framed box under its 正向提示词 heading; 特效's dock lies over that spot, so its input slots were taken for the prompt frame.
test('the page-wide prompt-frame finder leaves the 特效 dock alone', () => {
  const brand = readFileSync(path.join(renderer, 'novaflow-brand-runtime.js'), 'utf8')
  const at = brand.indexOf('function findAiAnimationPromptFrames()')
  const body = brand.slice(at, brand.indexOf('function styleAiAnimationPromptHistoryButtons', at))
  assert.ok(body.includes(`!node.closest('[data-novaflow-runtime-ignore="1"]') &&`))
  assert.ok(runtime.includes('<div class="aifx-material-board aifx-slots" data-material-board data-novaflow-runtime-ignore="1">'))
  assert.ok(runtime.includes('<div class="aifx-dock-prompt" data-novaflow-runtime-ignore="1">'))
})

// Dylan, 2026-11-27: an uploaded 特效 in its slot could not be taken off. Every filled slot has a ×.
test('the material slot has a × that takes it off this run and keeps it in the resource list', () => {
  assert.ok(runtime.includes("clearTemplate({ keepResource: true, keepReferences: true })"))
  assert.ok(runtime.includes('if (keepResource) stashResults()'))
  assert.ok(runtime.includes('if (!keepReferences) state.references = []'))
})

// Dylan, 2026-11-27: a picture could not be dragged into 底图, nor a video into 视频. Every slot takes files from the
// computer and rows from the resource list, lights up while dragged over, and says where a wrong kind belongs.
test('the input slots take drops: files and resource rows, with a highlight and a notice for the wrong kind', () => {
  assert.ok(runtime.includes("const RESOURCE_DRAG = 'application/x-foart-aifx-resource'"))
  assert.ok(runtime.includes("wireSlotDrops(root.querySelector('[data-material-board]'))"))
  assert.ok(runtime.includes("event.dataTransfer.setData(RESOURCE_DRAG, JSON.stringify({ id: entry.id }))"))
  assert.ok(runtime.includes("event.dataTransfer.setData(RESOURCE_DRAG, JSON.stringify({ id: entry.id, index }))"))
  assert.ok(runtime.includes("light(slot.el)"))
  // only the 风格 box keeps its own file handler: bound to every dropzone, a picture dropped on 底图 was added as a 风格 as well
  assert.ok(runtime.includes("for (const dropzone of Array.from(root.querySelectorAll('[data-style-zone]'))) {"))
  assert.ok(runtime.includes('.is-drop-target::after { content: ""; position: absolute; inset: 0; border: 1px dashed ${AIFX_ACCENT};'))
  // the mode whose slot took the drop decides how a video is used
  assert.ok(runtime.includes('if (state.mode !== wanted) setMode(wanted)'))
  for (const notice of ['「底图」格要一张图片', '「视频」格要一段视频或一组序列帧', '「风格」格要图片', '生成出来的特效层是黑底特效，请放到「特效换风格」里']) assert.ok(runtime.includes(notice), notice)
})

// QA 2026-11-27 with Dylan's own icons (a small subject on a solid blue plate, no alpha): the effect was laid out for the
// whole square, several times the subject's size. The subject is what the picture is about.
test('a picture on a solid plate is keyed to its subject, and a small subject is worked on by its own region', () => {
  const from = runtime.indexOf('  const subjectPixels = (data, w, h) => {'), to = runtime.indexOf('  const adoptIcon = async (file, options = {}) => {')
  const { subjectPixels, subjectRegion } = new Function(runtime.slice(from, to) + '; return { subjectPixels, subjectRegion }')()
  const W = 120, H = 120
  const plate = new Uint8ClampedArray(W * H * 4)
  for (let p = 0; p < W * H; p += 1) plate.set([0, 65, 255, 255], p * 4)
  for (let y = 50; y < 70; y += 1) for (let x = 45; x < 75; x += 1) plate.set([230, 180, 40, 255], (y * W + x) * 4)
  const keyed = subjectPixels(plate, W, H)
  assert.equal(keyed[3], 0, 'the plate colour is cleared from the border inwards')
  assert.equal(keyed[(60 * W + 60) * 4 + 3], 255, 'the subject stays')
  const part = subjectRegion(keyed, W, H)
  assert.ok(part && part.w < 50 && part.h < 40 && part.x > 35 && part.y > 40, JSON.stringify(part && [part.x, part.y, part.w, part.h]))
  // a picture with its own alpha, or a busy border, is left alone; a subject filling the picture is not cropped
  const photo = new Uint8ClampedArray(W * H * 4)
  for (let p = 0; p < W * H; p += 1) photo.set([(p * 37) % 255, (p * 91) % 255, (p * 13) % 255, 255], p * 4)
  assert.equal(subjectPixels(photo, W, H), photo)
  const cut = new Uint8ClampedArray(plate); cut[3] = 0; for (let p = 0; p < W * H; p += 1) if (p % 3 === 0) cut[p * 4 + 3] = 0
  assert.equal(subjectPixels(cut, W, H), cut)
  const big = new Uint8ClampedArray(W * H * 4).fill(255)
  assert.equal(subjectRegion(big, W, H), null)
})

// QA 2026-11-27: while a picture's motion is being laid out (a few seconds) the button still read 生成特效; a second click started a second run.
test('生成 cannot be started twice while the picture is being prepared', () => {
  assert.ok(runtime.includes('if (state.isGenerating || state.launching) return'))
  assert.ok(runtime.includes("try { await ensureIconTemplate() } finally { state.launching = false; refreshUi() }"))
  assert.ok(runtime.includes("state.isGenerating ? '生成中…' : state.launching ? '准备中…' : '生成特效'"))
})

test('effects that hug the picture keep its outline: the silhouette is named and the redraw is light', () => {
  // 2026-11-27 测试：「图标被冻住」画出了一个人形冰块。模板是对的，重画时形状词是 custom-shaped、力度又大，模型自己编了形状。
  assert.ok(runtime.includes("const named = (text) => String(text || '').replace(/custom-shaped border/g, plate + ' border').replace(/custom-shaped/g, plate + ' plate')"))
  assert.ok(runtime.includes("if (fill >= 0.86) return aspect > 1.25 ? 'wide rectangular' : aspect < 0.8 ? 'tall rectangular' : 'square'"))
  assert.ok(runtime.includes('hugs = !icon.pick.user && !!window.NovaFlowFxMaker.effectOf(icon.pick.id).usesImage'))
  assert.ok(runtime.includes('if (hugs) return { denoise: 0.4, ...(styled ? {} : said ? { tint: said[1] } : { desaturate: 0 }) }'))
})

// 2026-11-27 第二轮测试
test('视频加特效 with a style runs in two steps so the subject never comes back as a statue', () => {
  assert.ok(runtime.includes('const twoStep = Boolean(state.motion) && (Boolean(attribute) || (referencePicture && references.length > 0))'))
  // step 1: the motion pass alone, no style of any kind
  assert.ok(runtime.includes("...common, sourceVideo: state.source.uploadedName, referenceImages: [], referenceParts: [], attribute: '', seed,"))
  assert.ok(runtime.includes('...motionWorkflowOverrides({ english: supplementEnglish || supplementText }),'))
  // step 2: the black-plate effect of step 1 is what gets restyled
  assert.ok(runtime.includes("restyleSource = await stoppable(client.uploadFile(plainBlob, 'fxpass-' + seed + '.mp4'))"))
  assert.ok(runtime.includes('...common, sourceVideo: restyleSource,'))
})

test('a sentence that names no colour takes the picture own main colour', () => {
  assert.ok(runtime.includes('if (supplementEnglish && !presets.length && !references.length) supplementEnglish += iconColourWords(state.supplement)'))
  assert.ok(runtime.includes("return icon.mainColour ? ', glowing in vivid ' + icon.mainColour + ' light' : ''"))
  const from = runtime.indexOf('  const HUE_NAMES = '), to = runtime.indexOf('  const SAYS_COLOUR = ')
  const iconMainColour = new Function(runtime.slice(from, to) + '; return iconMainColour')()
  const flat = (r, g, b, a = 255) => { const d = new Uint8ClampedArray(64 * 64 * 4); for (let i = 0; i < d.length; i += 4) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a } return d }
  assert.equal(iconMainColour(flat(230, 40, 40)), 'red')
  assert.equal(iconMainColour(flat(40, 90, 240)), 'blue')
  assert.equal(iconMainColour(flat(200, 200, 200)), '')
  assert.equal(iconMainColour(flat(230, 40, 40, 0)), '')
})

test('a result row shows the name the warehouse gave the file', () => {
  assert.ok(runtime.includes("if (saved && saved.pending && saved.id && typeof warehouse.whenSaved === 'function') warehouse.whenSaved(saved.id, named)"))
  assert.ok(runtime.includes('title.textContent = candidate.savedName || made'))
})

test('a coloured picture run paints the init and redraws lightly, so the motion stays where it was laid out', () => {
  // 2026-11-27：光芒迸射在 0.7 的重画力度下光根会跑到画面最底边被切掉；垫底刷颜色 + 0.55 位置跟着模板走
  assert.ok(runtime.includes("const said = NAMED_TINTS.find(([words]) => words.test(String(state.supplement || '')))"))
  assert.ok(runtime.includes("const tint = said ? said[1] : hue >= 0 ? HUE_TINTS[hue] : ''"))
  assert.ok(runtime.includes('return tint ? { denoise: 0.55, tint } : {}'))
  const fx = readFileSync(new URL('../../renderer/aifx-template-maker.fx.js', import.meta.url), 'utf8')
  assert.ok(fx.includes('The whole fan, its root included, stays inside the frame'))
})

test('effects around the picture follow its outline: 环绕 / 法阵 / 扩散 / 光晕 pick outline effects and redraw lightly', () => {
  // 2026-11-27 用户：特效和图标没关系，轮廓也没沿着图标来；要图标周围循环环绕的光、法阵、扩散光效
  for (const line of ["pick: 'holy-twin' },", "pick: 'magic' },", "pick: 'aura' },"]) assert.ok(runtime.includes(line), line)
  assert.ok(runtime.includes("pick.outline = pick.route === 'lib' && !pick.user && (ai.archetype === 'frame' || OUTLINE_PICKS.includes(pick.id))"))
  assert.ok(runtime.includes('if (icon.pick.outline) return tint ? { denoise: 0.4, tint } : { denoise: 0.4, desaturate: 0 }'))
  assert.ok(runtime.includes('if (styled) return icon.pick.outline ? { denoise: 0.4 } : {}'))
})

test('the run progress and 任务中止 live in the dock second row, not on top of the board', () => {
  // 2026-11-27 用户：「这个进度条怎么还在上面」
  const dockRow = runtime.indexOf('<div class="aifx-dock-row aifx-dock-row2">')
  const progress = runtime.indexOf('data-preview-progress hidden')
  const board = runtime.indexOf('<section class="aifx-preview-wrap">')
  assert.ok(dockRow > 0 && progress > dockRow && progress - dockRow < 200, 'progress is the first thing in the dock second row')
  assert.ok(!runtime.slice(board, runtime.indexOf('</section>', board)).includes('data-preview-progress'), 'nothing of it is left on the board')
  assert.ok(runtime.includes('#${APP_ID} .aifx-dock .aifx-dock-row2[data-busy="1"] > .aifx-dock-note { visibility: hidden; }'))
})

test('errors and results are said in a page notice; the line on top of the board is only the empty-state hint', () => {
  // 2026-11-27 用户：报错的位置很奇怪，怎么在上面（压在模式页签后面读不全）
  assert.ok(runtime.includes('<div class="aifx-notice" data-aifx-notice role="status" aria-live="polite"></div>'))
  assert.ok(runtime.includes("put(refs.previewStatus.style, 'display', hasPixels || state.source ? 'none' : '')"))
  assert.ok(runtime.includes("state.status === '出错了' ? 'error' : 'ok')"))
})

test('送到骨骼动画 works with no project open: one is made and the frames are written into its animation', () => {
  // 2026-11-27 用户：点击送入骨骼动画没什么用，如何才能真正使用
  assert.ok(runtime.includes('const fresh = !editor.loaded()'))
  assert.ok(runtime.includes("const made = await editor.newProject(name, { operation: 'replace' })"))
  assert.ok(runtime.includes('const done = await editor.receiveEffectFrames(files, { name, write: fresh })'))
  const editor = readFileSync(new URL('../../renderer/spine-skeleton-editor.js', import.meta.url), 'utf8')
  assert.ok(editor.includes("if (state.anim) { state.mode = 'animate'; state.frame = 0; await writeSequence(); written = true; refresh() }"))
})

test('a drag over a slot turns its own dashed frame green, nothing is drawn outside the slot', () => {
  // 2026-11-27 用户：拖入绿框显示不全；各版块统一成美工那样，虚线变绿
  assert.ok(runtime.includes('#${APP_ID} .aifx-dock .aifx-slots .is-drop-target::after { content: ""; position: absolute; inset: 0; border: 1px dashed ${AIFX_ACCENT};'))
  assert.ok(!runtime.includes('.is-drop-target { box-shadow'))
})

test('视频加特效 shows the model a grey silhouette and never the subject itself', () => {
  // 2026-11-27 对照用户的参考视频：水浪里站着原角色。模型看得到角色、或听到 character，就会把人画进特效层
  assert.ok(runtime.includes('const motionSilhouette = async ({ keepLook = false, bare = false, ground = false, room = 1, limit = MOTION_STAGE_LIMIT } = {}) => {'))
  assert.ok(runtime.includes('if (near < edge.length * 0.9) { flat = false; break }'), 'a busy backdrop keeps the original clip')
  assert.ok(runtime.includes("? await stoppable(client.uploadFile(motionClip, 'motion-' + state.source.fileName"))
  const from = runtime.indexOf('  const motionPrompt = '), to = runtime.indexOf('  /** 动作视频：原视频既是底也是动作参考')
  const motionPrompt = new Function(runtime.slice(from, to) + '; return motionPrompt')()
  const text = motionPrompt('a huge wave surging up behind the character, then hitting the icon')
  assert.ok(text.includes('surging up behind that spot, then hitting that spot'))
  assert.ok(!/behind the character/.test(text))
})

test('a picture sentence never hands the model the word icon; 劈 picks the bolt from above', () => {
  assert.ok(runtime.includes("if (state.icon) supplementEnglish = supplementEnglish.replace("))
  assert.ok(runtime.includes("'the target')"))
  assert.deepEqual(pick.pickIconMotion('一道闪电从上面劈中图标'), { route: 'lib', id: 'strike' })
})

test('coming back to 特效 restores the shell: foreign section marks and inline styles are cleared', () => {
  // 2026-11-27 用户：切换版块后生成区、播放条底色没了，底下粒子页的底栏露出来
  assert.ok(runtime.includes("const SHELL_OWN_INLINE = { '.aifx-dock': ['border-radius'], '.aifx-timeline': ['border-radius'], '.aifx-dock-prompt': [] }"))
  assert.ok(runtime.includes('scheduleShellRestore()'))
  assert.ok(runtime.includes("if (!primaryLeaveWatch && !document.body.classList.contains('novaflow-aifx-open')) {"))
  const open = runtime.slice(runtime.indexOf('  const openApp = async (trigger) => {'), runtime.indexOf('  const hideApp = '))
  assert.ok(open.includes('stopPrimaryLeaveWatch()'), 'a leave still being watched cannot hide the shell that was just reopened')
})

test('视频加特效 keeps the subject out but leaves size and placement to the description', () => {
  // 2026-11-27 用户：不是全部变成这么大的特效；火焰把图标部分切了，假如要盖在上面、要爆开呢
  const from = runtime.indexOf('  const motionPrompt = '), to = runtime.indexOf('  /** 动作视频：原视频既是底也是动作参考')
  const text = new Function(runtime.slice(from, to) + '; return motionPrompt')()('small sparks')
  assert.ok(text.includes('The effect is free to cover that place, pass in front of it or burst out of its middle'))
  assert.ok(text.includes('small stays small'))
  assert.ok(!text.includes('stays empty black'))
})

test('the effect has a stage of its own: 范围 sets how much room surrounds the subject, results that hit the edge are flagged', () => {
  // 2026-11-27 用户：特效尺寸不能根据图片来；要显示完整；加最大尺寸设置，超出了就切
  assert.ok(runtime.includes("const REACH_CHOICES = [[0.8, '紧贴'], [0.6, '标准'], [0.4, '宽'], [0.28, '很宽']]"))
  assert.ok(runtime.includes('data-action="reach"'))
  assert.ok(runtime.includes('project.base = { w: icon.w, h: icon.h, scale: reachShare(), opacity: 1 }'))
  assert.ok(runtime.includes("const key = (tuned ? icon.choice : pick.route + ':' + pick.id) + '@' + reachShare()"))
  // video: the subject is centred in a larger stage and the workflow runs at the stage's size
  assert.ok(runtime.includes('const rawW = Math.max(box.w, box.h * 0.75) / share, rawH = Math.max(box.h, box.w * 0.75) / share'))
  assert.ok(runtime.includes('? { width: state.motion.canvas.w, height: state.motion.canvas.h }'))
  assert.ok(runtime.includes('frontKeyed: layers ? layers.frontKeyed || null : overlay, cut: state.icon ? leavesFrame(frames) : state.motion ? touchesEdge(frames) : false, glowEdge: '))
  assert.ok(runtime.includes("' · 超出范围'"))
})

test('an empty slot answers the mouse the way 视频 first-frame box does: its dashed frame turns green', () => {
  // 2026-11-27 用户：特效版块没有鼠标反馈
  assert.ok(runtime.includes('#${APP_ID} .aifx-dock .aifx-slot-add:hover::before { border-color: ${AIFX_ACCENT}; }'))
  assert.ok(runtime.includes('#${APP_ID} .aifx-dock .nf-upload-dropzone.aifx-reference-zone.aifx-material-add:hover { border-color: ${AIFX_ACCENT} !important; }'))
})

test('a skill effect is made only for the part of the clip from the big move on, and put back at that moment', () => {
  // 2026-11-27 用户的红色后空翻：能量球在翻之前就升起来了。告诉模型时刻不可靠；整体往后挪会切掉结尾的爆炸。
  assert.ok(runtime.includes('const moveFrame = bigMoveAt(frames)'))
  assert.ok(runtime.includes('const lead = head >= frames.length * 0.15 && frames.length - head >= 8 ? head / frames.length : 0'))
  assert.ok(runtime.includes('const stageDuration = state.source.duration * (1 - stageLead)'))
  // the part before the move comes back as blank frames, so the result is as long as the clip
  assert.ok(runtime.includes('const head = Math.min(total, Math.round(state.source.duration * stageLead * MODEL_FPS))'))
  assert.ok(!runtime.includes('alignToMove'))
  const from = runtime.indexOf('  /** 一帧缩成 48×48 的亮度。 */'), to = runtime.indexOf('  const referenceColour = (image) => {')
  assert.ok(from > 0 && to > from)
})

test('smoke, dust and trails are drawn from the sentence, not mistaken for an explosion', () => {
  // 2026-11-27 照用户的技能视频做零件：「结印时身上炸开一团白色卡通烟」挑到了火焰爆炸
  assert.deepEqual(pick.pickIconMotion('结印时身上炸开一团白色卡通烟'), { route: 'draw', id: 'free-draw-cloud' })
  assert.deepEqual(pick.pickIconMotion('向上飞的两道白色速度拖尾'), { route: 'draw', id: 'free-draw-cloud' })
  assert.deepEqual(pick.pickIconMotion('火球击中图标后爆炸'), { route: 'lib', id: 'fibreburst' })
})

test('a skill that shows the character itself (分身 …) is generated whole, with the character copies in it', () => {
  // 2026-11-27 用户：「这个猴子就应该是特效。我现在要的就是一整套技能」
  const from = runtime.indexOf('  const SUBJECT_IN_SKILL = '), to = runtime.indexOf('  const motionSilhouette = async')
  const skillShowsSubject = new Function(runtime.slice(from, to) + '; return skillShowsSubject')()
  assert.equal(skillShowsSubject('双手结印，施展影分身，影分身朝上一个点飞，爆开'), true)
  assert.equal(skillShowsSubject('后空翻朝上丢一个绿色能量球'), false)
  const a = runtime.indexOf('  const skillPrompt = (english) => {'), b = runtime.indexOf('  const motionPrompt = ')
  const text = new Function(runtime.slice(a, b) + '; return skillPrompt')()('shadow clones fly up and burst')
  assert.ok(text.includes('the original <Subject 1> is removed; what remains is its whole skill'))
  assert.ok(text.includes('is an exact copy of <Subject 1>'))
  // the model is shown the character itself, keyed onto black, not a grey silhouette
  assert.ok(runtime.includes('motionSilhouette({ keepLook: skillShowsSubject(state.supplement), bare: !motionNeedsSubject(state.supplement), ground: MOTION_GROUND.test(String(state.supplement'))
  assert.ok(runtime.includes('skillShowsSubject(state.supplement) || skillShowsSubject(english) ? skillPrompt(english) : state.motion.shown ? keepPrompt(english, { material, pictures }) : state.motion.ground ? groundPrompt(english, { material }) : state.motion.bare ? barePrompt(english, { material, pictures, place: state.motion.subject'))
})

test('a whole skill is staged on the clip own backdrop with the widest room', () => {
  // 抠到黑底给模型看时原角色常留在结果里；分身要跳要飞，「宽」还会顶到上边
  assert.ok(runtime.includes("context.fillStyle = keepLook && flat && back ? 'rgb(' + back[0] + ',' + back[1] + ',' + back[2] + ')' : '#000'"))
  assert.ok(runtime.includes('clamp(Number(state.reach) || 0.6, 0.2, 0.9) * 0.5, keepLook ? 0.28 : 1) * room'))
})



test('one generation per result: made small with room, delivered at the subject own size', () => {
  // 2026-11-27 用户：「做2次是不是太废时间了」「先缩小，后期给验收的时候需要拉回正常大小」
  assert.ok(!runtime.includes('for (let attempt = 1;'), 'no automatic redo')
  assert.ok(runtime.includes('const candidate = await makeOne(0)'))
  assert.ok(runtime.includes("clamp(Number(state.reach) || 0.6, 0.2, 0.9) * 0.5, keepLook ? 0.28 : 1) * room"))
  assert.ok(runtime.includes('? clamp(state.source.width / (place.w * frameWidth), 1, 4)'))
  assert.ok(runtime.includes('const out = scaleSheets(trim ? trim.frames : sheets, deliverScale()).frames'))
  assert.ok(runtime.includes('const scaled = scaleSheets(trim ? trim.frames : sheets, isResult ? deliverScale() : 1)'))
  // what is exported is what the board shows (lead frames, faded edges), not the raw result urls
  assert.ok(runtime.includes('const shown = state.resultFrames.length ? state.resultFrames : hasResult ? state.result.frames : []'))
  assert.ok(runtime.includes('if (candidate.cut) { candidate.frames = softenEdges(candidate.frames); candidate.faded = true }'))
})

test('on a flat backdrop the model is shown the real character and keeps it; the software takes it back out frame by frame', () => {
  // 2026-11-28 用户：V18 效果比较好，没那么多镂空；只要帧对得上，有点不干净也没问题，反正都是盖在上面的
  // shown on black in its own colours, no grey silhouette and no dot
  assert.ok(runtime.includes('data[at] = Math.round(data[at] * keep)'))
  assert.ok(!runtime.includes('context.arc(left + mark.x * scale, top + mark.y * scale, mark.r * scale, 0, Math.PI * 2)'))
  assert.ok(runtime.includes('shown: flat && !keepLook && !bare ? staged : null,'))
  // the prompt keeps the character and asks for real depth
  const from = runtime.indexOf('  const keepPrompt = '), to = runtime.indexOf('  /** 动作视频：原视频既是底也是动作参考')
  const keepPrompt = new Function(runtime.slice(from, to) + '; return keepPrompt')()
  const text = keepPrompt('a water dragon coils around the character')
  assert.ok(text.includes('<Subject 1> is kept exactly as it is'))
  assert.ok(text.includes('the parts of it that pass behind <Subject 1> are hidden by <Subject 1>, and the parts that pass in front of <Subject 1> cover it'))
  assert.ok(text.includes('a water dragon coils around the character'))
  for (const field of ['subject_definitions:', 'summary:', 'retention_analysis:', 'detailed_description:', 'overall_soundscape:', 'non_diegetic_music:']) assert.ok(text.includes(field), field)
  // afterwards: each frame is matched to the source frame its character shows, the character is cut out, the frame is put at that time
  assert.ok(runtime.includes('const liftEffect = (frames, shown, { relit = false } = {}) => {'))
  assert.ok(runtime.includes('try { timed = liftEffect(frames, state.motion.shown) }'))
  assert.ok(runtime.includes('if (sure[k] > 0.45 && match[k] >= last) { anchors.push(k); last = match[k] }'))
  assert.ok(runtime.includes('if (body[i] && !(solid[i] && differ[i])) { hole.data[i * 4 + 3] = 255; any = true }'))
  // the cut has a soft edge
  assert.ok(runtime.includes("context.filter = 'blur(' + Math.max(2, Math.round(W * 0.004)) + 'px)'"))
  // one effect: no separate front layer, and the board lays the keyed effect over the source so what covers the character covers it
  assert.ok(runtime.includes('frontKeyed: layers ? layers.frontKeyed || null : overlay'))
  assert.ok(runtime.includes('if (!lifted && state.motion && state.motion.backdrop && !state.motion.bare && place && !skillShowsSubject(state.supplement)) {'))
})

test('the motion clip handed to the model is encoded frame by frame, exactly as long as the source', () => {
  // 2026-11-27 用户：「特效的遮罩和动画的帧位置没对上…特效的遮罩先了好几帧」。实时录屏录出来的片段时长不准
  assert.ok(runtime.includes('const exactFps = seconds > 0 ? staged.length / seconds : fps'))
  assert.ok(runtime.includes('if (encoder && await encoder.supported(stageW, stageH, exactFps)) {'))
  assert.ok(runtime.includes('if (!blob) blob = await recordClip(staged, stageW, stageH, fps)'), 'recording stays as the fallback')
  assert.ok(runtime.includes("+ '.' + motionExt))"))
})

test('a video effect is laid out one frame per 1/24 s of the source, never stretched to its length', () => {
  // 2026-11-27 用户：「遮罩错帧问题还是在啊」。模型只出 22 / 39 / 56 / 73 帧，每帧对应动作视频按 24 帧/秒数的那一帧
  assert.ok(runtime.includes('const MODEL_FPS = 24'))
  assert.ok(runtime.includes('const total = Math.max(1, Math.round(state.source.duration * MODEL_FPS))'))
  assert.ok(runtime.includes('const frame = timed ? (from >= 0 && from < timed.length ? timed[from] : null) : (from >= 0 && from < frames.length ? frames[from] : null)'))
  assert.ok(!runtime.includes('const count = Math.round(frames.length * stageLead / (1 - stageLead))'))
})

test('on a flat backdrop the mask is cut by the software from the clip, frame by frame, and the effect is split behind / in front', () => {
  // 2026-11-27 用户：手都快合上了，遮罩还是握着法杖的那帧——模型自己留的空不跟着角色动
  assert.ok(runtime.includes('const splitByMask = (frames, place, backdrop) => {'))
  assert.ok(runtime.includes('if (around[i] && !bright[i] && sides[i] >= 3) {'), 'only a hole the effect closes in on is filled')
  assert.ok(runtime.includes('if (layers) { frames.length = 0; frames.push(...layers.back) }'))
  assert.ok(runtime.includes("if (made.cutout && within && state.boardView !== 'effect') lay(made.cutout[at])"))
  assert.ok(runtime.includes("name + '_front_'"))
  assert.ok(runtime.includes("baseName + '_front_'"))
})

test('all three modes sample at 8 steps', () => {
  assert.ok(runtime.includes('const AIFX_STEPS = 8'))
  assert.equal(runtime.split('steps: AIFX_STEPS').length - 1, 6)
})

test('层次: the effect crossing the subject lower half goes in front of it, the rest stays behind', () => {
  // 2026-11-27 用户：「我看猴子怎么一直在前面」
  // 谁在前由特效描述决定，生成区不加选项
  assert.ok(!runtime.includes('data-action="wrap"'))
  // 2026-11-28 用户：还是一个特效，遮罩逐帧挖在这一份里，不分成两组
  assert.ok(runtime.includes('const behind = effectStaysBehind(state.supplement)'))
  assert.ok(runtime.includes('return { back: holed, cutout: null, front: null, frontKeyed: null }'))
  // 2026-11-28 用户：有些特效本身就是要盖在上面的，不挖
  assert.ok(runtime.includes('if (effectCoversSubject(state.supplement)) return { back: frames.slice(), cutout: null, front: null, frontKeyed: null }'))
  const coverFrom = runtime.indexOf('const EFFECT_COVERS')
  const covers = new Function(runtime.slice(coverFrom, runtime.indexOf('const EFFECT_WRAPS')) + '; return effectCoversSubject')()
  assert.equal(covers('一层冰霜覆盖在角色身上'), true)
  assert.equal(covers('金色护盾罩住角色'), true)
  assert.equal(covers('一条水龙缠绕着角色盘旋而上'), false)
  assert.equal(covers('脚下升起一圈火焰'), false)
  const from = runtime.indexOf('const EFFECT_WRAPS')
  const stays = new Function(runtime.slice(from, runtime.indexOf('}', runtime.indexOf('const effectStaysBehind')) + 1) + '; return effectStaysBehind')()
  assert.equal(stays('一条水龙缠绕着角色盘旋而上'), false)
  assert.equal(stays('向上丢出一个火球'), false)
  assert.equal(stays('脚下升起一圈火焰'), true)
  assert.equal(stays('身后展开金色光晕'), true)
  assert.equal(stays('光环绕着角色转，然后爆开'), false)
  assert.ok(runtime.includes('const line = (top + (bottom - top) * 0.55) * scaleY'))
  assert.ok(runtime.includes('lay(keyedTop)'))
})

test('a picture is given its effect by the model itself: the picture is kept still on black, then taken back out', () => {
  // 2026-11-28 用户：不能直接用效果库的东西，那些全是很基础的；应该和做技能特效一样，生成更好的东西
  assert.ok(runtime.includes(": iconNeedsPicture(state.supplement) ? { route: 'keep', id: 'keep' } : { route: 'bare', id: 'bare' }"))
  assert.ok(runtime.includes("if (pick.route === 'keep' || pick.route === 'bare') return buildIconStill(icon, pick.route === 'bare')"))
  // the stage follows the picture: a long bar gets a wide stage
  assert.ok(runtime.includes("return aspect >= 3 ? { w: 960, h: 480 } : aspect <= 1 / 3 ? { w: 480, h: 960 } : { w: side, h: side }"))
  const from = runtime.indexOf('  // 星点、粒子：用户提到了才写进循环的要求里'), to = runtime.indexOf('  /** 生成时给工作流的额外设置')
  const stillPrompt = new Function('state', 'const LOOP_WORDS = /loop/i, ICON_SWEEP = /sweep/i;' + runtime.slice(from, to) + '; return stillPrompt')({ lifecycle: 'loop' })
  const text = stillPrompt('thin cyan flames burn along the border')
  // 2026-11-29 导出线程实测：说了 no sparkles 模型反而画更多星星 —— sparkle wording only when the description asks for sparkles; a refusal is not handed to the model
  const plain = stillPrompt('a soft steady pink glow along the rim of the button, and a light sweep across the button, no sparkles, no particles, looping')
  assert.ok(!/sparkl|particle|star/i.test(plain) && plain.includes('a thin, even, steady rim of light that hugs the outline'))
  assert.ok(plain.includes('a soft steady pink glow along the rim of the button, and a light sweep across the button, looping'))
  assert.ok(stillPrompt('a pink glow with tiny sparkles around it, looping').includes('They twinkle and drift gently at one even pace'))
  assert.ok(text.includes('<Subject 1> is kept exactly as it is'))
  assert.ok(text.includes('thin cyan flames burn along the border'))
  assert.ok(text.includes('seamless loop'))
  assert.ok(text.includes('No written text, letters, numbers or captions'))
  assert.ok(text.includes('never grows, shrinks, pulses, bounces or squashes'))
  for (const field of ['subject_definitions:', 'summary:', 'retention_analysis:', 'detailed_description:', 'overall_soundscape:', 'non_diegetic_music:']) assert.ok(text.includes(field), field)
  // full redraw at 8 steps, then the picture is cut out of every frame; a part of it that was only lit a little is still the picture
  assert.ok(runtime.includes("return { motionReference: state.source.uploadedName, denoise: 1, steps: AIFX_STEPS, tint: '', desaturate: 0, referenceParts: [], prompt: stillPrompt(english || state.supplement, { material, pictures }) }"))
  // 2026-11-28 用户：模型一次画完，按图自己的轮廓切成里外两层，图里那层正常混合、外面那层叠加，不再判断哪块是特效
  assert.ok(runtime.includes("const cut = splitByPicture(aligned, state.icon, iconPlacement(), { still: state.icon.shown, covered: ICON_COVERED.test(String(state.supplement || '')) })"))
  // 2026-11-28 用户：不把内容带进去 —— the inside layer keeps only the light added over the picture (additive); with its content only when the effect covers / freezes / darkens it
  assert.ok(runtime.includes('const r = Math.max(0, data[at] - base[at] - 6), g = Math.max(0, data[at + 1] - base[at + 1] - 6)'))
  // 2026-11-29 用户：光圈一卡一卡来回、字有幻影 —— every frame is first scaled back onto the picture (the model redraws it a little bigger, differently per frame)
  assert.ok(runtime.includes('const aligned = registerToPicture(frames, state.icon.shown, iconPlacement())'))
  assert.ok(runtime.includes('if (bend > 1e-6) scale += 0.01 * 0.5 * (a - c) / bend'))
  assert.ok(runtime.includes("return { outer, inner: light && innerPeak < INNER_EMPTY ? null : inner, blend: light ? 'additive' : 'normal' }"))
  const covered = new Function(runtime.slice(runtime.indexOf('  const ICON_COVERED = '), runtime.indexOf('  const splitByPicture = ')) + '; return ICON_COVERED')()
  assert.ok(covered.test('冰霜把按钮冻住') && covered.test('the button turns black') && !covered.test('一道高光扫过按钮'))
  assert.ok(runtime.includes("insideContext.globalCompositeOperation = 'destination-in'"))
  assert.ok(runtime.includes("outsideContext.globalCompositeOperation = 'destination-out'"))
  assert.ok(runtime.includes('return { seed, result, frames, recipe, place, deliver, lifted, under, inner: innerLayer, innerBlend, looped, edgeFaded, blend: blendFor('))
  // 2026-11-29 用户：V43 扩散一次、光圈在闪 —— a looping picture effect keeps only its steadiest stretch, closed into a loop
  assert.ok(runtime.includes('const loop = steadyLoop(frames, innerLayer && ') && runtime.includes('if (innerLayer) innerLayer = loop.pick(innerLayer)'))
  assert.ok(runtime.includes("name + '_inner_'") && runtime.includes("baseName + '_inner_'"))
  assert.ok(runtime.includes('if (b > 45 && a > b * 0.6 && a < b * 1.45) {'))
})

test('by default a picture effect is made WITHOUT the picture: one whole layer, no cut-out; the picture is shown only for layered or outline effects', () => {
  // 2026-11-28 用户：特效摆明在物体下方的没有挖空的必要；不能默认带物体做，叠加模式会变色；是否带物体取决于是否需要前后层
  const from = runtime.indexOf('  const ICON_LAYERED = '), to = runtime.indexOf('  /** 自己选了效果库动作')
  const [needs, under] = new Function(runtime.slice(from, to) + '; return [iconNeedsPicture, ICON_UNDER]')()
  // no picture: behind / under it, bursts, covers
  assert.equal(needs('图标背后一圈金色光芒缓缓旋转'), false)
  assert.equal(needs('图标中奖爆开，金币迸射'), false)
  assert.equal(needs('一层冰霜盖在图标上'), false)
  assert.equal(needs('behind the icon a ring of golden light rays slowly rotates, with sparkles twinkling around it'), false)
  // with the picture: front-and-back layers, or the effect runs along its own outline
  assert.equal(needs('一条水龙缠绕着图标盘旋而上'), true)
  assert.equal(needs('光球绕着图标转，从背后绕到前面'), true)
  assert.equal(needs('青色火焰沿着按钮的边框向上燃烧'), true)
  assert.equal(needs('thin cyan flames burn along the border'), true)
  // light that lies on the picture itself (a sweep, a highlight) needs the picture too
  assert.equal(needs('一道高光扫过按钮'), true)
  assert.equal(needs('a highlight sweeps across the button'), true)
  assert.equal(needs('a streak of light runs around the rim of the round button'), true)
  assert.equal(needs('一道光沿着圆边跑一圈'), true)
  assert.equal(needs('青色火焰沿着边框燃烧，通用的，不带图标'), false)
  assert.ok(under.test('图标背后一圈金色光芒') && under.test('a magic circle under the icon') && !under.test('图标中奖爆开'))
  // the bare run: black stage (the picture is not drawn), its own prompt, no lift; the board lays an under-effect below the picture
  assert.ok(runtime.includes("if (!bare) context.drawImage(icon.cut || icon.image, place.x * stage.w, place.y * stage.h, place.w * stage.w, place.h * stage.h)"))
  const pf = runtime.indexOf('  const barePrompt = '), pt = runtime.indexOf('  /** 一张静止的图：图原样留着不动')
  const barePrompt = new Function('state', 'const ICON_UNDER = /behind|under|背后/i;' + runtime.slice(runtime.indexOf('  const LOOP_WORDS = '), pt) + '; return barePrompt')({ lifecycle: 'once' })
  const text = barePrompt('golden coins burst out', { place: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 } })
  assert.ok(text.includes('golden coins burst out'))
  assert.ok(!text.includes('NOT shown') && text.includes('78 percent of the frame width'))
  // 2026-11-29 用户：UI 类的特效绝对不能被切边 —— whatever flies toward the edge fades with distance from the centre (a round fade, gone before the edge); every frame is checked
  assert.ok(runtime.includes('const RING_FADE_FROM = 0.7, RING_FADE_TO = 0.96') && runtime.includes('if (state.icon && frames.length && leavesFrame(frames, EDGE_GLOW)) {') && runtime.includes('while (skip < Math.floor(frames.length * 0.3) && leavesFrame([frames[skip]])) skip += 1') && runtime.includes('if (lit >= 4) return true'))
  assert.ok(!text.includes('edge') && !runtime.includes('endBeforeEdge') && !runtime.includes('fillStage'))
  // 2026-11-29 用户：就不能做的小一点，一定要全尺寸爆开？ —— a burst made without the picture is measured and shrunk about the centre to 72% of the frame
  // 2026-12-03：点「送到骨骼动画」后几秒没反应 —— the status shows at once and the page gets a turn between frames; a repeated frame is keyed once
  assert.ok(runtime.includes("setStatus('送到骨骼动画', '正在准备序列帧…')") && runtime.includes('if (say) { say(index); if (performance.now() - breathed > 80) { await breathe(); breathed = performance.now() } }') && runtime.includes('channel.port2.postMessage(0)') && runtime.includes('await paintFirst()') && runtime.includes('if (!keyed.has(image)) keyed.set(image, '))
  // 2026-11-30 gaps met while making the whole candy slot set
  // the inside layer is light only: what merely changed colour without getting brighter, and one-pixel fringes, are not light; an empty layer is dropped
  assert.ok(runtime.includes('const real = brighter <= 6 ? 0 : brighter >= 22 ? 1 : (brighter - 6) / 16') && runtime.includes('inner: light && innerPeak < INNER_EMPTY ? null : inner'))
  // a semi-transparent picture (a glassy bar, 18% opaque) is cut out as a whole, and fringes up to four pixels wide are opened away
  assert.ok(runtime.includes('solid.data[at] = a <= 1 ? 0 : a >= 6 ? 255 : Math.round((a - 1) / 5 * 255)') && runtime.includes('const reachOpen = Math.max(1, Math.round(Math.max(W, H) / 320))') && runtime.includes('if (!reached[i] && solid.data[i * 4 + 3] < 128) { enclosed[i] = 1; anyEnclosed = true; solid.data[i * 4 + 3] = 255 }') && runtime.includes('base[at] = Math.max(base[at], lowest[to])'))
  const outlined = new RegExp(runtime.match(/const ICON_OUTLINED = \/(.+)\/i\n|const ICON_OUTLINED = \/(.+)\/i\r/).slice(1).find(Boolean), 'i')
  for (const say of ["pink light races around the button's rim", 'a glow on the rim of the button', 'light along the edges of the frame', '按钮边上一圈流光', 'flames on the symbol outline']) assert.ok(outlined.test(say), say)
  assert.ok(!outlined.test('golden coins burst out') && !outlined.test('图标中奖爆开'))
  // 2026-12-03 宝箱「缝隙透出金光」 —— an effect that comes out of a part of the picture itself is made looking at the picture
  {
    const nf = runtime.indexOf('  const ICON_LAYERED = '), nt = runtime.indexOf('  /** 自己选了效果库动作')
    const needsPicture = new Function(runtime.slice(nf, nt) + '; return iconNeedsPicture')()
    assert.equal(needsPicture('宝箱缝隙透出金光，金色闪光和星点从宝箱周围向上飘散后消失'), true)
    assert.equal(needsPicture('golden light shines out through the gaps of the chest'), true)
    assert.equal(needsPicture('图标中奖爆开，金币迸射'), false)
    assert.equal(needsPicture('图标背后一圈金色光芒缓缓旋转'), false)
    assert.equal(needsPicture('宝箱缝隙透出金光，通用特效，不带图'), false)
    // 2026-12-03 法师图片：光盘落在头后面、没有法阵 —— a sentence that points at parts of the picture (staff tip, feet, around the body) is made looking at it
    assert.equal(needsPicture('法杖顶端的冰晶凝聚出寒光，身边飘起细碎的冰晶，脚下法阵泛起冰蓝色光芒'), true)
    assert.equal(needsPicture('cold light gathers at the tip of the staff and a magic circle glows under its feet'), true)
    assert.equal(needsPicture('图标背后一圈金色光芒缓缓旋转'), false)
  }
  // a description that could not be translated is not sent to the model as Chinese
  assert.ok(runtime.includes('特效描述没能翻成英文，这次没有生成') && !runtime.includes('本次按中文原文生成'))
  // each result says which blend its layer wants: solid stuff normal, light additive
  const bf = runtime.indexOf('  const SOLID_STUFF = '), bt = runtime.indexOf('  const INNER_EMPTY = ')
  const blendFor = new Function(runtime.slice(bf, bt) + '; return blendFor')()
  // 2026-12-03 用户同意：靠词猜实心会把光效抠成黑色剪影（法师「冰晶碎片」）—— additive unless the description says normal blend outright
  assert.equal(blendFor('a ring of purple jelly juice splashes outward'), 'additive')
  assert.equal(blendFor('角色脚下亮起冰蓝色法阵，周身寒气环绕，冰晶碎片从身边向四周爆开后消散'), 'additive')
  assert.equal(blendFor('巧克力炸开，正常混合'), 'normal')
  assert.equal(blendFor('a blast of molten chocolate, normal blend'), 'normal')
  assert.equal(blendFor('果冻汁溅开，叠加'), 'additive')
  // the panel's own sequence export, 送骨骼动画 and the board key a solid result the same way the Spine export does
  assert.ok(runtime.includes('keyed.set(image, (solid && keySolidFrame(image)) || client.keyFrameToRgba(image, {}))') && runtime.includes('project.keySolid(data.data)'))
  assert.ok(runtime.includes("const sampleSolid = shown && shown.blend === 'normal' ? keySolidFrame(sample) : null"))
  assert.ok(runtime.includes('const BURST_REACH = 0.72') && runtime.includes('const scale = Math.max(0.5, BURST_REACH / reach)') && runtime.includes("state.icon.pick.route === 'bare' && !looped && frames.length"))
  // (ending the clip before it touches, drawing it small, shrinking the picture: all three tried and dropped the same day)
  // 2026-11-29 用户：技能帧对不上 —— a replayed stretch of the action (matched surely, but at another time) is not used, and a sure frame is lifted by its own match
  assert.ok(runtime.includes('const usable = frames.map((_, k) => onChain.has(k) || !((sure[k] > 0.45 || (k > lastAnchor && sure[k] > 0.25)) && Math.abs(match[k] - timeOf[k]) > 2))'))
  assert.ok(runtime.includes('const j = clamp(sure[k] > 0.45 ? match[k] : timeOf[k], 0, shown.length - 1)') && runtime.includes('if (usable[k] && timeOf[k] >= t) { pick = k; break }'))
  assert.ok(text.includes('there is no hole, no empty disc and no empty shape left in it'))
  // 2026-12-03 用户同意改：a glow behind the picture is not told to have a bright core (it grew into a white disc twice); bursts keep the sentence
  assert.ok(!barePrompt('golden light rays behind it turning slowly in place, a steady loop', { place: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 } }).includes('bright glowing core'))
  // 2026-12-03 用户同意改：the 视频加特效 board shows the source plus what the effect really covers, not the whole roomy stage (a 1024 clip was 190 px)
  assert.ok(runtime.includes('const view = motionView(made, state.resultFrames)') && runtime.includes('made.view = { x: x0, y: y0, w: Math.max(0.05, x1 - x0), h: Math.max(0.05, y1 - y0) }'))
  // 2026-12-03 用户同意改：特效换风格 with only a sentence turned an ice staff into a pillar of fire —— it now edits the clip itself: every shape and motion kept, only the material changes
  assert.ok(runtime.includes('...restyleWorkflowOverrides({ promptOnly, english: supplementEnglish || supplementText }),') && runtime.includes('if (state.source.blank || state.strength != null) return {}'))
  {
    const rf = runtime.indexOf('  const restyleKeepPrompt = '), rt = runtime.indexOf('  /** 特效换风格这一路的额外设置')
    const keep = new Function('state', runtime.slice(rf, rt) + '; return restyleKeepPrompt')({ lifecycle: 'once' })('golden-red flames, the ice crystals become burning flames and sparks')
    assert.ok(keep.includes('Every shape, outline, position, size and movement of <Subject 1> is kept exactly') && keep.includes('golden-red flames, the ice crystals become burning flames and sparks'))
  }
  // 2026-12-14 用户：拖进资源列表的提示和其他版块一样是绿色虚线
  assert.ok(runtime.includes('.aifx-resources.is-dragover::after { display: block; }') && runtime.includes('border: 1px dashed #1ea672') && !runtime.includes('.aifx-resources.is-dragover { box-shadow'))
  // 2026-12-14 用户：资源列表里的素材在画板上不显示 —— the board redraws when its box changes, not only on a window resize
  assert.ok(runtime.includes('}).observe(refs.preview)'))
  // 2026-12-14 用户：存入模板库要能存自己上传的视频和序列帧，三个模式都有
  assert.ok(runtime.includes("put(refs.saveResultTemplate, 'hidden', !(viewingResult || (state.source && !state.icon)))") && runtime.includes('if (!(candidate && state.result) && state.source && !state.icon) {'))
  // 2026-12-03 用户同意改：a video dropped while 视频加特效 is the chosen mode is a motion clip even on a pure black background
  assert.ok(runtime.includes("const chosenVideo = !options.resource && state.mode === 'video'") && runtime.includes(": chosenVideo || !isBlackPlate(decoded.frames))"))
  // words that only say where (the icon, the button) are not handed to the model: it would draw one
  const won = barePrompt('the icon wins: a golden flash pops in its centre and coins burst out of the icon')
  assert.ok(!/\bicon wins\b|of the icon\b/.test(won.split(' Static locked-off camera.')[0]) && won.includes('a golden flash pops') && won.includes('burst out of the centre'))
  assert.ok(text.includes('No icon, no button, no frame, no character'))
  assert.ok(runtime.includes("if (state.icon && state.icon.pick && state.icon.pick.route === 'keep' && state.icon.shown && frames.length) {"))
  assert.ok(runtime.includes('if (shown && shown.under) {'))
})

test('a character skill is made WITH the character by default; without it only when the effect is said to sit on the body or under / behind it', () => {
  // 2026-11-28 用户：人物技能叠加在人身上的需要叠加（不带角色）；看了对比又说「对于人物施法的，还是带角色更准确一点」
  const from = runtime.indexOf('  const ICON_LAYERED = '), to = runtime.indexOf('  /** 自己选了效果库动作')
  const needs = new Function(runtime.slice(from, to) + '; return motionNeedsSubject')()
  // casting: with the character
  assert.equal(needs('施法时一团火球从手里飞出去'), true)
  assert.equal(needs('角色结印，放出一道冲击波'), true)
  assert.equal(needs('水龙缠绕着角色盘旋而上'), true)
  assert.equal(needs('火焰跟着角色后空翻旋转'), true)
  assert.equal(needs('雷电缠在身上'), true)
  // on the body (additive) or under / behind it: without the character
  assert.equal(needs('紫色雷电劈在角色身上'), false)
  assert.equal(needs('一层金光叠加在角色上'), false)
  assert.equal(needs('脚下升起金色法阵'), false)
  assert.equal(needs('purple lightning strikes down on the character and crackles over its whole body'), false)
  // 2026-11-28 用户：有些通用特效明确说了不能带人物 —— said outright, it wins over everything else
  assert.equal(needs('水龙缠绕盘旋而上，通用特效，不带人物'), false)
  // 2026-12-03 用户（法师施法）：「完全没有根据视频动作去做」「都出现了莫名其妙的法杖了」 —— what sits on something held or moving is made looking at the character,
  // even with 脚下 / 不要人物 in the sentence (the result never contains the character anyway); only 通用 means do not look
  assert.equal(needs('施法时一团火球从手里飞出去，不要角色'), true)
  assert.equal(needs('法杖顶端凝聚冰晶寒光，挥下时脚下炸开冰霜法阵。特效里不要人物，只要冰晶、寒气和法阵。'), true)
  assert.equal(needs('ice crystals gather at the tip of the staff, and a frost circle bursts under its feet as it swings down'), true)
  assert.equal(needs('一团火球从手里飞出去，通用特效'), false)
  // the same clip: mist that reached the sides of the effect frame was cut in two straight lines - a skill effect that reaches the edge fades inward too
  assert.ok(runtime.includes('if (state.motion && frames.length && leavesFrame(frames, EDGE_GLOW)) {') && runtime.includes('const soft = softenEdges(frames, 0.12)'))
  // a clause that only says when is not a place: these stay ground effects made without the character
  assert.equal(needs('结印时，脚下升起金色法阵'), false)
  assert.equal(needs('as the character makes its hand seal, a golden magic circle spreads out under its feet'), false)
  assert.equal(needs('a fireball flies up from its hands, without the character'), true)
  // the bare clip is black, nothing is cut out of the result, and the prompt does not hand the character to the model
  assert.ok(runtime.includes('if (flat && bare && !keepLook) {'))
  assert.ok(runtime.includes("if (!lifted && state.motion && state.motion.backdrop && !state.motion.bare && place && !skillShowsSubject(state.supplement)) {"))
  const pt = runtime.indexOf('  /** 一张静止的图：图原样留着不动')
  const barePrompt = new Function('state', 'const ICON_UNDER = /behind|under|背后/i;' + runtime.slice(runtime.indexOf('  const LOOP_WORDS = '), pt) + '; return barePrompt')({ lifecycle: 'once' })
  const text = barePrompt('as the character makes its hand seal, purple lightning bolts strike down on the character and crackle over its whole body', { place: { w: 0.3, h: 0.3 } })
  const said = text.split(' Static locked-off camera.')[0]
  assert.ok(!/character|hand seal|whole body/.test(said), said)
  assert.ok(said.includes('purple lightning bolts strike down on the centre and crackle over that place'))
  // under the feet: the ground line is given, nothing stands upright in the middle
  assert.ok(barePrompt('a magic circle spreads under its feet', { place: { w: 0.3, h: 0.3 }, ground: 0.65 }).includes('the ground line is about 65 percent of the way down the frame'))
  // words alone still got an upright circle in mid-frame: the clip shows a flat grey disc at the feet and the model swaps it for the effect
  assert.ok(runtime.includes('context.ellipse(left + (box.x + box.w / 2) * scale, top + (box.y + box.h) * scale,'))
  const gf = runtime.indexOf('  const groundPrompt = '), gt = runtime.indexOf('  /** 一张静止的图：图原样留着不动')
  const groundPrompt = new Function(runtime.slice(gf, gt) + '; return groundPrompt')()
  const gtext = groundPrompt('as the character makes its hand seal, a golden magic circle spreads out under its feet and pillars of light rise from it')
  assert.ok(gtext.includes('the flat grey disc lying on the floor') && gtext.includes('a golden magic circle lights up on the ground and pillars of light rise from it') && gtext.includes('exactly as wide as the disc'))
  assert.ok(!/hand seal|character makes/.test(gtext.split('retention_analysis')[0].split('summary:')[1]))
  // 2026-11-29 用户：法阵太大、和人物不匹配 —— the size is not left to the model: the character fills more of the stage and the ground part is measured and shrunk back to 1.4x the character
  assert.ok(runtime.includes('* room * (flat && bare && ground && !keepLook ? 1.5 : 1), 0.14, 0.9)'))
  assert.ok(runtime.includes('const GROUND_WIDER = 1.4') && runtime.includes('const fitted = fitGround(frames, state.motion.mark)'))
  assert.ok(runtime.includes('if (at.wide <= want * 1.1) return frames'))
  // 2026-11-29 用户：光柱顶上被切了一刀 —— the shrunk frame's own edges fade out, so a pillar the model ran into the top ends in a fade
  assert.ok(runtime.includes('fade(0, 0, 0, topBand, -2, -2, W + 4, topBand + 2)'))
  // 2026-11-29 用户（v46 对比 V36）：扩散范围太多、缺少了扫光 —— loop particles hug the edge; a sweep asked for in a loop is the software sweep, the one the model drew: the loop stretch must hold one whole pass of it (he rejected the software sweep the same day)
  assert.ok(runtime.includes('inside a narrow band around it; none of them drift far away or scatter across the frame.'))
  // 2026-11-29 用户（v50）：扩散的粒子星星还会停一下，V36 好很多 —— the stars keep one even pace all the way and do not follow the sweep
  assert.ok(runtime.includes('they never burst out, never pause, never thin out and never disappear.') && runtime.includes('The streak changes nothing else'))
  assert.ok(!runtime.includes('loopSweepLayer') && runtime.includes('if (start > sweep.from - 1 || start + length - fade < sweep.to + 1) return false'))
  assert.ok(runtime.includes('if (sweep) search(true)') && runtime.includes('const loop = steadyLoop(frames, innerLayer && innerBlend === '))
})

test('a cut-out transparent video is read by its alpha: the frames get a key colour the character does not have', () => {
  // 2026-11-28 用户：WEBM 抠好的视频呢？
  assert.ok(runtime.includes('if (clear >= edge * 0.9) {'))
  assert.ok(runtime.includes("context.globalCompositeOperation = 'destination-over'"))
  assert.ok(runtime.includes('const key = keys[near.indexOf(Math.min(...near))]'))
})
