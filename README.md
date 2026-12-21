# LoreBox RAG（知匣）v0.3

> **Cartridge-Style Offline Hybrid RAG Workbench** · 本地小模型底座 + 可热插拔 RAG 知识库工作台

## 使用声明

知匣是课程资料的本地检索与复习工具，仅供个人日常学习、自学和复习使用。
- 是否允许在考试、测验或其他考核中使用，以任课老师和学校的要求为准，由使用者自行判断并承担责任。
- 回答由本地模型根据知识库原文生成，可能有错，命令和配置请以原文为准。
- 知识库内容仅供个人学习，请勿转卖或公开传播。

**LoreBox RAG（知匣）** 是一套面向断网/内网/隐私敏感环境的**纯离线、免安装、便携式本地大模型与 RAG 知识库插拔工作台**。  
基于单机托管 `llama-server.exe`（Vulkan 全显卡 GPU 加速）与浏览器端 Web Worker ONNX Runtime Web（WASM SIMD）量化向量检索，在**零云端 API、零后端数据库依赖**的前提下，实现任意本地小模型切换、多学科/业务知识库秒级热插拔、毫秒级 RRF 混合召回与可点击证据溯源。

## 核心特性（v0.3 通用底座架构）

- **底座与知识库彻底解耦（Cartridge-Style）**：
  - 前端已重构为极简模块化双栏工作台（`web/index.html` 仅 `~6 KB`），支持顶部下拉**秒级热切换知识库**（无需重启 `llama-server.exe`），并支持「无知识库 · 纯本地模型对话」模式。
  - 每个知识库独立存放在根目录 `knowledges/<知识库名称>/`（如 `knowledges/区块链部署与运维/`），与 `models/` 一样支持即插即用、启动自动发现，根目录内不散落任何多余索引文件。
- **Web Worker 离线语义引擎 + RRF 混合融合**：
  - 将 `BGE-small-zh` 512 维 int8 量化向量推理移入独立 Web Worker（`web/js/neural_worker.js`），不阻塞 UI 主线程，并内置查询级 LRU 缓存消除重复编码。
  - 词法引擎（`web/js/lexical_engine.js`）同时支持专属词典 MMSEG 分词与**零词典自动通用分词**，采用 **RRF（倒数排名融合）+ 强锚点门控 + 正反极性守卫**，跨领域免调参。
- **通用对话 + 学习/运维多路 RAG 兼备**：
  - 支持动态上下文安全护栏（适配 `-c 8192`）、流式未闭合代码块/表格/列表 Markdown 渲染与点击 `[证据k]` 直达右侧原文卡片。
  - 保留并参数化了「选项辨析多路检索」与「分点长问拆路 + 逐小问分步流式作答」。
- **多模型自动发现 + 全品牌 Vulkan GPU 启动器**：
  - `LoreBox_启动.bat` 自动扫描 `models\*.gguf`（单模型直启，多模型交互选择），支持 **NVIDIA / AMD / Radeon / Intel** Vulkan 显卡自动加速与纯 CPU 兜底，自动探测空闲端口并记录 PID，`LoreBox_停止.bat` 精准关闭当前实例。
- **一键生成知识库工具链（`tools/lorebox_pack.py`）**：
  - 支持将任意 `.md` / `.txt` / `.html` / `.docx` / `.pdf` 文档自动按标题与代码块语义切片、增量 BGE int8 编码、自动抽取高频术语初稿并生成到 `knowledges/<知识库名称>/`。

## 目录结构

```text
知匣LoreBox RAG/
├── LoreBox_启动.bat              # 多模型发现 + 全显卡 Vulkan 检测 + 空闲端口 + PID 记录
├── LoreBox_导入知识库.bat         # 拖放文件/文件夹或双击弹窗选目录，零命令一键生成知识库
├── LoreBox_打包带走.bat           # 交互式选择模型与知识库，一键生成 U 盘离线便携包
├── LoreBox_停止.bat              # 按 PID 精准停止本地模型服务
├── bin/                          # [不入库] llama-server.exe (Vulkan) 及运行库
├── models/                       # [不入库] 放入任意 *.gguf 本地模型（自动发现）
├── knowledges/                   # 独立 RAG 知识库目录（即插即用，启动自动发现）
│   └── 区块链部署与运维/          # 《区块链部署与运维》知识库（56 模块 / 3,585 条）
├── web/
│   ├── index.html                # 全新极简前端壳（~6 KB）
│   ├── css/app.css               # 现代双栏工作台样式（浅色/深色主题）
│   ├── js/
│   │   ├── lexical_engine.js     # 通用词法检索 + 零词典退化 + RRF 混合融合
│   │   ├── neural_worker.js      # Web Worker 版 ONNX WASM SIMD 推理与热换向量
│   │   ├── neural_client.js      # Worker 客户端 + 查询级 LRU 缓存
│   │   ├── rag_solver.js         # Profile 驱动 RAG 编排 + 增强 Markdown 渲染
│   │   └── app.js                # 知识库热切换、rAF 节流流式对话、右侧证据/知识浏览器
│   └── assets/                   # ORT WASM 运行时、BGE ONNX 模型与词表
├── tools/
│   ├── lorebox_pack.py           # 通用一键生成知识库 CLI（支持增量编码）
│   ├── inspect_pack.py           # 知识库完整性与 BGE 编码一致性校验
│   └── lorebox_export.py         # U 盘便携包打包 CLI（免压缩直写模型/向量）
├── tests/
│   └── test_lorebox_v2.js        # 11 项核心引擎、Markdown 渲染与知识库完整性测试
└── docs/
    ├── ARCHITECTURE.md           # v0.3 架构与模块详解
    └── ROADMAP.md                # 完成度与后续规划
```

## 快速上手

### 1. 启动工作台
1. 将任意 `.gguf` 模型放入 `models/`（默认已配置 `Qwen2.5-7B-Instruct-Q4_K_M.gguf`）。
2. 双击 **`LoreBox_启动.bat`**，等待模型加载完成后浏览器自动打开工作台。
3. 在顶部下拉框随时切换知识库或「无知识库 · 纯本地模型对话」。
4. 使用完毕后双击 **`LoreBox_停止.bat`** 安全退出。

### 2. 导入并挂载你自己的知识库（零命令）

- **方式一（最简单，拖放即完成）**：把任意文件夹或文档（`.md` / `.txt` / `.docx` / `.pdf` / `.html`）**直接用鼠标拖到 `LoreBox_导入知识库.bat` 图标上松手**，回车即可自动切片、离线编码并注册。
- **方式二（双击弹窗选目录）**：直接双击 **`LoreBox_导入知识库.bat`**，在弹出的 Windows 文件夹窗口里点选目录，一路回车即可完成。
- 导入完成后，回到浏览器点一下顶部知识库旁的 **`↻`** 刷新按钮即可秒挂载，无需重启模型服务。

> 进阶命令行也已简化为单参数：`python tools\lorebox_pack.py D:\你的文档目录`（其余参数自动推导）。

```powershell
# 校验所有已安装知识库的条目数与向量一致性
python tools\inspect_pack.py

# 运行核心引擎与前端完整性单元测试
node tests\test_lorebox_v2.js
```
