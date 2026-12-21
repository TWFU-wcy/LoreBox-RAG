# LoreBox RAG（知匣）v0.3 系统架构与模块详解

本文档对应 `D:\Project\知匣LoreBox RAG` 的 **v0.3 通用本地底座 + 可插拔知识库**架构。

## 1. 纯离线单机双层架构

LoreBox RAG 采用**单二进制本地模型服务 + 浏览器端 Web Worker 向量检索引擎**架构，无后端数据库与云端依赖：

```text
+------------------------------------------------------------------------+
|  Browser (http://127.0.0.1:8787~8795)                                  |
|  +-- web/index.html (~6 KB) + web/css/app.css (模块化双栏工作台)       |
|  +-- web/js/app.js          (知识库热切换、rAF 流式对话、证据/知识浏览)  |
|  +-- web/js/rag_solver.js   (Profile 驱动 RAG、单轮问答、安全 Markdown)|
|  +-- web/js/lexical_engine.js (通用词法检索、零词典退化、RRF 混合融合) |
|  +-- web/js/neural_client.js  (Worker 客户端 + 64 条查询级 LRU 缓存)   |
|  +-- web/js/neural_worker.js  (独立线程 ORT WASM SIMD + BGE int8 检索) |
|  +-- knowledges/<名称>/       (独立根目录知识库，经 web/knowledges 挂载)|
+-----------------------------------+------------------------------------+
                                    | 同源 HTTP (/health, /v1/chat/completions SSE)
                                    v
+------------------------------------------------------------------------+
|  bin/llama-server.exe (Windows x64 Vulkan)                             |
|  - 静态资源托管 (--path web)                                            |
|  - 自动发现 models\*.gguf 本地模型，上下文窗口 -c 8192，Flash Attention |
|  - 仅监听 127.0.0.1，由 LoreBox_启动.bat 自动分配空闲端口并记录 PID     |
+------------------------------------------------------------------------+
```

## 2. 独立知识库标准格式（`knowledges/<知识库名称>/`）

所有知识库均独立存放在根目录 `knowledges/` 下（与 `models/` 并列，目录内只放知识库文件夹，启动时自动扫描并刷新 `web/knowledges_index.json`）：

| 文件 | 作用 |
| :--- | :--- |
| `manifest.json` | 知识库元数据（`id`、`name`、`version`、`itemCount`、`embeddingDim`、`embeddingModel`） |
| `profile.json` | 领域策略配置（系统提示词、检索权重、RRF 参数、是否启用选择题/大题多路拆问、示例提问） |
| `anchors.json` | 领域术语词典、强锚点与中英别名（可为空，引擎自动退化为通用分词） |
| `kb.json` | 结构化知识模块与切片文本（支持正文与独立代码块） |
| `embeddings.int8.bin` | `N × 512` 的 `int8` 量化 BGE-small-zh 向量矩阵（不入 Git，由脚本本地生成） |

## 3. 混合检索引擎（Lexical + Web Worker Neural + RRF）

1. **词法召回（`lexical_engine.js`）**：
   - 有词典时使用 MMSEG 最长匹配 + 别名归一；无词典时自动退化为通用中文 2-gram + 英文/命令/数字 token 切分。
   - 结合 BM25/IDF 打分、强锚点门控与正反极性守卫（防止“不包含/错误/不属于”类反向题误匹配）。
2. **语义召回（`neural_worker.js` + `neural_client.js`）**：
   - 在独立 Web Worker 中加载 `web/assets/bge_model_quantized.onnx`、`vocab.txt` 与 `ort-wasm-simd.wasm`，避免阻塞 UI 主线程。
   - 切换知识库时仅向 Worker 发送新知识库的 `embeddings.int8.bin`，`ArrayBuffer` 以 Transferable 零拷贝传递；内置 64 条查询级 LRU 缓存避免重复推理。
3. **RRF 融合与证据注入（`rag_solver.js`）**：
   - 使用 Reciprocal Rank Fusion（倒数排名融合）合并词法排名与向量排名，跨学科无需反复微调权重。
   - 结合 `-c 8192` 上下文预算动态裁剪历史对话（默认保留最近 2 轮）与证据片段，并在正文中生成可点击的 `[证据k]` 溯源标签。

## 4. 启动器与零命令制卡工具链

- **`LoreBox_启动.bat`**：自动扫描 `models\*.gguf`（多模型时提供编号选择）；通过 `llama-server.exe --list-devices` 探测 NVIDIA / AMD / Radeon / Intel Vulkan 显卡显存并分级卸载（`>= 6500 MB` 用 `-ngl 99`，`3500~6499 MB` 用 `-ngl 18`，否则纯 CPU `-ngl 0`）；自动探测 `8787~8795` 空闲端口并将进程 PID 写入 `%TEMP%\lorebox_server.pid`。
- **`LoreBox_停止.bat`**：优先按 `%TEMP%\lorebox_server.pid` 精准关闭当前实例，避免误杀其他进程。
- **`LoreBox_导入知识库.bat` + `tools/lorebox_pack.py`**：支持鼠标拖放文件/文件夹或双击弹窗选目录，自动解析 `.md` / `.txt` / `.html` / `.docx` / `.pdf`，按文本哈希增量计算 BGE `int8` 向量、自动抽取高频术语并生成到 `knowledges/<知识库名称>/`。
- **`tools/inspect_pack.py` & `tests/test_lorebox_v2.js`**：分别负责校验所有已安装知识库的向量维度/一致性，以及词法检索、RRF、Markdown 渲染与前端结构回归测试。
