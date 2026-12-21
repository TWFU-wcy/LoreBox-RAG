const fs = require("fs");
const vm = require("vm");
const path = require("path");

const solverCode = fs.readFileSync(path.join(__dirname, "ai_solver_v5.js"), "utf8");
const ctx = { console, performance: { now: () => Date.now() }, AbortController };
vm.createContext(ctx);
vm.runInContext(solverCode, ctx);
const solver = ctx.createLocalAISolver({ baseUrl: "" });

function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
}

// 1. (1)/(2)/(3) 多小问解析
const q1 = [
  "某机构部署 FISCO BCOS 4节点联盟链，出现出块停滞。",
  "(1) 写出查看群组1共识日志的命令及关键字段含义。",
  "(2) 若要容忍2个拜占庭节点，最少需要多少个共识节点？给出计算公式与过程。",
  "(3) 简述单笔交易 gasLimit 的合理设置方式。"
].join("\n");
const p1 = solver.parseEssaySubQuestions(q1);
assert(p1 && p1.subQuestions.length === 3, "q1 should parse 3 sub-questions");
assert(p1.background.includes("FISCO BCOS"), "q1 background preserved");
assert(solver.detectQuestionType(q1, "auto") === "essay", "q1 detected as essay");

// 2. 中文括号 （1）（2）+ 代码块保护
const q2 = [
  "给出以下 Solidity 合约：",
  "```solidity",
  "function batchAdd(uint[] calldata arr) external {",
  "  // 1. 循环累加",
  "  // 2. 写入 storage",
  "  for (uint i = 0; i < arr.length; i++) { total += arr[i]; }",
  "}",
  "```",
  "（1）该合约是否存在重入漏洞？为什么？",
  "（2）指出其 Gas 消耗问题并给出优化方案。"
].join("\n");
const p2 = solver.parseEssaySubQuestions(q2);
assert(p2 && p2.subQuestions.length === 2, "q2 should parse 2 sub-questions and ignore code fence numbers");
assert(p2.background.includes("batchAdd"), "q2 code preserved in background");

// 3. 圆圈编号 ①②
const q3 = "对比 PBFT 与 Raft 共识：①容错模型与最小节点数公式 ②适用场景与滚动升级限制";
const p3 = solver.parseEssaySubQuestions(q3);
assert(p3 && p3.subQuestions.length === 2, "q3 circled numbers");

// 4. 问题1 / 问题2
const q4 = "Geth 私有链部署：问题1：如何允许 0 GasPrice 交易入池？问题2：如何配置单笔 gasLimit？";
const p4 = solver.parseEssaySubQuestions(q4);
assert(p4 && p4.subQuestions.length === 2, "q4 问题1/问题2");

// 5. 行首 1. / 2.
const q5 = "背景：某 K8s 集群运行 Fabric 节点。\n1. 写出 PVC 回收策略应选 Retain 还是 Delete 及原因。\n2. 写出查看 Pod 重启前日志的 kubectl 命令。";
const p5 = solver.parseEssaySubQuestions(q5);
assert(p5 && p5.subQuestions.length === 2, "q5 line-start 1./2.");

// 6. 选择题不得被误拆
const qChoice = "以下关于 etcdraft 共识说法错误的是？\nA. 属于 CFT 容错\nB. 最多容忍 f=(N-1)/2 宕机\nC. 可以防御拜占庭作恶节点\nD. 3节点最少需2节点在线";
assert(solver.parseEssaySubQuestions(qChoice) === null, "choice must not split as essay");
assert(solver.detectQuestionType(qChoice, "auto") === "choice", "choice type");

// 7. 动态 max_tokens
assert(solver.resolveMaxTokens("choice") === 512, "choice=512");
assert(solver.resolveMaxTokens("tf") === 512, "tf=512");
assert(solver.resolveMaxTokens("blank") === 512, "blank=512");
assert(solver.resolveMaxTokens("essay_sub") === 700, "essay_sub=700");
assert(solver.resolveMaxTokens("essay") === 1600, "essay=1600");
assert(solver.resolveMaxTokens("error") === 768, "error=768");

// 8. Prompt 踩分点与防误判铁律检查
const msgs = solver.buildSubQuestionMessages(
  p2.background,
  p2.subQuestions[0],
  [{ evidenceId: 1, snippet: "[测试] storage 写操作消耗 20000 gas" }],
  1,
  2
);
assert(msgs[0].content.includes("严禁编造证据外 CLI 短参数"), "CLI guardrail in prompt");
assert(msgs[0].content.includes("严禁误判为重入"), "Reentrancy guardrail in prompt");
assert(msgs[0].content.includes("estimateGas × 1.2 ~ 1.5"), "GasLimit guardrail in prompt");

// 9. Markdown 渲染 ### 小问标题
const html = solver.renderMarkdownSafe("### 第 1 问 (1) 测试标题\n内容 [证据1] **【结论】核心要点**");
assert(html.includes("ai-subq-hd") && html.includes("ai-cite") && html.includes("ai-verdict"), "markdown render");

// 10. 校验 web/index.html 内嵌脚本可被完整解析且包含新函数
const indexHtml = fs.readFileSync(path.join(__dirname, "..", "web", "index.html"), "utf8");
assert(indexHtml.includes("collectSubQuestionRagEvidence"), "index.html contains collectSubQuestionRagEvidence");
assert(indexHtml.includes("solveEssayStepByStep"), "index.html contains solveEssayStepByStep");
assert(indexHtml.includes("repeat_penalty: repeatPenalty"), "index.html contains repeat_penalty");
assert(indexHtml.includes("frequency_penalty: frequencyPenalty"), "index.html contains frequency_penalty");
assert(indexHtml.includes(".ai-subq-hd"), "index.html contains .ai-subq-hd CSS");

console.log("[ALL 10 UNIT & BUNDLE TESTS PASSED]");
