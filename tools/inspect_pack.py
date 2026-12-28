# -*- coding: utf-8 -*-
"""
LoreBox RAG — 知识库健康检查与向量一致性校验脚本
校验 web/knowledges_index.local.json（不存在时回退 web/knowledges_index.json）中注册的所有知识库：
  1. manifest.json / kb.json / embeddings.int8.bin 完整性
  2. 条目数与 int8 向量行数 100% 严格对齐
  3. 使用本地 BGE ONNX 模型抽检第 0 条文本的编码余弦一致性 (>= 0.90)
"""
import json
import os
import sys
import numpy as np
import onnxruntime as ort

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lorebox_pack import ASSETS_DIR, PACKS_DIR, INDEX_PATH, LOCAL_INDEX_PATH, VOCAB_PATH, ONNX_PATH, load_vocab, encode_texts


def main():
    idx_path = LOCAL_INDEX_PATH if os.path.exists(LOCAL_INDEX_PATH) else INDEX_PATH
    if not os.path.exists(idx_path):
        print(f"[FAIL] 未找到知识库注册表: {idx_path}")
        sys.exit(1)

    with open(idx_path, "r", encoding="utf-8") as f:
        reg = json.load(f)

    packs = reg.get("packs", [])
    print(f"[INFO] 已注册知识库数: {len(packs)} (默认: {reg.get('defaultPack')})")

    vocab = load_vocab(VOCAB_PATH)
    session = ort.InferenceSession(ONNX_PATH, providers=["CPUExecutionProvider"])

    ok_all = True
    for p in packs:
        pid = p["id"]
        pdir = os.path.join(PACKS_DIR, p.get("path", pid))
        m_path = os.path.join(pdir, "manifest.json")
        kb_path = os.path.join(pdir, "kb.json")
        vec_path = os.path.join(pdir, "embeddings.int8.bin")

        if not (os.path.exists(m_path) and os.path.exists(kb_path) and os.path.exists(vec_path)):
            print(f"[FAIL] 知识库 {pid} 缺少核心文件")
            ok_all = False
            continue

        with open(m_path, "r", encoding="utf-8") as f:
            manifest = json.load(f)
        with open(kb_path, "r", encoding="utf-8") as f:
            kb = json.load(f)

        dim = manifest.get("embedding", {}).get("dim", 512)
        items = kb.get("items", [])
        raw_vecs = np.fromfile(vec_path, dtype=np.int8)
        if len(raw_vecs) % dim != 0:
            print(f"[FAIL] 知识库 {pid} 向量字节数非 {dim} 整数倍")
            ok_all = False
            continue
        vecs = raw_vecs.reshape(-1, dim)
        if vecs.shape[0] != len(items):
            print(f"[FAIL] 知识库 {pid} 条目数 ({len(items)}) != 向量行数 ({vecs.shape[0]})")
            ok_all = False
            continue

        # 抽检条目 #0 向量空间一致性
        sample_txt = ((items[0].get("sec") or "") + " " + (items[0].get("text") or "")).strip()
        qvec = encode_texts(session, vocab, [sample_txt], max_len=256)[0]
        stored0 = vecs[0].astype(np.float32) / 127.0
        stored0 = stored0 / (np.linalg.norm(stored0) + 1e-12)
        sim0 = float(np.dot(qvec, stored0))
        status = "OK" if sim0 >= 0.90 else "FAIL"
        if sim0 < 0.90:
            ok_all = False
        print(f"[{status}] 知识库 '{pid}' ({manifest.get('name')}): {len(kb.get('modules', []))} 模块 / {len(items)} 条 / 向量 {vecs.shape} / #0 一致性={sim0:.4f}")

    if not ok_all:
        sys.exit(1)
    print("[ALL PACKS HEALTHY]")


if __name__ == "__main__":
    main()
