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

    // 18b. SSE error 字段必须抛错
    global.fetch = async () => makeSseStream([
      'data: {"error":{"message":"context overflow"}}\n'
    ]);
    let threwErr = false;
    try { await longSolver.streamSolve({ qType: "qa", messages: [{ role: "user", content: "hi" }] }); } catch (e) { threwErr = e.message.includes("context overflow"); }
    assert(threwErr, "SSE error payload must throw");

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
})().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});
