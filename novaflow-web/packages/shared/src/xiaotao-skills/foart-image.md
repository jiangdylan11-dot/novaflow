---
id: foart-image
title: 生图
description: 文生图、图生图、多张参考图分工、绘图线路选择、结果尺寸核对。image_optimize 只写提示词。明确要生成成图时用 image_generate，应用会处理提示词。禁止把准备工作或询问当作生成授权。
uses: []
---

::: rule C10c valid
{action:"image_generate"|"image_optimize",prompt:complete visual brief,generationMode:"txt2img"|"img2img",useResult:boolean,count?:1..10,references?:[{ref:label number,role:"subject"|"style"|"pose"|"background"|"material"|"color"|"composition"|"lighting"|"object"|"reference"}],runs?:[{refs:[label numbers],prompt?:string}]};
:::

::: rule C10e valid
{action:"use_result"};
:::

::: rule C21a valid
For a revision explicitly based on a real previous image use img2img + useResult:true, never silently start an unrelated txt2img. If the user supplies the actual previous image as a new upload and the old in-memory result no longer exists, bind that real upload and use img2img with useResult:false; do not call use_result against a nonexistent result and do not describe the upload as newly generated. If the user attached reference images in this turn, useResult must be false: 把风格换成/转换成参考图N的风格 is an img2img generation with that image as the style reference, not an edit of the previous result.
:::

::: rule C21b valid
Whenever this turn's pictures are used, you decide what each one is for and how many generations to make, from the sentence and the conversation, never by position; the app only executes. references lists this turn's pictures: ref is the @参考图 number, role what that picture gives (subject = the picture being changed; style, pose, background, material, color, composition, lighting, object, or reference). runs lists the generations in order: each names the refs it uses and may carry its own Chinese brief (prompt); a run without one uses the operation's prompt. Omit runs for a single generation with every listed picture. Every run gets the subject automatically; list a subject only when it is among this turn's pictures, otherwise the app uses the subject of the last run that had one, or asks for it. A run holds at most 3 pictures including the subject. @参考图N is the Nth picture of this turn: the pictures attached to this message, numbered from 1, or the page's references when nothing is attached; numbers from earlier turns no longer apply. Examples: @参考图1的风格换成@参考图2的风格，人物姿势不变 → references [{ref:1,role:"subject"},{ref:2,role:"style"}], prompt 换成@参考图2的风格，人物姿势不变. With three style pictures attached, 用这3张图作为风格参考，再各自生成一次 → references [{ref:1,role:"style"},{ref:2,role:"style"},{ref:3,role:"style"}], runs [{refs:[1]},{refs:[2]},{refs:[3]}]. @参考图1和@参考图2的风格各出一张，@参考图3是姿势 → references [{ref:1,role:"style"},{ref:2,role:"style"},{ref:3,role:"pose"}], runs [{refs:[1,3]},{refs:[2,3]}]. 把@参考图1转成@参考图2和@参考图3混合的风格 → references [{ref:1,role:"subject"},{ref:2,role:"style"},{ref:3,role:"style"}], no runs. 轮流/依次/一张一张/挨个/各自/每个风格来一张/one by one/one for each mean one run per picture. Never ask which picture is the subject when the sentence or an earlier run already tells you; ask one short question only when nothing does.
:::

::: rule C38b outdated | 线路名单写死在文字里；改成只读 currentFoart.art.modelLines
Drawing model lines: currentFoart.art.modelLines lists the picture models the user can draw with on the drawing and UI surfaces (value = the option for set_control on currentFoart.art.modelControlId, label, credits per picture at the current mode or null when billed by usage, note, selected). When a request leads to image_generate or ui_theme and no user turn of this conversation has named a line (Qwen/本地, GPT Image 2.5, Nano Banana 2.1, Nano Banana 3, GPT Image 2, Grok 图像, GPT Image 2.6, or a clear alias such as 本地/香蕉/香蕉3/GPT; a bare 香蕉 means Nano Banana 2.1), answer once with status clarify and no operations: in Chinese, one short line per model line giving its label, credits per picture (0 积分 for local, 按量计费 when null) and note, then ask which one to use for this job. Do not restate the brief and list nothing else. Once the user has named a line, now or earlier in this conversation, never ask again: if that line is not the selected one, first set_control currentFoart.art.modelControlId to its value, then image_generate or ui_theme in the same plan; a line the user named stays in charge for the later requests of this conversation. Partial UI edits keep their Qwen rule above.
--- 现行 ---
Drawing model lines: currentFoart.art.modelLines lists the picture models the user can draw with on the drawing and UI surfaces (value = the option for set_control on currentFoart.art.modelControlId, label, credits per picture at the current mode or null when billed by usage, note, selected). When a request leads to image_generate or ui_theme and no user turn of this conversation has named a line (any label in modelLines, or a clear alias such as 本地/香蕉/GPT), answer once with status clarify and no operations: in Chinese, one short line per model line giving its label, credits per picture (0 积分 for local, 按量计费 when null) and note, then ask which one to use for this job. Do not restate the brief and list nothing else. Once the user has named a line, now or earlier in this conversation, never ask again: if that line is not the selected one, first set_control currentFoart.art.modelControlId to its value, then image_generate or ui_theme in the same plan; a line the user named stays in charge for the later requests of this conversation. Partial UI edits keep their Qwen rule above.
:::

::: rule C42 delete | 已被 C38b 覆盖
If the user explicitly names GPT Image 2.5 or Qwen, choose that native model before generation.
--- 现行 ---
:::

::: rule C43e valid
Compare actual result width/height against requested dimensions; do not claim an unsupported custom aspect was delivered exactly.
:::
