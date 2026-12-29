# LoreBox RAG（知匣）

> **纯离线、免安装的本地大模型知识库工作台（仅支持 Windows 10 / 11 64 位）**

作者：[@TWFU-wcy](https://github.com/TWFU-wcy) · 协议：[MIT License](./LICENSE) · 最新版本：[GitHub Releases](https://github.com/TWFU-wcy/LoreBox-RAG/releases/latest)

所有问答和检索都在你自己的电脑上完成，不需要联网调用云端接口，也不需要搭建数据库。  
本仓库仅包含工作台代码、打包与导入工具以及一份极小的**示例知识库**（`knowledges/sample/`），不含运行组件二进制、大模型文件与完整领域知识库。

<p align="center">
  <img src="./docs/ScreenShot_2026-12-29_235513_420.png" alt="知匣 LoreBox RAG 工作台界面：左侧显示本地模型考场版回答、结论卡片与可点击引用角标，右侧显示知识库信息卡与命中原文证据" width="860">
</p>

## 核心特性

- **不用联网、不用装数据库**：提问、检索和保存都在本机完成。首次启动或检测到已有组件/模型缺失、截断或哈希不符时，会按 [docs/CHECKSUMS.md](./docs/CHECKSUMS.md) 校验值清单核对，并引导从官方上游渠道（优先国内镜像）自动下载修复，避免带着坏文件启动或打包。
- **回答先给原文出处，点一下能定位**：提问后先列出命中的知识库原文摘要，再由本地大模型结合原文作答；句尾引用角标悬停可联动高亮右侧对应证据，点击即可定位展开。不想等模型生成时，可随时切换到「**只搜原文**」。
- **阅读舒适、答题呈现更清晰**：支持 `完整版 / 考场版 / 极简版` 三档作答风格与「换个写法」双版对比；选择/多选/判断/填空自动在顶部放大最终答案；内置离线 LaTeX 数学公式渲染；默认开启大字模式，深浅主题支持「跟随系统」。
- **没独显也能跑，自动推荐合适模型**：启动时自动检测显卡、显存和内存，推荐更适合当前电脑的模型并估算运行参数；有独显优先使用显卡加速，核显或纯 CPU 也能运行。
- **知识库可热切换，也可打包带走**：顶栏直接切换多个本地知识库并展示知识库信息卡，无需重启服务；把现成知识库文件夹放进 `knowledges\` 就会自动识别；也支持勾选模型和知识库通过白名单打包为离线便携包，拷到其他电脑解压即可使用。

## 配置要求

| 项目 | 要求 / 建议 |
| :--- | :--- |
| **操作系统** | 仅支持 **Windows 10 / 11（64 位）** |
| **使用 7B 模型（主力档）** | 建议 **6 GB+ 显存独显（推荐 8 GB 显存）且 12 GB+ 内存（推荐 16 GB）**，正确率最高（约 4.4 GB） |
| **使用 3B 模型（均衡档）** | **8 GB+ 内存的核显、纯 CPU 或 4 GB 独显**优先推荐，正确率明显好于 1.5B（约 2.0 GB，非商用研究许可） |
| **使用 1.5B 模型（保底档）** | **内存不足 8 GB（如 4 GB 老办公本）**、纯 CPU 就能跑（约 1.0 GB） |
| **无独显（纯 CPU）** | 8 GB+ 内存优先推荐 3B，不足 8 GB（如 4 GB 老办公本）选 1.5B，或直接用「只搜原文」模式 |
| **首次下载流量** | 运行组件约 **63 MB**（`llama.cpp` 约 30 MB + 中文语义模型约 23 MB + WASM 运行库约 10 MB，仅首次下载）+ 本地模型约 **1.0 GB**（1.5B）、**2.0 GB**（3B）或 **4.4 GB**（7B）；组合下载 **7B+3B** 约 **6.4 GB**、**7B+1.5B** 约 **5.4 GB** |

## 快速开始（3 步上手）

1. **下载源码包并解压到本地硬盘**  
   本仓库只发布源代码，不重复打包二进制运行组件。首次使用请前往 [GitHub Releases](https://github.com/TWFU-wcy/LoreBox-RAG/releases/latest) 下载最新版本的 **`Source code (zip)`**（也可以直接下载最新主分支：[GitHub 直链](https://github.com/TWFU-wcy/LoreBox-RAG/archive/refs/heads/main.zip) · [国内加速直链](https://gh-proxy.org/https://github.com/TWFU-wcy/LoreBox-RAG/archive/refs/heads/main.zip)）。  
   请完整解压到本地硬盘后再操作，不要在压缩软件内直接双击运行；根目录附有 `使用前请看.txt` 可随时用记事本打开。

2. **双击 `.01_LoreBox_启动.bat`**  
   按黑色终端窗口里的提示完成首次准备：脚本会直接从各组件官方上游渠道下载运行组件与模型，并自动校验 SHA-256 完整性。启动就绪后，浏览器会自动打开工作台。

3. **用完双击 `.02_LoreBox_停止.bat`**  
   也可以直接关闭任务栏最小化的黑色模型窗口（只关浏览器标签页不会停止后台模型）。

## 常用脚本一览

| 脚本 | 作用 | 是否需要 Python |
| :--- | :--- | :--- |
| **`.01_LoreBox_启动.bat`** | 识别本地知识库、从官方上游补齐组件并校验、检测硬件并启动工作台 | 不需要 |
| **`.02_LoreBox_停止.bat`** | 安全关闭后台模型服务，释放显存与内存 | 不需要 |
| **`.03_LoreBox_导入知识库.bat`** | 拖放文件夹或双击导入 `.md/.txt/.docx/.pdf/.html`（缺依赖可按提示自动安装） | 需要 Python 3 |
| **`.04_LoreBox_打包带走.bat`** | 勾选模型与知识库生成离线便携包（对方免 Python 解压即用） | 仅打包电脑需要 |

导入脚本按文档结构自动切分并建索引，原文是什么样就保留什么样，适合快速把课件、笔记变成可检索的知识库。切分质量取决于源文档：标题层级清晰、段落完整的文档效果最好；只有图片和碎片文字的 PPT 页，检索效果会打折扣。对质量要求高的整门课程库，建议先整理成结构化条目再导入，或直接使用现成的精编知识库文件夹，放入 `knowledges\` 即可自动识别。

## 运行组件与推荐模型（官方上游手动参考）

正常情况下直接跟着 `.01_LoreBox_启动.bat` 的提示操作即可自动从官方上游下载并完成 SHA-256 校验；如需手动获取，各文件精确字节数与校验值见 [docs/CHECKSUMS.md](./docs/CHECKSUMS.md)：

- **本地推理引擎 `llama.cpp`（`b13559`，约 30 MB）**：下载 `llama-b13559-bin-win-vulkan-x64.zip`，将 `llama-server.exe` 与 `*.dll` 解压到 `bin\` 目录。[官方 Release](https://github.com/ggml-org/llama.cpp/releases/tag/b13559) · [国内镜像直链](https://gh-proxy.org/https://github.com/ggml-org/llama.cpp/releases/download/b13559/llama-b13559-bin-win-vulkan-x64.zip)
- **中文语义检索模型 `Xenova/bge-small-zh-v1.5`（约 23 MB）**：下载 `onnx/model_quantized.onnx`，重命名为 `bge_model_quantized.onnx` 放入 `web\assets\` 目录。[魔搭下载](https://modelscope.cn/models/Xenova/bge-small-zh-v1.5/files) · [Hugging Face 备用](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/main/onnx)
- **ONNX Runtime WASM 运行库（`1.18.0`，约 10 MB）**：下载 `ort-wasm-simd.wasm` 放入 `web\assets\` 目录。[国内镜像直链](https://registry.npmmirror.com/onnxruntime-web/1.18.0/files/dist/ort-wasm-simd.wasm) · [unpkg 官方直链](https://unpkg.com/onnxruntime-web@1.18.0/dist/ort-wasm-simd.wasm)
- **推荐本地大模型**（手动下载后放入 `models\` 目录）：
  - **`Qwen2.5-7B-Instruct (Q4_K_M)`（约 4.4 GB，2 个分卷都要下载 · Apache 2.0）**：主力档，需 6 GB+ 显存独显（推荐 8 GB）且 12 GB+ 内存（推荐 16 GB），正确率最高。[魔搭下载](https://modelscope.cn/models/Qwen/Qwen2.5-7B-Instruct-GGUF/files)
  - **`Qwen2.5-3B-Instruct (Q4_K_M)`（约 2.0 GB，单文件 · 非商用研究许可）**：均衡档，8 GB+ 内存的核显、纯 CPU 或 4 GB 独显优先推荐，正确率明显好于 1.5B。[魔搭下载](https://modelscope.cn/models/Qwen/Qwen2.5-3B-Instruct-GGUF/files)  
    > **许可提示**：`Qwen2.5-3B-Instruct` 采用 **Qwen Research License 非商用研究许可**（非 Apache 2.0），仅供个人学习与研究评估，请用户按需自行从官方上游下载使用，勿用于商业用途。
  - **`Qwen2.5-1.5B-Instruct (Q4_K_M)`（约 1.0 GB，单文件 · Apache 2.0）**：保底档，内存不足 8 GB（如 4 GB 老办公本）纯 CPU 就能跑。[魔搭下载](https://modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/files)

## 常见问题

**1. 杀毒软件拦截 `bat` / `ps1` / `llama-server.exe` 怎么办？**  
`.bat` 和 `.ps1` 是本仓库的开源明文脚本，`llama-server.exe` 由启动脚本直接从开源项目 `llama.cpp` 的官方 GitHub Release 下载（见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)）。因为没有购买商业代码签名，部分安全软件可能弹出提醒。请先确认源码来自本仓库，并用 PowerShell 的 `Get-FileHash -Algorithm SHA256` 对照 [docs/CHECKSUMS.md](./docs/CHECKSUMS.md) 核对 SHA-256；确认无误后，再在安全软件拦截提示中选择「放行」或将项目目录加入信任列表即可，**不需要关闭杀毒软件**。

**2. 双击 `.01_LoreBox_启动.bat` 没反应，或浏览器没有自动打开怎么办？**  
- 先确认已经**完整解压**到本地硬盘，不要在压缩软件里直接双击。
- 看任务栏里是否打开了黑色终端窗口；脚本会在 `8787`–`8795` 之间自动挑一个空闲端口，并把完整地址（如 `http://127.0.0.1:8787`）打印在窗口里，手动复制到浏览器打开即可。
- 如果显卡模式启动超时，脚本会自动切换到纯 CPU 模式重试一次；仍失败时请按窗口末尾提示检查模型文件是否完整、可用内存是否足够。

**3. 模型或运行组件下载中断怎么办？**  
重新双击 `.01_LoreBox_启动.bat`，脚本会基于 `.part` 临时文件自动断点续传，不需要从头下。普通网络或镜像错误会保留 `.part` 进度方便续传；只有确认文件损坏或 SHA-256 校验不通过时才会清理临时文件并提示重试，新文件校验通过前不会覆盖原有文件。

## 使用声明

- 仅供个人日常学习、自学和复习使用；考核场景是否允许使用请以学校/老师要求为准。
- 回答由本地模型根据知识库原文生成，可能有误，命令和配置请以原文为准。
- 完整领域知识库不随本仓库提供。

## 开源许可与开发者自检

- 开源协议：[MIT License](./LICENSE) · 第三方声明：[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) · 校验值：[CHECKSUMS.md](./docs/CHECKSUMS.md) · 发版清单：[RELEASE_CHECKLIST.md](./docs/RELEASE_CHECKLIST.md) · 导入依赖：[requirements.txt](./requirements.txt)
- 仅开发者自检用（普通用户忽略）：`node tests\test_lorebox_v2.js`、`python tests\test_export_download.py`、`python tests\test_pack_chunking.py`、`python tools\inspect_pack.py`
