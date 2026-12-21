# LoreBox RAG（知匣）完成度清单与演进路线图

本文档记录 **LoreBox RAG（知匣）** 当前已交付并实测验证的功能状态，以及从单学科实战版向通用「卡带式多学科离线混合 RAG 工作台」演进的技术规划。

---

## 一、目前完成度清单（v1.0 实战基线）

### 已验证与已交付能力
- [x] **纯离线单机运行底座**：基于 `llama-server.exe`（b13559 Vulkan）+ `Qwen2.5-7B-Instruct-Q4_K_M.gguf`，单进程同时托管静态网页与 `/v1/chat/completions` 流式接口，完全断网可用。
- [x] **双保险 GPU 硬件适配**：`一键启动_AI解题台.bat` 通过 `llama-server --list-devices` + `nvidia-smi` 双路径显存检测，已验证兼容 **RTX 4060 Laptop 8GB** 与机房 **NVIDIA T1000 8GB**（无 `nvidia-smi` 环境同样全层 GPU 加速），并具备 60 秒超时自动回退 CPU 兜底机制。
- [x] **浏览器端混合检索引擎**：完成 `smart_engine_v4`（MMSEG 领域分词 + BM25/IDF + 强锚点门控 + 正反极性守卫）与 `neural_runtime_http`（ONNX Runtime Web WASM SIMD + BGE-small-zh 512 维 int8 量化矩阵）融合重排，首屏 `< 0.8s`。
- [x] **选择题「选项级多路 RAG」**：自动拆解题干与 A/B/C/D 选项，单次批量 BGE 编码并三轮去重选证，解决空题干否定题检索盲区。
- [x] **大题「按小问拆路 RAG + 逐小问分步流式作答」**：支持 `(1)`/`（1）`/`①`/`第1问`/`问题1`/`1.` 自动拆问且跳过 Markdown 代码块内编号，共享全局 `[证据k]` 芯片一键定位原文。
- [x] **推理稳定性与防幻觉护栏**：按题型动态 `max_tokens`（512 / 700 / 768 / 1600，适配 `-c 4096`）、`repeat_penalty: 1.12` + `frequency_penalty: 0.2` 防 CLI 循环复读、大题踩分点 Prompt 与重入/GasLimit/共识容错防误判红线。
- [x] **首个完整实战知识包《区块链部署与运维》**：
  - 覆盖 55 个知识模块、**3,579 条**可检索证据（含模块 55 大题高频补盲专区 8 条）；
  - 完成 BGE int8 增量向量补盲（`3571 -> 3579` 行，编码一致性 `0.9815`，6 组大题探针 5 组 Top-1、1 组 Top-2）；
  - 通过 `node src\test_essay_opt.js` 全部 10 项单元测试与打包校验，以及 DOM-向量 100% 对齐校验。
- [x] **工程化代码管理**：完成独立项目迁移至 `D:\Project\知匣LoreBox RAG`，配置大体积二进制 `.gitignore` 并初始化 Git 仓库。

---

## 二、未来通用化演进规划（Cartridge-Style Architecture）

当前 v1.0 的知识库 DOM、领域词典（`DOMAIN_DICT`/`SYNONYMS`/`ACTION_CONFLICTS`）与大题 Prompt 仍内嵌在单一学科页面中。后续将分 3 个阶段完成底座与知识库的彻底解耦，实现**换卡带即换学科/领域**。

### Phase 1：底座引擎与卡带包解耦（`packs/<学科名>/`）
将学科数据从 `web/index.html` 中抽离，定义标准化的「知识卡带（Cartridge Pack）」目录规范：

```text
packs/
├── index.json                      # 已安装卡带注册表（供前端下拉列表发现）
└── blockchain-ops/                 # 示例卡带：《区块链部署与运维》
    ├── profile.json                # 学科元信息、题型模板、系统 Prompt 与防误判红线
    ├── kb.json                     # 结构化知识条目（id / module / sec / stype / title / text / keywords）
    ├── doc_embeddings_int8.bin     # 与 kb.json 逐行对齐的 int8 量化向量矩阵
    └── anchors.json                # 领域词典、背景泛词、同义词表、正反动作极性表与背景锚点正则
```

- **引擎外置化**：将内嵌在 `web/index.html` 中的 `smart_engine_v4`、`neural_runtime_http`、`ai_solver_v5`、`app_controller_v5` 拆分为独立静态模块（`web/js/*.js`），前端启动时按需拉取选定卡带的 `kb.json` 与 `anchors.json` 动态渲染目录树与倒排索引。
- **Prompt 模板参数化**：将 `ai_solver_v5.js` 中的学科身份、防误判红线与输出格式抽离至 `profile.json`，默认内置通用考试/运维 Prompt，卡带可按需覆盖或追加专属红线。

### Phase 2：一键切片与 BGE 编码打包工具链（`lorebox-pack`）
提供命令行打包工具，支持将任意本地资料一键转换为标准卡带包：
- **多源文档解析**：支持 Markdown（`.md`）、Word（`.docx`）、PDF（`.pdf`）按标题层级、表格行、代码块、问答条目自动语义切片，保留章节路径与原文定位锚点。
- **自动词表与锚点辅助提取**：基于 TF-IDF / 领域术语频率自动生成 `anchors.json` 初稿，供维护者微调同义词与极性守卫表。
- **离线 BGE 批量/增量编码**：复用本地 `bge_model_quantized.onnx` 完成全量或增量 int8 量化编码，并自动执行编码一致性校验与条目数断言，确保 `kb.json` 与 `doc_embeddings_int8.bin` 100% 对齐。

### Phase 3：前端顶部多学科包热切换
- 在工作台顶部工具栏新增**卡带选择器（Pack Switcher）**，读取 `packs/index.json` 展示本地已安装的学科/业务知识包。
- 切换卡带时**无需重启 `llama-server.exe`**，前端异步中止进行中的推理流，并发拉取目标卡带的 `profile.json`、`anchors.json`、`kb.json` 与 `doc_embeddings_int8.bin`，原地重建内存倒排索引与 `Int8Array` 向量视图，实现秒级热切换。

---

## 三、跨学科扩展边界：模型与向量替换建议

LoreBox RAG 的推理模型（GGUF）与检索模型（ONNX）均为可替换组件。向非中文运维/理论课程扩展时，需注意以下能力边界与替换策略：

| 目标场景 | 当前默认配置表现与边界 | 推荐替换方案 |
| --- | --- | --- |
| **中文计算机/工科/运维/经管/法学** | `Qwen2.5-7B-Instruct-Q4_K_M` + `BGE-small-zh` 表现最佳，直接换卡带即可 | 保持默认底座，按需补充 `anchors.json` 与 `profile.json` |
| **高等数学 / 线代 / 概率论 / 强推导 STEM** | 通用 7B 在多步符号推导、复杂积分与证明题中易跳步或算错；纯文本 Markdown 缺乏公式渲染 | 推理模型替换为 `Qwen2.5-Math-7B-Instruct` 或 `DeepSeek-R1-Distill-Qwen-7B`（GGUF）；前端集成离线 `KaTeX` 渲染 LaTeX 公式；适当提高 `-c 8192` 与大题 `max_tokens` |
| **全英文专业课 / 国际认证（AWS / CKA / CFA）** | `BGE-small-zh` 对英文长尾术语与跨词义改写召回率弱于英文专用向量模型 | 检索模型替换为 `bge-small-en-v1.5`（ONNX 量化，384 维，同步调整 `dim` 与英文查询前缀 `"Represent this sentence for searching relevant passages: "`）；词法层启用英文词干/连字符分词 |
| **中英双语混合技术文档** | `BGE-small-zh` 对常见英文缩写与 CLI 命令已具备较好支持，但纯英文长段语义偏弱 | 可升级为多语言小体积量化模型（如 `bge-m3` 裁剪/量化版或 `multilingual-e5-small` ONNX），并在 `profile.json` 中声明 `embedding_dim` 与 `query_prefix` |
