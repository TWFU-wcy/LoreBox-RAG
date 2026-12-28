# LoreBox RAG（知匣）系统架构与模块详解

本文档对应本项目（知匣 LoreBox RAG）的 **通用本地底座 + 可插拔知识库**架构。

## 1. 纯离线单机双层架构

LoreBox RAG 采用**单二进制本地模型服务 + 浏览器端 Web Worker 向量检索引擎**架构，无后端数据库与云端依赖：

```text
+------------------------------------------------------------------------+
|  Browser (http://127.0.0.1:8787~8795)                                  |
|  +-- web/index.html (~13 KB) + web/css/app.css (模块化双栏工作台)      |
|  +-- web/js/app.js          (知识库热切换、rAF 流式对话、证据/知识浏览)  |
|  +-- web/js/rag_solver.js   (Profile 驱动 RAG、单轮问答、安全 Markdown)|
|  +-- web/js/lexical_engine.js (通用词法检索、零词典退化、RRF 混合融合) |
|  +-- web/js/neural_client.js  (Worker 客户端 + 64 条查询级 LRU 缓存)   |
|  +-- web/js/neural_worker.js  (独立线程 ORT WASM SIMD + BGE int8 检索) |
|  +-- knowledges/<名称>/       (独立根目录知识库，经 web/knowledges 挂载)|
+-----------------------------------+------------------------------------+
                                    | 同源 HTTP (/health, /v1/models, /props, /v1/chat/completions SSE)
                                    v
+------------------------------------------------------------------------+
|  bin/llama-server.exe (Windows x64 Vulkan)                             |
|  - 静态资源托管 (--path web)                                            |
|  - 自动发现 models\*.gguf，按模型大小与空闲显存动态设定 -c 8192/4096   |
|    和 -ngl，默认开启 -np 1 -ctk q8_0 -ctv q8_0 -fa auto                |
|  - 仅监听 127.0.0.1，由 LoreBox_启动.bat 自动分配空闲端口并记录 PID     |
+------------------------------------------------------------------------+
```

## 2. 独立知识库标准格式（`knowledges/<知识库名称>/`）

所有知识库均独立存放在根目录 `knowledges/` 下（与 `models/` 并列，目录内只放知识库文件夹，启动时自动扫描并写入运行时索引 `web/knowledges_index.local.json`，该文件已加入 `.gitignore`；前端优先读取它，不存在时回退 Git 追踪的 `web/knowledges_index.json`）：

| 文件 | 作用 |
| :--- | :--- |
| `manifest.json` | 知识库元数据（`id`、`name`、`version`、`stats.modules`、`stats.items`、`embedding.model`、`embedding.dim`、`embedding.rows`） |
| `profile.json` | 领域策略配置（`rolePrompt`、`coreRules`、`essayRules`、`choiceHint`、`enableStudyPipeline`、`suggestedPrompts`） |
| `anchors.json` | 领域术语词典、强锚点与中英别名（可为空，引擎自动退化为通用分词） |
| `kb.json` | 结构化知识模块与切片文本（支持正文与独立代码块） |
| `embeddings.int8.bin` | `N × 512` 的 `int8` 量化 BGE-small-zh 向量矩阵（仅样例库 `sample` 随仓附带；完整/自定义库由脚本本地生成并排除在 Git 外） |

## 3. 混合检索引擎（Lexical + Web Worker Neural + RRF）

1. **词法召回（`lexical_engine.js`）**：
   - 有词典时使用 MMSEG 最长匹配 + 别名归一；无词典时自动退化为通用中文 2-gram + 英文/命令/数字 token 切分。
   - 结合 BM25/IDF 打分、强锚点门控与正反极性守卫（防止“不包含/错误/不属于”类反向题误匹配）。
2. **语义召回（`neural_worker.js` + `neural_client.js`）**：
   - 在独立 Web Worker 中加载 `web/assets/bge_model_quantized.onnx`、`vocab.txt` 与 `ort-wasm-simd.wasm`，避免阻塞 UI 主线程。
   - 切换知识库时主线程向 Worker 发送新知识库的 `vectorsUrl`，由 Worker 拉取并加载 `embeddings.int8.bin`；查询相似度得分数组以 Transferable 零拷贝返回主线程，并内置 64 条查询级 LRU 缓存避免重复推理。
3. **RRF 融合与证据注入（`rag_solver.js`）**：
   - 使用 Reciprocal Rank Fusion（倒数排名融合）合并词法排名与向量排名，跨学科无需反复微调权重。
   - 当前为单轮问答：前端通过 `/props` 读取服务端实际 `n_ctx`（拿不到时回退 `4096`），动态缩放证据预算与 `max_tokens` 以防输入加输出超出上下文，并在正文中生成可点击的 `[证据k]` 溯源标签。

## 4. 启动器与零命令制卡工具链

- **`LoreBox_启动.bat`**：自动扫描 `models\*.gguf`（多模型时提供编号选择）；通过 `llama-server.exe --list-devices` 检测 Vulkan 显卡（优先独显、同级选显存最大；解析不到显存时回退首张匹配卡），再按模型文件总大小、GGUF 层数与空闲显存保守估算 `-ngl` 和 `-c`（`8192` / `4096`），估算失败时回退原有显存分级；自动探测 `8787~8795` 空闲端口并将进程 PID 写入 `%TEMP%\lorebox_server.pid`。
- **`LoreBox_停止.bat`**：优先按 `%TEMP%\lorebox_server.pid` 精准关闭当前实例，避免误杀其他进程。
- **`LoreBox_导入知识库.bat` + `tools/lorebox_pack.py`**：启动前先检测 Python 3 及 `requirements.txt` 中的核心/可选依赖，缺失时给出中文安装提示；支持鼠标拖放文件/文件夹或双击弹窗选目录，自动解析 `.md` / `.txt` / `.html` / `.docx` / `.pdf`，按文本哈希增量计算 BGE `int8` 向量、自动抽取高频术语并生成到 `knowledges/<知识库名称>/`。
- **`LoreBox_打包带走.bat` + `tools/lorebox_export.py`**：交互式选择本地模型与知识库，生成解压即用的 U 盘离线便携 ZIP 包（目标电脑日常使用无需 Python）。
- **`tools/inspect_pack.py` & `tests/test_lorebox_v2.js`**：分别负责校验所有已安装知识库的向量维度/一致性，以及词法检索、RRF、Markdown 渲染与前端结构回归测试。
