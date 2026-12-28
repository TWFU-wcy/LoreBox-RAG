# LoreBox RAG（知匣）

> **Offline Hybrid RAG Workbench** · 本地小模型底座 + 可热插拔 RAG 知识库工作台

作者：[@TWFU-wcy](https://github.com/TWFU-wcy) · 协议：[MIT License](./LICENSE)

**LoreBox RAG（知匣）** 是一套面向断网、内网和隐私敏感环境的**纯离线、免安装、便携式本地大模型与 RAG 知识库工作台**。  
基于单机托管 `llama-server.exe`（Vulkan 显卡加速 / CPU 兜底）与浏览器端 Web Worker ONNX Runtime Web（WASM SIMD）量化向量检索，在**零云端 API、零后端数据库依赖**的前提下，实现本地模型切换、多领域知识库热切换、毫秒级 RRF 混合召回与可点击证据溯源。

> **关于知识库**：本开源仓库仅包含工作台代码、工具链与一份极小的**样例知识库**（`knowledges/sample/`），用于演示结构与验证检索。作者整理的完整领域知识库**不包含在本仓库中，需另行获取**。

## 使用声明

知匣是资料的本地检索与复习工具，仅供个人日常学习、自学和复习使用。
- 是否允许在特定考核或场景中使用，以相关规则和老师/学校要求为准，由使用者自行判断并承担责任。
- 回答由本地模型根据知识库原文生成，可能有错，命令和配置请以原文为准。
- 完整知识库内容仅供个人学习，请勿转卖或公开传播。

## 配置要求

- **操作系统**：Windows 10 / 11（64 位），新版 Edge / Chrome 浏览器
- **显卡与显存**（`LoreBox_启动.bat` 自动检测 NVIDIA / AMD / Intel Vulkan 显卡，优先独显、同级选显存最大）：
  - 按所选模型文件大小、层数与当前空闲显存自动估算 GPU 卸载层数（`-ngl`）与上下文长度（`-c 8192` 或 `4096`）；估算失败时回退旧版显存分级
  - 无独显或空闲显存不足时自动回退纯 CPU 模式（`-c 4096`，可正常使用，速度较慢）
- **内存**：运行 7B 模型建议 16 GB 及以上；轻量场景建议 8 GB 及以上
- **Python 环境**：日常检索与对话**不需要 Python**；仅在本地用 `tools/lorebox_pack.py` 新建/重建知识库向量时需要 Python 3，并提前执行 `pip install -r requirements.txt` 安装依赖

## 安装与启动

### 1. 准备运行组件（不入库）

为保持仓库精简，以下大体积运行组件未提交到 Git。请前往本仓库 **[GitHub Releases（Latest）](https://github.com/TWFU-wcy/LoreBox-RAG/releases/latest)** 下载其中的 Windows x64 运行组件压缩包（`LoreBox-RAG-*-runtime-win-x64.zip`），将其解压到**仓库根目录**（合并覆盖 `bin/` 与 `web/assets/`，即可落到对应位置；压缩包内不含 `.gguf` 模型与完整知识库）：

| 解压后本地路径 | 内容 | 官方来源 |
| :--- | :--- | :--- |
| `bin/` | `llama-server.exe` 及 Vulkan/CPU DLL（llama.cpp Windows x64 Vulkan 版） | [ggml-org/llama.cpp Releases](https://github.com/ggml-org/llama.cpp/releases) |
| `web/assets/ort-wasm-simd.wasm` | ONNX Runtime Web WASM SIMD 运行时 | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) |
| `web/assets/bge_model_quantized.onnx` | `bge-small-zh-v1.5` int8 量化 ONNX 模型 | [BAAI/bge-small-zh-v1.5](https://huggingface.co/BAAI/bge-small-zh-v1.5)（ONNX 量化版：`Xenova/bge-small-zh-v1.5`） |

### 2. 下载本地模型（放入 `models/`）

推荐下载采用 **Apache 2.0** 协议（可商用）的量化模型：
- **Qwen2.5-7B-Instruct (GGUF Q4_K_M)**：合计约 4.4 GiB（约 4.7 GB），采用 **Apache 2.0** 协议，中文理解与指令遵循均衡，适合 8 GB 显存 / 16 GB 内存设备。
  - 魔搭官方 GGUF 仓库（国内直连）：[Qwen/Qwen2.5-7B-Instruct-GGUF](https://modelscope.cn/models/Qwen/Qwen2.5-7B-Instruct-GGUF)
  - 备用下载（Hugging Face，需海外网络）：[Qwen/Qwen2.5-7B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen2.5-7B-Instruct-GGUF)
  - **注意**：官方仓库的 `Q4_K_M` 为**两个分卷文件**，**两个都要下载**并一起放入仓库根目录的 `models/` 目录（若目录不存在请自行新建）：
    - `qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf`
    - `qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf`
  - 若使用单文件 `.gguf`，同样直接放入 `models/`；启动时会自动发现（遇到分卷自动只选 `00001` 启动）。

### 3. 启动工作台

1. 双击 **`LoreBox_启动.bat`**，等待模型加载完成，浏览器会自动打开工作台。
2. 在顶部下拉框随时切换知识库，或切换到「无知识库 · 纯本地模型对话」。
3. 使用完毕后双击 **`LoreBox_停止.bat`** 安全退出。

## 核心特性

- **底座与知识库彻底解耦**：
  - 前端为极简模块化双栏工作台（`web/index.html`），支持顶部下拉**秒级热切换知识库**（无需重启 `llama-server.exe`）与纯本地对话模式。
  - 每个知识库独立存放在根目录 `knowledges/<知识库名称>/`，启动自动发现，根目录不散落多余索引文件。
- **Web Worker 离线语义引擎 + RRF 混合融合**：
  - `BGE-small-zh` 512 维 int8 量化向量推理运行在独立 Web Worker（`web/js/neural_worker.js`），内置查询级 LRU 缓存避免重复编码。
  - 词法引擎（`web/js/lexical_engine.js`）支持专属词典 MMSEG 分词与**零词典自动通用分词**，结合 **RRF（倒数排名融合）+ 强锚点门控 + 正反极性守卫**。
- **通用对话与结构化问答兼备**：
  - 支持从服务端 `/props` 读取实际上下文（拿不到时回退 `4096`），动态缩放证据预算与 `max_tokens`、流式 Markdown / 代码块 / 表格渲染，以及点击 `[证据k]` 直达右侧原文卡片。
- **多模型自动发现 + 全品牌 Vulkan GPU 启动器**：
  - 自动扫描 `models\*.gguf`（单模型直启，多模型交互选择），自动探测空闲端口并记录 PID。
- **一键生成知识库工具链（`tools/lorebox_pack.py`）**：
  - 支持将 `.md` / `.txt` / `.html` / `.docx` / `.pdf` 文档自动按标题与代码块切片、增量 BGE int8 编码、抽取高频术语初稿并生成到 `knowledges/<知识库名称>/`。

## 导入你自己的知识库

> **环境依赖（仅导入时需要，日常问答不需要）**：请先安装 Python 3，并在仓库根目录执行：
> ```powershell
> pip install -r requirements.txt
> ```
> - **核心依赖**（必须）：`numpy`、`onnxruntime`、`beautifulsoup4`（用于切片、HTML 解析和离线 BGE 向量编码）
> - **可选依赖**（按需）：`python-docx`（导入 `.docx` 时需要）、`pypdf`（导入 `.pdf` 时需要）
> - 若网络较慢，可追加国内镜像源：`-i https://pypi.tuna.tsinghua.edu.cn/simple`

- **方式一（拖拽导入）**：把任意文件夹或文档（`.md` / `.txt` / `.docx` / `.pdf` / `.html`）直接拖到 `LoreBox_导入知识库.bat` 图标上松手，回车即可完成切片、编码并注册。
- **方式二（双击选目录）**：双击 `LoreBox_导入知识库.bat`，在弹窗中选择目标目录并按提示确认。
- 导入完成后，回到浏览器点击顶部知识库旁的 **`↻`** 刷新按钮即可秒挂载，无需重启模型服务。

命令行方式：
```powershell
# 示例：将本地文档目录打包为知识库
python tools\lorebox_pack.py <你的文档目录>

# 校验已安装知识库的条目数与向量一致性
python tools\inspect_pack.py

# 运行核心引擎单元测试
node tests\test_lorebox_v2.js
```

## 目录结构

```text
LoreBox_RAG/
├── LoreBox_启动.bat              # 多模型发现 + Vulkan GPU 检测 + 空闲端口 + PID 记录
├── LoreBox_导入知识库.bat         # 拖放文件/文件夹或弹窗选目录，一键生成知识库
├── LoreBox_打包带走.bat           # 交互式选择模型与知识库，生成 U 盘离线便携包
├── LoreBox_停止.bat              # 按 PID 精准停止本地模型服务
├── bin/                          # [已忽略] llama-server.exe 与 DLL，见 Release 附件
├── models/                       # [已忽略] 放入 *.gguf 本地模型（自动发现）
├── knowledges/
│   └── sample/                   # 开源附带的样例知识库（完整知识库另行获取）
├── web/
│   ├── index.html                # 极简前端壳
│   ├── css/app.css               # 双栏工作台样式（浅色/深色主题）
│   ├── js/
│   │   ├── lexical_engine.js     # 通用词法检索 + 零词典退化 + RRF 混合融合
│   │   ├── neural_worker.js      # Web Worker 版 ONNX WASM SIMD 推理
│   │   ├── neural_client.js      # Worker 客户端 + 查询级 LRU 缓存
│   │   ├── rag_solver.js         # Profile 驱动 RAG 编排 + 安全 Markdown 渲染
│   │   └── app.js                # 知识库热切换、流式对话、证据/知识浏览器
│   └── assets/                   # ORT JS/词表（.onnx/.wasm 见 Release 附件）
├── tools/
│   ├── lorebox_pack.py           # 通用一键生成知识库 CLI（支持增量编码）
│   ├── inspect_pack.py           # 知识库完整性与向量一致性校验
│   └── lorebox_export.py         # U 盘便携包打包 CLI
├── tests/
│   └── test_lorebox_v2.js        # 核心引擎与 Markdown 渲染测试
├── docs/
│   ├── ARCHITECTURE.md           # 架构与模块详解
│   └── ROADMAP.md                # 完成度与后续规划
├── LICENSE                       # MIT License (Copyright (c) 2026 @TWFU-wcy)
├── THIRD_PARTY_NOTICES.md        # 第三方组件与模型许可说明
└── requirements.txt              # 导入知识库工具链所需的 Python 依赖清单
```

## 开源许可

本项目代码采用 [MIT License](./LICENSE) 开源，版权归 [@TWFU-wcy](https://github.com/TWFU-wcy) 所有。  
用到的第三方组件与推荐模型的许可说明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
