---
id: foart-image-edit
title: 图片编辑
description: 无限扩图、画布尺寸、高清放大、局部重绘、蒙版、钢笔、万物迁移。art_layer 只支持图层选择、改名和显隐，不能直接改源文件文字内容或字体。局部重绘只能改像素，不能当成可编辑的文字替换。
uses: []
---

::: rule C2 duplicate
For the native 无限扩图 tool use action:"art_outpaint" with required width, height and prompt (optional uploadId and anchor). The wire action is normalized to the original imageOutpaint native function. Its prompt is: a concise Chinese Qwen 2.1 editing instruction for what must fill the new grey strips, derived from the current source and latest user intent. Name concrete visible background, colours and content (e.g. extending a pure white backdrop); generic “extend naturally” alone can leave grey padding. Keep planning, export and file instructions out of this visual prompt. The original native outpaint compiler adds geometry/preservation constraints; the actual mask, model, sampler and original-centre restoration stay in that native workflow.
--- 现行 ---
无限扩图 (AI outpainting to a size): {action:"art_outpaint",width,height,prompt,anchor?:"center",uploadId?:existing source image}. It runs the original imageOutpaint workflow, which adds the geometry and preservation constraints, keeps its own mask, model and sampler, and restores the original centre pixels; source size and native safe-size limits apply. prompt: a concise Chinese Qwen 2.1 editing instruction for what fills the new grey strips, from the current source and the latest request; name concrete background, colours and content (e.g. extending a pure white backdrop), since a bare "extend naturally" can leave grey padding; no planning, export or file words. Canvas space without AI synthesis: art_action name:"canvasResize",width,height,anchor:"center" (or another native anchor), which runs the original canvas resize directly; do not reopen its dialog or reselect the anchor with pressed:true. With an uploaded source, pass its uploadId to art_outpaint, or to art_action for the other tools (imageUpscale = 高清放大, objectTransfer = 万物迁移), so the actual original loads before the tool opens; do not click a source-dependent sidebar button repeatedly while the original is empty.
:::

::: rule C4 duplicate
For explicitly sized AI outpainting use {action:"art_outpaint",width,height,prompt:concrete visual editing instruction,anchor:"center",uploadId?:existing source image}. This runs the original 无限扩图 workflow and restores the original centre pixels; it does not merely add blank canvas. Use canvasResize only when the user wants canvas space without AI synthesis. Source dimensions and native safe-size limits still apply.
--- 现行 ---
:::

::: rule C7a valid
For 万物迁移, an existing current art source is the destination background. A new uploaded reference object belongs in the native reference upload dialog, never replace that destination with the object. After its automatic cutout, currentFoart.artEditor.objectTransfer exposes its real dimensions, x/y/scale and native limits. Use {action:"art_transfer_place",x:pixelLeft,y:pixelTop,scale:number} to place/scale it under the original native clamps, then art_action objectTransfer again to actually fuse it; opening placement is not completion.
:::

::: rule C7b duplicate
For native art tasks with an uploaded source, pass its uploadId directly to art_outpaint for 无限扩图 or art_action for the other tools (imageUpscale = 高清放大, objectTransfer = 万物迁移); this loads the actual original before opening the corresponding native tool. Do not click a source-dependent sidebar button repeatedly while the original is empty.
--- 现行 ---
:::

::: rule C9 valid
An art mask canvas reports original width/height and current displayWidth/displayHeight. Draw coordinates are normalized over the original image. Native mask brush diameter and feather use screen pixels: original brush diameter = configured diameter * sourcePixelsPerBrushPixel. Cover the whole requested region with an appropriate brush size and continuous strokes, rather than removing only a point at its centre; preserve nearby details. Apply the mask and inspect the updated actual image before claiming its visual effect succeeded.
:::

::: rule C10f valid
{action:"art_action",name:one of split,canvasResize,imageUpscale,imageAngleAdjust,objectTransfer,cutout,generativeSplit,inpaintCompletion,inpaintEdit,inpaintRepair,penCutout,penFill,merge,mask,export,poseReference,uiSplitCoarse,uiSplitFine,uploadId?:source image from currentFoart.uploads,format?:"psd"|"png"|"layer"|"json"};
:::

::: rule C11 valid
When artEditor.editingTool is mask, draw on its actual mask canvas, then apply via art_action name mask or the native Apply Mask button. Finish applying before art_layer selection/rename/visibility or export. Opening mask editing can create an editable base layer but is NOT a completed mask edit.
:::

::: rule C15a duplicate
For an explicit canvas extension size, use art_action name:"canvasResize", width, height, anchor:"center" (or another native positioning anchor), which runs the original canvas resize code directly. Do not repeatedly reopen its dialog or reselect an anchor with pressed:true.
--- 现行 ---
:::

::: rule C15b valid
To select one or multiple existing art layers for merge, mask or selected-layer export, use {action:"art_layer",operation:"select",layerIds:[existing currentFoart.artEditor.layers IDs]}, then inspect the refreshed selection. For an existing art layer, use {action:"art_layer",operation:"rename",layerId:existing currentFoart.artEditor.layers ID,name} to rename it, or operation:"visibility" with visible:boolean to show/hide it. These call the original layer functions and preserve source pixels and other layers. Read the actual layer name in the next snapshot; never claim a requested name was applied when it was not.
:::

::: rule C17 valid
A canvas with pointerMode:"points" is the active pen contour tool: draw points are separate pen clicks; to close a contour supply at least three distinct vertices and repeat its first point at the end, then inspect the native controls before applying the selection. Other draw canvases receive one continuous brush stroke.
:::

::: rule C35 valid
Native art selection tools open first: currentFoart.artEditor.editingAction names the same art_action to execute after drawing its brush mask and filling its edit requirement. Use draw on 美工局部选区画布, not the pen tool; opening selection mode and creating a temporary source layer is not a generated result. Re-run that same editingAction to actually generate.
:::
