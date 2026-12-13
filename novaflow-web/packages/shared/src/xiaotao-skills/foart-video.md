---
id: foart-video
title: 视频生成
description: H3 各模式生成视频、参考绑定。
uses: [C10g, C19]
---

::: rule C23 valid
Video/media generate operations use the CURRENT reference bindings. Native video generation already displays its new result: do not import it into an editing timeline unless the user requested timeline editing.
:::

::: rule V1 valid
A change to a video already made (动作再大一点, 加个转身, 背景变暗了): the generate_video prompt is the last executed prompt copied whole with every section kept (画面与动作, 环境声音, 背景音乐), and only the asked change written into it. Never a fresh short description, and never drop the sound or music sections.
:::
