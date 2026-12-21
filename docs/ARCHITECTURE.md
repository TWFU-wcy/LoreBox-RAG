# LoreBox RAG（知匣）系统架构与核心实现详解

本文档基于 `D:\Project\知匣LoreBox RAG` 目录内的实际源码（`一键启动_AI解题台.bat`、`web/index.html`、`src/ai_solver_v5.js`、`src/app_controller_v5.js`、`src/patch_essay_kb.py`、`src/sync_web_bundle.py`）拆解核心实现机制。

---

## 1. 纯离线单机架构

LoreBox RAG 采用**单二进制服务 + 浏览器端向量计算**的极简离线架构，彻底消除 Python 后端、独立向量数据库与云端 API 依赖：

```text
+-------------------------------------------------------------------+
|  Browser (http://127.0.0.1:8787)                                  |
|  +-- web/index.html (DOM 知识库 3,579 条 + 前端控制器)              |
|  +-- smart_engine_v4 (MMSEG 分词 + BM25/IDF + 强锚点门控 + 极性守卫) |
|  +-- neural_runtime_http (ORT WASM SIMD + BGE-small-zh int8 矩阵) |
|  +-- ai_solver_v5 (多路 RAG 编排 + 拆问流式求解 + 安全 Markdown 渲染) |
+---------------------------+---------------------------------------+
                            | 同源 HTTP (GET /health, POST /v1/chat/completions SSE)
                            v
+-------------------------------------------------------------------+
|  bin/llama-server.exe (b13559, Windows x64 Vulkan)                |
|  - 静态资源托管 (--path web)                                       |
|  - 本地模型推理 (-m models/Qwen2.5-7B-Instruct-Q4_K_M.gguf)        |
|  - 上下文窗口 -c 4096, Flash Attention -fa auto, 仅监听 127.0.0.1  |
+-------------------------------------------------------------------+
```

### 双保险 GPU 检测与降级流程（`一键启动_AI解题台.bat`）
1. **Vulkan 设备探测**：执行 `bin\llama-server.exe --list-devices`，匹配 `NVIDIA` 设备并提取设备标识符（`--device <DEV_NAME>`）与 Vulkan 报告的显存值（`VK_VRAM`）。
2. **`nvidia-smi` 补充校验**：依次尝试 `PATH` 与 `%ProgramFiles%\NVIDIA Corporation\NVSMI\nvidia-smi.exe` 读取 `memory.total`；若机房环境缺失 `nvidia-smi`，自动回退采用 `VK_VRAM`。
3. **显存分级卸载**：
   - `VRAM >= 6500 MB` → `-ngl 99`（全层 GPU 加速，适配 RTX 4060 8GB / NVIDIA T1000 8GB）；
   - `3500 <= VRAM < 6500 MB` → `-ngl 18`（GPU+CPU 混合加速）；
   - 未检测到独显或显存不足 → `-ngl 0`（纯 CPU 模式）。
4. **健康检查与自动兜底**：轮询 `/health` 最长 60 秒；若 GPU 模式启动超时，自动 `taskkill` 并以 `-ngl 0` 纯 CPU 模式重试，保证不闪退。

---

## 2. 混合检索引擎（Lexical + Browser Neural Rerank）

检索层由内嵌在 `web/index.html` 中的两个核心模块协同完成，并通过 `fuseWithNeural` 进行分数归一化融合。

### 2.1 词法检索引擎（`smart_engine_v4`，`createSearchEngine`）
- **例示括号降噪（`preprocessExampleParens`）**：过滤题目中「（如 `fisco-node.service`）」等虚构示例名，仅保留 `.service` → `systemd/systemctl`、`.yaml`、`.sol`、`.conf`、`.ini` 等技术后缀线索，防止虚构文件名污染强锚点。
- **领域分词与符号保留（`tokenize`）**：
  - 英文、数字、CLI 短/长参数（如 `-p`、`--txpool.pricelimit`、`group.1.genesis`、`0.0.0.0:8545`）完整提取并赋高权（`4.2 ~ 5.2`），组合短参数自动拆分（如 `-zxvf`）。
  - 中文采用 **MMSEG 最长正向匹配**，基于按长度降序排列的领域词典 `DOMAIN_DICT` / `ZH_DICT` 切分，避免跨词垃圾 2-gram；仅当整句未命中任何领域词或英文词时才启用低权 bigram 回退（`0.55`）。
  - 区分停用词 `STOPWORDS` 与背景泛词 `BACKGROUND_WORDS`（如「区块链」「节点」「配置」），背景泛词仅贡献低分且**不参与强锚点与多词乘数放大**。
  - **精准同义词扩展（`SYNONYMS`）**：扩展词继承触发词的 `group`，保证锚点归组一致。
- **倒排索引与 IDF 计分**：构建 `postingMap` 与 `docFreq`，IDF 采用平滑公式 $\text{idf} = \ln(1 + N / (1 + \text{df})) + 0.55$。
- **正反动作极性守卫（`ACTION_CONFLICTS` / `computeActionPenalty`）**：针对易混淆的运维互斥动作对建立守卫表：
  - `enable / 开机自启` ↔ `disable / 取消自启`
  - `unmask / 解封` ↔ `mask / 屏蔽服务`
  - `addobserver / addsealer / 扩容` ↔ `removenode / 缩容 / 移出群组`
  - `retain / 保留` ↔ `delete / 级联删除`
  - `allow / 放行` ↔ `deny / 禁止`
  
  当查询仅含其中一侧极性而候选标题命中对立侧时，得分乘以 **`0.55`** 降权；命中同侧标题时乘以 **`1.15`** 加权。同时通过 `detectNegation` 识别否定题干（「错误的是」「严禁」「除外」等），在前端亮起橙色提示并在 Prompt 中强制反向核验。

### 2.2 浏览器端 ONNX WASM 神经语义运行时（`neural_runtime_http`，`createOfflineNeuralEngine`）
- **零 Base64 膨胀的同源并行加载**：通过 `Promise.all` 并行拉取 4 个本地静态资产：`vocab.txt`、`doc_embeddings_int8.bin`（`Int8Array`，`3579 × 512 = 1,832,448 bytes`）、`ort-wasm-simd.wasm` 与 `bge_model_quantized.onnx`。
- **WASM SIMD 推理**：配置 `ort.env.wasm.numThreads = 1`、`proxy = false`、`simd = true`，使用内置 WordPiece 分词器对 `BGE_QUERY_PREFIX + query`（前缀 `"为这个句子生成表示以用于检索相关文章："`，`maxLen = 128`）编码，提取 `[CLS]` 512 维向量并做 L2 归一化。
- **int8 矩阵余弦打分**：直接遍历 `Int8Array` 计算点积并乘以 `1 / 127.0`，在浏览器主线程即可毫秒级完成全部 3,579 条文档的语义相似度计算。若浏览器不支持 WASM，则自动降级为「词法兜底模式」。

### 2.3 混合融合与强锚点门控（`fuseWithNeural`）
1. **分数归一化**：
   - 词法分归一化：$\text{lexNorm} = \min(100,\ (\text{lexScore} / \text{maxLex}) \times 100)$
   - 语义分线性映射：$\text{semNorm} = \max(0,\ (\cos - 0.35) / 0.65 \times 100)$
2. **强锚点门控 + 跨词义语义救援（`gateMult`）**：当查询包含强锚点但候选文档 `anchorHits === 0` 时，按余弦相似度分级放行：
   - $\cos \ge 0.68 \Rightarrow \text{gateMult} = 0.92$（高置信改写救援）
   - $0.60 \le \cos < 0.68 \Rightarrow \text{gateMult} = 0.52$
   - $\cos < 0.60 \Rightarrow \text{gateMult} = 0.16$（强力抑制跨题漂移）
3. **最终融合得分**：
   $$\text{combined} = (0.62 \times \text{lexNorm} + 0.38 \times \text{semNorm}) \times \text{gateMult} \times \text{actionMult}$$

---

## 3. 题型自适应多路 RAG 与分步流式作答（`src/ai_solver_v5.js`）

### 3.1 选择题：选项级多路并行 RAG（`collectRagEvidence`）
针对「以下说法错误的是？」等空题干选择题，单路全文检索往往无法覆盖 4 个分属不同知识点的选项：
1. 调用 `engine.parseQuestionOptions` 拆分题干与 `A/B/C/D` 选项，并通过 `isGenericStem` 过滤无信息量的空题干；若题干非空且长度 $\le 45$，自动拼接为 `题干 + 选项文本`。
2. 调用 `neuralEngine.encodeBatchAndScore(queries)` 批量完成所有分支的 BGE 编码与相似度计算，再逐分支执行词法+语义融合。
3. **三轮去重选证**（默认上限 `maxEvidence = 6`，字符预算 `charBudget = 2500`，单条截断 `420` 字）：
   - 第 1 轮：题干分支优先取 Top-2（若有）；
   - 第 2 轮：每个选项分支保底各取 Top-1，确保 A/B/C/D 选项级全覆盖；
   - 第 3 轮：剩余名额按所有分支融合分降序补齐。

### 3.2 综合大题：按小问自动拆路 RAG + 逐小问分步流式作答
针对多小问综合分析题（通常跨越多个知识点且容易触发单次长输出截断或复读）：
1. **小问结构化解析（`parseEssaySubQuestions`）**：
   - 先扫描全部 ```` ```...``` ```` 代码块区间，**跳过代码块内的所有序号**（防止 Solidity/Shell 注释中的 `1. / 2.` 被误拆）。
   - 按优先级依次匹配从 `1` 开始严格递增的编号序列：
     1. 中文/英文括号：`（1）（2）` / `(1)(2)`
     2. 圆圈编号：`①②③`
     3. 中文问号标识：`第1问` / `第一问` / `问题1`
     4. 行首编号：`1.` / `1、` / `1)` / `1）`
   - 若输入含 `A.` + `B.` 选择项特征（`isChoiceLike`），强制返回 `null`，绝不误拆选择题。
2. **背景锚点压缩（`extractBackgroundAnchors`）**：剔除题干中的长代码块，用正则提取最多 8 个核心技术实体（如 `FISCO BCOS`、`PBFT`、`build_chain.sh`、`group.1.genesis`、`storage`、`gasLimit` 等），与每小问文本拼接，避免长日志或合约代码淹没小问检索关键词。
3. **单次批量 BGE 编码 + 全局共享 `[证据k]`（`collectSubQuestionRagEvidence`）**：
   - 一次调用 `encodeBatchAndScore` 编码全部小问查询；
   - 每小问独立选取最多 `maxPerSub = 3` 条证据（字符预算 `1350`，单条截断 `440` 字）；
   - 通过 `globalByIdx` 对跨小问复用的同一条原文分配**唯一的全局 `evidenceId`**（如 `[证据1 · 来自第1问/第2问]`），前端统一渲染可点击证据芯片，点击即可精准定位并高亮下方原文。
4. **逐小问顺序流式求解（`solveEssayStepByStep`）**：
   - 为每小问构造独立上下文（`buildSubQuestionMessages`，题干背景截断上限 1100 字 + 本小问专属证据），依次调用 `streamSolve`；
   - 每小问使用 `### 第 i 问 <label> <摘要>` 分节，经 `renderMarkdownSafe` 渲染为 `.ai-subq-hd` 标题条；
   - 支持 `activeRunId` 与 `AbortController` 竞态隔离：用户粘贴新题或点击停止时立即中断当前 SSE 流。

---

## 4. 推理稳定性控制

针对 7B 量化模型在 `-c 4096` 上下文下的长文本退化与参数复读问题，推理层在 `ai_solver_v5.js` 中实施两项硬控制：

| 题型（`qType`） | `resolveMaxTokens` 上限 | 适用场景 |
| --- | --- | --- |
| `choice` / `tf` / `blank` | **512** | 单选/多选、判断、填空（快出结论，防冗长） |
| `error` / `qa` | **768** | 报错排查、常规问答 |
| `essay_sub` | **700** | 多小问综合大题的**单小问**独立流式预算 |
| `essay` | **1600** | 未拆出多小问的单问综合大题 |
| 默认回退 | **640** | 其他未分类输入 |

采样与防复读参数：
- `temperature: 0.1`、`top_p: 0.85`：保证客观题与命令参数输出的确定性；
- **`repeat_penalty: 1.12` + `frequency_penalty: 0.2`**：实测可有效阻断 7B 模型在生成 `geth` / `build_chain.sh` / `kubectl` 等长 CLI 命令时陷入短参数循环复读。

---

## 5. 大题踩分点 Prompt 与防误判红线

`buildEssayScoringRules()` 为大题与逐小问模式注入三条硬性规则：

1. **动作词逐项回应**：要求按题干全部动作词（给出命令、列出检查项、写出公式与计算依据、对比异同、指出漏洞/根因、给出修复代码/配置）分条踩分作答，不漏项、不写套话。
2. **严禁编造证据外 CLI 短参数**：涉及 `geth` / `build_chain.sh` / `peer` / `kubectl` / `docker` / `openssl` / `console` 等命令时，优先严格复用【参考证据】中的完整命令；次要参数不确定时仅写确定核心参数并文字说明，禁止臆造 `-x -y -z`。
3. **高频防误判红线**：
   - **Solidity 重入攻击 CEI 判定铁律**：仅当合约存在向外部地址转账或外部调用（`.call` / `transfer` / `send` / 调用外部合约）且状态更新在外部调用之后（违反 Checks-Effects-Interactions）时，才可判重入；**无外部调用严禁误判为重入**，应转向排查权限控制、循环写 `storage` 耗 Gas（应改 `memory` 局部变量缓存）、整数溢出或未检查返回值。
   - **单笔交易 `gasLimit` 计算铁律**：`gasLimit = estimateGas × 1.2 ~ 1.5`（且不超过区块 `blockGasLimit`），**严禁将单笔 `gasLimit` 与区块剩余 Gas 相加**，且不混淆 `gasLimit` 与 `gasPrice`。
   - **共识容错计算规范**：强制先列公式再代入数字逐步计算（PBFT $N \ge 3f+1$、$\text{Quorum}=2f+1$、最多停 $f=\lfloor(N-1)/3\rfloor$；Raft/etcdraft 仅防 CFT 崩溃故障不防拜占庭，$N \ge 2f+1$、最多停 $f=\lfloor(N-1)/2\rfloor$）。

---

## 6. BGE int8 增量向量补盲机制（`src/patch_essay_kb.py`）

当知识库需要针对高频盲区进行增量扩充时，无需全量重算 3,571 条历史向量：

1. **幂等 HTML 补丁**：通过 `<!-- ESSAY_HIGHFREQ_NAV_START/END -->` 与 `<!-- ESSAY_HIGHFREQ_KB_START/END -->` 注释锚点，向 `web/index.html` 注入「模块 55：大题高频专题与模板速查（补盲专区）」（8 条大题高频条目），确保重复执行不产生脏数据。
2. **DOM-向量严格对齐校验**：解析 `#mainContent .module-card [data-searchable='1']` 精确提取基础条目数，核对 `doc_embeddings_int8.bin` 字节数是否为 `512` 的整数倍且行数一致，否则中止写入。
3. **编码空间一致性门控**：使用本地 `web/assets/bge_model_quantized.onnx` 与与前端完全同构的 `wordpiece_tokenize` 重新编码条目 `#0`，与原向量库第 0 行计算余弦相似度；仅当相似度 $\ge 0.90$（实测 **`0.9815`**）才允许增量追加，彻底防止分词或模型版本差异导致向量空间错位。
4. **int8 量化追加与探针回归**：对新增 8 条执行 $\text{clip}(\text{rint}(v \times 127), -127, 127)$ 量化并 `vstack` 写回 `doc_embeddings_int8.bin`（3,571 → 3,579 行），最后自动运行 6 组大题查询探针验证目标条目召回排名（实测 5 组 Top-1、1 组 Top-2）。
