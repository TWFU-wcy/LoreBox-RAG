// LoreBox RAG v0.2 — 全新前端主控制器
// 职责：卡带注册表发现与秒级热切换、多轮对话流、rAF 节流流式渲染、右侧证据溯源与轻量知识浏览
(function () {
  "use strict";

  // DOM 引用
  var packSelect = document.getElementById("packSelect");
  var refreshPacksBtn = document.getElementById("refreshPacksBtn");
  var packStats = document.getElementById("packStats");
  var llmStatus = document.getElementById("llmStatus");
  var neuralStatus = document.getElementById("neuralStatus");
  var drawerToggleBtn = document.getElementById("drawerToggleBtn");
  var themeBtn = document.getElementById("themeBtn");

  var chatScroll = document.getElementById("chatScroll");
  var welcomeView = document.getElementById("welcomeView");
  var welcomeBadge = document.getElementById("welcomeBadge");
  var welcomeTitle = document.getElementById("welcomeTitle");
  var welcomeDesc = document.getElementById("welcomeDesc");
  var suggestedGrid = document.getElementById("suggestedGrid");
  var messageList = document.getElementById("messageList");

  var optionBar = document.getElementById("optionBar");
  var promptInput = document.getElementById("promptInput");
  var modeSelect = document.getElementById("modeSelect");
  var memoryBtn = document.getElementById("memoryBtn");
  var retrievalModeBtn = document.getElementById("retrievalModeBtn");
  var clearChatBtn = document.getElementById("clearChatBtn");
  var stopBtn = document.getElementById("stopBtn");
  var sendBtn = document.getElementById("sendBtn");

  var sideDrawer = document.getElementById("sideDrawer");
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
  var currentPackId = ""; // "" 表示纯本地模型无卡带模式
  var currentManifest = null;
  var currentProfile = null;
  var currentAnchors = null;
  var currentModules = [];
  var currentItems = [];
  var itemById = Object.create(null);
  var lexicalEngine = null;

  var llmOnline = false;
  var neuralMode = true;
  var memoryEnabled = true;
  var activeCat = "all";
  var activeRunSeq = 0;
  var historyTurns = []; // [{ user, assistant }]
  var latestEvidence = [];
  var quickSearchTimer = null;

  var solver = createRagSolver({ baseUrl: "", contextWindow: 8192 });
  var neural = createNeuralClient({
    workerUrl: "./js/neural_worker.js",
    onStatusChange: function (cls, text) {
      neuralStatus.className = "status-pill " + cls;
      neuralStatus.textContent = (cls === "ready" ? "🧠 " : cls === "loading" ? "⏳ " : "⚡ ") + text;
    }
  });

  function esc(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function autoResize() {
    promptInput.style.height = "auto";
    promptInput.style.height = Math.max(44, Math.min(promptInput.scrollHeight, 200)) + "px";
  }

  function doCopy(text, btn) {
    function done() {
      if (!btn) return;
      var orig = btn.textContent;
      btn.textContent = "已复制";
      setTimeout(function () { btn.textContent = orig; }, 1100);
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

  // 主题初始化
  try {
    if (localStorage.getItem("lorebox_theme") === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
      themeBtn.textContent = "浅色";
    }
  } catch (e) {}

  themeBtn.addEventListener("click", function () {
    var isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if (isDark) {
      document.documentElement.removeAttribute("data-theme");
      themeBtn.textContent = "深色";
      try { localStorage.setItem("lorebox_theme", "light"); } catch (e) {}
    } else {
      document.documentElement.setAttribute("data-theme", "dark");
      themeBtn.textContent = "浅色";
      try { localStorage.setItem("lorebox_theme", "dark"); } catch (e) {}
    }
  });

  drawerToggleBtn.addEventListener("click", function () {
    var hidden = sideDrawer.classList.toggle("collapsed");
    drawerToggleBtn.classList.toggle("active", !hidden);
  });

  // 右侧抽屉 Tab 切换
  var tabBtns = document.querySelectorAll(".drawer-tab");
  function switchDrawerTab(tabName) {
    for (var i = 0; i < tabBtns.length; i++) {
      tabBtns[i].classList.toggle("active", tabBtns[i].getAttribute("data-tab") === tabName);
    }
    document.getElementById("tabEvidence").classList.toggle("active", tabName === "evidence");
    document.getElementById("tabBrowse").classList.toggle("active", tabName === "browse");
    if (sideDrawer.classList.contains("collapsed")) {
      sideDrawer.classList.remove("collapsed");
      drawerToggleBtn.classList.add("active");
    }
  }
  for (var t = 0; t < tabBtns.length; t++) {
    tabBtns[t].addEventListener("click", function () {
      switchDrawerTab(this.getAttribute("data-tab"));
    });
  }

  memoryBtn.addEventListener("click", function () {
    memoryEnabled = !memoryEnabled;
    memoryBtn.classList.toggle("active", memoryEnabled);
    memoryBtn.textContent = memoryEnabled ? "多轮记忆: 开" : "多轮记忆: 关";
  });

  retrievalModeBtn.addEventListener("click", function () {
    neuralMode = !neuralMode;
    retrievalModeBtn.classList.toggle("active", neuralMode);
    retrievalModeBtn.textContent = neuralMode ? "混合语义" : "纯词法";
  });

  clearChatBtn.addEventListener("click", function () {
    solver.abort();
    activeRunSeq++;
    historyTurns = [];
    latestEvidence = [];
    messageList.innerHTML = "";
    welcomeView.hidden = false;
    stopBtn.hidden = true;
    sendBtn.disabled = false;
    optionBar.classList.remove("show");
    optionBar.innerHTML = "";
    renderEvidencePanel([], "已开启新对话，等待检索原文证据");
    promptInput.focus();
  });

  stopBtn.addEventListener("click", function () {
    solver.abort();
    stopBtn.hidden = true;
    sendBtn.disabled = false;
  });

  // 模型健康检查
  async function refreshLlmHealth() {
    var st = await solver.checkHealth();
    llmOnline = !!st.ok;
    if (st.ok) {
      llmStatus.className = "status-pill ready";
      llmStatus.textContent = "🟢 " + (st.model || "本地模型已连接");
    } else if (st.loading) {
      llmStatus.className = "status-pill loading";
      llmStatus.textContent = "⏳ 本地模型加载中...";
      setTimeout(refreshLlmHealth, 2000);
    } else {
      llmStatus.className = "status-pill fallback";
      llmStatus.textContent = "🔴 未连接本地模型";
    }
  }

  // 加载卡带注册表
  async function loadPackRegistry() {
    try {
      var resp = await fetch("./knowledges_index.json", { cache: "no-store" });
      if (!resp.ok) throw new Error("index.json " + resp.status);
      registry = await resp.json();
    } catch (e) {
      registry = { defaultPack: "", packs: [] };
    }

    packSelect.innerHTML = "";
    var packs = registry.packs || [];
    for (var i = 0; i < packs.length; i++) {
      var p = packs[i];
      var opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = (p.icon ? p.icon + " " : "📦 ") + p.name + " (" + p.items + "条)";
      packSelect.appendChild(opt);
    }
    var pureOpt = document.createElement("option");
    pureOpt.value = "";
    pureOpt.textContent = "💬 无卡带 · 纯本地模型对话";
    packSelect.appendChild(pureOpt);

    var savedPack = null;
    try { savedPack = localStorage.getItem("lorebox_active_pack"); } catch (e) {}
    var initialId = (savedPack !== null && (savedPack === "" || packs.some(function (x) { return x.id === savedPack; })))
      ? savedPack
      : (registry.defaultPack || (packs[0] ? packs[0].id : ""));

    packSelect.value = initialId;
    await mountPack(initialId);
  }

  // 热切换知识卡带（无需重启 llama-server）
  async function mountPack(packId) {
    solver.abort();
    activeRunSeq++;
    currentPackId = packId || "";
    try { localStorage.setItem("lorebox_active_pack", currentPackId); } catch (e) {}

    if (!currentPackId) {
      currentManifest = null;
      currentProfile = null;
      currentAnchors = null;
      currentModules = [];
      currentItems = [];
      itemById = Object.create(null);
      lexicalEngine = null;
      packStats.textContent = "纯对话";
      kbCountBadge.textContent = "0";
      await neural.loadPackVectors("", null);
      renderWelcome();
      renderBrowseControls();
      renderEvidencePanel([], "当前为无卡带纯本地模型对话模式");
      return;
    }

    packStats.textContent = "加载中...";
    var packMeta = (registry && registry.packs || []).find(function (x) { return x.id === currentPackId; });
    var packFolder = (packMeta && packMeta.path) ? packMeta.path : currentPackId;
    var base = "./knowledges/" + encodeURIComponent(packFolder);
    try {
      var manifest = await fetch(base + "/manifest.json", { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error("manifest " + r.status);
        return r.json();
      });
      var files = manifest.files || {};
      var kbPromise = fetch(base + "/" + (files.kb || "kb.json")).then(function (r) {
        if (!r.ok) throw new Error("kb.json " + r.status);
        return r.json();
      });
      var profilePromise = files.profile
        ? fetch(base + "/" + files.profile).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
        : Promise.resolve(null);
      var anchorsPromise = files.anchors
        ? fetch(base + "/" + files.anchors).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
        : Promise.resolve(null);

      var loaded = await Promise.all([kbPromise, profilePromise, anchorsPromise]);
      var kbData = loaded[0];
      currentManifest = manifest;
      currentProfile = loaded[1];
      currentAnchors = loaded[2];
      currentModules = kbData.modules || [];
      currentItems = kbData.items || [];
      itemById = Object.create(null);
      for (var i = 0; i < currentItems.length; i++) itemById[currentItems[i].id] = currentItems[i];

      lexicalEngine = createLexicalEngine(currentItems, currentAnchors);

      // 异步加载向量到 Worker
      if (files.embeddings && neural.isModelReady()) {
        var embCfg = manifest.embedding || {};
        var vecUrl = "../knowledges/" + encodeURIComponent(packFolder) + "/" + files.embeddings;
        var vecRes = await neural.loadPackVectors(currentPackId, vecUrl, embCfg.dim || 512, embCfg.queryPrefix);
        if (vecRes.docCount !== currentItems.length && typeof console !== "undefined") {
          console.warn("[LoreBox] 向量行数与知识条目数不一致:", vecRes.docCount, currentItems.length);
        }
      }

      packStats.textContent = currentModules.length + " 模块 · " + currentItems.length + " 条";
      kbCountBadge.textContent = String(currentItems.length);
      renderWelcome();
      renderBrowseControls();
      renderEvidencePanel([], "已挂载「" + manifest.name + "」，等待检索或提问");
    } catch (err) {
      packStats.textContent = "加载失败";
      renderEvidencePanel([], "卡带加载失败：" + (err && err.message ? err.message : String(err)));
    }
  }

  packSelect.addEventListener("change", function () {
    mountPack(this.value);
  });

  if (refreshPacksBtn) {
    refreshPacksBtn.addEventListener("click", async function () {
      refreshPacksBtn.disabled = true;
      await loadPackRegistry();
      refreshPacksBtn.disabled = false;
    });
  }

  function renderWelcome() {
    if (!currentManifest) {
      welcomeBadge.textContent = "纯本地模型对话模式 · 离线零依赖";
      welcomeTitle.textContent = "知匣 LoreBox 本地小模型底座";
      welcomeDesc.textContent = "当前未挂载知识卡带，你可以直接与本地模型进行多轮对话、代码编写或逻辑推理，也可随时在顶部切换挂载任意知识卡带。";
      renderSuggestions([
        "帮我写一个 Linux 巡检脚本，检查磁盘、内存和指定端口占用",
        "用通俗的语言对比一下 Docker Volume 和 Bind Mount 的区别",
        "帮我设计一个 SQLite 离线笔记应用的表结构",
        "解释一下 HTTPS 双向认证（mTLS）的握手流程"
      ]);
      return;
    }
    welcomeBadge.textContent = (currentManifest.icon || "📦") + " 已挂载卡带 · " + currentModules.length + " 模块 / " + currentItems.length + " 条证据";
    welcomeTitle.textContent = currentManifest.name;
    welcomeDesc.textContent = currentManifest.subtitle || "已就绪：支持毫秒级词法 + BGE 语义混合召回、可点击证据溯源与多轮追问。";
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

  // 右侧证据渲染
  function renderItemBodyHtml(it) {
    if (it.stype === "table" && it.headers && it.headers.length && it.cells && it.cells.length) {
      var rows = [];
      for (var j = 0; j < it.cells.length; j++) {
        rows.push('<div class="ev-kv"><b>' + esc(it.headers[j] || ("列" + (j + 1))) + '：</b>' + esc(it.cells[j]) + '</div>');
      }
      return rows.join("");
    }
    if (it.stype === "code") {
      return '<div class="ev-kv"><b>' + esc(it.title || it.sec) + '</b></div><pre><code>' + esc(it.text) + '</code></pre>';
    }
    var txt = it.text || it.title || "";
    return esc(txt.length > 680 ? txt.slice(0, 680) + "..." : txt);
  }

  function renderEvidencePanel(evidenceList, metaText) {
    evMetaBar.textContent = metaText || "";
    evCountBadge.textContent = String(evidenceList ? evidenceList.length : 0);
    if (!evidenceList || !evidenceList.length) {
      evList.innerHTML = '<div class="empty-hint">' + esc(metaText || "暂无命中证据") + '</div>';
      return;
    }
    var html = [];
    for (var i = 0; i < evidenceList.length; i++) {
      var ev = evidenceList[i];
      var it = ev.item || ev;
      var num = ev.evidenceId || (i + 1);
      var fromTxt = ev.from ? (" · " + ev.from) : "";
      var semTxt = ev.semPct ? ('<span class="ev-score">语义 ' + ev.semPct + '%</span>') : "";
      var scoreTxt = ev.score !== undefined ? ('<span class="ev-score">分 ' + ev.score + '</span>') : "";
      html.push(
        '<div class="ev-card" id="ev-card-' + num + '" data-item-id="' + esc(it.id) + '">' +
          '<div class="ev-card-head">' +
            '<div class="ev-badges">' +
              '<span class="ev-num">证据' + num + esc(fromTxt) + '</span>' +
              scoreTxt + semTxt +
            '</div>' +
            '<span class="ev-loc">' + esc((it.mod || "").split("：")[0]) + (it.sec ? (" · " + esc(it.sec.slice(0, 22))) : "") + '</span>' +
          '</div>' +
          '<div class="ev-body">' + renderItemBodyHtml(it) + '</div>' +
          '<div class="ev-card-foot">' +
            '<button type="button" class="msg-act-btn" data-copy-id="' + esc(it.id) + '">复制原文</button>' +
            '<button type="button" class="msg-act-btn" data-jump-mod="' + esc(it.modId) + '" data-jump-id="' + esc(it.id) + '">所属模块</button>' +
          '</div>' +
        '</div>'
      );
    }
    evList.innerHTML = html.join("");
  }

  // 事件委托：证据卡片复制 & 跳转所属模块
  evList.addEventListener("click", function (e) {
    var cp = e.target.closest("[data-copy-id]");
    if (cp) {
      var it = itemById[cp.getAttribute("data-copy-id")];
      if (it) doCopy(it.text || it.title || "", cp);
      return;
    }
    var jp = e.target.closest("[data-jump-mod]");
    if (jp) {
      jumpToModuleItem(jp.getAttribute("data-jump-mod"), jp.getAttribute("data-jump-id"));
    }
  });

  function locateEvidenceCard(evNum) {
    switchDrawerTab("evidence");
    var card = document.getElementById("ev-card-" + evNum);
    if (!card) return;
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.remove("flash");
    void card.offsetWidth;
    card.classList.add("flash");
    setTimeout(function () { card.classList.remove("flash"); }, 1800);
  }

  // 知识库浏览器（按模块轻量按需渲染，彻底告别 2MB 全量 DOM）
  function renderBrowseControls() {
    catPills.innerHTML = "";
    moduleSelect.innerHTML = "";
    browseFilterInput.value = "";
    activeCat = "all";

    if (!currentManifest || !currentModules.length) {
      browseMetaBar.textContent = "未挂载知识卡带";
      browseList.innerHTML = '<div class="empty-hint">请先在顶部选择一个知识卡带。</div>';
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
    var matched = currentItems.filter(function (it) {
      if (modId && it.modId !== modId) return false;
      if (kw && it._allLower.indexOf(kw) === -1) return false;
      return true;
    });
    var limit = 80;
    var shown = matched.slice(0, limit);
    browseMetaBar.textContent = "当前模块共 " + matched.length + " 条" + (matched.length > limit ? ("（仅展示前 " + limit + " 条，可输入关键词过滤）") : "");

    if (!shown.length) {
      browseList.innerHTML = '<div class="empty-hint">无匹配条目</div>';
      return;
    }
    var html = [];
    for (var i = 0; i < shown.length; i++) {
      var it = shown[i];
      html.push(
        '<div class="ev-card" id="br-' + esc(it.id) + '">' +
          '<div class="ev-card-head">' +
            '<span class="ev-loc">' + esc(it.sec || it.title || it.stype) + '</span>' +
            '<span class="ev-score">' + esc(it.stype) + '</span>' +
          '</div>' +
          '<div class="ev-body">' + renderItemBodyHtml(it) + '</div>' +
          '<div class="ev-card-foot">' +
            '<button type="button" class="msg-act-btn" data-copy-id="' + esc(it.id) + '">复制</button>' +
          '</div>' +
        '</div>'
      );
    }
    browseList.innerHTML = html.join("");

    if (highlightItemId) {
      var el = document.getElementById("br-" + highlightItemId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("flash");
        setTimeout(function () { el.classList.remove("flash"); }, 1800);
      }
    }
  }

  function jumpToModuleItem(modId, itemId) {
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
  browseFilterInput.addEventListener("input", function () { renderBrowseItems(); });
  browseList.addEventListener("click", function (e) {
    var cp = e.target.closest("[data-copy-id]");
    if (cp) {
      var it = itemById[cp.getAttribute("data-copy-id")];
      if (it) doCopy(it.text || it.title || "", cp);
    }
  });

  // 右侧独立纯检索框（不触发 LLM，即时查原文）
  async function runQuickSearch(q) {
    if (!lexicalEngine || !q.trim()) return;
    var lex = lexicalEngine.search(q, { maxResults: 15 });
    var list = lex.results.map(function (r, idx) {
      return { evidenceId: idx + 1, from: "词法", score: r.score, item: r.item };
    });
    renderEvidencePanel(list, "纯检索 · 词法 Top " + list.length);

    if (neuralMode && neural.isReady()) {
      var cos = await neural.encodeQueryAndScore(q);
      if (!cos || quickSearchInput.value.trim() !== q.trim()) return;
      var lexAll = lexicalEngine.search(q, { maxResults: currentItems.length });
      var fused = lexicalEngine.fuseWithNeural(q, lexAll, cos, { maxResults: 15 });
      var fList = fused.results.map(function (r, idx) {
        return { evidenceId: idx + 1, from: "混合", score: r.score, semPct: r.semPct, item: r.item };
      });
      renderEvidencePanel(fList, "纯检索 · RRF 混合重排 Top " + fList.length);
    }
  }

  quickSearchInput.addEventListener("input", function () {
    clearTimeout(quickSearchTimer);
    var val = this.value;
    quickSearchTimer = setTimeout(function () { runQuickSearch(val); }, 200);
  });

  // 检测选择题选项条，提供单查选项快捷按钮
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
    var parts = ['<span style="font-size:11.5px;color:var(--text-3)">已识别选项（发送将自动多路检索，也可点单查）：</span>'];
    for (var i = 0; i < parsed.options.length; i++) {
      var op = parsed.options[i];
      parts.push('<button type="button" class="opt-chip" data-opt-q="' + esc(op.text) + '">' + esc(op.key + ". " + op.text.slice(0, 22)) + '</button>');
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

  // 核心发送与流式作答（含 rAF 渲染节流，避免高频 DOM 重排）
  async function sendMessage(overrideText) {
    var raw = (typeof overrideText === "string" ? overrideText : promptInput.value).trim();
    if (!raw) return;

    if (typeof overrideText !== "string") {
      promptInput.value = "";
      autoResize();
      optionBar.classList.remove("show");
    }

    welcomeView.hidden = true;
    solver.abort();
    var mySeq = ++activeRunSeq;

    // 渲染用户气泡
    var userEl = document.createElement("div");
    userEl.className = "msg-user";
    userEl.textContent = raw;
    messageList.appendChild(userEl);

    // 创建 AI 卡片
    var aiEl = document.createElement("div");
    aiEl.className = "msg-ai";
    aiEl.innerHTML =
      '<div class="msg-ai-head">' +
        '<span class="msg-ai-meta">准备中...</span>' +
        '<div class="msg-ai-actions">' +
          '<button type="button" class="msg-act-btn act-retry">重试</button>' +
          '<button type="button" class="msg-act-btn act-copy">复制</button>' +
        '</div>' +
      '</div>' +
      '<div class="neg-alert" hidden>⚠️ 检测到否定/反向问法，请重点核对「错误/禁止/不正确」项</div>' +
      '<div class="msg-ai-body"><div class="thinking-tip">⏳ 正在检索与思考...</div></div>' +
      '<div class="msg-ev-bar" hidden></div>';
    messageList.appendChild(aiEl);
    chatScroll.scrollTop = chatScroll.scrollHeight;

    var metaEl = aiEl.querySelector(".msg-ai-meta");
    var negEl = aiEl.querySelector(".neg-alert");
    var bodyEl = aiEl.querySelector(".msg-ai-body");
    var evBarEl = aiEl.querySelector(".msg-ev-bar");
    var copyBtn = aiEl.querySelector(".act-copy");
    var retryBtn = aiEl.querySelector(".act-retry");
    var finalText = "";

    copyBtn.addEventListener("click", function () { if (finalText) doCopy(finalText, copyBtn); });
    retryBtn.addEventListener("click", function () { sendMessage(raw); });

    // 点击回答中的 [证据k] 或底部证据条定位右侧卡片
    aiEl.addEventListener("click", function (e) {
      var cite = e.target.closest("[data-ev-num]");
      if (cite) {
        locateEvidenceCard(parseInt(cite.getAttribute("data-ev-num"), 10));
      }
    });

    if (!llmOnline) {
      metaEl.textContent = "未连接本地模型服务";
      bodyEl.innerHTML = '<div class="error-tip">未检测到本地推理服务，请先双击运行 <code>LoreBox_启动.bat</code> 等待顶部状态灯变绿。当前仍可使用右侧面板离线检索原文证据。</div>';
      if (lexicalEngine) runQuickSearch(raw);
      return;
    }

    stopBtn.hidden = false;
    sendBtn.disabled = true;

    // rAF 节流渲染器（约 60ms 合并一次 Markdown 渲染）
    var pendingMd = null;
    var rafScheduled = false;
    var lastRenderTs = 0;
    function scheduleRender(mdText, force) {
      finalText = mdText;
      pendingMd = mdText;
      if (force) {
        rafScheduled = false;
        bodyEl.innerHTML = solver.renderMarkdownSafe(pendingMd);
        return;
      }
      if (rafScheduled) return;
      rafScheduled = true;
      requestAnimationFrame(function (now) {
        rafScheduled = false;
        if (now - lastRenderTs < 55 && pendingMd !== null) {
          setTimeout(function () {
            if (mySeq === activeRunSeq && pendingMd !== null) {
              bodyEl.innerHTML = solver.renderMarkdownSafe(pendingMd);
              lastRenderTs = performance.now();
            }
          }, 55);
          return;
        }
        if (pendingMd !== null) {
          bodyEl.innerHTML = solver.renderMarkdownSafe(pendingMd);
          lastRenderTs = now;
        }
      });
    }

    function fillEvidenceBar(evs) {
      latestEvidence = evs || [];
      if (!latestEvidence.length) {
        evBarEl.hidden = true;
        return;
      }
      evBarEl.hidden = false;
      evBarEl.innerHTML = latestEvidence.map(function (ev) {
        var modShort = (ev.item.mod || "").split("：")[0];
        var secShort = (ev.item.sec || ev.item.title || "").slice(0, 16);
        return '<button type="button" class="ev-pill" data-ev-num="' + ev.evidenceId + '">证据' + ev.evidenceId + ' · ' + esc(modShort) + (secShort ? (" " + esc(secShort)) : "") + '</button>';
      }).join("");
    }

    try {
      var recentHist = memoryEnabled ? historyTurns.slice(-2) : [];

      // 分支 A：无卡带纯本地模型对话
      if (!lexicalEngine) {
        metaEl.textContent = "纯本地模型对话 · 生成中...";
        var msgsPure = solver.buildMessages(raw, "qa", null, null, recentHist);
        var donePure = await solver.streamSolve({
          qType: "qa",
          messages: msgsPure,
          onDelta: function (txt, ttft, sec) {
            if (mySeq !== activeRunSeq) return;
            scheduleRender(txt, false);
            metaEl.textContent = "纯本地对话 · 首字 " + ttft.toFixed(1) + "s · " + sec.toFixed(1) + "s";
          }
        });
        if (mySeq !== activeRunSeq) return;
        scheduleRender(donePure.text || "（未返回内容）", true);
        metaEl.textContent = "✅ 完成（纯本地对话） · 首字 " + donePure.ttft.toFixed(1) + "s · 总计 " + donePure.totalSec.toFixed(1) + "s";
        historyTurns.push({ user: raw, assistant: donePure.text || "" });
        return;
      }

      // 分支 B：已挂载卡带 — 判断是否走大题按小问拆路
      var qType = solver.detectQuestionType(raw, modeSelect.value, currentProfile);
      var parsedEssay = (qType === "essay") ? solver.parseEssaySubQuestions(raw) : null;

      if (parsedEssay && parsedEssay.subQuestions && parsedEssay.subQuestions.length >= 2) {
        var subN = parsedEssay.subQuestions.length;
        metaEl.textContent = "已识别 " + subN + " 个小问 · 正在按小问拆路检索...";
        var subRag = await solver.collectSubQuestionRagEvidence(
          parsedEssay,
          lexicalEngine,
          neuralMode ? neural : null,
          currentItems,
          { maxPerSub: 5, anchorsConfig: currentAnchors }
        );
        if (mySeq !== activeRunSeq) return;
        negEl.hidden = !subRag.isNegated;
        fillEvidenceBar(subRag.evidence);
        renderEvidencePanel(subRag.evidence, "按小问拆路 RAG（" + subN + " 问 / " + subRag.evidence.length + " 条去重证据）");

        var doneSub = await solver.solveEssayStepByStep({
          ragResult: subRag,
          profile: currentProfile,
          maxTokensPerSub: 720,
          isStale: function () { return mySeq !== activeRunSeq; },
          onSubStart: function (cur, total) {
            if (mySeq !== activeRunSeq) return;
            metaEl.textContent = "按小问分步作答 · 第 " + cur + "/" + total + " 问...";
          },
          onDelta: function (txt, ttft, sec, cur, total) {
            if (mySeq !== activeRunSeq) return;
            scheduleRender(txt, false);
            metaEl.textContent = "分步作答第 " + cur + "/" + total + " 问 · 首字 " + ttft.toFixed(1) + "s · " + sec.toFixed(1) + "s";
          }
        });
        if (mySeq !== activeRunSeq) return;
        scheduleRender(doneSub.text || "（未返回内容）", true);
        metaEl.textContent = "✅ 完成（" + doneSub.subCount + " 小问分步） · 首字 " + doneSub.ttft.toFixed(1) + "s · 总计 " + doneSub.totalSec.toFixed(1) + "s";
        historyTurns.push({ user: raw, assistant: doneSub.text || "" });
        return;
      }

      // 分支 C：常规单步 RAG（支持选择题多路、报错排查、通用问答与多轮追问）
      metaEl.textContent = "正在检索知识卡带...";
      var ragRes = await solver.collectRagEvidence(
        raw,
        lexicalEngine,
        neuralMode ? neural : null,
        currentItems,
        { maxEvidence: 6, anchorsConfig: currentAnchors }
      );
      if (mySeq !== activeRunSeq) return;
      negEl.hidden = !ragRes.isNegated;
      fillEvidenceBar(ragRes.evidence);
      var pathDesc = ragRes.isOptionMultiPath ? ("选项多路[" + ragRes.queriesUsed.join("+") + "]") : "RRF 混合检索";
      renderEvidencePanel(ragRes.evidence, pathDesc + " · 召回 " + ragRes.evidence.length + " 条证据");

      var msgs = solver.buildMessages(raw, qType, ragRes, currentProfile, recentHist);
      var done = await solver.streamSolve({
        qType: qType,
        messages: msgs,
        onDelta: function (txt, ttft, sec) {
          if (mySeq !== activeRunSeq) return;
          scheduleRender(txt, false);
          metaEl.textContent = pathDesc + " · 首字 " + ttft.toFixed(1) + "s · " + sec.toFixed(1) + "s";
        }
      });
      if (mySeq !== activeRunSeq) return;
      scheduleRender(done.text || "（未返回内容）", true);
      metaEl.textContent = "✅ 完成 · " + pathDesc + " · 首字 " + done.ttft.toFixed(1) + "s · 总计 " + done.totalSec.toFixed(1) + "s";
      historyTurns.push({ user: raw, assistant: done.text || "" });
    } catch (err) {
      if (mySeq !== activeRunSeq) return;
      if (err && err.name === "AbortError") {
        metaEl.textContent = "⏹ 已停止生成";
      } else {
        metaEl.textContent = "⚠️ 推理请求异常";
        bodyEl.innerHTML = '<div class="error-tip">' + esc(err && err.message ? err.message : String(err)) + '</div>';
      }
    } finally {
      if (mySeq === activeRunSeq) {
        stopBtn.hidden = true;
        sendBtn.disabled = false;
      }
    }
  }

  sendBtn.addEventListener("click", function () { sendMessage(); });
  promptInput.addEventListener("input", function () {
    autoResize();
    updateOptionChips(this.value);
  });
  promptInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      promptInput.focus();
      promptInput.select();
    }
  });

  // 启动引导：先初始化 Worker 与健康检查，再挂载默认卡带
  (async function boot() {
    refreshLlmHealth();
    setInterval(refreshLlmHealth, 15000);
    await neural.init();
    await loadPackRegistry();
  })();
})();
