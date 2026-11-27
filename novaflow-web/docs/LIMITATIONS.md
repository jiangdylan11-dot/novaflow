# 已知限制

写在前面：这份清单列的是**没做、做了一半、或者做了但没在真环境验证过**的东西。
不在这份清单里的，就是已验证可用的。

---

## 生产环境没有动过

**数据库迁移没有执行。Edge Function 没有部署。Web 站点没有上线。**

构建机上没有 service-role key、没有数据库密码、没有登录过的 Supabase CLI、
没有任何托管商账号。而且规则本身就要求不得自动对生产库做迁移。

迁移 SQL 在**真 PostgreSQL**（PGlite，跑的是同一批既有生产迁移）上验证过：
能应用、可重复应用、纯增量、可回滚。但你的生产库现在仍然是原样。
执行步骤见 [DEPLOY.md](DEPLOY.md)。

同理，**没有用真实生产账号登录过**。登录走的是现有后端，代码一行没改，
令牌格式逐字节兼容，但「真账号真登录」这一步需要你来做。

---

## Web UI 的功能范围

Web 版复刻了 NovaFlow 的外壳：同样的深色配色、同样的 56px 顶栏 + 80px 主轨 +
242px 面板布局、同样的四个分区（特效 / 动画 / 美工 / 工具）、同样的
仓库 / 导出 快捷入口、同样的 `#1ea672` 主色。所有设计令牌是从稳定版
`novaflow-brand-runtime.js`（HEAD `f5b31cf`）里**读出来的**，不是照着截图配的，
集中放在 `web/src/theme.ts`。

但**功能只接了走 GPU 的那几条**：绘图、图生图、AI序列。

没接的入口在界面上**是可见但禁用的**，鼠标悬停会说明原因：

| 入口 | 状态 | 原因 |
| --- | --- | --- |
| 粒子特效 | 禁用 | 本地编辑器功能，不依赖远程 GPU |
| AI特效 | 禁用 | 需要 AI特效 工作流，本次未接 |
| 骨骼动画 | 禁用 | 本地编辑器功能（自动蒙皮 / 骨骼编辑器 / 权重编辑器） |
| UI | 禁用 | 本次未接 |
| 实用工具 | 禁用 | 本地编辑器功能 |
| 仓库 | 当前完整渲染版已接入 | 点击打开本地仓库面板；Chrome / Edge 可选择文件夹并授权保存，生成图片和视频自动入库。此表其余行描述早期独立 Web 界面。 |

为什么这么划：稳定版渲染层是 58 MB、96 个运行时补丁模块的 Electron 产物，
大量逻辑绑在 Electron IPC、本机文件系统和本机 ComfyUI 上。逐字节搬到浏览器
既不现实，也会把一堆没有 Web 对应物的路径拖进来。Web 产品线的意义是
「用远程 GPU 跑生成」，所以先把生成这条线做完整，本地编辑能力留在 Desktop。

禁用而不是隐藏，是为了让缺口是**明说的**，而不是看起来像不存在。

---

## 工作流只验证了一条

| task_type | 状态 |
| --- | --- |
| `qwen_t2i` | ✅ 在真 ComfyUI 上端到端跑通，多次 |
| `qwen2511_edit` | ⚠️ 图是合法 ComfyUI API 格式、绑定全部可解析，但**没跑过真实生成** |
| `h3_i2v` | ⚠️ 图按 8189 运行时 `/object_info` 的真实节点签名构造，结构照搬稳定版 H3 管线，但**没跑过真实生成** |

H3 那条没跑，是因为一次视频生成要占用这台机器的 GPU 很久，而端到端链路
（调度 / 传输 / Range / 结算 / 清理）已经由图像任务完整证明了——视频只是换一张图。
第一次真跑 H3 时，如果你的 H3 装机与参考 rig 不同（LoRA、加速节点、
`CLIPLoader` 的 `type`），可能需要微调 `worker/workflows/h3_i2v.json`。

---

## 网络

**只实现了 direct。** Worker 的网关端口必须让浏览器能访问到：
同局域网填内网 IP，有公网 IP 就做端口转发。

没有公网 IP 的机器，目前要自己套隧道（cloudflared / frp / tailscale），
把隧道 URL 填进 `NOVAFLOW_PUBLIC_ENDPOINT`。

数据模型已经是传输无关的：`gpu_workers.transport` 有 `direct` / `tunnel` 两种取值，
`endpoint_url` 只是普通字符串，任务系统、文件系统、Worker 身份都不绑定固定 IP。
所以加内建隧道是加一个实现，不是改架构。但**这个实现本次没写**。

---

## Worker 网关是明文 HTTP

浏览器到 Worker 之间没有 TLS。凭证本身是 HMAC 签名的、短期的、单任务单操作的，
但传输内容（参考图、生成结果）在链路上是明文。

局域网或可信网络里可以接受。放到公网建议在 Worker 前面套一层带 TLS 的反向代理
或隧道（隧道方案通常自带 TLS）。

另外：从 HTTPS 页面 fetch 明文 HTTP 的 Worker 会被浏览器的混合内容策略拦下。
所以 Web 站点上了 HTTPS 之后，Worker 端也必须有 TLS——这是上公网前必须解决的一项。

---

## 模型管理

**做了**：清单、检测、能力上报、按 ready 调度、大小校验、缺失/损坏区分。

**没做**：自动下载。清单里 `download.mode` 是 `import_or_configured_url`，
因为这些权重是按用户授权的，本项目不适合代为分发。Worker 的做法是指向一个
已有的 ComfyUI models 目录。

**没有 pin 哈希**：`required_files[].sha256` 全是 `null`，所以只校验存在性和大小。
报告里会如实写成 `size_only_no_hash_pinned`，不会假装校验过。
要开启哈希校验，把真实 sha256 填进清单即可，代码路径已经在了。

---

## Web 端没有授权门槛

桌面版用授权文件锁 仓库 和 导出，而授权文件是**绑定机器码**的。
浏览器没有机器码，也就没有东西可绑、没有文件可签发——照搬过来只会得到一个
永远填不成功的表单。所以 Web 端一律报「已授权」，仓库和导出直接可用。

这不是绕过桌面版的授权：Web 上真正花钱的是**生成**，每一次生成都带着会话令牌，
由控制面校验并扣积分。导出和仓库动的是用户自己浏览器里的画板，不该拿机器授权挡。

登录仍然存在，但它管的是积分和提示词服务次数，入口在
**动画 → AI序列动画 → 模式选择 → NovaFlow 账号**（桌面版原本就在那儿），
打的是现有的 `novaflow-backend`。

---

## 桌面专属的控件：藏了，不是删了

Web 版顶栏隐藏了两处只有 Electron 才讲得通的东西：

- **最小化 / 最大化 / 关闭** —— 浏览器标签页自己就在上面有这三个，
  而且其中两个在页面里根本做不到。
- **释放内存** —— 桌面版释放的是本机 ComfyUI 的显存。Web 上显存在**别人的机器**上，
  用户既没理由也没办法去卸载它。按下去只能清掉本标签页的缓存，却让人以为动了显卡。

底下的方法都还在，也都如实回答（`runtimeFreeMemory` 返回 `freed: false` 并说明
显存在算力节点上），因为渲染器还会从快捷键或状态刷新里调它们。
判据是：**做不到的事就不要摆一个按钮说能做**。

---

## PNG 压缩：无损这一半在浏览器里做

工具 → PNG 压缩 的 **Spine 图集** 页签走的是无损重编码：自己解 PNG（inflate +
反过滤），重新选行过滤器再压一遍 deflate，存的每一个 RGBA 字节原样带出来，
再解一遍逐字节校验。这条和桌面版 `compressSpineAtlasSafe`（sharp，
`palette: false`）是同一件事，所以 Web 上这个按钮是可用的。

**不能走 canvas**：canvas 进的时候预乘、出的时候反预乘，半透明像素会差一档，
全透明像素的 RGB 直接归零——而 Spine 图集恰恰是这两处都有内容的文件（PMA 页面在
低 alpha 下带色，每个区域四周的透明边带着运行时要往外扩的边缘色）。普通 PNG 页签
的浏览器兜底至今还是 canvas 重编码，那条路对普通图能用，对图集不能用。

**量化那一半**见下一节「PNG 强压缩 / Spine 图集增强」：现在也在浏览器里做了。

滑杆在 Web 上是「花多少力气」而不是 zlib 等级：Compression Streams 不暴露等级，
所以强度高只是多试几种行过滤策略再取最小的那份，出来的像素完全一样。

---

## SPINE 图集转换：WebP 在浏览器里编码，PMA 页面有损 + exact

工具 → SPINE 图集转换 在 Web 上由 `novaflow-web-capabilities.js` 回答
`convertSpineAtlasWebp`：PNG 用上面那条自己的解码器读（不过 canvas），
WebP 用 `renderer/vendor/webp/` 里编译成 WebAssembly 的 libwebp
（@jsquash/webp 1.5.0，桌面版无损路径用的就是同一个编码器）在 Worker 里编码，
再解回来核对；JPG 没有透明要保护，走 canvas。atlas 的改名、`pma:` 标记、
Spine 3.x 页面不写 `pma:` 这些规则和桌面版 `main/spine-atlas-webp-converter.js`
逐行一致，`tests/e2e/web-spine-atlas-webp.test.mjs` 用真实的 wasm 编码器验收。

**PMA 页面按 Q80 有损、开 `exact` 写出。** 预乘混合下全透明像素的 RGB 会直接
加到画面上，而 libwebp 有损编码默认会把邻近颜色涂进透明区（木乃伊图集实测最高
194 级）——这就是预乘项目里那圈白色杂边，Spine 自己直出的有损 WebP 也带着它。
`exact` 让透明区保持纯黑，剩下的只有 VP8 振铃：Q80 最高 24 级、Q90 最高 15 级、
平均约 2 级，只落在贴着边缘的零星像素上，叠在深色底上放大 16 倍才看得出。
编码后解回来核对：alpha 按 96 级写（`alpha_quality: 80`），每个采样必须在原值 ±1 级
以内，否则改回 alpha 无损重编；透明区残留超过 48 级就沿 Q80 → 85 →
90 → 95 往上爬，爬到头仍超标就在「残留与最低那档相差 6 级以内」的档里取最便宜的一档输出并在警告里说明
（2026-11-27 前是死取残留最低的一档：发光图每档峰值几乎一样，灵猴 icon_blue_x3 为 58 / 59 / 55，
结果白付 Q95 的体积，2.38 MB 对 Q80 的 1.37 MB；查看器里两者只在边缘外差 1–2 级）。
**PMA 页面永远不会回退无损**（用户的规则：永远不能触发无损、自动到最合理的档、
必须没有白色杂边）；atlas 标了 PMA 但 RGB 高于 alpha（其实没预乘）的页面也按有损
写出，只给警告。门槛 48 的依据：真正的白边是整块 190+，exact 有损剩下的是贴边的
单像素和一像素宽的接缝——木乃伊 Q80 峰值 24，金鏟鏟 37（Q100 仍有 29，峰值几乎
不随档位走），放大 6 倍也看不见。
同一张 2048×1883 的图：Spine 直出 924 KB（白边）、本工具 Q80 0.91 MB（无白边）、
之前的无损 3.26 MB。面板不再提供压缩档位，网页版和启动助手都固定 Q80 起步
（`spine-atlas-webp.tool.js` 发 `preset: 'compact'`）。
2026-11-22 灵猴图集（4 页 13.6 Mpx）：alpha 占 2.56 MB 里的 1.31 MB，降到 96 级后
整组 2.33 MB，转换从约 40 秒到约 6 秒（不再触发 libwebp 的无损穷举），用户在查看器
里对比确认和 alpha 无损一样干净。同一次试过把颜色降到 Q70 / Q80 起步、把透明区
判定改成「只拦成片残留」：体积能到 1.84 MB，但亮边旁的零星白点肉眼可见，已否决——
白点数量只跟颜色质量档走，平滑 / 去块 / 分段等编码选项在同体积下都不减少它。
2026-11-27 面板加了「压缩强度」滑条（0–100，默认 80），只动 alpha、不动颜色：
强度 0 = 原来的 96 级，80 = 32 级，100 = 16 级（libwebp `alpha_quality` 80 → 72 → 70）。
低于 96 级时先在 JS 里把 alpha **向上**取整到等距档位再交给 libwebp（它原样保留），
所以 alpha 永远不低于原图、RGB 永远不会超过 alpha：黑底上画面与强度 0 完全一致，
「颜色高于 alpha」的发光像素反而比 96 级少 25–35%；代价是白底上软边最多浓一个档位
（32 级 8/255）。灵猴实测（PNG → 强度 0 / 80 / 100）：red 11.1 MB → 1.90 / 1.46 / 1.28 MB，
green 23.5 MB → 2.32 / 2.14 / 2.04 MB，blue_free 13.8 MB → 2.64 / 2.43 / 2.31 MB；
透明区白点峰值三档相同。对照：同一组 red 用 canvas 直接转 WebP（图片格式转换的做法）
质量 0.8 是 2.14 MB，且预乘项目里带白边。转换中可中止（每页、每次编码前检查，约 1–2 秒停下）。
已转好的图集可以再拖进来（atlas + WEBP / JPG）。有损 WebP 页只重建透明度块（ALPH），
颜色块（VP8）逐字节照搬：再编一次颜色会在第一次的振铃上再叠一层，白点就是这么来的。
解码后 RGB 与原文件完全相同、alpha 只升不降，不会更小就保留原文件；无损 WebP（VP8L）
等于原始像素，走 PNG 那条路；JPG 页原样保留，压缩强度不作用于 JPG。唯一的例外：颜色档位明显偏高的
WebP 页（规则修改前被顶到 Q95 的发光图）会连颜色一起按现行规则重编，且只有比「只重压透明度」的结果
再小 20% 以上才采用——已经接近 Q80 的页再压一遍只省几个点，不值得叠一层损失，仍保留颜色字节。
灵猴 icon_blue_x3（Q95，2.38 MB）：只重压透明度 2.29 MB，重编颜色 1.27 MB；同一套 blue（已是 Q80）仍只动透明度。
灵猴 blue（11-25 转出的
输出 2.22 MB）：强度 80 → 1.75 MB，100 → 1.60 MB；查看器同一帧黑底逐像素一致，任何底色都没有变亮的像素。

导出另存走 `showDirectoryPicker`：`pickDirectory` 现在按桌面版的形状回答
（顶层 `{ canceled, dir }`），`writeBinaryFile` 收到那个 `dir` 就直接写进
选中的文件夹。之前它返回 `{ ok, result }`，每个读 `dir` 的调用方都当成了取消。
导出覆盖需要能改写原文件的宿主，浏览器里没有原路径，这个按钮在 Web 上保持禁用。

---

## PNG 强压缩 / Spine 图集增强：量化在浏览器里也做了

上一节说「量化那一半没有」，现在有了。`compressPngStrong` 在 Web 上由
`novaflow-web-capabilities.js` 回答：桌面版走 sharp 的调色板 PNG（底下是
libimagequant），Web 上直接用编译成 WebAssembly 的 libimagequant
（`renderer/vendor/imagequant/`，libimagequant-wasm 0.3.0）在 Worker 里跑，
面板从压缩强度算出的 质量 / 颜色数 / 抖动 / effort 原样交给同一个库
（sharp 的 effort 1–10 对应 libimagequant 的 speed 11−effort）。量化结果由
上面那条 PNG 编码器写成索引 PNG（重新选行过滤、deflate、解回来逐字节核对）。
Spine 图集档位照抄桌面版 `compression-helpers.js`：先分类原图 alpha，读成
straight 的页面不量化、走无损（`safeFallback`），输出里全透明的调色板项一律写黑。
`tests/e2e/web-png-strong.test.mjs` 用真实 wasm 验收。

**授权提醒**：libimagequant 本体是 GPL-3.0-or-later（ImageOptim 另售商业授权），
npm 包装层是 MIT，但 wasm 里嵌的就是 GPL 的库。公开站点分发它属于 GPL 意义上的
分发，要不要换成商业授权或换库（例如 MIT 的 quantizr / 纯 JS 的 image-q）是产品决定，
`vendor/imagequant/NOTICE` 写明了来源和许可证。

---

## 骨骼动画：.skel 导入

导入工程对话框的 Skeleton 只收 .json，之后的工程构建、骨骼和网格编辑器读的也都是
Spine JSON。`spine-skel-import.js` 把 Spine 3.8 的二进制 .skel 按 spine-webgl-3.8
的 SkeletonBinary 逐字段读出来，写成 3.8 的 JSON 方言，再替换掉文件选择器里的文件：
对话框和后面的流程只看到 JSON。验收方式是用 vendored 的 3.8 运行时分别读原
.skel 和转出的 JSON，比较两份 SkeletonData 的骨骼、插槽、约束、皮肤与附件、事件、
每条动画时间线的每一帧和曲线（`tests/e2e/web-spine-skel-import.test.mjs`，
fixture 是一份真实的 3.8.99 导出）。

**只支持 3.8。** Spine 4.x 的二进制布局不同（64 位哈希、按分量拆开的时间线），
遇到会明确拒绝并提示导出 JSON，而不是读错。

---

## MP4 压缩 / 视频格式转换：ffmpeg.wasm

工具 → MP4 压缩 和 视频格式转换 在 Web 上由 `novaflow-web-capabilities.js` 回答
`compressMp4` / `convertVideoFormat`：用编译成 WebAssembly 的 FFmpeg（`renderer/vendor/ffmpeg/`，
@ffmpeg/ffmpeg 0.12.15 包装层 + @ffmpeg/core 0.12.10 单线程内核）在 Worker 里跑。
编码参数逐条照抄桌面版 `main/mp4-compressor.js` 和 `main/video-format-converter.js`
（CRF 18–34 随强度、AAC 直拷贝、VP9 / GIF 调色板、按百分比缩放到偶数尺寸），只去掉桌面版
读管道进度用的日志参数——ffmpeg.wasm 从自己的日志里报进度。「原片已经更优就保留原片」的规则
也一样。`tests/e2e/web-video-tools.test.mjs` 把网页端发给 ffmpeg 的参数和桌面模块生成的
参数逐项比对。

**32 MB 的内核不进 git**：`tools/fetch-ffmpeg-core.mjs` 从 npm 下载到
`renderer/vendor/ffmpeg/core/`（已 gitignore），`build-web-renderer.mjs` 每次构建先确认它在；
站点和启动助手安装包因此各大 32 MB。Cloudflare 单个静态文件最多 25 MiB，所以构建把内核切成两片（`ffmpeg-core.wasm.part0/1` 加 `ffmpeg-core.wasm.parts.json` 清单），页面第一次点开始时下载两片拼回去，之后走浏览器缓存；`package:site` 遇到超过 25 MiB 的文件会直接拒绝打包。

**WebM 是 VP8 + Opus，不是 VP9**：这份内核的 libvpx-vp9 一编第一帧就 `memory access out of bounds`（去掉 row-mt、单线程、realtime 都一样），VP8 正常，所以网页端 WebM 用 VP8（CRF 10，码率上限按输出尺寸 0.12 bit/像素/帧），音轨转 Opus；工具里的说明会照实写。要 VP9 请用桌面版。

**单线程**：没有 SharedArrayBuffer（站点没开跨源隔离头），x264 在浏览器里只有一个核可用，
长片子要等，工具里有百分比。导出覆盖在浏览器里做不到（没有原路径），按钮会说明请用导出另存。

**授权提醒**：@ffmpeg/core 链接了 libx264 / libvpx，是 GPL-2.0-or-later（`vendor/ffmpeg/NOTICE`）。

---

## 其它没做的

视频画板的「导出 → 视频」已接入网页编码器，本地启动助手工作台和线上网页共用这条链。
原视频转换复用工具的 ffmpeg.wasm；处理后的序列帧可编码为 MP4、WebM 或 GIF。
原视频格式转换保留源时间轴，透明序列导出 WebM 保留 alpha。MP4 不支持透明通道。
有声 WebM 使用 Vorbis 音轨，避开当前 wasm 核心转换部分 AAC 音轨到 Opus 时的崩溃。
导出结果进入本地仓库：连接文件夹时自动写盘，未连接时显示待保存，之后可连接文件夹或下载。
仓库返回保存错误时导出也报告失败，不把文件名预留或编码完成当成写盘成功。

- **速率限制**：控制面没有限流。现有 `novaflow-backend` 对 license 校验有限流
  （`check_novaflow_license_verify_rate_limit`），Web 控制面没有等价物。
- **Worker 自动更新**：规格里提到「自动更新能力」。安装包能覆盖安装，
  但没有做自动检查更新 / 静默升级。
- **Worker 代码签名**：安装包未签名，Windows SmartScreen 会提示。
- **结果内容审核**：不做任何生成内容的检查。
- **多 GPU**：一台机器多张卡时只识别第一张，且一次只跑一个任务。
- **任务优先级 / 配额**：FIFO，没有优先级，没有按用户限流。
- **Worker 端 i18n**：界面是中文的。
- **移动端**：外壳按桌面级画布设计（和 Desktop 一致）。窄屏下能用不会错位，
  但没有做手机版布局。

---

## 一个被接受的取舍

任务跑完但**结算失败**时（例如积分 RPC 临时不可用），任务仍然标记为
`completed`，用户能看到结果，而结算失败被记进日志、任务的
`credit_settled` 留在 `false`。

也就是说：这种情况下可能漏收一次费。选这个方向是因为反过来更糟——
收了钱却让用户拿不到结果是不可逆的，漏收一次可以事后对账补上。
`web_ai_tasks.credit_settled = false` 且 `status = 'completed'` 就是对账的查询条件。
