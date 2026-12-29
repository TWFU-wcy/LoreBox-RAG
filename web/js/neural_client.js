// LoreBox RAG — 主线程 Neural Worker 客户端 + 查询级 LRU 缓存
// 彻底消除列表检索与 AI RAG 之间的重复 BGE 编码，支持知识库向量秒级热切换
(function (root) {
  "use strict";

  function createNeuralClient(opts) {
    opts = opts || {};
    var workerUrl = opts.workerUrl || "./js/neural_worker.js";
    var onStatusChange = opts.onStatusChange || function () {};

    var worker = null;
    var modelReady = false;
    var vectorsReady = false;
    var activePackKey = "";
    var msgSeq = 0;
    var loadSeq = 0;
    var pending = Object.create(null);

    // LRU 缓存：同一知识库下的重复查询（如列表重排 + AI 求解）直接命中 0ms 返回
    var scoreCache = new Map();
    var MAX_CACHE = 64;

    function cacheGet(key) {
      if (!scoreCache.has(key)) return null;
      var val = scoreCache.get(key);
      scoreCache.delete(key);
      scoreCache.set(key, val);
      return val;
    }

    function cacheSet(key, val) {
      if (scoreCache.size >= MAX_CACHE) {
        var oldest = scoreCache.keys().next().value;
        scoreCache.delete(oldest);
      }
      scoreCache.set(key, val);
    }

    function makeAbortError() {
      var ae = new Error("Aborted");
      ae.name = "AbortError";
      return ae;
    }

    function rejectAllPending(err) {
      var keys = Object.keys(pending);
      for (var i = 0; i < keys.length; i++) {
        var slot = pending[keys[i]];
        delete pending[keys[i]];
        if (slot) {
          if (slot.timer) clearTimeout(slot.timer);
          if (slot.cleanupAbort) slot.cleanupAbort();
          slot.reject(err);
        }
      }
    }

    function callWorker(type, payload, timeoutMs, signal) {
      return new Promise(function (resolve, reject) {
        if (signal && signal.aborted) {
          reject(makeAbortError());
          return;
        }
        if (!worker) {
          reject(new Error("语义引擎未初始化"));
          return;
        }
        var id = ++msgSeq;
        var timer = null;
        var onAbort = null;
        function cleanupAbort() {
          if (signal && onAbort) {
            signal.removeEventListener("abort", onAbort);
            onAbort = null;
          }
        }
        if (timeoutMs && timeoutMs > 0) {
          timer = setTimeout(function () {
            if (!pending[id]) return;
            delete pending[id];
            cleanupAbort();
            var te = new Error("语义编码超时");
            te.name = "TimeoutError";
            reject(te);
          }, timeoutMs);
        }
        if (signal) {
          onAbort = function () {
            if (!pending[id]) return;
            delete pending[id];
            if (timer) clearTimeout(timer);
            cleanupAbort();
            try { worker.postMessage({ id: 0, type: "CANCEL", payload: { targetId: id } }); } catch (e) {}
            reject(makeAbortError());
          };
          signal.addEventListener("abort", onAbort, { once: true });
        }
        pending[id] = { resolve: resolve, reject: reject, timer: timer, cleanupAbort: cleanupAbort };
        try {
          worker.postMessage({ id: id, type: type, payload: payload });
        } catch (err) {
          if (timer) clearTimeout(timer);
          cleanupAbort();
          delete pending[id];
          reject(err);
        }
      });
    }

    async function init() {
      try {
        onStatusChange("loading", "BGE 语义引擎加载中...");
        if (typeof Worker === "undefined" || typeof WebAssembly === "undefined") {
          throw new Error("浏览器不支持 Web Worker 或 WebAssembly");
        }
        worker = new Worker(workerUrl);
        worker.onmessage = function (ev) {
          var d = ev.data || {};
          var slot = pending[d.id];
          if (!slot) return;
          if (slot.timer) clearTimeout(slot.timer);
          if (slot.cleanupAbort) slot.cleanupAbort();
          delete pending[d.id];
          if (d.ok) slot.resolve(d.result);
          else slot.reject(new Error(d.error || "语义引擎执行失败"));
        };
        worker.onerror = function (err) {
          modelReady = false;
          vectorsReady = false;
          rejectAllPending(new Error("语义引擎异常退出，已降级为词法检索"));
          onStatusChange("fallback", "词法兜底模式");
          if (typeof console !== "undefined" && console.warn) {
            console.warn("[NeuralWorker Error]", err);
          }
        };
        await callWorker("INIT", { assetsBase: "../assets" });
        modelReady = true;
        onStatusChange("ready", "BGE 语义就绪");
        return true;
      } catch (err) {
        modelReady = false;
        vectorsReady = false;
        onStatusChange("fallback", "词法兜底模式");
        if (typeof console !== "undefined" && console.warn) {
          console.warn("[NeuralClient Fallback]", err);
        }
        return false;
      }
    }

    async function clearVectors() {
      scoreCache.clear();
      vectorsReady = false;
      activePackKey = "";
      if (modelReady) {
        try { await callWorker("LOAD_VECTORS", { vectorsUrl: null }, 5000); } catch (e) {}
      }
    }

    async function loadPackVectors(packId, vectorsUrl, dim, queryPrefix) {
      var mySeq = ++loadSeq;
      scoreCache.clear();
      activePackKey = packId || "";
      if (!vectorsUrl || !modelReady) {
        vectorsReady = false;
        if (modelReady) {
          try { await callWorker("LOAD_VECTORS", { vectorsUrl: null }, 5000); } catch (e) {}
        }
        return { docCount: 0, dim: dim || 512, stale: mySeq !== loadSeq };
      }
      var res = await callWorker("LOAD_VECTORS", {
        vectorsUrl: vectorsUrl,
        dim: dim || 512,
        queryPrefix: queryPrefix
      }, 20000);
      if (mySeq !== loadSeq) {
        return { docCount: 0, dim: dim || 512, stale: true };
      }
      vectorsReady = !!(res && res.docCount > 0);
      return res;
    }

    async function encodeQueryAndScore(queryText, optsArg) {
      var signal = (optsArg && optsArg.signal) || null;
      if (signal && signal.aborted) throw makeAbortError();
      if (!modelReady || !vectorsReady || !queryText) return null;
      var k = activePackKey + "::" + queryText.trim();
      var cached = cacheGet(k);
      if (cached) return cached;
      var scores = await callWorker("ENCODE_ONE", { query: queryText }, 15000, signal);
      if (signal && signal.aborted) throw makeAbortError();
      if (scores) cacheSet(k, scores);
      return scores;
    }

    async function encodeBatchAndScore(queries, optsArg) {
      var signal = (optsArg && optsArg.signal) || null;
      if (signal && signal.aborted) throw makeAbortError();
      if (!modelReady || !vectorsReady || !queries || !queries.length) return null;
      var result = new Array(queries.length);
      var missIndices = [];
      var missQueries = [];
      for (var i = 0; i < queries.length; i++) {
        var k = activePackKey + "::" + String(queries[i] || "").trim();
        var hit = cacheGet(k);
        if (hit) {
          result[i] = hit;
        } else {
          missIndices.push(i);
          missQueries.push(queries[i]);
        }
      }
      if (missQueries.length > 0) {
        var computed = await callWorker("ENCODE_BATCH", { queries: missQueries }, 20000, signal);
        if (signal && signal.aborted) throw makeAbortError();
        for (var j = 0; j < missIndices.length; j++) {
          var idx = missIndices[j];
          var sc = computed ? computed[j] : null;
          result[idx] = sc;
          if (sc) cacheSet(activePackKey + "::" + String(queries[idx] || "").trim(), sc);
        }
      }
      return result;
    }

    return {
      init: init,
      loadPackVectors: loadPackVectors,
      clearVectors: clearVectors,
      isModelReady: function () { return modelReady; },
      isReady: function () { return modelReady && vectorsReady; },
      encodeQueryAndScore: encodeQueryAndScore,
      encodeBatchAndScore: encodeBatchAndScore,
      clearCache: function () { scoreCache.clear(); }
    };
  }

  root.createNeuralClient = createNeuralClient;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { createNeuralClient: createNeuralClient };
  }
})(typeof self !== "undefined" ? self : this);
