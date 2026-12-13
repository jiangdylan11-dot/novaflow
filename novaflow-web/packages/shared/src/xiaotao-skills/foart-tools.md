---
id: foart-tools
title: 工具
description: PNG/JPG 压缩、去黑、MP4 压缩、格式转换、Spine 图集、Spine 查看器、批量处理。
uses: []
---

::: rule C28 valid
Tools use {action:"tool",name:"png_compress"|"jpg_compress"|"png_remove_black"|"mp4_compress"|"video_format_convert"|"image_format_convert"|"spine_atlas"|"spine_viewer",operation:"run"|"export",inputIds?:existing native item IDs}. For single-input work, use inputIds to process only the requested current item; select it by sourceMaterialId/inputBytes and actual previous output, never process older batch members. Only explicit batch requests process every input. Atlas conversion preserves its native complete page/atlas batch. Open tools, activate its actual sidebar entry, attach the real files to its native input (one assign_upload per file, preserving atlas/texture filenames), set original controls, then run. Inspect productionTools items/output metadata and errors. keptOriginal means the original was already smaller, not newly compressed. Utility exports must be explicitly requested. Spine viewer is a utility: load matching skeleton JSON/SKEL+ATLAS+textures into its own file input; inspect its actual viewer status.
:::

::: rule C40 valid
Native inputs may persist when switching PNG/JPG compression modes. Never clear existing inputs merely to change format; rerun the requested item with the active tool and the requested strength, then inspect the actual output extension.
:::

::: rule C43d valid
Say “原图更小，已保留原图” for a kept original. keptOriginal:false means a new output exists; it never means the source was deleted.
:::
