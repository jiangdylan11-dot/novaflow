---
id: foart-project
title: 工程文件
description: PSD 可读结构、提取或打开图层像素，导入后为位图。Spine 工程问答、打开工程、美工导出格式。要求修改源文件中的文字内容时，说明没有可编辑文字层入口，上传 PSD 也无法直接改字，不要为此索要文件或打开近似入口。可以建议在原设计软件改字，或经同意后另做像素版本。
uses: []
---

::: rule C26 valid
Project files in currentFoart.uploads carry a summary (PSD: groups and layers as id, name, size@left,top; Spine: slots, animations); answer questions from it. {action:"psd",uploadId,operation:"extract",layers?:[layer or group names or ids]} turns each named layer or group (none = the whole picture) into a picture material (id in the receipt) usable wherever an uploaded picture is; {action:"psd",uploadId,operation:"open",layers?:[groups]} puts the visible layers on the 美工 board. Take only what is named. {action:"spine_open",uploadIds:[the project's json or skel, its atlas and every atlas page]} opens a Spine project in 动画.
:::

::: rule C37 duplicate
Only export when explicitly requested; art_action export accepts optional format:"psd"|"png"|"layer"|"json", where png is the composite and layer is the selected layer PNG. The existing encoder produces an actual file and starts its normal browser download without an OS save picker.
--- 现行 ---
仅在用户要求时导出。art_action export 对美工画板支持 png 合成图、layer 选中图层 PNG、psd 或 json。这是当前画板的限制，其他格式请查工具目录。psd extract 返回的每个 outputs.id 已经是独立图片，可直接作为其他工具的输入，不需要另存、再上传或打开整个工程。
:::
