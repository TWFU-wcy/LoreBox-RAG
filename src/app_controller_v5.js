// === APP_CONTROLLER_START ===
(function () {
  var topbar = document.getElementById("topbar");
  var searchShell = document.getElementById("searchShell");
  var searchInput = document.getElementById("searchInput");
  var expandBtn = document.getElementById("expandBtn");
  var searchCount = document.getElementById("searchCount");
  var onlyMatchBtn = document.getElementById("onlyMatchBtn");
  var searchModeBtn = document.getElementById("searchModeBtn");
  var neuralStatus = document.getElementById("neuralStatus");
  var llmStatus = document.getElementById("llmStatus");
  var themeBtn = document.getElementById("themeBtn");
  var optionChips = document.getElementById("optionChips");

  // AI 直接解题面板
  var aiPanel = document.getElementById("aiPanel");
  var aiMeta = document.getElementById("aiMeta");
  var aiEvChips = document.getElementById("aiEvChips");
  var aiAnswer = document.getElementById("aiAnswer");
  var aiStopBtn = document.getElementById("aiStopBtn");
  var aiRetryBtn = document.getElementById("aiRetryBtn");
  var aiCopyBtn = document.getElementById("aiCopyBtn");
  var aiAutoToggle = document.getElementById("aiAutoToggle");
  var aiTypeSelect = document.getElementById("aiTypeSelect");

  var smartPanel = document.getElementById("smartPanel");
  var smartTitle = document.getElementById("smartTitle");
  var smartTokens = document.getElementById("smartTokens");
  var negBanner = document.getElementById("negBanner");
  var smartList = document.getElementById("smartList");
  var recentBox = document.getElementById("recentBox");
  var recentList = document.getElementById("recentList");
  var sidebar = document.getElementById("sidebar");
  var mainContent = document.getElementById("mainContent");
  var backTopBtn = document.getElementById("backTopBtn");

  var matches = [];
  var currentIdx = -1;
  var onlyMatch = false;
  var isExpanded = false;
  var neuralMode = true;
  var aiAutoSolve = true;
  var llmOnline = false;
  var activeCat = "all";
  var activeSubType = "all";
  var currentQuery = "";
  var currentRawInput = "";
  var lastAiText = "";
  var lastEvidence = [];
  var lastSolveMode = "";
  var timer = null;
  var recentQueries = [];
  var recalTimer = null;
  var pinTimer = null;
  var activePin = null;
  var searchSeq = 0;

  function autoResizeInput() {
    searchInput.style.height = "auto";
    var maxH = isExpanded ? 340 : 190;
    var minH = isExpanded ? 140 : 52;
    var h = Math.max(minH, Math.min(searchInput.scrollHeight, maxH));
    searchInput.style.height = h + "px";
    syncStickyOffsets();
  }
  function syncStickyOffsets() {
    var th = topbar.getBoundingClientRect().height;
    sidebar.style.top = (th + 6) + "px";
    sidebar.style.maxHeight = "calc(100vh - " + (th + 14) + "px)";
  }
  window.addEventListener("resize", syncStickyOffsets);

  function removeActivePin() {
    if (activePin && activePin.parentNode) activePin.parentNode.removeChild(activePin);
    activePin = null;
    clearTimeout(pinTimer);
  }
  function applyFlash(el) {
    el.classList.remove("flash-target");
    void el.offsetWidth;
    el.classList.add("flash-target");
    var cells = el.tagName === "TR" ? el.querySelectorAll("td") : [];
    for (var i = 0; i < cells.length; i++) {
      cells[i].classList.remove("flash-target");
      void cells[i].offsetWidth;
      cells[i].classList.add("flash-target");
    }
    removeActivePin();
    var pin = document.createElement("span");
    pin.className = "locate-pin";
    pin.textContent = "◀ 已定位";
    var rect = el.getBoundingClientRect();
    pin.style.top = Math.max(topbar.getBoundingClientRect().bottom + 4, rect.top + 4) + "px";
    pin.style.right = "22px";
    document.body.appendChild(pin);
    activePin = pin;
    pinTimer = setTimeout(removeActivePin, 3600);
  }
  function scrollToElementPrecisely(el) {
    if (!el) return;
    if (document.activeElement && document.activeElement !== document.body) {
      try {
        if (document.activeElement === searchInput || smartPanel.contains(document.activeElement) || (aiPanel && aiPanel.contains(document.activeElement))) {
          document.activeElement.blur();
        }
      } catch (e) {}
    }
    var modCard = el.closest ? el.closest(".module-card") : null;
    if (el.classList.contains("hidden-by-search") || (modCard && modCard.classList.contains("hidden-by-search"))) {
      onlyMatch = false;
      onlyMatchBtn.classList.remove("active");
      clearSearchClasses();
    }
    if (modCard && modCard.classList.contains("hidden-by-filter")) {
      activeCat = "all";
      var fbtns = document.querySelectorAll(".filter-row .tbtn");
      for (var i = 0; i < fbtns.length; i++) fbtns[i].classList.toggle("active", fbtns[i].getAttribute("data-cat") === "all");
      for (var j = 0; j < cards.length; j++) cards[j].classList.remove("hidden-by-filter");
      var lks = sidebar.querySelectorAll(".nav-link");
      for (var k = 0; k < lks.length; k++) lks[k].classList.remove("hidden-by-filter");
    }
    var pad = 16;
    function alignNow() {
      var topbarBottom = topbar.getBoundingClientRect().bottom;
      var elTop = el.getBoundingClientRect().top;
      var delta = elTop - (topbarBottom + pad);
      if (Math.abs(delta) > 1.5) {
        var nextY = Math.max(0, window.pageYOffset + delta);
        window.scrollTo({ top: nextY, behavior: "instant" });
      }
      if (window.pageYOffset > 200) backTopBtn.classList.add("show");
    }
    void document.body.offsetHeight;
    alignNow();
    var framesLeft = 3;
    function rafLoop() {
      alignNow();
      framesLeft--;
      if (framesLeft > 0) requestAnimationFrame(rafLoop);
      else applyFlash(el);
    }
    requestAnimationFrame(rafLoop);
    clearTimeout(recalTimer);
    recalTimer = setTimeout(function () {
      alignNow();
      if (activePin) {
        var r2 = el.getBoundingClientRect();
        activePin.style.top = Math.max(topbar.getBoundingClientRect().bottom + 4, r2.top + 4) + "px";
      }
    }, 120);
  }

  window.addEventListener("scroll", function () {
    if (window.pageYOffset > 380) backTopBtn.classList.add("show");
    else backTopBtn.classList.remove("show");
  }, { passive: true });
  window.scrollBackToResults = function () {
    removeActivePin();
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  try {
    var savedTheme = localStorage.getItem("exam_cockpit_theme");
    if (savedTheme === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
      themeBtn.textContent = "浅色";
    }
    var savedRecent = JSON.parse(localStorage.getItem("exam_cockpit_recent") || "[]");
    if (Array.isArray(savedRecent)) recentQueries = savedRecent.slice(0, 5);
  } catch (e) {}

  function renderRecent() {
    if (!recentQueries.length) { recentBox.classList.remove("show"); return; }
    recentBox.classList.add("show");
    recentList.innerHTML = recentQueries.map(function (q) {
      var label = q.length > 16 ? q.slice(0, 16) + "..." : q;
      return '<button type="button" class="recent-pill" data-q="' + escapeHtml(q) + '" title="' + escapeHtml(q) + '">' + escapeHtml(label) + '</button>';
    }).join("");
    var btns = recentList.querySelectorAll(".recent-pill");
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function () {
        var q = this.getAttribute("data-q") || "";
        searchInput.value = q;
        autoResizeInput();
        executeQuery(q, true, false, true);
      });
    }
  }
  function pushRecent(q) {
    var s = q.trim();
    if (s.length < 2) return;
    recentQueries = [s].concat(recentQueries.filter(function (x) { return x !== s; })).slice(0, 5);
    try { localStorage.setItem("exam_cockpit_recent", JSON.stringify(recentQueries)); } catch (e) {}
    renderRecent();
  }

  // 构建内存索引
  var domItems = [];
  var indexItems = [];
  var cards = mainContent.querySelectorAll(".module-card");
  var uid = 0;
  for (var c = 0; c < cards.length; c++) {
    var card = cards[c];
    var modId = card.id;
    var modCat = card.getAttribute("data-cat") || "all";
    var modTitleEl = card.querySelector(".module-header h2");
    var modTitle = modTitleEl ? modTitleEl.textContent : "";
    var els = card.querySelectorAll("[data-searchable='1']");
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var id = "sr-" + (uid++);
      el.setAttribute("data-srid", id);
      var stype = el.getAttribute("data-stype") || "block";
      var sec = el.getAttribute("data-sec") || "";
      var title = "", text = "", headers = [], cells = [];
      if (stype === "table") {
        var hraw = el.getAttribute("data-headers") || "";
        headers = hraw ? hraw.split("||") : [];
        var tds = el.querySelectorAll("td");
        for (var j = 0; j < tds.length; j++) cells.push(tds[j].textContent || "");
        title = cells[0] || "";
        text = cells.join("  ");
      } else if (stype === "code") {
        var ct = el.querySelector(".code-title");
        var ce = el.querySelector("pre code");
        title = ct ? ct.textContent : sec;
        text = ce ? ce.textContent : el.textContent;
      } else if (stype === "qa" || stype === "template") {
        var qel = el.querySelector(".qa-q");
        title = qel ? qel.textContent : "";
        text = el.textContent || "";
      } else {
        var ctt = el.querySelector(".callout-title");
        title = ctt ? ctt.textContent : sec;
        text = el.textContent || "";
      }
      domItems.push(el);
      indexItems.push({
        id: id, modId: modId, cat: modCat, mod: modTitle,
        sec: sec, stype: stype, title: title, text: text,
        headers: headers, cells: cells
      });
    }
  }
  var domMap = Object.create(null);
  for (var di = 0; di < domItems.length; di++) {
    domMap[domItems[di].getAttribute("data-srid")] = domItems[di];
  }

  var engine = createSearchEngine(indexItems);
  var aiSolver = createLocalAISolver({ baseUrl: "" });
  var neuralEngine = createOfflineNeuralEngine({
    statusEl: neuralStatus,
    onReady: function () {
      if (currentQuery && neuralMode) {
        executeQuery(currentRawInput || currentQuery, false, false, false);
      }
    },
    onFail: function () {
      if (searchModeBtn) {
        searchModeBtn.textContent = "纯词法兜底";
        searchModeBtn.classList.remove("active");
      }
    }
  });

  async function refreshLlmHealth() {
    var st = await aiSolver.checkHealth();
    llmOnline = !!st.ok;
    if (st.ok) {
      llmStatus.className = "neural-pill ready";
      llmStatus.textContent = "🟢 本地 Qwen2.5-7B 已连接";
    } else if (st.loading) {
      llmStatus.className = "neural-pill loading";
      llmStatus.textContent = "⏳ 本地模型加载中...";
      setTimeout(refreshLlmHealth, 2000);
    } else {
      llmStatus.className = "neural-pill fallback";
      llmStatus.textContent = "🔴 未检测到本地模型服务";
    }
  }

  window.__examDebug = {
    getIndexCount: function () { return indexItems.length; },
    isNeuralReady: function () { return neuralEngine.isReady(); },
    isLlmOnline: function () { return llmOnline; },
    locateItem: function (id) { scrollToElementPrecisely(domMap[id]); },
    getLastAiText: function () { return lastAiText; },
    getLastEvidenceCount: function () { return lastEvidence.length; },
    getLastSolveMode: function () { return lastSolveMode; },
    parseEssaySubQuestions: function (raw) { return aiSolver.parseEssaySubQuestions(raw); }
  };

  renderRecent();
  syncStickyOffsets();
  setTimeout(function () { neuralEngine.init(); }, 40);
  refreshLlmHealth();
  setInterval(refreshLlmHealth, 15000);

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function highlightString(str, terms) {
    var safe = escapeHtml(str);
    if (!terms || !terms.length) return safe;
    var uniq = [], sset = Object.create(null);
    for (var i = 0; i < terms.length; i++) {
      var t = String(terms[i]).replace(/^[~★]/, "");
      if (!t || (t.length < 2 && !/^-[a-z]$/i.test(t))) continue;
      var tl = t.toLowerCase();
      if (!sset[tl]) { sset[tl] = 1; uniq.push(t); }
    }
    if (!uniq.length) return safe;
    uniq.sort(function (a, b) { return b.length - a.length; });
    var re = new RegExp("(" + uniq.map(escapeRegExp).join("|") + ")", "gi");
    return safe.replace(re, '<mark class="hl">$1</mark>');
  }

  function clearHighlights() {
    var marks = mainContent.querySelectorAll(".module-card mark.hl");
    for (var i = 0; i < marks.length; i++) {
      var m = marks[i];
      var p = m.parentNode;
      if (p) {
        p.replaceChild(document.createTextNode(m.textContent), m);
        p.normalize();
      }
    }
    matches = [];
    currentIdx = -1;
  }
  function clearSearchClasses() {
    var hidden = mainContent.querySelectorAll(".hidden-by-search");
    for (var i = 0; i < hidden.length; i++) hidden[i].classList.remove("hidden-by-search");
  }
  function updateNavBadges(modCounts) {
    var badges = sidebar.querySelectorAll(".nav-hit");
    for (var i = 0; i < badges.length; i++) {
      var b = badges[i];
      var mid = b.id.replace(/^nh-/, "");
      var cnt = modCounts && modCounts[mid];
      if (cnt) { b.textContent = cnt; b.classList.add("show"); }
      else { b.textContent = ""; b.classList.remove("show"); }
    }
  }

  function renderEvidenceChips(evidence) {
    if (!evidence || !evidence.length) {
      aiEvChips.innerHTML = "";
      return;
    }
    var parts = ['<span class="ev-label">已引用证据（点击直达原文）：</span>'];
    for (var i = 0; i < evidence.length; i++) {
      var ev = evidence[i];
      var titleShort = (ev.item.mod ? ev.item.mod.split("：")[0] : "") + " · " + (ev.item.sec || ev.item.title || "").slice(0, 18);
      parts.push(
        '<button type="button" class="ev-chip" onclick="locateItem(\'' + ev.item.id + '\')" title="' + escapeHtml(ev.snippet.slice(0, 220)) + '">' +
        '证据' + ev.evidenceId + ' (' + escapeHtml(ev.from) + ') ' + escapeHtml(titleShort) +
        '</button>'
      );
    }
    aiEvChips.innerHTML = parts.join("");
  }

  function runAiSolve(rawInput, seq) {
    if (!aiPanel) return;
    var q = (rawInput || "").trim();
    if (!q) { aiPanel.classList.remove("show"); return; }
    aiPanel.classList.add("show");

    if (!llmOnline) {
      aiMeta.textContent = "本地 Qwen2.5-7B 服务未启动（请双击「一键启动_AI解题台.bat」），当前仍可正常使用下方 RAG 原文检索。";
      aiAnswer.innerHTML = '<div class="ai-offline-tip">💡 未检测到 <code>http://127.0.0.1:8787</code> 推理服务。确保已运行 <b>一键启动_AI解题台.bat</b> 并等待顶部变为绿灯后点击「重新解题」。</div>';
      aiEvChips.innerHTML = "";
      aiStopBtn.disabled = true;
      return;
    }

    var mode = aiTypeSelect ? aiTypeSelect.value : "auto";
    var qType = aiSolver.detectQuestionType(q, mode);
    var typeNames = { auto: "自动", choice: "选择", tf: "判断", blank: "填空", error: "报错排错", essay: "简答/大题", qa: "综合问答" };
    aiStopBtn.disabled = false;
    lastAiText = "";

    // 大题多小问模式：按小问独立拆路 RAG + 逐小问流式作答
    var parsedEssay = (qType === "essay") ? aiSolver.parseEssaySubQuestions(q) : null;
    if (parsedEssay && parsedEssay.subQuestions && parsedEssay.subQuestions.length >= 2) {
      lastSolveMode = "essay_sub_step";
      var subTotal = parsedEssay.subQuestions.length;
      aiMeta.textContent = "题型：简答/大题 · 已识别 " + subTotal + " 个小问 · 正在按小问拆路 RAG 检索证据...";
      aiAnswer.innerHTML = '<div class="ai-thinking">⏳ 正在为 ' + subTotal + ' 个小问分别执行 BGE+词法 独立检索...</div>';

      aiSolver.collectSubQuestionRagEvidence(parsedEssay, engine, neuralMode ? neuralEngine : null, indexItems, 3).then(function (ragRes) {
        if (seq !== searchSeq) return;
        lastEvidence = ragRes.evidence || [];
        renderEvidenceChips(lastEvidence);
        var pathInfo = "按小问拆路 RAG（" + subTotal + "问/" + lastEvidence.length + "条证据）";
        aiMeta.textContent = "题型：简答/大题 · " + pathInfo + " · 准备逐小问作答...";

        return aiSolver.solveEssayStepByStep({
          ragResult: ragRes,
          maxTokensPerSub: 700,
          isStale: function () { return seq !== searchSeq; },
          onSubStart: function (curIdx, total, sq, prevText) {
            if (seq !== searchSeq) return;
            aiMeta.textContent = "题型：简答/大题 · " + pathInfo + " · 正在作答第 " + curIdx + "/" + total + " 问...";
            if (!prevText) {
              aiAnswer.innerHTML = '<div class="ai-thinking">⏳ Qwen2.5-7B 正在作答第 ' + curIdx + '/' + total + ' 问...</div>';
            }
          },
          onDelta: function (combinedTxt, ttft, totalSec, curIdx, total) {
            if (seq !== searchSeq) return;
            lastAiText = combinedTxt;
            aiAnswer.innerHTML = aiSolver.renderMarkdownSafe(combinedTxt);
            aiMeta.textContent = "题型：简答/大题 · " + pathInfo + " · 第 " + curIdx + "/" + total + " 问 · 首字 " + ttft.toFixed(1) + "s · 已耗时 " + totalSec.toFixed(1) + "s";
          }
        }).then(function (done) {
          if (seq !== searchSeq) return;
          lastAiText = done.text || "";
          aiAnswer.innerHTML = aiSolver.renderMarkdownSafe(done.text || "（模型未返回内容）");
          aiMeta.textContent = "✅ 完成（" + done.subCount + "小问分步） · " + pathInfo + " · 首字 " + done.ttft.toFixed(1) + "s · 总计 " + done.totalSec.toFixed(1) + "s";
          aiStopBtn.disabled = true;
        });
      }).catch(function (err) {
        if (seq !== searchSeq) return;
        if (err && err.name === "AbortError") {
          aiMeta.textContent = "⏹ 已停止生成";
        } else {
          if (typeof console !== "undefined" && console.error) console.error("[AISolverError]", err);
          aiMeta.textContent = "⚠️ 推理请求异常：" + (err && err.message ? err.message : String(err));
        }
        aiStopBtn.disabled = true;
      });
      return;
    }

    // 常规单步模式（选择/判断/填空/报错/单问大题）
    lastSolveMode = qType;
    aiMeta.textContent = "题型：" + (typeNames[qType] || qType) + " · 正在执行多路 RAG 检索证据...";
    aiAnswer.innerHTML = '<div class="ai-thinking">⏳ 正在检索知识库并分析题干与选项...</div>';

    aiSolver.collectRagEvidence(q, engine, neuralMode ? neuralEngine : null, indexItems, 6).then(function (ragRes) {
      if (seq !== searchSeq) return;
      lastEvidence = ragRes.evidence || [];
      renderEvidenceChips(lastEvidence);
      var pathInfo = ragRes.isOptionMultiPath ? ("多路检索[" + ragRes.queriesUsed.join("+") + "]") : "全文混合检索";
      aiMeta.textContent = "题型：" + (typeNames[qType] || qType) + " · " + pathInfo + " (" + lastEvidence.length + "条证据) · Qwen2.5-7B 推理中...";
      var messages = aiSolver.buildMessages(q, qType, ragRes);
      return aiSolver.streamSolve({
        qType: qType,
        messages: messages,
        onDelta: function (txt, ttft, totalSec) {
          if (seq !== searchSeq) return;
          lastAiText = txt;
          aiAnswer.innerHTML = aiSolver.renderMarkdownSafe(txt);
          aiMeta.textContent = "题型：" + (typeNames[qType] || qType) + " · " + pathInfo + " · 首字 " + ttft.toFixed(1) + "s · 已耗时 " + totalSec.toFixed(1) + "s";
        }
      }).then(function (done) {
        if (seq !== searchSeq) return;
        lastAiText = done.text || "";
        aiAnswer.innerHTML = aiSolver.renderMarkdownSafe(done.text || "（模型未返回内容）");
        aiMeta.textContent = "✅ 完成 · 题型：" + (typeNames[qType] || qType) + " · " + pathInfo + " · 首字 " + done.ttft.toFixed(1) + "s · 总计 " + done.totalSec.toFixed(1) + "s";
        aiStopBtn.disabled = true;
      });
    }).catch(function (err) {
      if (seq !== searchSeq) return;
      if (err && err.name === "AbortError") {
        aiMeta.textContent = "⏹ 已停止生成";
      } else {
        if (typeof console !== "undefined" && console.error) console.error("[AISolverError]", err);
        aiMeta.textContent = "⚠️ 推理请求异常：" + (err && err.message ? err.message : String(err));
      }
      aiStopBtn.disabled = true;
    });
  }

  function renderSmartResults(resObj, rawQuery, stageLabel) {
    if (!rawQuery) {
      smartPanel.classList.remove("show");
      smartList.innerHTML = "";
      if (negBanner) negBanner.classList.remove("show");
      updateNavBadges(null);
      return;
    }
    smartPanel.classList.add("show");
    if (negBanner) negBanner.classList.toggle("show", !!resObj.isNegated);
    updateNavBadges(resObj.modCounts);
    var tokPreview = (resObj.tokens || []).slice(0, 10).join(" / ");
    smartTokens.textContent = tokPreview ? ("识别关键词（★强锚点）：" + tokPreview) : "语义模糊匹配";
    if (!resObj.results.length) {
      smartTitle.textContent = "未找到高相关条目";
      smartList.innerHTML = '<div class="smart-empty">当前筛选下无匹配结果。试试点击顶部选项单查按钮或查看上方 AI 推理结论。</div>';
      return;
    }
    var modeTxt = stageLabel || (resObj.neuralUsed ? "混合神经语义重排（BGE-small-zh + 锚点门控 + 极性守卫）" : "词法 v4.0（BM25 + 锚点门控 + 极性守卫）");
    smartTitle.textContent = "原文证据 Top " + resObj.results.length + " / 共 " + resObj.totalMatched + " 条 · " + modeTxt;
    var hlTerms = (resObj.highlightTerms || resObj.tokens || []).concat(resObj.results[0].labels.slice(0, 6));
    var htmlParts = [];
    for (var i = 0; i < resObj.results.length; i++) {
      var r = resObj.results[i];
      var it = r.item;
      var cls = i === 0 ? "smart-card rank-1" : "smart-card";
      var tagsHtml = r.labels.map(function (lb) {
        return '<span class="hit-tag">' + escapeHtml(lb) + '</span>';
      }).join("");
      var semHtml = resObj.neuralUsed ? ('<span class="sem-badge">语义 ' + r.semPct + '%</span>') : "";
      var bodyHtml = "";
      if (it.stype === "table") {
        var rowsHtml = [];
        for (var j = 0; j < it.cells.length; j++) {
          var h = it.headers[j] || ("列" + (j + 1));
          rowsHtml.push('<div class="smart-kv"><b>' + escapeHtml(h) + '：</b>' + highlightString(it.cells[j], hlTerms) + '</div>');
        }
        bodyHtml = rowsHtml.join("");
      } else if (it.stype === "code") {
        var snippet = it.text.length > 560 ? (it.text.slice(0, 560) + "\n...（点击「定位正文」查看完整内容）") : it.text;
        bodyHtml = '<div class="smart-kv"><b>' + highlightString(it.title, hlTerms) + '</b></div>' +
                   '<div class="smart-code">' + highlightString(snippet, hlTerms) + '</div>';
      } else {
        var txt = it.text.length > 540 ? (it.text.slice(0, 540) + "...") : it.text;
        bodyHtml = '<div class="smart-kv">' + highlightString(txt, hlTerms) + '</div>';
      }
      htmlParts.push(
        '<div class="' + cls + '">' +
          '<div class="smart-meta">' +
            '<span class="rank-badge">#' + (i + 1) + '</span>' +
            '<span class="score-badge">综合 ' + r.score + '</span>' +
            semHtml +
            '<span class="loc-badge">' + escapeHtml(it.mod.split("：")[0]) + ' · ' + escapeHtml(it.sec || it.stype) + '</span>' +
            tagsHtml +
            '<div class="action-group">' +
              '<button type="button" class="mini-btn" onclick="copyTextById(\'' + it.id + '\', this)">复制</button>' +
              '<button type="button" class="mini-btn" onclick="locateItem(\'' + it.id + '\')">定位正文</button>' +
            '</div>' +
          '</div>' +
          '<div class="smart-body">' + bodyHtml + '</div>' +
        '</div>'
      );
    }
    smartList.innerHTML = htmlParts.join("");
  }

  function renderOptionChips(rawFull, parsed, autoStem) {
    if (!parsed) {
      optionChips.classList.remove("show");
      optionChips.innerHTML = "";
      syncStickyOffsets();
      return;
    }
    optionChips.classList.add("show");
    var htmlParts = ['<span class="chip-label">已识别选择题（AI 自动多路核验 A/B/C/D，也可点单查）：</span>'];
    if (parsed.stem) {
      htmlParts.push('<button type="button" class="chip-btn' + (autoStem ? ' active' : '') + '" data-q="' + escapeHtml(parsed.stem) + '">仅查题干</button>');
    }
    for (var i = 0; i < parsed.options.length; i++) {
      var op = parsed.options[i];
      var shortT = op.key + ". " + (op.text.length > 26 ? op.text.slice(0, 26) + "..." : op.text);
      htmlParts.push('<button type="button" class="chip-btn" data-q="' + escapeHtml(op.text) + '" title="' + escapeHtml(op.key + ". " + op.text) + '">' + escapeHtml(shortT) + '</button>');
    }
    htmlParts.push('<button type="button" class="chip-btn' + (!autoStem ? ' active' : '') + '" data-q="' + escapeHtml(rawFull) + '">搜全文</button>');
    optionChips.innerHTML = htmlParts.join("");
    syncStickyOffsets();
    var btns = optionChips.querySelectorAll(".chip-btn");
    for (var b = 0; b < btns.length; b++) {
      btns[b].addEventListener("click", function () {
        for (var k = 0; k < btns.length; k++) btns[k].classList.remove("active");
        this.classList.add("active");
        executeQuery(this.getAttribute("data-q") || "", false, false, false);
      });
    }
  }

  function highlightInBody(el, terms) {
    if (!terms || !terms.length) return;
    var uniq = [], sset = Object.create(null);
    for (var i = 0; i < terms.length; i++) {
      var t = String(terms[i]).replace(/^[~★]/, "");
      if (!t || (t.length < 2 && !/^-[a-z]$/i.test(t))) continue;
      var tl = t.toLowerCase();
      if (!sset[tl]) { sset[tl] = 1; uniq.push(t); }
    }
    if (!uniq.length) return;
    uniq.sort(function (a, b) { return b.length - a.length; });
    var pattern = new RegExp("(" + uniq.map(escapeRegExp).join("|") + ")", "gi");
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var p = node.parentNode;
        if (p && (p.tagName === "SCRIPT" || p.tagName === "STYLE" || p.tagName === "BUTTON")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    for (var j = 0; j < nodes.length; j++) {
      var tn = nodes[j], txt = tn.nodeValue;
      pattern.lastIndex = 0;
      if (!pattern.test(txt)) continue;
      pattern.lastIndex = 0;
      var frag = document.createDocumentFragment(), last = 0, m;
      while ((m = pattern.exec(txt)) !== null) {
        if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
        var mark = document.createElement("mark");
        mark.className = "hl";
        mark.textContent = m[0];
        frag.appendChild(mark);
        matches.push(mark);
        last = m.index + m[0].length;
        if (m[0].length === 0) break;
      }
      if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
      tn.parentNode.replaceChild(frag, tn);
    }
  }

  function applyBodyHighlights(resObj) {
    clearHighlights();
    clearSearchClasses();
    var hitIdSet = Object.create(null);
    for (var i = 0; i < resObj.results.length; i++) hitIdSet[resObj.results[i].id] = 1;
    var bodyHighlightTerms = (resObj.highlightTerms || resObj.tokens || []).slice(0, 10);
    if (onlyMatch) {
      for (var m = 0; m < cards.length; m++) {
        var card = cards[m];
        if (card.classList.contains("hidden-by-filter")) continue;
        var els = card.querySelectorAll("[data-searchable='1']");
        var cardHit = false;
        for (var j = 0; j < els.length; j++) {
          var it = els[j];
          if (hitIdSet[it.getAttribute("data-srid")]) {
            cardHit = true;
            highlightInBody(it, bodyHighlightTerms);
          } else {
            it.classList.add("hidden-by-search");
          }
        }
        if (!cardHit) card.classList.add("hidden-by-search");
      }
    } else {
      for (var h = 0; h < resObj.results.length && h < 10; h++) {
        var target = domMap[resObj.results[h].id];
        if (target) highlightInBody(target, bodyHighlightTerms);
      }
    }
    if (resObj.results.length > 0) {
      if (matches.length > 0) { currentIdx = 0; matches[0].classList.add("current"); }
      searchCount.textContent = "Top " + resObj.results.length + " / 共 " + resObj.totalMatched + " 条";
    } else {
      searchCount.textContent = "0 条匹配";
    }
  }

  function executeQuery(raw, updateChips, saveRecent, triggerAi) {
    var seq = ++searchSeq;
    aiSolver.abort();
    currentRawInput = raw || "";
    var q = (raw || "").trim();
    var autoStem = false;
    if (updateChips) {
      var parsed = q ? engine.parseQuestionOptions(raw) : null;
      if (parsed && parsed.options.length >= 2 && parsed.stem && parsed.stem.length >= 4) {
        autoStem = true;
        q = parsed.stem.trim();
      }
      renderOptionChips(raw, parsed, autoStem);
    }
    currentQuery = q;
    if (!q) {
      clearHighlights();
      clearSearchClasses();
      searchCount.textContent = "全部显示";
      smartPanel.classList.remove("show");
      aiPanel.classList.remove("show");
      if (negBanner) negBanner.classList.remove("show");
      updateNavBadges(null);
      return;
    }
    if (saveRecent) pushRecent((raw || "").trim());

    // 阶段 1：毫秒级词法 v4.0 先行展示证据
    var lexRes = engine.search(q, { maxResults: 20, cat: activeCat, stype: activeSubType });
    renderSmartResults(lexRes, q, neuralMode && neuralEngine.isReady() ? "词法先出 · 正在执行 BGE 语义精排..." : null);
    applyBodyHighlights(lexRes);

    // 阶段 2：BGE 神经语义重排
    if (neuralMode && neuralEngine.isReady()) {
      setTimeout(function () {
        if (seq !== searchSeq) return;
        neuralEngine.encodeQueryAndScore(q).then(function (cosScores) {
          if (seq !== searchSeq || !cosScores) return;
          var lexAll = engine.search(q, { maxResults: indexItems.length, cat: activeCat, stype: activeSubType });
          var fused = engine.fuseWithNeural(q, lexAll, cosScores, { maxResults: 20, cat: activeCat, stype: activeSubType });
          renderSmartResults(fused, q);
          applyBodyHighlights(fused);
        }).catch(function (err) {
          if (typeof console !== "undefined" && console.error) console.error("[NeuralRerankError]", err);
          if (seq === searchSeq) renderSmartResults(lexRes, q, "词法 v4.0（神经精排降级）");
        });
      }, 0);
    }

    // 阶段 3：调用本地 Qwen2.5-7B 流式直接解题（选择题按选项多路 RAG，大题按小问拆路 RAG + 逐小问作答）
    if (triggerAi && aiAutoSolve) {
      runAiSolve(currentRawInput, seq);
    }
  }

  function doCopy(text, btn) {
    function done() {
      var orig = btn.textContent;
      btn.textContent = "已复制";
      btn.classList.add("done");
      setTimeout(function () { btn.textContent = orig; btn.classList.remove("done"); }, 1100);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done); });
    } else { fallbackCopy(text, done); }
  }
  function fallbackCopy(text, cb) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
    cb();
  }

  window.triggerAiNow = function () {
    var q = (searchInput.value || currentRawInput || "").trim();
    if (!q) return;
    currentRawInput = q;
    var seq = ++searchSeq;
    runAiSolve(q, seq);
  };
  window.stopAiNow = function () { aiSolver.abort(); aiStopBtn.disabled = true; };
  window.copyAiAnswer = function (btn) { if (lastAiText) doCopy(lastAiText, btn); };
  window.toggleAiAuto = function () {
    aiAutoSolve = !aiAutoSolve;
    aiAutoToggle.classList.toggle("active", aiAutoSolve);
    aiAutoToggle.textContent = aiAutoSolve ? "自动AI解题: 开" : "自动AI解题: 关";
  };
  window.copyCode = function (btn) {
    var block = btn.closest(".code-block");
    var codeEl = block && block.querySelector("pre code");
    if (codeEl) doCopy(codeEl.textContent, btn);
  };
  window.copyTextById = function (id, btn) {
    var el = domMap[id];
    if (el) doCopy(el.textContent || "", btn);
  };
  window.locateItem = function (id) { scrollToElementPrecisely(domMap[id]); };
  window.jumpMatch = function (dir) {
    if (!matches.length) return;
    matches[currentIdx].classList.remove("current");
    currentIdx = (currentIdx + dir + matches.length) % matches.length;
    matches[currentIdx].classList.add("current");
    scrollToElementPrecisely(matches[currentIdx]);
    searchCount.textContent = (currentIdx + 1) + " / " + matches.length + " 处高亮";
  };
  window.toggleExpandInput = function () {
    isExpanded = !isExpanded;
    searchShell.classList.toggle("expanded", isExpanded);
    expandBtn.textContent = isExpanded ? "收起框" : "展开框";
    autoResizeInput();
    searchInput.focus();
  };
  window.toggleSearchMode = function () {
    neuralMode = !neuralMode;
    searchModeBtn.classList.toggle("active", neuralMode);
    searchModeBtn.textContent = neuralMode ? "混合神经" : "纯词法";
    if (currentQuery) executeQuery(currentRawInput || currentQuery, false, false, false);
  };
  window.clearSearch = function () {
    aiSolver.abort();
    searchInput.value = "";
    isExpanded = false;
    searchShell.classList.remove("expanded");
    expandBtn.textContent = "展开框";
    activeSubType = "all";
    var sbs = document.querySelectorAll(".sf-btn");
    for (var i = 0; i < sbs.length; i++) sbs[i].classList.toggle("active", sbs[i].getAttribute("data-st") === "all");
    optionChips.classList.remove("show");
    optionChips.innerHTML = "";
    removeActivePin();
    autoResizeInput();
    executeQuery("", false, false, false);
    searchInput.focus();
  };
  window.toggleOnlyMatch = function () {
    onlyMatch = !onlyMatch;
    onlyMatchBtn.classList.toggle("active", onlyMatch);
    executeQuery(currentRawInput || currentQuery || searchInput.value, false, false, false);
  };
  window.toggleTheme = function () {
    var isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if (isDark) {
      document.documentElement.removeAttribute("data-theme");
      themeBtn.textContent = "深色";
      try { localStorage.setItem("exam_cockpit_theme", "light"); } catch (e) {}
    } else {
      document.documentElement.setAttribute("data-theme", "dark");
      themeBtn.textContent = "浅色";
      try { localStorage.setItem("exam_cockpit_theme", "dark"); } catch (e) {}
    }
  };
  window.setCategory = function (cat, btn) {
    activeCat = cat;
    var btns = document.querySelectorAll(".filter-row .tbtn");
    for (var i = 0; i < btns.length; i++) btns[i].classList.remove("active");
    if (btn) btn.classList.add("active");
    for (var j = 0; j < cards.length; j++) {
      var c = cards[j];
      c.classList.toggle("hidden-by-filter", !(cat === "all" || c.getAttribute("data-cat") === cat));
    }
    var links = sidebar.querySelectorAll(".nav-link");
    for (var k = 0; k < links.length; k++) {
      var l = links[k];
      l.classList.toggle("hidden-by-filter", !(cat === "all" || l.getAttribute("data-cat") === cat));
    }
    executeQuery(currentRawInput || currentQuery || searchInput.value, false, false, false);
  };
  window.setSubType = function (st, btn) {
    activeSubType = st;
    var sbs = document.querySelectorAll(".sf-btn");
    for (var i = 0; i < sbs.length; i++) sbs[i].classList.remove("active");
    if (btn) btn.classList.add("active");
    executeQuery(currentRawInput || currentQuery || searchInput.value, false, false, false);
  };
  window.toggleSidebar = function () {
    if (window.innerWidth <= 960) sidebar.classList.toggle("mobile-open");
    else sidebar.classList.toggle("collapsed");
  };

  searchInput.addEventListener("input", function () {
    autoResizeInput();
    clearTimeout(timer);
    // 手动打字仅触发即时检索（500ms 停顿后若开启自动解题也可点「🤖 AI解题」触发）
    timer = setTimeout(function () { executeQuery(searchInput.value, true, false, false); }, 180);
  });
  searchInput.addEventListener("paste", function () {
    setTimeout(function () {
      autoResizeInput();
      executeQuery(searchInput.value, true, true, true);
    }, 25);
  });
  searchInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      if (!isExpanded && searchInput.value.indexOf("\n") === -1) {
        e.preventDefault();
        executeQuery(searchInput.value, true, true, true);
      }
    } else if (e.key === "Escape") {
      clearSearch();
    }
  });
  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault(); searchInput.focus(); searchInput.select();
    } else if (e.key === "/" && document.activeElement !== searchInput && document.activeElement.tagName !== "TEXTAREA") {
      e.preventDefault(); searchInput.focus();
    }
  });

  var navLinks = sidebar.querySelectorAll(".nav-link");
  for (var i = 0; i < navLinks.length; i++) {
    navLinks[i].addEventListener("click", function (ev) {
      ev.preventDefault();
      for (var j = 0; j < navLinks.length; j++) navLinks[j].classList.remove("active");
      this.classList.add("active");
      var targetId = this.getAttribute("data-target");
      var targetEl = document.getElementById(targetId);
      if (targetEl) scrollToElementPrecisely(targetEl);
      if (window.innerWidth <= 960) sidebar.classList.remove("mobile-open");
    });
  }
})();
// === APP_CONTROLLER_END ===
