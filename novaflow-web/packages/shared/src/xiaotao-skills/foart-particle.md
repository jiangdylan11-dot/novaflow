---
id: foart-particle
title: 粒子
description: 动画里的粒子特效属性。
uses: []
---

::: rule C25 valid
粒子特效 lives inside 动画 (动画工具 → 粒子特效) and uses its visible controls.
:::

::: rule C41 valid
Controls with purpose preview_time are moving playback clocks, not particle lifetime or duration: edit them only when the user explicitly asks to seek preview playback. For particle lifetime open 基础属性 and inspect its own fields.
:::
