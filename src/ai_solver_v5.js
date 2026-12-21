// === AI_SOLVER_START ===
// 选项级多路 RAG + 大题按小问拆路 RAG & 逐小问分步作答 + 动态 max_tokens/防复读 + 踩分点 Prompt
function createLocalAISolver(opts) {
  opts = opts || {};
  var baseUrl = opts.baseUrl || ""; // 同源默认空字符串 -> /v1/chat/completions
  var currentAbort = null;
  var activeRunId = 0;

  var CIRCLED_NUMS = "①②③④⑤⑥⑦⑧⑨⑩";
  var CN_NUMS = "一二三四五六七八九十";

  function isChoiceLike(s) {
    return /(?:^|[\s\n•·-])A[\.、．\)]\s*\S/.test(s) && /(?:^|[\s\n•·-])B[\.、．\)]\s*\S/.test(s);
  }

  // 解析综合大题/简答题中的小问：(1)/(2)、（1）/（2）、①/②、第1问/第2问、行首 1./2.
  function parseEssaySubQuestions(raw) {
    var src = String(raw || "").replace(/\r\n/g, "\n").trim();
    if (!src || src.length < 16 || isChoiceLike(src)) return null;

    // 计算每一处偏移是否处于 ``` 代码块内，避免切碎代码或日志里的序号
    var fenceRanges = [];
    var fenceRe = /```[\s\S]*?```/g;
    var fm;
    while ((fm = fenceRe.exec(src)) !== null) {
      fenceRanges.push([fm.index, fm.index + fm[0].length]);
    }
    function inCodeFence(pos) {
      for (var i = 0; i < fenceRanges.length; i++) {
        if (pos >= fenceRanges[i][0] && pos < fenceRanges[i][1]) return true;
      }
      return false;
    }

    function parseNumToken(tok) {
      var d = parseInt(tok, 10);
      if (!isNaN(d)) return d;
      var ci = CIRCLED_NUMS.indexOf(tok);
      if (ci !== -1) return ci + 1;
      var cni = CN_NUMS.indexOf(tok);
      if (cni !== -1) return cni + 1;
      return -1;
    }

    function tryExtract(regex, buildLabel, requireSequential) {
      var hits = [];
      regex.lastIndex = 0;
      var m;
      while ((m = regex.exec(src)) !== null) {
        var prefix = m[1] || "";
        var markerStart = m.index + prefix.length;
        if (inCodeFence(markerStart)) continue;
        var rawNumTok = m[2] || m[3] || "";
        var num = parseNumToken(rawNumTok);
        if (num < 1 || num > 10) continue;
        hits.push({
          num: num,
          label: buildLabel(rawNumTok, num),
          start: markerStart,
          contentStart: m.index + m[0].length
        });
      }
      if (hits.length < 2) return null;

      // 过滤出从 1 开始的严格递增序列（防止题干背景中偶现 (1) 干扰）
      var startIdx = -1;
      for (var i = 0; i < hits.length; i++) {
        if (hits[i].num === 1) {
          startIdx = i;
          break;
        }
      }
      if (startIdx === -1) return null;

      var seqHits = [hits[startIdx]];
      for (var j = startIdx + 1; j < hits.length; j++) {
        var prevNum = seqHits[seqHits.length - 1].num;
        var curNum = hits[j].num;
        if (requireSequential ? (curNum === prevNum + 1) : (curNum > prevNum && curNum <= prevNum + 2)) {
          seqHits.push(hits[j]);
        }
      }
      if (seqHits.length < 2) return null;

      var bg = src.slice(0, seqHits[0].start).trim();
      var subs = [];
      for (var k = 0; k < seqHits.length; k++) {
        var endPos = (k + 1 < seqHits.length) ? seqHits[k + 1].start : src.length;
        var text = src.slice(seqHits[k].contentStart, endPos).trim();
        if (text.length >= 3) {
          subs.push({
            index: subs.length + 1,
            num: seqHits[k].num,
            label: seqHits[k].label,
            text: text
          });
        }
      }
      if (subs.length < 2) return null;
      return { background: bg, subQuestions: subs };
    }

    // 优先级 1：中文/英文括号编号 （1）/(1)（支持换行、标点或空格分隔）
    var res = tryExtract(
      /(^|[\s。！？；：?!;，,])[（(]\s*(\d{1,2})\s*[）)]\s*/g,
      function (rawTok) { return "(" + rawTok + ")"; },
      true
    );
    if (res) return res;

    // 优先级 2：圆圈编号 ①②③
    res = tryExtract(
      /(^|[\s。！？；：?!;，,]?)([①②③④⑤⑥⑦⑧⑨⑩])\s*/g,
      function (rawTok) { return rawTok; },
      true
    );
    if (res) return res;

    // 优先级 3：第1问 / 第一问 / 问题1
    res = tryExtract(
      /(^|[\s。！？；：?!;，,])(?:第\s*([一二三四五六七八九十\d]{1,2})\s*问|问题\s*(\d{1,2}))[：:\s]*/g,
      function (rawTok, num) { return "第" + num + "问"; },
      true
    );
    if (res) return res;

    // 优先级 4：行首编号 1. / 1、 / 1) / 1）
    res = tryExtract(
      /(^|\n)\s*(\d{1,2})\s*[\.、．\)）]\s+/g,
      function (rawTok) { return rawTok + "."; },
      true
    );
    if (res) return res;

    return null;
  }

  function detectQuestionType(raw, mode) {
    if (mode && mode !== "auto") return mode;
    var s = (raw || "").trim();
    if (isChoiceLike(s)) {
      return "choice";
    }
    if (/判断|对错|正确与否|下列说法.{0,12}(对|错|正确|错误)[？?。\s]*$/.test(s) && s.length < 180) {
      return "tf";
    }
    if (parseEssaySubQuestions(s)) {
      return "essay";
    }
    if (/(error|exception|failed|denied|conflict|timeout|refused|oomkilled|crashloopbackoff|502|504|429|1040|x509)/i.test(s) && s.length < 280) {
      return "error";
    }
    if (/_{2,}|（\s*）|\(\s*\)|填空/.test(s) && s.length < 140) {
      return "blank";
    }
    if (
      /设计|方案|流程|步骤|简述|对比|说明如何|sop|模板|架构|案例|排查步骤|安全审计|漏洞分析/i.test(s) ||
      s.length > 180 ||
      (s.length > 95 && /计算|排查|诊断|分析|漏洞|修复|原因|差异|区别|给出命令|列出|配置|脚本/.test(s))
    ) {
      return "essay";
    }
    return "qa";
  }

  function isGenericStem(stem) {
    if (!stem) return true;
    var stripped = stem
      .replace(/^\s*\d{1,3}\s*[\.．、\)]\s*/, "")
      .replace(/(以下|下列|关于|区块链|节点|运维|部署|说法|选项|叙述|描述|说法中|做法|哪项|哪个|哪条|错误的是|正确的是|不正确的是|不当的是|最规范的是|最合理的是|可以|的|是|中|有|以下说法|请问|[（）()？?！!，,。；;：:\s])/g, "");
    return stripped.length < 4;
  }

  function formatEvidenceSnippet(it, maxLen) {
    maxLen = maxLen || 420;
    var head = "[" + (it.mod ? it.mod.split("：")[0] : "知识库") + (it.sec ? (" · " + it.sec) : "") + "] ";
    var body = "";
    if (it.stype === "table" && it.headers && it.headers.length && it.cells && it.cells.length) {
      var parts = [];
      for (var i = 0; i < it.cells.length; i++) {
        parts.push((it.headers[i] || ("列" + (i + 1))) + ": " + it.cells[i]);
      }
      body = parts.join(" | ");
    } else if (it.stype === "code") {
      body = (it.title || "") + "\n" + (it.text || "");
    } else {
      body = it.text || it.title || "";
    }
    body = body.replace(/\s+\n/g, "\n").trim();
    if (body.length > maxLen) body = body.slice(0, maxLen) + "...";
    return head + body;
  }

  // 从大题题干背景中提取紧凑技术锚点，避免长代码/长日志淹没小问检索关键词
  function extractBackgroundAnchors(bg) {
    if (!bg) return "";
    var clean = String(bg).replace(/```[\s\S]*?```/g, " ").replace(/\s+/g, " ").trim();
    if (clean.length <= 75) return clean;
    var anchorPatterns = [
      /FISCO\s*BCOS|WeBASE|Hyperledger\s*Fabric|Fabric|Geth|Ethereum|以太坊|Solidity|EVM|Quorum/gi,
      /PBFT|rPBFT|Raft|etcdraft|PoW|PoS|Clique|PoA|HotStuff/gi,
      /build_chain\.sh|generator|console|geth|peer|orderer|configtxgen|cryptogen|docker|kubernetes|k8s|kubectl|helm|nginx|keepalived|prometheus|grafana|loki|elk|logrotate|systemd|systemctl|openssl/gi,
      /config\.ini|group\.\d+\.genesis|genesis\.json|nodeid|txpool|pricelimit|gasLimit|estimateGas|blockGasLimit|storage|memory|calldata|reentrancy|重入|溢出|权限|群组|多群组|共识|日志|证书|私钥|CA|监控|告警|备份|扩容|升级|滚动升级|持久化|StatefulSet|PV|PVC|Retain|Delete/gi
    ];
    var found = [];
    var seen = Object.create(null);
    for (var i = 0; i < anchorPatterns.length; i++) {
      var matches = bg.match(anchorPatterns[i]);
      if (!matches) continue;
      for (var j = 0; j < matches.length; j++) {
        var tok = matches[j].trim();
        var key = tok.toLowerCase();
        if (!seen[key]) {
          seen[key] = 1;
          found.push(tok);
          if (found.length >= 8) break;
        }
      }
      if (found.length >= 8) break;
    }
    if (found.length) return found.join(" ");
    return clean.slice(0, 70);
  }

  // 选项级多路并行检索：彻底破解「以下说法错误的是？」等空题干选项题！
  async function collectRagEvidence(rawInput, engine, neuralEngine, indexItems, maxEvidence) {
    maxEvidence = maxEvidence || 6;
    var parsed = engine.parseQuestionOptions(rawInput);
    var queries = [];
    var queryLabels = [];

    if (parsed && parsed.options && parsed.options.length >= 2) {
      var stemClean = (parsed.stem || "").trim();
      var emptyStem = isGenericStem(stemClean);
      if (stemClean.length >= 4 && !emptyStem) {
        queries.push(stemClean);
        queryLabels.push("题干");
      }
      for (var oi = 0; oi < parsed.options.length; oi++) {
        var op = parsed.options[oi];
        var optQuery = (!emptyStem && stemClean.length <= 45)
          ? (stemClean + " " + op.text)
          : op.text;
        if (optQuery.trim().length >= 2) {
          queries.push(optQuery.trim());
          queryLabels.push("选项" + op.key);
        }
      }
      if (!queries.length) {
        queries.push(rawInput.trim());
        queryLabels.push("全文");
      }
    } else {
      queries.push((rawInput || "").trim());
      queryLabels.push("全文");
    }

    var cosList = null;
    if (neuralEngine && neuralEngine.isReady()) {
      try {
        cosList = await neuralEngine.encodeBatchAndScore(queries);
      } catch (e) {
        cosList = null;
      }
    }

    var perQueryTop = [];
    for (var qi = 0; qi < queries.length; qi++) {
      var qText = queries[qi];
      var lex = engine.search(qText, { maxResults: cosList ? indexItems.length : 12 });
      var res = (cosList && cosList[qi])
        ? engine.fuseWithNeural(qText, lex, cosList[qi], { maxResults: 8 })
        : lex;
      perQueryTop.push({ label: queryLabels[qi], query: qText, results: res.results || [] });
    }

    // 轮询合并去重：先保底每路（题干 + 每个选项）至少拿到 Top-1 高价值证据，再按最高分补齐至 maxEvidence
    var picked = [];
    var seenIdx = Object.create(null);
    var totalChars = 0;
    var charBudget = 2500;

    function tryAdd(r, fromLabel) {
      if (!r || seenIdx[r.idx]) return false;
      var snip = formatEvidenceSnippet(r.item, 420);
      if (picked.length > 0 && totalChars + snip.length > charBudget) return false;
      seenIdx[r.idx] = 1;
      totalChars += snip.length;
      picked.push({
        evidenceId: picked.length + 1,
        from: fromLabel,
        score: r.score,
        semSim: r.semSim || 0,
        semPct: r.semPct || Math.round(Math.max(0, Math.min(1, r.semSim || 0)) * 100),
        item: r.item,
        snippet: snip
      });
      return true;
    }

    // 第 1 轮：题干优先拿 Top-2（若有）
    if (perQueryTop.length && perQueryTop[0].label === "题干") {
      var stemRes = perQueryTop[0].results;
      for (var sr = 0; sr < Math.min(2, stemRes.length) && picked.length < maxEvidence; sr++) {
        tryAdd(stemRes[sr], "题干");
      }
    }
    // 第 2 轮：每个选项/分支各取 Top-1（确保选项级全覆盖！）
    for (var pq = 0; pq < perQueryTop.length && picked.length < maxEvidence; pq++) {
      if (perQueryTop[pq].label === "题干") continue;
      if (perQueryTop[pq].results.length > 0) {
        tryAdd(perQueryTop[pq].results[0], perQueryTop[pq].label);
      }
    }
    // 第 3 轮：剩余名额按所有分支分数降序补齐
    var pool = [];
    for (var p = 0; p < perQueryTop.length; p++) {
      for (var k = 0; k < perQueryTop[p].results.length; k++) {
        pool.push({ r: perQueryTop[p].results[k], label: perQueryTop[p].label });
      }
    }
    pool.sort(function (a, b) { return b.r.score - a.r.score; });
    for (var pl = 0; pl < pool.length && picked.length < maxEvidence; pl++) {
      tryAdd(pool[pl].r, pool[pl].label);
    }

    return {
      evidence: picked,
      isOptionMultiPath: !!(parsed && parsed.options && parsed.options.length >= 2),
      queriesUsed: queryLabels,
      primaryResults: perQueryTop.length ? perQueryTop[0].results : [],
      isNegated: engine.detectNegation(rawInput)
    };
  }

  // 大题按小问独立拆路 RAG：单次批量 BGE 编码，每小问取 Top 2~3 条高价值证据并共享全局证据编号
  async function collectSubQuestionRagEvidence(parsedEssay, engine, neuralEngine, indexItems, maxPerSub) {
    maxPerSub = maxPerSub || 3;
    var bgAnchors = extractBackgroundAnchors(parsedEssay.background);
    var subs = parsedEssay.subQuestions || [];
    var queries = [];
    var queryLabels = [];

    for (var i = 0; i < subs.length; i++) {
      var sqText = (subs[i].text || "").trim();
      var q = bgAnchors ? (bgAnchors + " " + sqText) : sqText;
      queries.push(q.trim());
      queryLabels.push("第" + (i + 1) + "问");
    }

    var cosList = null;
    if (neuralEngine && neuralEngine.isReady() && queries.length) {
      try {
        cosList = await neuralEngine.encodeBatchAndScore(queries);
      } catch (e) {
        cosList = null;
      }
    }

    var allEvidence = [];
    var globalByIdx = Object.create(null);
    var subEvidenceLists = [];
    var perSubCharBudget = 1350;

    for (var qi = 0; qi < subs.length; qi++) {
      var qText = queries[qi];
      var fromLabel = queryLabels[qi];
      var lex = engine.search(qText, { maxResults: cosList ? indexItems.length : 12 });
      var res = (cosList && cosList[qi])
        ? engine.fuseWithNeural(qText, lex, cosList[qi], { maxResults: 8 })
        : lex;
      var cands = res.results || [];
      var subPicked = [];
      var subSeen = Object.create(null);
      var subChars = 0;

      for (var c = 0; c < cands.length && subPicked.length < maxPerSub; c++) {
        var r = cands[c];
        if (!r || subSeen[r.idx]) continue;
        var snip = formatEvidenceSnippet(r.item, 440);
        if (subPicked.length > 0 && subChars + snip.length > perSubCharBudget) continue;
        subSeen[r.idx] = 1;
        subChars += snip.length;

        var evObj = globalByIdx[r.idx];
        if (!evObj) {
          evObj = {
            evidenceId: allEvidence.length + 1,
            from: fromLabel,
            score: r.score,
            semSim: r.semSim || 0,
            semPct: r.semPct || Math.round(Math.max(0, Math.min(1, r.semSim || 0)) * 100),
            item: r.item,
            snippet: snip
          };
          globalByIdx[r.idx] = evObj;
          allEvidence.push(evObj);
        } else if (evObj.from.indexOf(fromLabel) === -1) {
          evObj.from += "/" + fromLabel;
        }
        subPicked.push(evObj);
      }
      subEvidenceLists.push(subPicked);
    }

    return {
      isSubQuestionMultiPath: true,
      background: parsedEssay.background || "",
      subQuestions: subs,
      subEvidenceLists: subEvidenceLists,
      evidence: allEvidence,
      queriesUsed: queryLabels,
      isNegated: engine.detectNegation((parsedEssay.background || "") + "\n" + subs.map(function (s) { return s.text; }).join("\n"))
    };
  }

  function buildEssayScoringRules() {
    return [
      "【大题踩分点与防幻觉铁律】",
      "A. 逐项回应题干所有动作词（如：给出命令、列出检查项、写出公式与计算依据、对比异同、指出漏洞/根因、给出修复代码/配置），按踩分点分条清晰作答，不漏项、不写空话套话。",
      "B. 严禁编造证据外 CLI 短参数：凡涉及命令（geth / build_chain.sh / peer / kubectl / docker / openssl / console 等），严格优先使用【参考证据】中的完整命令与参数；绝不臆造、拼凑或循环重复不存在的短参数（如瞎编 -x -y -z）。若次要参数不确定，只写确定核心参数并文字说明。",
      "C. 防误判铁律（高频红线）：",
      "   1) 重入漏洞判定：仅当合约存在向外部地址转账或外部调用（.call / transfer / send / 调用外部合约）且状态更新在外部调用之后（违反 CEI）时，才可判重入攻击；若代码中无任何外部调用，严禁误判为重入，应检查权限控制、循环写 storage 耗 Gas（应改 memory 缓存）、溢出、未检查返回值等真实缺陷。",
      "   2) Gas Limit 计算：单笔交易 gasLimit = estimateGas × 1.2 ~ 1.5（且不超过区块 blockGasLimit）；严禁将单笔 gasLimit 与区块剩余 Gas 相加，也不要混淆 gasPrice 与 gasLimit。",
      "   3) 共识与容错计算：必须先列公式再代入数字逐步计算（PBFT N>=3f+1、Quorum=2f+1、最多停 f=⌊(N-1)/3⌋；Raft/etcdraft 仅防崩溃故障 CFT 不防拜占庭，N>=2f+1、最多停 f=⌊(N-1)/2⌋）。"
    ];
  }

  function buildMessages(rawQuestion, qType, ragResult) {
    var sysLines = [
      "你是《区块链部署与运维》期末开卷考试本地助教。请严格、简洁、准确地用中文直接答题，严禁废话和客套。",
      "核心准则：",
      "1. 优先严格依据下方【参考证据】作答。若证据涉及课程实验细节（任务8~12）、端口号、默认账号密码、build.gradle行号、合约校验倍数、命令参数，必须一字不差遵循证据原文，严禁编造或改写数字。",
      "2. 特别警惕正反极性与否定题干（错误的是/不正确/不能/严禁/除外/disable vs enable/Retain vs Delete/502 vs 504/30300 vs 30303）。",
      "3. 涉及数学计算（如 PBFT N>=3f+1、Quorum=2f+1、Raft N>=2f+1、端口递增、7天=604800秒）必须先写公式再代入数字逐步计算，并核对选项。",
      "4. 若【参考证据】均与本题无关或未覆盖该考点，必须在第二行显式写明「⚠️ 知识库无直接原文，以下基于通用运维知识推理：」，再严谨作答。"
    ];
    if (qType === "choice") {
      sysLines.push("输出格式：先用 2~4 行简洁完成分析（若是计算题，务必先写公式再逐步算出数字并对照选项；若是概念/空题干题，逐项简判 A/B/C/D 对错并标注 `[证据k]`，特别核对 etcdraft/Raft=CFT 不防拜占庭、PBFT 滚动升级每批最多停 f=⌊(N-1)/3⌋ 个）。最后一行单独输出 `**【结论】推荐选 X**`（若选错误/不当项，写 `**【结论】推荐选 X（错误项）**`；若多选写全部字母）。");
    } else if (qType === "tf") {
      sysLines.push("输出格式：先用 1~2 行列出依据 `[证据k]` 核对关键数字与正反极性，最后一行单独输出 `**【结论】正确**` 或 `**【结论】错误**`。");
    } else if (qType === "blank") {
      sysLines.push("输出格式：先用 1 行说明依据 `[证据k]`，最后一行单独输出 `**【结论】填写：<答案>**`。");
    } else if (qType === "error") {
      sysLines.push("输出格式：第一行 `**【结论】<一句话根因>**`，然后列出「立即修复命令」（严禁编造证据外 CLI 短参数）与「防复发要点」，引用 `[证据k]`。");
    } else if (qType === "essay") {
      sysLines = sysLines.concat(buildEssayScoringRules());
      sysLines.push("输出格式：第一行 `**【结论】核心答题框架**`，随后按题干踩分点分条清晰作答（含准确命令、检查项、配置/代码、公式与计算过程、阈值），直接可抄卷拿高分，引用 `[证据k]`。");
    } else {
      sysLines.push("输出格式：第一行 `**【结论】<最直接答案或命令>**`，随后 2~5 行给出关键要点、注意事项（严禁编造 CLI 短参数）并标注 `[证据k]`。");
    }

    var evText = "";
    if (ragResult.evidence && ragResult.evidence.length) {
      var parts = [];
      for (var i = 0; i < ragResult.evidence.length; i++) {
        var ev = ragResult.evidence[i];
        parts.push("[证据" + ev.evidenceId + " · 来自" + ev.from + "] " + ev.snippet);
      }
      evText = parts.join("\n\n");
    } else {
      evText = "（未检索到高相关原文）";
    }

    var negHint = ragResult.isNegated ? "\n【注意】本题含否定/反向问法，请务必选出「错误/不正确/禁止」的那一项！" : "";
    var userPrompt = "【参考证据】\n" + evText + "\n\n【考题】\n" + rawQuestion.trim() + negHint;

    return [
      { role: "system", content: sysLines.join("\n") },
      { role: "user", content: userPrompt }
    ];
  }

  // 逐小问分步作答专用 Prompt：聚焦当前单小问 + 专属 Top 2~3 证据 + 踩分点/防误判铁律
  function buildSubQuestionMessages(background, subQ, subEvidence, subIndex, totalSubs) {
    var sysLines = [
      "你是《区块链部署与运维》期末开卷考试本地助教。当前正在逐小问分步作答一道综合大题的第 " + subIndex + " / " + totalSubs + " 问。",
      "核心准则：",
      "1. 只作答【当前小问】，不要提前回答其他小问，不要复述题干，不要写“综上所述”等套话，直接输出可抄卷的踩分要点。",
      "2. 优先严格依据【本小问参考证据】作答，课程实验细节、端口号、配置项、命令参数必须一字不差遵循原文，引用证据时标注其给定编号 `[证据k]`。",
      "3. 若【本小问参考证据】均未覆盖该考点，先在第一行写「⚠️ 知识库无直接原文，以下基于通用运维知识推理：」，再严谨作答。"
    ].concat(buildEssayScoringRules());

    var evText = "";
    if (subEvidence && subEvidence.length) {
      var parts = [];
      for (var i = 0; i < subEvidence.length; i++) {
        var ev = subEvidence[i];
        parts.push("[证据" + ev.evidenceId + "] " + ev.snippet);
      }
      evText = parts.join("\n\n");
    } else {
      evText = "（未检索到直接相关原文）";
    }

    var bgClean = String(background || "").trim();
    if (bgClean.length > 1100) {
      bgClean = bgClean.slice(0, 1100) + "\n...（题干背景过长已截断）";
    }

    var userParts = ["【本小问参考证据】\n" + evText];
    if (bgClean) {
      userParts.push("【题干背景】\n" + bgClean);
    }
    userParts.push("【当前作答（第 " + subIndex + "/" + totalSubs + " 问）】\n" + subQ.label + " " + subQ.text);
    userParts.push("请直接按踩分点分条给出本小问的完整答案：");

    return [
      { role: "system", content: sysLines.join("\n") },
      { role: "user", content: userParts.join("\n\n") }
    ];
  }

  function resolveMaxTokens(qType, explicitMax) {
    if (explicitMax && explicitMax > 0) return explicitMax;
    if (qType === "choice" || qType === "tf" || qType === "blank") return 512;
    if (qType === "essay_sub") return 700;
    if (qType === "essay") return 1600;
    if (qType === "error" || qType === "qa") return 768;
    return 640;
  }

  async function checkHealth() {
    try {
      var r = await fetch(baseUrl + "/health", { method: "GET", cache: "no-store" });
      if (r.ok) {
        var txt = await r.text();
        return { ok: true, status: txt };
      }
      // 某些版本 /health 返回 503 loading
      if (r.status === 503) return { ok: false, loading: true };
    } catch (e) {}
    try {
      var r2 = await fetch(baseUrl + "/v1/models", { method: "GET", cache: "no-store" });
      if (r2.ok) return { ok: true };
    } catch (e2) {}
    return { ok: false, loading: false };
  }

  function abort() {
    activeRunId++;
    if (currentAbort) {
      try { currentAbort.abort(); } catch (e) {}
      currentAbort = null;
    }
  }

  async function streamSolve(params) {
    if (!params._preserveRunId) {
      abort();
    } else if (currentAbort) {
      try { currentAbort.abort(); } catch (e) {}
      currentAbort = null;
    }
    var ctrl = new AbortController();
    currentAbort = ctrl;

    var qType = params.qType || "qa";
    var maxTokens = resolveMaxTokens(qType, params.maxTokens);
    var repeatPenalty = (typeof params.repeatPenalty === "number") ? params.repeatPenalty : 1.12;
    var frequencyPenalty = (typeof params.frequencyPenalty === "number") ? params.frequencyPenalty : 0.2;
    var tStart = performance.now();
    var ttft = null;
    var fullText = "";

    var resp = await fetch(baseUrl + "/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: "qwen2.5-7b-instruct",
        messages: params.messages,
        temperature: 0.1,
        top_p: 0.85,
        repeat_penalty: repeatPenalty,
        frequency_penalty: frequencyPenalty,
        max_tokens: maxTokens,
        stream: true
      })
    });
    if (!resp.ok) {
      var errTxt = await resp.text().catch(function () { return ""; });
      throw new Error("HTTP " + resp.status + " " + errTxt.slice(0, 160));
    }

    var reader = resp.body.getReader();
    var decoder = new TextDecoder("utf-8");
    var buffer = "";

    while (true) {
      var step = await reader.read();
      if (step.done) break;
      buffer += decoder.decode(step.value, { stream: true });
      var lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line || line.indexOf("data:") !== 0) continue;
        var payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          var obj = JSON.parse(payload);
          var delta = obj && obj.choices && obj.choices[0] && obj.choices[0].delta && obj.choices[0].delta.content;
          if (delta) {
            if (ttft === null) ttft = (performance.now() - tStart) / 1000;
            fullText += delta;
            if (params.onDelta) params.onDelta(fullText, ttft, (performance.now() - tStart) / 1000);
          }
        } catch (je) {}
      }
    }
    if (currentAbort === ctrl) currentAbort = null;
    return { text: fullText, ttft: ttft || 0, totalSec: (performance.now() - tStart) / 1000 };
  }

  // 大题逐小问顺序流式作答：每小问独立上下文 + 专属证据 + 600~700 token 上限
  async function solveEssayStepByStep(params) {
    abort();
    var myRunId = activeRunId;
    var ragRes = params.ragResult;
    var subs = ragRes.subQuestions || [];
    var subEvs = ragRes.subEvidenceLists || [];
    var totalSubs = subs.length;
    var tOverallStart = performance.now();
    var firstTtft = null;
    var completedSections = [];

    for (var i = 0; i < totalSubs; i++) {
      if (myRunId !== activeRunId || (params.isStale && params.isStale())) {
        var ae = new Error("Aborted");
        ae.name = "AbortError";
        throw ae;
      }
      var sq = subs[i];
      var shortQ = sq.text.replace(/\s+/g, " ").trim();
      if (shortQ.length > 44) shortQ = shortQ.slice(0, 44) + "...";
      var secHeader = "### 第 " + (i + 1) + " 问 " + sq.label + " " + shortQ;

      if (params.onSubStart) {
        params.onSubStart(i + 1, totalSubs, sq, completedSections.join("\n\n"));
      }

      var msgs = buildSubQuestionMessages(
        ragRes.background,
        sq,
        subEvs[i] || [],
        i + 1,
        totalSubs
      );

      var subRes = await streamSolve({
        qType: "essay_sub",
        maxTokens: params.maxTokensPerSub || 700,
        messages: msgs,
        _preserveRunId: true,
        onDelta: function (subText, subTtft) {
          if (myRunId !== activeRunId || (params.isStale && params.isStale())) return;
          if (firstTtft === null) firstTtft = subTtft;
          var curBlock = secHeader + "\n" + subText;
          var combined = completedSections.length
            ? (completedSections.join("\n\n") + "\n\n" + curBlock)
            : curBlock;
          if (params.onDelta) {
            params.onDelta(combined, firstTtft || 0, (performance.now() - tOverallStart) / 1000, i + 1, totalSubs);
          }
        }
      });

      if (myRunId !== activeRunId || (params.isStale && params.isStale())) {
        var ae2 = new Error("Aborted");
        ae2.name = "AbortError";
        throw ae2;
      }

      if (firstTtft === null) firstTtft = subRes.ttft || 0;
      completedSections.push(secHeader + "\n" + (subRes.text || "（本小问未返回内容）").trim());
    }

    return {
      text: completedSections.join("\n\n"),
      ttft: firstTtft || 0,
      totalSec: (performance.now() - tOverallStart) / 1000,
      subCount: totalSubs
    };
  }

  function renderMarkdownSafe(md) {
    function esc(s) {
      return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    var src = String(md || "").replace(/\r\n/g, "\n");
    var codeBlocks = [];
    src = src.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, function (_, lang, code) {
      var idx = codeBlocks.length;
      codeBlocks.push('<pre class="ai-code"><code>' + esc(code.replace(/\n$/, "")) + '</code></pre>');
      return "\u0000CODE" + idx + "\u0000";
    });
    var html = esc(src);
    html = html.replace(/(?:^|\n)#{2,3}\s+([^\n]+)/g, function (_, title) {
      return '\n<div class="ai-subq-hd">' + title + '</div>';
    });
    html = html.replace(/\*\*([^*\n]+)\*\*/g, function (_, inner) {
      if (inner.indexOf("【结论】") !== -1) {
        return '<span class="ai-verdict">' + inner + '</span>';
      }
      return "<strong>" + inner + "</strong>";
    });
    html = html.replace(/`([^`\n]+)`/g, '<code class="ai-inline">$1</code>');
    html = html.replace(/\[证据(\d+)\]/g, '<span class="ai-cite">证据$1</span>');
    html = html.replace(/\n/g, "<br>");
    html = html.replace(/(?:<br>)*(<div class="ai-subq-hd">[\s\S]*?<\/div>)(?:<br>)*/g, "$1");
    html = html.replace(/\u0000CODE(\d+)\u0000/g, function (_, idx) {
      return codeBlocks[parseInt(idx, 10)] || "";
    });
    return html;
  }

  return {
    parseEssaySubQuestions: parseEssaySubQuestions,
    detectQuestionType: detectQuestionType,
    collectRagEvidence: collectRagEvidence,
    collectSubQuestionRagEvidence: collectSubQuestionRagEvidence,
    buildMessages: buildMessages,
    buildSubQuestionMessages: buildSubQuestionMessages,
    resolveMaxTokens: resolveMaxTokens,
    checkHealth: checkHealth,
    streamSolve: streamSolve,
    solveEssayStepByStep: solveEssayStepByStep,
    abort: abort,
    renderMarkdownSafe: renderMarkdownSafe
  };
}
// === AI_SOLVER_END ===
