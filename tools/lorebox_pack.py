# -*- coding: utf-8 -*-
r"""
LoreBox RAG — 通用一键生成知识库工具链 (lorebox-pack)
将任意本地目录或文档（.md / .txt / .html / .docx / .pdf）转换为标准知识库文件夹：
  knowledges/<知识库名称>/
    ├── manifest.json
    ├── profile.json
    ├── anchors.json         (自动基于词频提取术语初稿)
    ├── kb.json              (结构化切片，带章节面包屑与内容哈希)
    └── embeddings.int8.bin  (离线 BGE-small-zh int8 量化向量，支持增量复用)
自动索引写入 web/knowledges_index.json，保持 knowledges/ 根目录零散落文件。

最简用法：
  直接拖放文件夹到 LoreBox_导入知识库.bat，或运行：
  python tools/lorebox_pack.py <你的文档目录>
"""
import argparse
import collections
import hashlib
import json
import os
import re
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS_DIR = os.path.join(BASE_DIR, "web", "assets")
PACKS_DIR = os.path.join(BASE_DIR, "knowledges")
INDEX_PATH = os.path.join(BASE_DIR, "web", "knowledges_index.json")
LOCAL_INDEX_PATH = os.path.join(BASE_DIR, "web", "knowledges_index.local.json")
VOCAB_PATH = os.path.join(ASSETS_DIR, "vocab.txt")
ONNX_PATH = os.path.join(ASSETS_DIR, "bge_model_quantized.onnx")
DIM = 512
QUERY_PREFIX = "为这个句子生成表示以用于检索相关文章："


def _use_color():
    if not sys.stdout.isatty():
        return False
    if os.name == "nt":
        try:
            os.system("")
        except Exception:
            return False
    return True


_COLOR_ON = _use_color()


def _c(text, code):
    return f"\033[{code}m{text}\033[0m" if _COLOR_ON else text


def load_vocab(path):
    vocab = {}
    with open(path, "r", encoding="utf-8") as f:
        for idx, line in enumerate(f):
            tok = line.rstrip("\r\n")
            if tok:
                vocab[tok] = idx
    return vocab


def is_break_char(o):
    """与 web/js/neural_worker.js 完全同构的断词判断，消除前后端分词漂移。"""
    if 0x4E00 <= o <= 0x9FFF:
        return True
    if 0x3400 <= o <= 0x4DBF:
        return True
    if 0xF900 <= o <= 0xFAFF:
        return True
    if 0x3000 <= o <= 0x303F:
        return True
    if 0xFF00 <= o <= 0xFFEF:
        return True
    if (0x30 <= o <= 0x39) or (0x61 <= o <= 0x7A) or o == 0x5F:
        return False
    return True


def wordpiece_tokenize(text, vocab, max_len=256):
    s = (text or "").lower()
    out = [101]  # [CLS]
    buf = []

    def flush_buf():
        if not buf:
            return
        word = "".join(buf)
        buf.clear()
        if word in vocab:
            out.append(vocab[word])
            return
        start = 0
        n = len(word)
        while start < n and len(out) < max_len - 1:
            end = n
            cur = None
            while start < end:
                sub = word[start:end] if start == 0 else ("##" + word[start:end])
                if sub in vocab:
                    cur = vocab[sub]
                    break
                end -= 1
            if cur is None:
                out.append(100)
                start += 1
            else:
                out.append(cur)
                start = end

    for ch in s:
        o = ord(ch)
        if ch.isspace():
            flush_buf()
        elif is_break_char(o):
            flush_buf()
            if o < 0x20 or o == 0x7F:
                continue
            out.append(vocab.get(ch, 100))
        else:
            buf.append(ch)
        if len(out) >= max_len - 1:
            break
    if len(out) < max_len - 1:
        flush_buf()
    if len(out) > max_len - 1:
        out = out[: max_len - 1]
    out.append(102)  # [SEP]
    return out


def encode_texts(session, vocab, texts, max_len=256):
    import numpy as np
    input_names = [inp.name for inp in session.get_inputs()]
    out_name = session.get_outputs()[0].name
    vecs = []
    for txt in texts:
        ids = wordpiece_tokenize(txt, vocab, max_len=max_len)
        L = len(ids)
        feeds = {
            "input_ids": np.array([ids], dtype=np.int64),
            "attention_mask": np.ones((1, L), dtype=np.int64),
        }
        if "token_type_ids" in input_names:
            feeds["token_type_ids"] = np.zeros((1, L), dtype=np.int64)
        out = session.run([out_name], feeds)[0]
        v = out[0, 0, :DIM].astype(np.float32) if out.ndim == 3 else out[0, :DIM].astype(np.float32)
        v = v / (np.linalg.norm(v) + 1e-12)
        vecs.append(v)
    return np.stack(vecs, axis=0) if vecs else np.zeros((0, DIM), dtype=np.float32)


def read_document_text(path):
    ext = os.path.splitext(path)[1].lower()
    if ext in (".md", ".markdown", ".txt"):
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            return f.read(), ext
    if ext in (".html", ".htm"):
        try:
            from bs4 import BeautifulSoup
        except ImportError:
            raise RuntimeError("解析 .html 需要安装 beautifulsoup4: pip install beautifulsoup4")
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            soup = BeautifulSoup(f.read(), "html.parser")
            for bad in soup(["script", "style"]):
                bad.decompose()
            return soup.get_text("\n"), ".txt"
    if ext == ".docx":
        try:
            import docx
        except ImportError:
            raise RuntimeError("解析 .docx 需要安装 python-docx: pip install python-docx")
        doc = docx.Document(path)
        lines = []
        for p in doc.paragraphs:
            t = p.text.strip()
            if not t:
                continue
            style = (p.style.name or "").lower()
            if "heading 1" in style:
                lines.append(f"# {t}")
            elif "heading 2" in style:
                lines.append(f"## {t}")
            elif "heading 3" in style:
                lines.append(f"### {t}")
            else:
                lines.append(t)
        return "\n\n".join(lines), ".md"
    if ext == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError:
            raise RuntimeError("解析 .pdf 需要安装 pypdf: pip install pypdf")
        reader = PdfReader(path)
        pages = []
        for i, page in enumerate(reader.pages):
            txt = (page.extract_text() or "").strip()
            if txt:
                pages.append(f"## 第 {i + 1} 页\n{txt}")
        return "\n\n".join(pages), ".md"
    return "", ext


def chunk_markdown(raw_text, mod_id, mod_title, max_chars=480, overlap=80):
    """按标题层级、代码块与段落进行结构化语义切片，保留章节面包屑。"""
    lines = raw_text.replace("\r\n", "\n").split("\n")
    headings = []
    chunks = []
    buf = []
    in_code = False
    code_lang = ""
    code_lines = []

    def cur_sec():
        return " > ".join([h[1] for h in headings]) if headings else mod_title

    def flush_buf():
        nonlocal buf
        text = "\n".join(buf).strip()
        buf = []
        if len(text) < 12:
            return
        sec = cur_sec()
        if len(text) <= max_chars:
            chunks.append({"stype": "block", "sec": sec, "title": sec, "text": text})
            return
        start = 0
        while start < len(text):
            end = min(len(text), start + max_chars)
            part = text[start:end].strip()
            if len(part) >= 12:
                chunks.append({"stype": "block", "sec": sec, "title": sec, "text": part})
            if end >= len(text):
                break
            start = max(start + 1, end - overlap)

    for line in lines:
        stripped = line.strip()
        if stripped.startswith("```"):
            if not in_code:
                flush_buf()
                in_code = True
                code_lang = stripped[3:].strip()
                code_lines = []
            else:
                in_code = False
                code_text = "\n".join(code_lines).strip()
                if code_text:
                    sec = cur_sec()
                    chunks.append({
                        "stype": "code",
                        "sec": sec,
                        "title": sec,
                        "text": code_text,
                        "lang": code_lang,
                    })
            continue
        if in_code:
            code_lines.append(line)
            continue

        hm = re.match(r"^(#{1,4})\s+(.+)$", stripped)
        if hm:
            flush_buf()
            level = len(hm.group(1))
            title = hm.group(2).strip()
            while headings and headings[-1][0] >= level:
                headings.pop()
            headings.append((level, title))
            continue

        if not stripped:
            if sum(len(x) for x in buf) >= max_chars * 0.7:
                flush_buf()
            elif buf:
                buf.append("")
        else:
            buf.append(line)

    flush_buf()
    return chunks


def extract_auto_anchors(items, top_k=120):
    """基于词频自动抽取高频英文技术词与 2~4 字中文术语，生成 anchors.json 初稿。"""
    freq = collections.Counter()
    for it in items:
        txt = (it.get("sec", "") + " " + it.get("text", "")).lower()
        for w in set(re.findall(r"[a-z][a-z0-9_.-]{2,20}", txt)):
            freq[w] += 1
        for zw in set(re.findall(r"[\u4e00-\u9fa5]{2,4}", txt)):
            freq[zw] += 1
    n_docs = max(1, len(items))
    domain_dict = [
        w for w, c in freq.most_common(top_k * 2)
        if 2 <= c <= max(3, int(n_docs * 0.35))
    ][:top_k]
    return {
        "schemaVersion": 2,
        "backgroundWords": [],
        "domainDict": domain_dict,
        "synonyms": [],
        "actionConflicts": [],
        "exampleParenHints": [],
        "backgroundAnchorPatterns": [],
        "genericStemNoise": [],
    }


def collect_source_files(input_path):
    supported = {".md", ".markdown", ".txt", ".html", ".htm", ".docx", ".pdf"}
    if os.path.isfile(input_path):
        return [input_path]
    found = []
    for root_dir, _, files in os.walk(input_path):
        for fn in sorted(files):
            if os.path.splitext(fn)[1].lower() in supported:
                found.append(os.path.join(root_dir, fn))
    return found


def make_pack_id(raw_id, display_name):
    if raw_id:
        slug = re.sub(r"[^a-zA-Z0-9_-]", "-", raw_id.strip().lower()).strip("-")
        if slug:
            return slug
    ascii_part = re.sub(r"[^a-zA-Z0-9_-]", "-", (display_name or "").lower())
    ascii_part = re.sub(r"-+", "-", ascii_part).strip("-")
    if len(ascii_part) >= 3:
        return ascii_part[:36]
    short_h = hashlib.sha1((display_name or "pack").encode("utf-8")).hexdigest()[:8]
    return f"pack-{short_h}"


def safe_folder_name(name, fallback):
    cleaned = re.sub(r'[<>:"/\\|?*]+', "_", (name or "").strip()).strip(". ")
    return cleaned or fallback


def sync_knowledge_index():
    """自动扫描根目录 knowledges/*/manifest.json 并刷新 web/knowledges_index.local.json（不污染 Git 追踪的 web/knowledges_index.json）"""
    os.makedirs(PACKS_DIR, exist_ok=True)
    read_path = LOCAL_INDEX_PATH if os.path.exists(LOCAL_INDEX_PATH) else INDEX_PATH
    old_default = ""
    old_order = []
    if os.path.exists(read_path):
        try:
            with open(read_path, "r", encoding="utf-8") as f:
                old_reg = json.load(f)
            old_default = old_reg.get("defaultPack", "")
            old_order = [p.get("id") for p in old_reg.get("packs", []) if p.get("id")]
        except Exception:
            pass

    found = {}
    for entry_name in sorted(os.listdir(PACKS_DIR)):
        pdir = os.path.join(PACKS_DIR, entry_name)
        mpath = os.path.join(pdir, "manifest.json")
        if not os.path.isdir(pdir) or not os.path.isfile(mpath):
            continue
        try:
            with open(mpath, "r", encoding="utf-8") as f:
                mf = json.load(f)
            pid = mf.get("id") or entry_name
            stats = mf.get("stats", {})
            found[pid] = {
                "id": pid,
                "name": mf.get("name", pid),
                "subtitle": mf.get("subtitle", ""),
                "icon": mf.get("icon", "📚"),
                "mode": mf.get("mode", "qa"),
                "modules": int(stats.get("modules", 0)),
                "items": int(stats.get("items", 0)),
                "path": entry_name,
            }
        except Exception:
            continue

    ordered = []
    for pid in old_order:
        if pid in found:
            ordered.append(found.pop(pid))
    for pid in sorted(found.keys()):
        ordered.append(found[pid])

    valid_ids = {p["id"] for p in ordered}
    default_pack = old_default if old_default in valid_ids else (ordered[0]["id"] if ordered else "")
    reg = {"schemaVersion": 2, "defaultPack": default_pack, "packs": ordered}
    with open(LOCAL_INDEX_PATH, "w", encoding="utf-8", newline="\n") as f:
        json.dump(reg, f, ensure_ascii=False, indent=2)
    return reg


def main():
    parser = argparse.ArgumentParser(description="LoreBox RAG 通用知识库一键打包工具")
    parser.add_argument("source", nargs="?", default="", help="源文档文件或文件夹路径（位置参数，可替代 --input）")
    parser.add_argument("--input", "-i", default="", help="源文档文件或文件夹路径")
    parser.add_argument("--id", default="", help="知识库英文 ID（可省略，默认按名称自动生成）")
    parser.add_argument("--name", "-n", default="", help="知识库中文显示名称（可省略，默认取文件/文件夹名）")
    parser.add_argument("--subtitle", default="", help="知识库副标题说明")
    parser.add_argument("--icon", default="📚", help="知识库图标 Emoji")
    parser.add_argument("--mode", default="qa", choices=["qa", "study"], help="默认工作模式: qa 或 study")
    parser.add_argument("--chunk-size", type=int, default=480, help="单条切片最大字符数（默认 480）")
    parser.add_argument("--sync-only", action="store_true", help="仅扫描 knowledges/ 目录并刷新 web/knowledges_index.local.json")
    args = parser.parse_args()

    if args.sync_only:
        reg = sync_knowledge_index()
        print(_c(f"[完成] 已自动同步 web/knowledges_index.local.json，共发现 {len(reg['packs'])} 个知识库", "32"))
        return

    try:
        import numpy as np
        import onnxruntime as ort
    except ImportError as e:
        print(_c(f"[错误] 缺少核心依赖 ({e})，请先执行：pip install -r requirements.txt", "31"))
        sys.exit(1)

    input_path = (args.input or args.source or "").strip().strip('"')
    if not input_path:
        print(_c("[错误] 请提供源文档或文件夹路径，或直接拖放到 LoreBox_导入知识库.bat", "31"))
        sys.exit(1)

    base_label = os.path.splitext(os.path.basename(os.path.normpath(input_path)))[0] or "未命名知识库"
    pack_name = args.name.strip() or base_label
    pack_id = make_pack_id(args.id, pack_name)
    folder_name = safe_folder_name(pack_name, pack_id)
    args.name = pack_name

    files = collect_source_files(input_path)
    if not files:
        print(_c(f"[错误] 未在 {input_path} 找到支持的文档 (.md/.txt/.html/.docx/.pdf)", "31"))
        sys.exit(1)

    pack_dir = os.path.join(PACKS_DIR, folder_name)
    os.makedirs(pack_dir, exist_ok=True)

    # 加载已有向量哈希缓存以支持增量编码
    old_hash_to_vec = {}
    old_kb_path = os.path.join(pack_dir, "kb.json")
    old_vec_path = os.path.join(pack_dir, "embeddings.int8.bin")
    if os.path.exists(old_kb_path) and os.path.exists(old_vec_path):
        try:
            with open(old_kb_path, "r", encoding="utf-8") as f:
                old_kb = json.load(f)
            old_vecs = np.fromfile(old_vec_path, dtype=np.int8).reshape(-1, DIM)
            old_items = old_kb.get("items", [])
            if len(old_items) == old_vecs.shape[0]:
                for idx, it in enumerate(old_items):
                    h = it.get("hash")
                    if h:
                        old_hash_to_vec[h] = old_vecs[idx]
        except Exception:
            pass

    modules = []
    items = []
    uid = 0

    for f_idx, fpath in enumerate(files):
        base_name = os.path.splitext(os.path.basename(fpath))[0]
        mod_id = f"mod-{f_idx + 1}"
        mod_title = f"文档 {f_idx + 1}：{base_name}"
        try:
            raw_text, _ = read_document_text(fpath)
        except RuntimeError as e:
            print(f"[错误] {e}")
            sys.exit(1)
        if not raw_text.strip():
            continue
        raw_chunks = chunk_markdown(raw_text, mod_id, mod_title, max_chars=args.chunk_size)
        for ch in raw_chunks:
            embed_input = (ch["sec"] + " " + ch["text"]).strip()
            h = hashlib.sha256(embed_input.encode("utf-8")).hexdigest()[:16]
            item_obj = {
                "id": f"kb-{uid}",
                "modId": mod_id,
                "cat": "docs",
                "mod": mod_title,
                "sec": ch["sec"],
                "stype": ch["stype"],
                "title": ch["title"],
                "text": ch["text"],
                "hash": h,
            }
            if ch.get("lang"):
                item_obj["lang"] = ch["lang"]
            items.append(item_obj)
            uid += 1

        modules.append({
            "id": mod_id,
            "code": f"文档 {f_idx + 1}",
            "name": base_name,
            "title": mod_title,
            "cat": "docs",
            "badge": "文档",
            "summary": os.path.basename(fpath),
            "itemCount": len(raw_chunks),
        })

    if not items:
        print(_c("[错误] 切片结果为空，请检查源文档内容", "31"))
        sys.exit(1)

    # 增量 BGE 编码
    need_encode_indices = []
    need_encode_texts = []
    final_vecs = np.zeros((len(items), DIM), dtype=np.int8)

    for idx, it in enumerate(items):
        if it["hash"] in old_hash_to_vec:
            final_vecs[idx] = old_hash_to_vec[it["hash"]]
        else:
            need_encode_indices.append(idx)
            need_encode_texts.append((it["sec"] + " " + it["text"]).strip())

    reused = len(items) - len(need_encode_indices)
    print(_c(f"[信息] 共切片 {len(items)} 条（来自 {len(modules)} 个文档），增量复用 {reused} 条，需新编码 {len(need_encode_indices)} 条", "36"))

    if need_encode_indices:
        vocab = load_vocab(VOCAB_PATH)
        session = ort.InferenceSession(ONNX_PATH, providers=["CPUExecutionProvider"])
        new_f32 = encode_texts(session, vocab, need_encode_texts, max_len=256)
        new_i8 = np.clip(np.rint(new_f32 * 127.0), -127, 127).astype(np.int8)
        for j, idx in enumerate(need_encode_indices):
            final_vecs[idx] = new_i8[j]

    vec_out_path = os.path.join(pack_dir, "embeddings.int8.bin")
    final_vecs.tofile(vec_out_path)
    with open(vec_out_path, "rb") as vf:
        vec_sha = hashlib.sha256(vf.read()).hexdigest()[:16]

    # 写 kb.json
    with open(os.path.join(pack_dir, "kb.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump({"schemaVersion": 2, "packId": pack_id, "modules": modules, "items": items}, f, ensure_ascii=False, separators=(",", ":"))

    # 若 anchors.json / profile.json 不存在则生成初稿（避免覆盖用户手工微调）
    anchors_path = os.path.join(pack_dir, "anchors.json")
    if not os.path.exists(anchors_path):
        with open(anchors_path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(extract_auto_anchors(items), f, ensure_ascii=False, indent=2)

    profile_path = os.path.join(pack_dir, "profile.json")
    if not os.path.exists(profile_path):
        profile = {
            "schemaVersion": 2,
            "rolePrompt": f"你是《{args.name}》专属本地知识库助手。请严格依据检索到的【参考证据】简洁、准确地用中文作答。",
            "coreRules": [
                "1. 优先严格依据【参考证据】作答，关键事实、数字、命令或定义忠实原文并标注 `[证据k]`。",
                "2. 若【参考证据】未覆盖该问题，请在第一行注明「⚠️ 知识库未直接命中，以下基于通用知识推理：」再回答。",
                "3. 严禁编造证据中未出现的参数或数据。"
            ],
            "essayRules": [
                "【综合分析作答准则】",
                "A. 按提问要点分条回应，先给结论再展开细节。",
                "B. 涉及命令/代码优先引用【参考证据】原文。"
            ],
            "enableStudyPipeline": args.mode == "study",
            "suggestedPrompts": [f"总结《{args.name}》的核心内容框架"],
        }
        with open(profile_path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(profile, f, ensure_ascii=False, indent=2)

    manifest = {
        "schemaVersion": 2,
        "id": pack_id,
        "name": args.name,
        "subtitle": args.subtitle or f"由 lorebox-pack 自动构建（{len(modules)} 个文档 / {len(items)} 条切片）",
        "version": "1.0.0",
        "icon": args.icon,
        "mode": args.mode,
        "language": "zh",
        "embedding": {
            "model": "bge-small-zh",
            "dim": DIM,
            "quant": "int8",
            "queryPrefix": QUERY_PREFIX,
            "rows": len(items),
            "sha256Prefix": vec_sha,
        },
        "files": {
            "kb": "kb.json",
            "embeddings": "embeddings.int8.bin",
            "profile": "profile.json",
            "anchors": "anchors.json",
        },
        "categories": [{"id": "all", "label": f"全部 ({len(modules)})"}],
        "stats": {"modules": len(modules), "items": len(items)},
    }
    with open(os.path.join(pack_dir, "manifest.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    # 同步刷新 web/knowledges_index.local.json 运行时注册表
    sync_knowledge_index()

    print(_c(f"[完成] 知识库构建完成: knowledges/{folder_name}/ ({len(items)} 条, SHA256={vec_sha})", "32"))
    print(_c("[完成] 已自动注册到 web/knowledges_index.local.json，刷新浏览器即可热切换！", "32"))


if __name__ == "__main__":
    main()
