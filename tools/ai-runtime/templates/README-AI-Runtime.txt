Foart AI Runtime

这是 Foart 唯一需要安装的 AI 运行环境（ComfyUI 0.37，端口 8188）。
生图、美工（扩图 / 局部编辑 / 智能补图 / 角度调整 / 万物迁移 / 拆图 / 抠图 / 放大 / 去除物体）
和视频（AI 序列动画 / AI 特效，MiniMax H3）都在这一个环境里运行，不再需要单独的 H3 视频环境。

安装：
1. 先退出 Foart。
2. 双击 setup.exe。
3. 模型库路径保持默认，或自选（这是唯一可选的位置）。
4. 点击安装。

默认位置：
- 运行环境：C:\ProgramData\Foart\AI-Runtime（固定）
- 模型库路径：E:\Foart（没有 E 盘时为 D:\Foart，都没有时为 C:\ProgramData\Foart）

安装包已经自带：
- Python 3.12 + PyTorch 2.10（CUDA 13）+ ComfyUI 0.37；
- 所有需要的插件（custom_nodes），安装时自动放进运行环境，
  包括 Qwen-Image-2.1 用的 GGUF 加载器、抠图、拆图、放大、H3 视频插件等；
- H3 原版常规视频的 MiniMaxH3TurboLoRA 低显存节点，以及 SageAttention、Triton；
- 本地小桃的 GPU 运行组件（engine\llama\ollama-v0.40.13-cuda12），来自 Ollama v0.40.13 官方发行包，
  其中 NVIDIA CUDA 库和 Microsoft VC 运行库分别受各自许可约束。没有 NVIDIA 显卡的电脑自动用 CPU。

模型不在安装包里，需要另外放入模型库路径下的 models 文件夹。
使用 H3 原版时，请将 Foart 算力助手更新到 2.0.617 或后续兼容版本，并按所用模式配齐底模和加速文件。
本包已带 Turbo 节点，已有其他实现的机器请避免重复加载同名节点。
需要哪些文件、放在哪个子目录、各自用于什么功能，见同目录的 MODELS.txt。
Qwen-Image-2.1 的三个文件是必需的：扩图、局部编辑、智能补图、角度调整、绘图都只用 2.1，
缺少时这些功能会直接提示"缺少 Qwen-Image-2.1 所需的模型"。
提示词助手（本地反推 / 优化提示词）只需要 NF4 缓存文件夹
prompt_assistant\cache\Huihui-Qwen3-VL-8B-Instruct-Abliterated-novaflow-bnb-nf4-v1\（约 6.4 GB）；
原始模型文件夹 prompt_assistant\Huihui-Qwen3-VL-8B-Instruct-Abliterated\（约 17.5 GB）是可选的，
只在没有缓存、或升级 Python 运行环境后要重建缓存时才需要。
text_encoders\qwen_2.5_vl_7b_fp8_scaled.safetensors 已不再使用，可以删掉。

升级已有的 Runtime：
- 先退出 Foart。setup.exe 会把旧的 engine 挪到 engine.previous，再装新的；
  想退回旧版时，删掉 engine，把 engine.previous 改名为 engine 即可。
- 模型库里已有的模型不会被删除。以前装在 C:\ProgramData\NovaFlow 的运行环境会自动搬到新位置，请先退出 Foart。
- 插件随运行环境一起更新，模型库里旧的 custom_nodes 文件夹不再使用。

以前装过单独的 H3 视频环境（C:\ProgramData\NovaFlow\AI-Runtime-H3）的，装完新版 Foart 助手后
可以删除那个文件夹；它和这个环境共用同一批模型，删了不会丢模型。

安装后由 Foart 自动启动和管理 Runtime，不需要手动启动。
