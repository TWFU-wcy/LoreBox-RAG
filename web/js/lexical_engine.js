// LoreBox RAG — 通用词法检索与 RRF 混合融合引擎
// 支持加载知识库专属 anchors.json，也支持零词典自动通用分词（BM25/IDF + RRF）
(function (root) {
  "use strict";

  var DEFAULT_STOPWORDS = [
    "以下","哪条","哪个","哪些","哪项","哪一","一种","可以","通常","需要",
    "准确","当前","对应","关于","说法","正确","错误","的是","属于","用于",
    "如何","怎么","什么","是否","为什么","请问","应该","或者","以及","并且",
    "进行","一个","一般","如果","时候","能够","其中","下面","下列","执行",
    "使用","我们","他们","环境","下","中","的","了","和","与","或",
    "及","在","对","把","被","是","有","不","没有","最","能","会",
    "要","为","前","后","内","时","上","单选","多选","本题","每小","小题",
    "做法","规范","最符","符合","过程中","过程","为了","避免",
    "导致","因此","判断","题目","选项","答案","表示","说明","主要","可能",
    "带来","假设","前提","通过","问题","场景","要求","希望","若希",
    "想要","设为","将其","同时","立即","马上","现在","这一","一直","还是",
    "最好","最靠","靠谱","哪种","哪类","那个","这个","那么","比如",
    "例如","然后","之后","之前","但是","不过","却","到底"
  ];

  function arrayToMap(arr) {
    var m = Object.create(null);
    if (!Array.isArray(arr)) return m;
    for (var i = 0; i < arr.length; i++) {
      var k = String(arr[i] || "").toLowerCase().trim();
      if (k) m[k] = 1;
    }
    return m;
  }

  function createLexicalEngine(items, anchorsConfig) {
    var safeItems = [];
    if (Array.isArray(items)) {
      for (var si0 = 0; si0 < items.length; si0++) {
        var rawIt = items[si0];
        if (!rawIt || typeof rawIt !== "object") continue;
        var normIt = Object.assign({}, rawIt);
        normIt.id = rawIt.id !== undefined && rawIt.id !== null ? String(rawIt.id) : ("item-" + si0);
        normIt.modId = rawIt.modId !== undefined && rawIt.modId !== null ? String(rawIt.modId) : "";
        normIt.cat = rawIt.cat !== undefined && rawIt.cat !== null ? String(rawIt.cat) : "";
        normIt.stype = rawIt.stype !== undefined && rawIt.stype !== null ? String(rawIt.stype) : "block";
        normIt.mod = rawIt.mod !== undefined && rawIt.mod !== null ? String(rawIt.mod) : "";
        normIt.sec = rawIt.sec !== undefined && rawIt.sec !== null ? String(rawIt.sec) : "";
        normIt.title = rawIt.title !== undefined && rawIt.title !== null ? String(rawIt.title) : "";
        normIt.text = rawIt.text !== undefined && rawIt.text !== null ? String(rawIt.text) : "";
        normIt.headers = Array.isArray(rawIt.headers)
          ? rawIt.headers.map(function (h) { return h !== undefined && h !== null ? String(h) : ""; })
          : [];
        normIt.cells = Array.isArray(rawIt.cells)
          ? rawIt.cells.map(function (c) { return c !== undefined && c !== null ? String(c) : ""; })
          : [];
        safeItems.push(normIt);
      }
    }
    items = safeItems;
    var cfg = (anchorsConfig && typeof anchorsConfig === "object") ? anchorsConfig : {};

    var extraStop = Array.isArray(cfg.stopwords) ? cfg.stopwords : [];
    var STOPWORDS = arrayToMap(DEFAULT_STOPWORDS.concat(extraStop));
    var BACKGROUND_WORDS = arrayToMap(cfg.backgroundWords);
    var rawDict = Array.isArray(cfg.domainDict) ? cfg.domainDict : [];
    var DOMAIN_DICT = rawDict
      .filter(function (w) { return typeof w === "string" && w.trim().length > 0; })
      .map(function (w) { return w.trim(); })
      .sort(function (a, b) { return b.length - a.length; });
    var ZH_DICT = DOMAIN_DICT.filter(function (w) { return !/[a-z]/i.test(w); });
    var SYNONYMS = Array.isArray(cfg.synonyms)
      ? cfg.synonyms.filter(function (p) { return Array.isArray(p) && p.length >= 2 && typeof p[0] === "string" && Array.isArray(p[1]); })
          .map(function (p) { return [p[0].toLowerCase(), p[1].filter(function (x) { return typeof x === "string" && x.trim(); })]; })
      : [];
    var ACTION_CONFLICTS = Array.isArray(cfg.actionConflicts)
      ? cfg.actionConflicts.filter(function (p) { return Array.isArray(p) && p.length >= 2 && Array.isArray(p[0]) && Array.isArray(p[1]); })
          .map(function (p) {
            return [
              p[0].filter(function (x) { return typeof x === "string" && x.trim(); }).map(function (x) { return x.toLowerCase(); }),
              p[1].filter(function (x) { return typeof x === "string" && x.trim(); }).map(function (x) { return x.toLowerCase(); })
            ];
          })
      : [];
    var PAREN_HINTS = (Array.isArray(cfg.exampleParenHints) ? cfg.exampleParenHints : []).map(function (h) {
      if (!h || typeof h !== "object" || typeof h.pattern !== "string" || !h.pattern) return null;
      try {
        return { re: new RegExp(h.pattern, "i"), clues: Array.isArray(h.clues) ? h.clues.filter(function (x) { return typeof x === "string"; }) : [] };
      } catch (e) {
        return null;
      }
    }).filter(Boolean);

    // 预处理与倒排索引
    var N = items.length || 1;
    var docFreq = Object.create(null);
    var postingMap = Object.create(null);
    var substringPostingsCache = Object.create(null);

    for (var idx = 0; idx < items.length; idx++) {
      var it = items[idx];
      var tableText = (it.headers.length || it.cells.length)
        ? (it.headers.join(" ") + " " + it.cells.join(" ")).trim()
        : "";
      it._modLower = it.mod.toLowerCase();
      it._titleLower = it.title.toLowerCase();
      it._textLower = (it.text + (tableText ? (" " + tableText) : "")).toLowerCase();
      it._secLower = it.sec.toLowerCase();
      it._allLower = it._modLower + " " + it._titleLower + " " + it._textLower + " " + it._secLower;

      var seenDoc = Object.create(null);
      var asc = it._allLower.match(/[a-z0-9_.:=-]{2,}/g) || [];
      for (var ai = 0; ai < asc.length; ai++) {
        var ak = asc[ai];
        if (!seenDoc[ak]) {
          seenDoc[ak] = 1;
          docFreq[ak] = (docFreq[ak] || 0) + 1;
          if (!postingMap[ak]) postingMap[ak] = [];
          postingMap[ak].push(idx);
        }
      }
    }
    var allAsciiKeys = Object.keys(postingMap);

    function getIdfAndPostings(term) {
      var isAsciiSub = /^[a-z0-9_-]{3,}$/i.test(term);
      var list;
      if (isAsciiSub) {
        if (substringPostingsCache[term] !== undefined) {
          list = substringPostingsCache[term];
        } else {
          var seen = Object.create(null);
          list = [];
          var exact = postingMap[term];
          if (exact) {
            for (var ei = 0; ei < exact.length; ei++) {
              seen[exact[ei]] = 1;
              list.push(exact[ei]);
            }
          }
          for (var ki = 0; ki < allAsciiKeys.length; ki++) {
            var k = allAsciiKeys[ki];
            if (k !== term && k.indexOf(term) !== -1) {
              var subList = postingMap[k];
              for (var si = 0; si < subList.length; si++) {
                if (!seen[subList[si]]) {
                  seen[subList[si]] = 1;
                  list.push(subList[si]);
                }
              }
            }
          }
          substringPostingsCache[term] = list;
        }
      } else {
        if (postingMap[term] === undefined) {
          list = [];
          for (var i = 0; i < items.length; i++) {
            if (items[i]._allLower.indexOf(term) !== -1) list.push(i);
          }
          postingMap[term] = list;
        } else {
          list = postingMap[term];
        }
      }
      var df = list.length;
      var idf = df === 0 ? 0.35 : (Math.log(1 + N / (1 + df)) + 0.55);
      return { df: df, dfRatio: df / N, idf: idf, list: list };
    }

    function escapeRe(s) {
      return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    function isShortAscii(tok) {
      return /^[a-z0-9]{1,4}$/i.test(tok);
    }

    function matchWord(text, tok) {
      if (!tok || text.indexOf(tok) === -1) return 0;
      if (/^[a-z0-9_-]+$/i.test(tok) && tok.length <= 6) {
        var re = new RegExp("(^|[^a-z0-9_])" + escapeRe(tok) + "([^a-z0-9_]|$)", "i");
        return re.test(text) ? 2 : 1;
      }
      return 2;
    }

    function hasExactPhraseMatch(haystack, needle) {
      if (!haystack || !needle || needle.length < 2) return false;
      if (haystack.indexOf(needle) === -1) return false;
      var startsAscii = /^[a-z0-9_]/i.test(needle);
      var endsAscii = /[a-z0-9_]$/i.test(needle);
      if (startsAscii || endsAscii) {
        var pat = (startsAscii ? "(^|[^a-z0-9_])" : "") + escapeRe(needle) + (endsAscii ? "([^a-z0-9_]|$)" : "");
        return new RegExp(pat, "i").test(haystack);
      }
      return true;
    }

    function normalizeOptionKey(ch) {
      if (!ch) return "";
      var code = ch.charCodeAt(0);
      if (code >= 0xff21 && code <= 0xff26) ch = String.fromCharCode(code - 0xfee0);
      else if (code >= 0xff41 && code <= 0xff46) ch = String.fromCharCode(code - 0xfee0);
      return ch.toUpperCase();
    }

    function detectNegation(raw) {
      if (!raw || typeof raw !== "string") return false;
      var target = raw;
      var parsed = parseQuestionOptions(raw);
      if (parsed && parsed.stem && parsed.stem.trim().length > 0) {
        target = parsed.stem;
      }
      target = target.trim();
      if (!target) return false;
      var clauses = target.split(/[。；;\n]+/).map(function (c) { return c.trim(); }).filter(Boolean);
      var tailClause = clauses.length ? clauses[clauses.length - 1] : target;

      // 末尾明确正向设问（如「严禁酒驾……下列做法正确的是？」）优先判定为非否定题
      var explicitPositiveAsk = /(?:说法|叙述|描述|表述|做法|选项|以下|下列|下面|哪一?[项个条些])[^。；;\n]{0,12}(?:正确的是|正确的一项|最正确的是|无误的是|符合要求的是|合理的是|规范的是|恰当的是|成立的是|属于[^。；;\n]{0,8}的是)[？?：:\s（(）)]*$/;
      var hasExplicitNegInTail = /(?:不正确|非正确|错误|有误|不属于|不符合|不是|不包括|不包含|不具备|不合理|不准确|不适用|不当|除外|并非)/.test(tailClause);
      if (explicitPositiveAsk.test(tailClause) && !hasExplicitNegInTail) {
        return false;
      }

      // 第一级：明确否定设问词组
      if (/(?:错误的是|不正确的是|说法错误|说法有误|表述错误|表述有误|叙述错误|描述错误|哪一?[项个条]错|以下错|下列错|不当的是|有误的是|最不(?:合理|规范|恰当|合适|适合|准确|符合|可能))/.test(target)) {
        return true;
      }
      if (/(?:哪一?[项个条些]|以下|下列|下面)[^。；;\n]{0,18}(?:错误|有误|不正确|不属于|不符合|不是|不包括|不包含|不具备|不合理|不合适|不准确|不适用|不合法|不成立|不当|不能|严禁|禁止|不得|无关|除外|并非)/.test(target)) {
        return true;
      }
      if (/(?:不属于|不符合|不包括|不包含|不具备|不是|严禁|不得|禁止|不能|并非|除外)[^。；;\n]{0,16}(?:的是|的一项|的选项|的是哪|是哪|为哪|有哪)[？?：:\s（(）)]*$/.test(target)) {
        return true;
      }
      if (/(?:除外|不包括|不包含)[？?。；;\s（(）)]*$/.test(target)) {
        return true;
      }

      // 第二级：仅针对末尾设问分句的否定词判断
      if (hasExplicitNegInTail && /(?:的是|哪一?[项个条些]|吗|？|\?|：|:|（\s*）|\(\s*\))\s*$/.test(tailClause)) {
        return true;
      }
      return false;
    }

    function preprocessExampleParens(raw) {
      var extraClues = [];
      var stripped = raw.replace(/[（(]\s*(?:如|例如|比如|类似|譬如)\s*([^（）()]{1,60})[）)]/g, function (_, inner) {
        var low = inner.toLowerCase();
        for (var i = 0; i < PAREN_HINTS.length; i++) {
          if (PAREN_HINTS[i].re.test(low)) {
            extraClues = extraClues.concat(PAREN_HINTS[i].clues);
          }
        }
        return " ";
      });
      return { text: stripped, clues: extraClues };
    }

    function tokenize(raw) {
      var prep = preprocessExampleParens(raw || "");
      var cleaned = prep.text
        .replace(/^\s*\d{1,3}\s*[\.．、\)]\s*/, "")
        .replace(/[\r\n\t]+/g, " ")
        .replace(/[（）()【】\[\]？?！!，,。；;、""''“”‘’·•√×]/g, " ")
        .replace(/(?:^|\s)[A-Fa-fＡ-Ｆａ-ｆ]\s*(?:[、．）]|[\.\)](?=\s|[^\x00-\x7f]|$))/g, " ");

      var tokens = [];
      var seen = Object.create(null);
      var dictHitAny = false;

      function addTok(val, weight, isSyn, group, isBg, isFallbackBg) {
        var v = String(val || "").toLowerCase().trim();
        if (!v || STOPWORDS[v]) return;
        var bgFlag = !!isBg || !!BACKGROUND_WORDS[v];
        if (seen[v]) {
          if (weight > seen[v].weight) seen[v].weight = weight;
          if (!isSyn && seen[v].isSyn) seen[v].isSyn = false;
          if (!isFallbackBg && seen[v].isFallbackBg) seen[v].isFallbackBg = false;
          return;
        }
        var obj = {
          term: v, raw: val, weight: weight,
          isSyn: !!isSyn, group: group || v,
          isBg: bgFlag, isFallbackBg: !!isFallbackBg
        };
        seen[v] = obj;
        tokens.push(obj);
      }

      // 1. 例示括号线索
      for (var ci = 0; ci < prep.clues.length; ci++) {
        addTok(prep.clues[ci], 3.8, true, prep.clues[ci], false, false);
      }

      // 2. 英文 / 命令 / 数字 / 参数
      var asciiMatches = cleaned.match(/[a-zA-Z0-9_./:=-]*[a-zA-Z0-9][a-zA-Z0-9_./:=-]*/g) || [];
      var flagMatches = cleaned.match(/(?:^|\s)-[a-zA-Z]{1,8}(?=\s|$)/g) || [];
      for (var i = 0; i < asciiMatches.length; i++) {
        var w = asciiMatches[i].replace(/^[:./=]+|[:.=]+$/g, "");
        if (!w) continue;
        if (/^-[a-zA-Z]{2,8}$/.test(w)) continue;
        if (/^[a-f]$/i.test(w)) continue;
        if (w.length === 1 && !/[0-9]/.test(w)) continue;
        var wl = w.toLowerCase();
        var wBg = !!BACKGROUND_WORDS[wl];
        addTok(w, wBg ? 1.4 : (w.length >= 3 ? 5.2 : 4.2), false, wl, wBg, false);
        if (w.indexOf("=") !== -1) {
          var eqParts = w.split("=");
          for (var ep = 0; ep < eqParts.length; ep++) {
            var part = eqParts[ep].replace(/^-+/, "");
            if (part.length >= 2) addTok(part, 3.6, false, wl, !!BACKGROUND_WORDS[part.toLowerCase()], false);
          }
        }
        if (w.length >= 7 && /^[a-z]+$/i.test(w) && !docFreq[wl]) {
          addTok(w.slice(0, 5), 1.8, true, wl, false, false);
        }
      }
      for (var f = 0; f < flagMatches.length; f++) {
        var fl = flagMatches[f].trim();
        if (!fl) continue;
        addTok(fl, 4.8, false, fl.toLowerCase(), false, false);
        if (fl.length >= 3 && /^-[a-zA-Z]+$/.test(fl)) {
          for (var ch = 1; ch < fl.length; ch++) {
            addTok("-" + fl[ch].toLowerCase(), 1.5, false, fl.toLowerCase(), false, false);
          }
        }
      }

      // 3. 中文分词：有领域词典走 MMSEG 最长正向匹配；无领域词典自动启用通用 2/3-gram 切分
      var zhChunks = cleaned.match(/[\u4e00-\u9fa5]{2,}/g) || [];
      if (ZH_DICT.length > 0) {
        for (var z = 0; z < zhChunks.length; z++) {
          var s = zhChunks[z];
          var pos = 0;
          var unmatchedRun = "";
          var flushUnmatched = function () {
            if (unmatchedRun.length === 2) {
              if (!STOPWORDS[unmatchedRun]) addTok(unmatchedRun, 0.95, false, unmatchedRun, true, true);
            } else if (unmatchedRun.length > 2) {
              for (var ug = 0; ug <= unmatchedRun.length - 2; ug++) {
                var ubg = unmatchedRun.slice(ug, ug + 2);
                if (!STOPWORDS[ubg]) addTok(ubg, 0.85, false, ubg, true, true);
              }
            }
            unmatchedRun = "";
          };
          while (pos < s.length) {
            var matchedWord = null;
            for (var d = 0; d < ZH_DICT.length; d++) {
              var dw = ZH_DICT[d];
              if (dw.length <= s.length - pos && s.substr(pos, dw.length) === dw) {
                matchedWord = dw;
                break;
              }
            }
            if (matchedWord) {
              flushUnmatched();
              dictHitAny = true;
              var isBgW = !!BACKGROUND_WORDS[matchedWord];
              if (!STOPWORDS[matchedWord]) {
                addTok(matchedWord, isBgW ? 1.1 : (matchedWord.length >= 3 ? 4.8 : 3.5), false, matchedWord, isBgW, false);
              }
              pos += matchedWord.length;
            } else {
              unmatchedRun += s[pos];
              pos += 1;
            }
          }
          flushUnmatched();
        }
      } else {
        // 零词典通用模式：优先提取整块短词与 2-gram，让 IDF 自动筛选有区分度的词
        for (var gz = 0; gz < zhChunks.length; gz++) {
          var chunk = zhChunks[gz];
          if (chunk.length <= 4 && !STOPWORDS[chunk]) {
            addTok(chunk, 3.4, false, chunk, false, false);
          }
          for (var g = 0; g <= chunk.length - 2; g++) {
            var bg = chunk.slice(g, g + 2);
            if (!STOPWORDS[bg]) addTok(bg, 1.8, false, bg, false, false);
          }
        }
      }

      // 4. 有词典但整句未命中任何领域/英文词时，做低权 bigram 回退
      if (ZH_DICT.length > 0 && !dictHitAny && tokens.filter(function (t) { return !t.isFallbackBg && !t.isBg; }).length === 0) {
        for (var z2 = 0; z2 < zhChunks.length; z2++) {
          var st = zhChunks[z2];
          for (var g2 = 0; g2 <= st.length - 2; g2++) {
            var bg2 = st.slice(g2, g2 + 2);
            if (!STOPWORDS[bg2]) addTok(bg2, 0.55, false, st, true, true);
          }
        }
      }

      // 5. 同义词扩展
      var rawLower = prep.text.toLowerCase();
      for (var sy = 0; sy < SYNONYMS.length; sy++) {
        var key = SYNONYMS[sy][0];
        var exps = SYNONYMS[sy][1];
        if (rawLower.indexOf(key) !== -1 || seen[key]) {
          var synIsBg = !!BACKGROUND_WORDS[key];
          for (var ex = 0; ex < exps.length; ex++) {
            addTok(exps[ex], synIsBg ? 1.2 : 2.6, true, key, synIsBg, false);
          }
        }
      }

      if (tokens.length === 0) {
        var fallback = (raw || "").trim().split(/\s+/).filter(Boolean);
        for (var fb = 0; fb < fallback.length; fb++) {
          addTok(fallback[fb], 3.0, false, fallback[fb].toLowerCase(), false, false);
        }
      }
      return tokens;
    }

    function detectQueryActionPolarities(rawLower) {
      var active = [];
      for (var i = 0; i < ACTION_CONFLICTS.length; i++) {
        var posWords = ACTION_CONFLICTS[i][0];
        var negWords = ACTION_CONFLICTS[i][1];
        var hasPos = posWords.some(function (w) { return rawLower.indexOf(w) !== -1; });
        var hasNeg = negWords.some(function (w) { return rawLower.indexOf(w) !== -1; });
        if (hasPos && !hasNeg) active.push({ want: posWords, forbid: negWords });
        else if (hasNeg && !hasPos) active.push({ want: negWords, forbid: posWords });
      }
      return active;
    }

    function computeActionPenalty(it, actionPols) {
      if (!actionPols.length) return 1.0;
      var titleText = it._titleLower;
      var mult = 1.0;
      for (var i = 0; i < actionPols.length; i++) {
        var ap = actionPols[i];
        var hasWant = ap.want.some(function (w) { return it._allLower.indexOf(w) !== -1; });
        var hasForbidInTitle = ap.forbid.some(function (w) { return titleText.indexOf(w) !== -1; });
        var hasWantInTitle = ap.want.some(function (w) { return titleText.indexOf(w) !== -1; });
        if (hasForbidInTitle && !hasWantInTitle) mult *= 0.55;
        else if (hasWantInTitle && !hasForbidInTitle) mult *= 1.15;
        else if (!hasWant && hasForbidInTitle) mult *= 0.55;
      }
      return mult;
    }

    function search(raw, opts) {
      opts = opts || {};
      var maxResults = opts.maxResults || 20;
      var catFilter = opts.cat || "all";
      var stypeFilter = opts.stype || "all";
      var keepAllCandidates = !!opts.keepAllCandidates;
      var q = (raw || "").trim();
      if (!q || items.length === 0) {
        return { tokens: [], highlightTerms: [], results: [], totalMatched: 0, modCounts: {}, isNegated: false, anchorGroups: [], hasAnchors: false, actionPols: [], corpusSize: items.length, queryGroupCount: 0, topScore: 0 };
      }

      var tokens = tokenize(q);
      var isNegated = detectNegation(q);
      var qLower = q.toLowerCase();
      var actionPols = detectQueryActionPolarities(qLower);

      var anchorGroupSet = Object.create(null);
      var queryGroupSet = Object.create(null);
      var candSet = new Uint8Array(N);
      var hasCand = false;

      for (var ti = 0; ti < tokens.length; ti++) {
        var tk = tokens[ti];
        var info = getIdfAndPostings(tk.term);
        tk.idf = info.idf;
        tk.dfRatio = info.dfRatio;
        tk.df = info.df;
        if (!tk.isBg && !tk.isFallbackBg && !tk.isSyn) {
          queryGroupSet[tk.group] = 1;
        }
        if (!tk.isBg && !tk.isFallbackBg && info.df > 0 && info.dfRatio < 0.12) {
          tk.isAnchor = true;
          anchorGroupSet[tk.group] = 1;
        } else {
          tk.isAnchor = false;
        }
        var pl = info.list;
        if (pl.length > 0 && pl.length < N) {
          for (var pi = 0; pi < pl.length; pi++) {
            candSet[pl[pi]] = 1;
            hasCand = true;
          }
        } else if (pl.length === N) {
          hasCand = true;
          for (var ai = 0; ai < N; ai++) candSet[ai] = 1;
        }
      }
      var queryGroupCount = Object.keys(queryGroupSet).length;
      var anchorGroups = Object.keys(anchorGroupSet);
      var hasAnchors = anchorGroups.length > 0;
      if (!hasCand) {
        for (var fb = 0; fb < N; fb++) candSet[fb] = 1;
      }

      var results = [];
      var modCounts = Object.create(null);

      for (var i = 0; i < items.length; i++) {
        if (!candSet[i] && !keepAllCandidates) continue;
        var it = items[i];
        if (catFilter !== "all" && it.cat !== catFilter) continue;
        if (stypeFilter !== "all" && it.stype !== stypeFilter) continue;

        var score = 0;
        var matchedGroups = Object.create(null);
        var matchedAnchorGroups = Object.create(null);
        var matchedLabels = [];
        var matchedRawSet = Object.create(null);
        var exactPhraseHit = false;
        var cmdFlagCombo = 0;
        var matchedLowDfHits = 0;
        var minMatchedDfRatio = 1.0;

        var exactTitleHit = hasExactPhraseMatch(it._titleLower, qLower);
        var exactTextHit = hasExactPhraseMatch(it._textLower, qLower);
        if (exactTitleHit || exactTextHit) {
          score += (exactTitleHit ? 52 : 26);
          exactPhraseHit = true;
        }

        for (var t = 0; t < tokens.length; t++) {
          var tk2 = tokens[t];
          var term = tk2.term;
          var dfPenalty = tk2.dfRatio >= 0.15 ? 0.35 : (tk2.dfRatio >= 0.08 ? 0.65 : 1.0);
          var w = tk2.weight * (0.42 + 0.38 * tk2.idf) * dfPenalty;

          var titleM = matchWord(it._titleLower, term);
          var textM = matchWord(it._textLower, term);
          var secM = matchWord(it._secLower, term);
          var modM = matchWord(it._modLower, term);
          var bestM = Math.max(titleM, textM, secM, modM);
          if (bestM === 0) continue;

          var termScore = 0;
          var isAsciiWord = /^[a-z0-9_.:=-]+$/i.test(term);
          var allowSubstringMatch = isAsciiWord && term.length >= 3;
          if (titleM === 2) {
            termScore = w * (isAsciiWord ? 13 : 5.6);
          } else if (titleM === 1) {
            termScore = w * (allowSubstringMatch ? 4.0 : 0.35);
          } else if (textM === 2) {
            termScore = w * (isAsciiWord ? 6.4 : 3.0);
          } else if (textM === 1) {
            termScore = w * (allowSubstringMatch ? 1.6 : 0.2);
          } else if (secM === 2) {
            termScore = w * 2.2;
          } else if (secM === 1 && allowSubstringMatch) {
            termScore = w * 1.8;
          } else if (modM === 2) {
            termScore = w * 1.6;
          } else if (modM === 1 && allowSubstringMatch) {
            termScore = w * 1.1;
          } else {
            termScore = w * 0.16;
          }

          // 仅抑制极短（1~2 字符）ASCII 子串噪音；长度 >= 3 的复合词子串（如 Dockerfile 命中 docker）正常参与召回与计分
          if (bestM === 1 && isShortAscii(term) && term.length <= 2) {
            score += termScore * 0.3;
            continue;
          }
          if (/^-[a-z]$/i.test(term) || (titleM === 2 && /^[a-z]{2,12}$/i.test(term) && tk2.isAnchor)) {
            cmdFlagCombo++;
          }
          score += termScore;
          if (tk2.isAnchor) {
            matchedAnchorGroups[tk2.group] = 1;
            matchedGroups[tk2.group] = 1;
          } else if (!tk2.isBg && !tk2.isFallbackBg) {
            matchedGroups[tk2.group] = 1;
          }
          if (!tk2.isBg && !tk2.isFallbackBg && tk2.df > 0) {
            if (tk2.dfRatio < minMatchedDfRatio) minMatchedDfRatio = tk2.dfRatio;
            if (tk2.dfRatio < 0.35) matchedLowDfHits++;
          }
          if (!tk2.isSyn && !matchedRawSet[tk2.raw]) {
            matchedRawSet[tk2.raw] = 1;
            matchedLabels.push(tk2.raw);
          } else if (tk2.isSyn && matchedLabels.length < 9 && !matchedRawSet[tk2.raw]) {
            matchedRawSet[tk2.raw] = 1;
            matchedLabels.push("~" + tk2.raw);
          }
        }

        var distinctHits = Object.keys(matchedGroups).length;
        var anchorHits = Object.keys(matchedAnchorGroups).length;
        if (distinctHits === 0 && !exactPhraseHit && !keepAllCandidates) continue;

        if (it.stype === "table" && (it._secLower.indexOf("大字典") !== -1 || it._secLower.indexOf("对比表") !== -1 || it._secLower.indexOf("直查") !== -1 || it._secLower.indexOf("速查表") !== -1)) {
          score *= 1.18;
        } else if (it.stype === "template") {
          score *= (distinctHits >= 5 && q.length >= 45 ? 2.1 : (distinctHits >= 5 ? 1.45 : 1.09));
        }
        if (cmdFlagCombo >= 2) score += cmdFlagCombo * 6;
        if (distinctHits > 1) {
          score *= (1 + 0.65 * Math.max(0, distinctHits - 1));
        }

        if (hasAnchors && !exactPhraseHit) {
          if (anchorHits === 0) {
            score *= 0.10;
          } else if (anchorHits === anchorGroups.length) {
            score *= 1.45;
          } else if (anchorHits < anchorGroups.length) {
            score *= (0.72 + 0.28 * (anchorHits / anchorGroups.length));
          }
        }

        score *= computeActionPenalty(it, actionPols);

        // 超长文档长度归一化：避免万字原始实验报告仅靠长度覆盖挤掉精准速查命令卡片
        if (it._textLower.length > 1500) {
          score *= 1 / (1 + 0.45 * Math.log(it._textLower.length / 800));
        }

        if (score >= 1.5 || keepAllCandidates) {
          results.push({
            id: it.id,
            idx: i,
            score: Math.round(score * 10) / 10,
            lexScore: score,
            semSim: 0,
            distinctHits: distinctHits,
            anchorHits: anchorHits,
            exactPhraseHit: exactPhraseHit,
            matchedLowDfHits: matchedLowDfHits,
            minMatchedDfRatio: minMatchedDfRatio,
            coverage: queryGroupCount > 0 ? (distinctHits / queryGroupCount) : 0,
            labels: matchedLabels.slice(0, 9),
            item: it
          });
          if (it.modId && score >= 2.2) modCounts[it.modId] = (modCounts[it.modId] || 0) + 1;
        }
      }

      results.sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        return a.idx - b.idx;
      });

      var displayTokens = tokens.filter(function (t) { return !t.isSyn && !t.isFallbackBg; });
      displayTokens.sort(function (a, b) {
        if (a.isAnchor !== b.isAnchor) return a.isAnchor ? -1 : 1;
        return b.weight - a.weight;
      });

      return {
        tokens: displayTokens.map(function (t) { return t.isAnchor ? ("★" + t.raw) : t.raw; }),
        highlightTerms: displayTokens.map(function (t) { return t.raw; }),
        results: keepAllCandidates ? results : results.slice(0, maxResults),
        totalMatched: results.filter(function (r) { return r.score >= 2.2; }).length,
        modCounts: modCounts,
        isNegated: isNegated,
        anchorGroups: anchorGroups,
        hasAnchors: hasAnchors,
        actionPols: actionPols,
        corpusSize: items.length,
        queryGroupCount: queryGroupCount,
        topScore: results.length ? results[0].score : 0
      };
    }

    // 混合神经语义融合重排（RRF 倒数排名融合 + 语义余弦校准 + 强锚点门控 + 极性守卫）
    function fuseWithNeural(raw, lexAllRes, cosScores, opts) {
      opts = opts || {};
      var maxResults = opts.maxResults || 20;
      var catFilter = opts.cat || "all";
      var stypeFilter = opts.stype || "all";
      var hasAnchors = lexAllRes.hasAnchors;
      var actionPols = lexAllRes.actionPols || [];
      var rrfK = 28;

      var lexMap = Object.create(null);
      var lexRankMap = Object.create(null);
      for (var i = 0; i < lexAllRes.results.length; i++) {
        var r = lexAllRes.results[i];
        lexMap[r.idx] = r;
        lexRankMap[r.idx] = i + 1;
      }

      // 提取语义 Top-150 排名用于 RRF
      var semTop = [];
      if (cosScores) {
        for (var sIdx = 0; sIdx < items.length; sIdx++) {
          var c = cosScores[sIdx];
          if (c >= 0.45) semTop.push({ idx: sIdx, cos: c });
        }
        semTop.sort(function (a, b) { return b.cos - a.cos; });
      }
      var semRankMap = Object.create(null);
      var semLimit = Math.min(semTop.length, 200);
      for (var sr = 0; sr < semLimit; sr++) {
        semRankMap[semTop[sr].idx] = sr + 1;
      }

      var merged = [];
      var modCounts = Object.create(null);

      for (var docIdx = 0; docIdx < items.length; docIdx++) {
        var it = items[docIdx];
        if (catFilter !== "all" && it.cat !== catFilter) continue;
        if (stypeFilter !== "all" && it.stype !== stypeFilter) continue;

        var lr = lexMap[docIdx];
        var cos = cosScores ? cosScores[docIdx] : 0;
        var lexScore = lr ? lr.lexScore : 0;
        var anchorHits = lr ? lr.anchorHits : 0;

        if (lexScore < 1.0 && cos < 0.54) continue;

        var lRank = lexRankMap[docIdx];
        var sRank = semRankMap[docIdx];

        // RRF 分数（归一化到 0~100 尺度，避免单一极值压扁次优词法候选）
        var rrfLex = lRank ? (1.0 / (rrfK + lRank)) * (rrfK + 1) * 100 : 0;
        var rrfSem = sRank ? (1.0 / (rrfK + sRank)) * (rrfK + 1) * 100 : 0;
        var semCal = cos > 0.35 ? ((cos - 0.35) / 0.65) * 100 : 0;

        var baseCombined = 0.50 * rrfLex + 0.30 * rrfSem + 0.20 * semCal;

        var gateMult = 1.0;
        if (hasAnchors && anchorHits === 0) {
          gateMult = cos >= 0.68 ? 0.90 : (cos >= 0.60 ? 0.52 : 0.18);
        }
        var actionMult = computeActionPenalty(it, actionPols);
        var combined = baseCombined * gateMult * actionMult;

        if (combined < 10 && cos < 0.62) continue;

        var labels = lr ? lr.labels.slice(0, 7) : [];
        var semPct = Math.round(Math.max(0, Math.min(1, cos)) * 100);
        merged.push({
          id: it.id,
          idx: docIdx,
          score: Math.round(combined * 10) / 10,
          lexScore: Math.round(lexScore * 10) / 10,
          semSim: cos,
          semPct: semPct,
          distinctHits: lr ? lr.distinctHits : 0,
          anchorHits: anchorHits,
          exactPhraseHit: lr ? !!lr.exactPhraseHit : false,
          matchedLowDfHits: lr ? (lr.matchedLowDfHits || 0) : 0,
          minMatchedDfRatio: lr ? (lr.minMatchedDfRatio !== undefined ? lr.minMatchedDfRatio : 1.0) : 1.0,
          coverage: lr ? (lr.coverage || 0) : 0,
          labels: labels,
          item: it
        });
        if (it.modId && combined >= 22) modCounts[it.modId] = (modCounts[it.modId] || 0) + 1;
      }

      merged.sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        return b.semSim - a.semSim;
      });

      return {
        tokens: lexAllRes.tokens,
        highlightTerms: lexAllRes.highlightTerms,
        results: merged.slice(0, maxResults),
        totalMatched: merged.length,
        modCounts: modCounts,
        isNegated: lexAllRes.isNegated,
        anchorGroups: lexAllRes.anchorGroups,
        hasAnchors: lexAllRes.hasAnchors,
        corpusSize: lexAllRes.corpusSize !== undefined ? lexAllRes.corpusSize : items.length,
        queryGroupCount: lexAllRes.queryGroupCount || 0,
        topScore: merged.length ? merged[0].score : 0,
        neuralUsed: true
      };
    }

    function parseQuestionOptions(raw) {
      if (!raw || typeof raw !== "string" || raw.length < 8) return null;
      var norm = raw.replace(/\r\n/g, "\n");
      var fenceRanges = [];
      var fenceRe = /```[\s\S]*?```/g;
      var fm;
      while ((fm = fenceRe.exec(norm)) !== null) {
        fenceRanges.push([fm.index, fm.index + fm[0].length]);
      }
      function inFence(pos) {
        for (var fi = 0; fi < fenceRanges.length; fi++) {
          if (pos >= fenceRanges[fi][0] && pos < fenceRanges[fi][1]) return true;
        }
        return false;
      }

      // 同时支持大小写/全角（A-F / a-f / Ａ-Ｆ / ａ-ｆ）、同行与多行续行；防止 a.txt / b.1 误判
      var markerRe = /(?:^|[\s\n•·\-（(：:])([A-Fa-fＡ-Ｆａ-ｆ])\s*(?:[、．）]|[\.\)](?=\s|[^\x00-\x7f]|$))\s*/g;
      var markers = [];
      var m;
      while ((m = markerRe.exec(norm)) !== null) {
        var whole = m[0];
        var rawKey = m[1];
        var key = normalizeOptionKey(rawKey);
        var leadLen = whole.indexOf(rawKey);
        var markerStart = m.index + leadLen;
        if (inFence(markerStart)) continue;
        markers.push({
          key: key,
          start: markerStart,
          contentStart: m.index + whole.length
        });
      }
      if (markers.length < 2) return null;

      // 按递增唯一字母提取连续选项序列（从首个 A 开始；遇跳号或断裂立即截断，绝不把后续字母正文并入上一项）
      var startIdx = -1;
      for (var si = 0; si < markers.length; si++) {
        if (markers[si].key === "A") { startIdx = si; break; }
      }
      if (startIdx === -1) return null;

      var seq = [markers[startIdx]];
      var expectedCode = "A".charCodeAt(0) + 1;
      var seqEndLimit = norm.length;
      for (var j = startIdx + 1; j < markers.length; j++) {
        var code = markers[j].key.charCodeAt(0);
        if (code === expectedCode) {
          seq.push(markers[j]);
          expectedCode++;
          if (expectedCode > "F".charCodeAt(0)) break;
        } else if (code > expectedCode || (code === "A".charCodeAt(0) && seq.length >= 2)) {
          seqEndLimit = markers[j].start;
          break;
        }
      }
      if (seq.length < 2) return null;

      var found = [];
      for (var k = 0; k < seq.length; k++) {
        var endPos = (k + 1 < seq.length) ? seq[k + 1].start : seqEndLimit;
        var optText = norm.slice(seq[k].contentStart, endPos).replace(/[\s\n]+/g, " ").replace(/[\s•·-]+$/g, "").trim();
        if (optText) {
          found.push({ key: seq[k].key, text: optText });
        }
      }
      if (found.length < 2) return null;
      var stem = norm.slice(0, seq[0].start).replace(/[\s\n•·\-（(]+$/g, "").trim();
      return { stem: stem, options: found };
    }

    return {
      search: search,
      tokenize: tokenize,
      parseQuestionOptions: parseQuestionOptions,
      detectNegation: detectNegation,
      fuseWithNeural: fuseWithNeural
    };
  }

  root.createLexicalEngine = createLexicalEngine;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { createLexicalEngine: createLexicalEngine };
  }
})(typeof self !== "undefined" ? self : this);
