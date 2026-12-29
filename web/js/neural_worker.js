// LoreBox RAG — Web Worker 离线 BGE 向量检索运行时
// 在独立线程执行 ONNX WASM SIMD 推理与 int8 矩阵点积，不阻塞 UI 主线程，支持知识库向量热切换
/* global importScripts, ort */
"use strict";

importScripts("../assets/ort.wasm.min.js");

var ready = false;
var session = null;
var wpTokenize = null;
var docVecsI8 = null;
var docCount = 0;
var dim = 512;
var queryPrefix = "为这个句子生成表示以用于检索相关文章：";
var cancelledIds = new Set();
var currentGeneration = 0;
var activeVectorAbort = null;
var encodeChain = Promise.resolve();

function buildWordPieceTokenizer(vocabText) {
  var vocab = Object.create(null);
  var lines = vocabText.split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var tok = lines[i];
    if (tok !== "") vocab[tok] = i;
  }

  function isBreakChar(o) {
    if (o >= 0x4e00 && o <= 0x9fff) return true;
    if (o >= 0x3400 && o <= 0x4dbf) return true;
    if (o >= 0xf900 && o <= 0xfaff) return true;
    if (o >= 0x3000 && o <= 0x303f) return true;
    if (o >= 0xff00 && o <= 0xffef) return true;
    if ((o >= 0x30 && o <= 0x39) || (o >= 0x61 && o <= 0x7a) || o === 0x5f) return false;
    return true;
  }

  return function tokenize(text, maxLen) {
    maxLen = maxLen || 128;
    var s = (text || "").toLowerCase();
    var out = [101]; // [CLS]
    var buf = "";

    function flushBuf() {
      if (!buf) return;
      var w = buf;
      buf = "";
      if (vocab[w] !== undefined) {
        out.push(vocab[w]);
        return;
      }
      var start = 0;
      var wlen = w.length;
      while (start < wlen && out.length < maxLen - 1) {
        var end = wlen;
        var cur = null;
        while (start < end) {
          var sub = start === 0 ? w.slice(start, end) : ("##" + w.slice(start, end));
          if (vocab[sub] !== undefined) {
            cur = vocab[sub];
            break;
          }
          end--;
        }
        if (cur === null) {
          out.push(100);
          start++;
        } else {
          out.push(cur);
          start = end;
        }
      }
    }

    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      var o = s.charCodeAt(i);
      if (/\s/.test(ch)) {
        flushBuf();
      } else if (isBreakChar(o)) {
        flushBuf();
        if (o < 0x20 || o === 0x7f) continue;
        out.push(vocab[ch] !== undefined ? vocab[ch] : 100);
      } else {
        buf += ch;
      }
      if (out.length >= maxLen - 1) break;
    }
    if (out.length < maxLen - 1) flushBuf();
    if (out.length > maxLen - 1) out = out.slice(0, maxLen - 1);
    out.push(102); // [SEP]
    return out;
  };
}

async function initModel(payload) {
  if (ready && session) return { ok: true };
  var assetsBase = (payload && payload.assetsBase) || "../assets";
  var res = await Promise.all([
    fetch(assetsBase + "/vocab.txt").then(function (r) { if (!r.ok) throw new Error("vocab.txt " + r.status); return r.text(); }),
    fetch(assetsBase + "/ort-wasm-simd.wasm").then(function (r) { if (!r.ok) throw new Error("wasm " + r.status); return r.arrayBuffer(); }),
    fetch(assetsBase + "/bge_model_quantized.onnx").then(function (r) { if (!r.ok) throw new Error("onnx " + r.status); return r.arrayBuffer(); })
  ]);

  wpTokenize = buildWordPieceTokenizer(res[0]);
  var wasmBlobUrl = URL.createObjectURL(new Blob([res[1]], { type: "application/wasm" }));
  try {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.simd = true;
    ort.env.wasm.wasmPaths = {
      "ort-wasm.wasm": wasmBlobUrl,
      "ort-wasm-simd.wasm": wasmBlobUrl,
      "ort-wasm-threaded.wasm": wasmBlobUrl,
      "ort-wasm-simd-threaded.wasm": wasmBlobUrl
    };
    session = await ort.InferenceSession.create(new Uint8Array(res[2]), {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all"
    });
    ready = true;
  } finally {
    try { URL.revokeObjectURL(wasmBlobUrl); } catch (e) {}
  }
  return { ok: true };
}

async function loadVectors(payload) {
  var gen = (payload && typeof payload.generation === "number")
    ? payload.generation
    : (currentGeneration + 1);
  if (gen < currentGeneration) {
    return { docCount: 0, dim: dim, stale: true, generation: gen };
  }
  currentGeneration = gen;
  docVecsI8 = null;
  docCount = 0;
  if (activeVectorAbort) {
    try { activeVectorAbort.abort(); } catch (e) {}
    activeVectorAbort = null;
  }
  if (!payload || !payload.vectorsUrl) {
    return { docCount: 0, dim: dim, generation: gen };
  }
  var nextDim = payload.dim !== undefined ? Number(payload.dim) : 512;
  if (!isFinite(nextDim) || Math.floor(nextDim) !== nextDim || nextDim < 16 || nextDim > 4096) {
    throw new Error("无效的向量维度：" + String(payload.dim));
  }
  var nextPrefix = typeof payload.queryPrefix === "string" ? payload.queryPrefix : "为这个句子生成表示以用于检索相关文章：";
  var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
  activeVectorAbort = ctrl;
  try {
    var fetchOpts = ctrl ? { signal: ctrl.signal } : undefined;
    var resp = await fetch(payload.vectorsUrl, fetchOpts);
    if (!resp.ok) throw new Error("vectors " + resp.status);
    var buf = await resp.arrayBuffer();
    if (gen !== currentGeneration) {
      return { docCount: 0, dim: nextDim, stale: true, generation: gen };
    }
    if (buf.byteLength <= 0 || buf.byteLength % nextDim !== 0) {
      throw new Error("向量文件字节数（" + buf.byteLength + "）与维度（" + nextDim + "）不匹配");
    }
    dim = nextDim;
    queryPrefix = nextPrefix;
    docVecsI8 = new Int8Array(buf);
    docCount = Math.floor(docVecsI8.length / dim);
    return { docCount: docCount, dim: dim, generation: gen };
  } catch (err) {
    if (gen !== currentGeneration || (err && err.name === "AbortError")) {
      return { docCount: 0, dim: nextDim, stale: true, generation: gen };
    }
    throw err;
  } finally {
    if (activeVectorAbort === ctrl) activeVectorAbort = null;
  }
}

function enqueueEncode(fn) {
  var next = encodeChain.then(fn, fn);
  encodeChain = next.then(function () {}, function () {});
  return next;
}

async function encodeAndScore(queryText) {
  if (!ready || !session || !wpTokenize || !docVecsI8 || docCount === 0) return null;
  var idsArr = wpTokenize(queryPrefix + queryText, 128);
  var L = idsArr.length;
  var ids = new BigInt64Array(L);
  var mask = new BigInt64Array(L);
  var tti = new BigInt64Array(L);
  for (var i = 0; i < L; i++) {
    ids[i] = BigInt(idsArr[i]);
    mask[i] = 1n;
    tti[i] = 0n;
  }
  var feeds = {
    input_ids: new ort.Tensor("int64", ids, [1, L]),
    attention_mask: new ort.Tensor("int64", mask, [1, L])
  };
  if (session.inputNames && session.inputNames.indexOf("token_type_ids") !== -1) {
    feeds.token_type_ids = new ort.Tensor("int64", tti, [1, L]);
  }
  var outputs = await session.run(feeds);
  var data = outputs[session.outputNames[0]].data;
  if (!data || data.length < dim) {
    throw new Error("模型输出维度（" + (data ? data.length : 0) + "）小于向量维度（" + dim + "）");
  }
  var qVec = new Float32Array(dim);
  var normSq = 0;
  for (var d = 0; d < dim; d++) {
    var v = data[d];
    qVec[d] = v;
    normSq += v * v;
  }
  var invNorm = 1.0 / (Math.sqrt(normSq) + 1e-12);
  for (var d2 = 0; d2 < dim; d2++) qVec[d2] *= invNorm;

  var scores = new Float32Array(docCount);
  var invScale = 1.0 / 127.0;
  for (var n = 0; n < docCount; n++) {
    var base = n * dim;
    var dot = 0.0;
    for (var k = 0; k < dim; k++) {
      dot += docVecsI8[base + k] * qVec[k];
    }
    scores[n] = dot * invScale;
  }
  return scores;
}

self.onmessage = async function (ev) {
  var msg = ev.data || {};
  var id = msg.id;
  try {
    if (msg.type === "CANCEL") {
      var targetId = msg.payload && msg.payload.targetId;
      if (targetId) cancelledIds.add(targetId);
      return;
    }
    if (msg.type === "INIT") {
      var r1 = await initModel(msg.payload);
      self.postMessage({ id: id, ok: true, result: r1 });
    } else if (msg.type === "LOAD_VECTORS") {
      var r2 = await loadVectors(msg.payload);
      self.postMessage({ id: id, ok: true, result: r2 });
    } else if (msg.type === "ENCODE_ONE") {
      if (cancelledIds.has(id)) {
        cancelledIds.delete(id);
        return;
      }
      var expectedGenOne = (msg.payload && typeof msg.payload.expectedGeneration === "number")
        ? msg.payload.expectedGeneration
        : null;
      var sc = await enqueueEncode(function () {
        if (cancelledIds.has(id)) return null;
        if (expectedGenOne !== null && expectedGenOne !== currentGeneration) return null;
        return encodeAndScore(msg.payload.query);
      });
      if (cancelledIds.has(id)) {
        cancelledIds.delete(id);
        return;
      }
      if (expectedGenOne !== null && expectedGenOne !== currentGeneration) {
        self.postMessage({ id: id, ok: true, result: null });
        return;
      }
      if (sc) {
        self.postMessage({ id: id, ok: true, result: sc }, [sc.buffer]);
      } else {
        self.postMessage({ id: id, ok: true, result: null });
      }
    } else if (msg.type === "ENCODE_BATCH") {
      var qs = msg.payload.queries || [];
      var expectedGenBatch = (msg.payload && typeof msg.payload.expectedGeneration === "number")
        ? msg.payload.expectedGeneration
        : null;
      var batchRes = await enqueueEncode(async function () {
        var out = [];
        var transfers = [];
        for (var i = 0; i < qs.length; i++) {
          if (cancelledIds.has(id)) return { cancelled: true };
          if (expectedGenBatch !== null && expectedGenBatch !== currentGeneration) return { stale: true };
          var s = await encodeAndScore(qs[i]);
          if (cancelledIds.has(id)) return { cancelled: true };
          if (expectedGenBatch !== null && expectedGenBatch !== currentGeneration) return { stale: true };
          out.push(s);
          if (s) transfers.push(s.buffer);
        }
        return { out: out, transfers: transfers };
      });
      if (cancelledIds.has(id) || (batchRes && batchRes.cancelled)) {
        cancelledIds.delete(id);
        return;
      }
      if (!batchRes || batchRes.stale || (expectedGenBatch !== null && expectedGenBatch !== currentGeneration)) {
        self.postMessage({ id: id, ok: true, result: null });
        return;
      }
      self.postMessage({ id: id, ok: true, result: batchRes.out }, batchRes.transfers);
    } else {
      self.postMessage({ id: id, ok: false, error: "Unknown worker command: " + msg.type });
    }
  } catch (err) {
    cancelledIds.delete(id);
    self.postMessage({ id: id, ok: false, error: err && err.message ? err.message : String(err) });
  }
};
