# Foart 本地 H3 动画模型

视频生成侧栏的「模型方式」决定模型系列，生成模式决定使用 FL2VA 还是 Ref2VA。新用户和从单选版升级的用户默认使用「H3 · 原版」。升级保留画幅、尺寸、时长和帧率。手动选择 10Eros 后重新打开仍使用该版本。切换模型不会清空提示词和素材。用户手动指定的步数优先。

| 侧栏选项 | 模式 | 默认步数 | 加速与采样 |
| --- | --- | --- | --- |
| H3 · 原版 | 文生、图生、首尾帧 | 6 | FL2VA 全层 INT8，Turbo 强度 2，低显存，Euler / Beta，视频和音频偏移 34 和 3 |
| H3 · 原版 | 多参 | 4 | Ref2VA 全层 INT8，专用 Turbo 强度 1，res_multistep / simple |
| H3 · 10Eros | 文生、图生、首尾帧 | 8 | Hybrid HQ 已融合加速，res_multistep / simple |
| H3 · 10Eros | 多参 | 8 | Ref2VA Orthfix 已融合加速，res_multistep / simple |

两种原版分别记录常规和多参步数，10Eros 共用一项步数。内部 Turbo 由工作流加载，不能再从用户 LoRA 列表叠加。以上默认启用 SageAttention。

## 算力节点配置

下表路径相对于 Foart 的 models 目录。保留现有 10Eros 权重、H3 文本编码器、音视频 VAE 和参考处理节点。原版文件分别来自 [Comfy-Org H3](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main) 和 [Larryvrh Turbo](https://huggingface.co/larryvrh/MiniMax-H3-Turbo-Lora/tree/main)。

| 文件 | SHA-256 |
| --- | --- |
| `diffusion_models/minimax_h3_fl2va_int8_convrot.safetensors` | `7ad4c73e6e378b822ffd1629f27f632d3787d95f5e468e3af958f98c58df96a5` |
| `loras/minimax_h3_turbo_4step.safetensors` | `c468c61ebf715699b5a710fed016654e4a244195ce2e1c4f9f84dc63f82da905` |
| `diffusion_models/minimax_h3_ref2va_int8_convrot.safetensors` | `9eef934046a0671bc8a5daf87100705e1478419c574cfde70c50fbe6885f76a9` |
| `loras/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors` | `5b9ab5ade15d0775676d01a907268a69a1468dc6033b3b0d3ded5502f3ebb84c` |

常规原版使用支持 low_vram 的 MiniMaxH3TurboLoRA 和 MiniMaxH3SigmaShift。如果没有安装 [Turbo 节点](https://github.com/Larryvrh/ComfyUI-MiniMax-H3-Turbo)，可将同目录下的 nodes/novaflow_h3_turbo 复制到 ComfyUI/custom_nodes 并重启算力引擎。此兼容节点仅用于表中的全层 FL2VA 和对应的 259 组补丁。两个实现注册相同节点名，只需安装一个。多参原版使用 ComfyUI 的 LoraLoaderModelOnly。

## 请求与验证

网页请求用 profile 区分 h3_original 和 beta5_int8（10Eros 兼容 ID）。明确选择原版时，算力节点检查当前模式的底模和加速文件，缺失时提示补齐或改选。旧版请求如果没有 profile 或 h3Variant，仍按原有自动检测处理。已退役的 beta6 不会自动替换。

运行 npm run sync:runtime 后执行 node --test novaflow-web/tests/e2e/h3-original-speed.test.mjs，验证网页提交、选择持久化、工作流、缺失依赖与 LoRA 链。实机比较时固定图片、提示词、种子、分辨率和帧数，分开记录加载及采样时间。
