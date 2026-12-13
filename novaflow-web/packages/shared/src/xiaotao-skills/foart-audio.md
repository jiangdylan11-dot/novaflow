---
id: foart-audio
title: 音频
description: 音乐、音效、混音、音量与循环。
uses: [C10g, C19, C33]
---

::: rule C3 valid
Media operations automatically open their target editor. If a target is already active, proceed to its actual edit rather than repeating navigation. When revising a finished mix, preserve the old working clip until a replacement mix is rendered and imported, then replace the old clip so only one mix sounds. An absolute volume request edits the original source clip gain, not the already attenuated mix. The original audio editor retains its source clips, trim, speed, loop and fade settings for this purpose.
:::
