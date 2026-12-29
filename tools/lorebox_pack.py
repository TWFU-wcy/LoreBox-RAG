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


def _escape_md_cell(text):
    return re.sub(r"\s+", " ", (text or "").replace("|", r"\|")).strip()


def _rows_to_markdown_table(rows):
    """将二维单元格数组转为标准 Markdown 管道表格。"""
    cleaned = []
    max_cols = 0
    for r in rows:
        cells = [_escape_md_cell(c) for c in r]
        if any(cells):
            cleaned.append(cells)
            if len(cells) > max_cols:
                max_cols = len(cells)
    if not cleaned or max_cols == 0:
        return ""
    norm = [r + [""] * (max_cols - len(r)) for r in cleaned]
    header = "| " + " | ".join(norm[0]) + " |"
    sep = "| " + " | ".join(["---"] * max_cols) + " |"
    body = ["| " + " | ".join(r) + " |" for r in norm[1:]]
    return "\n".join([header, sep] + body)


def _html_to_markdown(html_text):
    from bs4 import BeautifulSoup, NavigableString, Tag

    soup = BeautifulSoup(html_text, "html.parser")
    for bad in soup(["script", "style", "noscript"]):
        bad.decompose()

    blocks = []

    def detect_code_lang(tag):
        for target in (tag, tag.find("code")):
            if not target or not isinstance(target, Tag):
                continue
            classes = target.get("class") or []
            for cls in classes:
                m = re.match(r"^(?:language|lang)-([a-zA-Z0-9_+-]+)$", str(cls))
                if m:
                    return m.group(1)
        return ""

    def table_to_md(tbl_tag):
        rows = []
        for tr in tbl_tag.find_all("tr"):
            cells = [cell.get_text(" ", strip=True) for cell in tr.find_all(["th", "td"], recursive=False)]
            if cells:
                rows.append(cells)
        return _rows_to_markdown_table(rows)

    def walk(node):
        for child in node.children:
            if isinstance(child, NavigableString):
                txt = re.sub(r"\s+", " ", str(child)).strip()
                if txt:
                    blocks.append(txt)
                continue
            if not isinstance(child, Tag):
                continue
            name = (child.name or "").lower()
            if name in ("h1", "h2", "h3", "h4"):
                lvl = int(name[1])
                txt = re.sub(r"\s+", " ", child.get_text(" ", strip=True)).strip()
                if txt:
                    blocks.append(f"{'#' * lvl} {txt}")
            elif name == "pre":
                lang = detect_code_lang(child)
                code_txt = child.get_text("\n").rstrip("\n")
                if code_txt.strip():
                    blocks.append(f"```{lang}\n{code_txt}\n```")
            elif name == "table":
                md_tbl = table_to_md(child)
                if md_tbl:
                    blocks.append(md_tbl)
            elif name in ("ul", "ol"):
                li_lines = []
                for li in child.find_all("li", recursive=False):
                    txt = re.sub(r"\s+", " ", li.get_text(" ", strip=True)).strip()
                    if txt:
                        li_lines.append(f"- {txt}")
                if li_lines:
                    blocks.append("\n".join(li_lines))
            elif name in ("p", "blockquote"):
                txt = child.get_text(" ", strip=True)
                txt = re.sub(r"\s+", " ", txt).strip()
                if txt:
                    blocks.append(txt)
            elif name in ("br", "hr"):
                continue
            else:
                walk(child)

    root = soup.body if soup.body else soup
    walk(root)
    return "\n\n".join(blocks)


def _docx_heading_level(para):
    style_name = ((para.style.name if para.style else "") or "").strip().lower()
    if style_name == "title":
        return 1
    m = re.match(r"^(?:heading|标题)\s*([1-4])\b", style_name)
    if m:
        return int(m.group(1))
    try:
        pPr = para._p.pPr
        if pPr is not None and pPr.outlineLvl is not None:
            val = int(pPr.outlineLvl.val)
            if 0 <= val <= 3:
                return val + 1
    except Exception:
        pass
    return 0


def _is_page_number_line(line):
    s = line.strip()
    if not s:
        return False
    if re.match(r"^[-—–]?\s*\d{1,4}\s*[-—–]?$", s):
        return True
    if re.match(r"^\d{1,4}\s*/\s*\d{1,4}$", s):
        return True
    if re.match(r"^第\s*\d{1,4}\s*页$", s):
        return True
    return False


def _detect_heading_level(line):
    """启发式识别常见中文文档/PDF/纯文本标题层级（1~3），无法识别返回 0。"""
    s = line.strip()
    if not s or len(s) > 45:
        return 0
    if s.startswith("#"):
        return 0
    if s[-1] in "。！？；，.,;:":
        return 0
    # L3 需优先于 L2 匹配（如 1.2.3）
    if re.match(r"^\d+\.\d+\.\d+\s+\S+", s):
        return 3
    if re.match(r"^第[一二三四五六七八九十百\d]+[章节篇部](?:\s+\S.*|\S.*)?$", s):
        return 1
    if re.match(r"^[一二三四五六七八九十]+、\s*\S+", s):
        return 1
    if re.match(r"^\d+\.\d+\s+\S+", s):
        return 2
    if re.match(r"^[（(][一二三四五六七八九十\d]+[）)]\s*\S+", s):
        return 2
    return 0


def _infer_headings_in_text(raw_text):
    """为不含 Markdown 标题的纯文本或 PDF 文本提升清晰章节标题，返回 (text, heading_count)。"""
    lines = raw_text.replace("\r\n", "\n").split("\n")
    out = []
    count = 0
    for ln in lines:
        if _is_page_number_line(ln):
            continue
        lvl = _detect_heading_level(ln)
        if lvl > 0:
            out.append(f"{'#' * lvl} {ln.strip()}")
            count += 1
        else:
            out.append(ln)
    return "\n".join(out), count


def _pdf_pages_to_markdown(page_texts):
    """从 PDF 页文本提取 Markdown：若全篇识别出 >=2 个真实标题则按章节衔接，否则回退为按页划分。"""
    cleaned_pages = []
    all_lines = []
    for txt in page_texts:
        p_lines = [ln for ln in txt.replace("\r\n", "\n").split("\n") if not _is_page_number_line(ln)]
        cleaned = "\n".join(p_lines).strip()
        if cleaned:
            cleaned_pages.append(cleaned)
            all_lines.extend(p_lines)
            all_lines.append("")

    if not cleaned_pages:
        return ""

    inferred, heading_count = _infer_headings_in_text("\n".join(all_lines))
    if heading_count >= 2:
        return inferred

    return "\n\n".join(f"## 第 {i + 1} 页\n{txt}" for i, txt in enumerate(cleaned_pages))


def read_document_text(path):
    ext = os.path.splitext(path)[1].lower()
    if ext in (".md", ".markdown"):
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            return f.read(), ext
    if ext == ".txt":
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            txt = f.read()
        if not re.search(r"(?m)^#{1,4}\s+\S", txt):
            inferred, h_count = _infer_headings_in_text(txt)
            if h_count >= 1:
                return inferred, ".md"
        return txt, ext
    if ext in (".html", ".htm"):
        try:
            import bs4  # noqa: F401
        except ImportError:
            raise RuntimeError("解析 .html 需要安装 beautifulsoup4: pip install beautifulsoup4")
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            return _html_to_markdown(f.read()), ".md"
    if ext == ".docx":
        try:
            import docx
            from docx.table import Table
            from docx.text.paragraph import Paragraph
        except ImportError:
            raise RuntimeError("解析 .docx 需要安装 python-docx: pip install python-docx")
        doc = docx.Document(path)
        blocks = []
        for child in doc.element.body.iterchildren():
            tag = child.tag.rsplit("}", 1)[-1]
            if tag == "p":
                p = Paragraph(child, doc)
                t = p.text.strip()
                if not t:
                    continue
                lvl = _docx_heading_level(p)
                if lvl > 0:
                    blocks.append(f"{'#' * lvl} {t}")
                else:
                    blocks.append(t)
            elif tag == "tbl":
                tbl = Table(child, doc)
                rows = [[cell.text for cell in row.cells] for row in tbl.rows]
                md_tbl = _rows_to_markdown_table(rows)
                if md_tbl:
                    blocks.append(md_tbl)
        return "\n\n".join(blocks), ".md"
    if ext == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError:
            raise RuntimeError("解析 .pdf 需要安装 pypdf: pip install pypdf")
        reader = PdfReader(path)
        page_texts = [(page.extract_text() or "").strip() for page in reader.pages]
        return _pdf_pages_to_markdown(page_texts), ".md"
    return "", ext


def _is_table_sep_line(line):
    s = line.strip()
    if "|" not in s or "-" not in s:
        return False
    return bool(re.match(r"^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$", s))


def _split_sentences(text):
    """按中英文句末标点或换行切分句子，保留标点在句尾。"""
    parts = re.findall(r"[^。！？!?；;\n]+(?:[。！？!?；;]+|\n|$)|\n+", text)
    out = [p for p in parts if p]
    if not out:
        return [text] if text else []
    merged = []
    for p in out:
        # 进一步按英文句号+空白拆分超长英文段
        sub = re.split(r"(?<=\.)\s+(?=[A-Z])", p)
        merged.extend(s for s in sub if s)
    return merged


def _split_oversized_unit(text, max_chars):
    """将单个超过 max_chars 的段落按句子 -> 子句 -> 硬截断拆分。"""
    text = text.strip()
    if len(text) <= max_chars:
        return [text] if text else []

    units = []
    for sent in _split_sentences(text):
        sent_s = sent.strip()
        if not sent_s:
            continue
        if len(sent_s) <= max_chars:
            units.append(sent_s)
        else:
            clauses = re.findall(r"[^，,、]+[，,、]*", sent_s)
            for cl in clauses:
                cl_s = cl.strip()
                if not cl_s:
                    continue
                if len(cl_s) <= max_chars:
                    units.append(cl_s)
                else:
                    for start in range(0, len(cl_s), max_chars):
                        seg = cl_s[start:start + max_chars].strip()
                        if seg:
                            units.append(seg)

    chunks = []
    cur = ""
    for u in units:
        if not cur:
            cur = u
        elif len(cur) + len(u) + (1 if cur.endswith("\n") else 0) <= max_chars:
            sep = "\n" if (not cur.endswith("\n") and re.match(r"^[-*•]\s", u)) else ""
            cur = cur + sep + u
        else:
            chunks.append(cur.strip())
            cur = u
    if cur.strip():
        chunks.append(cur.strip())
    return chunks


def _take_overlap_tail(text, target_chars):
    """从前一块正文末尾截取 1~2 个完整句子作为同章节重叠上下文（不超过前块一半）。"""
    if target_chars <= 0 or not text:
        return ""
    cap = min(target_chars, len(text) // 2)
    if cap < 8:
        return ""
    sents = [s.strip() for s in _split_sentences(text) if s.strip()]
    if not sents:
        return ""
    tail = []
    total = 0
    for s in reversed(sents):
        if len(tail) >= 2:
            break
        if tail and total + len(s) > cap:
            break
        if not tail and len(s) > cap:
            # 单句略长时仅在不超过前块一半且不超 target_chars*1.5 时取句尾子句
            clauses = [cl.strip() for cl in re.findall(r"[^，,；;]+[，,；;]*", s) if cl.strip()]
            sub_tail = []
            sub_len = 0
            for cl in reversed(clauses):
                if sub_tail and sub_len + len(cl) > cap:
                    break
                if not sub_tail and len(cl) > cap:
                    return ""
                sub_tail.append(cl)
                sub_len += len(cl)
            return "".join(reversed(sub_tail)).strip()
        tail.append(s)
        total += len(s)
    return "".join(reversed(tail)).strip()


def _format_cont_title(sec, part_idx, total_parts):
    if part_idx == 0:
        return sec
    if total_parts == 2:
        return f"{sec}（续）"
    return f"{sec}（续 {part_idx}）"


def _split_code_atomic(code_text, sec, lang, atomic_max):
    """代码块保护：<= atomic_max 整块保留；超长仅在行间拆分并标注（续），不截断单行。"""
    if len(code_text) <= atomic_max:
        return [{
            "stype": "code",
            "sec": sec,
            "title": sec,
            "text": f"【{sec}】\n{code_text}",
            "lang": lang,
            "_parts": [(sec, code_text)],
            "_body": code_text,
        }]

    lines = code_text.split("\n")
    parts = []
    cur_lines = []
    cur_len = 0
    i = 0
    while i < len(lines):
        ln = lines[i]
        add_len = len(ln) + (1 if cur_lines else 0)
        if cur_lines and cur_len + add_len > atomic_max:
            # 优先在当前块后半段的空行或注释行处断开，保持逻辑完整
            cut = len(cur_lines)
            min_cut_len = int(atomic_max * 0.5)
            for j in range(len(cur_lines) - 1, 0, -1):
                prev = cur_lines[j - 1]
                acc_before = sum(len(x) + 1 for x in cur_lines[:j]) - 1
                if acc_before < min_cut_len:
                    break
                if not prev.strip() or cur_lines[j].lstrip().startswith(("#", "//")):
                    cut = j
                    break
            head = "\n".join(cur_lines[:cut]).rstrip("\n")
            if head.strip():
                parts.append(head)
            rem = cur_lines[cut:]
            cur_lines = rem + [ln]
            cur_len = sum(len(x) for x in cur_lines) + max(0, len(cur_lines) - 1)
        else:
            cur_lines.append(ln)
            cur_len += add_len
        i += 1
    if cur_lines:
        tail = "\n".join(cur_lines).rstrip("\n")
        if tail.strip():
            parts.append(tail)

    total = len(parts)
    out = []
    for idx, p in enumerate(parts):
        title = _format_cont_title(sec, idx, total)
        out.append({
            "stype": "code",
            "sec": sec,
            "title": title,
            "text": f"【{title}】\n{p}",
            "lang": lang,
            "_parts": [(title, p)],
            "_body": p,
        })
    return out


def _split_table_atomic(table_lines, sec, atomic_max):
    """表格保护：<= atomic_max 整表保留；超长仅在行间拆分并重复表头与标注（续）。"""
    full_text = "\n".join(table_lines).strip()
    if len(full_text) <= atomic_max or len(table_lines) <= 3:
        return [{
            "stype": "table",
            "sec": sec,
            "title": sec,
            "text": f"【{sec}】\n{full_text}",
            "_parts": [(sec, full_text)],
            "_body": full_text,
        }]

    header_lines = table_lines[:2]
    header_block = "\n".join(header_lines)
    data_lines = table_lines[2:]
    row_budget = max(1, atomic_max - len(header_block) - 1)

    parts = []
    cur_rows = []
    cur_len = 0
    for row in data_lines:
        add_len = len(row) + (1 if cur_rows else 0)
        if cur_rows and cur_len + add_len > row_budget:
            parts.append(header_block + "\n" + "\n".join(cur_rows))
            cur_rows = [row]
            cur_len = len(row)
        else:
            cur_rows.append(row)
            cur_len += add_len
    if cur_rows:
        parts.append(header_block + "\n" + "\n".join(cur_rows))

    total = len(parts)
    out = []
    for idx, p in enumerate(parts):
        title = _format_cont_title(sec, idx, total)
        out.append({
            "stype": "table",
            "sec": sec,
            "title": title,
            "text": f"【{title}】\n{p}",
            "_parts": [(title, p)],
            "_body": p,
        })
    return out


def _merge_sec_paths(sec_a, sec_b):
    """合并相邻不同小节标题路径时去除公共前缀（如 '第三章 > 3.1 概述' + '第三章 > 3.2 目标' -> '第三章 > 3.1 概述 / 3.2 目标'）。"""
    if sec_a == sec_b:
        return sec_a
    pa = [x.strip() for x in sec_a.split(" > ") if x.strip()]
    pb = [x.strip() for x in sec_b.split(" > ") if x.strip()]
    common = 0
    while common < len(pa) and common < len(pb) and pa[common] == pb[common]:
        common += 1
    rem_a = " > ".join(pa[common:])
    rem_b = " > ".join(pb[common:])
    if common > 0 and rem_a and rem_b:
        return " > ".join(pa[:common]) + f" > {rem_a} / {rem_b}"
    return f"{sec_a} / {sec_b}"


def _render_block_parts(parts):
    """将若干 (sec, body) 片段渲染为带上下文标题前缀的文本。"""
    if len(parts) == 1:
        sec, body = parts[0]
        return f"【{sec}】\n{body}"
    rendered = []
    cur_sec = None
    cur_bodies = []
    for sec, body in parts:
        if sec == cur_sec:
            cur_bodies.append(body)
        else:
            if cur_sec is not None:
                rendered.append(f"【{cur_sec}】\n" + "\n\n".join(cur_bodies))
            cur_sec = sec
            cur_bodies = [body]
    if cur_sec is not None:
        rendered.append(f"【{cur_sec}】\n" + "\n\n".join(cur_bodies))
    return "\n\n".join(rendered)


def _merge_short_chunks(chunks, min_chars, merge_cap, atomic_merge_cap=None):
    """合并过短的正文碎片（覆盖正文与代码块/表格相邻短段落，不拼接两个代码/表格），保留标题路径。"""
    if atomic_merge_cap is None:
        atomic_merge_cap = max(merge_cap, 960)

    # 过滤掉几乎为空的白块
    items = []
    for ch in chunks:
        if ch["stype"] == "block":
            body = ch.get("_body", "").strip()
            if len(re.sub(r"\s+", "", body)) < 4:
                continue
        items.append(ch)

    if not items or min_chars <= 0:
        return items

    def body_len(ch):
        return sum(len(b) for _, b in ch.get("_parts", []))

    def is_lead_in(ch):
        body = ch.get("_body", "").rstrip()
        return body.endswith(("：", ":"))

    def merge_into(left, right):
        merged_parts = list(left["_parts"]) + list(right["_parts"])
        sec_merged = _merge_sec_paths(left["sec"], right["sec"])
        # 保留非 block 块的类型（code / table）及语言标记
        if left["stype"] != "block":
            stype = left["stype"]
            lang = left.get("lang")
            title = left["title"] if left["sec"] == right["sec"] else sec_merged
        elif right["stype"] != "block":
            stype = right["stype"]
            lang = right.get("lang")
            title = right["title"] if left["sec"] == right["sec"] else sec_merged
        else:
            stype = "block"
            lang = None
            title = sec_merged

        merged = {
            "stype": stype,
            "sec": sec_merged,
            "title": title,
            "text": _render_block_parts(merged_parts),
            "_parts": merged_parts,
            "_body": "\n\n".join(b for _, b in merged_parts),
        }
        if lang is not None:
            merged["lang"] = lang
        return merged

    def can_merge(left, right, cap):
        if left["stype"] != "block" and right["stype"] != "block":
            return False
        return len(_render_block_parts(left["_parts"] + right["_parts"])) <= cap

    # 第一遍：优先合并同章节内的相邻正文块
    changed = True
    while changed:
        changed = False
        out = []
        i = 0
        while i < len(items):
            cur = items[i]
            if cur["stype"] == "block" and body_len(cur) < min_chars:
                if (
                    out
                    and out[-1]["stype"] == "block"
                    and out[-1]["sec"] == cur["sec"]
                    and can_merge(out[-1], cur, merge_cap)
                ):
                    out[-1] = merge_into(out[-1], cur)
                    i += 1
                    changed = True
                    continue
                if (
                    i + 1 < len(items)
                    and items[i + 1]["stype"] == "block"
                    and items[i + 1]["sec"] == cur["sec"]
                    and can_merge(cur, items[i + 1], merge_cap)
                ):
                    out.append(merge_into(cur, items[i + 1]))
                    i += 2
                    changed = True
                    continue
            out.append(cur)
            i += 1
        items = out

    # 第二遍：同章节内将过短正文块与相邻代码块/表格合并（引导句优先向后并入）
    changed = True
    while changed:
        changed = False
        out = []
        i = 0
        while i < len(items):
            cur = items[i]
            if cur["stype"] == "block" and body_len(cur) < min_chars:
                prev_ok = (
                    out
                    and out[-1]["stype"] != "block"
                    and out[-1]["sec"] == cur["sec"]
                    and can_merge(out[-1], cur, atomic_merge_cap)
                )
                next_ok = (
                    i + 1 < len(items)
                    and items[i + 1]["stype"] != "block"
                    and items[i + 1]["sec"] == cur["sec"]
                    and can_merge(cur, items[i + 1], atomic_merge_cap)
                )
                if next_ok and is_lead_in(cur):
                    out.append(merge_into(cur, items[i + 1]))
                    i += 2
                    changed = True
                    continue
                if prev_ok:
                    out[-1] = merge_into(out[-1], cur)
                    i += 1
                    changed = True
                    continue
                if next_ok:
                    out.append(merge_into(cur, items[i + 1]))
                    i += 2
                    changed = True
                    continue
            out.append(cur)
            i += 1
        items = out

    # 第三遍：对仍过短的正文块，跨章节与相邻块合并（优先正文块，其次代码/表格），保留各自标题路径
    changed = True
    while changed:
        changed = False
        out = []
        i = 0
        while i < len(items):
            cur = items[i]
            if cur["stype"] == "block" and body_len(cur) < min_chars:
                if out and out[-1]["stype"] == "block" and can_merge(out[-1], cur, merge_cap):
                    out[-1] = merge_into(out[-1], cur)
                    i += 1
                    changed = True
                    continue
                if i + 1 < len(items) and items[i + 1]["stype"] == "block" and can_merge(cur, items[i + 1], merge_cap):
                    out.append(merge_into(cur, items[i + 1]))
                    i += 2
                    changed = True
                    continue
                if out and out[-1]["stype"] != "block" and can_merge(out[-1], cur, atomic_merge_cap):
                    out[-1] = merge_into(out[-1], cur)
                    i += 1
                    changed = True
                    continue
                if i + 1 < len(items) and items[i + 1]["stype"] != "block" and can_merge(cur, items[i + 1], atomic_merge_cap):
                    out.append(merge_into(cur, items[i + 1]))
                    i += 2
                    changed = True
                    continue
            out.append(cur)
            i += 1
        items = out

    return items


def chunk_markdown(raw_text, mod_id, mod_title, max_chars=480, overlap=60, min_chars=None, atomic_max_chars=None):
    """按标题层级、代码块、表格与段落进行结构化语义切片，支持同章重叠与碎片合并。"""
    if min_chars is None:
        min_chars = min(100, max(40, max_chars // 4))
    atomic_max = atomic_max_chars if atomic_max_chars is not None else max(900, int(max_chars * 2))
    effective_overlap = min(max(0, overlap), 100, int(max_chars * 0.2))
    merge_cap = int(max_chars * 1.25)

    lines = raw_text.replace("\r\n", "\n").split("\n")
    headings = []
    chunks = []
    prose_buf = []
    in_code = False
    code_fence = ""
    code_lang = ""
    code_lines = []
    last_block_sec = None
    last_block_raw = ""

    def cur_sec():
        return " > ".join([h[1] for h in headings]) if headings else mod_title

    def flush_prose():
        nonlocal prose_buf, last_block_sec, last_block_raw
        if not prose_buf:
            return
        raw_section = "\n".join(prose_buf).strip()
        prose_buf = []
        if not raw_section:
            return

        sec = cur_sec()
        # 按空行拆分段落，再对超长单段按句级切分
        paragraphs = [p.strip() for p in re.split(r"\n{2,}", raw_section) if p.strip()]
        units = []
        for p in paragraphs:
            units.extend(_split_oversized_unit(p, max_chars))

        grouped = []
        cur = ""
        for u in units:
            if not cur:
                cur = u
            elif len(cur) + 2 + len(u) <= max_chars:
                cur = cur + "\n\n" + u
            else:
                grouped.append(cur)
                cur = u
        if cur:
            grouped.append(cur)

        for body in grouped:
            final_body = body
            if last_block_sec == sec and last_block_raw and effective_overlap > 0:
                ov = _take_overlap_tail(last_block_raw, effective_overlap)
                if ov and not body.startswith(ov) and len(ov) + 1 + len(body) <= int(max_chars * 1.2):
                    final_body = ov + "\n" + body
            chunks.append({
                "stype": "block",
                "sec": sec,
                "title": sec,
                "text": f"【{sec}】\n{final_body}",
                "_parts": [(sec, final_body)],
                "_body": final_body,
            })
            last_block_sec = sec
            last_block_raw = body

    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        stripped = line.strip()

        if not in_code:
            fm = re.match(r"^(`{3,}|~{3,})([a-zA-Z0-9_+-]*)\s*$", stripped)
            if fm:
                flush_prose()
                in_code = True
                code_fence = fm.group(1)[0] * len(fm.group(1))
                code_lang = fm.group(2).strip()
                code_lines = []
                i += 1
                continue
        else:
            if stripped.startswith(code_fence[0] * len(code_fence)) and stripped.strip(code_fence[0]).strip() == "":
                in_code = False
                code_text = "\n".join(code_lines).strip("\n")
                if code_text.strip():
                    chunks.extend(_split_code_atomic(code_text, cur_sec(), code_lang, atomic_max))
                code_fence = ""
                code_lang = ""
                code_lines = []
            else:
                code_lines.append(line)
            i += 1
            continue

        # 标题层级
        hm = re.match(r"^(#{1,4})\s+(.+)$", stripped)
        if hm:
            flush_prose()
            level = len(hm.group(1))
            title = hm.group(2).strip()
            while headings and headings[-1][0] >= level:
                headings.pop()
            headings.append((level, title))
            # 切换章节重置重叠上下文，确保重叠不跨章节
            last_block_sec = None
            last_block_raw = ""
            i += 1
            continue

        # Markdown 表格识别（表头 + 分隔行 + 连续数据行）
        if "|" in stripped and i + 1 < n and _is_table_sep_line(lines[i + 1]):
            flush_prose()
            table_lines = [stripped, lines[i + 1].strip()]
            i += 2
            while i < n:
                row_s = lines[i].strip()
                if not row_s or "|" not in row_s:
                    break
                table_lines.append(row_s)
                i += 1
            chunks.extend(_split_table_atomic(table_lines, cur_sec(), atomic_max))
            continue

        prose_buf.append(line)
        i += 1

    # 处理未闭合的代码块
    if in_code and code_lines:
        code_text = "\n".join(code_lines).strip("\n")
        if code_text.strip():
            chunks.extend(_split_code_atomic(code_text, cur_sec(), code_lang, atomic_max))
    flush_prose()

    merged = _merge_short_chunks(
        chunks,
        min_chars=min_chars,
        merge_cap=merge_cap,
        atomic_merge_cap=int(atomic_max * 1.25),
    )
    result = []
    for ch in merged:
        ch.pop("_parts", None)
        ch.pop("_body", None)
        result.append(ch)
    return result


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
            if not isinstance(mf, dict):
                print(_c(f"[提示] 跳过格式异常的知识库 manifest：{entry_name}/manifest.json", "33"))
                continue
            kb_file = (mf.get("files") or {}).get("kb", "kb.json")
            if not os.path.isfile(os.path.join(pdir, kb_file)):
                print(_c(f"[提示] 知识库 '{entry_name}' 缺少数据文件 {kb_file}，已跳过。", "33"))
                continue
            pid = str(mf.get("id") or entry_name).strip() or entry_name
            if pid in found:
                new_pid = f"{pid}__{entry_name}"
                suffix = 2
                while new_pid in found:
                    new_pid = f"{pid}__{entry_name}_{suffix}"
                    suffix += 1
                print(_c(f"[提示] 检测到重复知识库 ID '{pid}'（目录：{entry_name}），已自动重命名为 '{new_pid}' 避免覆盖。", "33"))
                pid = new_pid
            stats = mf.get("stats") if isinstance(mf.get("stats"), dict) else {}
            found[pid] = {
                "id": pid,
                "name": str(mf.get("name") or pid),
                "subtitle": str(mf.get("subtitle") or ""),
                "icon": str(mf.get("icon") or "📚"),
                "mode": str(mf.get("mode") or "qa"),
                "modules": int(stats.get("modules", 0) or 0),
                "items": int(stats.get("items", 0) or 0),
                "path": entry_name,
            }
        except Exception as e:
            print(_c(f"[提示] 跳过损坏的知识库 manifest '{entry_name}': {e}", "33"))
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
    parser.add_argument("--chunk-size", type=int, default=480, help="单条切片目标最大字符数（默认 480）")
    parser.add_argument("--min-chunk-size", type=int, default=100, help="单条正文切片合并阈值下限（默认 100）")
    parser.add_argument("--overlap", type=int, default=60, help="同章节相邻正文块重叠目标字符数（默认 60，约 10%~12%）")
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
        raw_chunks = chunk_markdown(
            raw_text,
            mod_id,
            mod_title,
            max_chars=args.chunk_size,
            overlap=args.overlap,
            min_chars=args.min_chunk_size,
        )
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
