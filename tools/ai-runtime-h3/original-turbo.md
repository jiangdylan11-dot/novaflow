# Foart 原版 H3 动画配置

算力助手构建视频任务时，按当前机器的 ComfyUI 节点目录选择工作流。原版路径支持文生视频、单图和首尾帧。多参考仍用 Ref2VA。自动选择保留已有用户 LoRA、明确指定的模型和采样步数。

## 算力节点依赖

| 类型 | 算力节点需要识别的名称 |
| --- | --- |
| [Comfy-Org 底模](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/diffusion_models) | `diffusion_models/minimax_h3_fl2va_int8_convrot.safetensors` |
| [Larryvrh Turbo](https://huggingface.co/larryvrh/MiniMax-H3-Turbo-Lora/tree/main) | `loras/minimax_h3_turbo_4step.safetensors` |
| [Turbo 加载节点](https://github.com/Larryvrh/ComfyUI-MiniMax-H3-Turbo) | `MiniMaxH3TurboLoRA`，支持 `low_vram` |
| 原有运行环境 | `MiniMaxH3SigmaShift`、`NovaFlowH3SageAttention`、H3 文本编码器和音视频 VAE |

两个文件名都按模型分类根目录解析。测试用文件 SHA-256 如下。

- 底模 `7ad4c73e6e378b822ffd1629f27f632d3787d95f5e468e3af958f98c58df96a5`
- Turbo `c468c61ebf715699b5a710fed016654e4a244195ce2e1c4f9f84dc63f82da905`

依赖检查根据节点目录判断文件是否存在，不会下载或替换权重。模型清单仍要求 10Eros，保留两套现有权重。自动选择时，缺少上述原版专用文件或节点会继续使用 10Eros。任务显式选择原版时不会静默换模。

## 生成参数

在 `NovaFlowAiSequenceMiniMaxH3Workflow.buildWorkflow` 中，`h3Variant` 可明确指定 `original` 或 `eros`。省略时由算力助手决定。原版默认 6 步，前端传入的 8 步仍按 8 步执行。自动选择仅覆盖 4 至 8 步且没有用户 LoRA 的常规任务。

使用 Euler、Beta、视频和音频偏移 34 和 3、SageAttention、Turbo 低显存合并。强度 2 沿用了参考动画的设置，只针对上面列出的 Turbo 文件做了验证。不同版本 Turbo 需要重新比较动作、纹理和稳定性。

## 回归验证

运行 `node --test novaflow-web/tests/e2e/h3-original-speed.test.mjs` 检查自动选择、模型回退和节点连接。实机比较时固定输入帧、提示词、种子、像素数、帧数及音频输出，分别记录任务总耗时和采样耗时。保留原始视频，按同一时间轴核对落脚、重心、表情与配饰跟随。
