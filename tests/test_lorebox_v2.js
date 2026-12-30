// LoreBox RAG 全面单元测试与知识库完整性校验套件
const fs = require("fs");
const path = require("path");
const { createLexicalEngine } = require("../web/js/lexical_engine.js");
const { createRagSolver } = require("../web/js/rag_solver.js");

const BASE = path.join(__dirname, "..");

function assert(cond, msg) {
  if (!cond) {
    console.error("[FAIL]", msg);
    process.exit(1);
  }
}

// 1. 校验知识库注册表结构（不绑定具体业务知识库）
const indexJson = JSON.parse(fs.readFileSync(path.join(BASE, "web", "knowledges_index.json"), "utf8"));
assert(indexJson.schemaVersion === 2, "schemaVersion should be 2");
assert(typeof indexJson.defaultPack === "string" && indexJson.defaultPack.length > 0, "defaultPack should be non-empty string");
assert(Array.isArray(indexJson.packs) && indexJson.packs.length >= 1, "at least 1 pack registered");
assert(indexJson.packs.some((p) => p.id === indexJson.defaultPack), "defaultPack should exist in packs");

// 使用内联占位符数据，避免单元测试依赖私有完整知识库或示例知识库
const profile = {
  schemaVersion: 2,
  rolePrompt: "你是 LoreBox（知匣）离线知识库助手（测试占位符）。",
  coreRules: ["1. 优先依据【参考证据】作答。"],
  essayRules: ["严禁误判为重入漏洞"],
  enableStudyPipeline: true,
  suggestedPrompts: []
};
const anchors = {
  schemaVersion: 2,
  backgroundWords: [],
  domainDict: ["txpool.pricelimit", "enable_consensus=false", "grep -v grep", "deploy", "观察节点", "交易池", "智能合约"],
  synonyms: [],
  actionConflicts: [],
  exampleParenHints: [],
  backgroundAnchorPatterns: [],
  genericStemNoise: []
};
const placeholderItems = [
  {
    id: "p0",
    modId: "m1",
    cat: "ops",
    mod: "占位符模块A",
    sec: "节点参数",
    stype: "block",
    title: "交易池最低价格参数",
    text: "启动私有链时可通过 --txpool.pricelimit 0 允许免费交易进入交易池。"
  },
  {
    id: "p1",
    modId: "m1",
    cat: "ops",
    mod: "占位符模块A",
    sec: "合约部署",
    stype: "block",
    title: "控制台部署合约命令",
    text: "在控制台执行 deploy <ContractName> 命令部署智能合约。"
  },
  {
    id: "p2",
    modId: "m2",
    cat: "ops",
    mod: "占位符模块B",
    sec: "观察节点",
    stype: "block",
    title: "观察节点配置",
    text: "观察节点在群组配置中设置 enable_consensus=false 并归属主群组。"
  },
  {
    id: "p3",
    modId: "m2",
    cat: "ops",
    mod: "占位符模块B",
    sec: "运维验证",
    stype: "block",
    title: "进程与日志检查",
    text: "使用 ps -ef | grep node | grep -v grep 检查进程，并在日志中 grep connected 与 +++。"
  }
];

// 2. 校验通用词法引擎（带占位符 anchors）
const lexOps = createLexicalEngine(placeholderItems, anchors);
const r1 = lexOps.search("私有链 --txpool.pricelimit 0 允许免费交易入池", { maxResults: 5 });
assert(r1.results.length > 0, "placeholder lexical search should hit");
assert(r1.results[0].item.text.includes("txpool.pricelimit"), "top hit should mention txpool.pricelimit");

// 3. 校验 RRF 混合融合（模拟余弦数组）
const fakeCos = new Float32Array(placeholderItems.length);
fakeCos[r1.results[0].idx] = 0.88;
const fused = lexOps.fuseWithNeural("私有链 --txpool.pricelimit 0", r1, fakeCos, { maxResults: 5 });
assert(fused.neuralUsed === true && fused.results.length > 0, "RRF fusion works");
assert(fused.results[0].idx === r1.results[0].idx, "RRF keeps high-agreement top result");

// 4. 校验零词典通用模式（无 anchors.json 也能精准检索任意新领域知识）
const sampleItems = [
  { id: "k0", modId: "m1", cat: "docs", mod: "烹饪手册", sec: "红烧肉", stype: "block", title: "红烧肉炒糖色", text: "冰糖小火慢炒至枣红色，下五花肉翻炒上色后加料酒生抽。" },
  { id: "k1", modId: "m1", cat: "docs", mod: "烹饪手册", sec: "清蒸鲈鱼", stype: "block", title: "清蒸鲈鱼时间", text: "水开上锅大火蒸 8 分钟，关火虚蒸 2 分钟，淋蒸鱼豉油和热油。" }
];
const lexGeneric = createLexicalEngine(sampleItems, null);
const rg = lexGeneric.search("清蒸鲈鱼蒸几分钟", { maxResults: 2 });
assert(rg.results.length >= 1 && rg.results[0].id === "k1", "zero-anchor generic lexical mode should hit k1");

// 5. 校验 RAG 编排器：大题拆问 + 代码块保护 + 选择题不误拆
const solver = createRagSolver({ baseUrl: "", contextWindow: 8192 });
const qEssay = [
  "给出以下 Solidity 合约：",
  "```solidity",
  "// 1. 注释编号不应被拆分",
  "// 2. 另一个注释编号",
  "for (uint i = 0; i < arr.length; i++) { total += arr[i]; }",
  "```",
  "（1）该合约是否存在重入漏洞？为什么？",
  "（2）指出其 Gas 消耗问题并给出优化方案。"
].join("\n");
const parsedEssay = solver.parseEssaySubQuestions(qEssay);
assert(parsedEssay && parsedEssay.subQuestions.length === 2, "essay split ignores code fence numbers");

const qChoice = "以下关于 etcdraft 共识说法错误的是？\nA. 属于 CFT 容错\nB. 最多容忍 f=(N-1)/2 宕机\nC. 可以防御拜占庭作恶节点\nD. 3节点最少需2节点在线";
assert(solver.parseEssaySubQuestions(qChoice) === null, "choice must not split as essay");
assert(solver.detectQuestionType(qChoice, "auto", profile) === "choice", "choice detected");

// 6. 校验无知识库纯本地模型对话 Prompt（单轮）与 RAG 单轮 Prompt
const pureMsgs = solver.buildMessages("帮我写个 bash 脚本", "qa", null, null);
assert(pureMsgs.length === 2 && pureMsgs[0].content.includes("纯本地模型对话模式") && pureMsgs[1].role === "user", "pure chat single-turn mode works");
const ragMsgs = solver.buildMessages("etcdraft 容错公式", "qa", { evidence: [{ evidenceId: 1, from: "测试", snippet: "f=(N-1)/2" }], isNegated: false }, profile);
assert(ragMsgs.length === 2 && ragMsgs[0].role === "system" && ragMsgs[1].role === "user", "RAG single-turn mode works");

// 7. 校验 profile.json 驱动 Prompt 注入
const subMsgs = solver.buildSubQuestionMessages(
  parsedEssay.background,
  parsedEssay.subQuestions[0],
  [{ evidenceId: 1, snippet: "[测试] storage 写操作消耗 20000 gas" }],
  1,
  2,
  profile
);
assert(subMsgs[0].content.includes("严禁误判为重入"), "profile essayRules injected");

// 8. 校验动态上下文安全护栏 resolveMaxTokens
const hugeMsg = [{ role: "user", content: "测".repeat(9000) }];
const safeMax = solver.resolveMaxTokens("essay", 1600, hugeMsg);
assert(safeMax <= 1600 && safeMax >= 256, `dynamic context guard clamps maxTokens safely (got ${safeMax})`);

// 9. 校验增强版安全 Markdown 渲染（表格 + 列表 + 流式未闭合代码块 + 可点击证据标签）
const mdSample = [
  "### 第 1 问 测试",
  "- 要点一 [证据1] **【结论】推荐选 C**",
  "",
  "| 共识 | 模型 |",
  "| --- | --- |",
  "| PBFT | BFT |",
  "",
  "```bash",
  "echo streaming_unclosed"
].join("\n");
const rendered = solver.renderMarkdownSafe(mdSample);
assert(rendered.includes("ai-subq-hd"), "heading rendered");
assert(rendered.includes('data-ev-num="1"'), "clickable evidence button rendered");
assert(rendered.includes("ai-verdict"), "verdict badge rendered");
assert(rendered.includes("md-table"), "markdown table rendered");
assert(rendered.includes("md-list"), "markdown list rendered");
assert(rendered.includes("md-code-wrap streaming"), "unclosed streaming code block rendered cleanly");

// 10. 校验新版轻量化前端壳 web/index.html
const newIndexHtml = fs.readFileSync(path.join(BASE, "web", "index.html"), "utf8");
assert(Buffer.byteLength(newIndexHtml, "utf8") < 15000, "new web/index.html should be lightweight (<15KB)");
assert(newIndexHtml.includes("./js/lexical_engine.js") && newIndexHtml.includes("./js/app.js"), "modular scripts loaded");

// 11. 校验两级分点长问结构拆分（题目一/二/三 + 嵌套 1. 2. 3.）与局部上下文保留
const multiSectionCase = [
  "背景材料：基于 FISCO BCOS 搭建联盟链，A、B、C、D 参与 group1，仅 A 和 C 参与 group2，每个参与方部署 2 个节点。",
  "题目一：群组网络搭建与启动配置（8分）",
  "1. ipconf 中节点条目总数是多少？同时属于 group1 和 group2 的节点有多少个？",
  "2. 写出 build_chain.sh 命令（需体现 -l 与 -p 端口起始值）。",
  "3. 启动所有节点的命令是什么？仅启动 A 的节点如何操作？",
  "题目二：节点同步故障排查（7分）",
  "新增节点日志出现：Request missing predecessor / Drop duplicate block (block num=1)。",
  "1. 指出该节点无法同步的直接原因。",
  "2. 分析可能导致该现象的根因并给出排查方法。",
  "题目三：智能合约部署与调用（5分）",
  "需在 group1 部署 CreditRecord.sol 合约。",
  "1. 写出使用 FISCO BCOS 控制台 (console) 部署该合约的完整命令。",
  "2. 调用 registerCredit(address,uint256) 的控制台命令。"
].join("\n");
const parsedMulti = solver.parseEssaySubQuestions(multiSectionCase);
assert(parsedMulti && parsedMulti.subQuestions.length === 7, `expected 7 sub-questions, got ${parsedMulti ? parsedMulti.subQuestions.length : 0}`);
assert(parsedMulti.subQuestions[3].sectionContext.includes("Request missing predecessor"), "section 2 log preserved on sub-question 4");
assert(parsedMulti.subQuestions[5].sectionContext.includes("CreditRecord.sol"), "section 3 context preserved on sub-question 6");
const m3Msg = solver.buildSubQuestionMessages(parsedMulti.background, parsedMulti.subQuestions[3], [], 4, 7, profile);
assert(m3Msg[1].content.includes("【本大题补充背景/日志】") && m3Msg[1].content.includes("Request missing predecessor"), "sectionContext injected into sub-question prompt");

// 验证 题目三·1 检索能否命中控制台 deploy 命令
const qDeploy = lexOps.search("控制台 console 部署合约 CreditRecord deploy 命令", { maxResults: 5 });
assert(qDeploy.results.some((r) => /deploy\s+</i.test(r.item.text || "")), "console deploy command retrieved from placeholder KB");

// 12. 校验无数字编号、仅按末尾分值（X 分）标注的多大题拆分与新增运维条目检索
const scoreTaggedCase = [
  "背景：基于 FISCO BCOS 搭建学历存证联盟链，高校 A、B、C、D 参与主群组，仅 A、C 参与微证书群组，教育厅作为观察节点同步主群组数据，部署在 server1(192.168.10.11) 和 server2(192.168.10.12)。",
  "第一题：网络规划与节点配置（8 分）",
  "设计群组划分方案：需要创建几个群组？各群组分别包含哪些机构的节点？（2 分）",
  "若使用 build_chain.sh 生成配置，请写出 ipconf 文件的核心内容。（4 分）",
  "教育厅节点作为观察节点，在配置上应该怎样区别于其他共识节点？（2 分）",
  "第二题：节点启动与状态验证（7 分）",
  "假设节点目录位于 /root/fisco/nodes/192.168.10.11。",
  "写出启动该服务器所有节点的命令。（1 分）",
  "写出查看 FISCO BCOS 节点进程是否正常运行的命令。（2 分）",
  "写出查看 node0 日志中连接状态（connected）的命令。（2 分）",
  "写出查看 node0 日志中共识状态（+++ 标识）的命令。（2 分）"
].join("\n");
const parsedScore = solver.parseEssaySubQuestions(scoreTaggedCase);
assert(parsedScore && parsedScore.subQuestions.length === 7, `expected 7 score-tagged sub-questions, got ${parsedScore ? parsedScore.subQuestions.length : 0}`);
assert(parsedScore.subQuestions[3].sectionContext.includes("/root/fisco/nodes/192.168.10.11"), "section 2 path context preserved on score-tagged sub-questions");

const qObserver = lexOps.search("观察节点 enable_consensus=false 归属主群组", { maxResults: 5 });
assert(qObserver.results.some((r) => /enable_consensus=false/.test(r.item.text || "")), "observer config retrieved from placeholder KB");
const qGrep = lexOps.search("查看节点进程 grep -v grep connected +++ 日志", { maxResults: 5 });
assert(qGrep.results.some((r) => /grep -v grep/.test(r.item.text || "")), "standard process/log check command retrieved from placeholder KB");

console.log("[ALL 12 LOREBOX TESTS PASSED]");

// --- v0.4.3 审查回归测试（词法容错、选项解析、子串召回、弱命中过滤、长问题保证据、SSE 错误/尾行/超时） ---
(async function runRegressionTests() {
  // 13. 畸形知识库条目与畸形 anchors 不崩溃
  const dirtyLex = createLexicalEngine(
    [null, undefined, "bad", { id: 123, title: null, text: "正常文本测试 docker compose", mod: 99, sec: null }],
    { stopwords: "not-array", domainDict: [null, 123, "docker"], synonyms: ["bad"], actionConflicts: [{}], exampleParenHints: [{ pattern: "[", clues: "bad" }] }
  );
  const rd = dirtyLex.search("docker compose", { maxResults: 3 });
  assert(rd.results.length >= 1, "dirty KB & anchors should not crash");

  // 14. 同行选项、跨行续行、E/F 选项解析
  const inlineOpts = dirtyLex.parseQuestionOptions("下列哪项正确？ A. 甲方案 B. 乙方案 C. 丙方案 D. 丁方案");
  assert(inlineOpts && inlineOpts.options.length === 4, `expected 4 inline options, got ${inlineOpts ? inlineOpts.options.length : 0}`);
  assert(inlineOpts.options[0].text === "甲方案" && inlineOpts.options[3].text === "丁方案", "inline option text parsed accurately");

  const multiOpts = dirtyLex.parseQuestionOptions([
    "以下哪些选项符合规范？（多选）",
    "A. 第一项内容",
    "   这是第一项的续行说明",
    "B. 第二项",
    "C. 第三项",
    "D. 第四项",
    "E. 第五项",
    "F. 第六项"
  ].join("\n"));
  assert(multiOpts && multiOpts.options.length === 6, `expected 6 options A-F, got ${multiOpts ? multiOpts.options.length : 0}`);
  assert(multiOpts.options[0].text.includes("续行说明"), "multiline option continuation preserved");
  assert(multiOpts.options[4].key === "E" && multiOpts.options[5].key === "F", "E/F options preserved");
  assert(solver.detectQuestionType("请判断：A. 正确说法 B. 错误说法", "auto", profile) === "choice", "inline choice detected by solver");

  // 15. 子串命中不丢失：《Dockerfile详解》在存在独立词 docker 的文档时仍可召回
  const subLex = createLexicalEngine([
    { id: "d0", modId: "m1", cat: "ops", mod: "容器", sec: "镜像", stype: "block", title: "Docker 基础", text: "使用 docker ps 查看运行中容器。" },
    { id: "d1", modId: "m1", cat: "ops", mod: "容器", sec: "镜像", stype: "block", title: "Dockerfile详解", text: "编写构建脚本时常用 FROM、RUN、COPY 指令。" }
  ], null);
  const subRes = subLex.search("docker", { maxResults: 5 });
  assert(subRes.results.some((r) => r.id === "d1"), "substring match Dockerfile详解 must be recalled for query 'docker'");
  assert(subRes.results[0].id === "d0", "exact word boundary match still ranks above substring match");

  // 16. 弱命中证据过滤（无关问题不得硬凑成证据）
  const weakRag = await solver.collectRagEvidence("今天中午西红柿炒鸡蛋放多少盐合适", subLex, null, [
    { id: "d0", title: "Docker 基础", text: "使用 docker ps 查看容器。" },
    { id: "d1", title: "Dockerfile详解", text: "编写构建脚本。" }
  ]);
  assert(weakRag.evidence.length === 0, `unrelated query should yield 0 evidence, got ${weakRag.evidence.length}`);
  assert(weakRag.neuralUsed === false && weakRag.neuralDegraded === false, "pure lexical reports neuralUsed=false");

  // 17. 超长问题溢出上下文时保住证据，且绝不误导「未检索到高相关原文」
  const longSolver = createRagSolver({ baseUrl: "", contextWindow: 2048 });
  const hugeQ = "请结合下列背景分析问题：".repeat(320);
  const msgsLong = longSolver.buildMessages(hugeQ, "qa", {
    evidence: [{ evidenceId: 1, from: "全文", snippet: "核心事实：监听端口默认是 8787。" }],
    isNegated: false
  }, profile);
  assert(!msgsLong[1].content.includes("未检索到高相关原文"), "long query must never falsely report no evidence found");
  assert(msgsLong[1].content.includes("8787") || msgsLong[1].content.includes("上下文空间不足"), "must preserve evidence or honestly explain context limit");

  // 18. Mock fetch 测试 SSE 尾行无换行、error 字段、finish_reason、空回答与空闲超时
  const origFetch = global.fetch;
  function makeSseStream(chunks) {
    let idx = 0;
    return {
      ok: true,
      status: 200,
      body: {
        getReader() {
          return {
            async read() {
              if (idx >= chunks.length) return { done: true, value: undefined };
              const c = chunks[idx++];
              if (c instanceof Promise) return await c;
              return { done: false, value: new TextEncoder().encode(c) };
            }
          };
        }
      }
    };
  }
  try {
    // 18a. 尾行无换行不丢 token + finish_reason 透出
    global.fetch = async () => makeSseStream([
      'data: {"choices":[{"delta":{"content":"你好"}}]}\n',
      'data: {"choices":[{"delta":{"content":"世界"},"finish_reason":"length"}]}'
    ]);
    const rOk = await longSolver.streamSolve({ qType: "qa", messages: [{ role: "user", content: "hi" }] });
    assert(rOk.text === "你好世界", `last SSE line without newline must not be dropped, got ${JSON.stringify(rOk.text)}`);
    assert(rOk.finishReason === "length", `finishReason should be preserved, got ${rOk.finishReason}`);

    // 18b. SSE error 字段必须抛错（中文提示，原始英文放 err.detail）
    global.fetch = async () => makeSseStream([
      'data: {"error":{"message":"context overflow"}}\n'
    ]);
    let threwErr = false;
    try { await longSolver.streamSolve({ qType: "qa", messages: [{ role: "user", content: "hi" }] }); } catch (e) {
      threwErr = /[\u4e00-\u9fa5]/.test(e.message) && e.detail && e.detail.includes("context overflow");
    }
    assert(threwErr, "SSE error payload must throw Chinese error with raw detail attached");

    // 18c. 空回答必须抛错而非当成功
    global.fetch = async () => makeSseStream(['data: [DONE]\n']);
    let threwEmpty = false;
    try { await longSolver.streamSolve({ qType: "qa", messages: [{ role: "user", content: "hi" }] }); } catch (e) { threwEmpty = true; }
    assert(threwEmpty, "empty completion must throw");

    // 18d. 流式空闲超时必须抛 TimeoutError
    global.fetch = async () => makeSseStream([new Promise(() => {})]);
    let threwTimeout = false;
    try {
      await longSolver.streamSolve({ qType: "qa", messages: [{ role: "user", content: "hi" }], idleTimeoutMs: 60 });
    } catch (e) {
      threwTimeout = e.name === "TimeoutError";
    }
    assert(threwTimeout, "stalled stream must throw TimeoutError");
  } finally {
    global.fetch = origFetch;
  }

  // 19. 真取消：streamSolve 调用 abort() 立即掐断 fetch signal + reader.cancel + 不等 idleTimeout + 不再冒字
  const origFetch19 = global.fetch;
  try {
    let capturedSignal = null;
    let readerCancelled = false;
    let deltasAfterAbort = 0;
    let abortedFlag = false;
    const cancelSolver = createRagSolver({ baseUrl: "", contextWindow: 4096 });
    global.fetch = async (_url, opts) => {
      capturedSignal = opts && opts.signal;
      let reads = 0;
      return {
        ok: true,
        status: 200,
        body: {
          getReader() {
            return {
              cancel() {
                readerCancelled = true;
                return Promise.resolve();
              },
              releaseLock() {},
              async read() {
                reads++;
                if (reads === 1) {
                  return { done: false, value: new TextEncoder().encode('data: {"choices":[{"delta":{"content":"第一段"}}]}\n') };
                }
                return new Promise(() => {});
              }
            };
          }
        }
      };
    };
    const t0 = Date.now();
    const pStream = cancelSolver.streamSolve({
      qType: "qa",
      messages: [{ role: "user", content: "hi" }],
      idleTimeoutMs: 5000,
      onDelta: () => {
        if (abortedFlag) deltasAfterAbort++;
        else {
          abortedFlag = true;
          cancelSolver.abort();
        }
      }
    });
    let gotAbort = false;
    try {
      await pStream;
    } catch (e) {
      gotAbort = e && e.name === "AbortError";
    }
    const elapsed = Date.now() - t0;
    assert(gotAbort, "streamSolve abort() must reject with AbortError");
    assert(capturedSignal && capturedSignal.aborted === true, "fetch AbortSignal must be aborted immediately");
    assert(readerCancelled === true, "stream reader.cancel() must be called on abort");
    assert(elapsed < 500, `abort must finish promptly (<500ms), took ${elapsed}ms`);
    assert(deltasAfterAbort === 0, `no onDelta may fire after abort, got ${deltasAfterAbort}`);
    console.log("[OK] 19. streamSolve real abort (signal + reader.cancel + prompt finish)");
  } finally {
    global.fetch = origFetch;
  }

  // 20. 检索阶段取消 & 分步长问中途取消不启动后续小问
  {
    const retCtrl = new AbortController();
    const hangingNeural = {
      isReady: () => true,
      encodeBatchAndScore: (_qs, opts) => new Promise((_resolve, reject) => {
        if (opts && opts.signal) {
          opts.signal.addEventListener("abort", () => {
            const ae = new Error("Aborted");
            ae.name = "AbortError";
            reject(ae);
          }, { once: true });
        }
      })
    };
    const retSolver = createRagSolver({ baseUrl: "", contextWindow: 4096 });
    const tRet = Date.now();
    setTimeout(() => retCtrl.abort(), 15);
    let retAborted = false;
    try {
      await retSolver.collectRagEvidence("测试检索取消 docker", subLex, hangingNeural, placeholderItems, { signal: retCtrl.signal });
    } catch (e) {
      retAborted = e && e.name === "AbortError";
    }
    assert(retAborted && (Date.now() - tRet) < 500, "collectRagEvidence must propagate AbortError without swallowing/degrading");

    const subCtrl = new AbortController();
    setTimeout(() => subCtrl.abort(), 15);
    let subRetAborted = false;
    try {
      await retSolver.collectSubQuestionRagEvidence(
        { background: "", subQuestions: [{ label: "1.", text: "第一问" }, { label: "2.", text: "第二问" }] },
        subLex, hangingNeural, placeholderItems, { signal: subCtrl.signal }
      );
    } catch (e) {
      subRetAborted = e && e.name === "AbortError";
    }
    assert(subRetAborted, "collectSubQuestionRagEvidence must propagate AbortError without swallowing/degrading");

    let startedSubCount = 0;
    const origFetch2 = global.fetch;
    global.fetch = async () => makeSseStream([
      'data: {"choices":[{"delta":{"content":"小问内容"}}]}\n',
      'data: [DONE]\n'
    ]);
    try {
      const stepCtrl = new AbortController();
      let stepAborted = false;
      try {
        await retSolver.solveEssayStepByStep({
          ragResult: {
            background: "",
            subQuestions: [{ label: "1.", text: "第一问内容" }, { label: "2.", text: "第二问内容" }],
            subEvidenceLists: [[], []]
          },
          profile,
          signal: stepCtrl.signal,
          onSubStart: (cur) => { startedSubCount = cur; },
          onDelta: () => { stepCtrl.abort(); }
        });
      } catch (e) {
        stepAborted = e && e.name === "AbortError";
      }
      assert(stepAborted && startedSubCount === 1, `solveEssayStepByStep must stop before sub-question 2 (started=${startedSubCount})`);
    } finally {
      global.fetch = origFetch2;
    }
    console.log("[OK] 20. retrieval cancellation & essay step-by-step abort");
  }

  // 21. neural_client.js：abort() 立即拒绝 AbortError 并向 Worker 发送 CANCEL 消息
  {
    const { createNeuralClient } = require("../web/js/neural_client.js");
    const sentMsgs = [];
    const origWorker = global.Worker;
    const origWasm = global.WebAssembly;
    global.Worker = function FakeWorker() {
      this.onmessage = null;
      this.onerror = null;
      this.postMessage = (msg) => {
        sentMsgs.push(msg);
        if (msg.type === "INIT") {
          setImmediate(() => this.onmessage && this.onmessage({ data: { id: msg.id, ok: true, result: { ok: true } } }));
        } else if (msg.type === "LOAD_VECTORS") {
          setImmediate(() => this.onmessage && this.onmessage({ data: { id: msg.id, ok: true, result: { docCount: 4, dim: 512 } } }));
        }
        // ENCODE_BATCH 刻意不回包，等待 CANCEL
      };
    };
    global.WebAssembly = {};
    try {
      const nc = createNeuralClient({ workerUrl: "fake.js" });
      await nc.init();
      await nc.loadPackVectors("p1", "vec.bin", 512, "");
      const ncCtrl = new AbortController();
      const tNc = Date.now();
      const pBatch = nc.encodeBatchAndScore(["q1", "q2"], { signal: ncCtrl.signal });
      setTimeout(() => ncCtrl.abort(), 15);
      let ncAborted = false;
      try {
        await pBatch;
      } catch (e) {
        ncAborted = e && e.name === "AbortError";
      }
      const batchMsg = sentMsgs.find((m) => m.type === "ENCODE_BATCH");
      const cancelMsg = sentMsgs.find((m) => m.type === "CANCEL");
      assert(ncAborted && (Date.now() - tNc) < 500, "neural_client encodeBatchAndScore must reject AbortError promptly");
      assert(batchMsg && cancelMsg && cancelMsg.payload && cancelMsg.payload.targetId === batchMsg.id, "CANCEL message must carry matching targetId");
    } finally {
      global.Worker = origWorker;
      global.WebAssembly = origWasm;
    }
    console.log("[OK] 21. neural_client AbortSignal sends CANCEL to Worker");
  }

  console.log("[ALL 21 LOREBOX TESTS PASSED]");

  // --- v0.4.4 全面审核回归测试（冻结对象、小写/全角/断号选项、否定题、弱命中、四选项配额、长问题双旁路、分小问截断、Worker/Client 竞态与超时、app.js 状态机与跨包证据隔离） ---

  // 22. frozen items in createLexicalEngine must not throw or mutate input
  {
    const frozenItems = Object.freeze([
      Object.freeze({ id: "f1", modId: "m1", cat: "ops", mod: "模块", sec: "节", stype: "block", title: "冻结标题", text: "这里测试冻结对象 docker network ls 命令" })
    ]);
    const frozenLex = createLexicalEngine(frozenItems, null);
    const rf = frozenLex.search("docker network", { maxResults: 3 });
    assert(rf.results.length === 1 && rf.results[0].id === "f1", "frozen items search should succeed");
    assert(!Object.prototype.hasOwnProperty.call(frozenItems[0], "_allLower"), "frozen item must not be mutated");
    console.log("[OK] 22. frozen items shallow-copied safely");
  }

  // 23. lowercase & fullwidth options + missing C must not merge D into B + a.txt not misparsed
  {
    const lcOpts = dirtyLex.parseQuestionOptions("请选择：a. 甲方案 b. 乙方案 c. 丙方案 d. 丁方案");
    assert(lcOpts && lcOpts.options.length === 4, `lowercase options expected 4, got ${lcOpts ? lcOpts.options.length : 0}`);
    assert(lcOpts.options[0].key === "A" && lcOpts.options[3].key === "D" && lcOpts.options[3].text === "丁方案", "lowercase option keys normalized");
    assert(solver.detectQuestionType("请选择：a. 甲方案 b. 乙方案", "auto", profile) === "choice", "solver detects lowercase options as choice");

    const fwOpts = dirtyLex.parseQuestionOptions("请选择：\nＡ．全角一\nＢ．全角二\nＣ．全角三");
    assert(fwOpts && fwOpts.options.length === 3 && fwOpts.options[0].key === "A" && fwOpts.options[2].text === "全角三", "fullwidth options parsed");
    assert(solver.detectQuestionType("请选择：Ａ．全角一 Ｂ．全角二", "auto", profile) === "choice", "solver detects fullwidth options as choice");

    const gapOpts = dirtyLex.parseQuestionOptions("下列哪项：\nA. 甲内容\nB. 乙内容\nD. 丁内容不应并入B");
    assert(gapOpts && gapOpts.options.length === 2, `gap C should stop at B, got ${gapOpts ? gapOpts.options.length : 0}`);
    assert(!gapOpts.options[1].text.includes("丁内容"), `D text must not merge into B: ${gapOpts.options[1].text}`);

    assert(dirtyLex.parseQuestionOptions("请检查文件 a.txt 和配置 b.1 是否存在") === null, "filenames a.txt / b.1 must not parse as options");
    console.log("[OK] 23. lowercase/fullwidth options & sequence-break isolation");
  }

  // 24. negation detection expansion + position guard + sub-question negation hint
  {
    assert(dirtyLex.detectNegation("下列哪项不属于区块链核心特性？") === true, "'不属于' must detect as negated");
    assert(dirtyLex.detectNegation("以下不符合安全规范的做法是？") === true, "'不符合' must detect as negated");
    assert(dirtyLex.detectNegation("以下哪项不是对称加密算法？") === true, "'不是' must detect as negated");
    assert(dirtyLex.detectNegation("严禁酒驾是交通铁律，下列做法正确的是？") === false, "'严禁...正确的是' must NOT false-positive");
    assert(dirtyLex.detectNegation("内网机器不能访问外网，以下更新方式正确的是？") === false, "'不能...正确的是' must NOT false-positive");

    const subNegMsg = solver.buildSubQuestionMessages("全局背景", { label: "1.", text: "指出以下哪些操作不符合安全要求？" }, [], 1, 2, profile, true);
    assert(subNegMsg[1].content.includes("否定/反向问法"), "sub-question prompt must include negation hint");
    console.log("[OK] 24. negation detection & sub-question negation hint");
  }

  // 25. weak common-word bigram hits filtered (lexical + weak-sem neural RRF inflation)
  {
    const commonCorpus = Array.from({ length: 10 }, (_, i) => ({
      id: "c" + i,
      modId: "m1",
      cat: "docs",
      mod: "通用手册",
      sec: "章节" + i,
      stype: "block",
      title: "系统运行管理" + i,
      text: "在系统运行过程中需要管理常规配置与日志记录，保持稳定可靠。"
    }));
    commonCorpus.push({
      id: "target-k",
      modId: "m2",
      cat: "docs",
      mod: "专项手册",
      sec: "独有术语",
      stype: "block",
      title: "Kubernetes Pod 探针",
      text: "使用 livenessProbe 和 readinessProbe 检测容器健康状态。"
    });
    const weakLex = createLexicalEngine(commonCorpus, null);
    const weakRes = await solver.collectRagEvidence("请问系统运行管理过程中红烧土豆怎么炒", weakLex, null, commonCorpus);
    assert(weakRes.evidence.length === 0, `common-word bigram noise must be filtered out, got ${weakRes.evidence.length}`);

    const weakNeural = {
      isReady: () => true,
      encodeBatchAndScore: async () => new Float32Array(commonCorpus.length).fill(0.32)
    };
    const weakNeuralRes = await solver.collectRagEvidence("请问系统运行管理过程中红烧土豆怎么炒", weakLex, weakNeural, commonCorpus);
    assert(weakNeuralRes.evidence.length === 0, `weak-sem RRF inflation must be filtered out, got ${weakNeuralRes.evidence.length}`);
    console.log("[OK] 25. weak-hit lexical & neural RRF filtering");
  }

  // 26. 4-option choice guarantees option D receives evidence even under 4096 contextWindow
  {
    const optDocs = [
      { id: "o-stem", modId: "m1", cat: "ops", mod: "手册", sec: "总览", stype: "block", title: "分布式共识算法概览", text: "分布式共识算法用于确保多节点状态一致，包含多种典型协议对比。" + "详细背景说明。".repeat(30) },
      { id: "o-stem2", modId: "m1", cat: "ops", mod: "手册", sec: "总览2", stype: "block", title: "分布式共识算法演进", text: "分布式共识算法在工程实践中需要权衡吞吐与容错。" + "补充背景说明。".repeat(30) },
      { id: "o-a", modId: "m1", cat: "ops", mod: "手册", sec: "AlphaProto", stype: "block", title: "AlphaProto 协议", text: "AlphaProto 是一种面向低延迟网络的协调机制。" + "说明。".repeat(40) },
      { id: "o-b", modId: "m1", cat: "ops", mod: "手册", sec: "BetaLedger", stype: "block", title: "BetaLedger 协议", text: "BetaLedger 专注于跨区域数据同步。" + "说明。".repeat(40) },
      { id: "o-c", modId: "m1", cat: "ops", mod: "手册", sec: "GammaRing", stype: "block", title: "GammaRing 协议", text: "GammaRing 采用环形拓扑传播消息。" + "说明。".repeat(40) },
      { id: "o-d", modId: "m1", cat: "ops", mod: "手册", sec: "DeltaQuorum", stype: "block", title: "DeltaQuorum 协议", text: "DeltaQuorum 通过法定人数确认提交。" + "说明。".repeat(40) }
    ];
    const optLex = createLexicalEngine(optDocs, null);
    const optSolver = createRagSolver({ baseUrl: "", contextWindow: 4096 });
    const q4 = "关于分布式共识算法，下列说法正确的是？\nA. AlphaProto 协调机制\nB. BetaLedger 跨区域同步\nC. GammaRing 环形拓扑\nD. DeltaQuorum 法定人数";
    const rag4 = await optSolver.collectRagEvidence(q4, optLex, null, optDocs);
    const froms = rag4.evidence.map((e) => e.from).join("|");
    for (const lbl of ["选项A", "选项B", "选项C", "选项D"]) {
      assert(froms.includes(lbl), `4-option RAG must guarantee evidence for ${lbl}, got froms=${froms}`);
    }
    console.log("[OK] 26. 4-option evidence quota guarantees option D");
  }

  // 27. 20000-char query compressed on pure chat & sub-question paths + streamSolve local overflow error
  {
    const s4k = createRagSolver({ baseUrl: "", contextWindow: 4096 });
    const q20k = "超长问题正文内容".repeat(2500);
    const pureMsgs20k = s4k.buildMessages(q20k, "qa", null, null);
    assert(pureMsgs20k._truncated === true, "pure chat 20k query must be marked truncated");
    assert(pureMsgs20k[1].content.includes("自动省略"), "pure chat prompt must tell user input was compressed");
    assert(pureMsgs20k[1].content.length < 6000, `pure chat prompt must fit budget, got len=${pureMsgs20k[1].content.length}`);

    const subMsgs20k = s4k.buildSubQuestionMessages("全局背景", { label: "1.", text: q20k }, [], 1, 2, profile, false);
    assert(subMsgs20k._truncated === true, "sub-question 20k body must be marked truncated");
    assert(subMsgs20k[1].content.length < 6000, `sub-question prompt must fit budget, got len=${subMsgs20k[1].content.length}`);

    const origFetchOv = global.fetch;
    let fetchCalled = false;
    global.fetch = async () => { fetchCalled = true; throw new Error("should not call fetch"); };
    try {
      let gotOverflow = false;
      try {
        await s4k.streamSolve({ qType: "qa", messages: [{ role: "user", content: q20k }] });
      } catch (e) {
        gotOverflow = e && e.name === "ContextOverflowError";
      }
      assert(gotOverflow && !fetchCalled, "oversized raw messages must throw ContextOverflowError locally without calling fetch");
    } finally {
      global.fetch = origFetchOv;
    }
    console.log("[OK] 27. 20k-char compression (pure chat & sub-question) + local ContextOverflowError");
  }

  // 28. solveEssayStepByStep aggregates finishReason='length' & marks truncated section
  {
    const origFetchLen = global.fetch;
    let callN = 0;
    global.fetch = async () => {
      callN++;
      const fr = callN === 1 ? "length" : "stop";
      return makeSseStream([
        `data: {"choices":[{"delta":{"content":"回答${callN}"},"finish_reason":"${fr}"}]}\n`,
        "data: [DONE]\n"
      ]);
    };
    try {
      const lenSolver = createRagSolver({ baseUrl: "", contextWindow: 4096 });
      const resLen = await lenSolver.solveEssayStepByStep({
        ragResult: {
          background: "",
          subQuestions: [{ label: "1.", text: "第一问" }, { label: "2.", text: "第二问" }],
          subEvidenceLists: [[], []],
          subNegated: [false, false]
        },
        profile
      });
      assert(resLen.finishReason === "length", `expected aggregated finishReason='length', got ${resLen.finishReason}`);
      assert(Array.isArray(resLen.truncatedSubs) && resLen.truncatedSubs.length === 1 && resLen.truncatedSubs[0] === 1, `expected truncatedSubs=[1], got ${JSON.stringify(resLen.truncatedSubs)}`);
      assert(resLen.text.includes("本小问输出已达长度上限"), "truncated sub-question must append warning notice");
    } finally {
      global.fetch = origFetchLen;
    }
    console.log("[OK] 28. solveEssayStepByStep aggregates length truncation");
  }

  // 29. neural_client init timeout terminates worker & vector hot-switch race drops stale Pack A
  {
    const { createNeuralClient } = require("../web/js/neural_client.js");
    const origWorker = global.Worker;
    const origWasm = global.WebAssembly;
    let terminated = false;
    global.WebAssembly = {};
    global.Worker = function HangingWorker() {
      this.onmessage = null;
      this.onerror = null;
      this.postMessage = () => {};
      this.terminate = () => { terminated = true; };
    };
    try {
      const ncTimeout = createNeuralClient({ workerUrl: "hang.js", initTimeoutMs: 40 });
      const ok = await ncTimeout.init();
      assert(ok === false && terminated === true && ncTimeout.isModelReady() === false, "init timeout must terminate worker and degrade cleanly");
    } finally {
      global.Worker = origWorker;
      global.WebAssembly = origWasm;
    }

    // Vector hot-switch race: Pack A resolves AFTER Pack B
    let pendingA = null;
    let pendingB = null;
    let workerRef = null;
    global.WebAssembly = {};
    global.Worker = function RaceWorker() {
      workerRef = this;
      this.onmessage = null;
      this.onerror = null;
      this.terminate = () => {};
      this.postMessage = (msg) => {
        if (msg.type === "INIT") {
          setImmediate(() => this.onmessage({ data: { id: msg.id, ok: true, result: { ok: true } } }));
        } else if (msg.type === "LOAD_VECTORS") {
          if (msg.payload.vectorsUrl === "packA.bin") pendingA = msg;
          else if (msg.payload.vectorsUrl === "packB.bin") pendingB = msg;
          else setImmediate(() => this.onmessage({ data: { id: msg.id, ok: true, result: { docCount: 0, dim: 512, generation: msg.payload.generation } } }));
        }
      };
    };
    try {
      const ncRace = createNeuralClient({ workerUrl: "race.js" });
      await ncRace.init();
      const pA = ncRace.loadPackVectors("packA", "packA.bin", 512, "");
      assert(ncRace.isReady() === false, "isReady must immediately become false when loadPackVectors starts");
      const pB = ncRace.loadPackVectors("packB", "packB.bin", 512, "");
      assert(pendingA && pendingB && pendingB.payload.generation > pendingA.payload.generation, "loadPackVectors must bump generation");
      // Pack B finishes first
      workerRef.onmessage({ data: { id: pendingB.id, ok: true, result: { docCount: 5, dim: 512, generation: pendingB.payload.generation } } });
      const resB = await pB;
      assert(resB.docCount === 5 && ncRace.isReady() === true, "Pack B should become ready");
      // Late Pack A finishes second
      workerRef.onmessage({ data: { id: pendingA.id, ok: true, result: { docCount: 99, dim: 512, generation: pendingA.payload.generation } } });
      const resA = await pA;
      assert(resA.stale === true && ncRace.isReady() === true, "late Pack A must be discarded as stale");
      // clearVectors bumps generation & clears ready immediately
      const genBefore = ncRace.getGeneration();
      const pClr = ncRace.clearVectors();
      assert(ncRace.getGeneration() > genBefore && ncRace.isReady() === false, "clearVectors must bump generation and clear readiness");
      await pClr;
    } finally {
      global.Worker = origWorker;
      global.WebAssembly = origWasm;
    }
    console.log("[OK] 29. neural_client init timeout & vector hot-switch generation race");
  }

  // 30. app.js VM harness: index fail preserves localStorage, refresh try/finally & no overwrite, mount lock, owner unification & cross-pack snapshot invalidation, parallel boot
  {
    const vm = require("vm");
    const appCode = fs.readFileSync(path.join(BASE, "web", "js", "app.js"), "utf8");

    function makeEl(tag) {
      const attrs = {};
      const listeners = {};
      const classes = new Set();
      return {
        tagName: (tag || "DIV").toUpperCase(),
        style: {},
        dataset: {},
        children: [],
        options: [],
        selectedIndex: 0,
        _value: "",
        get value() { return this._value; },
        set value(v) { this._value = String(v); },
        textContent: "",
        innerHTML: "",
        disabled: false,
        hidden: false,
        checked: false,
        scrollTop: 0,
        scrollHeight: 0,
        clientHeight: 100,
        offsetWidth: 120,
        offsetParent: {},
        classList: {
          add: (...cs) => cs.forEach((c) => classes.add(c)),
          remove: (...cs) => cs.forEach((c) => classes.delete(c)),
          toggle: (c, f) => {
            if (typeof f === "boolean") { f ? classes.add(c) : classes.delete(c); return f; }
            if (classes.has(c)) { classes.delete(c); return false; }
            classes.add(c); return true;
          },
          contains: (c) => classes.has(c)
        },
        addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
        dispatchEvent: (ev) => { (listeners[ev.type] || []).forEach((fn) => fn.call(this, ev)); },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => attrs[k] || null,
        removeAttribute: (k) => { delete attrs[k]; },
        appendChild(ch) {
          this.children.push(ch);
          if (this.tagName === "SELECT" && ch.tagName === "OPTION") this.options.push(ch);
          return ch;
        },
        insertAdjacentHTML() {},
        insertBefore(n) { return n; },
        querySelector() { return makeEl("span"); },
        querySelectorAll() { return []; },
        closest() { return null; },
        focus() {},
        blur() {},
        select() {},
        scrollIntoView() {},
        scrollTo() {},
        remove() {},
        getBoundingClientRect: () => ({ left: 0, right: 120, top: 0, bottom: 32, width: 120, height: 32 }),
        parentNode: { insertBefore(n) { return n; } }
      };
    }

    async function bootAppWithMocks({ fetchImpl, savedPack, neuralInitPromise }) {
      const storage = {};
      if (savedPack !== undefined) storage.lorebox_active_pack = savedPack;
      storage.lorebox_disclaimer_version = "1.0";
      const els = {};
      const getEl = (id) => (els[id] = els[id] || makeEl(id === "packSelect" || id === "modeSelect" || id === "moduleSelect" ? "select" : "div"));
      const neuralCalls = { loadPackVectors: 0 };
      const sandbox = {
        console,
        setTimeout,
        clearTimeout,
        setInterval: () => 0,
        requestAnimationFrame: (fn) => { fn(Date.now()); return 1; },
        cancelAnimationFrame() {},
        performance: { now: () => Date.now() },
        URL,
        AbortController,
        Event: class { constructor(t) { this.type = t; } },
        MutationObserver: class { observe() {} disconnect() {} },
        HTMLSelectElement: { prototype: {} },
        window: { innerWidth: 1280, innerHeight: 800, addEventListener() {} },
        localStorage: {
          getItem: (k) => (k in storage ? storage[k] : null),
          setItem: (k, v) => { storage[k] = String(v); }
        },
        navigator: {},
        document: {
          body: makeEl("body"),
          documentElement: makeEl("html"),
          activeElement: null,
          getElementById: getEl,
          querySelector: () => makeEl("div"),
          querySelectorAll: () => [],
          createElement: (tag) => makeEl(tag),
          addEventListener() {}
        },
        fetch: fetchImpl,
        createLexicalEngine,
        createRagSolver: () => ({
          checkHealth: async () => ({ ok: false, loading: false, model: "", contextWindow: 4096 }),
          abort() {},
          renderMarkdownSafe: (s) => s
        }),
        createNeuralClient: () => {
          let mReady = false;
          let vReady = false;
          let initing = true;
          return {
            init: async () => {
              const ok = neuralInitPromise ? await neuralInitPromise : false;
              initing = false;
              mReady = !!ok;
              return !!ok;
            },
            loadPackVectors: async () => {
              neuralCalls.loadPackVectors++;
              vReady = true;
              return { docCount: 1, dim: 512 };
            },
            clearVectors: async () => { vReady = false; },
            isInitializing: () => initing,
            isModelReady: () => mReady,
            isReady: () => mReady && vReady,
            encodeQueryAndScore: async () => null,
            encodeBatchAndScore: async () => null
          };
        }
      };
      vm.runInNewContext(appCode, sandbox, { filename: "app.js" });
      await new Promise((r) => setTimeout(r, 30));
      return { els, storage, neuralCalls };
    }

    // 30a. index fetch failure preserves saved localStorage & shows explicit error
    const failBoot = await bootAppWithMocks({
      savedPack: "my-saved-pack",
      fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) })
    });
    assert(failBoot.storage.lorebox_active_pack === "my-saved-pack", `index failure must preserve localStorage, got ${failBoot.storage.lorebox_active_pack}`);
    assert(failBoot.els.evList.innerHTML.includes("索引加载失败"), `index failure must show explicit error, got ${failBoot.els.evList.innerHTML}`);

    // 30b. parallel boot: KB mounts while neural.init() is still pending, then hot-loads vectors once init completes
    let resolveNeuralInit;
    const deferredNeural = new Promise((r) => { resolveNeuralInit = r; });
    const parBoot = await bootAppWithMocks({
      savedPack: "pack-a",
      neuralInitPromise: deferredNeural,
      fetchImpl: async (url) => {
        if (url.includes("knowledges_index")) {
          return { ok: true, status: 200, json: async () => ({ schemaVersion: 2, defaultPack: "pack-a", packs: [{ id: "pack-a", name: "Pack A", path: "pack-a" }] }) };
        }
        if (url.includes("manifest.json")) {
          return { ok: true, status: 200, json: async () => ({ id: "pack-a", name: "Pack A", files: { kb: "kb.json", embeddings: "embeddings.int8.bin" }, embedding: { dim: 512 } }) };
        }
        if (url.includes("kb.json")) {
          return { ok: true, status: 200, json: async () => ({ modules: [{ id: "m1", code: "1", name: "M1", itemCount: 1 }], items: [{ id: "same-1", modId: "m1", text: "A包条目" }] }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }
    });
    assert(parBoot.els.kbCountBadge.textContent === "1", `KB must mount even while neural.init() is still pending (got badge=${parBoot.els.kbCountBadge.textContent})`);
    assert(parBoot.neuralCalls.loadPackVectors === 0, "vectors should not load before neural.init() resolves");
    resolveNeuralInit(true);
    await new Promise((r) => setTimeout(r, 30));
    assert(parBoot.neuralCalls.loadPackVectors === 1, `vectors must hot-load after deferred neural.init() completes (got ${parBoot.neuralCalls.loadPackVectors})`);
    console.log("[OK] 30. app.js index-fail preservation & parallel boot deferred vector load");
  }

  console.log("[ALL 30 LOREBOX TESTS PASSED]");

  // --- Batch 2 回归测试（表格索引、短词边界、引用校验、Worker dim 校验/崩溃重启、app.js 状态/主题/弹窗隔离/并发拦截） ---

  // 31. table headers/cells normalized & searchable
  {
    const tblLex = createLexicalEngine([
      { id: "t0", modId: "m1", cat: "ops", mod: "表", sec: "端口速查", stype: "table", title: "服务端口表", text: "", headers: ["服务名称", "默认端口"], cells: ["LoreBoxGateway", "18787"] },
      { id: "t1", modId: "m1", cat: "ops", mod: "表", sec: "损坏表格", stype: "table", title: "非数组", text: "普通内容", headers: "bad", cells: 123 }
    ], null);
    const rt = tblLex.search("LoreBoxGateway 18787", { maxResults: 3 });
    assert(rt.results.length >= 1 && rt.results[0].id === "t0", "table headers/cells must be indexed and searchable");
    console.log("[OK] 31. table headers/cells normalized & indexed");
  }

  // 32. exact-phrase ASCII word boundary: 'go' must rank 'Go 语言' above 'Golang'
  {
    const goLex = createLexicalEngine([
      { id: "g-golang", modId: "m1", cat: "docs", mod: "开发", sec: "概述", stype: "block", title: "Golang 基础教程", text: "Golang 适合构建高并发网络服务。" },
      { id: "g-go", modId: "m1", cat: "docs", mod: "开发", sec: "概述", stype: "block", title: "Go 语言并发模型", text: "使用 go 关键字启动 goroutine。" }
    ], null);
    const rg = goLex.search("go", { maxResults: 5 });
    assert(rg.results.length >= 1 && rg.results[0].id === "g-go", `word-boundary exact phrase must rank 'Go' above 'Golang' (got ${rg.results[0] && rg.results[0].id})`);
    console.log("[OK] 32. exact-phrase ASCII word boundary ('go' vs 'Golang')");
  }

  // 33. renderMarkdownSafe validates citation numbers against maxEvidenceNum
  {
    const citeHtml = solver.renderMarkdownSafe("有效[证据1]，越界[证据99]，零号[证据0]。", { maxEvidenceNum: 2 });
    assert(citeHtml.includes('data-ev-num="1"'), "valid [证据1] must render clickable button");
    assert(!citeHtml.includes('data-ev-num="99"') && citeHtml.includes("ai-cite-invalid"), "hallucinated [证据99] must not be clickable");
    assert(!citeHtml.includes('data-ev-num="0"'), "[证据0] must not be clickable");
    console.log("[OK] 33. citation number validation in renderMarkdownSafe");
  }

  // 34. neural_client validates dim & restarts once on worker crash
  {
    const { createNeuralClient } = require("../web/js/neural_client.js");
    const origWorker = global.Worker;
    const origWasm = global.WebAssembly;
    global.WebAssembly = {};
    let workerSpawnCount = 0;
    const workers = [];
    global.Worker = function CrashWorker() {
      workerSpawnCount++;
      workers.push(this);
      this.onmessage = null;
      this.onerror = null;
      this.terminate = () => {};
      this.postMessage = (msg) => {
        if (msg.type === "INIT") {
          setImmediate(() => this.onmessage && this.onmessage({ data: { id: msg.id, ok: true, result: { ok: true } } }));
        } else if (msg.type === "LOAD_VECTORS") {
          setImmediate(() => this.onmessage && this.onmessage({ data: { id: msg.id, ok: true, result: { docCount: 2, dim: 512, generation: msg.payload.generation } } }));
        }
      };
    };
    try {
      const nc = createNeuralClient({ workerUrl: "crash.js" });
      await nc.init();
      let dimFailed = false;
      try { await nc.loadPackVectors("p1", "vec.bin", 3, ""); } catch (e) { dimFailed = true; }
      assert(dimFailed, "invalid dim=3 must be rejected");
      await nc.loadPackVectors("p1", "vec.bin", 512, "");
      assert(nc.isReady() === true && workerSpawnCount === 1, "initial worker ready");
      // 模拟一次异常崩溃 -> 自动重启一次并重载向量
      workers[0].onerror(new Error("boom"));
      await new Promise((r) => setTimeout(r, 40));
      assert(workerSpawnCount === 2 && nc.isReady() === true, `expected 1 auto-restart and recovery (spawns=${workerSpawnCount}, ready=${nc.isReady()})`);
      // 第二次崩溃不再无限重启
      workers[1].onerror(new Error("boom2"));
      await new Promise((r) => setTimeout(r, 40));
      assert(workerSpawnCount === 2 && nc.isReady() === false, "second crash must degrade without infinite restart");
    } finally {
      global.Worker = origWorker;
      global.WebAssembly = origWasm;
    }
    console.log("[OK] 34. neural_client dim validation & bounded crash restart");
  }

  // 35. neural_worker validates dim & byteLength divisibility
  {
    const vm = require("vm");
    const workerCode = fs.readFileSync(path.join(BASE, "web", "js", "neural_worker.js"), "utf8");
    const posted = [];
    const wSandbox = {
      console,
      importScripts() {},
      Set,
      Promise,
      Float32Array,
      Int8Array,
      BigInt64Array,
      BigInt,
      AbortController,
      fetch: async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(100) }),
      self: {
        postMessage: (m) => posted.push(m)
      }
    };
    vm.runInNewContext(workerCode, wSandbox, { filename: "neural_worker.js" });
    await wSandbox.self.onmessage({ data: { id: 1, type: "LOAD_VECTORS", payload: { vectorsUrl: "bad.bin", dim: 512, generation: 1 } } });
    assert(posted[0] && posted[0].ok === false && posted[0].error.includes("不匹配"), `worker must reject mismatched vector byteLength: ${JSON.stringify(posted[0])}`);
    console.log("[OK] 35. neural_worker dim & byteLength validation");
  }

  // 36. app.js Batch 2: theme garbage -> light, no-vector neuralStatus warning, shortcutModal blocks Alt+N, generating blocks sendMessage, offline pure-chat keeps input
  {
    const vm = require("vm");
    const appCode = fs.readFileSync(path.join(BASE, "web", "js", "app.js"), "utf8");

    function makeRichEl(tag) {
      const attrs = {};
      const listeners = {};
      const classes = new Set();
      const el = {
        tagName: (tag || "DIV").toUpperCase(),
        style: {},
        dataset: {},
        children: [],
        options: [],
        selectedIndex: 0,
        _value: "",
        get value() { return this._value; },
        set value(v) { this._value = String(v); },
        textContent: "",
        innerHTML: "",
        disabled: false,
        hidden: false,
        checked: false,
        scrollTop: 0,
        scrollHeight: 0,
        clientHeight: 100,
        offsetWidth: 120,
        offsetParent: {},
        classList: {
          add: (...cs) => cs.forEach((c) => classes.add(c)),
          remove: (...cs) => cs.forEach((c) => classes.delete(c)),
          toggle: (c, f) => {
            if (typeof f === "boolean") { f ? classes.add(c) : classes.delete(c); return f; }
            if (classes.has(c)) { classes.delete(c); return false; }
            classes.add(c); return true;
          },
          contains: (c) => classes.has(c)
        },
        addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
        dispatchEvent: (ev) => { (listeners[ev.type] || []).forEach((fn) => fn.call(el, ev)); },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => attrs[k] || null,
        removeAttribute: (k) => { delete attrs[k]; },
        appendChild(ch) {
          this.children.push(ch);
          if (this.tagName === "SELECT" && ch.tagName === "OPTION") this.options.push(ch);
          return ch;
        },
        insertAdjacentHTML() {},
        insertBefore(n) { return n; },
        querySelector(sel) {
          if (sel === ".status-text") {
            return (this._statusText = this._statusText || makeRichEl("span"));
          }
          return makeRichEl("span");
        },
        querySelectorAll() { return []; },
        closest() { return null; },
        contains() { return false; },
        focus() {},
        blur() {},
        select() {},
        scrollIntoView() {},
        scrollTo() {},
        remove() {},
        getBoundingClientRect: () => ({ left: 0, right: 120, top: 0, bottom: 32, width: 120, height: 32 }),
        parentNode: { insertBefore(n) { return n; } }
      };
      return el;
    }

    const storage = { lorebox_disclaimer_version: "1.0", lorebox_theme: "garbage-theme", lorebox_active_pack: "" };
    const els = {};
    const docListeners = {};
    const getEl = (id) => (els[id] = els[id] || makeRichEl(id === "packSelect" || id === "modeSelect" || id === "moduleSelect" ? "select" : "div"));
    const docEl = makeRichEl("html");
    const sandbox = {
      console,
      setTimeout,
      clearTimeout,
      setInterval: () => 0,
      requestAnimationFrame: (fn) => { fn(Date.now()); return 1; },
      cancelAnimationFrame() {},
      performance: { now: () => Date.now() },
      URL,
      AbortController,
      Event: class { constructor(t) { this.type = t; } },
      MutationObserver: class { observe() {} disconnect() {} },
      HTMLSelectElement: { prototype: {} },
      window: { innerWidth: 1280, innerHeight: 800, addEventListener() {} },
      localStorage: {
        getItem: (k) => (k in storage ? storage[k] : null),
        setItem: (k, v) => { storage[k] = String(v); }
      },
      navigator: {},
      document: {
        body: makeRichEl("body"),
        documentElement: docEl,
        activeElement: null,
        getElementById: getEl,
        querySelector: () => makeRichEl("div"),
        querySelectorAll: () => [],
        createElement: (tag) => makeRichEl(tag),
        addEventListener: (ev, fn) => { (docListeners[ev] = docListeners[ev] || []).push(fn); }
      },
      fetch: async (url) => {
        if (url.includes("knowledges_index")) {
          return { ok: true, status: 200, json: async () => ({ schemaVersion: 2, defaultPack: "no-vec", packs: [{ id: "no-vec", name: "NoVec", path: "no-vec" }] }) };
        }
        if (url.includes("manifest.json")) {
          return { ok: true, status: 200, json: async () => ({ id: "no-vec", name: "NoVec", files: { kb: "kb.json" } }) };
        }
        if (url.includes("kb.json")) {
          return { ok: true, status: 200, json: async () => ({ modules: [], items: [] }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
      createLexicalEngine,
      createRagSolver: () => ({
        checkHealth: async () => ({ ok: false, loading: false, model: "", contextWindow: 4096 }),
        abort() {},
        renderMarkdownSafe: (s) => s
      }),
      createNeuralClient: (opts) => ({
        init: async () => { opts.onStatusChange && opts.onStatusChange("ready", "BGE 语义就绪"); return true; },
        loadPackVectors: async () => ({ docCount: 0, dim: 512 }),
        clearVectors: async () => {},
        isInitializing: () => false,
        isModelReady: () => true,
        isReady: () => false,
        encodeQueryAndScore: async () => null,
        encodeBatchAndScore: async () => null
      })
    };
    vm.runInNewContext(appCode, sandbox, { filename: "app.js" });
    await new Promise((r) => setTimeout(r, 30));

    // Garbage theme normalized to light
    assert(docEl.getAttribute("data-theme") === "light", `garbage theme must normalize to light, got ${docEl.getAttribute("data-theme")}`);
    // Offline pure-chat send preserves input and doesn't append error turn
    els.promptInput.value = "保留这段话";
    els.sendBtn.dispatchEvent({ type: "click" });
    await new Promise((r) => setTimeout(r, 15));
    assert(els.promptInput.value === "保留这段话", "offline pure-chat send must preserve promptInput text");
    assert(els.messageList.children.length === 0, "offline pure-chat send must not create error turn");
    // global shortcuts removed: Alt+N / Alt+S / / must not clear chat or toggle mode
    els.messageList.innerHTML = "keep-conversation";
    let focusedCount = 0;
    els.promptInput.focus = () => { focusedCount++; };
    (docListeners.keydown || []).forEach((fn) => fn({ key: "n", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault() {} }));
    (docListeners.keydown || []).forEach((fn) => fn({ key: "s", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault() {} }));
    (docListeners.keydown || []).forEach((fn) => fn({ key: "/", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault() {} }));
    assert(els.messageList.innerHTML === "keep-conversation", "Alt+N must not clear chat after shortcut removal");
    assert(focusedCount === 0, "/ must not trigger shortcut focus after shortcut removal");
    // No-vector pack must NOT show 'BGE 语义就绪' when mounting no-vec pack
    els.packSelect.value = "no-vec";
    els.packSelect.dispatchEvent({ type: "change" });
    await new Promise((r) => setTimeout(r, 30));
    assert(els.neuralStatus.getAttribute("data-state") === "warn" && els.neuralStatus._statusText.textContent.includes("纯词法"), `no-vector pack must show warn/pure-lexical status (got ${els.neuralStatus.getAttribute("data-state")} / ${els.neuralStatus._statusText.textContent})`);
    assert(els.retrievalModeBtn.textContent.includes("降级"), `retrievalModeBtn must reflect degraded state (got ${els.retrievalModeBtn.textContent})`);
    console.log("[OK] 36. app.js Batch 2 (theme norm, offline guard, shortcuts removed, no-vector degraded status)");
  }

  console.log("[ALL 36 LOREBOX TESTS PASSED]");

  // --- UX & 答案呈现优化回归测试（风格档位、孤立角标、结论卡片、关键答案放大、关于/信息卡、系统主题/大字/历史/降级） ---

  // 37. answer styles (full/exam/brief), orphan [证据k] merge, 【结论】 card, trailing-space code fence
  {
    const examMsgs = solver.buildMessages("简述共识", "essay", { evidence: [], isNegated: false }, profile, { answerStyle: "exam" });
    assert(examMsgs[0].content.includes("要点版") && examMsgs[0].content.includes("严禁故意加错别字"), "exam style prompt injected");
    const briefMsgs = solver.buildMessages("简述共识", "essay", { evidence: [], isNegated: false }, profile, { answerStyle: "brief" });
    assert(briefMsgs[0].content.includes("极简版") && briefMsgs[0].content.includes("核心关键词"), "brief style prompt injected");
    const subExamMsgs = solver.buildSubQuestionMessages("背景", { label: "1.", text: "第一问" }, [], 1, 2, profile, false, { answerStyle: "exam" });
    assert(subExamMsgs[0].content.includes("要点版"), "exam style forwarded to sub-question prompt");

    const orphanMd = "第一条核心特征说明。\n[证据1]\n\n**【结论】联盟链属于多中心协作。**\n\n```bash   \necho ok\n```";
    const orphanHtml = solver.renderMarkdownSafe(orphanMd, { maxEvidenceNum: 3 });
    assert(orphanHtml.includes("第一条核心特征说明。") && orphanHtml.includes('data-ev-num="1"') && !orphanHtml.includes('<p class="md-p"><button type="button" class="ai-cite"'), "orphan [证据1] line must merge into previous paragraph");
    assert(orphanHtml.includes("ai-conclusion-card") && orphanHtml.includes("ai-verdict"), "conclusion paragraph must render conclusion card with ai-verdict class");
    assert(orphanHtml.includes("md-code-wrap") && orphanHtml.includes("echo ok"), "code fence with trailing spaces must render properly");
    console.log("[OK] 37. answer styles, orphan cite merge, conclusion card & code fence spaces");
  }

  // 38. extractKeyAnswer covers single choice, multi choice, tf (correct/wrong), blank (single/multi)
  {
    const parsedSingle = dirtyLex.parseQuestionOptions("下列哪项正确？\nA. 甲说法\nB. 乙说法\nC. 丙说法\nD. 丁说法");
    const kaSingle = solver.extractKeyAnswer("分析依据 [证据1]。\n**【结论】答案：B**", "choice", "下列哪项正确？", parsedSingle);
    assert(kaSingle && kaSingle.kind === "choice" && kaSingle.letter === "B" && kaSingle.optionText === "乙说法", `single choice extract failed: ${JSON.stringify(kaSingle)}`);
    assert(!kaSingle.strippedMd.includes("【结论】"), "single choice strippedMd must remove conclusion line");

    const kaMulti = solver.extractKeyAnswer("分析依据 [证据1]。\n**【结论】答案：D、A、C**", "choice", "以下哪些正确？（多选）", parsedSingle);
    assert(kaMulti && kaMulti.kind === "multi" && kaMulti.letters === "ACD" && kaMulti.options.length === 3, `multi choice extract failed: ${JSON.stringify(kaMulti)}`);

    const kaTfOk = solver.extractKeyAnswer("核对 [证据1]。\n**【结论】正确**", "tf", "判断对错", null);
    assert(kaTfOk && kaTfOk.kind === "tf" && kaTfOk.isCorrect === true, "tf correct extract failed");

    const kaTfErr = solver.extractKeyAnswer("核对 [证据1]。\n**【结论】错误｜正确说法：默认端口是 8787**", "tf", "判断对错", null);
    assert(kaTfErr && kaTfErr.kind === "tf" && kaTfErr.isCorrect === false && kaTfErr.correction.includes("8787"), `tf wrong extract failed: ${JSON.stringify(kaTfErr)}`);

    const kaBlank = solver.extractKeyAnswer("依据 [证据1]。\n**【结论】填写：1. 8787 ｜ 2. UTF-8**", "blank", "端口___编码___", null);
    assert(kaBlank && kaBlank.kind === "blank" && kaBlank.blanks.length === 2 && kaBlank.blanks[0] === "8787" && kaBlank.blanks[1] === "UTF-8", `blank extract failed: ${JSON.stringify(kaBlank)}`);

    const kaNone = solver.extractKeyAnswer("还在思考分析中...", "choice", "题干", parsedSingle);
    assert(kaNone === null, "streaming text without conclusion must return null");
    console.log("[OK] 38. extractKeyAnswer (single/multi/tf/blank & strippedMd)");
  }

  // 39. web/index.html static contract check
  {
    const idxHtml = fs.readFileSync(path.join(BASE, "web", "index.html"), "utf8");
    const byteLen = Buffer.byteLength(idxHtml, "utf8");
    assert(byteLen < 15000, `web/index.html must stay <15000 bytes (got ${byteLen})`);
    assert(!idxHtml.includes("shortcutModal") && !idxHtml.includes("composerHints"), "shortcut modal & hints must be completely removed");
    assert(!idxHtml.includes("Alt+S") && !idxHtml.includes("Alt+N"), "shortcut hints must not remain in HTML");
    assert(idxHtml.includes('id="aboutModal"') && idxHtml.includes("https://github.com/TWFU-wcy/LoreBox-RAG") && idxHtml.includes("https://github.com/TWFU-wcy/LoreBox-RAG/issues"), "aboutModal with GitHub & Issues links required");
    assert(idxHtml.includes("MIT License") && idxHtml.includes("TWFU-wcy") && idxHtml.includes("非商用研究许可"), "aboutModal must list MIT, author and 3B non-commercial notice");
    assert(idxHtml.includes('id="kbInfoCard"') && idxHtml.includes('id="degradeBanner"') && idxHtml.includes('id="styleSelect"') && idxHtml.includes('id="fontSizeBtn"'), "new UI elements missing in index.html");
    assert(idxHtml.includes('data-theme-set="system"') && idxHtml.includes('data-theme-set="light"') && idxHtml.includes('data-theme-set="dark"'), "3-state theme buttons required");
    console.log(`[OK] 39. web/index.html static checks (${byteLen} bytes)`);
  }

  // 40. app.js VM integration: system theme tracks matchMedia, font size persistence, ArrowUp history, kbInfoCard omits missing fields, degradeBanner shown, pack persistence
  {
    const vm = require("vm");
    const appCode = fs.readFileSync(path.join(BASE, "web", "js", "app.js"), "utf8");

    function makeUxEl(tag) {
      const attrs = {};
      const listeners = {};
      const classes = new Set();
      const el = {
        tagName: (tag || "DIV").toUpperCase(),
        style: {},
        dataset: {},
        children: [],
        options: [],
        selectedIndex: 0,
        selectionStart: 0,
        selectionEnd: 0,
        _value: "",
        get value() { return this._value; },
        set value(v) { this._value = String(v); },
        textContent: "",
        innerHTML: "",
        disabled: false,
        hidden: false,
        checked: false,
        scrollTop: 0,
        scrollHeight: 0,
        clientHeight: 100,
        offsetWidth: 120,
        offsetParent: {},
        classList: {
          add: (...cs) => cs.forEach((c) => classes.add(c)),
          remove: (...cs) => cs.forEach((c) => classes.delete(c)),
          toggle: (c, f) => {
            if (typeof f === "boolean") { f ? classes.add(c) : classes.delete(c); return f; }
            if (classes.has(c)) { classes.delete(c); return false; }
            classes.add(c); return true;
          },
          contains: (c) => classes.has(c)
        },
        addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
        dispatchEvent: (ev) => { (listeners[ev.type] || []).forEach((fn) => fn.call(el, ev)); },
        setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => attrs[k] || null,
        removeAttribute: (k) => { delete attrs[k]; },
        appendChild(ch) {
          this.children.push(ch);
          if (this.tagName === "SELECT" && ch.tagName === "OPTION") this.options.push(ch);
          return ch;
        },
        insertAdjacentHTML() {},
        insertBefore(n) { return n; },
        querySelector(sel) {
          if (sel === ".status-text") return (this._statusText = this._statusText || makeUxEl("span"));
          return makeUxEl("span");
        },
        querySelectorAll() { return []; },
        closest() { return null; },
        contains() { return false; },
        focus() {},
        blur() {},
        select() {},
        scrollIntoView() {},
        scrollTo() {},
        remove() {},
        getBoundingClientRect: () => ({ left: 0, right: 120, top: 0, bottom: 32, width: 120, height: 32 }),
        parentNode: { insertBefore(n) { return n; } }
      };
      return el;
    }

    const storage = {
      lorebox_disclaimer_version: "1.0",
      lorebox_prompt_history: JSON.stringify(["第一道历史题", "第二道历史题"])
    };
    const mqlListeners = [];
    const mql = {
      matches: true,
      addEventListener: (ev, fn) => { if (ev === "change") mqlListeners.push(fn); }
    };
    const els = {};
    const getEl = (id) => (els[id] = els[id] || makeUxEl(id === "packSelect" || id === "modeSelect" || id === "styleSelect" || id === "moduleSelect" ? "select" : "div"));
    const docEl = makeUxEl("html");
    const sandbox = {
      console,
      setTimeout,
      clearTimeout,
      setInterval: () => 0,
      requestAnimationFrame: (fn) => { fn(Date.now()); return 1; },
      cancelAnimationFrame() {},
      performance: { now: () => Date.now() },
      URL,
      AbortController,
      Event: class { constructor(t) { this.type = t; } },
      MutationObserver: class { observe() {} disconnect() {} },
      HTMLSelectElement: { prototype: {} },
      window: {
        innerWidth: 1280,
        innerHeight: 800,
        matchMedia: () => mql,
        getSelection: () => "",
        addEventListener() {}
      },
      localStorage: {
        getItem: (k) => (k in storage ? storage[k] : null),
        setItem: (k, v) => { storage[k] = String(v); },
        removeItem: (k) => { delete storage[k]; }
      },
      navigator: {},
      document: {
        body: makeUxEl("body"),
        documentElement: docEl,
        activeElement: null,
        getElementById: getEl,
        querySelector: () => makeUxEl("div"),
        querySelectorAll: () => [],
        createElement: (tag) => makeUxEl(tag),
        addEventListener() {}
      },
      fetch: async (url) => {
        if (url.includes("knowledges_index")) {
          return { ok: true, status: 200, json: async () => ({ schemaVersion: 2, defaultPack: "minimal", packs: [{ id: "minimal", name: "极简库", path: "minimal" }] }) };
        }
        if (url.includes("manifest.json")) {
          return { ok: true, status: 200, json: async () => ({ id: "minimal", name: "极简库", files: { kb: "kb.json" }, stats: { items: 7 } }) };
        }
        if (url.includes("kb.json")) {
          return { ok: true, status: 200, json: async () => ({ modules: [], items: [] }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
      createLexicalEngine,
      createRagSolver: () => ({
        checkHealth: async () => ({ ok: false, loading: false, model: "", contextWindow: 4096 }),
        abort() {},
        renderMarkdownSafe: (s) => s,
        extractKeyAnswer: () => null
      }),
      createNeuralClient: (opts) => ({
        init: async () => { opts.onStatusChange && opts.onStatusChange("fallback", "词法兜底"); return false; },
        loadPackVectors: async () => ({ docCount: 0, dim: 512 }),
        clearVectors: async () => {},
        isInitializing: () => false,
        isModelReady: () => false,
        isReady: () => false,
        encodeQueryAndScore: async () => null,
        encodeBatchAndScore: async () => null
      })
    };
    vm.runInNewContext(appCode, sandbox, { filename: "app.js" });
    await new Promise((r) => setTimeout(r, 35));

    // system theme follows matchMedia
    assert(docEl.getAttribute("data-theme") === "dark", `system theme must follow dark matchMedia, got ${docEl.getAttribute("data-theme")}`);
    mql.matches = false;
    mqlListeners.forEach((fn) => fn({ matches: false }));
    assert(docEl.getAttribute("data-theme") === "light", "system theme must react when OS switches to light");

    // default font size is large; clicking toggles to normal and back to large
    assert(docEl.getAttribute("data-font-size") === "large", `default font size must be large, got ${docEl.getAttribute("data-font-size")}`);
    els.fontSizeBtn.dispatchEvent({ type: "click" });
    assert(docEl.getAttribute("data-font-size") === "normal" && storage.lorebox_font_size === "normal", "first click must switch & persist normal");
    els.fontSizeBtn.dispatchEvent({ type: "click" });
    assert(docEl.getAttribute("data-font-size") === "large" && storage.lorebox_font_size === "large", "second click must switch back & persist large");

    // ArrowUp / ArrowDown prompt history
    els.promptInput.value = "";
    els.promptInput.dispatchEvent({ type: "keydown", key: "ArrowUp", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault() {} });
    assert(els.promptInput.value === "第二道历史题", `ArrowUp must recall latest question, got ${els.promptInput.value}`);
    els.promptInput.dispatchEvent({ type: "keydown", key: "ArrowUp", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault() {} });
    assert(els.promptInput.value === "第一道历史题", "second ArrowUp must recall earlier question");
    els.promptInput.dispatchEvent({ type: "keydown", key: "ArrowDown", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault() {} });
    assert(els.promptInput.value === "第二道历史题", "ArrowDown must move forward in history");

    // kbInfoCard displays only present manifest fields (no modules, no desc, no scope)
    assert(els.kbInfoCard.hidden === false && els.kbInfoCard.innerHTML.includes("极简库") && els.kbInfoCard.innerHTML.includes("7 条"), "kbInfoCard must show name and item count");
    assert(!els.kbInfoCard.innerHTML.includes("模块") && !els.kbInfoCard.innerHTML.includes("覆盖："), `kbInfoCard must omit missing fields: ${els.kbInfoCard.innerHTML}`);

    // degradeBanner shown when semantic engine degraded on mounted pack
    assert(els.degradeBanner.hidden === false && els.degradeBannerText.textContent.includes("降级"), `degradeBanner must show on fallback: hidden=${els.degradeBanner.hidden}, text=${els.degradeBannerText.textContent}`);

    // pack persisted
    assert(storage.lorebox_active_pack === "minimal", `mounted pack must be persisted, got ${storage.lorebox_active_pack}`);
    console.log("[OK] 40. app.js UX integration (system theme, font size, ArrowUp history, kbInfoCard, degradeBanner, pack persist)");
  }

  console.log("[ALL 40 LOREBOX TESTS PASSED]");

  // 41. offline LaTeX math rendering, conclusion ** cleanup, topbar new-chat placement & index.html size
  {
    const mathMd = [
      "**【结论】** FISCO BCOS 4节点 PBFT 最多允许 1 个节点故障。",
      "",
      "代入公式：",
      "\\[ 4 \\geq 3f + 1 \\]",
      "解得：",
      "\\[ f = \\left\\lfloor \\frac{4-1}{3} \\right\\rfloor = 1 \\]",
      "",
      "行内公式：\\(N \\geq 3f + 1\\)，价格 $100 不应误渲染。",
      "",
      "```tex",
      "\\[ code_unchanged \\]",
      "```"
    ].join("\n");
    const mathHtml = solver.renderMarkdownSafe(mathMd, { maxEvidenceNum: 3 });
    assert(mathHtml.includes("ai-conclusion-card") && !mathHtml.includes("** FISCO"), `conclusion card must strip stray **: ${mathHtml}`);
    assert(mathHtml.includes("md-math-block") && mathHtml.includes("≥") && mathHtml.includes("⌊") && mathHtml.includes("⌋") && mathHtml.includes("math-frac"), `block math must render symbols & fraction: ${mathHtml}`);
    assert(!mathHtml.includes("\\geq") && !mathHtml.includes("\\frac") && !mathHtml.includes("\\left\\lfloor"), "raw LaTeX commands must not remain in rendered math");
    assert(mathHtml.includes("md-math-inline") && mathHtml.includes("$100"), "inline math renders while $100 price stays plain text");
    assert(mathHtml.includes("\\[ code_unchanged \\]"), "math inside fenced code block must remain untouched");

    const idxHtml = fs.readFileSync(path.join(BASE, "web", "index.html"), "utf8");
    const idxBytes = Buffer.byteLength(idxHtml, "utf8");
    assert(idxBytes < 15000, `web/index.html must stay <15000 bytes (got ${idxBytes})`);
    const topLeftStart = idxHtml.indexOf('class="topbar-left"');
    const topRightStart = idxHtml.indexOf('class="topbar-right"');
    const toolbarStart = idxHtml.indexOf('class="composer-toolbar"');
    const clearBtnPos = idxHtml.indexOf('id="clearChatBtn"');
    assert(clearBtnPos > topLeftStart && clearBtnPos < topRightStart && clearBtnPos < toolbarStart, "clearChatBtn must sit in .topbar-left, not in .composer-toolbar");
    assert(idxHtml.includes('fs="large"'), "inline head script must default font size to large");
    console.log(`[OK] 41. offline LaTeX math, conclusion ** fix, topbar new-chat & default large font (${idxBytes} bytes)`);
  }

  console.log("[ALL 41 LOREBOX TESTS PASSED]");

  // 42. ordered list auto-numbering continues across sub-bullets & blank lines, resets on heading/paragraph/outer-ul
  {
    const olMd = [
      "1. 查询能力差异：",
      "- LevelDB 支持 Key/范围查询。",
      "- CouchDB 支持 JSON 字段富查询。",
      "",
      "1. 性能对比：",
      "- LevelDB 内嵌极速。",
      "",
      "1. 生态适用性：",
      "- 可选状态库。",
      "",
      "1. 运维关键点：",
      "- 配置索引。",
      "",
      "### 新章节",
      "1. 应该重新从 1 开始",
      "",
      "1. 跨空行递增为 2",
      "",
      "普通段落分隔：",
      "1. 段落后应重新从 1 开始",
      "",
      "- 选项 A",
      "  1. 原因一",
      "  2. 原因二",
      "- 选项 B",
      "  1. 应重新从 1 开始"
    ].join("\n");
    const olHtml = solver.renderMarkdownSafe(olMd);
    assert(olHtml.includes('<ol class="md-list" start="2"><li>性能对比：</li>'), `sub-bullet heading 2 must start="2": ${olHtml}`);
    assert(olHtml.includes('<ol class="md-list" start="3"><li>生态适用性：</li>'), "sub-bullet heading 3 must start='3'");
    assert(olHtml.includes('<ol class="md-list" start="4"><li>运维关键点：</li>'), "sub-bullet heading 4 must start='4'");
    assert(olHtml.includes('<div class="ai-subq-hd">新章节</div><ol class="md-list"><li>应该重新从 1 开始</li>'), "heading must reset ordered list to 1");
    assert(olHtml.includes('<ol class="md-list" start="2"><li>跨空行递增为 2</li>'), "blank line must keep ordered list incrementing");
    assert(olHtml.includes('<p class="md-p">普通段落分隔：</p><ol class="md-list"><li>段落后应重新从 1 开始</li>'), "plain paragraph must reset ordered list to 1");
    assert(olHtml.includes('<li>选项 B</li></ul><ol class="md-list"><li>应重新从 1 开始</li>'), "outer bullet after nested ol must reset inner ol to 1");
    console.log("[OK] 42. ordered list numbering continuity across sub-bullets & blank lines");
  }

  console.log("[ALL 42 LOREBOX TESTS PASSED]");

  // 43. document mode (neutral monochrome Word paper view) static & VM integration checks
  {
    const idxHtml = fs.readFileSync(path.join(BASE, "web", "index.html"), "utf8");
    const idxBytes = Buffer.byteLength(idxHtml, "utf8");
    assert(idxBytes < 15000, `web/index.html must stay <15000 bytes (got ${idxBytes})`);
    assert(idxHtml.includes('id="docModeBtn"') && idxHtml.includes(">文档</button>"), "docModeBtn with neutral label '文档' required in index.html");
    assert(!/伪装|作弊|摸鱼|老板键|考场/.test(idxHtml), "index.html must not contain non-neutral disguise terms");

    const vm = require("vm");
    const appCode = fs.readFileSync(path.join(BASE, "web", "js", "app.js"), "utf8");

    function makeDocEl(tag) {
      const attrs = {};
      const listeners = {};
      const classes = new Set();
      const el = {
        tagName: (tag || "DIV").toUpperCase(),
        id: "",
        style: {},
        dataset: {},
        children: [],
        options: [],
        selectedIndex: 0,
        selectionStart: 0,
        selectionEnd: 0,
        _value: "",
        get value() { return this._value; },
        set value(v) { this._value = String(v); },
        textContent: "",
        innerHTML: "",
        placeholder: "",
        disabled: false,
        hidden: false,
        checked: false,
        scrollTop: 0,
        scrollHeight: 0,
        clientHeight: 100,
        offsetWidth: 120,
        offsetParent: {},
        parentNode: null,
        classList: {
          add: (...cs) => cs.forEach((c) => classes.add(c)),
          remove: (...cs) => cs.forEach((c) => classes.delete(c)),
          toggle: (c, f) => {
            if (typeof f === "boolean") { f ? classes.add(c) : classes.delete(c); return f; }
            if (classes.has(c)) { classes.delete(c); return false; }
            classes.add(c); return true;
          },
          contains: (c) => classes.has(c)
        },
        addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
        dispatchEvent: (ev) => { (listeners[ev.type] || []).forEach((fn) => fn.call(el, ev)); },
        setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; },
        setAttribute(k, v) {
          attrs[k] = String(v);
          if (k === "id") {
            el.id = String(v);
            els[el.id] = el;
          }
        },
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        removeAttribute: (k) => { delete attrs[k]; },
        appendChild(ch) {
          ch.parentNode = el;
          this.children.push(ch);
          if (ch.id) els[ch.id] = ch;
          if (this.tagName === "SELECT" && ch.tagName === "OPTION") this.options.push(ch);
          return ch;
        },
        removeChild(ch) {
          const i = this.children.indexOf(ch);
          if (i !== -1) this.children.splice(i, 1);
          ch.parentNode = null;
          return ch;
        },
        insertAdjacentHTML() {},
        insertBefore(n) {
          n.parentNode = el;
          this.children.push(n);
          if (n.id) els[n.id] = n;
          return n;
        },
        querySelector(sel) {
          if (sel === ".status-text") return (this._statusText = this._statusText || makeDocEl("span"));
          return makeDocEl("span");
        },
        querySelectorAll() { return []; },
        closest() { return null; },
        contains() { return false; },
        focus() {},
        blur() {},
        select() {},
        scrollIntoView() {},
        scrollTo() {},
        remove() { if (this.parentNode && this.parentNode.removeChild) this.parentNode.removeChild(this); },
        getBoundingClientRect: () => ({ left: 0, right: 120, top: 0, bottom: 32, width: 120, height: 32 })
      };
      return el;
    }

    const storage = { lorebox_disclaimer_version: "1.0" };
    const winListeners = {};
    const els = {};
    const getEl = (id) => {
      if (!els[id]) {
        const created = makeDocEl(id === "packSelect" || id === "modeSelect" || id === "styleSelect" || id === "moduleSelect" ? "select" : "div");
        created.id = id;
        created.parentNode = { insertBefore(n) { return n; } };
        els[id] = created;
      }
      return els[id];
    };
    const appShellEl = makeDocEl("div");
    const chatInnerEl = makeDocEl("div");
    const docEl = makeDocEl("html");
    const headEl = makeDocEl("head");
    const origTitle = "知匣 LoreBox RAG · 本地离线知识库工作台";
    const docObj = {
      title: origTitle,
      head: headEl,
      body: makeDocEl("body"),
      documentElement: docEl,
      activeElement: null,
      getElementById: (id) => {
        if (id === "docChromeTop" || id === "docStatusBar" || id === "docPaperHeader" ||
            id === "docExitStatusBtn" || id === "docTitleFilename" || id === "docPaperTitle" ||
            id === "docFontLabel" || id === "docStyleLabel" || id === "docPageInfo" ||
            id === "docWordCount" || id === "docStatusMode" || id === "docSealLine") {
          return els[id] || null;
        }
        return getEl(id);
      },
      querySelector: (sel) => {
        if (sel === ".app-shell") return appShellEl;
        if (sel === ".chat-inner") return chatInnerEl;
        return makeDocEl("div");
      },
      querySelectorAll: () => [],
      createElement: (tag) => {
        const el = makeDocEl(tag);
        // Track known dynamic IDs created inside innerHTML strings so getElementById finds them
        let htmlBuf = "";
        Object.defineProperty(el, "innerHTML", {
          get() { return htmlBuf; },
          set(v) {
            htmlBuf = String(v);
            const idRe = /id="(doc[A-Za-z0-9]+)"/g;
            let m;
            while ((m = idRe.exec(htmlBuf)) !== null) {
              if (!els[m[1]]) {
                const sub = makeDocEl("div");
                sub.id = m[1];
                els[m[1]] = sub;
              }
            }
          }
        });
        return el;
      },
      addEventListener() {}
    };

    const sandbox = {
      console,
      setTimeout,
      clearTimeout,
      setInterval: () => 0,
      requestAnimationFrame: (fn) => { fn(Date.now()); return 1; },
      cancelAnimationFrame() {},
      performance: { now: () => Date.now() },
      URL,
      AbortController,
      Event: class { constructor(t) { this.type = t; } },
      MutationObserver: class { observe() {} disconnect() {} },
      HTMLSelectElement: { prototype: {} },
      window: {
        innerWidth: 1280,
        innerHeight: 800,
        matchMedia: () => ({ matches: false, addEventListener() {} }),
        getSelection: () => "",
        addEventListener: (ev, fn) => { (winListeners[ev] = winListeners[ev] || []).push(fn); }
      },
      localStorage: {
        getItem: (k) => (k in storage ? storage[k] : null),
        setItem: (k, v) => { storage[k] = String(v); },
        removeItem: (k) => { delete storage[k]; }
      },
      navigator: {},
      document: docObj,
      fetch: async (url) => {
        if (url.includes("knowledges_index")) {
          return { ok: true, status: 200, json: async () => ({ schemaVersion: 2, defaultPack: "net", packs: [{ id: "net", name: "计算机网络", path: "net" }] }) };
        }
        if (url.includes("manifest.json")) {
          return { ok: true, status: 200, json: async () => ({ id: "net", name: "计算机网络", files: { kb: "kb.json" } }) };
        }
        if (url.includes("kb.json")) {
          return { ok: true, status: 200, json: async () => ({ modules: [], items: [] }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
      createLexicalEngine,
      createRagSolver: () => ({
        checkHealth: async () => ({ ok: true, loading: false, model: "local-qwen", contextWindow: 4096 }),
        abort() {},
        renderMarkdownSafe: (s) => s,
        extractKeyAnswer: () => null
      }),
      createNeuralClient: (opts) => ({
        init: async () => { opts.onStatusChange && opts.onStatusChange("fallback", "词法兜底"); return false; },
        loadPackVectors: async () => ({ docCount: 0, dim: 512 }),
        clearVectors: async () => {},
        isInitializing: () => false,
        isModelReady: () => false,
        isReady: () => false,
        encodeQueryAndScore: async () => null,
        encodeBatchAndScore: async () => null
      })
    };

    vm.runInNewContext(appCode, sandbox, { filename: "app.js" });
    await new Promise((r) => setTimeout(r, 35));

    // Enter doc mode via #docModeBtn
    els.docModeBtn.dispatchEvent({ type: "click" });
    assert(docEl.getAttribute("data-view") === "doc", "clicking docModeBtn must set data-view='doc'");
    assert(storage.lorebox_view_mode === "doc", "doc mode must persist lorebox_view_mode='doc'");
    assert(docObj.title.includes(".docx - Word"), `doc mode must disguise document.title (got ${docObj.title})`);
    assert(els.promptInput.placeholder === "在此输入试题或作答内容…", `doc mode must set neutral placeholder (got ${els.promptInput.placeholder})`);
    assert(!!els.docChromeTop && !!els.docStatusBar && !!els.docPaperHeader, "doc mode must mount Word chrome elements");
    assert(headEl.children.some((n) => n.getAttribute && n.getAttribute("data-doc-favicon") === "1"), "doc mode must inject monochrome favicon");

    // Font toggle menu action
    const fsBefore = docEl.getAttribute("data-font-size");
    const fontBtnStub = { getAttribute: (k) => (k === "data-doc-act" ? "font" : null) };
    els.docChromeTop.dispatchEvent({ type: "click", target: { closest: (sel) => (sel === "[data-doc-act]" ? fontBtnStub : null) } });
    assert(docEl.getAttribute("data-font-size") !== fsBefore, "doc menu 'font' action must toggle data-font-size");

    // Clear conversation menu action
    els.messageList.innerHTML = "<article>old</article>";
    const clearBtnStub = { getAttribute: (k) => (k === "data-doc-act" ? "clear" : null) };
    els.docChromeTop.dispatchEvent({ type: "click", target: { closest: (sel) => (sel === "[data-doc-act]" ? clearBtnStub : null) } });
    assert(els.messageList.innerHTML === "", "doc menu 'clear' action must clear messageList");

    // Exit doc mode via status bar button
    els.docExitStatusBtn.dispatchEvent({ type: "click" });
    assert(docEl.getAttribute("data-view") === null, "exiting doc mode must remove data-view");
    assert(docObj.title === origTitle, `exiting doc mode must restore original title (got ${docObj.title})`);
    assert(!("lorebox_view_mode" in storage), "exiting doc mode must clear lorebox_view_mode from storage");

    // Sync via storage event without rewriting storage
    (winListeners.storage || []).forEach((fn) => fn({ key: "lorebox_view_mode", newValue: "doc" }));
    assert(docEl.getAttribute("data-view") === "doc", "storage event with 'doc' must activate doc mode");
    assert(!("lorebox_view_mode" in storage), "storage event sync must not rewrite localStorage");

    console.log(`[OK] 43. document mode static & VM integration checks (${idxBytes} bytes)`);
  }

  console.log("[ALL 43 LOREBOX TESTS PASSED]");
})().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});
