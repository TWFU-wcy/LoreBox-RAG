// LoreBox RAG — 通用 RAG 编排器 & 本地小模型流式客户端
// 支持：profile.json 驱动 Prompt、无知识库纯对话、动态上下文预算、选项辨析多路、分点长问拆路、完整安全 Markdown 渲染
(function (root) {
  "use strict";

  var DEFAULT_PROFILE = {
    rolePrompt: "你是 LoreBox（知匣）本地知识库助手。请严格、简洁、准确地用中文直接回答用户问题，严禁废话与编造。",
    coreRules: [
      "1. 优先严格依据下方【参考证据】作答，关键数字、命令、参数、定义必须忠实于证据原文，并在句末标注引用编号 `[证据k]`。",
      "2. 若【参考证据】未覆盖该问题，请在第一行注明「⚠️ 知识库未直接命中，以下基于通用知识推理：」，再严谨作答。",
      "3. 严禁编造不存在的参数、文件路径或数据；不确定时明确指出边界。"
    ],
    essayRules: [
      "【综合分析作答准则】",
      "A. 逐项回应提问中的全部子要求，按逻辑分条清晰作答，不漏项、不写空话套话。",
      "B. 涉及命令、配置或代码时优先复用【参考证据】原文，绝不臆造未出现过的参数。",
      "C. 涉及计算或对比时先给出公式或对比维度，再逐步推导结论。"
    ],
    choiceHint: "",
    enableStudyPipeline: true
  };

  var ANSWER_STYLE_LABELS = {
    full: "完整版",
    exam: "要点版",
    brief: "极简版"
  };

  var ANSWER_STYLE_PROMPTS = {
    full: "",
    exam: "【作答风格：要点版】只留核心要点，用简短自然的陈述句，略偏口语化、像日常手写整理；不搞排比句、不写空话铺垫和总结升华；所有专业术语、命令、参数、端口、路径、公式与数值必须准确完整、一个不能少；严禁故意加错别字；依据仍标注 `[证据k]`。",
    brief: "【作答风格：极简版】只输出「核心关键词/结论 + 编号步骤/命令」，去掉解释性长句与过渡语；专业术语、命令、参数与数值必须准确无遗漏；关键依据标注 `[证据k]`。"
  };

  function resolveAnswerStyle(style) {
    return (style === "exam" || style === "brief") ? style : "full";
  }

  function createRagSolver(opts) {
    opts = opts || {};
    var baseUrl = opts.baseUrl || "";
    var contextWindow = (typeof opts.contextWindow === "number" && isFinite(opts.contextWindow) && opts.contextWindow >= 1024)
      ? Math.floor(opts.contextWindow)
      : 4096;
    var currentAbort = null;
    var activeReader = null;
    var activeRunId = 0;
    var loadedModelName = "local-llm";

    var CIRCLED_NUMS = "①②③④⑤⑥⑦⑧⑨⑩";
    var CN_NUMS = "一二三四五六七八九十";

    function isChoiceLike(s) {
      if (!s || typeof s !== "string") return false;
      var hasA = /(?:^|[\s\n•·\-（(：:])[AaＡａ]\s*(?:[、．）]|[\.\)](?=\s|[^\x00-\x7f]|$))\s*\S/.test(s);
      var hasB = /(?:^|[\s\n•·\-（(：:])[BbＢｂ]\s*(?:[、．）]|[\.\)](?=\s|[^\x00-\x7f]|$))\s*\S/.test(s);
      return hasA && hasB;
    }

    function isMultiChoiceQuestion(s) {
      if (!s || typeof s !== "string") return false;
      return /多选|多项选择|哪些|不止一项|至少两项|（多选）|\(多选\)|【多选】/.test(s);
    }

    function extractKeyAnswer(mdText, qType, rawQuestion, parsedOptions) {
      if (!mdText || (qType !== "choice" && qType !== "tf" && qType !== "blank")) return null;
      var lines = String(mdText).replace(/\r\n/g, "\n").split("\n");
      var matchLineIdx = -1;
      var rawBody = "";
      for (var i = lines.length - 1; i >= 0; i--) {
        var tr = lines[i].trim();
        if (!tr) continue;
        var m = tr.match(/^(?:\*\*)?【(?:结论|最终答案)】[：:\s]*([\s\S]+)$/);
        if (m) {
          matchLineIdx = i;
          rawBody = m[1].trim().replace(/\*\*\s*$/, "").trim();
          break;
        }
      }
      if (matchLineIdx === -1 || !rawBody) return null;

      var bodyNoCites = rawBody.replace(/\[证据\d+\]/g, "").replace(/\*\*/g, "").trim();
      var strippedLines = lines.slice();
      strippedLines.splice(matchLineIdx, 1);
      var strippedMd = strippedLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();

      if (qType === "choice") {
        var optMap = Object.create(null);
        var optList = Array.isArray(parsedOptions) ? parsedOptions : (parsedOptions && Array.isArray(parsedOptions.options) ? parsedOptions.options : []);
        for (var oi = 0; oi < optList.length; oi++) {
          if (optList[oi] && optList[oi].key) {
            optMap[String(optList[oi].key).toUpperCase()] = String(optList[oi].text || "").trim();
          }
        }
        // 归一全角字母 A-F，去掉括号备注（如“（错误项）”）
        var cleaned = bodyNoCites.replace(/[Ａ-Ｆａ-ｆ]/g, function (ch) {
          return String.fromCharCode(ch.charCodeAt(0) - (ch.charCodeAt(0) >= 0xff41 ? 0xfee0 + 32 : 0xfee0));
        }).replace(/[（(][^）)]*[）)]/g, " ");
        var tokenMatch = cleaned.match(/(?:答案|推荐选|应选|选择|选)\s*[：:\s]*([A-Fa-f](?:[\s,，、/与和及]*[A-Fa-f])*)/);
        var candStr = tokenMatch ? tokenMatch[1] : "";
        if (!candStr) {
          var bareMatch = cleaned.trim().match(/^([A-Fa-f](?:[\s,，、/]*[A-Fa-f])*)$/);
          if (bareMatch) candStr = bareMatch[1];
        }
        if (!candStr) return null;
        var rawLetters = candStr.toUpperCase().match(/[A-F]/g) || [];
        var seen = Object.create(null);
        var letters = [];
        for (var li = 0; li < rawLetters.length; li++) {
          if (!seen[rawLetters[li]]) {
            seen[rawLetters[li]] = 1;
            letters.push(rawLetters[li]);
          }
        }
        if (!letters.length) return null;
        letters.sort();
        if (letters.length > 1 || isMultiChoiceQuestion(rawQuestion)) {
          return {
            kind: "multi",
            letters: letters.join(""),
            options: letters.map(function (k) { return { key: k, text: optMap[k] || "" }; }),
            strippedMd: strippedMd
          };
        }
        return {
          kind: "choice",
          letter: letters[0],
          optionText: optMap[letters[0]] || "",
          strippedMd: strippedMd
        };
      }

      if (qType === "tf") {
        var tfMatch = bodyNoCites.match(/^(?:答案[：:\s]*)?(正确|不对|错误|错|对|√|×|true|false)(?:[｜|，,；;。:\s]+(.*))?$/i);
        if (!tfMatch) return null;
        var tok = tfMatch[1].toLowerCase();
        var isCorrect = (tok === "正确" || tok === "对" || tok === "√" || tok === "true");
        var rest = String(tfMatch[2] || "").trim();
        rest = rest.replace(/^(?:正确说法|正确答案|应为|改为|实际是|其实是)[：:\s]*/, "").trim();
        return {
          kind: "tf",
          isCorrect: isCorrect,
          correction: isCorrect ? "" : rest,
          strippedMd: strippedMd
        };
      }

      if (qType === "blank") {
        var bk = bodyNoCites.replace(/^(?:填写|答案|应填)[：:\s]*/, "").trim();
        if (!bk) return null;
        var items = [];
        if (/[｜|]/.test(bk)) {
          items = bk.split(/[｜|]+/);
        } else if (/[；;]/.test(bk)) {
          items = bk.split(/[；;]+/);
        } else if (/(?:^|\s)(?:[（(]\d+[）)]|[①②③④⑤⑥⑦⑧⑨⑩]|\d+[\.、．])\s*/.test(bk)) {
          items = bk.split(/(?:^|\s)(?:[（(]\d+[）)]|[①②③④⑤⑥⑦⑧⑨⑩]|\d+[\.、．])\s*/);
        } else {
          items = [bk];
        }
        var blanks = [];
        for (var bi = 0; bi < items.length; bi++) {
          var v = items[bi].trim().replace(/^(?:[（(]\d+[）)]|[①②③④⑤⑥⑦⑧⑨⑩]|\d+[\.、．])\s*/, "").trim();
          if (v) blanks.push(v);
        }
        if (!blanks.length) return null;
        return {
          kind: "blank",
          blanks: blanks,
          strippedMd: strippedMd
        };
      }

      return null;
    }

    function parseEssaySubQuestions(raw) {
      var src = String(raw || "").replace(/\r\n/g, "\n").trim();
      if (!src || src.length < 16 || isChoiceLike(src)) return null;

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

      function extractFlatSubQuestions(textBlock) {
        var block = String(textBlock || "").trim();
        if (!block || block.length < 12) return null;

        var bFenceRanges = [];
        var bFenceRe = /```[\s\S]*?```/g;
        var bfm;
        while ((bfm = bFenceRe.exec(block)) !== null) {
          bFenceRanges.push([bfm.index, bfm.index + bfm[0].length]);
        }
        function inBlockFence(pos) {
          for (var i = 0; i < bFenceRanges.length; i++) {
            if (pos >= bFenceRanges[i][0] && pos < bFenceRanges[i][1]) return true;
          }
          return false;
        }

        function tryExtract(regex, buildLabel, requireSequential) {
          var hits = [];
          regex.lastIndex = 0;
          var m;
          while ((m = regex.exec(block)) !== null) {
            var prefix = m[1] || "";
            var markerStart = m.index + prefix.length;
            if (inBlockFence(markerStart)) continue;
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

          var startIdx = -1;
          for (var i = 0; i < hits.length; i++) {
            if (hits[i].num === 1) { startIdx = i; break; }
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

          var bg = block.slice(0, seqHits[0].start).trim();
          var subs = [];
          for (var k = 0; k < seqHits.length; k++) {
            var endPos = (k + 1 < seqHits.length) ? seqHits[k + 1].start : block.length;
            var text = block.slice(seqHits[k].contentStart, endPos).trim();
            if (text.length >= 3) {
              subs.push({ index: subs.length + 1, num: seqHits[k].num, label: seqHits[k].label, text: text });
            }
          }
          if (subs.length < 2) return null;
          return { background: bg, subQuestions: subs };
        }

        var res = tryExtract(/(^|[\s。！？；：?!;，,])[（(]\s*(\d{1,2})\s*[）)]\s*/g, function (t) { return "(" + t + ")"; }, true);
        if (res) return res;
        res = tryExtract(/(^|[\s。！？；：?!;，,]?)([①②③④⑤⑥⑦⑧⑨⑩])\s*/g, function (t) { return t; }, true);
        if (res) return res;
        res = tryExtract(/(^|[\s。！？；：?!;，,])(?:第\s*([一二三四五六七八九十\d]{1,2})\s*问|问题\s*(\d{1,2}))[：:\s]*/g, function (_, n) { return "第" + n + "问"; }, true);
        if (res) return res;
        res = tryExtract(/(^|\n)\s*(\d{1,2})\s*[\.、．\)）]\s*/g, function (t) { return t + "."; }, true);
        if (res) return res;

        // 兜底：无编号但按行/段末尾带分值标注的子问（如「...（2 分）」「...（4 分）」）
        var rawLines = block.split("\n");
        var scoreRe = /[（(]\s*\d+(?:\.\d+)?\s*分\s*[）)]\s*[。；;！!]?\s*$/;
        var scoreLineIndices = [];
        var offset = 0;
        for (var li = 0; li < rawLines.length; li++) {
          var ln = rawLines[li];
          var trimmed = ln.trim();
          if (trimmed && !inBlockFence(offset) && scoreRe.test(trimmed) && !/^(?:总分|满分|共\s*\d+|本题共)/.test(trimmed)) {
            scoreLineIndices.push(li);
          }
          offset += ln.length + 1;
        }
        if (scoreLineIndices.length >= 2) {
          var firstIdx = scoreLineIndices[0];
          var bgLines = rawLines.slice(0, firstIdx).map(function (x) { return x.trim(); }).filter(Boolean);
          var scoreSubs = [];
          for (var si2 = 0; si2 < scoreLineIndices.length; si2++) {
            var curLi = scoreLineIndices[si2];
            var prevLi = (si2 === 0) ? curLi : (scoreLineIndices[si2 - 1] + 1);
            var segText = rawLines.slice(prevLi, curLi + 1).map(function (x) { return x.trim(); }).filter(Boolean).join("\n");
            if (segText.length >= 4) {
              scoreSubs.push({
                index: scoreSubs.length + 1,
                num: scoreSubs.length + 1,
                label: "(" + (scoreSubs.length + 1) + ")",
                text: segText
              });
            }
          }
          if (scoreSubs.length >= 2) {
            return { background: bgLines.join("\n"), subQuestions: scoreSubs };
          }
        }
        return null;
      }

      // 优先识别两级大题结构（如「题目一：... 1. 2. 3. / 题目二：... 1. 2. / 题目三：... 1. 2.」）
      var secRegex = /(^|\n)\s*((?:题目|问题|任务|场景|部分)\s*[一二三四五六七八九十\d]{1,2}|第\s*[一二三四五六七八九十\d]{1,2}\s*题|[一二三四五六七八九十]\s*、)\s*[：:.\s]*([^\n]*)/g;
      var secHits = [];
      var sm;
      while ((sm = secRegex.exec(src)) !== null) {
        var sPrefix = sm[1] || "";
        var sStart = sm.index + sPrefix.length;
        if (inCodeFence(sStart)) continue;
        var sLabel = (sm[2] || "").replace(/\s+/g, "").replace(/[：:、]+$/, "");
        var sRest = (sm[3] || "").trim();
        secHits.push({
          label: sLabel,
          title: sRest ? (sLabel + "：" + sRest) : sLabel,
          start: sStart,
          bodyStart: sm.index + sm[0].length
        });
      }

      if (secHits.length >= 2) {
        var globalBg = src.slice(0, secHits[0].start).trim();
        var mergedSubs = [];
        for (var si = 0; si < secHits.length; si++) {
          var secEnd = (si + 1 < secHits.length) ? secHits[si + 1].start : src.length;
          var secBody = src.slice(secHits[si].bodyStart, secEnd).trim();
          var nested = extractFlatSubQuestions(secBody);
          if (nested && nested.subQuestions && nested.subQuestions.length >= 2) {
            for (var ni = 0; ni < nested.subQuestions.length; ni++) {
              var nq = nested.subQuestions[ni];
              mergedSubs.push({
                index: mergedSubs.length + 1,
                num: mergedSubs.length + 1,
                label: secHits[si].label + " · " + nq.label,
                sectionTitle: secHits[si].title,
                sectionContext: nested.background || "",
                text: nq.text
              });
            }
          } else if (secBody.length >= 3) {
            mergedSubs.push({
              index: mergedSubs.length + 1,
              num: mergedSubs.length + 1,
              label: secHits[si].label,
              sectionTitle: secHits[si].title,
              sectionContext: "",
              text: secBody
            });
          }
        }
        if (mergedSubs.length >= 2) {
          return { background: globalBg, subQuestions: mergedSubs };
        }
      }

      return extractFlatSubQuestions(src);
    }

    function detectQuestionType(raw, mode, profile) {
      if (mode && mode !== "auto") return mode;
      var s = (raw || "").trim();
      var studyOn = !profile || (profile.enableStudyPipeline !== false && profile.enableExamPipeline !== false);
      if (studyOn && isChoiceLike(s)) return "choice";
      if (studyOn && /判断|对错|正确与否|下列说法.{0,12}(对|错|正确|错误)[？?。\s]*$/.test(s) && s.length < 180) return "tf";
      if (parseEssaySubQuestions(s)) return "essay";
      if (/(error|exception|failed|denied|conflict|timeout|refused|oomkilled|crashloopbackoff|502|504|429|1040|x509)/i.test(s) && s.length < 280) return "error";
      if (studyOn && /_{2,}|（\s*）|\(\s*\)|填空/.test(s) && s.length < 140) return "blank";
      if (
        /设计|方案|流程|步骤|简述|对比|说明如何|sop|模板|架构|案例|排查步骤|安全审计|漏洞分析/i.test(s) ||
        s.length > 180 ||
        (s.length > 95 && /计算|排查|诊断|分析|漏洞|修复|原因|差异|区别|给出命令|列出|配置|脚本/.test(s))
      ) {
        return "essay";
      }
      return "qa";
    }

    function isGenericStem(stem, anchorsConfig) {
      if (!stem) return true;
      var extraNoise = (anchorsConfig && anchorsConfig.genericStemNoise) || [];
      var stripped = stem.replace(/^\s*\d{1,3}\s*[\.．、\)]\s*/, "");
      for (var i = 0; i < extraNoise.length; i++) {
        if (extraNoise[i]) stripped = stripped.split(extraNoise[i]).join("");
      }
      stripped = stripped.replace(/(以下|下列|关于|说法|选项|叙述|描述|说法中|做法|哪项|哪个|哪条|错误的是|正确的是|不正确的是|不当的是|最规范的是|最合理的是|可以|的|是|中|有|以下说法|请问|[（）()？?！!，,。；;：:\s])/g, "");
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

    function extractBackgroundAnchors(bg, anchorsConfig) {
      if (!bg) return "";
      var clean = String(bg).replace(/```[\s\S]*?```/g, " ").replace(/\s+/g, " ").trim();
      if (clean.length <= 75) return clean;
      var patterns = (anchorsConfig && anchorsConfig.backgroundAnchorPatterns) || [];
      var found = [];
      var seen = Object.create(null);
      for (var i = 0; i < patterns.length; i++) {
        var re;
        try { re = new RegExp(patterns[i], "gi"); } catch (e) { continue; }
        var matches = bg.match(re);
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
      return clean.slice(0, 75);
    }

    // 粗略 token 估算（中文约 1.4 字/token，ASCII 约 3.5 字符/token）
    function estimateTokens(str) {
      if (!str) return 0;
      var s = String(str);
      var nonAscii = (s.match(/[^\x00-\x7f]/g) || []).length;
      var ascii = s.length - nonAscii;
      return Math.ceil(nonAscii * 0.85 + ascii * 0.32);
    }

    function trimEvidenceToFit(sysText, otherUserText, evList, minOutTokens) {
      if (!evList || !evList.length) return [];
      var reserve = (minOutTokens || 384) + 180;
      var maxEvTokens = contextWindow - estimateTokens(sysText) - estimateTokens(otherUserText) - reserve;
      if (maxEvTokens <= 60) return [];
      var kept = [];
      var used = 0;
      for (var i = 0; i < evList.length; i++) {
        var ev = evList[i];
        var label = ev.from ? ("[证据" + ev.evidenceId + " · 来自" + ev.from + "] ") : ("[证据" + ev.evidenceId + "] ");
        var line = label + (ev.snippet || "");
        var t = estimateTokens(line) + 2;
        if (used + t <= maxEvTokens) {
          kept.push(line);
          used += t;
        } else if (kept.length === 0 && maxEvTokens > 200) {
          var allowedChars = Math.max(80, Math.floor((maxEvTokens - 20) / 0.9));
          kept.push(label + String(ev.snippet || "").slice(0, allowedChars) + "...");
          break;
        } else {
          break;
        }
      }
      return kept;
    }

    function compressTextToTokenBudget(text, maxTokens) {
      var s = String(text || "").trim();
      if (!s || maxTokens <= 0) return "";
      if (estimateTokens(s) <= maxTokens) return s;
      var ratio = s.length / Math.max(1, estimateTokens(s));
      var targetChars = Math.max(16, Math.floor(maxTokens * ratio * 0.92));
      var marker = "\n...（问题过长已省略中间部分）...\n";
      while (targetChars >= 16) {
        var useMarker = targetChars > marker.length + 24;
        var candidate;
        if (useMarker) {
          var keep = targetChars - marker.length;
          var headLen = Math.floor(keep * 0.65);
          var tailLen = keep - headLen;
          candidate = s.slice(0, headLen) + marker + s.slice(s.length - tailLen);
        } else {
          candidate = s.slice(0, Math.max(8, targetChars)) + "...";
        }
        if (estimateTokens(candidate) <= maxTokens) return candidate;
        targetChars = Math.floor(targetChars * 0.8);
      }
      return s.slice(0, 8) + "...";
    }

    function fitQuestionToBudget(text, maxTokens) {
      var s = String(text || "").trim();
      if (!s || maxTokens <= 0) return { text: "", truncated: !!s };
      if (estimateTokens(s) <= maxTokens) return { text: s, truncated: false };
      return { text: compressTextToTokenBudget(s, maxTokens), truncated: true };
    }

    function makeContextOverflowError(inToks) {
      var ce = new Error("输入内容过长（估算 " + inToks + " tokens），超出当前模型上下文窗口（" + contextWindow + " tokens），请精简问题后重试。");
      ce.name = "ContextOverflowError";
      return ce;
    }

    function isEvidenceRelevant(r, meta, neuralUsed) {
      if (!r || !r.item) return false;
      var hasAnchors = !!(meta && meta.hasAnchors);
      var topScore = (meta && typeof meta.topScore === "number") ? meta.topScore : 0;
      var corpusSize = (meta && typeof meta.corpusSize === "number") ? meta.corpusSize : 0;
      var queryGroupCount = (meta && typeof meta.queryGroupCount === "number") ? meta.queryGroupCount : 0;
      var exactHit = !!r.exactPhraseHit;
      var anchorHits = r.anchorHits || 0;
      var lowDfHits = r.matchedLowDfHits || 0;
      var coverage = r.coverage || 0;
      var minDf = r.minMatchedDfRatio !== undefined ? r.minMatchedDfRatio : 1.0;

      if (neuralUsed) {
        if (hasAnchors && anchorHits === 0 && (r.semSim || 0) < 0.64) return false;
        if ((r.semSim || 0) < 0.45 && !exactHit && anchorHits === 0 && !((r.lexScore || 0) >= 12 && lowDfHits > 0)) return false;
        if ((r.score || 0) < 22 && (r.semSim || 0) < 0.64 && !((r.lexScore || 0) >= 5 && (r.semSim || 0) >= 0.52)) return false;
        if (topScore >= 40 && (r.score || 0) < topScore * 0.35 && (r.semSim || 0) < 0.62 && !exactHit && anchorHits === 0) return false;
        return true;
      }
      if ((r.score || 0) < 3.5) return false;
      if (hasAnchors && anchorHits === 0 && (r.score || 0) < 12) return false;
      if (topScore > 0 && (r.score || 0) < topScore * 0.28 && !exactHit && anchorHits === 0) return false;
      if (corpusSize >= 6 && !exactHit && anchorHits === 0 && lowDfHits === 0 && !(coverage >= 0.6 && (r.score || 0) >= 18)) return false;
      if (queryGroupCount >= 4 && !exactHit && anchorHits === 0 && coverage < 0.25 && (r.score || 0) < 14) return false;
      if ((r.distinctHits || 0) <= 1 && queryGroupCount >= 3 && minDf >= 0.25 && !exactHit && anchorHits === 0) return false;
      return true;
    }

    async function fetchWithTimeout(url, options, timeoutMs, outerSignal) {
      var ctrl = new AbortController();
      var timedOut = false;
      var timer = setTimeout(function () {
        timedOut = true;
        try { ctrl.abort(); } catch (e) {}
      }, timeoutMs);
      var onOuterAbort = null;
      if (outerSignal) {
        if (outerSignal.aborted) {
          clearTimeout(timer);
          var ae0 = new Error("Aborted"); ae0.name = "AbortError"; throw ae0;
        }
        onOuterAbort = function () { try { ctrl.abort(); } catch (e) {} };
        outerSignal.addEventListener("abort", onOuterAbort, { once: true });
      }
      try {
        var reqOpts = Object.assign({}, options || {}, { signal: ctrl.signal });
        return await fetch(url, reqOpts);
      } catch (err) {
        if (timedOut) {
          var te = new Error("请求超时（超过 " + Math.round(timeoutMs / 1000) + " 秒未响应）");
          te.name = "TimeoutError";
          throw te;
        }
        throw err;
      } finally {
        clearTimeout(timer);
        if (outerSignal && onOuterAbort) {
          outerSignal.removeEventListener("abort", onOuterAbort);
        }
      }
    }

    function makeAbortError() {
      var ae = new Error("Aborted");
      ae.name = "AbortError";
      return ae;
    }

    function throwIfCancelled(signal, isStale) {
      if ((signal && signal.aborted) || (isStale && isStale())) {
        throw makeAbortError();
      }
    }

    async function collectRagEvidence(rawInput, engine, neuralEngine, indexItems, optsArg) {
      optsArg = optsArg || {};
      var signal = optsArg.signal || null;
      var isStale = optsArg.isStale || null;
      throwIfCancelled(signal, isStale);

      var maxEvidence = optsArg.maxEvidence || (contextWindow >= 8192 ? 8 : 5);
      var anchorsConfig = optsArg.anchorsConfig || null;
      var charBudget = optsArg.charBudget || (contextWindow >= 8192 ? 4500 : (contextWindow >= 6144 ? 3000 : 1800));
      var parsed = engine.parseQuestionOptions(rawInput);
      var queries = [];
      var queryLabels = [];

      if (parsed && parsed.options && parsed.options.length >= 2) {
        var stemClean = (parsed.stem || "").trim();
        var emptyStem = isGenericStem(stemClean, anchorsConfig);
        if (stemClean.length >= 4 && !emptyStem) {
          queries.push(stemClean);
          queryLabels.push("题干");
        }
        for (var oi = 0; oi < parsed.options.length; oi++) {
          var op = parsed.options[oi];
          var optQuery = (!emptyStem && stemClean.length <= 45) ? (stemClean + " " + op.text) : op.text;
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
      var neuralDegraded = false;
      if (neuralEngine && neuralEngine.isReady()) {
        try {
          cosList = await neuralEngine.encodeBatchAndScore(queries, { signal: signal });
          if (!cosList) neuralDegraded = true;
        } catch (e) {
          if ((e && e.name === "AbortError") || (signal && signal.aborted) || (isStale && isStale())) {
            throw makeAbortError();
          }
          cosList = null;
          neuralDegraded = true;
        }
      }
      throwIfCancelled(signal, isStale);

      var neuralUsedAny = false;
      var perQueryTop = [];
      for (var qi = 0; qi < queries.length; qi++) {
        throwIfCancelled(signal, isStale);
        var qText = queries[qi];
        var usedN = !!(cosList && cosList[qi]);
        if (usedN) neuralUsedAny = true;
        var lex = engine.search(qText, { maxResults: usedN ? indexItems.length : 12 });
        var res = usedN ? engine.fuseWithNeural(qText, lex, cosList[qi], { maxResults: 8 }) : lex;
        var filtered = (res.results || []).filter(function (r) {
          return isEvidenceRelevant(r, res, usedN);
        });
        perQueryTop.push({ label: queryLabels[qi], query: qText, results: filtered });
      }

      var isOptPath = !!(parsed && parsed.options && parsed.options.length >= 2);
      var optQueryCount = 0;
      var hasStemQuery = false;
      for (var ql = 0; ql < queryLabels.length; ql++) {
        if (queryLabels[ql] === "题干") hasStemQuery = true;
        else if (queryLabels[ql].indexOf("选项") === 0) optQueryCount++;
      }
      var defaultMaxEv = contextWindow >= 8192 ? 8 : 5;
      var maxEvidence = optsArg.maxEvidence
        ? optsArg.maxEvidence
        : (isOptPath ? Math.max(defaultMaxEv, optQueryCount + (hasStemQuery ? 1 : 0)) : defaultMaxEv);

      var picked = [];
      var pickedByIdx = Object.create(null);
      var totalChars = 0;
      var defaultSnipMax = contextWindow >= 8192 ? 640 : 420;

      function tryAdd(r, fromLabel, customSnipMax, allowOverBudget) {
        if (!r) return false;
        if (pickedByIdx[r.idx]) {
          var existing = pickedByIdx[r.idx];
          if (fromLabel && existing.from.indexOf(fromLabel) === -1) {
            existing.from += "/" + fromLabel;
          }
          return false;
        }
        var snipCap = customSnipMax || (contextWindow >= 8192
          ? ((r.item && r.item.stype === "code") ? 760 : defaultSnipMax)
          : defaultSnipMax);
        var snip = formatEvidenceSnippet(r.item, snipCap);
        if (!allowOverBudget && picked.length > 0 && totalChars + snip.length > charBudget) return false;
        totalChars += snip.length;
        var evObj = {
          evidenceId: picked.length + 1,
          from: fromLabel,
          score: r.score,
          semSim: r.semSim || 0,
          semPct: r.semPct || Math.round(Math.max(0, Math.min(1, r.semSim || 0)) * 100),
          item: r.item,
          snippet: snip
        };
        pickedByIdx[r.idx] = evObj;
        picked.push(evObj);
        return true;
      }

      if (isOptPath) {
        // 先保证每个选项至少有 1 条证据（共享命中则合并来源标记，并尝试下一条未选证据），再补题干与高分池
        var optSnipMax = Math.min(defaultSnipMax, Math.max(180, Math.floor(charBudget / Math.max(1, optQueryCount + (hasStemQuery ? 1 : 0)))));
        for (var pq = 0; pq < perQueryTop.length && picked.length < maxEvidence; pq++) {
          if (perQueryTop[pq].label === "题干") continue;
          var optRes = perQueryTop[pq].results;
          var addedOpt = false;
          for (var oc = 0; oc < optRes.length; oc++) {
            if (pickedByIdx[optRes[oc].idx]) {
              if (optRes[oc].from !== perQueryTop[pq].label) {
                var exEv = pickedByIdx[optRes[oc].idx];
                if (exEv.from.indexOf(perQueryTop[pq].label) === -1) exEv.from += "/" + perQueryTop[pq].label;
              }
              continue;
            }
            if (tryAdd(optRes[oc], perQueryTop[pq].label, optSnipMax, true)) {
              addedOpt = true;
              break;
            }
          }
          if (!addedOpt && optRes.length > 0 && pickedByIdx[optRes[0].idx]) {
            var sharedEv = pickedByIdx[optRes[0].idx];
            if (sharedEv.from.indexOf(perQueryTop[pq].label) === -1) sharedEv.from += "/" + perQueryTop[pq].label;
          }
        }
        if (perQueryTop.length && perQueryTop[0].label === "题干") {
          var stemRes = perQueryTop[0].results;
          for (var sr = 0; sr < Math.min(2, stemRes.length) && picked.length < maxEvidence; sr++) {
            tryAdd(stemRes[sr], "题干");
          }
        }
      } else if (perQueryTop.length && perQueryTop[0].label === "题干") {
        var stemRes2 = perQueryTop[0].results;
        for (var sr2 = 0; sr2 < Math.min(2, stemRes2.length) && picked.length < maxEvidence; sr2++) {
          tryAdd(stemRes2[sr2], "题干");
        }
      }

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
        isOptionMultiPath: isOptPath,
        queriesUsed: queryLabels,
        primaryResults: perQueryTop.length ? perQueryTop[0].results : [],
        isNegated: engine.detectNegation(rawInput),
        neuralUsed: neuralUsedAny,
        neuralDegraded: neuralDegraded
      };
    }

    async function collectSubQuestionRagEvidence(parsedEssay, engine, neuralEngine, indexItems, optsArg) {
      optsArg = optsArg || {};
      var signal = optsArg.signal || null;
      var isStale = optsArg.isStale || null;
      throwIfCancelled(signal, isStale);

      var maxPerSub = optsArg.maxPerSub || 5;
      var anchorsConfig = optsArg.anchorsConfig || null;
      var bgAnchors = extractBackgroundAnchors(parsedEssay.background, anchorsConfig);
      var subs = parsedEssay.subQuestions || [];
      var queries = [];
      var queryLabels = [];

      for (var i = 0; i < subs.length; i++) {
        var sq = subs[i];
        var sqText = (sq.text || "").trim();
        var secParts = [];
        if (sq.sectionTitle) secParts.push(sq.sectionTitle);
        if (sq.sectionContext) secParts.push(extractBackgroundAnchors(sq.sectionContext, anchorsConfig) || sq.sectionContext.slice(0, 120));
        var qParts = [];
        if (bgAnchors) qParts.push(bgAnchors);
        if (secParts.length) qParts.push(secParts.join(" "));
        qParts.push(sqText);
        queries.push(qParts.join(" ").trim());
        queryLabels.push(sq.label ? sq.label : ("第" + (i + 1) + "问"));
      }

      var cosList = null;
      var neuralDegraded = false;
      if (neuralEngine && neuralEngine.isReady() && queries.length) {
        try {
          cosList = await neuralEngine.encodeBatchAndScore(queries, { signal: signal });
          if (!cosList) neuralDegraded = true;
        } catch (e) {
          if ((e && e.name === "AbortError") || (signal && signal.aborted) || (isStale && isStale())) {
            throw makeAbortError();
          }
          cosList = null;
          neuralDegraded = true;
        }
      }
      throwIfCancelled(signal, isStale);

      var allEvidence = [];
      var globalByIdx = Object.create(null);
      var subEvidenceLists = [];
      var perSubCharBudget = contextWindow >= 8192 ? 3200 : 1200;
      var neuralUsedAny = false;

      for (var qi = 0; qi < subs.length; qi++) {
        throwIfCancelled(signal, isStale);
        var qText = queries[qi];
        var fromLabel = queryLabels[qi];
        var usedN = !!(cosList && cosList[qi]);
        if (usedN) neuralUsedAny = true;
        var lex = engine.search(qText, { maxResults: usedN ? indexItems.length : 16 });
        var res = usedN ? engine.fuseWithNeural(qText, lex, cosList[qi], { maxResults: 10 }) : lex;
        var cands = (res.results || []).filter(function (r) {
          return isEvidenceRelevant(r, res, usedN);
        });
        var subPicked = [];
        var subSeen = Object.create(null);
        var subChars = 0;

        for (var c = 0; c < cands.length && subPicked.length < maxPerSub; c++) {
          var r = cands[c];
          if (!r || subSeen[r.idx]) continue;
          var snipMax = contextWindow >= 8192
            ? ((r.item && r.item.stype === "code") ? 820 : 620)
            : ((r.item && r.item.stype === "code") ? 520 : 420);
          var snip = formatEvidenceSnippet(r.item, snipMax);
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

      var subNegated = subs.map(function (s) {
        return engine.detectNegation((s && s.text) || "");
      });

      return {
        isSubQuestionMultiPath: true,
        background: parsedEssay.background || "",
        subQuestions: subs,
        subEvidenceLists: subEvidenceLists,
        subNegated: subNegated,
        evidence: allEvidence,
        queriesUsed: queryLabels,
        isNegated: subNegated.some(Boolean),
        neuralUsed: neuralUsedAny,
        neuralDegraded: neuralDegraded
      };
    }

    function mergeProfile(profile) {
      var p = profile || {};
      return {
        rolePrompt: p.rolePrompt || DEFAULT_PROFILE.rolePrompt,
        coreRules: Array.isArray(p.coreRules) && p.coreRules.length ? p.coreRules : DEFAULT_PROFILE.coreRules,
        essayRules: Array.isArray(p.essayRules) && p.essayRules.length ? p.essayRules : DEFAULT_PROFILE.essayRules,
        choiceHint: p.choiceHint || "",
        enableStudyPipeline: p.enableStudyPipeline !== false && p.enableExamPipeline !== false
      };
    }

    function buildMessages(rawQuestion, qType, ragResult, profile, opts) {
      opts = opts || {};
      var styleKey = resolveAnswerStyle(opts.answerStyle);
      var styleInstruction = ANSWER_STYLE_PROMPTS[styleKey] || "";
      var rewriteHint = (typeof opts.rewriteHint === "string" && opts.rewriteHint.trim()) ? opts.rewriteHint.trim() : "";

      // 无知识库纯对话模式（单轮，严格按上下文预算压缩）
      if (!ragResult) {
        var pureSys = "你是 LoreBox（知匣）离线本地 AI 助手。当前未挂载知识库，处于纯本地模型对话模式。请清晰、准确、简洁地用中文回答问题。";
        if (styleInstruction) pureSys += "\n" + styleInstruction;
        if (rewriteHint) pureSys += "\n" + rewriteHint;
        var pureMinOut = Math.min(512, Math.floor(contextWindow * 0.25));
        var pureQMax = contextWindow - estimateTokens(pureSys) - pureMinOut - 180;
        if (pureQMax < 64) {
          throw makeContextOverflowError(estimateTokens(pureSys) + estimateTokens(rawQuestion));
        }
        var pureFitted = fitQuestionToBudget(rawQuestion, pureQMax);
        var pureUserContent = pureFitted.truncated
          ? ("（注：原始问题过长，已自动省略中间部分以适配当前上下文窗口）\n" + pureFitted.text)
          : pureFitted.text;
        var pureMsgs = [
          { role: "system", content: pureSys },
          { role: "user", content: pureUserContent }
        ];
        if (pureFitted.truncated) pureMsgs._truncated = true;
        return pureMsgs;
      }

      var prof = mergeProfile(profile);
      var sysLines = [prof.rolePrompt, "核心准则："].concat(prof.coreRules);
      if (styleInstruction) sysLines.push(styleInstruction);
      if (rewriteHint) sysLines.push(rewriteHint);

      if (qType === "choice") {
        var extraChoice = prof.choiceHint ? ("，" + prof.choiceHint) : "";
        if (isMultiChoiceQuestion(rawQuestion)) {
          sysLines.push("输出格式：先用 2~4 行简洁分析，逐项简判 A/B/C/D 对错并标注 `[证据k]`" + extraChoice + "。最后一行必须单独输出 `**【结论】答案：ACD**`（将所有正确选项的大写字母按字母序连排，不加空格或顿号）。");
        } else {
          sysLines.push("输出格式：先用 2~4 行简洁分析（计算题先写公式再代入数字；概念/空题干题逐项简判 A/B/C/D 对错并标注 `[证据k]`" + extraChoice + "）。最后一行必须单独输出 `**【结论】答案：X**`（X 为单个大写字母，如 B；选错误项也只写字母或括号注明）。");
        }
      } else if (qType === "tf") {
        sysLines.push("输出格式：先用 1~2 行列出依据 `[证据k]` 核对关键数字与正反极性，最后一行必须单独输出 `**【结论】正确**` 或 `**【结论】错误｜正确说法：<一句话正确表述>**`。");
      } else if (qType === "blank") {
        sysLines.push("输出格式：先用 1 行说明依据 `[证据k]`，最后一行必须单独输出 `**【结论】填写：1. <第1空答案> ｜ 2. <第2空答案>**`（单空直接写 `**【结论】填写：<答案>**`）。");
      } else if (qType === "error") {
        sysLines.push("输出格式：第一行 `**【结论】<一句话根因>**`，随后列出「排查与修复步骤」与「防复发要点」，引用 `[证据k]`。");
      } else if (qType === "essay") {
        sysLines = sysLines.concat(prof.essayRules);
        sysLines.push("输出格式：第一行 `**【结论】核心作答框架**`，随后分条清晰作答并标注 `[证据k]`。");
      } else {
        sysLines.push("输出格式：先给直接结论（可用 `**【结论】...**` 突出），随后分点说明要点、命令或依据并标注 `[证据k]`。");
      }

      var sysText = sysLines.join("\n");
      var negHint = ragResult.isNegated ? "\n【注意】本题含否定/反向问法，请务必核对并选出「错误/不正确/禁止」项！" : "";
      var minOutTokens = (qType === "essay"
        ? (contextWindow >= 8192 ? 1200 : 600)
        : ((qType === "choice" || qType === "tf" || qType === "blank") ? 384 : 512));

      var hasEvidence = !!(ragResult.evidence && ragResult.evidence.length);
      var qTextClean = String(rawQuestion || "").trim();
      var evReserve = hasEvidence ? Math.min(600, Math.floor(contextWindow * 0.25)) : 0;
      var qMaxTokens = Math.max(180, contextWindow - estimateTokens(sysText) - minOutTokens - 220 - evReserve);
      var qFit = fitQuestionToBudget(qTextClean, qMaxTokens);
      var qFitted = qFit.text;

      var questionPart = "【参考证据】\n\n\n【当前问题】\n" + qFitted + negHint;
      var evText = "（未检索到高相关原文）";
      if (hasEvidence) {
        var fitted = trimEvidenceToFit(sysText, questionPart, ragResult.evidence, minOutTokens);
        if (fitted.length) {
          evText = fitted.join("\n\n");
        } else {
          evText = "（已检索到相关原文，但输入过长导致上下文空间不足未能附入；请提示用户缩短提问或在右侧证据栏查看原文。）";
        }
      }

      var truncNotice = qFit.truncated ? "（注：原始问题过长，已自动省略中间部分以适配当前上下文窗口）\n" : "";
      var userPrompt = truncNotice + "【参考证据】\n" + evText + "\n\n【当前问题】\n" + qFitted + negHint;

      var msgs = [
        { role: "system", content: sysText },
        { role: "user", content: userPrompt }
      ];
      if (qFit.truncated) msgs._truncated = true;
      return msgs;
    }

    function buildSubQuestionMessages(background, subQ, subEvidence, subIndex, totalSubs, profile, isNegated, opts) {
      opts = opts || {};
      var styleKey = resolveAnswerStyle(opts.answerStyle);
      var styleInstruction = ANSWER_STYLE_PROMPTS[styleKey] || "";
      var rewriteHint = (typeof opts.rewriteHint === "string" && opts.rewriteHint.trim()) ? opts.rewriteHint.trim() : "";
      var prof = mergeProfile(profile);
      var sysLines = [
        prof.rolePrompt + " 当前正在逐小问分步作答第 " + subIndex + " / " + totalSubs + " 问。",
        "核心准则：",
        "1. 只作答【当前小问】，不要提前回答其他小问，不要复述题干，不要写套话，直接输出结构化要点。",
        "2. 优先严格依据【本小问参考证据】作答，关键数字、命令、参数忠实于原文，标注 `[证据k]`。",
        "3. 若【本小问参考证据】未覆盖该考点，先在第一行写「⚠️ 知识库无直接原文，以下基于通用知识推理：」，再严谨作答。",
        "4. 严格审题：若题干或括号内明确指定了参数/格式要求（如「需体现 -l 与 -p」），必须在命令中真实写出该参数并解释其真实含义，不得用互斥参数替代或遗漏；涉及数量计算时必须先逐项列出「参与方 → 节点数」再求和，算出正确结果后严禁自我推翻；涉及日志故障须分清「日志直接现象/机制」与「底层根因」；涉及清理数据重启节点须写全「停节点 → 清数据 → 启节点 → 验日志」完整步骤与路径。"
      ].concat(prof.essayRules);
      if (styleInstruction) sysLines.push(styleInstruction);
      if (rewriteHint) sysLines.push(rewriteHint);

      var sysText = sysLines.join("\n");
      var hasSubEv = !!(subEvidence && subEvidence.length);
      var minOutToks = 400;
      var evReserve = hasSubEv ? Math.min(500, Math.floor(contextWindow * 0.22)) : 0;
      var textBudget = contextWindow - estimateTokens(sysText) - minOutToks - 220 - evReserve;
      if (textBudget < 96) {
        textBudget = Math.max(64, contextWindow - estimateTokens(sysText) - 240);
      }
      var anyTruncated = false;

      var bgClean = String(background || "").trim();
      var secBlockRaw = (subQ.sectionTitle || subQ.sectionContext)
        ? [subQ.sectionTitle || "", subQ.sectionContext || ""].filter(Boolean).join("\n")
        : "";
      var negHint = (isNegated || (subQ && subQ.isNegated))
        ? "\n【注意】本小问含否定/反向问法，请务必核对并重点指出「错误/不符合/不属于/禁止」项！"
        : "";

      var subMaxTokens = Math.max(96, Math.floor(textBudget * (bgClean || secBlockRaw ? 0.55 : 0.90)));
      var subFit = fitQuestionToBudget(subQ.text || "", subMaxTokens);
      if (subFit.truncated) anyTruncated = true;

      var remBudget = Math.max(0, textBudget - estimateTokens(subFit.text) - estimateTokens(negHint) - 40);
      var tailParts = [];
      if (bgClean) {
        var bgShare = secBlockRaw ? Math.floor(remBudget * 0.55) : remBudget;
        var bgFit = fitQuestionToBudget(bgClean, Math.min(contextWindow >= 8192 ? 750 : 420, Math.max(0, bgShare)));
        if (bgFit.truncated) anyTruncated = true;
        if (bgFit.text) {
          tailParts.push("【全局背景信息】\n" + bgFit.text);
          remBudget = Math.max(0, remBudget - estimateTokens(bgFit.text) - 16);
        }
      }
      if (secBlockRaw) {
        var secFit = fitQuestionToBudget(secBlockRaw, Math.min(contextWindow >= 8192 ? 600 : 350, Math.max(0, remBudget)));
        if (secFit.truncated) anyTruncated = true;
        if (secFit.text) {
          tailParts.push("【本大题补充背景/日志】\n" + secFit.text);
        }
      }
      tailParts.push("【当前作答（第 " + subIndex + "/" + totalSubs + " 问）】\n" + (subQ.label || "") + " " + subFit.text + negHint);
      tailParts.push("请直接分条给出本小问的完整答案：");

      var evText = "（未检索到直接相关原文）";
      if (hasSubEv) {
        var evNoFrom = subEvidence.map(function (ev) {
          return { evidenceId: ev.evidenceId, snippet: ev.snippet };
        });
        var fittedSub = trimEvidenceToFit(sysText, "【本小问参考证据】\n\n\n" + tailParts.join("\n\n"), evNoFrom, minOutToks);
        if (fittedSub.length) {
          evText = fittedSub.join("\n\n");
        } else {
          evText = "（已检索到本小问相关原文，但上下文空间不足未能附入，请在右侧证据栏查看。）";
        }
      }

      var truncPrefix = anyTruncated ? "（注：部分输入内容过长，已自动省略中间部分以适配当前上下文窗口）\n" : "";
      var userParts = [truncPrefix + "【本小问参考证据】\n" + evText].concat(tailParts);

      var subMsgs = [
        { role: "system", content: sysText },
        { role: "user", content: userParts.join("\n\n") }
      ];
      if (anyTruncated) subMsgs._truncated = true;
      return subMsgs;
    }

    function resolveMaxTokens(qType, explicitMax, messages) {
      var desired = explicitMax && explicitMax > 0 ? explicitMax : (
        (qType === "choice" || qType === "tf" || qType === "blank") ? 512 :
        qType === "essay_sub" ? (contextWindow >= 8192 ? 720 : 512) :
        qType === "essay" ? (contextWindow >= 8192 ? 1600 : 1024) :
        (qType === "error" || qType === "qa") ? (contextWindow >= 8192 ? 900 : 768) : 768
      );
      // 动态上下文安全护栏：防止输入 + max_tokens 超过 contextWindow
      if (Array.isArray(messages)) {
        var inToks = 0;
        for (var i = 0; i < messages.length; i++) inToks += estimateTokens(messages[i].content);
        var avail = Math.max(256, contextWindow - inToks - 180);
        if (desired > avail) desired = avail;
      }
      return desired;
    }

    async function checkHealth() {
      var ok = false;
      var loading = false;
      try {
        var r = await fetchWithTimeout(baseUrl + "/health", { method: "GET", cache: "no-store" }, 3500);
        if (r.ok) ok = true;
        else if (r.status === 503) loading = true;
      } catch (e) {}

      if (ok || !loading) {
        try {
          var r2 = await fetchWithTimeout(baseUrl + "/v1/models", { method: "GET", cache: "no-store" }, 3500);
          if (r2.ok) {
            ok = true;
            var j = await r2.json().catch(function () { return null; });
            if (j && j.data && j.data[0] && j.data[0].id) {
              var rawId = String(j.data[0].id);
              // 提取可读文件名（去掉路径与 .gguf 后缀）
              loadedModelName = rawId.replace(/^.*[\\/]/, "").replace(/\.gguf$/i, "");
            }
          }
        } catch (e2) {}
      }

      if (ok) {
        var syncedCtx = 0;
        try {
          var r3 = await fetchWithTimeout(baseUrl + "/props", { method: "GET", cache: "no-store" }, 3500);
          if (r3.ok) {
            var p = await r3.json().catch(function () { return null; });
            var nCtx = (p && p.default_generation_settings && typeof p.default_generation_settings.n_ctx === "number")
              ? p.default_generation_settings.n_ctx
              : (p && typeof p.n_ctx === "number" ? p.n_ctx : 0);
            if (isFinite(nCtx) && nCtx >= 1024) {
              syncedCtx = Math.floor(nCtx);
            }
          }
        } catch (e3) {}
        contextWindow = syncedCtx >= 1024 ? syncedCtx : 4096;
      }
      return { ok: ok, loading: loading, model: loadedModelName, contextWindow: contextWindow };
    }

    function abort() {
      activeRunId++;
      var r = activeReader;
      activeReader = null;
      var c = currentAbort;
      currentAbort = null;
      if (c) {
        try { c.abort(); } catch (e) {}
      }
      if (r) {
        try {
          var p = r.cancel();
          if (p && typeof p.catch === "function") p.catch(function () {});
        } catch (e) {}
      }
    }

    function formatServerError(status, rawText) {
      var detail = String(rawText || "").trim().slice(0, 240);
      if (typeof console !== "undefined" && console.warn && detail) {
        console.warn("[LoreBox LLM Error]", status || "SSE", detail);
      }
      var msg;
      if (status === 503 || /loading|busy|unavailable/i.test(detail)) {
        msg = "本地模型正在加载或繁忙，请稍候几秒重试。";
      } else if (status === 404) {
        msg = "本地模型接口不存在（HTTP 404），请确认启动脚本版本匹配。";
      } else if (/context|token|n_ctx|overflow|too long|exceed/i.test(detail)) {
        msg = "输入内容超出当前模型上下文长度，请缩短问题后重试。";
      } else if (status >= 500) {
        msg = "本地模型服务内部异常（HTTP " + status + "），请查看启动窗口日志或重启服务。";
      } else if (status > 0) {
        msg = "模型服务请求失败（HTTP " + status + "），请稍后重试或查看控制台详情。";
      } else {
        msg = "模型服务返回异常，请稍后重试或查看启动窗口日志。";
      }
      var err = new Error(msg);
      err.detail = detail;
      if (status > 0) err.status = status;
      return err;
    }

    async function streamSolve(params) {
      var outerSignal = params.signal || null;
      var isStale = params.isStale || null;
      if (!params._preserveRunId) {
        abort();
      } else {
        if (currentAbort) {
          try { currentAbort.abort(); } catch (e) {}
          currentAbort = null;
        }
        if (activeReader) {
          try {
            var rp = activeReader.cancel();
            if (rp && typeof rp.catch === "function") rp.catch(function () {});
          } catch (e) {}
          activeReader = null;
        }
      }
      var myRunId = activeRunId;
      throwIfCancelled(outerSignal, isStale);

      // 本地上下文溢出前置拦截，避免发出必败的超大请求
      if (Array.isArray(params.messages)) {
        var estInToks = 0;
        for (var mi = 0; mi < params.messages.length; mi++) {
          estInToks += estimateTokens(params.messages[mi] && params.messages[mi].content);
        }
        if (estInToks + 64 > contextWindow) {
          throw makeContextOverflowError(estInToks);
        }
      }

      var ctrl = new AbortController();
      currentAbort = ctrl;
      var onOuterAbort = null;
      if (outerSignal) {
        onOuterAbort = function () {
          try { ctrl.abort(); } catch (e) {}
        };
        outerSignal.addEventListener("abort", onOuterAbort, { once: true });
      }

      function cleanupOuterSignal() {
        if (outerSignal && onOuterAbort) {
          outerSignal.removeEventListener("abort", onOuterAbort);
          onOuterAbort = null;
        }
      }

      var headersTimeoutMs = typeof params.headersTimeoutMs === "number" ? params.headersTimeoutMs : 60000;
      var idleTimeoutMs = typeof params.idleTimeoutMs === "number" ? params.idleTimeoutMs : 45000;
      var qType = params.qType || "qa";
      var maxTokens = resolveMaxTokens(qType, params.maxTokens, params.messages);
      var repeatPenalty = typeof params.repeatPenalty === "number" ? params.repeatPenalty : 1.05;
      var frequencyPenalty = typeof params.frequencyPenalty === "number" ? params.frequencyPenalty : 0;
      var tStart = performance.now();
      var tFirstToken = null;
      var ttft = null;
      var fullText = "";
      var streamTokens = 0;
      var serverTps = 0;
      var serverTokens = 0;
      var serverGenMs = 0;
      var finishReason = "";

      function isAbortedNow() {
        return ctrl.signal.aborted || myRunId !== activeRunId || (outerSignal && outerSignal.aborted) || (isStale && isStale());
      }

      var resp;
      var headersTimedOut = false;
      var headersTimer = setTimeout(function () {
        headersTimedOut = true;
        try { ctrl.abort(); } catch (e) {}
      }, headersTimeoutMs);
      try {
        resp = await fetch(baseUrl + "/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify({
            model: loadedModelName || "local-llm",
            messages: params.messages,
            temperature: typeof params.temperature === "number" ? params.temperature : 0.15,
            top_p: 0.85,
            repeat_penalty: repeatPenalty,
            frequency_penalty: frequencyPenalty,
            max_tokens: maxTokens,
            cache_prompt: true,
            stream: true,
            stream_options: { include_usage: true }
          })
        });
      } catch (eReq) {
        clearTimeout(headersTimer);
        cleanupOuterSignal();
        if (currentAbort === ctrl) currentAbort = null;
        if (headersTimedOut) {
          var te0 = new Error("请求超时（超过 " + Math.round(headersTimeoutMs / 1000) + " 秒未响应）");
          te0.name = "TimeoutError";
          throw te0;
        }
        if (isAbortedNow()) throw makeAbortError();
        throw eReq;
      } finally {
        clearTimeout(headersTimer);
      }
      if (isAbortedNow()) {
        cleanupOuterSignal();
        if (currentAbort === ctrl) currentAbort = null;
        if (resp && resp.body && typeof resp.body.cancel === "function") {
          try {
            var cp0 = resp.body.cancel();
            if (cp0 && typeof cp0.catch === "function") cp0.catch(function () {});
          } catch (e) {}
        }
        throw makeAbortError();
      }
      if (!resp.ok) {
        cleanupOuterSignal();
        if (currentAbort === ctrl) currentAbort = null;
        var errTxt = await resp.text().catch(function () { return ""; });
        throw formatServerError(resp.status, errTxt);
      }
      if (!resp.body || typeof resp.body.getReader !== "function") {
        cleanupOuterSignal();
        if (currentAbort === ctrl) currentAbort = null;
        throw new Error("本地模型服务未返回流式响应");
      }

      var reader = resp.body.getReader();
      activeReader = reader;
      var decoder = new TextDecoder("utf-8");
      var buffer = "";
      var streamFailed = false;
      var idleTimedOut = false;

      function processSseLine(rawLine) {
        if (isAbortedNow()) throw makeAbortError();
        var line = String(rawLine || "").trim();
        if (!line || line.indexOf("data:") !== 0) return;
        var payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") return;
        var obj;
        try {
          obj = JSON.parse(payload);
        } catch (je) {
          return;
        }
        if (obj && obj.error) {
          var emsg = (typeof obj.error === "string") ? obj.error : (obj.error.message || JSON.stringify(obj.error));
          throw formatServerError(0, emsg);
        }
        if (obj && obj.timings) {
          if (typeof obj.timings.predicted_per_second === "number" && obj.timings.predicted_per_second > 0) {
            serverTps = obj.timings.predicted_per_second;
          }
          if (typeof obj.timings.predicted_n === "number" && obj.timings.predicted_n > 0) {
            serverTokens = obj.timings.predicted_n;
          }
          if (typeof obj.timings.predicted_ms === "number" && obj.timings.predicted_ms > 0) {
            serverGenMs = obj.timings.predicted_ms;
          }
        }
        if (obj && obj.usage && typeof obj.usage.completion_tokens === "number" && obj.usage.completion_tokens > 0) {
          if (!serverTokens) serverTokens = obj.usage.completion_tokens;
        }
        var ch0 = obj && obj.choices && obj.choices[0];
        if (ch0 && typeof ch0.finish_reason === "string" && ch0.finish_reason) {
          finishReason = ch0.finish_reason;
        }
        var delta = ch0 && ch0.delta && ch0.delta.content;
        if (delta && !isAbortedNow()) {
          var now = performance.now();
          if (ttft === null) {
            tFirstToken = now;
            ttft = (now - tStart) / 1000;
          }
          streamTokens++;
          fullText += delta;
          var genSecNow = tFirstToken !== null ? (now - tFirstToken) / 1000 : 0;
          var liveTps = serverTps > 0 ? serverTps : (streamTokens >= 2 && genSecNow > 0.05 ? streamTokens / genSecNow : 0);
          if (params.onDelta && !isAbortedNow()) params.onDelta(fullText, ttft, (now - tStart) / 1000, liveTps);
        }
      }

      function readChunkWithIdleTimeout() {
        return new Promise(function (resolve, reject) {
          if (isAbortedNow()) {
            reject(makeAbortError());
            return;
          }
          var done = false;
          var onAbort = null;
          function cleanupWait() {
            clearTimeout(timer);
            if (onAbort) {
              ctrl.signal.removeEventListener("abort", onAbort);
              onAbort = null;
            }
          }
          var timer = setTimeout(function () {
            if (done) return;
            done = true;
            idleTimedOut = true;
            cleanupWait();
            try { ctrl.abort(); } catch (e) {}
            try {
              var cp = reader.cancel();
              if (cp && typeof cp.catch === "function") cp.catch(function () {});
            } catch (e) {}
            var te = new Error("模型响应超时（超过 " + Math.round(idleTimeoutMs / 1000) + " 秒未输出新内容）");
            te.name = "TimeoutError";
            reject(te);
          }, idleTimeoutMs);
          onAbort = function () {
            if (done) return;
            done = true;
            cleanupWait();
            try {
              var cp2 = reader.cancel();
              if (cp2 && typeof cp2.catch === "function") cp2.catch(function () {});
            } catch (e) {}
            reject(makeAbortError());
          };
          ctrl.signal.addEventListener("abort", onAbort, { once: true });
          reader.read().then(function (val) {
            if (done) return;
            done = true;
            cleanupWait();
            resolve(val);
          }, function (err) {
            if (done) return;
            done = true;
            cleanupWait();
            if (isAbortedNow()) {
              reject(makeAbortError());
            } else {
              reject(err);
            }
          });
        });
      }

      try {
        while (true) {
          if (isAbortedNow()) throw makeAbortError();
          var step = await readChunkWithIdleTimeout();
          if (isAbortedNow()) throw makeAbortError();
          if (step.done) break;
          buffer += decoder.decode(step.value, { stream: true });
          var lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || "";
          for (var i = 0; i < lines.length; i++) {
            processSseLine(lines[i]);
          }
        }
        if (isAbortedNow()) throw makeAbortError();
        // Flush 解码器并处理可能无换行结尾的最后一行 SSE 数据
        buffer += decoder.decode();
        if (buffer.trim()) {
          var tailLines = buffer.split(/\r?\n/);
          for (var ti = 0; ti < tailLines.length; ti++) {
            processSseLine(tailLines[ti]);
          }
        }
      } catch (eStream) {
        streamFailed = true;
        if (!idleTimedOut && isAbortedNow()) throw makeAbortError();
        throw eStream;
      } finally {
        cleanupOuterSignal();
        if (activeReader === reader) activeReader = null;
        if (currentAbort === ctrl) currentAbort = null;
        if (streamFailed || isAbortedNow()) {
          try {
            var cpEnd = reader.cancel();
            if (cpEnd && typeof cpEnd.catch === "function") cpEnd.catch(function () {});
          } catch (e) {}
        } else {
          try {
            if (typeof reader.releaseLock === "function") reader.releaseLock();
          } catch (e) {}
        }
      }

      if (isAbortedNow()) throw makeAbortError();
      if (!fullText.trim()) {
        throw new Error("模型未返回有效回答（可能触发上下文限制或服务异常，请重试或缩短问题）");
      }

      var tEnd = performance.now();
      var totalSec = (tEnd - tStart) / 1000;
      var genMs = serverGenMs > 0 ? serverGenMs : (tFirstToken !== null ? Math.max(1, tEnd - tFirstToken) : 0);
      var finalTokens = serverTokens || streamTokens;
      var finalTps = serverTps > 0 ? serverTps : (finalTokens > 0 && genMs > 20 ? finalTokens / (genMs / 1000) : 0);
      return {
        text: fullText,
        ttft: ttft || 0,
        totalSec: totalSec,
        tokens: finalTokens,
        genMs: genMs,
        tps: finalTps,
        finishReason: finishReason
      };
    }

    async function solveEssayStepByStep(params) {
      abort();
      var myRunId = activeRunId;
      var outerSignal = params.signal || null;
      var ragRes = params.ragResult;
      var subs = ragRes.subQuestions || [];
      var subEvs = ragRes.subEvidenceLists || [];
      var totalSubs = subs.length;
      var tOverallStart = performance.now();
      var firstTtft = null;
      var totalTokens = 0;
      var totalGenMs = 0;
      var completedSections = [];
      var truncatedSubs = [];
      var anyInputTruncated = false;

      for (var i = 0; i < totalSubs; i++) {
        if (myRunId !== activeRunId || (outerSignal && outerSignal.aborted) || (params.isStale && params.isStale())) {
          throw makeAbortError();
        }
        var sq = subs[i];
        var shortQ = sq.text.replace(/\s+/g, " ").trim();
        if (shortQ.length > 46) shortQ = shortQ.slice(0, 46) + "...";
        var secHeader = "### 第 " + (i + 1) + " 问 " + sq.label + " " + shortQ;

        if (params.onSubStart) params.onSubStart(i + 1, totalSubs, sq, completedSections.join("\n\n"));

        var subNeg = Array.isArray(ragRes.subNegated) ? !!ragRes.subNegated[i] : false;
        var msgs = buildSubQuestionMessages(ragRes.background, sq, subEvs[i] || [], i + 1, totalSubs, params.profile, subNeg, {
          answerStyle: params.answerStyle,
          rewriteHint: params.rewriteHint
        });
        if (msgs && msgs._truncated) anyInputTruncated = true;
        var subRes = await streamSolve({
          qType: "essay_sub",
          maxTokens: params.maxTokensPerSub,
          temperature: params.temperature,
          messages: msgs,
          signal: outerSignal,
          isStale: params.isStale,
          _preserveRunId: true,
          onDelta: function (subText, subTtft, _subSec, subTps) {
            if (myRunId !== activeRunId || (outerSignal && outerSignal.aborted) || (params.isStale && params.isStale())) return;
            if (firstTtft === null) firstTtft = subTtft;
            var curBlock = secHeader + "\n" + subText;
            var combined = completedSections.length ? (completedSections.join("\n\n") + "\n\n" + curBlock) : curBlock;
            if (params.onDelta) params.onDelta(combined, firstTtft || 0, (performance.now() - tOverallStart) / 1000, i + 1, totalSubs, subTps || 0);
          }
        });

        if (myRunId !== activeRunId || (outerSignal && outerSignal.aborted) || (params.isStale && params.isStale())) {
          throw makeAbortError();
        }
        if (firstTtft === null) firstTtft = subRes.ttft || 0;
        totalTokens += subRes.tokens || 0;
        totalGenMs += subRes.genMs || 0;
        var secBody = (subRes.text || "（本小问未返回内容）").trim();
        if (subRes.finishReason === "length") {
          truncatedSubs.push(i + 1);
          secBody += "\n\n> ⚠️ 本小问输出已达长度上限，内容可能未完整。";
        }
        completedSections.push(secHeader + "\n" + secBody);
      }

      var avgTps = totalTokens > 0 && totalGenMs > 20 ? totalTokens / (totalGenMs / 1000) : 0;
      return {
        text: completedSections.join("\n\n"),
        ttft: firstTtft || 0,
        totalSec: (performance.now() - tOverallStart) / 1000,
        subCount: totalSubs,
        tokens: totalTokens,
        tps: avgTps,
        finishReason: truncatedSubs.length ? "length" : "stop",
        truncatedSubs: truncatedSubs,
        inputTruncated: anyInputTruncated
      };
    }

    // 增强版安全 Markdown 渲染：支持流式未闭合代码块、表格、有序/无序列表、可点击 [证据k]（带引用编号校验）
    function renderMarkdownSafe(md, opts) {
      opts = opts || {};
      var maxEvNum = (typeof opts.maxEvidenceNum === "number" && isFinite(opts.maxEvidenceNum))
        ? Math.floor(opts.maxEvidenceNum)
        : null;
      var validEvSet = null;
      if (opts.validEvidenceNums && (opts.validEvidenceNums instanceof Set || Array.isArray(opts.validEvidenceNums))) {
        validEvSet = Object.create(null);
        opts.validEvidenceNums.forEach(function (n) {
          var ni = parseInt(n, 10);
          if (!isNaN(ni) && ni >= 1) validEvSet[ni] = 1;
        });
      }
      function isCiteValid(numStr) {
        var n = parseInt(numStr, 10);
        if (isNaN(n) || n < 1) return false;
        if (validEvSet) return !!validEvSet[n];
        if (maxEvNum !== null) return n <= maxEvNum;
        return true;
      }
      function esc(s) {
        return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      }
      var src = String(md || "").replace(/\r\n/g, "\n");
      var codeBlocks = [];
      var mathBlocks = [];

      var TEX_SYMBOLS = {
        "lfloor": "⌊", "rfloor": "⌋", "lceil": "⌈", "rceil": "⌉",
        "geq": "≥", "ge": "≥", "leq": "≤", "le": "≤",
        "neq": "≠", "ne": "≠", "approx": "≈", "equiv": "≡", "sim": "∼",
        "times": "×", "cdot": "·", "div": "÷", "pm": "±", "mp": "∓",
        "infty": "∞", "sum": "∑", "prod": "∏", "int": "∫",
        "partial": "∂", "nabla": "∇",
        "to": "→", "rightarrow": "→", "leftarrow": "←",
        "Rightarrow": "⇒", "Leftarrow": "⇐", "Leftrightarrow": "⇔",
        "iff": "⇔", "implies": "⇒",
        "in": "∈", "notin": "∉", "subset": "⊂", "subseteq": "⊆",
        "supset": "⊃", "supseteq": "⊇", "cup": "∪", "cap": "∩",
        "emptyset": "∅", "forall": "∀", "exists": "∃",
        "neg": "¬", "land": "∧", "lor": "∨", "oplus": "⊕", "otimes": "⊗",
        "dots": "…", "ldots": "…", "cdots": "…", "mid": "∣",
        "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ε",
        "varepsilon": "ε", "zeta": "ζ", "eta": "η", "theta": "θ", "iota": "ι",
        "kappa": "κ", "lambda": "λ", "mu": "μ", "nu": "ν", "xi": "ξ",
        "pi": "π", "rho": "ρ", "sigma": "σ", "tau": "τ", "upsilon": "υ",
        "phi": "φ", "varphi": "φ", "chi": "χ", "psi": "ψ", "omega": "ω",
        "Gamma": "Γ", "Delta": "Δ", "Theta": "Θ", "Lambda": "Λ",
        "Xi": "Ξ", "Pi": "Π", "Sigma": "Σ", "Phi": "Φ", "Psi": "Ψ", "Omega": "Ω"
      };

      function readBraceGroup(str, pos) {
        while (pos < str.length && (str[pos] === " " || str[pos] === "\t")) pos++;
        if (pos >= str.length || str[pos] !== "{") return null;
        var depth = 0;
        var start = pos + 1;
        for (var k = pos; k < str.length; k++) {
          if (str[k] === "\\" && k + 1 < str.length) { k++; continue; }
          if (str[k] === "{") depth++;
          else if (str[k] === "}") {
            depth--;
            if (depth === 0) return { content: str.slice(start, k), endIdx: k + 1 };
          }
        }
        return null;
      }

      function texToHtml(rawTex) {
        var s = String(rawTex || "");
        var res = "";
        var pos = 0;
        while (pos < s.length) {
          var ch = s[pos];
          if (ch === "\\") {
            var nextCh = s[pos + 1];
            if (nextCh === undefined) { pos++; continue; }
            if (nextCh === "{" || nextCh === "}" || nextCh === "%" || nextCh === "_" || nextCh === "$" || nextCh === "#") {
              res += esc(nextCh);
              pos += 2;
              continue;
            }
            if (nextCh === "&") {
              res += "&amp;";
              pos += 2;
              continue;
            }
            if (nextCh === "\\") {
              res += "<br>";
              pos += 2;
              continue;
            }
            if (nextCh === "," || nextCh === ";" || nextCh === ":" || nextCh === " " || nextCh === "!") {
              res += nextCh === "!" ? "" : " ";
              pos += 2;
              continue;
            }
            if (nextCh === "|") {
              res += "‖";
              pos += 2;
              continue;
            }
            var cmdMatch = s.slice(pos + 1).match(/^[a-zA-Z]+/);
            if (cmdMatch) {
              var cmd = cmdMatch[0];
              var afterCmd = pos + 1 + cmd.length;
              if (cmd === "left" || cmd === "right") {
                pos = afterCmd;
                while (pos < s.length && (s[pos] === " " || s[pos] === "\t")) pos++;
                if (s[pos] === ".") pos++;
                continue;
              }
              if (cmd === "big" || cmd === "Big" || cmd === "bigg" || cmd === "Bigg") {
                pos = afterCmd;
                continue;
              }
              if (cmd === "quad" || cmd === "qquad") {
                res += " ";
                pos = afterCmd;
                continue;
              }
              if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
                var numG = readBraceGroup(s, afterCmd);
                var denG = numG ? readBraceGroup(s, numG.endIdx) : null;
                if (numG && denG) {
                  res += '<span class="math-frac"><span class="math-num">' + texToHtml(numG.content) + '</span><span class="math-den">' + texToHtml(denG.content) + '</span></span>';
                  pos = denG.endIdx;
                  continue;
                }
              }
              if (cmd === "sqrt") {
                var optIdx = afterCmd;
                var idxHtml = "";
                while (optIdx < s.length && (s[optIdx] === " " || s[optIdx] === "\t")) optIdx++;
                if (s[optIdx] === "[") {
                  var closeBr = s.indexOf("]", optIdx + 1);
                  if (closeBr !== -1) {
                    idxHtml = "<sup>" + texToHtml(s.slice(optIdx + 1, closeBr)) + "</sup>";
                    optIdx = closeBr + 1;
                  }
                }
                var radG = readBraceGroup(s, optIdx);
                if (radG) {
                  res += '<span class="math-sqrt">' + idxHtml + '√<span class="math-rad">' + texToHtml(radG.content) + '</span></span>';
                  pos = radG.endIdx;
                  continue;
                }
              }
              if (cmd === "text" || cmd === "mathrm" || cmd === "textrm" || cmd === "operatorname") {
                var txtG = readBraceGroup(s, afterCmd);
                if (txtG) {
                  res += '<span class="math-text">' + esc(txtG.content) + '</span>';
                  pos = txtG.endIdx;
                  continue;
                }
              }
              if (cmd === "mathbf" || cmd === "textbf") {
                var bfG = readBraceGroup(s, afterCmd);
                if (bfG) {
                  res += "<strong>" + texToHtml(bfG.content) + "</strong>";
                  pos = bfG.endIdx;
                  continue;
                }
              }
              if (cmd === "mathit" || cmd === "textit") {
                var itG = readBraceGroup(s, afterCmd);
                if (itG) {
                  res += "<em>" + texToHtml(itG.content) + "</em>";
                  pos = itG.endIdx;
                  continue;
                }
              }
              if (Object.prototype.hasOwnProperty.call(TEX_SYMBOLS, cmd)) {
                res += TEX_SYMBOLS[cmd];
                pos = afterCmd;
                continue;
              }
              // 未知命令：保留符号名避免生硬反斜杠
              res += esc(cmd);
              pos = afterCmd;
              continue;
            }
            pos++;
            continue;
          }
          if (ch === "^" || ch === "_") {
            var tag = ch === "^" ? "sup" : "sub";
            var grp = readBraceGroup(s, pos + 1);
            if (grp) {
              res += "<" + tag + ">" + texToHtml(grp.content) + "</" + tag + ">";
              pos = grp.endIdx;
              continue;
            }
            if (pos + 1 < s.length && s[pos + 1] !== " ") {
              res += "<" + tag + ">" + esc(s[pos + 1]) + "</" + tag + ">";
              pos += 2;
              continue;
            }
            res += esc(ch);
            pos++;
            continue;
          }
          if (ch === "{") {
            var plainG = readBraceGroup(s, pos);
            if (plainG) {
              res += texToHtml(plainG.content);
              pos = plainG.endIdx;
              continue;
            }
            pos++;
            continue;
          }
          if (ch === "}") {
            pos++;
            continue;
          }
          res += esc(ch);
          pos++;
        }
        return res;
      }

      function renderMathTex(rawTex) {
        return texToHtml(String(rawTex || "").trim());
      }

      // 已闭合代码块（容忍语言标识后的尾随空格/制表符）
      src = src.replace(/```([a-zA-Z0-9_-]*)[ \t]*\n([\s\S]*?)```/g, function (_, lang, code) {
        var idx = codeBlocks.length;
        var langTag = lang ? ('<span class="md-code-lang">' + esc(lang) + '</span>') : "";
        codeBlocks.push('<div class="md-code-wrap">' + langTag + '<pre class="ai-code"><code>' + esc(code.replace(/\n$/, "")) + '</code></pre></div>');
        return "\n\u0000CODE" + idx + "\u0000\n";
      });
      // 流式输出中的未闭合代码块（防止半截 ``` 闪烁）
      src = src.replace(/```([a-zA-Z0-9_-]*)[ \t]*\n([\s\S]*)$/, function (_, lang, code) {
        var idx = codeBlocks.length;
        var langTag = lang ? ('<span class="md-code-lang">' + esc(lang) + '</span>') : "";
        codeBlocks.push('<div class="md-code-wrap streaming">' + langTag + '<pre class="ai-code"><code>' + esc(code) + '</code></pre></div>');
        return "\n\u0000CODE" + idx + "\u0000\n";
      });

      // 块级 LaTeX 公式 \[ ... \] 与 $$ ... $$（在代码块提取之后执行，避免误伤代码）
      src = src.replace(/\\\[([\s\S]*?)\\\]/g, function (_, tex) {
        var idx = mathBlocks.length;
        mathBlocks.push('<div class="md-math-block">' + renderMathTex(tex) + '</div>');
        return "\n\u0000MATHB" + idx + "\u0000\n";
      });
      src = src.replace(/\$\$([\s\S]*?)\$\$/g, function (_, tex) {
        var idx = mathBlocks.length;
        mathBlocks.push('<div class="md-math-block">' + renderMathTex(tex) + '</div>');
        return "\n\u0000MATHB" + idx + "\u0000\n";
      });

      function renderInline(line) {
        var icodes = [];
        var imaths = [];
        var rawLine = String(line || "");
        // 1) 先提取行内代码，防止误伤其中的反斜杠与 $
        rawLine = rawLine.replace(/`([^`\n]+)`/g, function (_, code) {
          var idx = icodes.length;
          icodes.push('<code class="ai-inline">' + esc(code) + '</code>');
          return "\u0000ICODE" + idx + "\u0000";
        });
        // 2) 提取行内公式 \( ... \)
        rawLine = rawLine.replace(/\\\(([^\n]*?)\\\)/g, function (_, tex) {
          var idx = imaths.length;
          imaths.push('<span class="md-math-inline">' + renderMathTex(tex) + '</span>');
          return "\u0000MATHI" + idx + "\u0000";
        });
        // 3) 保守提取行内 $...$（要求无首尾空格且含 LaTeX 命令、运算符或单字母变量，不误伤金额如 $100）
        rawLine = rawLine.replace(/\$(?!\s)([^$\n]+?)(?<!\s)\$/g, function (whole, tex) {
          if (/\\[a-zA-Z]+|[=<>+\-*/^_]/.test(tex) || /^[A-Za-z]$/.test(tex)) {
            var idx = imaths.length;
            imaths.push('<span class="md-math-inline">' + renderMathTex(tex) + '</span>');
            return "\u0000MATHI" + idx + "\u0000";
          }
          return whole;
        });

        var s = esc(rawLine);
        s = s.replace(/\*\*([^*\n]+)\*\*/g, function (_, inner) {
          if (inner.indexOf("【结论】") !== -1) return '<span class="ai-verdict">' + inner + '</span>';
          return "<strong>" + inner + "</strong>";
        });
        s = s.replace(/\[证据(\d+)\]/g, function (whole, numStr) {
          if (isCiteValid(numStr)) {
            return '<button type="button" class="ai-cite" data-ev-num="' + numStr + '">证据' + numStr + '</button>';
          }
          return '<span class="ai-cite-invalid" title="未找到对应编号的参考证据">' + whole + '</span>';
        });
        s = s.replace(/\u0000MATHI(\d+)\u0000/g, function (_, idx) {
          return imaths[parseInt(idx, 10)] || "";
        });
        s = s.replace(/\u0000ICODE(\d+)\u0000/g, function (_, idx) {
          return icodes[parseInt(idx, 10)] || "";
        });
        return s;
      }

      var lines = src.split("\n");
      // 预处理：把孤悬在独立一行的 [证据k] 拼接到前一个非空行末尾，避免数字角标挂在段落左侧
      var mergedLines = [];
      for (var li = 0; li < lines.length; li++) {
        var curLn = lines[li];
        var curTr = curLn.trim();
        if (curTr && /^(?:\[证据\d+\][\s,，、]*)+$/.test(curTr) && mergedLines.length > 0) {
          var prevIdx = mergedLines.length - 1;
          while (prevIdx >= 0 && !mergedLines[prevIdx].trim()) prevIdx--;
          if (prevIdx >= 0) {
            var prevTr = mergedLines[prevIdx].trim();
            var isBlockBoundary = /^\u0000(?:CODE|MATHB)\d+\u0000$/.test(prevTr) || /^\|?[\s:-]+\|[\s|:-]*$/.test(prevTr);
            if (!isBlockBoundary) {
              mergedLines[prevIdx] = mergedLines[prevIdx].replace(/\s+$/, "") + " " + curTr;
              continue;
            }
          }
        }
        mergedLines.push(curLn);
      }
      lines = mergedLines;

      var out = [];
      var inUl = false;
      var inOl = false;
      var olNextNum = 0;
      var olIndent = 0;
      var olParentHeading = false;

      function closeLists(resetOlSeq) {
        if (inUl) { out.push("</ul>"); inUl = false; }
        if (inOl) { out.push("</ol>"); inOl = false; }
        if (resetOlSeq) {
          olNextNum = 0;
          olIndent = 0;
          olParentHeading = false;
        }
      }

      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        var trimmed = line.trim();

        if (!trimmed) {
          closeLists(false);
          continue;
        }
        var codeMatch = trimmed.match(/^\u0000CODE(\d+)\u0000$/);
        if (codeMatch) {
          closeLists(true);
          out.push(codeBlocks[parseInt(codeMatch[1], 10)] || "");
          continue;
        }
        var mathBlockMatch = trimmed.match(/^\u0000MATHB(\d+)\u0000$/);
        if (mathBlockMatch) {
          closeLists(true);
          out.push(mathBlocks[parseInt(mathBlockMatch[1], 10)] || "");
          continue;
        }
        // Markdown 表格检测
        if (trimmed.indexOf("|") !== -1 && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
          closeLists(true);
          var parseRow = function (r) {
            return r.trim().replace(/^\||\|$/g, "").split("|").map(function (c) { return renderInline(c.trim()); });
          };
          var headers = parseRow(trimmed);
          var ths = headers.map(function (h) { return "<th>" + h + "</th>"; }).join("");
          var rowsHtml = [];
          i += 2;
          while (i < lines.length && lines[i].trim().indexOf("|") !== -1) {
            var cells = parseRow(lines[i]);
            rowsHtml.push("<tr>" + cells.map(function (c) { return "<td>" + c + "</td>"; }).join("") + "</tr>");
            i++;
          }
          i--;
          out.push('<div class="md-table-wrap"><table class="md-table"><thead><tr>' + ths + '</tr></thead><tbody>' + rowsHtml.join("") + '</tbody></table></div>');
          continue;
        }
        // 标题 ## / ###
        var hdMatch = trimmed.match(/^#{2,4}\s+(.+)$/);
        if (hdMatch) {
          closeLists(true);
          out.push('<div class="ai-subq-hd">' + renderInline(hdMatch[1]) + '</div>');
          continue;
        }
        // 无序列表
        var ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
        if (ulMatch) {
          var ulIndent = (line.match(/^\s*/) || [""])[0].length;
          if (inOl) { out.push("</ol>"); inOl = false; }
          if (olNextNum > 0 && ulIndent <= olIndent && !olParentHeading) {
            olNextNum = 0;
            olIndent = 0;
          }
          if (!inUl) { out.push('<ul class="md-list">'); inUl = true; }
          out.push("<li>" + renderInline(ulMatch[1]) + "</li>");
          continue;
        }
        // 有序列表（跨空行与子无序列表延续递增序号，避免模型全输出 1. 或被子列表打断重置）
        var olMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
        if (olMatch) {
          var curOlIndent = (line.match(/^\s*/) || [""])[0].length;
          var explicitNum = parseInt(olMatch[1], 10);
          var olBody = olMatch[2];
          if (inUl) { out.push("</ul>"); inUl = false; }
          if (!inOl) {
            var startNum;
            if (olNextNum > 0 && curOlIndent <= olIndent) {
              startNum = olNextNum;
            } else {
              startNum = (isNaN(explicitNum) || explicitNum < 1) ? 1 : explicitNum;
            }
            out.push(startNum > 1 ? ('<ol class="md-list" start="' + startNum + '">') : '<ol class="md-list">');
            inOl = true;
            olNextNum = startNum;
          }
          olIndent = curOlIndent;
          olParentHeading = /[:：]\s*(?:\*\*)?\s*(?:\[证据\d+\]\s*)*$/.test(olBody.trim());
          olNextNum++;
          out.push("<li>" + renderInline(olBody) + "</li>");
          continue;
        }
        closeLists(true);
        // 【结论】独立段落渲染为浅色底纹摘要卡片（兼容 **【结论】** 文本 / **【结论】文本**，保留 ai-verdict 类名）
        var concMatch = trimmed.match(/^(?:\*\*)?【结论】(?:\*\*)?[：:\s]*([\s\S]+)$/);
        if (concMatch) {
          var concText = concMatch[1].trim();
          var concTailCites = "";
          var trailMatch = concText.match(/^(.*?)\*\*((?:\s*\[证据\d+\])+)$/);
          if (trailMatch) {
            concText = trailMatch[1].trim();
            concTailCites = " " + trailMatch[2].trim();
          } else {
            concText = concText.replace(/\*\*\s*$/, "").trim();
          }
          out.push(
            '<div class="ai-conclusion-card ai-verdict">' +
              '<span class="ai-conclusion-tag">结论</span>' +
              '<div class="ai-conclusion-body">' + renderInline(concText + concTailCites) + '</div>' +
            '</div>'
          );
          continue;
        }
        out.push('<p class="md-p">' + renderInline(trimmed) + "</p>");
      }
      closeLists();
      return out.join("");
    }

    return {
      ANSWER_STYLE_LABELS: ANSWER_STYLE_LABELS,
      resolveAnswerStyle: resolveAnswerStyle,
      isMultiChoiceQuestion: isMultiChoiceQuestion,
      extractKeyAnswer: extractKeyAnswer,
      parseEssaySubQuestions: parseEssaySubQuestions,
      detectQuestionType: detectQuestionType,
      collectRagEvidence: collectRagEvidence,
      collectSubQuestionRagEvidence: collectSubQuestionRagEvidence,
      buildMessages: buildMessages,
      buildSubQuestionMessages: buildSubQuestionMessages,
      resolveMaxTokens: resolveMaxTokens,
      checkHealth: checkHealth,
      getLoadedModel: function () { return loadedModelName; },
      getContextWindow: function () { return contextWindow; },
      setContextWindow: function (c) {
        if (typeof c === "number" && isFinite(c) && c >= 1024) {
          contextWindow = Math.floor(c);
        }
      },
      streamSolve: streamSolve,
      solveEssayStepByStep: solveEssayStepByStep,
      abort: abort,
      renderMarkdownSafe: renderMarkdownSafe
    };
  }

  root.createRagSolver = createRagSolver;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { createRagSolver: createRagSolver };
  }
})(typeof self !== "undefined" ? self : this);
