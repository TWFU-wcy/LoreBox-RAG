# LoreBox RAG（知匣）

> **Cartridge-Style Offline Hybrid RAG Workbench** · 卡带式纯离线混合 RAG 知识工作台

**LoreBox RAG（知匣）** 是一套面向断网/受限环境（如机房开卷考试、内网运维值守、隐私敏感本地知识库）的**纯离线、免安装、便携式混合 RAG 解题与检索工作台**。  
通过单机托管 `llama-server.exe`（Vulkan GPU 加速）与浏览器端 ONNX Runtime Web（WASM SIMD）量化向量检索，在**零云端 API、零 Python/Node 运行时依赖**的前提下，实现毫秒级词法+语义混合召回、可点击证据溯源与本地 7B 大模型流式推理解答。

---

## 核心特性

- **纯离线零依赖便携运行**：基于 `llama.cpp` Windows x64 Vulkan 免安装二进制，单进程同时提供静态前端托管与 OpenAI 兼容流式推理接口（`127.0.0.1:8787`），U 盘整包拷贝即可运行。
- **双保险 GPU 自动加速 + CPU 兜底**：启动脚本依次通过 `llama-server --list-devices` 与 `nvidia-smi` 识别显存，自动在全层 GPU 加速（`-ngl 99`）、GPU+CPU 混合加速（`-ngl 18`）与纯 CPU 兜底（`-ngl 0`）之间切换，兼容主流笔记本独显与机房工作站显卡。
- **浏览器端混合检索引擎**：融合词法检索引擎（MMSEG 领域最长正向匹配 + BM25/IDF + 强锚点门控 + 正反极性守卫）与浏览器端 `BGE-small-zh` 512 维 int8 量化向量余弦重排，无后端向量数据库，首屏加载 `< 0.8s`。
- **题型自适应多路 RAG**：
  - **选择题**：自动拆分题干与 A/B/C/D 选项，执行「选项级多路并行 RAG」，有效解决「以下说法错误的是？」等空题干题。
  - **综合大题**：自动识别 `(1)` / `（1）` / `①` / `第1问` / `问题1` / `1.` 等小问编号（跳过 Markdown 代码块内编号），单次批量 BGE 编码并按小问独立拆路检索，共享全局 `[证据k]` 芯片跳转，逐小问分步流式输出。
- **推理稳定性与防幻觉护栏**：按题型动态分配 `max_tokens`（512 / 700 / 768 / 1600，适配 `-c 4096`），结合 `repeat_penalty: 1.12` + `frequency_penalty: 0.2` 抑制 CLI 参数复读循环，并内置大题踩分点 Prompt 与高频防误判红线。
- **首个完整实战知识包**：内置《区块链部署与运维》完整知识卡带（55 个模块、3,579 条可检索证据，含模块 55 大题高频补盲专区），支持增量 BGE int8 向量编码与一致性校验。

---

## 目录结构

```text
知匣LoreBox RAG/
├── 一键启动_AI解题台.bat          # 双保险 GPU 显存检测 + 服务启动 + 自动打开浏览器
├── 一键停止.bat                   # 一键结束后台 llama-server.exe 进程
├── 使用说明与考前自检.txt          # 30 秒离线自检清单与常见问题
├── README.md                     # 项目总览与使用指南
├── .gitignore                    # 排除 GGUF/EXE/DLL/ONNX/WASM/BIN 等大体积二进制
├── docs/
│   ├── ARCHITECTURE.md           # 核心架构、混合检索、多路 RAG 与防幻觉机制详解
│   └── ROADMAP.md                # 当前完成度清单与卡带式多学科演进规划
├── bin/                          # [本地二进制，不入库] llama-server.exe (b13559 Vulkan) 及 ggml/llama DLL
├── models/                       # [本地模型，不入库] Qwen2.5-7B-Instruct-Q4_K_M.gguf (~4.68 GB)
├── web/
│   ├── index.html                # 前端单页应用 + 内嵌检索引擎/控制器 + 3,579 条知识库 DOM
│   └── assets/
│       ├── ort.wasm.min.js       # ONNX Runtime Web JS 引导脚本
│       ├── vocab.txt             # BGE-small-zh WordPiece 词表 (21,128 词)
│       ├── ort-wasm-simd.wasm    # [本地二进制，不入库] ORT WASM SIMD 运行时 (~10.6 MB)
│       ├── bge_model_quantized.onnx  # [本地模型，不入库] BGE-small-zh 量化模型 (~24.0 MB)
│       └── doc_embeddings_int8.bin   # [本地向量，不入库] 3,579 × 512 int8 文档向量矩阵 (~1.83 MB)
└── src/
    ├── ai_solver_v5.js           # 多路 RAG 编排、大题拆问、动态 token、踩分点 Prompt 与 SSE 流式客户端
    ├── app_controller_v5.js      # 前端交互状态机、证据芯片跳转、热键与 UI 渲染控制器
    ├── sync_web_bundle.py        # 将 src/*_v5.js 幂等注入 web/index.html 并校验 DOM 条目不变
    ├── patch_essay_kb.py         # 模块 55 大题补盲注入 + 本地 BGE ONNX 增量编码与检索探针校验
    ├── inspect_kb.py             # 知识库结构与条目统计检查脚本
    └── test_essay_opt.js         # Node.js 单元测试与打包完整性校验（10 项断言）
```

> **说明**：出于 Git 仓库体积控制，`.gitignore` 已排除 `models/*.gguf`、`bin/*.exe`、`bin/*.dll`、`web/assets/*.onnx`、`web/assets/*.wasm` 与 `web/assets/*.bin`。本地部署或克隆后请将对应模型与 Vulkan 引擎放入上述路径。

---

## 环境与硬件兼容性

### 1. 运行时环境（考场/终端机免安装）
- **操作系统**：Windows 10 / 11 x64（支持 Vulkan 驱动即可自动 GPU 加速，无独显也可 CPU 运行）。
- **浏览器**：Chrome / Edge / Firefox 现代版本（需支持 WebAssembly SIMD）。
- **已验证硬件配置**：

| 硬件环境 | 显存 | 自动检测策略 | 启动参数 | 实测表现 |
| --- | --- | --- | --- | --- |
| **RTX 4060 Laptop** | 8 GB | `llama-server --list-devices` + `nvidia-smi` 双保险 | `-ngl 99 -c 4096 -fa auto` | 全层 GPU 加速，3~10 秒就绪 |
| **机房 NVIDIA T1000** | 8 GB | 即使机房缺失 `nvidia-smi`，仍由 Vulkan `--list-devices` 识别显存 | `-ngl 99 -c 4096 -fa auto` | 全层 GPU 加速，稳定流畅 |
| **4 GB 入门独显** | 3.5~6.4 GB | 自动降档为混合卸载 | `-ngl 18 -c 4096 -fa auto` | GPU+CPU 混合推理 |
| **无独显 / 驱动异常** | — | GPU 启动超时（60s）自动清理并回退 | `-ngl 0 -c 4096` | 纯 CPU 兜底，不闪退 |

> 启动脚本采用纯 ASCII 相对路径与英文窗口标题（`AI_Solver_LlamaServer`），避免中文路径或代码页导致的 `cmd` 启动异常。

### 2. 开发与维护环境（仅修改源码或重建向量时需要）
- **Node.js**（v18+）：运行 `src/test_essay_opt.js` 单元测试。
- **Python 3**（3.10+）：运行 `src/sync_web_bundle.py`、`src/patch_essay_kb.py`（需安装 `onnxruntime`、`numpy`、`beautifulsoup4`）。

---

## 快速启动与日常维护

### 一键启动与停止
1. 双击 **`一键启动_AI解题台.bat`**，等待 3~15 秒模型加载完成后，浏览器会自动打开 `http://127.0.0.1:8787`。
2. 确认页面顶部状态灯均为就绪状态（本地 Qwen2.5-7B 已连接 + BGE 语义就绪）。
3. 使用完毕后双击 **`一键停止.bat`** 关闭后台 `llama-server.exe` 进程。

### 日常开发与维护命令

```powershell
# 1. 修改 src/ai_solver_v5.js 或 src/app_controller_v5.js 后，同步注入到 web/index.html
#    （自动校验 data-searchable="1" 条目数不变，保护向量索引对齐）
python src\sync_web_bundle.py

# 2. 更新模块 55 大题高频补盲条目，并增量编码追加至 web/assets/doc_embeddings_int8.bin
#    （内置条目 #0 余弦一致性校验 >= 0.90 与 6 组大题探针排名校验）
python src\patch_essay_kb.py

# 3. 运行 10 项单元测试与 web/index.html 打包完整性校验
node src\test_essay_opt.js
```

---

## 延伸阅读

- [系统架构与核心实现详解（ARCHITECTURE.md）](docs/ARCHITECTURE.md)
- [当前完成度与卡带式通用演进路线图（ROADMAP.md）](docs/ROADMAP.md)
