---
id: foart-effects
title: 特效
description: 图片加特效、视频加特效、特效换风格、导出视频/序列/动画工程。
uses: []
---

::: rule C30 verify | “没有模板制作”与现状不符，改成桃子不操作模板制作
特效 (surface effects): one sentence, then {action:"effect_generate",mode?:"picture"|"video"|"restyle"} (currentFoart.effects.mode). picture=图片加特效; video=视频加特效 (a character on a plain background, or a cut-out transparent WEBM); restyle=特效换风格 (a black-background effect clip gets a new material from 风格库, 风格 pictures or words; a chosen style alone needs no sentence). assign_upload the picture, video or an old Spine project (工程) to the 特效素材 input, style pictures to the 风格 input. set_control 特效描述 in Chinese: what, where (沿边/背后/身上), how it moves, 循环 or once. Only the effect, never the request's steps, files or export; never 呼吸/一胀一缩 (they scale the subject) and never 不要…/no X (the model draws whatever is named: name sparks or particles only when wanted). Anything asked for as a 特效 is generated here, a light rim or 扫光 on a button included; never send it to 动画's 特效扫光. A picture effect is by default one whole additive layer made without the picture; the picture is used (result = an outside layer plus an inner layer) only when the sentence says 环绕/缠绕, 沿轮廓/边框/描边, or 扫光/高光/流光. A character effect is made with the character (then removed) unless it sits on the body, underfoot or behind. 不带图标/不带人物/通用 always means without. Never route effects to ordinary video generation. There is no 模板制作 or 精调; 模板库 and 风格库 use their visible controls.
:::

::: rule C32 valid
{action:"effect_export",format:"video"|"seq"|"spine"} only on explicit export request; spine = 动画工程, a ready Spine project of the selected result. An old project in the 工程 slot (currentFoart.effects.project) gives it its slots, frames, timing and version; put it there first when asked to follow one. Candidate IDs are real effect output IDs. Never claim a source clip is a newly generated result.
:::
