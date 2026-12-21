// LoreBox RAG v0.3.1 — 主线程 Neural Worker 客户端 + 查询级 LRU 缓存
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

    function callWorker(type, payload) {
      return new Promise(function (resolve, reject) {
        if (!worker) {
          reject(new Error("Neural Worker 未初始化"));
          return;
        }
        var id = ++msgSeq;
        pending[id] = { resolve: resolve, reject: reject };
        worker.postMessage({ id: id, type: type, payload: payload });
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
          delete pending[d.id];
          if (d.ok) slot.resolve(d.result);
          else slot.reject(new Error(d.error || "Worker 执行失败"));
        };
        worker.onerror = function (err) {
          modelReady = false;
          vectorsReady = false;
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

    async function loadPackVectors(packId, vectorsUrl, dim, queryPrefix) {
      scoreCache.clear();
      activePackKey = packId || "";
      if (!vectorsUrl || !modelReady) {
        vectorsReady = false;
        if (modelReady) {
          try { await callWorker("LOAD_VECTORS", { vectorsUrl: null }); } catch (e) {}
        }
        return { docCount: 0, dim: dim || 512 };
      }
      var res = await callWorker("LOAD_VECTORS", {
        vectorsUrl: vectorsUrl,
        dim: dim || 512,
        queryPrefix: queryPrefix
      });
      vectorsReady = res && res.docCount > 0;
      return res;
    }

    async function encodeQueryAndScore(queryText) {
      if (!modelReady || !vectorsReady || !queryText) return null;
      var k = activePackKey + "::" + queryText.trim();
      var cached = cacheGet(k);
      if (cached) return cached;
      var scores = await callWorker("ENCODE_ONE", { query: queryText });
      if (scores) cacheSet(k, scores);
      return scores;
    }

    async function encodeBatchAndScore(queries) {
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
        var computed = await callWorker("ENCODE_BATCH", { queries: missQueries });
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
      isModelReady: function () { return modelReady; },
      isReady: function () { return modelReady && vectorsReady; },
      encodeQueryAndScore: encodeQueryAndScore,
      encodeBatchAndScore: encodeBatchAndScore,
      clearCache: function () { scoreCache.clear(); }
    };
  }

  root.createNeuralClient = createNeuralClient;
})(typeof self !== "undefined" ? self : this);
