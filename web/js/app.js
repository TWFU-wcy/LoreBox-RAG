// LoreBox RAG — 离线本地知识库工作台前端主控制器
// 特性：原文先于模型回答呈现、离线/慢速自动切换「只搜原文」模式、关键词高亮、代码块一键复制、全程键盘操作
(function () {
  "use strict";

  // 本地打包线性图标 Sprite（统一 1.6px 描边，零外部依赖，零 emoji）
  var ICON_SPRITE =
    '<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><defs>' +
      '<symbol id="ico-box" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></symbol>' +
      '<symbol id="ico-refresh" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15.5-6.3L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16"/><path d="M3 21v-5h5"/></symbol>' +
      '<symbol id="ico-sidebar" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></symbol>' +
      '<symbol id="ico-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></symbol>' +
      '<symbol id="ico-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></symbol>' +
      '<symbol id="ico-monitor" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></symbol>' +
      '<symbol id="ico-search" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></symbol>' +
      '<symbol id="ico-send" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></symbol>' +
      '<symbol id="ico-stop" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/></symbol>' +
      '<symbol id="ico-copy" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></symbol>' +
      '<symbol id="ico-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></symbol>' +
      '<symbol id="ico-book" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></symbol>' +
      '<symbol id="ico-file" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></symbol>' +
      '<symbol id="ico-plus" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></symbol>' +
      '<symbol id="ico-close" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></symbol>' +
      '<symbol id="ico-alert" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/></symbol>' +
      '<symbol id="ico-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></symbol>' +
      '<symbol id="ico-arrow-down" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m18 13-6 6-6-6"/></symbol>' +
    '</defs></svg>';
  document.body.insertAdjacentHTML("afterbegin", ICON_SPRITE);

  function ico(name) {
    return '<svg class="ico" aria-hidden="true"><use href="#ico-' + name + '"></use></svg>';
  }

  // DOM 引用
  var appShell = document.querySelector(".app-shell");
  var packSelect = document.getElementById("packSelect");
  var refreshPacksBtn = document.getElementById("refreshPacksBtn");
  var packStats = document.getElementById("packStats");
  var llmStatus = document.getElementById("llmStatus");
  var neuralStatus = document.getElementById("neuralStatus");
  var drawerToggleBtn = document.getElementById("drawerToggleBtn");
  var drawerCloseBtn = document.getElementById("drawerCloseBtn");
  var themeOptBtns = document.querySelectorAll(".theme-opt[data-theme-set]");
  var docModeBtn = document.getElementById("docModeBtn");
  var workspaceEl = document.getElementById("workspace");
  var aboutBtn = document.getElementById("aboutBtn");
  var aboutModal = document.getElementById("aboutModal");
  var aboutCloseBtn = document.getElementById("aboutCloseBtn");
  var disclaimerBtn = document.getElementById("disclaimerBtn");
  var disclaimerModal = document.getElementById("disclaimerModal");
  var disclaimerCloseBtn = document.getElementById("disclaimerCloseBtn");
  var disclaimerGateFooter = document.getElementById("disclaimerGateFooter");
  var disclaimerCheckbox = document.getElementById("disclaimerCheckbox");
  var disclaimerConfirmBtn = document.getElementById("disclaimerConfirmBtn");

  var chatScroll = document.getElementById("chatScroll");
  var scrollBottomBtn = document.getElementById("scrollBottomBtn");
  var welcomeView = document.getElementById("welcomeView");
  var welcomeTitle = document.getElementById("welcomeTitle");
  var welcomeDesc = document.getElementById("welcomeDesc");
  var suggestedGrid = document.getElementById("suggestedGrid");
  var messageList = document.getElementById("messageList");

  var modeBanner = document.getElementById("modeBanner");
  var modeBannerText = document.getElementById("modeBannerText");
  var modeBannerAction = document.getElementById("modeBannerAction");
  var degradeBanner = document.getElementById("degradeBanner");
  var degradeBannerText = document.getElementById("degradeBannerText");
  var optionBar = document.getElementById("optionBar");
  var composerCard = document.getElementById("composerCard");
  var composerNotice = document.getElementById("composerNotice");
  var promptInput = document.getElementById("promptInput");
  var workModeQaBtn = document.getElementById("workModeQaBtn");
  var workModeSearchBtn = document.getElementById("workModeSearchBtn");
  var modeSelect = document.getElementById("modeSelect");
  var styleSelect = document.getElementById("styleSelect");
  var retrievalModeBtn = document.getElementById("retrievalModeBtn");
  var fontSizeBtn = document.getElementById("fontSizeBtn");
  var clearChatBtn = document.getElementById("clearChatBtn");
  var stopBtn = document.getElementById("stopBtn");
  var sendBtn = document.getElementById("sendBtn");
  var sendBtnText = document.getElementById("sendBtnText");

  var sideDrawer = document.getElementById("sideDrawer");
  var kbInfoCard = document.getElementById("kbInfoCard");
  var evCountBadge = document.getElementById("evCountBadge");
  var kbCountBadge = document.getElementById("kbCountBadge");
  var quickSearchInput = document.getElementById("quickSearchInput");
  var evMetaBar = document.getElementById("evMetaBar");
  var evList = document.getElementById("evList");
  var catPills = document.getElementById("catPills");
  var moduleSelect = document.getElementById("moduleSelect");
  var browseFilterInput = document.getElementById("browseFilterInput");
  var browseMetaBar = document.getElementById("browseMetaBar");
  var browseList = document.getElementById("browseList");

  // 运行时状态
  var registry = null;
  var currentPackId = "";
  var currentManifest = null;
  var currentProfile = null;
  var currentAnchors = null;
  var currentModules = [];
  var currentItems = [];
  var itemById = Object.create(null);
  var lexicalEngine = null;

  var DISCLAIMER_STORAGE_KEY = "lorebox_disclaimer_version";
  var DISCLAIMER_VERSION = "1.0";
  var disclaimerAccepted = false;
  var disclaimerMandatory = false;

  var ANSWER_STYLE_STORAGE_KEY = "lorebox_answer_style";
  var ANSWER_STYLE_ORDER = ["full", "exam", "brief"];
  var ANSWER_STYLE_LABELS = { full: "完整版", exam: "要点版", brief: "极简版" };
  function getActiveAnswerStyle() {
    var v = styleSelect ? styleSelect.value : "full";
    return (v === "exam" || v === "brief") ? v : "full";
  }
  function getNextAnswerStyle(cur) {
    var idx = ANSWER_STYLE_ORDER.indexOf(cur);
    return ANSWER_STYLE_ORDER[(idx + 1) % ANSWER_STYLE_ORDER.length];
  }
  (function initAnswerStyle() {
    if (!styleSelect) return;
    var savedStyle = "full";
    try {
      var sv = localStorage.getItem(ANSWER_STYLE_STORAGE_KEY);
      if (sv === "exam" || sv === "brief" || sv === "full") savedStyle = sv;
    } catch (e) {}
    styleSelect.value = savedStyle;
    styleSelect.addEventListener("change", function () {
      var nextS = getActiveAnswerStyle();
      try { localStorage.setItem(ANSWER_STYLE_STORAGE_KEY, nextS); } catch (e) {}
      syncDocStats();
    });
  })();

  var PROMPT_HISTORY_KEY = "lorebox_prompt_history";
  var MAX_PROMPT_HISTORY = 30;
  var promptHistory = (function loadPromptHistory() {
    try {
      var raw = localStorage.getItem(PROMPT_HISTORY_KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.filter(function (x) { return typeof x === "string" && x.trim(); }).slice(-MAX_PROMPT_HISTORY) : [];
    } catch (e) {
      return [];
    }
  })();
  var historyIdx = -1;
  var historyDraft = "";
  var browsingHistory = false;
  var composerNoticeTimer = null;

  var llmOnline = false;
  var llmLoading = true;
  var manualSearchOnly = false;
  var neuralMode = true;
  var activeCat = "all";
  var activeRunSeq = 0;
  var activeRunAbort = null;
  var activeTurnCleanup = null;
  var mountSeq = 0;
  var hasMountedOnce = false;
  var registryLoadSeq = 0;
  var pendingPackId = null;
  var isMountingPack = false;
  var isGenerating = false;
  var isImeComposing = false;
  var activeTurnMetaEl = null;
  var activeTurnBodyEl = null;
  var activeSlowTimer = null;
  var activeEvidenceOwner = null;
  var packVectorDegraded = false;
  var latestEvidence = [];
  var latestEvidencePackId = "";
  var latestHighlightTerms = [];
  var selectedEvidenceIdx = -1;
  var evidenceDefaultCollapsed = false;
  var evidenceUserToggled = false;
  var quickSearchTimer = null;
  var quickSearchAbort = null;
  var quickSearchSeq = 0;
  var browseFilterTimer = null;
  var neuralEngineState = "loading";
  var neuralEngineText = "加载语义引擎";

  var solver = createRagSolver({ baseUrl: "", contextWindow: 4096 });
  var neural = createNeuralClient({
    workerUrl: "./js/neural_worker.js",
    onStatusChange: function (cls, text) {
      neuralEngineState = cls === "ready" ? "ready" : (cls === "loading" ? "loading" : "fallback");
      neuralEngineText = text || "";
      syncRetrievalStatusUi();
    }
  });

  function syncRetrievalStatusUi() {
    if (neuralStatus) {
      if (neuralEngineState === "loading") {
        setStatusItem(neuralStatus, "loading", neuralEngineText || "BGE 语义引擎加载中...");
        neuralStatus.title = "正在加载本地 BGE 语义引擎";
      } else if (neuralEngineState === "fallback" || !neural.isModelReady()) {
        setStatusItem(neuralStatus, "warn", neuralEngineText || "词法兜底模式");
        neuralStatus.title = "语义引擎不可用，已自动降级为纯词法检索";
      } else if (!currentPackId) {
        setStatusItem(neuralStatus, "ready", "BGE 引擎待命");
        neuralStatus.title = "本地 BGE 语义引擎就绪（当前未挂载知识库）";
      } else if (packVectorDegraded || !neural.isReady()) {
        var hasEmb = !!(currentManifest && currentManifest.files && currentManifest.files.embeddings);
        setStatusItem(neuralStatus, "warn", hasEmb ? "纯词法降级" : "无向量 · 纯词法");
        neuralStatus.title = hasEmb
          ? "当前知识库语义向量不可用，已自动降级为纯词法检索"
          : "当前知识库不含语义向量，使用纯词法检索";
      } else {
        setStatusItem(neuralStatus, "ready", "BGE 语义就绪");
        neuralStatus.title = "本地浏览器端 BGE 语义检索就绪";
      }
    }
    if (retrievalModeBtn) {
      if (!neuralMode) {
        retrievalModeBtn.classList.remove("active");
        retrievalModeBtn.setAttribute("data-state", "off");
        retrievalModeBtn.textContent = "纯词法";
      } else if (neuralEngineState === "loading") {
        retrievalModeBtn.classList.add("active");
        retrievalModeBtn.setAttribute("data-state", "loading");
        retrievalModeBtn.textContent = "混合语义(加载中)";
      } else if (neuralEngineState === "fallback" || packVectorDegraded || (currentPackId && !neural.isReady())) {
        retrievalModeBtn.classList.remove("active");
        retrievalModeBtn.setAttribute("data-state", "warn");
        retrievalModeBtn.textContent = "混合语义(已降级词法)";
      } else {
        retrievalModeBtn.classList.add("active");
        retrievalModeBtn.setAttribute("data-state", "ready");
        retrievalModeBtn.textContent = "混合语义";
      }
    }
    if (degradeBanner && degradeBannerText) {
      var showDegrade = false;
      var degReason = "";
      if (currentPackId && neuralMode) {
        if (neuralEngineState === "fallback") {
          showDegrade = true;
          degReason = "语义引擎不可用，当前已降级为纯词法检索（关键词命中仍正常可用）。";
        } else if (packVectorDegraded || (neuralEngineState !== "loading" && !neural.isReady())) {
          var hasEmbPkg = !!(currentManifest && currentManifest.files && currentManifest.files.embeddings);
          showDegrade = true;
          degReason = hasEmbPkg
            ? "当前知识库语义向量加载失败或与条目不匹配，已降级为纯词法检索。"
            : "当前知识库未包含语义向量，使用纯词法检索（关键词命中仍正常可用）。";
        }
      }
      degradeBanner.hidden = !showDegrade;
      if (showDegrade) degradeBannerText.textContent = degReason;
    }
  }

  function getRetrievalModeDesc(neuralUsed, neuralDegraded) {
    if (neuralUsed) return "混合语义检索";
    if (neuralMode && (neuralDegraded || packVectorDegraded || !neural.isReady())) {
      return "词法检索（语义检索已降级）";
    }
    return "词法检索";
  }

  function humanizeError(err) {
    if (!err) return "未知错误，请稍后重试。";
    if (err.name === "AbortError") return "已取消本次操作。";
    if (err.name === "TimeoutError") return err.message || "请求超时，模型长时间未响应，请重试或缩短问题。";
    var raw = String(err && err.message ? err.message : err).trim();
    if (/failed to fetch|networkerror|load failed/i.test(raw)) {
      return "无法连接本地服务，请确认 .01_LoreBox_启动.bat 窗口仍在运行。";
    }
    if (/http\s+503/i.test(raw)) return "本地模型正在加载或繁忙，请稍候几秒再试。";
    if (/http\s+404/i.test(raw)) return "所需文件或接口不存在（404），请检查知识库或刷新列表。";
    if (/http\s+400/i.test(raw) && /context|token|length/i.test(raw)) {
      return "输入内容超出当前模型上下文长度，请精简问题后重试。";
    }
    if (/http\s+5\d\d/i.test(raw)) return "本地模型服务内部异常，请查看启动窗口日志或重启服务。";
    if (/manifest/i.test(raw)) return "知识库描述文件（manifest.json）缺失或损坏。";
    if (/kb\.json/i.test(raw)) return "知识库数据文件（kb.json）缺失或损坏。";
    if (/json/i.test(raw) && /parse|unexpected/i.test(raw)) return "数据文件格式损坏（JSON 解析失败）。";
    return raw;
  }

  function cancelActiveRun(statusLabel) {
    activeRunSeq++;
    var runCtrl = activeRunAbort;
    activeRunAbort = null;
    if (runCtrl) {
      try { runCtrl.abort(); } catch (e) {}
    }
    solver.abort();
    if (activeSlowTimer) {
      clearTimeout(activeSlowTimer);
      activeSlowTimer = null;
    }
    var cleanup = activeTurnCleanup;
    activeTurnCleanup = null;
    if (cleanup) {
      try { cleanup(statusLabel); } catch (e) {}
    } else {
      if (activeTurnBodyEl) {
        var cursors = activeTurnBodyEl.querySelectorAll(".stream-cursor");
        for (var ci = 0; ci < cursors.length; ci++) cursors[ci].remove();
      }
      if (activeTurnMetaEl && statusLabel) {
        activeTurnMetaEl.textContent = statusLabel;
      }
    }
    activeTurnMetaEl = null;
    activeTurnBodyEl = null;
    isGenerating = false;
    stopBtn.hidden = true;
    sendBtn.disabled = !disclaimerAccepted || isMountingPack;
    syncDocStats();
  }

  function cancelQuickSearch(clearInput) {
    if (quickSearchTimer) {
      clearTimeout(quickSearchTimer);
      quickSearchTimer = null;
    }
    quickSearchSeq++;
    if (quickSearchAbort) {
      try { quickSearchAbort.abort(); } catch (e) {}
      quickSearchAbort = null;
    }
    if (clearInput && quickSearchInput) {
      quickSearchInput.value = "";
    }
  }

  function esc(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function setStatusItem(el, state, text) {
    if (!el) return;
    el.setAttribute("data-state", state);
    var t = el.querySelector(".status-text");
    if (t) t.textContent = text;
  }

  function isSearchOnlyMode() {
    return !llmOnline || manualSearchOnly;
  }

  function autoResize() {
    promptInput.style.height = "auto";
    promptInput.style.height = Math.max(44, Math.min(promptInput.scrollHeight, 200)) + "px";
  }

  function showComposerNotice(msg, durationMs) {
    if (!composerNotice) return;
    if (composerNoticeTimer) {
      clearTimeout(composerNoticeTimer);
      composerNoticeTimer = null;
    }
    composerNotice.textContent = msg;
    composerNotice.hidden = false;
    composerNoticeTimer = setTimeout(function () {
      composerNoticeTimer = null;
      composerNotice.hidden = true;
    }, typeof durationMs === "number" ? durationMs : 2500);
  }

  function pushPromptHistory(text) {
    var clean = String(text || "").trim();
    if (!clean) return;
    if (!promptHistory.length || promptHistory[promptHistory.length - 1] !== clean) {
      promptHistory.push(clean);
      if (promptHistory.length > MAX_PROMPT_HISTORY) {
        promptHistory = promptHistory.slice(-MAX_PROMPT_HISTORY);
      }
      try { localStorage.setItem(PROMPT_HISTORY_KEY, JSON.stringify(promptHistory)); } catch (e) {}
    }
    historyIdx = -1;
    historyDraft = "";
    browsingHistory = false;
  }

  function focusPromptInput(moveToEnd) {
    if (!disclaimerAccepted || !promptInput || promptInput.disabled) return;
    if (disclaimerModal && !disclaimerModal.hidden) return;
    if (aboutModal && !aboutModal.hidden) return;
    var active = document.activeElement;
    if (active && (active === quickSearchInput || active === browseFilterInput)) return;
    try {
      if (typeof window !== "undefined" && typeof window.getSelection === "function") {
        var sel = String(window.getSelection() || "").trim();
        if (sel) return;
      }
    } catch (e) {}
    try { promptInput.focus(); } catch (e) {}
    if (moveToEnd && typeof promptInput.setSelectionRange === "function") {
      try {
        var len = (promptInput.value || "").length;
        promptInput.setSelectionRange(len, len);
      } catch (e) {}
    }
  }

  function getItemCopyText(it) {
    if (!it) return "";
    if (it.stype === "table" && Array.isArray(it.headers) && Array.isArray(it.cells) && it.headers.length && it.cells.length) {
      var rows = [];
      for (var i = 0; i < it.cells.length; i++) {
        rows.push((it.headers[i] || ("列" + (i + 1))) + "：" + String(it.cells[i] || ""));
      }
      return rows.join("\n");
    }
    return it.text || it.title || "";
  }

  // 复制并给出 1.2s 轻量视觉反馈
  function doCopy(text, btn) {
    function done() {
      if (!btn) return;
      if (btn._copyTimer) clearTimeout(btn._copyTimer);
      if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
      btn.classList.add("copied");
      btn.innerHTML = ico("check") + "<span>已复制</span>";
      btn._copyTimer = setTimeout(function () {
        btn.classList.remove("copied");
        if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
      }, 1200);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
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

  // 提取用于原文高亮的关键词（纯文本安全匹配，不破坏 HTML）
  var STOP_WORDS = {
    "如何": 1, "怎么": 1, "什么": 1, "为什么": 1, "哪些": 1, "是否": 1, "可以": 1,
    "需要": 1, "进行": 1, "使用": 1, "以及": 1, "或者": 1, "如果": 1, "以下": 1,
    "关于": 1, "其中": 1, "分别": 1, "要求": 1, "根据": 1, "给出": 1, "说明": 1,
    "对比": 1, "区别": 1, "排查": 1, "问题": 1, "题目": 1, "背景": 1, "材料": 1
  };

  function extractHighlightTerms(query) {
    var raw = String(query || "").trim();
    if (!raw) return [];
    var seen = Object.create(null);
    var terms = [];

    // 1) 英文/数字/命令/参数标识
    var enMatches = raw.match(/[A-Za-z0-9_./:-]{2,}/g) || [];
    for (var i = 0; i < enMatches.length; i++) {
      var tok = enMatches[i].replace(/^[:./-]+|[:./-]+$/g, "");
      if (tok.length < 2 || /^\d+$/.test(tok)) continue;
      var low = tok.toLowerCase();
      if (!seen[low]) {
        seen[low] = 1;
        terms.push(tok);
      }
    }

    // 2) 中文词段（优先 2-4 字技术词）
    var cnRuns = raw.match(/[\u4e00-\u9fa5]{2,}/g) || [];
    for (var j = 0; j < cnRuns.length; j++) {
      var run = cnRuns[j];
      if (run.length <= 6 && !STOP_WORDS[run]) {
        if (!seen[run]) { seen[run] = 1; terms.push(run); }
      } else {
        for (var k = 0; k <= run.length - 2; k += 2) {
          var seg = run.slice(k, Math.min(k + 3, run.length));
          if (seg.length >= 2 && !STOP_WORDS[seg] && !seen[seg]) {
            seen[seg] = 1;
            terms.push(seg);
          }
        }
      }
    }

    terms.sort(function (a, b) { return b.length - a.length; });
    return terms.slice(0, 12);
  }

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function highlightText(rawText, terms) {
    var safe = esc(rawText);
    if (!terms || !terms.length || !safe) return safe;
    var pattern = terms.map(function (t) { return escapeRegex(esc(t)); }).join("|");
    if (!pattern) return safe;
    try {
      var re = new RegExp("(" + pattern + ")", "gi");
      return safe.replace(re, '<mark class="kw-hit">$1</mark>');
    } catch (e) {
      return safe;
    }
  }

  // 主题管理（三态：跟随系统 / 浅色 / 深色；非法值统一规范为跟随系统）
  var THEME_STORAGE_KEY = "lorebox_theme";
  var FONT_SIZE_STORAGE_KEY = "lorebox_font_size";
  var VIEW_MODE_STORAGE_KEY = "lorebox_view_mode";
  var ORIGINAL_DOC_TITLE = (typeof document !== "undefined" && document.title) ? document.title : "知匣 LoreBox RAG · 本地离线知识库工作台";
  var DOC_FAVICON_URI = "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
      '<rect x="3" y="2" width="26" height="28" rx="1" fill="#ffffff" stroke="#2b2b2b" stroke-width="2"/>' +
      '<rect x="3" y="2" width="16" height="28" fill="#2b2b2b"/>' +
      '<path d="M7 10l2.2 12h1.8l1.6-7.5L14.2 22H16l2.2-12h-1.8l-1.3 8.2L13.5 11h-1.8l-1.6 7.2L8.8 10H7z" fill="#ffffff"/>' +
      '<path d="M21 10h5M21 15h5M21 20h5M21 25h3" stroke="#666666" stroke-width="1.5"/>' +
    '</svg>'
  );
  var docMode = false;
  var docSealVisible = true;
  var docScoreVisible = true;
  var docCiteVisible = false;
  var docChromeRefs = null;
  var docFaviconLink = null;
  var themePref = "system";
  var sysThemeMql = null;
  try {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      sysThemeMql = window.matchMedia("(prefers-color-scheme: dark)");
    }
  } catch (e) {}

  function resolveEffectiveTheme(pref) {
    if (pref === "dark" || pref === "light") return pref;
    return (sysThemeMql && sysThemeMql.matches) ? "dark" : "light";
  }

  function applyTheme(pref, persist) {
    themePref = (pref === "dark" || pref === "light" || pref === "system") ? pref : "system";
    var next = resolveEffectiveTheme(themePref);
    document.documentElement.setAttribute("data-theme", next);
    if (document.documentElement.style) {
      document.documentElement.style.colorScheme = docMode ? "light" : next;
      document.documentElement.style.backgroundColor = "";
    }
    try {
      var meta = typeof document.querySelector === "function" ? document.querySelector('meta[name="color-scheme"]') : null;
      if (meta) meta.content = themePref === "system" ? "light dark" : themePref;
    } catch (e) {}
    for (var i = 0; i < themeOptBtns.length; i++) {
      var isAct = themeOptBtns[i].getAttribute("data-theme-set") === themePref;
      themeOptBtns[i].classList.toggle("active", isAct);
      themeOptBtns[i].setAttribute("aria-pressed", isAct ? "true" : "false");
    }
    if (persist !== false) {
      try {
        if (themePref === "system" && typeof localStorage.removeItem === "function") {
          localStorage.removeItem(THEME_STORAGE_KEY);
        } else {
          localStorage.setItem(THEME_STORAGE_KEY, themePref);
        }
      } catch (e) {}
    }
  }

  function applyFontSize(size, persist) {
    var nextFs = size === "normal" ? "normal" : "large";
    document.documentElement.setAttribute("data-font-size", nextFs);
    if (fontSizeBtn) {
      var isLarge = nextFs === "large";
      fontSizeBtn.classList.toggle("active", isLarge);
      fontSizeBtn.setAttribute("aria-pressed", isLarge ? "true" : "false");
      fontSizeBtn.textContent = isLarge ? "大字·开" : "大字";
    }
    if (persist !== false) {
      try { localStorage.setItem(FONT_SIZE_STORAGE_KEY, nextFs); } catch (e) {}
    }
    syncDocStats();
  }

  function ensureDocChrome() {
    if (docChromeRefs) return docChromeRefs;
    if (!appShell || typeof document.createElement !== "function") return null;
    var topEl = document.createElement("div");
    topEl.id = "docChromeTop";
    topEl.className = "doc-chrome-top";
    topEl.innerHTML =
      '<div class="doc-titlebar">' +
        '<div class="doc-titlebar-left">' +
          '<span class="doc-autosave">自动保存 <b>关</b></span>' +
          '<span class="doc-tb-ico" aria-hidden="true">' +
            '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M2.5 2.5h8.5l2.5 2.5v8.5h-11z"/><path d="M5 2.5v3.5h5.5V2.5M4.5 13.5V9h7v4.5"/></svg>' +
          '</span>' +
          '<span class="doc-tb-ico" aria-hidden="true">' +
            '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M5 6.5H10a3 3 0 0 1 0 6H7"/><path d="M7.5 4 5 6.5 7.5 9"/></svg>' +
          '</span>' +
          '<span class="doc-tb-ico" aria-hidden="true">' +
            '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M11 6.5H6a3 3 0 0 0 0 6h3"/><path d="M8.5 4 11 6.5 8.5 9"/></svg>' +
          '</span>' +
        '</div>' +
        '<div class="doc-titlebar-center"><span id="docTitleFilename">2026学年综合复习测试卷（A卷）.docx - Word</span></div>' +
        '<div class="doc-titlebar-right"><span class="doc-saved-state">已保存</span></div>' +
      '</div>' +
      '<div class="doc-menubar" role="menubar" aria-label="文档菜单">' +
        '<button type="button" class="doc-tab" role="menuitem" data-doc-act="clear" title="新建空白文档">文件</button>' +
        '<button type="button" class="doc-tab active" role="menuitem" data-doc-act="font" title="切换正文号数">开始</button>' +
        '<button type="button" class="doc-tab" role="menuitem" data-doc-act="focus" title="定位到答题处">插入</button>' +
        '<button type="button" class="doc-tab" role="menuitem" data-doc-act="score" title="显示或隐藏得分栏">设计</button>' +
        '<button type="button" class="doc-tab" role="menuitem" data-doc-act="seal" title="显示或隐藏装订密封线">布局</button>' +
        '<button type="button" class="doc-tab" role="menuitem" data-doc-act="cites" title="显示或隐藏参考标注">引用</button>' +
        '<button type="button" class="doc-tab" role="menuitem" data-doc-act="search-mode" title="切换原文校对模式">审阅</button>' +
        '<button type="button" class="doc-tab" role="menuitem" data-doc-act="exit" title="退出文档模式">视图</button>' +
      '</div>' +
      '<div class="doc-ribbon">' +
        '<div class="doc-rib-group">' +
          '<span class="doc-rib-box">宋体</span>' +
          '<button type="button" class="doc-rib-btn doc-rib-size" data-doc-act="font" id="docFontLabel" title="切换正文字号">小四</button>' +
        '</div>' +
        '<span class="doc-rib-sep" aria-hidden="true"></span>' +
        '<div class="doc-rib-group doc-rib-fmt" aria-hidden="true">' +
          '<span class="doc-rib-glyph"><b>B</b></span>' +
          '<span class="doc-rib-glyph"><i>I</i></span>' +
          '<span class="doc-rib-glyph"><u>U</u></span>' +
        '</div>' +
        '<span class="doc-rib-sep" aria-hidden="true"></span>' +
        '<div class="doc-rib-group doc-rib-align" aria-hidden="true">' +
          '<span class="doc-align-ico"><svg viewBox="0 0 14 12" width="12" height="10" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M1 2h12M1 5h8M1 8h12M1 11h9"/></svg></span>' +
          '<span class="doc-align-ico"><svg viewBox="0 0 14 12" width="12" height="10" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M1 2h12M3 5h8M1 8h12M2.5 11h9"/></svg></span>' +
          '<span class="doc-align-ico"><svg viewBox="0 0 14 12" width="12" height="10" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M1 2h12M1 5h12M1 8h12M1 11h12"/></svg></span>' +
        '</div>' +
        '<span class="doc-rib-sep" aria-hidden="true"></span>' +
        '<div class="doc-rib-group">' +
          '<button type="button" class="doc-rib-btn" data-doc-act="style" id="docStyleLabel" title="切换正文样式">样式：正文(完整)</button>' +
        '</div>' +
      '</div>' +
      '<div class="doc-ruler" aria-hidden="true">' +
        '<div class="doc-ruler-track">' +
          '<span>2</span><span>4</span><span>6</span><span>8</span><span>10</span><span>12</span><span>14</span><span>16</span><span>18</span><span>20</span><span>22</span><span>24</span><span>26</span><span>28</span><span>30</span><span>32</span><span>34</span><span>36</span>' +
        '</div>' +
      '</div>';

    var ws = workspaceEl || (typeof document.getElementById === "function" ? document.getElementById("workspace") : null);
    if (ws && typeof appShell.insertBefore === "function") {
      appShell.insertBefore(topEl, ws);
    } else if (typeof appShell.appendChild === "function") {
      appShell.appendChild(topEl);
    }

    var sealEl = null;
    var headerEl = null;
    var chatInner = (typeof document.querySelector === "function") ? document.querySelector(".chat-inner") : null;
    if (chatInner) {
      sealEl = document.createElement("div");
      sealEl.id = "docSealLine";
      sealEl.className = "doc-seal-line";
      sealEl.setAttribute("aria-hidden", "true");
      sealEl.innerHTML =
        '<span class="doc-seal-info">班级：________　姓名：________　学号：________</span>' +
        '<span class="doc-seal-warn">密　封　线　内　不　要　答　题</span>';

      headerEl = document.createElement("section");
      headerEl.id = "docPaperHeader";
      headerEl.className = "doc-paper-header";
      headerEl.innerHTML =
        '<div class="doc-paper-term">2025—2026 学年第二学期课程考核试卷（A 卷）</div>' +
        '<h1 id="docPaperTitle" class="doc-paper-title">综合复习测试卷</h1>' +
        '<div class="doc-paper-meta">考试形式：笔试　　考试时间：120 分钟　　总分：100 分</div>' +
        '<table class="doc-score-table" id="docScoreTable" aria-label="得分栏">' +
          '<thead><tr><th>题号</th><th>一</th><th>二</th><th>三</th><th>四</th><th>总分</th><th>核分人</th></tr></thead>' +
          '<tbody><tr><th>得分</th><td></td><td></td><td></td><td></td><td></td><td></td></tr></tbody>' +
        '</table>' +
        '<div class="doc-section-hd">一、综合应用与简答题（请根据题干要求在下方空白处作答）</div>';

      if (welcomeView && typeof chatInner.insertBefore === "function") {
        chatInner.insertBefore(sealEl, welcomeView);
        chatInner.insertBefore(headerEl, welcomeView);
      } else if (typeof chatInner.appendChild === "function") {
        chatInner.appendChild(sealEl);
        chatInner.appendChild(headerEl);
      }
    }

    var statusEl = document.createElement("footer");
    statusEl.id = "docStatusBar";
    statusEl.className = "doc-status-bar";
    statusEl.innerHTML =
      '<div class="doc-status-left">' +
        '<span id="docPageInfo">第 1 页，共 1 页</span>' +
        '<span id="docWordCount">0 个字</span>' +
        '<span>中文(中国)</span>' +
        '<button type="button" id="docStatusMode" class="doc-status-btn" title="切换校对状态或停止生成">校对: 标准</button>' +
      '</div>' +
      '<div class="doc-status-right">' +
        '<button type="button" id="docExitStatusBtn" class="doc-status-btn doc-status-active" title="退出文档模式">文档视图</button>' +
        '<span class="doc-zoom" aria-hidden="true">－ ──|── ＋　100%</span>' +
      '</div>';
    if (typeof appShell.appendChild === "function") {
      appShell.appendChild(statusEl);
    }

    docChromeRefs = {
      topEl: topEl,
      sealEl: sealEl,
      headerEl: headerEl,
      statusEl: statusEl,
      filenameEl: typeof document.getElementById === "function" ? document.getElementById("docTitleFilename") : null,
      paperTitleEl: typeof document.getElementById === "function" ? document.getElementById("docPaperTitle") : null,
      fontLabelEl: typeof document.getElementById === "function" ? document.getElementById("docFontLabel") : null,
      styleLabelEl: typeof document.getElementById === "function" ? document.getElementById("docStyleLabel") : null,
      pageInfoEl: typeof document.getElementById === "function" ? document.getElementById("docPageInfo") : null,
      wordCountEl: typeof document.getElementById === "function" ? document.getElementById("docWordCount") : null,
      statusModeBtn: typeof document.getElementById === "function" ? document.getElementById("docStatusMode") : null,
      exitStatusBtn: typeof document.getElementById === "function" ? document.getElementById("docExitStatusBtn") : null
    };

    if (typeof topEl.addEventListener === "function") {
      topEl.addEventListener("click", function (e) {
        var btn = e && e.target && typeof e.target.closest === "function" ? e.target.closest("[data-doc-act]") : null;
        if (!btn) return;
        handleDocMenuAction(btn.getAttribute("data-doc-act"));
      });
    }
    if (docChromeRefs.exitStatusBtn && typeof docChromeRefs.exitStatusBtn.addEventListener === "function") {
      docChromeRefs.exitStatusBtn.addEventListener("click", function () {
        applyDocMode(false, true);
      });
    }
    if (docChromeRefs.statusModeBtn && typeof docChromeRefs.statusModeBtn.addEventListener === "function") {
      docChromeRefs.statusModeBtn.addEventListener("click", function () {
        if (isGenerating) {
          cancelActiveRun("已停止生成");
        } else if (llmOnline) {
          manualSearchOnly = !manualSearchOnly;
          syncWorkModeUi();
          focusPromptInput(false);
        }
      });
    }

    syncDocModeMeta();
    syncDocStats();
    return docChromeRefs;
  }

  function handleDocMenuAction(act) {
    if (!act) return;
    if (act === "clear") {
      clearConversation();
    } else if (act === "font") {
      var curFs = document.documentElement.getAttribute("data-font-size") === "large" ? "large" : "normal";
      applyFontSize(curFs === "large" ? "normal" : "large", true);
    } else if (act === "focus") {
      focusPromptInput(true);
    } else if (act === "score") {
      docScoreVisible = !docScoreVisible;
      if (appShell && appShell.classList) appShell.classList.toggle("doc-hide-score", !docScoreVisible);
    } else if (act === "seal") {
      docSealVisible = !docSealVisible;
      if (appShell && appShell.classList) appShell.classList.toggle("doc-hide-seal", !docSealVisible);
    } else if (act === "cites") {
      docCiteVisible = !docCiteVisible;
      if (appShell && appShell.classList) appShell.classList.toggle("doc-show-cites", docCiteVisible);
    } else if (act === "search-mode") {
      if (llmOnline) {
        manualSearchOnly = !manualSearchOnly;
        syncWorkModeUi();
        focusPromptInput(false);
      }
    } else if (act === "style") {
      if (styleSelect) {
        var nextS = getNextAnswerStyle(getActiveAnswerStyle());
        styleSelect.value = nextS;
        try { localStorage.setItem(ANSWER_STYLE_STORAGE_KEY, nextS); } catch (e) {}
        syncDocStats();
      }
    } else if (act === "exit") {
      applyDocMode(false, true);
    }
  }

  function syncDocModeMeta() {
    var courseName = (currentManifest && typeof currentManifest.name === "string") ? currentManifest.name.trim() : "";
    var paperTitle = courseName ? ("《" + courseName + "》课程综合试卷") : "综合复习测试卷";
    var filename = courseName ? ("《" + courseName + "》期末综合测试卷（A卷）.docx - Word") : "2026学年综合复习测试卷（A卷）.docx - Word";
    if (docChromeRefs) {
      if (docChromeRefs.paperTitleEl) docChromeRefs.paperTitleEl.textContent = paperTitle;
      if (docChromeRefs.filenameEl) docChromeRefs.filenameEl.textContent = filename;
    }
    if (typeof document !== "undefined") {
      if (docMode) {
        document.title = filename;
        if (document.head && typeof document.createElement === "function" && !docFaviconLink) {
          var link = document.createElement("link");
          link.setAttribute("rel", "icon");
          link.setAttribute("type", "image/svg+xml");
          link.setAttribute("data-doc-favicon", "1");
          link.setAttribute("href", DOC_FAVICON_URI);
          document.head.appendChild(link);
          docFaviconLink = link;
        }
      } else {
        document.title = ORIGINAL_DOC_TITLE;
        if (docFaviconLink && docFaviconLink.parentNode && typeof docFaviconLink.parentNode.removeChild === "function") {
          docFaviconLink.parentNode.removeChild(docFaviconLink);
        }
        docFaviconLink = null;
      }
    }
  }

  function syncDocStats() {
    if (!docChromeRefs) return;
    var msgText = (messageList && messageList.textContent) ? String(messageList.textContent) : "";
    var inpText = (promptInput && promptInput.value) ? String(promptInput.value) : "";
    var chars = (msgText + inpText).replace(/\s+/g, "").length;
    var pages = Math.max(1, Math.ceil(chars / 900));
    if (docChromeRefs.wordCountEl) docChromeRefs.wordCountEl.textContent = chars + " 个字";
    if (docChromeRefs.pageInfoEl) docChromeRefs.pageInfoEl.textContent = "第 1 页，共 " + pages + " 页";
    if (docChromeRefs.fontLabelEl) {
      var isLarge = document.documentElement.getAttribute("data-font-size") === "large";
      docChromeRefs.fontLabelEl.textContent = isLarge ? "小四" : "五号";
    }
    if (docChromeRefs.styleLabelEl) {
      var sKey = getActiveAnswerStyle();
      var sShort = sKey === "exam" ? "要点" : (sKey === "brief" ? "极简" : "完整");
      docChromeRefs.styleLabelEl.textContent = "样式：正文(" + sShort + ")";
    }
    if (docChromeRefs.statusModeBtn) {
      if (isGenerating) {
        docChromeRefs.statusModeBtn.textContent = "正在校验文档… · 停止";
        docChromeRefs.statusModeBtn.setAttribute("data-busy", "1");
      } else {
        docChromeRefs.statusModeBtn.textContent = isSearchOnlyMode() ? "校对: 原文" : "校对: 标准";
        docChromeRefs.statusModeBtn.removeAttribute("data-busy");
      }
    }
  }

  function applyDocMode(enable, persist) {
    docMode = !!enable;
    if (docMode) ensureDocChrome();
    if (docMode) {
      document.documentElement.setAttribute("data-view", "doc");
      if (document.documentElement.style) {
        document.documentElement.style.colorScheme = "light";
        document.documentElement.style.backgroundColor = "";
      }
    } else {
      document.documentElement.removeAttribute("data-view");
      if (document.documentElement.style) {
        document.documentElement.style.colorScheme = resolveEffectiveTheme(themePref);
        document.documentElement.style.backgroundColor = "";
      }
    }
    if (docModeBtn) {
      docModeBtn.classList.toggle("active", docMode);
      docModeBtn.setAttribute("aria-pressed", docMode ? "true" : "false");
    }
    if (persist !== false) {
      try {
        if (docMode) {
          localStorage.setItem(VIEW_MODE_STORAGE_KEY, "doc");
        } else if (typeof localStorage.removeItem === "function") {
          localStorage.removeItem(VIEW_MODE_STORAGE_KEY);
        } else {
          localStorage.setItem(VIEW_MODE_STORAGE_KEY, "");
        }
      } catch (e) {}
    }
    if (typeof closeAllCustomSelects === "function") closeAllCustomSelects(false);
    syncDocModeMeta();
    syncWorkModeUi();
    syncDocStats();
    if (docMode) focusPromptInput(false);
  }

  (function initThemeAndFont() {
    var saved = "system";
    try { saved = localStorage.getItem(THEME_STORAGE_KEY) || "system"; } catch (e) {}
    applyTheme(saved, false);
    var savedFs = "large";
    try { savedFs = localStorage.getItem(FONT_SIZE_STORAGE_KEY) || "large"; } catch (e) {}
    applyFontSize(savedFs, false);
    var savedView = "";
    try { savedView = localStorage.getItem(VIEW_MODE_STORAGE_KEY) || ""; } catch (e) {}
    if (savedView === "doc") applyDocMode(true, false);
  })();

  if (sysThemeMql) {
    var onSysThemeChange = function () {
      if (themePref === "system") applyTheme("system", false);
    };
    if (typeof sysThemeMql.addEventListener === "function") {
      sysThemeMql.addEventListener("change", onSysThemeChange);
    } else if (typeof sysThemeMql.addListener === "function") {
      sysThemeMql.addListener(onSysThemeChange);
    }
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("storage", function (e) {
      if (!e) return;
      if (e.key === THEME_STORAGE_KEY) {
        applyTheme(e.newValue || "system", false);
      } else if (e.key === FONT_SIZE_STORAGE_KEY) {
        applyFontSize(e.newValue || "normal", false);
      } else if (e.key === VIEW_MODE_STORAGE_KEY) {
        applyDocMode(e.newValue === "doc", false);
      }
    });
  }

  for (var ti = 0; ti < themeOptBtns.length; ti++) {
    themeOptBtns[ti].addEventListener("click", function () {
      applyTheme(this.getAttribute("data-theme-set"), true);
    });
  }

  if (docModeBtn) {
    docModeBtn.addEventListener("click", function () {
      applyDocMode(!docMode, true);
    });
  }

  if (fontSizeBtn) {
    fontSizeBtn.addEventListener("click", function () {
      var cur = document.documentElement.getAttribute("data-font-size") === "large" ? "large" : "normal";
      applyFontSize(cur === "large" ? "normal" : "large", true);
    });
  }

  // 同步「问模型 / 只搜原文」界面状态
  function syncWorkModeUi() {
    var searchOnly = isSearchOnlyMode();
    var locked = !disclaimerAccepted;
    workModeQaBtn.disabled = locked || !llmOnline;
    workModeSearchBtn.disabled = locked;
    workModeQaBtn.classList.toggle("active", !searchOnly);
    workModeSearchBtn.classList.toggle("active", searchOnly);

    modeSelect.disabled = locked || searchOnly;
    if (styleSelect) styleSelect.disabled = locked || searchOnly;
    retrievalModeBtn.disabled = locked;
    clearChatBtn.disabled = locked;
    promptInput.disabled = locked;
    sendBtn.disabled = locked || isGenerating || isMountingPack;
    quickSearchInput.disabled = locked || isMountingPack;
    browseFilterInput.disabled = locked;

    var sendIcoUse = sendBtn.querySelector("use");
    if (searchOnly) {
      sendBtnText.textContent = "搜原文";
      if (sendIcoUse) sendIcoUse.setAttribute("href", "#ico-search");
      promptInput.placeholder = docMode ? "在此输入检索关键词…" : "输入关键词直接检索原文…";
      modeBanner.hidden = false;
      if (!llmOnline) {
        if (!lexicalEngine) {
          modeBannerText.textContent = llmLoading
            ? "本地模型加载中且未挂载知识库，暂不可提问或检索；可先在顶部选择知识库。"
            : "本地模型未连接且未挂载知识库：请先在顶部选择知识库「只搜原文」，或启动本地模型服务。";
        } else {
          modeBannerText.textContent = llmLoading
            ? "本地模型加载中，暂时只能搜原文。输入关键词直接看原文。"
            : "本地模型没连上，提问不可用。检索照常工作，输入关键词直接看原文。";
        }
        modeBannerAction.hidden = true;
      } else {
        modeBannerText.textContent = "不调用模型，输入关键词直接看原文。";
        modeBannerAction.hidden = false;
      }
    } else {
      sendBtnText.textContent = "发送";
      if (sendIcoUse) sendIcoUse.setAttribute("href", "#ico-send");
      promptInput.placeholder = docMode ? "在此输入试题或作答内容…" : "输入问题、报错日志或关键词…";
      modeBanner.hidden = true;
    }
    syncDocStats();
  }

  workModeQaBtn.addEventListener("click", function () {
    if (!llmOnline) return;
    manualSearchOnly = false;
    syncWorkModeUi();
    focusPromptInput(false);
  });

  workModeSearchBtn.addEventListener("click", function () {
    manualSearchOnly = true;
    syncWorkModeUi();
    focusPromptInput(false);
  });

  modeBannerAction.addEventListener("click", function () {
    if (!llmOnline) return;
    manualSearchOnly = false;
    syncWorkModeUi();
    focusPromptInput(false);
  });

  // 右侧证据栏展开/收起
  function setDrawerOpen(open) {
    sideDrawer.classList.toggle("collapsed", !open);
    if (drawerToggleBtn) {
      drawerToggleBtn.hidden = !!open;
      drawerToggleBtn.classList.toggle("active", open);
      drawerToggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
    }
  }

  drawerToggleBtn.addEventListener("click", function () {
    setDrawerOpen(sideDrawer.classList.contains("collapsed"));
  });

  if (drawerCloseBtn) {
    drawerCloseBtn.addEventListener("click", function () {
      setDrawerOpen(false);
    });
  }

  var tabBtns = document.querySelectorAll(".drawer-tab");
  function switchDrawerTab(tabName) {
    for (var i = 0; i < tabBtns.length; i++) {
      var act = tabBtns[i].getAttribute("data-tab") === tabName;
      tabBtns[i].classList.toggle("active", act);
      tabBtns[i].setAttribute("aria-selected", act ? "true" : "false");
    }
    document.getElementById("tabEvidence").classList.toggle("active", tabName === "evidence");
    document.getElementById("tabBrowse").classList.toggle("active", tabName === "browse");
    setDrawerOpen(true);
  }

  for (var t = 0; t < tabBtns.length; t++) {
    tabBtns[t].addEventListener("click", function () {
      switchDrawerTab(this.getAttribute("data-tab"));
    });
  }

  // 使用声明确认弹窗（含版本校验与焦点锁定）
  function readAcceptedDisclaimerVersion() {
    try {
      return localStorage.getItem(DISCLAIMER_STORAGE_KEY) || "";
    } catch (_) {
      return "";
    }
  }

  function saveAcceptedDisclaimerVersion() {
    try {
      localStorage.setItem(DISCLAIMER_STORAGE_KEY, DISCLAIMER_VERSION);
    } catch (_) {}
  }

  function getDisclaimerFocusables() {
    if (!disclaimerModal) return [];
    var nodes = disclaimerModal.querySelectorAll("button, input, a[href], [tabindex]:not([tabindex='-1'])");
    var list = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.disabled || el.hidden || el.offsetParent === null) continue;
      list.push(el);
    }
    return list;
  }

  function setBackgroundInert(inert) {
    if (!appShell) return;
    if (inert) {
      appShell.setAttribute("inert", "");
      appShell.setAttribute("aria-hidden", "true");
    } else {
      appShell.removeAttribute("inert");
      appShell.removeAttribute("aria-hidden");
    }
  }

  function openDisclaimerModal(mandatory) {
    disclaimerMandatory = !!mandatory;
    if (disclaimerMandatory) {
      disclaimerCloseBtn.hidden = true;
      disclaimerGateFooter.hidden = false;
      disclaimerCheckbox.checked = false;
      disclaimerConfirmBtn.disabled = true;
    } else {
      disclaimerCloseBtn.hidden = false;
      disclaimerGateFooter.hidden = true;
    }
    disclaimerModal.hidden = false;
    setBackgroundInert(true);
    var target = disclaimerMandatory ? disclaimerCheckbox : disclaimerCloseBtn;
    target.focus();
    requestAnimationFrame(function () {
      if (!disclaimerModal.hidden && !disclaimerModal.contains(document.activeElement)) {
        target.focus();
      }
    });
  }

  function closeDisclaimerModal() {
    if (disclaimerMandatory) return;
    disclaimerModal.hidden = true;
    setBackgroundInert(false);
    if (disclaimerBtn) disclaimerBtn.focus();
    else if (aboutBtn) aboutBtn.focus();
  }

  function openAboutModal() {
    if (!aboutModal) return;
    aboutModal.hidden = false;
    setBackgroundInert(true);
    if (aboutCloseBtn) aboutCloseBtn.focus();
  }

  function closeAboutModal() {
    if (!aboutModal || aboutModal.hidden) return;
    aboutModal.hidden = true;
    setBackgroundInert(false);
    if (aboutBtn) aboutBtn.focus();
  }

  if (aboutBtn) aboutBtn.addEventListener("click", openAboutModal);
  if (aboutCloseBtn) aboutCloseBtn.addEventListener("click", closeAboutModal);
  if (aboutModal) {
    aboutModal.addEventListener("click", function (e) {
      if (e.target === aboutModal) closeAboutModal();
    });
  }

  disclaimerCheckbox.addEventListener("change", function () {
    disclaimerConfirmBtn.disabled = !disclaimerCheckbox.checked;
  });

  disclaimerConfirmBtn.addEventListener("click", function () {
    if (!disclaimerCheckbox.checked) return;
    saveAcceptedDisclaimerVersion();
    disclaimerAccepted = true;
    disclaimerMandatory = false;
    disclaimerModal.hidden = true;
    setBackgroundInert(false);
    syncWorkModeUi();
    focusPromptInput(false);
  });

  disclaimerCloseBtn.addEventListener("click", function () {
    closeDisclaimerModal();
  });

  disclaimerModal.addEventListener("click", function (e) {
    if (e.target === disclaimerModal) {
      if (disclaimerMandatory) {
        var focusables = getDisclaimerFocusables();
        if (focusables.length) focusables[0].focus();
      } else {
        closeDisclaimerModal();
      }
    }
  });

  if (disclaimerBtn) {
    disclaimerBtn.addEventListener("click", function () {
      if (!disclaimerAccepted) {
        openDisclaimerModal(true);
      } else {
        openDisclaimerModal(false);
      }
    });
  }

  // 弹窗焦点查询
  function getModalFocusables(modalEl) {
    if (!modalEl) return [];
    var nodes = modalEl.querySelectorAll("button, input, a[href], [tabindex]:not([tabindex='-1'])");
    var list = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.disabled || el.hidden || el.offsetParent === null) continue;
      list.push(el);
    }
    return list;
  }

  // 工具栏开关
  retrievalModeBtn.addEventListener("click", function () {
    neuralMode = !neuralMode;
    syncRetrievalStatusUi();
  });

  function clearConversation() {
    cancelActiveRun("");
    cancelQuickSearch(false);
    latestEvidence = [];
    latestHighlightTerms = [];
    selectedEvidenceIdx = -1;
    messageList.innerHTML = "";
    welcomeView.hidden = false;
    optionBar.classList.remove("show");
    optionBar.innerHTML = "";
    renderEvidencePanel([], "", [], null);
    updateScrollBottomBtn();
    syncDocStats();
    focusPromptInput(false);
  }

  clearChatBtn.addEventListener("click", clearConversation);

  stopBtn.addEventListener("click", function () {
    cancelActiveRun("已停止生成");
  });

  // 模型健康检查
  async function refreshLlmHealth() {
    var st = await solver.checkHealth();
    llmOnline = !!st.ok;
    llmLoading = !!st.loading;
    if (st.ok) {
      setStatusItem(llmStatus, "ready", st.model || "本地模型就绪");
      if (llmStatus) {
        llmStatus.title = "本地 llama-server 推理服务（上下文 " + (st.contextWindow || 4096) + "）";
      }
    } else if (st.loading) {
      setStatusItem(llmStatus, "loading", "模型加载中");
      setTimeout(refreshLlmHealth, 2000);
    } else {
      setStatusItem(llmStatus, "error", "未连接模型");
    }
    syncWorkModeUi();
  }

  function validateRegistry(raw) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.packs)) {
      throw new Error("知识库索引格式无效（缺少 packs 数组）");
    }
    var seen = Object.create(null);
    var packs = [];
    for (var i = 0; i < raw.packs.length; i++) {
      var p = raw.packs[i];
      if (!p || typeof p !== "object") continue;
      var pid = (typeof p.id === "string" || typeof p.id === "number") ? String(p.id).trim() : "";
      if (!pid || seen[pid]) continue;
      seen[pid] = 1;
      packs.push({
        id: pid,
        name: (typeof p.name === "string" && p.name.trim()) ? p.name.trim() : pid,
        subtitle: typeof p.subtitle === "string" ? p.subtitle : "",
        icon: typeof p.icon === "string" ? p.icon : "",
        mode: typeof p.mode === "string" ? p.mode : "qa",
        path: (typeof p.path === "string" && p.path.trim()) ? p.path.trim() : pid,
        modules: (typeof p.modules === "number" && isFinite(p.modules)) ? p.modules : 0,
        items: (typeof p.items === "number" && isFinite(p.items)) ? p.items : 0
      });
    }
    var defPack = typeof raw.defaultPack === "string" ? raw.defaultPack : "";
    return {
      schemaVersion: raw.schemaVersion || 2,
      defaultPack: defPack,
      packs: packs
    };
  }

  function populatePackSelect(packs) {
    packSelect.innerHTML = "";
    for (var i = 0; i < packs.length; i++) {
      var p = packs[i];
      var opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      packSelect.appendChild(opt);
    }
    var pureOpt = document.createElement("option");
    pureOpt.value = "";
    pureOpt.textContent = "无知识库 · 纯模型对话";
    packSelect.appendChild(pureOpt);
  }

  async function loadVectorsForCurrentPack(expectedMountSeq) {
    if (expectedMountSeq !== mountSeq || !currentPackId || !currentManifest) return "";
    var files = (currentManifest.files && typeof currentManifest.files === "object") ? currentManifest.files : {};
    if (!files.embeddings) {
      await neural.clearVectors();
      if (expectedMountSeq !== mountSeq) return "";
      packVectorDegraded = true;
      syncRetrievalStatusUi();
      return "当前知识库不含语义向量，已使用纯词法检索。";
    }
    if (!neural.isModelReady()) {
      await neural.clearVectors();
      if (expectedMountSeq !== mountSeq) return "";
      if (typeof neural.isInitializing === "function" && neural.isInitializing()) {
        syncRetrievalStatusUi();
        return "";
      }
      packVectorDegraded = true;
      syncRetrievalStatusUi();
      return "语义引擎暂不可用，已使用纯词法检索。";
    }
    var packMeta = (registry && registry.packs || []).find(function (x) { return x.id === currentPackId; });
    var packFolder = (packMeta && packMeta.path) ? packMeta.path : currentPackId;
    var degradedNote = "";
    try {
      var embCfg = currentManifest.embedding || {};
      var vecUrl = "../knowledges/" + encodeURIComponent(packFolder) + "/" + files.embeddings;
      var vecRes = await neural.loadPackVectors(currentPackId, vecUrl, embCfg.dim || 512, embCfg.queryPrefix);
      if (expectedMountSeq !== mountSeq) return "";
      if (!vecRes || vecRes.stale) return "";
      if (vecRes.docCount !== currentItems.length) {
        await neural.clearVectors();
        if (expectedMountSeq !== mountSeq) return "";
        packVectorDegraded = true;
        degradedNote = "语义向量行数与条目不一致，已自动降级为纯词法检索。";
      } else {
        packVectorDegraded = false;
      }
    } catch (vecErr) {
      if (expectedMountSeq !== mountSeq) return "";
      await neural.clearVectors();
      if (expectedMountSeq !== mountSeq) return "";
      packVectorDegraded = true;
      degradedNote = "向量文件缺失或加载失败，已自动降级为纯词法检索（检索功能照常可用）。";
      if (typeof console !== "undefined" && console.warn) {
        console.warn("[LoreBox] 向量加载失败，降级纯词法:", vecErr);
      }
    }
    syncRetrievalStatusUi();
    return degradedNote;
  }

  // 加载知识库注册表（区分「索引加载失败」与「用户选择纯对话」，失败绝不覆盖已保存选择）
  async function loadPackRegistry(opts) {
    opts = opts || {};
    var myRegSeq = ++registryLoadSeq;
    var startMountSeq = mountSeq;
    var loadedReg = null;
    var loadErr = null;

    try {
      var resp = await fetch("./knowledges_index.local.json", { cache: "no-store" });
      if (!resp.ok) {
        resp = await fetch("./knowledges_index.json", { cache: "no-store" });
      }
      if (!resp.ok) throw new Error("index.json " + resp.status);
      loadedReg = validateRegistry(await resp.json());
    } catch (e) {
      try {
        var fbResp = await fetch("./knowledges_index.json", { cache: "no-store" });
        if (!fbResp.ok) throw new Error("index.json " + fbResp.status);
        loadedReg = validateRegistry(await fbResp.json());
      } catch (e2) {
        loadErr = e2 || e;
      }
    }

    if (myRegSeq !== registryLoadSeq) return;

    if (!loadedReg) {
      // 索引拉取或校验失败：绝不抹除 localStorage 中的已保存选择，也绝不静默切换为纯对话
      var errMsg = humanizeError(loadErr);
      if (hasMountedOnce) {
        renderEvidencePanel([], "刷新知识库列表失败：" + errMsg + "（已保留当前知识库）", [], null);
        setDrawerOpen(true);
        return;
      }
      if (!registry) registry = { defaultPack: "", packs: [] };
      populatePackSelect(registry.packs || []);
      packSelect.value = "";
      packStats.textContent = "索引加载失败";
      kbCountBadge.textContent = "0";
      renderWelcome();
      renderBrowseControls();
      renderKbInfoCard(null);
      renderEvidencePanel([], "知识库索引加载失败：" + errMsg + "（已保留上次选择，请确认本地服务正常后点击刷新）", [], null);
      setDrawerOpen(true);
      return;
    }

    registry = loadedReg;
    var packs = registry.packs;
    populatePackSelect(packs);

    // 刷新请求飞行期间用户主动切过包：保留用户的最新选择，绝不覆盖
    if (mountSeq !== startMountSeq) {
      var desiredActive = pendingPackId !== null ? pendingPackId : currentPackId;
      if (desiredActive === "" || packs.some(function (x) { return x.id === desiredActive; })) {
        packSelect.value = desiredActive;
      }
      return;
    }

    var savedPack = null;
    try { savedPack = localStorage.getItem("lorebox_active_pack"); } catch (e) {}

    var initialId = "";
    if (hasMountedOnce && (currentPackId === "" || packs.some(function (x) { return x.id === currentPackId; }))) {
      initialId = currentPackId;
    } else if (savedPack !== null && (savedPack === "" || packs.some(function (x) { return x.id === savedPack; }))) {
      initialId = savedPack;
    } else {
      initialId = (registry.defaultPack && packs.some(function (x) { return x.id === registry.defaultPack; }))
        ? registry.defaultPack
        : (packs[0] ? packs[0].id : "");
    }

    packSelect.value = initialId;
    await mountPack(initialId, { persist: opts.persist !== false });
  }

  // 热切换知识库（带竞态防护、挂载期间锁定发送/直搜、失败不持久化、向量缺失自动降级纯词法）
  async function mountPack(packId, opts) {
    opts = opts || {};
    var shouldPersist = opts.persist !== false;
    cancelActiveRun("已切换知识库，停止当前生成");
    cancelQuickSearch(true);
    var myMount = ++mountSeq;
    var targetId = packId || "";

    pendingPackId = targetId;
    isMountingPack = true;
    syncWorkModeUi();

    try {
      if (!targetId) {
        currentPackId = "";
        hasMountedOnce = true;
        packVectorDegraded = false;
        if (shouldPersist) {
          try { localStorage.setItem("lorebox_active_pack", ""); } catch (e) {}
        }
        currentManifest = null;
        currentProfile = null;
        currentAnchors = null;
        currentModules = [];
        currentItems = [];
        itemById = Object.create(null);
        lexicalEngine = null;
        packStats.textContent = "纯对话";
        kbCountBadge.textContent = "0";
        await neural.clearVectors();
        if (myMount !== mountSeq) return;
        renderWelcome();
        renderBrowseControls();
        renderKbInfoCard(null);
        renderEvidencePanel([], "", [], null);
        syncDocModeMeta();
        syncRetrievalStatusUi();
        syncWorkModeUi();
        return;
      }

      var prevPackId = currentPackId;
      var prevStatsText = packStats.textContent;
      packStats.textContent = "加载中…";
      var packMeta = (registry && registry.packs || []).find(function (x) { return x.id === targetId; });
      var packFolder = (packMeta && packMeta.path) ? packMeta.path : targetId;
      var base = "./knowledges/" + encodeURIComponent(packFolder);
      try {
        var manifest = await fetch(base + "/manifest.json", { cache: "no-store" }).then(function (r) {
          if (!r.ok) throw new Error("manifest " + r.status);
          return r.json();
        });
        if (myMount !== mountSeq) return;
        if (!manifest || typeof manifest !== "object") throw new Error("manifest 格式无效");

        var files = (manifest.files && typeof manifest.files === "object") ? manifest.files : {};
        var kbPromise = fetch(base + "/" + (files.kb || "kb.json"), { cache: "no-store" }).then(function (r) {
          if (!r.ok) throw new Error("kb.json " + r.status);
          return r.json();
        });
        var profilePromise = files.profile
          ? fetch(base + "/" + files.profile, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
          : Promise.resolve(null);
        var anchorsPromise = files.anchors
          ? fetch(base + "/" + files.anchors, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
          : Promise.resolve(null);

        var loaded = await Promise.all([kbPromise, profilePromise, anchorsPromise]);
        if (myMount !== mountSeq) return;

        var kbData = loaded[0];
        if (!kbData || !Array.isArray(kbData.items)) throw new Error("kb.json 缺少 items 数组");

        // 核心数据校验通过后才切换当前包并持久化选择
        currentPackId = targetId;
        hasMountedOnce = true;
        if (shouldPersist) {
          try { localStorage.setItem("lorebox_active_pack", currentPackId); } catch (e) {}
        }
        currentManifest = manifest;
        currentProfile = loaded[1];
        currentAnchors = loaded[2];
        currentModules = Array.isArray(kbData.modules) ? kbData.modules : [];
        currentItems = [];
        itemById = Object.create(null);
        for (var i = 0; i < kbData.items.length; i++) {
          var rawItem = kbData.items[i];
          if (!rawItem || typeof rawItem !== "object") continue;
          var normItem = (rawItem.id === undefined || rawItem.id === null)
            ? Object.assign({}, rawItem, { id: "item-" + i })
            : rawItem;
          currentItems.push(normItem);
          itemById[normItem.id] = normItem;
        }

        lexicalEngine = createLexicalEngine(currentItems, currentAnchors);
        packVectorDegraded = false;
        var degradedNote = await loadVectorsForCurrentPack(myMount);
        if (myMount !== mountSeq) return;

        packStats.textContent = currentModules.length + " 模块 · " + currentItems.length + " 条";
        kbCountBadge.textContent = String(currentItems.length);
        renderWelcome();
        renderBrowseControls();
        renderKbInfoCard(currentManifest);
        renderEvidencePanel([], degradedNote, [], null);
        syncDocModeMeta();
        syncRetrievalStatusUi();
        syncWorkModeUi();
        focusPromptInput(false);
      } catch (err) {
        if (myMount !== mountSeq) return;
        // 失败时不覆盖 localStorage，将下拉框回滚到上一个有效知识库
        packSelect.value = prevPackId;
        packStats.textContent = prevPackId ? prevStatsText : "加载失败";
        renderEvidencePanel([], "知识库加载失败：" + humanizeError(err), [], null);
        setDrawerOpen(true);
      }
    } finally {
      if (myMount === mountSeq) {
        isMountingPack = false;
        pendingPackId = null;
        syncWorkModeUi();
      }
    }
  }

  packSelect.addEventListener("change", function () {
    mountPack(this.value, { persist: true });
  });

  refreshPacksBtn.addEventListener("click", async function () {
    refreshPacksBtn.disabled = true;
    try {
      await loadPackRegistry({ isRefresh: true });
    } finally {
      refreshPacksBtn.disabled = false;
    }
  });

  function renderKbInfoCard(manifest) {
    if (!kbInfoCard) return;
    if (!manifest || !currentPackId) {
      kbInfoCard.hidden = true;
      kbInfoCard.innerHTML = "";
      return;
    }
    var parts = [];
    var name = (typeof manifest.name === "string" && manifest.name.trim()) ? manifest.name.trim() : "";
    var statBits = [];
    if (manifest.stats && typeof manifest.stats === "object") {
      if (typeof manifest.stats.modules === "number" && isFinite(manifest.stats.modules)) {
        statBits.push(manifest.stats.modules + " 模块");
      }
      if (typeof manifest.stats.items === "number" && isFinite(manifest.stats.items)) {
        statBits.push(manifest.stats.items + " 条");
      }
    }
    if (name || statBits.length) {
      parts.push(
        '<div class="kb-info-head">' +
          (name ? ('<span class="kb-info-name">' + esc(name) + '</span>') : '<span></span>') +
          (statBits.length ? ('<span class="kb-info-stats">' + esc(statBits.join(" · ")) + '</span>') : "") +
        '</div>'
      );
    }
    var desc = "";
    if (typeof manifest.subtitle === "string" && manifest.subtitle.trim()) {
      desc = manifest.subtitle.trim();
    } else if (typeof manifest.description === "string" && manifest.description.trim()) {
      desc = manifest.description.trim();
    }
    if (desc) {
      parts.push('<div class="kb-info-desc">' + esc(desc) + '</div>');
    }
    var scopeLabels = [];
    if (Array.isArray(manifest.categories)) {
      for (var ci = 0; ci < manifest.categories.length; ci++) {
        var cat = manifest.categories[ci];
        if (!cat || typeof cat !== "object" || cat.id === "all") continue;
        if (typeof cat.label === "string" && cat.label.trim()) {
          scopeLabels.push(cat.label.trim());
        }
      }
    }
    if (!scopeLabels.length && Array.isArray(manifest.modules)) {
      for (var mi = 0; mi < manifest.modules.length; mi++) {
        var mod = manifest.modules[mi];
        var mName = typeof mod === "string" ? mod.trim() : (mod && typeof mod.name === "string" ? mod.name.trim() : "");
        if (mName) scopeLabels.push(mName);
      }
    }
    if (scopeLabels.length) {
      var shownScope = scopeLabels.slice(0, 6).join("、");
      if (scopeLabels.length > 6) shownScope += " 等 " + scopeLabels.length + " 类";
      parts.push('<div class="kb-info-scope"><span>覆盖：</span>' + esc(shownScope) + '</div>');
    }
    if (!parts.length) {
      kbInfoCard.hidden = true;
      kbInfoCard.innerHTML = "";
      return;
    }
    kbInfoCard.innerHTML = parts.join("");
    kbInfoCard.hidden = false;
  }

  function renderWelcome() {
    if (!currentManifest) {
      welcomeTitle.textContent = "知匣 LoreBox";
      welcomeDesc.textContent = "当前未挂载知识库，可直接与本地模型对话；也可以在顶部随时切换挂载本地知识库。";
      renderSuggestions([
        "帮我写一个 Linux 巡检脚本，检查磁盘、内存和指定端口占用",
        "对比 Docker Volume 和 Bind Mount 的差异与适用场景",
        "设计一个 SQLite 离线笔记应用的表结构",
        "解释 HTTPS 双向认证（mTLS）的握手流程"
      ]);
      return;
    }
    welcomeTitle.textContent = currentManifest.name;
    welcomeDesc.textContent = currentManifest.subtitle || "提问后先即时命中原文，再由本地模型结合原文作答；离线或嫌慢时可随时切换为「只搜原文」。";
    var sug = (currentProfile && currentProfile.suggestedPrompts) || [];
    renderSuggestions(sug);
  }

  function renderSuggestions(list) {
    suggestedGrid.innerHTML = "";
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "suggest-card";
      btn.textContent = list[i];
      btn.addEventListener("click", (function (q) {
        return function () {
          promptInput.value = q;
          autoResize();
          sendMessage();
        };
      })(list[i]));
      suggestedGrid.appendChild(btn);
    }
  }

  // 渲染原文内容（支持关键词高亮、代码块一键复制、长文一键展开/收起）
  function renderItemBodyHtml(it, terms, maxLen) {
    var limit = maxLen || 680;
    if (it.stype === "table" && it.headers && it.headers.length && it.cells && it.cells.length) {
      var rows = [];
      for (var j = 0; j < it.cells.length; j++) {
        rows.push(
          '<div class="ev-kv"><b>' + esc(it.headers[j] || ("列" + (j + 1))) + '：</b>' +
          highlightText(it.cells[j], terms) + '</div>'
        );
      }
      return rows.join("");
    }
    if (it.stype === "code") {
      var label = it.title || it.sec || "命令 / 配置";
      return (
        '<div class="ev-code-wrap">' +
          '<div class="md-code-bar">' +
            '<span class="md-code-lang-label">' + esc(label) + '</span>' +
            '<button type="button" class="code-copy-btn" data-copy-id="' + esc(it.id) + '">' + ico("copy") + '<span>复制</span></button>' +
          '</div>' +
          '<pre><code>' + highlightText(it.text || "", terms) + '</code></pre>' +
        '</div>'
      );
    }
    var txt = it.text || it.title || "";
    if (txt.length > limit) {
      var clipped = txt.slice(0, limit) + "…";
      return (
        '<span class="ev-text-short">' + highlightText(clipped, terms) + '</span>' +
        '<span class="ev-text-full" hidden>' + highlightText(txt, terms) + '</span>' +
        '<button type="button" class="ev-expand-btn" data-expanded="0" data-total-len="' + txt.length + '">展开全文（' + txt.length + ' 字）</button>'
      );
    }
    return highlightText(txt, terms);
  }

  function toggleExpandTextBtn(btn) {
    var container = btn.parentElement;
    if (!container) return;
    var shortEl = container.querySelector(".ev-text-short");
    var fullEl = container.querySelector(".ev-text-full");
    if (!shortEl || !fullEl) return;
    var isExpanded = btn.getAttribute("data-expanded") === "1";
    if (isExpanded) {
      shortEl.hidden = false;
      fullEl.hidden = true;
      btn.setAttribute("data-expanded", "0");
      btn.textContent = "展开全文（" + (btn.getAttribute("data-total-len") || "") + " 字）";
    } else {
      shortEl.hidden = true;
      fullEl.hidden = false;
      btn.setAttribute("data-expanded", "1");
      btn.textContent = "收起";
    }
  }

  function getItemPreviewLine(it) {
    if (!it) return "";
    if (it.stype === "table" && Array.isArray(it.headers) && Array.isArray(it.cells) && it.cells.length) {
      var firstParts = [];
      for (var j = 0; j < Math.min(2, it.cells.length); j++) {
        firstParts.push((it.headers[j] ? it.headers[j] + "：" : "") + String(it.cells[j] || "").trim());
      }
      return firstParts.join(" · ").replace(/\s+/g, " ").slice(0, 72);
    }
    var raw = String(it.text || it.title || "").replace(/\s+/g, " ").trim();
    return raw.length > 72 ? raw.slice(0, 72) + "…" : raw;
  }

  function updateEvFoldToggleLabel() {
    if (!evMetaBar || !evMetaBar.querySelector) return;
    var btn = evMetaBar.querySelector(".ev-fold-all-btn");
    if (!btn) return;
    var cards = evList.querySelectorAll(".ev-card");
    var anyCollapsed = false;
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].classList.contains("ev-collapsed")) { anyCollapsed = true; break; }
    }
    btn.textContent = anyCollapsed ? "全部展开" : "全部折叠";
  }

  function setAllEvidenceCollapsed(collapsed) {
    evidenceUserToggled = true;
    evidenceDefaultCollapsed = !!collapsed;
    var cards = evList.querySelectorAll(".ev-card");
    for (var i = 0; i < cards.length; i++) {
      cards[i].classList.toggle("ev-collapsed", !!collapsed);
    }
    updateEvFoldToggleLabel();
  }

  // 渲染右侧证据栏（统一维护 activeEvidenceOwner 与快照所属知识库 ID；支持最相关标注、细匹配条、折叠）
  function renderEvidencePanel(evidenceList, metaText, terms, owner, opts) {
    opts = opts || {};
    latestEvidence = evidenceList || [];
    latestHighlightTerms = terms || [];
    latestEvidencePackId = currentPackId;
    activeEvidenceOwner = (owner !== undefined) ? owner : null;
    selectedEvidenceIdx = latestEvidence.length ? 0 : -1;
    evidenceDefaultCollapsed = !!opts.collapsed;
    evidenceUserToggled = false;
    evCountBadge.textContent = String(latestEvidence.length);

    if (!latestEvidence.length) {
      evMetaBar.hidden = true;
      evMetaBar.textContent = "";
      evList.innerHTML = '<div class="empty-hint">' +
        (metaText ? esc(metaText) : '提问或输入关键词后，命中的原文会显示在这里。') +
        '</div>';
      return;
    }

    var metaInner = metaText ? ('<span class="drawer-meta-text">' + esc(metaText) + '</span>') : '<span class="drawer-meta-text"></span>';
    evMetaBar.hidden = false;
    evMetaBar.innerHTML = metaInner +
      '<button type="button" class="text-btn ev-fold-all-btn">' + (evidenceDefaultCollapsed ? "全部展开" : "全部折叠") + '</button>';

    // 仅给最高分的一条标注「最相关」
    var topIdx = 0;
    var bestSem = -1;
    for (var s = 0; s < latestEvidence.length; s++) {
      var sp = Number(latestEvidence[s].semPct || 0);
      if (sp > bestSem) {
        bestSem = sp;
        topIdx = s;
      }
    }

    var html = [];
    for (var i = 0; i < latestEvidence.length; i++) {
      var ev = latestEvidence[i];
      var it = ev.item || ev;
      var num = ev.evidenceId || (i + 1);
      var modShort = (it.mod || "").split("：")[0];
      var titleText = (it.title || it.sec || modShort || ("证据 " + num)).trim();
      var subLoc = (modShort && titleText !== modShort)
        ? (modShort + (it.sec && it.sec !== titleText ? (" · " + it.sec.slice(0, 22)) : ""))
        : (it.sec && it.sec !== titleText ? it.sec.slice(0, 28) : "");
      var semPctVal = Number(ev.semPct || 0);
      var topBadge = (i === topIdx && latestEvidence.length > 1)
        ? '<span class="ev-top-badge">最相关</span>'
        : "";
      var relBar = semPctVal > 0
        ? ('<div class="ev-rel-bar" title="匹配度 ' + Math.round(semPctVal) + '%"><span style="width:' + Math.max(8, Math.min(100, Math.round(semPctVal))) + '%"></span></div>')
        : "";
      var previewLine = getItemPreviewLine(it);
      var collapsedCls = evidenceDefaultCollapsed ? " ev-collapsed" : "";
      html.push(
        '<article class="ev-card' + (i === 0 ? " selected" : "") + collapsedCls + '" id="ev-card-' + num + '" data-ev-idx="' + i + '" data-item-id="' + esc(it.id) + '">' +
          '<div class="ev-card-head">' +
            '<span class="ev-num">' + num + '</span>' +
            '<div class="ev-head-main">' +
              '<div class="ev-title-row">' +
                '<span class="ev-title" title="' + esc(titleText) + '">' + esc(titleText) + '</span>' +
                topBadge +
              '</div>' +
              (subLoc ? ('<div class="ev-sub-loc" title="' + esc(subLoc) + '">' + esc(subLoc) + '</div>') : "") +
            '</div>' +
          '</div>' +
          relBar +
          '<div class="ev-preview-line">' + highlightText(previewLine, latestHighlightTerms) + '</div>' +
          '<div class="ev-body">' + renderItemBodyHtml(it, latestHighlightTerms, 680) + '</div>' +
          '<div class="ev-card-foot">' +
            '<button type="button" class="inline-btn" data-copy-id="' + esc(it.id) + '">' + ico("copy") + '<span>复制原文</span></button>' +
            '<button type="button" class="inline-btn" data-jump-mod="' + esc(it.modId) + '" data-jump-id="' + esc(it.id) + '">' + ico("book") + '<span>所在模块</span></button>' +
          '</div>' +
        '</article>'
      );
    }
    evList.innerHTML = html.join("");
  }

  if (evMetaBar && evMetaBar.addEventListener) {
    evMetaBar.addEventListener("click", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest(".ev-fold-all-btn") : null;
      if (!btn) return;
      var shouldExpand = btn.textContent === "全部展开";
      setAllEvidenceCollapsed(!shouldExpand);
    });
  }

  function selectEvidenceByIndex(idx, shouldFlash) {
    if (!latestEvidence.length) return;
    var clamped = Math.max(0, Math.min(idx, latestEvidence.length - 1));
    selectedEvidenceIdx = clamped;
    var cards = evList.querySelectorAll(".ev-card");
    for (var i = 0; i < cards.length; i++) {
      cards[i].classList.toggle("selected", i === clamped);
    }
    var card = cards[clamped];
    if (!card) return;
    if (shouldFlash && card.classList.contains("ev-collapsed")) {
      card.classList.remove("ev-collapsed");
      updateEvFoldToggleLabel();
    }
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    if (shouldFlash) {
      card.classList.remove("flash");
      void card.offsetWidth;
      card.classList.add("flash");
      setTimeout(function () { card.classList.remove("flash"); }, 1400);
    }
  }

  function clearCiteHoverHighlights() {
    var hov = evList.querySelectorAll(".ev-card.cite-hover");
    for (var i = 0; i < hov.length; i++) hov[i].classList.remove("cite-hover");
  }

  function highlightCiteEvidence(evNum, ownerTurn) {
    clearCiteHoverHighlights();
    if (!evNum || isNaN(evNum)) return;
    var snap = ownerTurn && ownerTurn._evidenceSnapshot;
    if (!snap || snap.packId !== currentPackId) return;
    if (activeEvidenceOwner !== ownerTurn) return;
    var card = document.getElementById("ev-card-" + evNum);
    if (!card) return;
    card.classList.add("cite-hover");
    if (typeof card.scrollIntoView === "function" && !sideDrawer.classList.contains("collapsed")) {
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  function locateEvidenceCard(evNum) {
    switchDrawerTab("evidence");
    var idx = -1;
    for (var i = 0; i < latestEvidence.length; i++) {
      var n = latestEvidence[i].evidenceId || (i + 1);
      if (n === evNum) { idx = i; break; }
    }
    if (idx !== -1) {
      selectEvidenceByIndex(idx, true);
    } else {
      var card = document.getElementById("ev-card-" + evNum);
      if (card) {
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        card.classList.add("flash");
        setTimeout(function () { card.classList.remove("flash"); }, 1400);
      }
    }
  }

  // 右侧证据栏事件委托
  evList.addEventListener("click", function (e) {
    var expBtn = e.target.closest(".ev-expand-btn");
    if (expBtn) {
      toggleExpandTextBtn(expBtn);
      return;
    }
    var codeCp = e.target.closest(".ev-code-wrap .code-copy-btn");
    if (codeCp) {
      var cWrap = codeCp.closest(".ev-code-wrap");
      var cEl = cWrap && cWrap.querySelector("pre code");
      if (cEl) doCopy(cEl.textContent || "", codeCp);
      return;
    }
    var cp = e.target.closest("[data-copy-id]");
    if (cp) {
      var cpId = cp.getAttribute("data-copy-id");
      var cpCard = cp.closest(".ev-card");
      var it = null;
      if (cpCard) {
        var cpIdx = parseInt(cpCard.getAttribute("data-ev-idx"), 10);
        if (!isNaN(cpIdx) && latestEvidence[cpIdx]) {
          it = latestEvidence[cpIdx].item || latestEvidence[cpIdx];
        }
      }
      if (!it && latestEvidencePackId === currentPackId) {
        it = itemById[cpId];
      }
      if (it) doCopy(getItemCopyText(it), cp);
      return;
    }
    var jp = e.target.closest("[data-jump-mod]");
    if (jp) {
      if (latestEvidencePackId === currentPackId) {
        jumpToModuleItem(jp.getAttribute("data-jump-mod"), jp.getAttribute("data-jump-id"));
      }
      return;
    }
    var card = e.target.closest(".ev-card");
    if (card) {
      var idx = parseInt(card.getAttribute("data-ev-idx"), 10);
      if (card.classList.contains("ev-collapsed")) {
        card.classList.remove("ev-collapsed");
        evidenceUserToggled = true;
        updateEvFoldToggleLabel();
      } else if (evList.querySelectorAll(".ev-card").length > 0 && evidenceDefaultCollapsed) {
        card.classList.add("ev-collapsed");
        evidenceUserToggled = true;
        updateEvFoldToggleLabel();
      }
      if (!isNaN(idx)) selectEvidenceByIndex(idx, false);
    }
  });

  // 目录浏览面板
  function renderBrowseControls() {
    clearTimeout(browseFilterTimer);
    catPills.innerHTML = "";
    moduleSelect.innerHTML = "";
    browseFilterInput.value = "";
    activeCat = "all";

    if (!currentManifest || !currentModules.length) {
      browseMetaBar.textContent = "未挂载知识库";
      browseList.innerHTML = '<div class="empty-hint">请先在顶部选择一个知识库。</div>';
      return;
    }

    var cats = currentManifest.categories || [{ id: "all", label: "全部" }];
    for (var i = 0; i < cats.length; i++) {
      var c = cats[i];
      var b = document.createElement("button");
      b.type = "button";
      b.className = "cat-pill" + (c.id === "all" ? " active" : "");
      b.textContent = c.label;
      b.setAttribute("data-cat", c.id);
      b.addEventListener("click", function () {
        activeCat = this.getAttribute("data-cat");
        var allPills = catPills.querySelectorAll(".cat-pill");
        for (var k = 0; k < allPills.length; k++) allPills[k].classList.toggle("active", allPills[k] === this);
        rebuildModuleSelect();
        renderBrowseItems();
      });
      catPills.appendChild(b);
    }
    rebuildModuleSelect();
    renderBrowseItems();
  }

  function rebuildModuleSelect() {
    moduleSelect.innerHTML = "";
    var filtered = currentModules.filter(function (m) { return activeCat === "all" || m.cat === activeCat; });
    for (var i = 0; i < filtered.length; i++) {
      var m = filtered[i];
      var opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.code + " · " + m.name + " (" + m.itemCount + ")";
      moduleSelect.appendChild(opt);
    }
  }

  function renderBrowseItems(highlightItemId) {
    var modId = moduleSelect.value;
    var kw = (browseFilterInput.value || "").trim().toLowerCase();
    var terms = kw ? extractHighlightTerms(kw) : [];
    var matched = currentItems.filter(function (it) {
      if (modId && it.modId !== modId) return false;
      if (kw) {
        var hay = it._allLower || (
          String(it.mod || "") + " " +
          String(it.title || "") + " " +
          String(it.text || "") + " " +
          String(it.sec || "") + " " +
          (Array.isArray(it.headers) ? it.headers.join(" ") : "") + " " +
          (Array.isArray(it.cells) ? it.cells.join(" ") : "")
        ).toLowerCase();
        if (hay.indexOf(kw) === -1) return false;
      }
      return true;
    });
    var limit = 80;
    var shown = matched.slice(0, limit);
    browseMetaBar.textContent = "共 " + matched.length + " 条" + (matched.length > limit ? ("（展示前 " + limit + " 条，可输入关键词过滤）") : "");

    if (!shown.length) {
      browseList.innerHTML = '<div class="empty-hint">无匹配条目</div>';
      return;
    }
    var html = [];
    for (var i = 0; i < shown.length; i++) {
      var it = shown[i];
      html.push(
        '<article class="ev-card" id="br-' + esc(it.id) + '">' +
          '<div class="ev-card-head">' +
            '<span class="ev-loc">' + esc(it.sec || it.title || it.stype) + '</span>' +
            '<span class="ev-score">' + esc(it.stype) + '</span>' +
          '</div>' +
          '<div class="ev-body">' + renderItemBodyHtml(it, terms, 680) + '</div>' +
          '<div class="ev-card-foot">' +
            '<button type="button" class="inline-btn" data-copy-id="' + esc(it.id) + '">' + ico("copy") + '<span>复制</span></button>' +
          '</div>' +
        '</article>'
      );
    }
    browseList.innerHTML = html.join("");

    if (highlightItemId) {
      var el = document.getElementById("br-" + highlightItemId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("flash");
        setTimeout(function () { el.classList.remove("flash"); }, 1400);
      }
    }
  }

  function jumpToModuleItem(modId, itemId) {
    clearTimeout(browseFilterTimer);
    switchDrawerTab("browse");
    activeCat = "all";
    var allPills = catPills.querySelectorAll(".cat-pill");
    for (var k = 0; k < allPills.length; k++) allPills[k].classList.toggle("active", allPills[k].getAttribute("data-cat") === "all");
    rebuildModuleSelect();
    moduleSelect.value = modId;
    browseFilterInput.value = "";
    renderBrowseItems(itemId);
  }

  moduleSelect.addEventListener("change", function () { renderBrowseItems(); });
  browseFilterInput.addEventListener("input", function () {
    clearTimeout(browseFilterTimer);
    browseFilterTimer = setTimeout(function () { renderBrowseItems(); }, 150);
  });
  browseList.addEventListener("click", function (e) {
    var expBtn = e.target.closest(".ev-expand-btn");
    if (expBtn) {
      toggleExpandTextBtn(expBtn);
      return;
    }
    var codeCp = e.target.closest(".ev-code-wrap .code-copy-btn");
    if (codeCp) {
      var cWrap = codeCp.closest(".ev-code-wrap");
      var cEl = cWrap && cWrap.querySelector("pre code");
      if (cEl) doCopy(cEl.textContent || "", codeCp);
      return;
    }
    var cp = e.target.closest("[data-copy-id]");
    if (cp) {
      var it = itemById[cp.getAttribute("data-copy-id")];
      if (it) doCopy(getItemCopyText(it), cp);
    }
  });

  // 右侧直搜原文（不触发 LLM，支持新输入与切包自动取消旧检索）
  async function runQuickSearch(q) {
    if (!disclaimerAccepted || isMountingPack) return;
    if (quickSearchAbort) {
      try { quickSearchAbort.abort(); } catch (e) {}
      quickSearchAbort = null;
    }
    var myMount = mountSeq;
    var myPack = currentPackId;
    var myQSeq = ++quickSearchSeq;
    var trimmed = (q || "").trim();
    if (!lexicalEngine || !trimmed) return;
    var terms = extractHighlightTerms(trimmed);
    var lex = lexicalEngine.search(trimmed, { maxResults: 15 });
    var list = lex.results.map(function (r, idx) {
      return { evidenceId: idx + 1, from: "词法", score: r.score, item: r.item };
    });
    if (myMount !== mountSeq || myPack !== currentPackId || myQSeq !== quickSearchSeq) return;
    var quickDegradeLabel = (neuralMode && (packVectorDegraded || !neural.isReady())) ? "（语义检索已降级）" : "";
    renderEvidencePanel(list, "原文直搜 · 词法检索" + quickDegradeLabel + " · 命中 " + list.length + " 条", terms, null);
    setDrawerOpen(true);

    if (neuralMode && neural.isReady()) {
      var qCtrl = new AbortController();
      quickSearchAbort = qCtrl;
      try {
        var cos = await neural.encodeQueryAndScore(trimmed, { signal: qCtrl.signal });
        if (myMount !== mountSeq || myPack !== currentPackId || myQSeq !== quickSearchSeq) return;
        if (qCtrl.signal.aborted || !cos || quickSearchInput.value.trim() !== trimmed) return;
        var lexAll = lexicalEngine.search(trimmed, { maxResults: currentItems.length });
        var fused = lexicalEngine.fuseWithNeural(trimmed, lexAll, cos, { maxResults: 15 });
        var fList = fused.results.map(function (r, idx) {
          return { evidenceId: idx + 1, from: "混合", score: r.score, semPct: r.semPct, item: r.item };
        });
        renderEvidencePanel(fList, "原文直搜 · 混合语义检索 · 命中 " + fList.length + " 条", terms, null);
      } catch (nErr) {
        if ((nErr && nErr.name === "AbortError") || qCtrl.signal.aborted) return;
        if (myMount !== mountSeq || myPack !== currentPackId || myQSeq !== quickSearchSeq) return;
        if (quickSearchInput.value.trim() !== trimmed) return;
        renderEvidencePanel(list, "原文直搜 · 词法检索（语义重排暂不可用）· 命中 " + list.length + " 条", terms, null);
      } finally {
        if (quickSearchAbort === qCtrl) quickSearchAbort = null;
      }
    }
  }

  quickSearchInput.addEventListener("input", function () {
    clearTimeout(quickSearchTimer);
    var val = this.value;
    quickSearchTimer = setTimeout(function () { runQuickSearch(val); }, 180);
  });

  // 检测选项条，提供单查选项快捷按钮
  function updateOptionChips(raw) {
    if (!lexicalEngine) {
      optionBar.classList.remove("show");
      optionBar.innerHTML = "";
      return;
    }
    var parsed = lexicalEngine.parseQuestionOptions(raw);
    if (!parsed || parsed.options.length < 2) {
      optionBar.classList.remove("show");
      optionBar.innerHTML = "";
      return;
    }
    var parts = ['<span class="opt-bar-label">已识别选项（可点单查原文）：</span>'];
    for (var i = 0; i < parsed.options.length; i++) {
      var op = parsed.options[i];
      parts.push('<button type="button" class="opt-chip" data-opt-q="' + esc(op.text) + '">' + esc(op.key + ". " + op.text.slice(0, 24)) + '</button>');
    }
    optionBar.innerHTML = parts.join("");
    optionBar.classList.add("show");
  }

  optionBar.addEventListener("click", function (e) {
    var b = e.target.closest("[data-opt-q]");
    if (!b) return;
    var oq = b.getAttribute("data-opt-q");
    quickSearchInput.value = oq;
    switchDrawerTab("evidence");
    runQuickSearch(oq);
  });

  // 渲染主区「命中原文」前置区（问模型时压缩为一行摘要，只搜原文时展示完整原文列表）
  function renderInlineHits(hitsEl, evidenceList, terms, limit, metaDesc, compact) {
    if (!evidenceList || !evidenceList.length) {
      hitsEl.hidden = true;
      hitsEl.innerHTML = "";
      return;
    }
    hitsEl.hidden = false;
    if (compact) {
      var summaryDesc = metaDesc || ("已命中 " + evidenceList.length + " 条原文");
      hitsEl.innerHTML =
        '<div class="hits-inline-summary">' +
          '<span class="hits-inline-text">' + esc(summaryDesc) + '</span>' +
          '<button type="button" class="text-btn act-open-drawer">查看原文 ›</button>' +
        '</div>';
      return;
    }
    var showCount = Math.min(limit || 3, evidenceList.length);
    var cards = [];
    for (var i = 0; i < showCount; i++) {
      var ev = evidenceList[i];
      var it = ev.item || ev;
      var num = ev.evidenceId || (i + 1);
      var modShort = (it.mod || "").split("：")[0];
      var secShort = it.sec || it.title || "";
      var loc = modShort + (secShort ? (" · " + secShort.slice(0, 32)) : "");
      cards.push(
        '<div class="hit-card">' +
          '<div class="hit-card-head">' +
            '<div class="hit-meta">' +
              '<span class="hit-badge">' + num + '</span>' +
              '<span class="hit-loc" title="' + esc(loc) + '">' + esc(loc) + '</span>' +
            '</div>' +
            '<div class="hit-actions">' +
              '<button type="button" class="inline-btn" data-copy-id="' + esc(it.id) + '">' + ico("copy") + '<span>复制</span></button>' +
              '<button type="button" class="inline-btn" data-ev-num="' + num + '">定位</button>' +
            '</div>' +
          '</div>' +
          '<div class="hit-body">' + renderItemBodyHtml(it, terms, 320) + '</div>' +
        '</div>'
      );
    }

    var moreBtn = evidenceList.length > showCount
      ? ('<button type="button" class="text-btn act-open-drawer">在证据栏查看全部 ' + evidenceList.length + ' 条</button>')
      : ('<button type="button" class="text-btn act-open-drawer">在证据栏展开</button>');

    hitsEl.innerHTML =
      '<div class="section-bar">' +
        '<div class="section-label">' +
          ico("file") +
          '<span>命中原文</span>' +
          '<span class="section-sub">' + esc(metaDesc || ("共 " + evidenceList.length + " 条")) + '</span>' +
        '</div>' +
        moreBtn +
      '</div>' +
      '<div class="hit-preview-list">' + cards.join("") + '</div>';
  }

  // 对 renderMarkdownSafe 输出的 DOM 进行前端增强：代码块一键复制栏 + 上标角标 + 流式光标
  function enhanceRenderedBody(bodyEl, isStreaming) {
    var wraps = bodyEl.querySelectorAll(".md-code-wrap");
    for (var i = 0; i < wraps.length; i++) {
      var w = wraps[i];
      var langEl = w.querySelector(".md-code-lang");
      var lang = langEl ? langEl.textContent.trim() : "code";
      var bar = document.createElement("div");
      bar.className = "md-code-bar";
      bar.innerHTML =
        '<span class="md-code-lang-label">' + esc(lang || "code") + '</span>' +
        '<button type="button" class="code-copy-btn act-copy-code">' + ico("copy") + '<span>复制</span></button>';
      w.insertBefore(bar, w.firstChild);
    }

    // 把 [证据k] 按钮文字精简为紧凑角标数字
    var cites = bodyEl.querySelectorAll(".ai-cite");
    for (var c = 0; c < cites.length; c++) {
      var num = cites[c].getAttribute("data-ev-num");
      if (num) {
        cites[c].textContent = num;
        cites[c].title = "定位到第 " + num + " 条命中原文";
      }
    }

    if (isStreaming) {
      var cur = document.createElement("span");
      cur.className = "stream-cursor";
      cur.setAttribute("aria-hidden", "true");
      var lastEl = bodyEl.lastElementChild;
      if (lastEl && (lastEl.tagName === "P" || lastEl.tagName === "LI")) {
        lastEl.appendChild(cur);
      } else {
        bodyEl.appendChild(cur);
      }
    }
  }

  // 在主区直接执行「只搜原文」模式
  async function runDirectSearchTurn(raw, mySeq) {
    var turnEl = document.createElement("article");
    turnEl.className = "turn-block";
    turnEl._packId = currentPackId;
    var turnPackId = currentPackId;
    turnEl.innerHTML =
      '<h2 class="turn-question">' + esc(raw) + '</h2>' +
      '<section class="turn-hits"></section>';
    messageList.appendChild(turnEl);
    chatScroll.scrollTop = chatScroll.scrollHeight;

    var hitsEl = turnEl.querySelector(".turn-hits");
    turnEl.addEventListener("click", handleTurnClick);

    if (!lexicalEngine) {
      hitsEl.innerHTML = '<div class="error-tip">当前未挂载知识库，请先在顶部选择一个知识库后再检索原文。</div>';
      turnEl._evidenceSnapshot = { packId: turnPackId, evidence: [], meta: "当前未挂载知识库", terms: [] };
      renderEvidencePanel([], "当前未挂载知识库", [], turnEl);
      return;
    }

    var terms = extractHighlightTerms(raw);
    var lex = lexicalEngine.search(raw, { maxResults: 15 });
    var list = lex.results.map(function (r, idx) {
      return { evidenceId: idx + 1, from: "词法", score: r.score, item: r.item };
    });

    if (!list.length) {
      hitsEl.innerHTML = '<div class="thinking-tip">未在当前知识库中命中相关原文，可尝试换个关键词。</div>';
      turnEl._evidenceSnapshot = { packId: turnPackId, evidence: [], meta: "未命中相关原文", terms: terms };
      renderEvidencePanel([], "未命中相关原文", terms, turnEl);
      return;
    }

    var directModeDesc = getRetrievalModeDesc(false, false);
    var baseMeta = "只搜原文 · " + directModeDesc + " · 命中 " + list.length + " 条";
    turnEl._evidenceSnapshot = { packId: turnPackId, evidence: list, meta: baseMeta, terms: terms };
    renderInlineHits(hitsEl, list, terms, 6, baseMeta);
    renderEvidencePanel(list, baseMeta, terms, turnEl);
    setDrawerOpen(true);

    if (neuralMode && neural.isReady()) {
      var searchCtrl = new AbortController();
      activeRunAbort = searchCtrl;
      isGenerating = true;
      stopBtn.hidden = false;
      sendBtn.disabled = true;
      syncDocStats();
      activeTurnCleanup = function (statusLabel) {
        var metaText = statusLabel ? ("只搜原文（" + statusLabel + "）· 命中 " + list.length + " 条") : baseMeta;
        turnEl._evidenceSnapshot = { packId: turnPackId, evidence: list, meta: metaText, terms: terms };
        renderInlineHits(hitsEl, list, terms, 6, metaText);
        if (currentPackId === turnPackId) {
          renderEvidencePanel(list, metaText, terms, turnEl);
        }
      };
      try {
        var cos = await neural.encodeQueryAndScore(raw, { signal: searchCtrl.signal });
        if (mySeq !== activeRunSeq || searchCtrl.signal.aborted || !cos || currentPackId !== turnPackId) return;
        var lexAll = lexicalEngine.search(raw, { maxResults: currentItems.length });
        var fused = lexicalEngine.fuseWithNeural(raw, lexAll, cos, { maxResults: 15 });
        var fList = fused.results.map(function (r, idx) {
          return { evidenceId: idx + 1, from: "混合", score: r.score, semPct: r.semPct, item: r.item };
        });
        var fMeta = "只搜原文 · " + getRetrievalModeDesc(true, false) + " · 命中 " + fList.length + " 条";
        turnEl._evidenceSnapshot = { packId: turnPackId, evidence: fList, meta: fMeta, terms: terms };
        renderInlineHits(hitsEl, fList, terms, 6, fMeta);
        renderEvidencePanel(fList, fMeta, terms, turnEl);
      } catch (nErr) {
        if (mySeq !== activeRunSeq || currentPackId !== turnPackId) return;
        var isAborted = (nErr && nErr.name === "AbortError") || searchCtrl.signal.aborted;
        var fbMeta = isAborted
          ? ("只搜原文（已取消语义重排）· 命中 " + list.length + " 条")
          : ("只搜原文 · " + getRetrievalModeDesc(false, true) + " · 命中 " + list.length + " 条");
        turnEl._evidenceSnapshot = { packId: turnPackId, evidence: list, meta: fbMeta, terms: terms };
        renderInlineHits(hitsEl, list, terms, 6, fbMeta);
        renderEvidencePanel(list, fbMeta, terms, turnEl);
      } finally {
        if (mySeq === activeRunSeq) {
          activeRunAbort = null;
          activeTurnCleanup = null;
          isGenerating = false;
          stopBtn.hidden = true;
          sendBtn.disabled = !disclaimerAccepted || isMountingPack;
          syncDocStats();
        }
      }
    }
  }

  function renderKeyAnswerCard(keyAns) {
    if (!keyAns) return "";
    if (keyAns.kind === "choice") {
      return (
        '<div class="key-answer-card ka-choice">' +
          '<span class="ka-letter">' + esc(keyAns.letter) + '</span>' +
          (keyAns.optionText ? ('<span class="ka-option-text">' + esc(keyAns.optionText) + '</span>') : "") +
        '</div>'
      );
    }
    if (keyAns.kind === "multi") {
      var optRows = [];
      if (Array.isArray(keyAns.options)) {
        for (var i = 0; i < keyAns.options.length; i++) {
          var op = keyAns.options[i];
          if (op && op.text) {
            optRows.push('<div class="ka-multi-item"><b>' + esc(op.key) + '</b><span>' + esc(op.text) + '</span></div>');
          }
        }
      }
      return (
        '<div class="key-answer-card ka-multi">' +
          '<div class="ka-choice-row">' +
            '<span class="ka-letter ka-letter-multi">' + esc(keyAns.letters) + '</span>' +
            '<span class="ka-kind-tag">多选</span>' +
          '</div>' +
          (optRows.length ? ('<div class="ka-multi-list">' + optRows.join("") + '</div>') : "") +
        '</div>'
      );
    }
    if (keyAns.kind === "tf") {
      return (
        '<div class="key-answer-card ka-tf ' + (keyAns.isCorrect ? "is-ok" : "is-err") + '">' +
          '<div class="ka-tf-row">' +
            '<span class="ka-tf-verdict">' + (keyAns.isCorrect ? "√ 正确" : "× 错误") + '</span>' +
          '</div>' +
          (!keyAns.isCorrect && keyAns.correction
            ? ('<div class="ka-tf-correction">正确说法：' + esc(keyAns.correction) + '</div>')
            : "") +
        '</div>'
      );
    }
    if (keyAns.kind === "blank" && Array.isArray(keyAns.blanks)) {
      var bRows = [];
      for (var bi = 0; bi < keyAns.blanks.length; bi++) {
        bRows.push(
          '<div class="ka-blank-row">' +
            '<span class="ka-blank-idx">' + (bi + 1) + '</span>' +
            '<span class="ka-blank-val">' + esc(keyAns.blanks[bi]) + '</span>' +
          '</div>'
        );
      }
      return '<div class="key-answer-card ka-blank"><div class="ka-blank-list">' + bRows.join("") + '</div></div>';
    }
    return "";
  }

  function renderAnswerHtml(mdText, maxEvNum, streaming, turnState) {
    var keyAns = null;
    if (turnState && typeof solver.extractKeyAnswer === "function" &&
        (turnState.qType === "choice" || turnState.qType === "tf" || turnState.qType === "blank")) {
      keyAns = solver.extractKeyAnswer(mdText, turnState.qType, turnState.raw, turnState.parsedOptions);
    }
    var bodyMd = keyAns ? keyAns.strippedMd : mdText;
    var bodyHtml = bodyMd ? solver.renderMarkdownSafe(bodyMd, { maxEvidenceNum: maxEvNum }) : "";
    var tmp = document.createElement("div");
    tmp.innerHTML = bodyHtml;
    enhanceRenderedBody(tmp, streaming);
    return (keyAns ? renderKeyAnswerCard(keyAns) : "") + tmp.innerHTML;
  }

  function upsertTurnVersion(turnState, style, text, meta) {
    if (!turnState) return;
    var label = ANSWER_STYLE_LABELS[style] || "完整版";
    var foundIdx = -1;
    for (var i = 0; i < turnState.versions.length; i++) {
      if (turnState.versions[i].style === style) { foundIdx = i; break; }
    }
    if (foundIdx !== -1) {
      turnState.versions[foundIdx] = { style: style, label: label, text: text, meta: meta };
      turnState.activeVerIdx = foundIdx;
    } else {
      turnState.versions.push({ style: style, label: label, text: text, meta: meta });
      turnState.activeVerIdx = turnState.versions.length - 1;
    }
  }

  function syncTurnVersionUi(turnEl) {
    if (!turnEl || !turnEl._turnState) return;
    var state = turnEl._turnState;
    var verBar = turnEl.querySelector ? turnEl.querySelector(".version-bar") : null;
    if (!verBar) return;
    if (!state.versions || state.versions.length < 2) {
      verBar.hidden = true;
      verBar.innerHTML = "";
      return;
    }
    var tabsHtml = [];
    for (var i = 0; i < state.versions.length; i++) {
      var v = state.versions[i];
      var isAct = !state.compareMode && i === state.activeVerIdx;
      tabsHtml.push(
        '<button type="button" class="version-tab' + (isAct ? " active" : "") + '" data-ver-idx="' + i + '">' +
          esc(v.label) +
        '</button>'
      );
    }
    verBar.innerHTML =
      '<div class="version-tabs" role="tablist" aria-label="答案版本">' + tabsHtml.join("") + '</div>' +
      '<button type="button" class="text-btn act-compare">' + (state.compareMode ? "单版视图" : "并排对比") + '</button>';
    verBar.hidden = false;
  }

  function renderTurnVersionsBody(turnEl, bodyEl, metaEl) {
    var state = turnEl && turnEl._turnState;
    if (!state || !state.versions.length) return;
    if (state.compareMode && state.versions.length >= 2) {
      var pair = state.versions.slice(-2);
      var cols = [];
      for (var i = 0; i < pair.length; i++) {
        var pv = pair[i];
        cols.push(
          '<div class="compare-col">' +
            '<div class="compare-col-head">' +
              '<span class="compare-col-title">' + esc(pv.label) + '</span>' +
              '<button type="button" class="inline-btn act-copy-ver" data-ver-style="' + esc(pv.style) + '">' + ico("copy") + '<span>复制</span></button>' +
            '</div>' +
            '<div class="compare-col-body answer-body">' +
              renderAnswerHtml(pv.text, state.maxEvNum, false, state) +
            '</div>' +
          '</div>'
        );
      }
      bodyEl.innerHTML = '<div class="answer-compare-grid">' + cols.join("") + '</div>';
      if (metaEl) metaEl.textContent = "已并排对比：" + pair[0].label + " / " + pair[1].label;
      return;
    }
    var cur = state.versions[state.activeVerIdx] || state.versions[state.versions.length - 1];
    bodyEl.innerHTML = renderAnswerHtml(cur.text, state.maxEvNum, false, state);
    if (metaEl && cur.meta) metaEl.textContent = cur.meta;
  }

  async function rewriteTurn(turnEl) {
    if (!turnEl || !turnEl._turnState || !disclaimerAccepted || isMountingPack) return;
    if (isGenerating) {
      showComposerNotice("正在生成回答，请等待完成后再点击「换个写法」");
      return;
    }
    var state = turnEl._turnState;
    if (!llmOnline) {
      showComposerNotice("本地模型未连接，暂时无法换个写法");
      return;
    }
    var curVer = state.versions[state.activeVerIdx];
    var curStyle = curVer ? curVer.style : state.initialStyle || "full";
    var nextStyle = getNextAnswerStyle(curStyle);
    var nextLabel = ANSWER_STYLE_LABELS[nextStyle] || "完整版";
    var metaEl = turnEl.querySelector(".answer-meta");
    var bodyEl = turnEl.querySelector(".answer-body");
    var slowTipEl = turnEl.querySelector(".slow-tip");
    if (!bodyEl || !metaEl) return;

    var mySeq = ++activeRunSeq;
    var runCtrl = new AbortController();
    activeRunAbort = runCtrl;
    activeTurnMetaEl = metaEl;
    activeTurnBodyEl = bodyEl;
    isGenerating = true;
    stopBtn.hidden = false;
    sendBtn.disabled = true;
    state.compareMode = false;
    syncDocStats();

    var rewriteHint = "本次为「" + nextLabel + "」改写：请基于相同的参考证据换一种清晰准确的组织方式作答，不要遗漏关键术语、命令或数值。";
    var outText = "";

    activeTurnCleanup = function (statusLabel) {
      if (outText) {
        upsertTurnVersion(state, nextStyle, outText, statusLabel || ("已完成改写（" + nextLabel + "）"));
        syncTurnVersionUi(turnEl);
        renderTurnVersionsBody(turnEl, bodyEl, metaEl);
      } else if (state.versions.length) {
        renderTurnVersionsBody(turnEl, bodyEl, metaEl);
      }
      if (statusLabel && metaEl) metaEl.textContent = statusLabel;
    };

    try {
      metaEl.textContent = "换个写法（" + nextLabel + "）· 生成中…";
      var done;
      if (state.isStepByStep && state.ragRes) {
        done = await solver.solveEssayStepByStep({
          ragResult: state.ragRes,
          profile: state.profile,
          answerStyle: nextStyle,
          rewriteHint: rewriteHint,
          temperature: 0.25,
          signal: runCtrl.signal,
          isStale: function () { return mySeq !== activeRunSeq; },
          onDelta: function (txt, ttft, sec, cur, total) {
            if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
            outText = txt;
            bodyEl.innerHTML = renderAnswerHtml(txt, state.maxEvNum, true, state);
            metaEl.textContent = nextLabel + " · 第 " + cur + "/" + total + " 问 · " + sec.toFixed(1) + "s";
          }
        });
      } else {
        var rwMsgs = solver.buildMessages(state.raw, state.qType, state.ragRes, state.profile, {
          answerStyle: nextStyle,
          rewriteHint: rewriteHint
        });
        done = await solver.streamSolve({
          qType: state.qType,
          messages: rwMsgs,
          temperature: 0.25,
          signal: runCtrl.signal,
          isStale: function () { return mySeq !== activeRunSeq; },
          onDelta: function (txt, ttft, sec) {
            if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
            outText = txt;
            bodyEl.innerHTML = renderAnswerHtml(txt, state.maxEvNum, true, state);
            metaEl.textContent = nextLabel + " · 首字 " + ttft.toFixed(1) + "s · " + sec.toFixed(1) + "s";
          }
        });
      }
      if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
      outText = done.text || "（未返回内容）";
      var rwMeta = "完成 · " + nextLabel + "（复用同一批证据）· 总计 " + done.totalSec.toFixed(1) + "s";
      upsertTurnVersion(state, nextStyle, outText, rwMeta);
      syncTurnVersionUi(turnEl);
      renderTurnVersionsBody(turnEl, bodyEl, metaEl);
    } catch (err) {
      if (mySeq !== activeRunSeq) return;
      if (err && err.name === "AbortError") {
        if (outText) {
          upsertTurnVersion(state, nextStyle, outText, "已停止改写（" + nextLabel + "）");
          syncTurnVersionUi(turnEl);
        }
        renderTurnVersionsBody(turnEl, bodyEl, metaEl);
        metaEl.textContent = "已停止改写";
      } else {
        if (state.versions.length) renderTurnVersionsBody(turnEl, bodyEl, metaEl);
        metaEl.textContent = "改写失败：" + humanizeError(err);
      }
    } finally {
      if (mySeq === activeRunSeq) {
        activeRunAbort = null;
        activeTurnCleanup = null;
        activeTurnMetaEl = null;
        activeTurnBodyEl = null;
        isGenerating = false;
        if (slowTipEl) slowTipEl.hidden = true;
        stopBtn.hidden = true;
        sendBtn.disabled = !disclaimerAccepted || isMountingPack;
        syncDocStats();
        focusPromptInput(true);
      }
    }
  }

  // 主区卡片点击事件委托（复制代码、复制原文、版本切换/对比、展开全文、点击角标定位所属回合证据并防止跨包串台）
  function handleTurnClick(e) {
    var ownerTurn = e.currentTarget;
    var snap = ownerTurn && ownerTurn._evidenceSnapshot;
    var verTab = e.target.closest(".version-tab[data-ver-idx]");
    if (verTab && ownerTurn && ownerTurn._turnState) {
      var vIdx = parseInt(verTab.getAttribute("data-ver-idx"), 10);
      if (!isNaN(vIdx) && ownerTurn._turnState.versions[vIdx]) {
        ownerTurn._turnState.compareMode = false;
        ownerTurn._turnState.activeVerIdx = vIdx;
        syncTurnVersionUi(ownerTurn);
        renderTurnVersionsBody(ownerTurn, ownerTurn.querySelector(".answer-body"), ownerTurn.querySelector(".answer-meta"));
      }
      return;
    }
    var cmpBtn = e.target.closest(".act-compare");
    if (cmpBtn && ownerTurn && ownerTurn._turnState && ownerTurn._turnState.versions.length >= 2) {
      ownerTurn._turnState.compareMode = !ownerTurn._turnState.compareMode;
      syncTurnVersionUi(ownerTurn);
      renderTurnVersionsBody(ownerTurn, ownerTurn.querySelector(".answer-body"), ownerTurn.querySelector(".answer-meta"));
      return;
    }
    var copyVerBtn = e.target.closest(".act-copy-ver[data-ver-style]");
    if (copyVerBtn && ownerTurn && ownerTurn._turnState) {
      var targetStyle = copyVerBtn.getAttribute("data-ver-style");
      var foundVer = ownerTurn._turnState.versions.find(function (v) { return v.style === targetStyle; });
      if (foundVer) doCopy(foundVer.text, copyVerBtn);
      return;
    }
    var expBtn = e.target.closest(".ev-expand-btn");
    if (expBtn) {
      toggleExpandTextBtn(expBtn);
      return;
    }
    var codeCp = e.target.closest(".act-copy-code");
    if (codeCp) {
      var wrap = codeCp.closest(".md-code-wrap");
      var codeEl = wrap && wrap.querySelector("pre code");
      if (codeEl) doCopy(codeEl.textContent || "", codeCp);
      return;
    }
    var evCodeCp = e.target.closest(".ev-code-wrap .code-copy-btn");
    if (evCodeCp) {
      var evWrap = evCodeCp.closest(".ev-code-wrap");
      var evCodeEl = evWrap && evWrap.querySelector("pre code");
      if (evCodeEl) doCopy(evCodeEl.textContent || "", evCodeCp);
      return;
    }
    var itemCp = e.target.closest("[data-copy-id]");
    if (itemCp) {
      var targetId = itemCp.getAttribute("data-copy-id");
      var it = null;
      if (snap && Array.isArray(snap.evidence)) {
        for (var si = 0; si < snap.evidence.length; si++) {
          var sev = snap.evidence[si];
          var sit = sev && (sev.item || sev);
          if (sit && String(sit.id) === String(targetId)) {
            it = sit;
            break;
          }
        }
      }
      if (!it && ownerTurn && ownerTurn._packId === currentPackId) {
        it = itemById[targetId];
      }
      if (it) doCopy(getItemCopyText(it), itemCp);
      return;
    }
    var cite = e.target.closest("[data-ev-num]");
    if (cite) {
      if (!snap || snap.packId !== currentPackId) {
        renderEvidencePanel([], "该引用来自其他知识库（当前已切换知识库，切回原知识库后可查看原文）。", [], null);
        switchDrawerTab("evidence");
        return;
      }
      if (activeEvidenceOwner !== ownerTurn) {
        renderEvidencePanel(snap.evidence, snap.meta, snap.terms, ownerTurn);
      }
      locateEvidenceCard(parseInt(cite.getAttribute("data-ev-num"), 10));
      return;
    }
    var openBtn = e.target.closest(".act-open-drawer");
    if (openBtn) {
      if (!snap || snap.packId !== currentPackId) {
        renderEvidencePanel([], "该引用来自其他知识库（当前已切换知识库，切回原知识库后可查看原文）。", [], null);
        switchDrawerTab("evidence");
        return;
      }
      if (activeEvidenceOwner !== ownerTurn) {
        renderEvidencePanel(snap.evidence, snap.meta, snap.terms, ownerTurn);
      }
      switchDrawerTab("evidence");
    }
  }

  // 核心发送与流式作答
  async function sendMessage(overrideText, optsSend) {
    optsSend = optsSend || {};
    if (!disclaimerAccepted || isMountingPack) return;
    if (isGenerating && !optsSend.allowCancel) {
      showComposerNotice("正在生成上一题，已保留当前输入，完成后即可发送或先点击「停止」");
      return;
    }
    var raw = (typeof overrideText === "string" ? overrideText : promptInput.value).trim();
    if (!raw) return;

    // 只搜原文模式下若未挂载知识库，保留用户输入并给出明确提示，不创建无意义错误回合
    if (isSearchOnlyMode() && !lexicalEngine) {
      var noKbMsg = "本地模型未连接且未挂载知识库：请先在顶部选择知识库「只搜原文」，或启动本地模型服务。";
      modeBannerText.textContent = noKbMsg;
      modeBanner.hidden = false;
      renderEvidencePanel([], noKbMsg, [], null);
      setDrawerOpen(true);
      return;
    }

    pushPromptHistory(raw);
    if (typeof overrideText !== "string") {
      promptInput.value = "";
      autoResize();
      optionBar.classList.remove("show");
    }

    welcomeView.hidden = true;
    cancelActiveRun("已切换提问，停止上一轮生成");
    var mySeq = ++activeRunSeq;

    // 分支 0：「只搜原文」模式（模型未连接或用户主动切换）
    if (isSearchOnlyMode()) {
      await runDirectSearchTurn(raw, mySeq);
      focusPromptInput(true);
      return;
    }

    // 创建完整问答回合容器：问题标题 -> 命中原文前置区 -> 模型回答区
    var turnEl = document.createElement("article");
    turnEl.className = "turn-block";
    var turnPackId = currentPackId;
    var runStyle = getActiveAnswerStyle();
    var runStyleLabel = ANSWER_STYLE_LABELS[runStyle] || "完整版";
    turnEl._packId = turnPackId;
    var turnState = {
      raw: raw,
      qType: "qa",
      parsedOptions: lexicalEngine ? lexicalEngine.parseQuestionOptions(raw) : null,
      ragRes: null,
      profile: currentProfile,
      isStepByStep: false,
      initialStyle: runStyle,
      packId: turnPackId,
      maxEvNum: 0,
      versions: [],
      activeVerIdx: 0,
      compareMode: false
    };
    turnEl._turnState = turnState;
    turnEl.innerHTML =
      '<h2 class="turn-question">' + esc(raw) + '</h2>' +
      '<section class="turn-hits" hidden></section>' +
      '<section class="turn-answer">' +
        '<div class="answer-head">' +
          '<span class="answer-meta">正在检索知识库…</span>' +
          '<div class="answer-actions">' +
            '<button type="button" class="inline-btn act-rewrite" title="保留同一批证据，切换写作风格重新生成">换个写法</button>' +
            '<button type="button" class="inline-btn act-retry">重试</button>' +
            '<button type="button" class="inline-btn act-copy">' + ico("copy") + '<span>复制回答</span></button>' +
          '</div>' +
        '</div>' +
        '<div class="version-bar" hidden></div>' +
        '<div class="neg-alert" hidden>检测到否定或反向问法，请重点核对「错误 / 禁止 / 不正确」项。</div>' +
        '<div class="slow-tip" hidden>' +
          '<span>模型首字响应较慢，上方命中的原文已可直接查看。</span>' +
          '<button type="button" class="text-btn act-switch-search">切到只搜原文</button>' +
        '</div>' +
        '<div class="answer-body"><div class="thinking-tip">正在检索原文并组织回答…</div></div>' +
      '</section>';
    messageList.appendChild(turnEl);
    chatScroll.scrollTop = chatScroll.scrollHeight;

    var hitsEl = turnEl.querySelector(".turn-hits");
    var metaEl = turnEl.querySelector(".answer-meta");
    var negEl = turnEl.querySelector(".neg-alert");
    var slowTipEl = turnEl.querySelector(".slow-tip");
    var bodyEl = turnEl.querySelector(".answer-body");
    var copyBtn = turnEl.querySelector(".act-copy");
    var retryBtn = turnEl.querySelector(".act-retry");
    var rewriteBtn = turnEl.querySelector(".act-rewrite");
    var switchSearchBtn = turnEl.querySelector(".act-switch-search");
    var finalText = "";
    var turnMaxEvNum = 0;
    var terms = extractHighlightTerms(raw);
    var slowTimer = null;

    turnEl.addEventListener("click", handleTurnClick);
    copyBtn.addEventListener("click", function () {
      var curV = turnState.versions[turnState.activeVerIdx];
      var copyTxt = curV ? curV.text : finalText;
      if (copyTxt) doCopy(copyTxt, copyBtn);
    });
    retryBtn.addEventListener("click", function () { sendMessage(raw, { allowCancel: true }); });
    if (rewriteBtn) {
      rewriteBtn.addEventListener("click", function () { rewriteTurn(turnEl); });
    }
    switchSearchBtn.addEventListener("click", function () {
      cancelActiveRun("已切换为只搜原文");
      manualSearchOnly = true;
      syncWorkModeUi();
      slowTipEl.hidden = true;
      if (lexicalEngine) {
        var nextSeq = ++activeRunSeq;
        runDirectSearchTurn(raw, nextSeq);
      }
    });

    var runCtrl = new AbortController();
    activeRunAbort = runCtrl;
    activeTurnMetaEl = metaEl;
    activeTurnBodyEl = bodyEl;
    isGenerating = true;
    stopBtn.hidden = false;
    sendBtn.disabled = true;
    syncDocStats();

    // rAF 节流渲染器（不阻塞用户阅读上方已到达的原文，取消后立即停更）
    var pendingMd = null;
    var rafScheduled = false;
    var rafId = 0;
    var throttleTimer = null;
    var lastRenderTs = 0;

    function clearPendingRenders() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (throttleTimer) {
        clearTimeout(throttleTimer);
        throttleTimer = null;
      }
      rafScheduled = false;
      pendingMd = null;
    }

    function renderNow(mdText, streaming) {
      var shouldStick = isNearBottom(120);
      bodyEl.innerHTML = renderAnswerHtml(mdText, turnMaxEvNum, streaming, turnState);
      if (shouldStick) {
        chatScroll.scrollTop = chatScroll.scrollHeight;
      }
      updateScrollBottomBtn();
      syncDocStats();
    }

    function scheduleRender(mdText, force) {
      if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
      finalText = mdText;
      pendingMd = mdText;
      if (slowTimer) {
        clearTimeout(slowTimer);
        slowTimer = null;
        slowTipEl.hidden = true;
      }
      if (force) {
        var mdOut = pendingMd;
        clearPendingRenders();
        renderNow(mdOut, false);
        return;
      }
      if (rafScheduled) return;
      rafScheduled = true;
      rafId = requestAnimationFrame(function (now) {
        rafId = 0;
        rafScheduled = false;
        if (mySeq !== activeRunSeq || runCtrl.signal.aborted || pendingMd === null) return;
        if (now - lastRenderTs < 55) {
          throttleTimer = setTimeout(function () {
            throttleTimer = null;
            if (mySeq === activeRunSeq && !runCtrl.signal.aborted && pendingMd !== null) {
              var snap = pendingMd;
              pendingMd = null;
              renderNow(snap, isGenerating && mySeq === activeRunSeq);
              lastRenderTs = performance.now();
            }
          }, 55);
          return;
        }
        var snapNow = pendingMd;
        pendingMd = null;
        renderNow(snapNow, isGenerating && mySeq === activeRunSeq);
        lastRenderTs = now;
      });
    }

    function armSlowWatcher() {
      if (slowTimer) clearTimeout(slowTimer);
      slowTimer = setTimeout(function () {
        if (mySeq === activeRunSeq && !runCtrl.signal.aborted && isGenerating && !finalText) {
          slowTipEl.hidden = false;
        }
      }, 5000);
      activeSlowTimer = slowTimer;
    }

    activeTurnCleanup = function (statusLabel) {
      clearPendingRenders();
      if (slowTimer) {
        clearTimeout(slowTimer);
        slowTimer = null;
      }
      slowTipEl.hidden = true;
      if (finalText) {
        renderNow(finalText, false);
      } else {
        var cursors = bodyEl.querySelectorAll(".stream-cursor");
        for (var ci = 0; ci < cursors.length; ci++) cursors[ci].remove();
        var label = statusLabel || "已取消本次操作";
        bodyEl.innerHTML = '<div class="thinking-tip">' + esc(label) + '</div>';
      }
      if (statusLabel) {
        metaEl.textContent = statusLabel;
      }
    };

    try {
      function fmtTps(tps) {
        return (typeof tps === "number" && isFinite(tps) && tps > 0) ? (" · " + tps.toFixed(1) + " t/s") : "";
      }

      // 分支 A：无知识库纯本地模型对话（单轮）
      if (!lexicalEngine) {
        metaEl.textContent = "纯本地模型对话 · " + runStyleLabel + " · 生成中…";
        armSlowWatcher();
        var msgsPure = solver.buildMessages(raw, "qa", null, null, { answerStyle: runStyle });
        var donePure = await solver.streamSolve({
          qType: "qa",
          messages: msgsPure,
          signal: runCtrl.signal,
          isStale: function () { return mySeq !== activeRunSeq; },
          onDelta: function (txt, ttft, sec, tps) {
            if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
            scheduleRender(txt, false);
            metaEl.textContent = "纯本地对话" + fmtTps(tps) + " · 首字 " + ttft.toFixed(1) + "s · " + sec.toFixed(1) + "s";
          }
        });
        if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
        isGenerating = false;
        scheduleRender(donePure.text || "（未返回内容）", true);
        var pureTags = "";
        if (msgsPure && msgsPure._truncated) pureTags += "（问题过长已压缩）";
        if (donePure.finishReason === "length") pureTags += "（已达长度上限，内容可能未完）";
        var pureMetaText = "完成（纯本地对话 · " + runStyleLabel + "）" + pureTags + fmtTps(donePure.tps) + " · 首字 " + donePure.ttft.toFixed(1) + "s · 总计 " + donePure.totalSec.toFixed(1) + "s";
        metaEl.textContent = pureMetaText;
        upsertTurnVersion(turnState, runStyle, donePure.text || "（未返回内容）", pureMetaText);
        syncTurnVersionUi(turnEl);
        return;
      }

      // 分支 B：已挂载知识库 — 判断是否走大题按小问拆路
      var qType = solver.detectQuestionType(raw, modeSelect.value, currentProfile);
      turnState.qType = qType;
      var parsedEssay = (qType === "essay") ? solver.parseEssaySubQuestions(raw) : null;

      if (parsedEssay && parsedEssay.subQuestions && parsedEssay.subQuestions.length >= 2) {
        var subN = parsedEssay.subQuestions.length;
        metaEl.textContent = "已识别 " + subN + " 个小问 · 检索原文中…";
        var subRag = await solver.collectSubQuestionRagEvidence(
          parsedEssay,
          lexicalEngine,
          neuralMode ? neural : null,
          currentItems,
          { maxPerSub: 5, anchorsConfig: currentAnchors, signal: runCtrl.signal, isStale: function () { return mySeq !== activeRunSeq; } }
        );
        if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
        negEl.hidden = !subRag.isNegated;

        // 检索完成立刻呈现原文，不等模型首字，并绑定该回合独立快照
        var subDegradeNote = (neuralMode && (subRag.neuralDegraded || packVectorDegraded || !neural.isReady())) ? "（语义已降级词法）" : "";
        var subMeta = "按小问拆路" + subDegradeNote + " · " + subN + " 问 / " + subRag.evidence.length + " 条原文";
        turnMaxEvNum = subRag.evidence.length;
        turnState.isStepByStep = true;
        turnState.ragRes = subRag;
        turnState.maxEvNum = turnMaxEvNum;
        turnEl._evidenceSnapshot = { packId: turnPackId, evidence: subRag.evidence, meta: subMeta, terms: terms };
        renderInlineHits(hitsEl, subRag.evidence, terms, 5, subMeta, true);
        renderEvidencePanel(subRag.evidence, subMeta, terms, turnEl, { collapsed: true });
        if (subRag.evidence.length) setDrawerOpen(true);

        armSlowWatcher();
        var doneSub = await solver.solveEssayStepByStep({
          ragResult: subRag,
          profile: currentProfile,
          answerStyle: runStyle,
          signal: runCtrl.signal,
          isStale: function () { return mySeq !== activeRunSeq; },
          onSubStart: function (cur, total) {
            if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
            metaEl.textContent = "分步作答（" + runStyleLabel + "）· 第 " + cur + "/" + total + " 问…";
          },
          onDelta: function (txt, ttft, sec, cur, total, tps) {
            if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
            scheduleRender(txt, false);
            metaEl.textContent = "分步作答第 " + cur + "/" + total + " 问" + fmtTps(tps) + " · 首字 " + ttft.toFixed(1) + "s · " + sec.toFixed(1) + "s";
          }
        });
        if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
        isGenerating = false;
        scheduleRender(doneSub.text || "（未返回内容）", true);
        var subTags = "";
        if (doneSub.inputTruncated) subTags += "（部分输入过长已压缩）";
        if (doneSub.finishReason === "length" && doneSub.truncatedSubs && doneSub.truncatedSubs.length) {
          subTags += "（第 " + doneSub.truncatedSubs.join("、") + " 问已达长度上限，内容可能未完）";
        }
        var subMetaDone = "完成（" + doneSub.subCount + " 小问 · " + runStyleLabel + "）" + subTags + fmtTps(doneSub.tps) + " · 首字 " + doneSub.ttft.toFixed(1) + "s · 总计 " + doneSub.totalSec.toFixed(1) + "s";
        metaEl.textContent = subMetaDone;
        upsertTurnVersion(turnState, runStyle, doneSub.text || "（未返回内容）", subMetaDone);
        syncTurnVersionUi(turnEl);
        return;
      }

      // 分支 C：常规单步 RAG（先渲染命中原文，再流式输出模型回答）
      metaEl.textContent = "正在检索知识库原文…";
      var ragRes = await solver.collectRagEvidence(
        raw,
        lexicalEngine,
        neuralMode ? neural : null,
        currentItems,
        { anchorsConfig: currentAnchors, signal: runCtrl.signal, isStale: function () { return mySeq !== activeRunSeq; } }
      );
      if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
      negEl.hidden = !ragRes.isNegated;

      var baseModeLabel = getRetrievalModeDesc(ragRes.neuralUsed, ragRes.neuralDegraded);
      var pathDesc = ragRes.isOptionMultiPath
        ? ("选项多路[" + ragRes.queriesUsed.join("+") + "] · " + baseModeLabel)
        : baseModeLabel;
      var evMetaText = pathDesc + " · 命中 " + ragRes.evidence.length + " 条";
      turnMaxEvNum = ragRes.evidence.length;
      turnState.isStepByStep = false;
      turnState.ragRes = ragRes;
      turnState.maxEvNum = turnMaxEvNum;
      turnEl._evidenceSnapshot = { packId: turnPackId, evidence: ragRes.evidence, meta: evMetaText, terms: terms };
      renderInlineHits(hitsEl, ragRes.evidence, terms, 5, evMetaText, true);
      renderEvidencePanel(ragRes.evidence, evMetaText, terms, turnEl);
      if (ragRes.evidence.length) setDrawerOpen(true);

      metaEl.textContent = pathDesc + " · " + runStyleLabel + " · 模型生成中…";
      armSlowWatcher();

      var msgs = solver.buildMessages(raw, qType, ragRes, currentProfile, { answerStyle: runStyle });
      var done = await solver.streamSolve({
        qType: qType,
        messages: msgs,
        signal: runCtrl.signal,
        isStale: function () { return mySeq !== activeRunSeq; },
        onDelta: function (txt, ttft, sec, tps) {
          if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
          scheduleRender(txt, false);
          metaEl.textContent = pathDesc + fmtTps(tps) + " · 首字 " + ttft.toFixed(1) + "s · " + sec.toFixed(1) + "s";
        }
      });
      if (mySeq !== activeRunSeq || runCtrl.signal.aborted) return;
      isGenerating = false;
      scheduleRender(done.text || "（未返回内容）", true);
      if ((done.text || "").length > 320 && activeEvidenceOwner === turnEl && !evidenceUserToggled) {
        setAllEvidenceCollapsed(true);
        evidenceUserToggled = false;
      }
      var ragTags = "";
      if (msgs && msgs._truncated) ragTags += "（问题过长已压缩）";
      if (done.finishReason === "length") ragTags += "（已达长度上限，内容可能未完）";
      var ragMetaDone = "完成 · " + pathDesc + " · " + runStyleLabel + ragTags + fmtTps(done.tps) + " · 首字 " + done.ttft.toFixed(1) + "s · 总计 " + done.totalSec.toFixed(1) + "s";
      metaEl.textContent = ragMetaDone;
      upsertTurnVersion(turnState, runStyle, done.text || "（未返回内容）", ragMetaDone);
      syncTurnVersionUi(turnEl);
    } catch (err) {
      if (mySeq !== activeRunSeq) return;
      clearPendingRenders();
      isGenerating = false;
      if (err && err.name === "AbortError") {
        metaEl.textContent = "已停止生成";
        if (finalText) {
          renderNow(finalText, false);
        } else {
          bodyEl.innerHTML = '<div class="thinking-tip">已停止生成</div>';
        }
      } else {
        metaEl.textContent = (err && err.name === "TimeoutError") ? "模型响应超时" : "模型请求异常";
        bodyEl.innerHTML = '<div class="error-tip">' + esc(humanizeError(err)) + '</div>';
      }
    } finally {
      clearPendingRenders();
      if (slowTimer) { clearTimeout(slowTimer); slowTimer = null; }
      if (mySeq === activeRunSeq) {
        activeRunAbort = null;
        activeTurnCleanup = null;
        activeSlowTimer = null;
        activeTurnMetaEl = null;
        activeTurnBodyEl = null;
        isGenerating = false;
        slowTipEl.hidden = true;
        stopBtn.hidden = true;
        sendBtn.disabled = !disclaimerAccepted || isMountingPack;
        syncDocStats();
        focusPromptInput(true);
      }
    }
  }

  // 输入与发送事件（兼容中文输入法组词 Enter 防误发送；上箭头调出上一题，下箭头回到草稿）
  sendBtn.addEventListener("click", function () { sendMessage(); });
  promptInput.addEventListener("focus", function () {
    if (composerCard && composerCard.classList) composerCard.classList.add("input-focused");
  });
  promptInput.addEventListener("blur", function () {
    if (composerCard && composerCard.classList) composerCard.classList.remove("input-focused");
  });
  if (messageList && messageList.addEventListener) {
    messageList.addEventListener("mouseover", function (e) {
      var cite = e.target && e.target.closest ? e.target.closest(".ai-cite[data-ev-num]") : null;
      if (!cite) return;
      var ownerTurn = cite.closest ? cite.closest(".turn-block") : null;
      highlightCiteEvidence(parseInt(cite.getAttribute("data-ev-num"), 10), ownerTurn);
    });
    messageList.addEventListener("mouseout", function (e) {
      var cite = e.target && e.target.closest ? e.target.closest(".ai-cite[data-ev-num]") : null;
      if (!cite) return;
      clearCiteHoverHighlights();
    });
    messageList.addEventListener("focusin", function (e) {
      var cite = e.target && e.target.closest ? e.target.closest(".ai-cite[data-ev-num]") : null;
      if (!cite) return;
      var ownerTurn = cite.closest ? cite.closest(".turn-block") : null;
      highlightCiteEvidence(parseInt(cite.getAttribute("data-ev-num"), 10), ownerTurn);
    });
    messageList.addEventListener("focusout", function (e) {
      var cite = e.target && e.target.closest ? e.target.closest(".ai-cite[data-ev-num]") : null;
      if (!cite) return;
      clearCiteHoverHighlights();
    });
  }
  promptInput.addEventListener("compositionstart", function () { isImeComposing = true; });
  promptInput.addEventListener("compositionend", function () { isImeComposing = false; });
  promptInput.addEventListener("input", function () {
    browsingHistory = false;
    autoResize();
    updateOptionChips(this.value);
    syncDocStats();
  });
  promptInput.addEventListener("keydown", function (e) {
    if (e.isComposing || isImeComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
      return;
    }
    if (e.key === "ArrowUp" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!promptHistory.length) return;
      var valUp = promptInput.value || "";
      var atStart = valUp === "" || browsingHistory || (promptInput.selectionStart === 0 && promptInput.selectionEnd === 0);
      if (!atStart) return;
      e.preventDefault();
      if (!browsingHistory) {
        historyDraft = valUp;
        historyIdx = promptHistory.length - 1;
        browsingHistory = true;
      } else if (historyIdx > 0) {
        historyIdx--;
      }
      promptInput.value = promptHistory[historyIdx];
      autoResize();
      updateOptionChips(promptInput.value);
      if (typeof promptInput.setSelectionRange === "function") {
        try {
          var endPos = promptInput.value.length;
          promptInput.setSelectionRange(endPos, endPos);
        } catch (err) {}
      }
      return;
    }
    if (e.key === "ArrowDown" && browsingHistory && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (historyIdx < promptHistory.length - 1) {
        historyIdx++;
        promptInput.value = promptHistory[historyIdx];
      } else {
        browsingHistory = false;
        historyIdx = -1;
        promptInput.value = historyDraft;
      }
      autoResize();
      updateOptionChips(promptInput.value);
      if (typeof promptInput.setSelectionRange === "function") {
        try {
          var endPos2 = promptInput.value.length;
          promptInput.setSelectionRange(endPos2, endPos2);
        } catch (err) {}
      }
    }
  });

  // 全局键盘处理：仅保留弹窗焦点锁定与 Esc 关闭弹窗/下拉菜单，已移除全部全局快捷键
  document.addEventListener("keydown", function (e) {
    var key = e.key;

    if (disclaimerModal && !disclaimerModal.hidden) {
      if (key === "Tab") {
        var focusables = getDisclaimerFocusables();
        if (!focusables.length) {
          e.preventDefault();
          return;
        }
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        var cur = document.activeElement;
        if (!disclaimerModal.contains(cur)) {
          e.preventDefault();
          first.focus();
          return;
        }
        if (e.shiftKey) {
          if (cur === first) {
            e.preventDefault();
            last.focus();
          }
        } else if (cur === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      if (aboutModal && !aboutModal.hidden) {
      if (key === "Tab") {
        var aFocus = getModalFocusables(aboutModal);
        if (!aFocus.length) {
          e.preventDefault();
          return;
        }
        var aFirst = aFocus[0];
        var aLast = aFocus[aFocus.length - 1];
        var aCur = document.activeElement;
        if (!aboutModal.contains(aCur)) {
          e.preventDefault();
          aFirst.focus();
          return;
        }
        if (e.shiftKey && aCur === aFirst) {
          e.preventDefault();
          aLast.focus();
        } else if (!e.shiftKey && aCur === aLast) {
          e.preventDefault();
          aFirst.focus();
        }
        return;
      }
      if (key === "Escape") {
        e.preventDefault();
        closeAboutModal();
        return;
      }
      return;
    }

    if (key === "Escape") {
        e.preventDefault();
        if (!disclaimerMandatory) {
          closeDisclaimerModal();
        }
        return;
      }
      return;
    }

    if (aboutModal && !aboutModal.hidden) {
      if (key === "Tab") {
        var aFocus = getModalFocusables(aboutModal);
        if (!aFocus.length) {
          e.preventDefault();
          return;
        }
        var aFirst = aFocus[0];
        var aLast = aFocus[aFocus.length - 1];
        var aCur = document.activeElement;
        if (!aboutModal.contains(aCur)) {
          e.preventDefault();
          aFirst.focus();
          return;
        }
        if (e.shiftKey && aCur === aFirst) {
          e.preventDefault();
          aLast.focus();
        } else if (!e.shiftKey && aCur === aLast) {
          e.preventDefault();
          aFirst.focus();
        }
        return;
      }
      if (key === "Escape") {
        e.preventDefault();
        closeAboutModal();
        return;
      }
      return;
    }

    if (key === "Escape") {
      if (closeAllCustomSelects(true)) {
        e.preventDefault();
      }
    }
  });

  // =========================================================================
  // 自定义下拉选择框增强器（保留原生 <select> 作为状态源，彻底替代生硬系统菜单）
  // =========================================================================
  var customSelectRegistry = [];

  function closeAllCustomSelects(returnFocus) {
    var closedAny = false;
    for (var i = 0; i < customSelectRegistry.length; i++) {
      if (customSelectRegistry[i].isOpen()) {
        customSelectRegistry[i].close(!!returnFocus);
        closedAny = true;
      }
    }
    return closedAny;
  }

  function enhanceSelect(selectEl, opts) {
    if (!selectEl || selectEl._cselectApi) return null;
    opts = opts || {};
    var variant = opts.variant || "mini";
    var preferredPlacement = opts.placement || "auto";

    selectEl.classList.add("cselect-native");
    selectEl.tabIndex = -1;
    selectEl.setAttribute("aria-hidden", "true");

    var wrap = document.createElement("div");
    wrap.className = "cselect cselect--" + variant;
    selectEl.parentNode.insertBefore(wrap, selectEl.nextSibling);

    var trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "cselect-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    if (selectEl.getAttribute("aria-label")) {
      trigger.setAttribute("aria-label", selectEl.getAttribute("aria-label"));
    }
    if (selectEl.title) trigger.title = selectEl.title;
    trigger.innerHTML =
      '<span class="cselect-label"></span>' +
      '<svg class="cselect-arrow" aria-hidden="true"><use href="#ico-chevron"></use></svg>';
    wrap.appendChild(trigger);

    var labelEl = trigger.querySelector(".cselect-label");

    var menu = document.createElement("div");
    menu.className = "cselect-menu";
    menu.setAttribute("role", "listbox");
    menu.setAttribute("data-variant", variant);
    menu.hidden = true;
    document.body.appendChild(menu);

    var openState = false;
    var focusedIdx = -1;

    function syncLabelAndDisabled() {
      var selOpt = selectEl.options[selectEl.selectedIndex];
      labelEl.textContent = selOpt ? selOpt.textContent : "";
      trigger.disabled = !!selectEl.disabled;
      if (trigger.disabled && openState) close(false);
    }

    function buildOptions() {
      var optsList = selectEl.options;
      var curVal = selectEl.value;
      var html = [];
      for (var i = 0; i < optsList.length; i++) {
        var o = optsList[i];
        var isSel = o.value === curVal;
        html.push(
          '<button type="button" class="cselect-opt' + (isSel ? " selected" : "") + '" role="option" aria-selected="' + (isSel ? "true" : "false") + '" data-idx="' + i + '" data-val="' + esc(o.value) + '">' +
            '<span class="cselect-opt-text">' + esc(o.textContent) + '</span>' +
            '<svg class="cselect-check" aria-hidden="true"><use href="#ico-check"></use></svg>' +
          '</button>'
        );
      }
      menu.innerHTML = html.join("");
    }

    function setFocused(idx) {
      var items = menu.querySelectorAll(".cselect-opt");
      if (!items.length) { focusedIdx = -1; return; }
      focusedIdx = ((idx % items.length) + items.length) % items.length;
      for (var i = 0; i < items.length; i++) {
        items[i].classList.toggle("focused", i === focusedIdx);
      }
      items[focusedIdx].scrollIntoView({ block: "nearest" });
    }

    function positionMenu() {
      var rect = trigger.getBoundingClientRect();
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      var gap = 6;
      var minW = variant === "browse" ? rect.width : Math.max(rect.width, 160);
      var maxW = Math.min(variant === "browse" ? rect.width : 320, vw - 16);

      menu.style.minWidth = Math.round(minW) + "px";
      menu.style.maxWidth = Math.round(maxW) + "px";

      var spaceBelow = vh - rect.bottom - gap - 8;
      var spaceAbove = rect.top - gap - 8;
      var menuH = Math.min(menu.scrollHeight || 220, 280);

      var dir = "down";
      if (preferredPlacement === "up") {
        dir = spaceAbove >= Math.min(menuH, 120) || spaceAbove >= spaceBelow ? "up" : "down";
      } else if (preferredPlacement === "down") {
        dir = spaceBelow >= Math.min(menuH, 120) || spaceBelow >= spaceAbove ? "down" : "up";
      } else {
        dir = (spaceBelow < menuH && spaceAbove > spaceBelow) ? "up" : "down";
      }

      menu.setAttribute("data-dir", dir);
      if (dir === "up") {
        menu.style.top = "auto";
        menu.style.bottom = Math.round(vh - rect.top + gap) + "px";
        menu.style.maxHeight = Math.max(120, Math.min(280, Math.floor(spaceAbove))) + "px";
      } else {
        menu.style.bottom = "auto";
        menu.style.top = Math.round(rect.bottom + gap) + "px";
        menu.style.maxHeight = Math.max(120, Math.min(280, Math.floor(spaceBelow))) + "px";
      }

      var actualW = menu.offsetWidth || minW;
      var left = rect.left;
      if (left + actualW > vw - 8) left = Math.max(8, rect.right - actualW);
      menu.style.left = Math.round(left) + "px";
    }

    function open() {
      if (openState || selectEl.disabled || !selectEl.options.length) return;
      closeAllCustomSelects(false);
      buildOptions();
      menu.hidden = false;
      positionMenu();
      requestAnimationFrame(function () {
        if (!openState) return;
        menu.classList.add("open");
      });
      openState = true;
      wrap.classList.add("open");
      trigger.setAttribute("aria-expanded", "true");
      setFocused(selectEl.selectedIndex >= 0 ? selectEl.selectedIndex : 0);
    }

    function close(returnFocus) {
      if (!openState) return;
      openState = false;
      wrap.classList.remove("open");
      trigger.setAttribute("aria-expanded", "false");
      menu.classList.remove("open");
      setTimeout(function () {
        if (!openState) menu.hidden = true;
      }, 160);
      if (returnFocus) trigger.focus();
    }

    function commitIndex(idx) {
      if (idx < 0 || idx >= selectEl.options.length) return;
      var nextVal = selectEl.options[idx].value;
      var changed = selectEl.value !== nextVal;
      selectEl.selectedIndex = idx;
      syncLabelAndDisabled();
      close(true);
      if (changed) {
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }

    trigger.addEventListener("click", function (e) {
      e.stopPropagation();
      if (openState) close(false);
      else open();
    });

    trigger.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!openState) {
          open();
        } else {
          setFocused(focusedIdx + (e.key === "ArrowDown" ? 1 : -1));
        }
      } else if (e.key === "Home" && openState) {
        e.preventDefault();
        setFocused(0);
      } else if (e.key === "End" && openState) {
        e.preventDefault();
        setFocused(selectEl.options.length - 1);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (!openState) open();
        else commitIndex(focusedIdx);
      } else if (e.key === "Tab" && openState) {
        close(false);
      }
    });

    menu.addEventListener("click", function (e) {
      var optBtn = e.target.closest(".cselect-opt");
      if (!optBtn) return;
      e.stopPropagation();
      var idx = parseInt(optBtn.getAttribute("data-idx"), 10);
      if (!isNaN(idx)) commitIndex(idx);
    });

    menu.addEventListener("mousemove", function (e) {
      var optBtn = e.target.closest(".cselect-opt");
      if (!optBtn) return;
      var idx = parseInt(optBtn.getAttribute("data-idx"), 10);
      if (!isNaN(idx) && idx !== focusedIdx) {
        focusedIdx = idx;
        var items = menu.querySelectorAll(".cselect-opt");
        for (var i = 0; i < items.length; i++) items[i].classList.toggle("focused", i === idx);
      }
    });

    // 监听原生 <select> 的选项增删、禁用状态及外部直接赋值 .value
    var mo = new MutationObserver(function () {
      syncLabelAndDisabled();
      if (openState) {
        buildOptions();
        positionMenu();
      }
    });
    mo.observe(selectEl, { childList: true, attributes: true, attributeFilter: ["disabled"] });

    var valDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
    if (valDesc && valDesc.set && valDesc.get) {
      Object.defineProperty(selectEl, "value", {
        configurable: true,
        get: function () { return valDesc.get.call(this); },
        set: function (v) {
          valDesc.set.call(this, v);
          syncLabelAndDisabled();
        }
      });
    }
    var disDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "disabled");
    if (disDesc && disDesc.set && disDesc.get) {
      Object.defineProperty(selectEl, "disabled", {
        configurable: true,
        get: function () { return disDesc.get.call(this); },
        set: function (v) {
          disDesc.set.call(this, v);
          syncLabelAndDisabled();
        }
      });
    }

    selectEl.addEventListener("change", syncLabelAndDisabled);
    syncLabelAndDisabled();

    var api = {
      isOpen: function () { return openState; },
      close: close,
      sync: syncLabelAndDisabled
    };
    selectEl._cselectApi = api;
    customSelectRegistry.push(api);
    return api;
  }

  document.addEventListener("click", function (e) {
    if (!e.target.closest(".cselect") && !e.target.closest(".cselect-menu")) {
      closeAllCustomSelects(false);
    }
  });
  window.addEventListener("resize", function () {
    closeAllCustomSelects(false);
    updateScrollBottomBtn();
  });

  // 跳转到最新内容（回到底部）悬浮按钮联动
  var scrollBtnHideTimer = null;
  function isNearBottom(threshold) {
    var limit = typeof threshold === "number" ? threshold : 120;
    return (chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight) <= limit;
  }

  function updateScrollBottomBtn() {
    if (!scrollBottomBtn) return;
    var hasMessages = messageList.children.length > 0;
    var shouldShow = hasMessages && !isNearBottom(120);
    if (shouldShow) {
      if (scrollBtnHideTimer) { clearTimeout(scrollBtnHideTimer); scrollBtnHideTimer = null; }
      if (scrollBottomBtn.hidden) {
        scrollBottomBtn.hidden = false;
        requestAnimationFrame(function () { scrollBottomBtn.classList.add("show"); });
      } else {
        scrollBottomBtn.classList.add("show");
      }
    } else {
      scrollBottomBtn.classList.remove("show");
      if (!scrollBottomBtn.hidden && !scrollBtnHideTimer) {
        scrollBtnHideTimer = setTimeout(function () {
          scrollBtnHideTimer = null;
          if (!scrollBottomBtn.classList.contains("show")) scrollBottomBtn.hidden = true;
        }, 160);
      }
    }
  }

  chatScroll.addEventListener("scroll", updateScrollBottomBtn, { passive: true });
  if (scrollBottomBtn) {
    scrollBottomBtn.addEventListener("click", function () {
      chatScroll.scrollTo({ top: chatScroll.scrollHeight, behavior: "smooth" });
    });
  }

  enhanceSelect(packSelect, { variant: "pack", placement: "down" });
  enhanceSelect(modeSelect, { variant: "mini", placement: "up" });
  enhanceSelect(styleSelect, { variant: "mini", placement: "up" });
  enhanceSelect(moduleSelect, { variant: "browse", placement: "down" });

  // 启动引导：知识库索引加载与 BGE 语义引擎初始化并行，互不阻塞
  (async function boot() {
    disclaimerAccepted = readAcceptedDisclaimerVersion() === DISCLAIMER_VERSION;
    setDrawerOpen(window.innerWidth > 960);
    syncWorkModeUi();
    if (!disclaimerAccepted) {
      openDisclaimerModal(true);
    }
    refreshLlmHealth();
    setInterval(refreshLlmHealth, 15000);
    var neuralPromise = neural.init();
    var regPromise = loadPackRegistry();
    await regPromise;
    focusPromptInput(false);
    var neuralOk = await neuralPromise;
    if (neuralOk && currentPackId && currentManifest && !neural.isReady()) {
      var bootMount = mountSeq;
      var note = await loadVectorsForCurrentPack(bootMount);
      if (bootMount === mountSeq && note && !latestEvidence.length) {
        renderEvidencePanel([], note, [], null);
      }
    }
  })();
})();
