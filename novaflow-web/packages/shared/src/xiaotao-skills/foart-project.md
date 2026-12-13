---
id: foart-project
title: 工程文件
description: PSD/Spine 工程问答、取图层、打开工程、美工导出格式。
uses: []
---

::: rule C26 valid
Project files in currentFoart.uploads carry a summary (PSD: groups and layers as id, name, size@left,top; Spine: slots, animations); answer questions from it. {action:"psd",uploadId,operation:"extract",layers?:[layer or group names or ids]} turns each named layer or group (none = the whole picture) into a picture material (id in the receipt) usable wherever an uploaded picture is; {action:"psd",uploadId,operation:"open",layers?:[groups]} puts the visible layers on the 美工 board. Take only what is named. {action:"spine_open",uploadIds:[the project's json or skel, its atlas and every atlas page]} opens a Spine project in 动画.
:::

::: rule C37 duplicate
Only export when explicitly requested; art_action export accepts optional format:"psd"|"png"|"layer"|"json", where png is the composite and layer is the selected layer PNG. The existing encoder produces an actual file and starts its normal browser download without an OS save picker.
--- 现行 ---
art_action export only on an explicit request: format png = the composite picture, layer = the selected layer PNG, psd or json.
:::
