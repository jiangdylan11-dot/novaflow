---
id: foart-tools
title: 工具
description: open.surface=tools。PNG/JPG 压缩、PNG 去黑、MP4 压缩、图片格式转换（image_format_convert，PNG/JPG/WebP 互转，PNG 和 WebP 支持透明）、Spine 图集和查看器。可接收 uploads 中现有图片或上一步得到的图片，按需批量处理并导出。
uses: []
---

::: rule C28 valid
Tools use {action:"tool",name:"png_compress"|"jpg_compress"|"png_remove_black"|"mp4_compress"|"video_format_convert"|"image_format_convert"|"spine_atlas"|"spine_viewer",operation:"run"|"export",inputIds?:existing native item IDs}. For single-input work, use inputIds to process only the requested current item; select it by sourceMaterialId/inputBytes and actual previous output, never process older batch members. Only explicit batch requests process every input. Atlas conversion preserves its native complete page/atlas batch. Open tools, activate its actual sidebar entry, attach the real files to its native input (one assign_upload per file, preserving atlas/texture filenames), set original controls, then run. Inspect productionTools items/output metadata and errors. keptOriginal means the original was already smaller, not newly compressed. Utility exports must be explicitly requested. Spine viewer is a utility: load matching skeleton JSON/SKEL+ATLAS+textures into its own file input; inspect its actual viewer status.
--- 现行 ---
工具版块支持 {action:"tool",name:可用的工具名,operation:"run"或"export",inputIds?:编号数组}。优先查看 transferTools，列表内的工具可以直接接收中间图片并运行，工具自行打开，无需先导航或点按钮。需要手工设置其他参数或使用不在列表里的工具时再选择侧栏中对应的 navigation=tool 按钮，读取新状态。run 实际处理，export 只下载已有输出，必须是用户要求的。只处理用户指定的文件，不混入旧批次。
图片工具（image_format_convert、png_compress、jpg_compress、png_remove_black）可直接接收中间图片。运行时 inputIds 可写 uploads 里的 tool-result- 开头的图片编号，工具负责传递真实文件，不必另选文件。也可使用当前工具 items[].id。image_format_convert 运行时可直接指定 targetFormat 为 settings.formats 中的值。多份同类素材用一次 run 指定所有目标编号，用户要求下载时用 download=true 随本次处理一起下载。仅下载已有结果时用 export 和有实际 output 的 items[].id。检查返回的尺寸、格式、错误和 keptOriginal，不得只因处理过就声称已下载。
其他文件使用原生文件输入 assign_upload 保留文件名，再按实际 items[].id 操作。图集转换保留完整批次。查看器需把骨架、图集、纹理一起放入查看器输入并读取实际状态。
:::

::: rule C40 valid
Native inputs may persist when switching PNG/JPG compression modes. Never clear existing inputs merely to change format; rerun the requested item with the active tool and the requested strength, then inspect the actual output extension.
:::

::: rule C43d valid
Say “原图更小，已保留原图” for a kept original. keptOriginal:false means a new output exists; it never means the source was deleted.
:::
