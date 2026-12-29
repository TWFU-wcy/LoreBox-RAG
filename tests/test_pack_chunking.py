# -*- coding: utf-8 -*-
"""
LoreBox RAG — 导入切分与文档解析单元测试（v0.4.3）
覆盖：
  1. 多级标题路径前缀（第三章 > 3.2 网络配置）
  2. 同章节相邻块重叠 & 严格不跨章节重叠
  3. 代码块整体保留 & 超长代码块按行拆分带（续），不截断单行
  4. 表格整体保留 & 超长表格按行拆分并重复表头、带（续）
  5. 短碎片合并（如短 PPT 页 / 短小节），保留各自标题路径
  6. 块大小上下限（无几千字巨块，无大量十来字碎片）
  7. HTML / DOCX / PDF 结构解析与端到端 BGE 向量一致性抽检
"""
import os
import shutil
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import lorebox_pack as lp


def assert_true(cond, msg):
    if not cond:
        print(f"[FAIL] {msg}")
        sys.exit(1)


def test_heading_hierarchy_and_prefix():
    md = "\n".join([
        "# 第三章 系统部署",
        "",
        "## 3.2 网络配置",
        "配置静态 IP 地址前需要确认当前网卡名称，例如 ens33 或 eth0。" * 4,
    ])
    chunks = lp.chunk_markdown(md, "mod-1", "文档 1：测试", max_chars=480, overlap=60, min_chars=80)
    assert_true(len(chunks) == 1, f"expected 1 chunk, got {len(chunks)}")
    assert_true(chunks[0]["sec"] == "第三章 系统部署 > 3.2 网络配置", f"unexpected sec: {chunks[0]['sec']}")
    assert_true(chunks[0]["text"].startswith("【第三章 系统部署 > 3.2 网络配置】\n"), "text should carry heading path prefix")
    assert_true("_body" not in chunks[0] and "_parts" not in chunks[0], "internal fields stripped")
    print("[OK] 1. heading hierarchy & prefix")


def test_overlap_within_section_and_no_cross_section():
    sents_a = [f"第一章节第{i}句说明网络参数配置的具体步骤与注意事项。" for i in range(1, 26)]
    sents_b = [f"第二章节第{i}句介绍完全独立的日志轮转与备份策略内容。" for i in range(1, 10)]
    md = "# 第一章 网络\n" + "".join(sents_a) + "\n\n# 第二章 日志\n" + "".join(sents_b)

    chunks = lp.chunk_markdown(md, "mod-1", "测试", max_chars=260, overlap=60, min_chars=80)
    sec_a = [c for c in chunks if c["sec"] == "第一章 网络"]
    sec_b = [c for c in chunks if c["sec"] == "第二章 日志"]
    assert_true(len(sec_a) >= 2, f"expected >=2 chunks in sec_a, got {len(sec_a)}")
    assert_true(len(sec_b) >= 1, f"expected >=1 chunk in sec_b, got {len(sec_b)}")

    # 同章相邻块存在重叠句
    body0 = sec_a[0]["text"].split("\n", 1)[1]
    body1 = sec_a[1]["text"].split("\n", 1)[1]
    tail_sent = [s for s in sents_a if s in body0][-1]
    assert_true(tail_sent in body1, f"expected overlap sentence {tail_sent!r} in next chunk")

    # 跨章节绝不重叠
    for sa in sents_a:
        assert_true(sa not in sec_b[0]["text"], f"cross-section overlap detected: {sa}")
    print("[OK] 2. same-section overlap & no cross-section overlap")


def test_code_block_preservation_and_line_split():
    short_code = "\n".join([f"echo line_{i}" for i in range(1, 12)])
    md_short = f"# 脚本\n## 示例\n```bash\n{short_code}\n```\n"
    cs = lp.chunk_markdown(md_short, "mod-1", "测试", max_chars=480)
    code_chunks = [c for c in cs if c["stype"] == "code"]
    assert_true(len(code_chunks) == 1, "short code kept intact")
    assert_true(code_chunks[0]["text"] == f"【脚本 > 示例】\n{short_code}", f"code text should include heading prefix: {code_chunks[0]['text']!r}")
    assert_true(code_chunks[0]["lang"] == "bash", "code lang preserved")

    # 超长代码块：按行拆，标注（续），绝不从行中间截断
    long_lines = [f"sudo systemctl status service_{i:03d} --no-pager --lines=20" for i in range(1, 35)]
    md_long = "# 运维\n## 批量状态\n```bash\n" + "\n".join(long_lines) + "\n```\n"
    cl = lp.chunk_markdown(md_long, "mod-1", "测试", max_chars=300, atomic_max_chars=500)
    lcodes = [c for c in cl if c["stype"] == "code"]
    assert_true(len(lcodes) >= 2, f"expected split code chunks, got {len(lcodes)}")
    assert_true("（续" in lcodes[1]["title"], f"continuation label missing: {lcodes[1]['title']}")
    reconstructed = []
    for cc in lcodes:
        prefix = f"【{cc['title']}】\n"
        assert_true(cc["text"].startswith(prefix), f"split code missing prefix {prefix!r}: {cc['text'][:40]!r}")
        reconstructed.extend(cc["text"][len(prefix):].split("\n"))
    assert_true(reconstructed == long_lines, "no line truncated or lost during code split")
    print("[OK] 3. code preservation, heading prefix & line-boundary continuation split")


def test_table_preservation_and_header_repeat():
    header = "| 参数名 | 默认值 | 说明 |"
    sep = "| --- | --- | --- |"
    rows = [f"| param_{i:02d} | value_{i:02d} | 这是第 {i} 个参数的详细说明内容，用于验证长表格拆分时表头重复 |" for i in range(1, 25)]
    md = "# 配置表\n" + "\n".join([header, sep] + rows)
    chunks = lp.chunk_markdown(md, "mod-1", "测试", max_chars=300, atomic_max_chars=500)
    tchunks = [c for c in chunks if c["stype"] == "table"]
    assert_true(len(tchunks) >= 2, f"expected split table chunks, got {len(tchunks)}")
    for idx, tc in enumerate(tchunks):
        body_lines = tc["text"].split("\n")[1:]
        assert_true(body_lines[0] == header and body_lines[1] == sep, f"table chunk {idx} missing header")
        if idx > 0:
            assert_true("（续" in tc["title"], f"table continuation label missing: {tc['title']}")
    # 所有数据行完整无损
    recovered_rows = []
    for tc in tchunks:
        recovered_rows.extend(tc["text"].split("\n")[3:])
    assert_true(recovered_rows == rows, "all table data rows preserved intact")
    print("[OK] 4. table preservation, header repeat & continuation split")


def test_fragment_merging_preserves_paths():
    md = "\n".join([
        "## 第 1 页",
        "项目背景",
        "",
        "## 第 2 页",
        "核心目标",
        "",
        "## 第 3 页",
        "本页详细阐述系统架构设计、离线检索机制、安全校验策略以及部署要求等关键内容，确保长度超过最小阈值。",
    ])
    chunks = lp.chunk_markdown(md, "mod-1", "幻灯片", max_chars=480, min_chars=100)
    assert_true(len(chunks) <= 2, f"short slide pages should merge, got {len(chunks)}: {chunks}")
    joined_all = "\n".join(c["text"] for c in chunks)
    assert_true("【第 1 页】" in joined_all and "项目背景" in joined_all, "page 1 path and content kept")
    assert_true("【第 2 页】" in joined_all and "核心目标" in joined_all, "page 2 path and content kept")
    assert_true("【第 3 页】" in joined_all, "page 3 path kept")

    # 同章节：短引导句 + 代码块 + 短结尾句合并为 1 个 code 块
    md_code_wrap = "\n".join([
        "# 部署",
        "## 启动命令",
        "执行以下命令启动服务：",
        "```bash",
        "sudo systemctl restart app",
        "sudo systemctl status app",
        "```",
        "若返回 active 则表示启动成功。",
    ])
    c_wrap = lp.chunk_markdown(md_code_wrap, "mod-1", "部署", max_chars=480, min_chars=100)
    assert_true(len(c_wrap) == 1, f"code lead/tail fragments should merge into 1 chunk, got {len(c_wrap)}: {c_wrap}")
    assert_true(c_wrap[0]["stype"] == "code" and c_wrap[0]["lang"] == "bash", "merged code metadata kept")
    assert_true(c_wrap[0]["sec"] == "部署 > 启动命令", f"unexpected sec: {c_wrap[0]['sec']}")
    assert_true(c_wrap[0]["text"].startswith("【部署 > 启动命令】\n"), "heading prefix kept")
    assert_true("执行以下命令启动服务：" in c_wrap[0]["text"] and "sudo systemctl restart app" in c_wrap[0]["text"] and "若返回 active 则表示启动成功。" in c_wrap[0]["text"], "lead, code and tail preserved")

    # 同章节：短引导句 + 表格 + 短结尾句合并为 1 个 table 块
    md_tbl_wrap = "\n".join([
        "# 参数",
        "## 端口表",
        "常用端口说明如下：",
        "| 服务 | 端口 |",
        "| --- | --- |",
        "| HTTP | 8787 |",
        "请确保防火墙未拦截上述端口。",
    ])
    t_wrap = lp.chunk_markdown(md_tbl_wrap, "mod-1", "参数", max_chars=480, min_chars=100)
    assert_true(len(t_wrap) == 1, f"table lead/tail fragments should merge into 1 chunk, got {len(t_wrap)}: {t_wrap}")
    assert_true(t_wrap[0]["stype"] == "table", "merged table stype kept")
    assert_true(t_wrap[0]["text"].startswith("【参数 > 端口表】\n"), "table heading prefix kept")
    assert_true("常用端口说明如下：" in t_wrap[0]["text"] and "| HTTP | 8787 |" in t_wrap[0]["text"] and "请确保防火墙未拦截上述端口。" in t_wrap[0]["text"], "table lead, body and tail preserved")

    # 跨章节：短段落与相邻代码块合并时保留双方各自标题路径
    md_cross_code = "\n".join([
        "# 第四章",
        "## 4.1 准备",
        "先进入工作目录。",
        "## 4.2 执行",
        "```bash",
        "python run.py",
        "```",
    ])
    cc_wrap = lp.chunk_markdown(md_cross_code, "mod-1", "第四章", max_chars=480, min_chars=100)
    assert_true(len(cc_wrap) == 1, f"cross-section short block should merge with adjacent code, got {len(cc_wrap)}: {cc_wrap}")
    assert_true("【第四章 > 4.1 准备】" in cc_wrap[0]["text"] and "【第四章 > 4.2 执行】" in cc_wrap[0]["text"], f"both heading paths kept: {cc_wrap[0]['text']!r}")
    assert_true(cc_wrap[0]["sec"] == "第四章 > 4.1 准备 / 4.2 执行", f"unexpected merged sec: {cc_wrap[0]['sec']}")
    print("[OK] 5. short fragment merging (incl. code/table neighbors) preserves heading paths")


def test_size_bounds_on_long_document():
    big_prose = "".join([f"第{i}段详细描述区块链联盟链节点准入证书校验与群组隔离通信的核心原则。" for i in range(1, 140)])
    md = "# 架构手册\n" + big_prose
    chunks = lp.chunk_markdown(md, "mod-1", "手册", max_chars=480, overlap=60, min_chars=100)
    assert_true(len(chunks) >= 5, f"long document should be split, got {len(chunks)}")
    for c in chunks:
        assert_true(len(c["text"]) <= 700, f"chunk too large ({len(c['text'])})")
        assert_true(len(c["text"]) >= 80, f"chunk too tiny ({len(c['text'])})")
    print("[OK] 6. chunk size bounds enforced")


def test_html_docx_pdf_parsers():
    tmp = tempfile.mkdtemp(prefix="lb_parse_test_")
    try:
        # HTML
        html_path = os.path.join(tmp, "sample.html")
        with open(html_path, "w", encoding="utf-8") as f:
            f.write("""
            <html><head><style>.x{}</style><script>alert(1)</script></head><body>
            <h1>第一章 概览</h1>
            <h2>1.1 安装步骤</h2>
            <p>使用以下命令完成环境准备并检查版本。</p>
            <pre><code class="language-bash">python --version\npip list</code></pre>
            <table><tr><th>组件</th><th>版本</th></tr><tr><td>numpy</td><td>1.26</td></tr></table>
            </body></html>
            """)
        md_html, ext_html = lp.read_document_text(html_path)
        assert_true(ext_html == ".md", "html converted to md")
        assert_true("# 第一章 概览" in md_html and "## 1.1 安装步骤" in md_html, "html headings kept")
        assert_true("```bash" in md_html and "| 组件 | 版本 |" in md_html, "html code & table kept")
        assert_true("alert(1)" not in md_html, "script stripped")

        # DOCX
        import docx
        docx_path = os.path.join(tmp, "sample.docx")
        d = docx.Document()
        d.add_heading("第一部分 基础", level=1)
        d.add_heading("1.2 参数表", level=2)
        d.add_paragraph("下面是常用参数的默认值与作用说明，便于离线检索快速定位。")
        tbl = d.add_table(rows=2, cols=2)
        tbl.rows[0].cells[0].text = "参数"
        tbl.rows[0].cells[1].text = "含义"
        tbl.rows[1].cells[0].text = "port"
        tbl.rows[1].cells[1].text = "监听端口"
        d.save(docx_path)
        md_docx, ext_docx = lp.read_document_text(docx_path)
        assert_true(ext_docx == ".md", "docx converted to md")
        assert_true("# 第一部分 基础" in md_docx and "## 1.2 参数表" in md_docx, "docx headings kept")
        assert_true("| 参数 | 含义 |" in md_docx and "| port | 监听端口 |" in md_docx, "docx table kept in order")

        # PDF 启发式标题识别
        pages = [
            "1\n第一章 系统架构\n本章介绍知匣离线工作台的整体架构与安全设计原则。\n1.1 检索引擎\n采用词法与向量混合检索策略。\n- 1 -",
            "2 / 10\n1.2 生成模块\n本地 llama.cpp 服务负责流式回答生成。\n第 2 页",
        ]
        md_pdf = lp._pdf_pages_to_markdown(pages)
        assert_true("# 第一章 系统架构" in md_pdf and "## 1.1 检索引擎" in md_pdf and "## 1.2 生成模块" in md_pdf, f"pdf headings inferred: {md_pdf}")
        assert_true("2 / 10" not in md_pdf and "- 1 -" not in md_pdf, "page numbers filtered")

        # PDF 无标题回退按页划分
        slide_md = lp._pdf_pages_to_markdown(["封面标题", "目录概览"])
        assert_true("## 第 1 页" in slide_md and "## 第 2 页" in slide_md, "pdf fallback to page headings")

        # TXT 标题识别
        txt_path = os.path.join(tmp, "note.txt")
        with open(txt_path, "w", encoding="utf-8") as f:
            f.write("第一章 总则\n这是总则说明正文。\n1.1 范围\n适用范围说明。\n")
        md_txt, ext_txt = lp.read_document_text(txt_path)
        assert_true(ext_txt == ".md" and "# 第一章 总则" in md_txt and "## 1.1 范围" in md_txt, "txt headings inferred")

        print("[OK] 7. HTML / DOCX / PDF / TXT structure parsing")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_e2e_embedding_compatibility():
    import numpy as np
    import onnxruntime as ort

    md = "\n".join([
        "# 第三章 部署指南",
        "## 3.1 环境准备",
        "部署知匣离线知识库工作台前请确认系统为 Windows 10 或 Windows 11 64 位，并预留至少 10 GB 硬盘空间用于存放模型。",
        "## 3.2 启动服务",
        "```bash",
        ".01_LoreBox_启动.bat",
        "```",
    ])
    chunks = lp.chunk_markdown(md, "mod-1", "部署指南", max_chars=480, overlap=60, min_chars=80)
    assert_true(len(chunks) >= 1, "e2e chunks non-empty")

    vocab = lp.load_vocab(lp.VOCAB_PATH)
    session = ort.InferenceSession(lp.ONNX_PATH, providers=["CPUExecutionProvider"])
    embed_texts = [(c["sec"] + " " + c["text"]).strip() for c in chunks]
    f32 = lp.encode_texts(session, vocab, embed_texts, max_len=256)
    i8 = np.clip(np.rint(f32 * 127.0), -127, 127).astype(np.int8)
    assert_true(i8.shape == (len(chunks), lp.DIM), f"unexpected vec shape: {i8.shape}")

    # 模拟 inspect_pack.py #0 一致性检验
    qvec = lp.encode_texts(session, vocab, [embed_texts[0]], max_len=256)[0]
    stored0 = i8[0].astype(np.float32) / 127.0
    stored0 = stored0 / (np.linalg.norm(stored0) + 1e-12)
    sim0 = float(np.dot(qvec, stored0))
    assert_true(sim0 >= 0.99, f"expected high self-similarity, got {sim0:.4f}")
    print(f"[OK] 8. E2E BGE embedding consistency (chunks={len(chunks)}, sim0={sim0:.4f})")


def test_gbk_encoding_and_atomic_pack_recovery():
    import numpy as np

    tmp = tempfile.mkdtemp(prefix="lb_pack_fix_")
    try:
        # 1. GBK / GB18030 TXT、MD、HTML 无丢字读取 + UTF-8 BOM / UTF-16 BOM
        cn_sample = "第一章 部署指南\n中文编码测试：区块链联盟链节点准入与密钥管理，禁止静默丢字。"
        gbk_txt = os.path.join(tmp, "gbk.txt")
        with open(gbk_txt, "wb") as f:
            f.write(cn_sample.encode("gbk"))
        got_txt, _ = lp.read_document_text(gbk_txt)
        assert_true("中文编码测试：区块链联盟链节点准入与密钥管理" in got_txt, f"GBK txt lost chars: {got_txt!r}")

        gbk_md = os.path.join(tmp, "gbk.md")
        with open(gbk_md, "wb") as f:
            f.write(("# 标题\n" + cn_sample).encode("gb18030"))
        got_md, _ = lp.read_document_text(gbk_md)
        assert_true("禁止静默丢字" in got_md, "GB18030 md lost chars")

        gbk_html = os.path.join(tmp, "gbk.html")
        with open(gbk_html, "wb") as f:
            f.write(("<html><body><p>中文网页正文不丢字</p></body></html>").encode("gbk"))
        got_html, _ = lp.read_document_text(gbk_html)
        assert_true("中文网页正文不丢字" in got_html, "GBK html lost chars")

        bom_txt = os.path.join(tmp, "utf8bom.txt")
        with open(bom_txt, "wb") as f:
            f.write(b"\xef\xbb\xbf" + "UTF8带BOM测试".encode("utf-8"))
        assert_true(lp.read_text_with_encoding_fallback(bom_txt) == "UTF8带BOM测试", "UTF-8 BOM failed")

        u16_txt = os.path.join(tmp, "utf16.txt")
        with open(u16_txt, "wb") as f:
            f.write("UTF16测试".encode("utf-16"))
        assert_true(lp.read_text_with_encoding_fallback(u16_txt) == "UTF16测试", "UTF-16 BOM failed")

        # 2. staging 原子替换：旧库存在时写入中途抛错 -> 旧 kb.json 与旧向量保持成对完好，无 staging 残留
        packs_dir = os.path.join(tmp, "knowledges")
        old_vecs = np.full((1, lp.DIM), 7, dtype=np.int8)
        items_v1 = [{"id": "kb-0", "modId": "mod-1", "cat": "docs", "mod": "M", "sec": "S", "stype": "block", "title": "V1", "text": "旧版本正文"}]
        mods_v1 = [{"id": "mod-1", "code": "1", "name": "D", "itemCount": 1}]
        lp.write_pack_atomic(packs_dir, "demo", "demo", "演示库", mods_v1, items_v1, old_vecs, "")
        old_kb_bytes = open(os.path.join(packs_dir, "demo", "kb.json"), "rb").read()
        old_vec_bytes = open(os.path.join(packs_dir, "demo", "embeddings.int8.bin"), "rb").read()

        # 模拟写 kb.json 失败
        real_open = open
        def failing_open(path, mode="r", *a, **kw):
            if "staging_demo" in str(path) and str(path).endswith("kb.json") and "w" in mode:
                raise OSError("simulated disk error")
            return real_open(path, mode, *a, **kw)

        import builtins
        orig_builtin_open = builtins.open
        builtins.open = failing_open
        try:
            failed = False
            try:
                new_vecs = np.full((2, lp.DIM), 9, dtype=np.int8)
                items_v2 = items_v1 + [{"id": "kb-1", "modId": "mod-1", "cat": "docs", "mod": "M", "sec": "S2", "stype": "block", "title": "V2", "text": "新版本正文"}]
                lp.write_pack_atomic(packs_dir, "demo", "demo", "演示库", mods_v1, items_v2, new_vecs, "")
            except OSError:
                failed = True
        finally:
            builtins.open = orig_builtin_open
        assert_true(failed, "simulated write failure should raise")
        assert_true(open(os.path.join(packs_dir, "demo", "kb.json"), "rb").read() == old_kb_bytes, "old kb.json preserved")
        assert_true(open(os.path.join(packs_dir, "demo", "embeddings.int8.bin"), "rb").read() == old_vec_bytes, "old embeddings preserved")
        assert_true(not any(x.startswith(".staging_") for x in os.listdir(packs_dir)), "no staging leftover")

        # 3. 崩溃恢复：目标目录缺失仅剩死 PID .backup_demo_999999 -> 自动恢复
        os.rename(os.path.join(packs_dir, "demo"), os.path.join(packs_dir, ".backup_demo_999999"))
        os.makedirs(os.path.join(packs_dir, ".staging_demo_999999"), exist_ok=True)
        lp.recover_interrupted_pack(packs_dir)
        assert_true(os.path.isdir(os.path.join(packs_dir, "demo")), "dead backup should be restored")
        assert_true(not os.path.exists(os.path.join(packs_dir, ".staging_demo_999999")), "dead staging should be cleaned")

        # 4. 目标锁互斥
        lock_p = os.path.join(packs_dir, ".demo.lock")
        lk = lp.acquire_file_lock(lock_p, timeout_s=0.0)
        assert_true(lk is not None, "first lock should succeed")
        try:
            lk2 = lp.acquire_file_lock(lock_p, timeout_s=0.0)
            assert_true(lk2 is None, "second concurrent lock must fail immediately")
        finally:
            lp.release_file_lock(lk)

        # 5. sync_knowledge_index 跳过 stats.modules="abc" 与隐藏目录，且原子写出
        bad_dir = os.path.join(packs_dir, "bad_stats")
        os.makedirs(bad_dir, exist_ok=True)
        with open(os.path.join(bad_dir, "kb.json"), "w", encoding="utf-8") as f:
            f.write("{}")
        with open(os.path.join(bad_dir, "manifest.json"), "w", encoding="utf-8") as f:
            f.write('{"id":"bad","name":"Bad","stats":{"modules":"abc","items":1}}')
        os.makedirs(os.path.join(packs_dir, ".hidden_tmp"), exist_ok=True)
        orig_packs, orig_local = lp.PACKS_DIR, lp.LOCAL_INDEX_PATH
        lp.PACKS_DIR = packs_dir
        lp.LOCAL_INDEX_PATH = os.path.join(tmp, "knowledges_index.local.json")
        try:
            reg = lp.sync_knowledge_index()
        finally:
            lp.PACKS_DIR, lp.LOCAL_INDEX_PATH = orig_packs, orig_local
        assert_true([p["id"] for p in reg["packs"]] == ["demo"], f"bad_stats and hidden dirs must be skipped: {reg}")
        # 6. sync_knowledge_index 对无 manifest 目录、损坏旧索引、损坏 kb.json 输出告警并跳过
        os.makedirs(os.path.join(packs_dir, "no_manifest_dir"), exist_ok=True)
        bad_kb_dir = os.path.join(packs_dir, "bad_kb")
        os.makedirs(bad_kb_dir, exist_ok=True)
        with open(os.path.join(bad_kb_dir, "manifest.json"), "w", encoding="utf-8") as f:
            f.write('{"id":"bkb","name":"BadKB","stats":{"modules":1,"items":1}}')
        with open(os.path.join(bad_kb_dir, "kb.json"), "w", encoding="utf-8") as f:
            f.write("{broken-json")
        bad_idx_path = os.path.join(tmp, "knowledges_index.local.json")
        with open(bad_idx_path, "w", encoding="utf-8") as f:
            f.write("{broken-index")
        import io, contextlib
        buf = io.StringIO()
        lp.PACKS_DIR = packs_dir
        lp.LOCAL_INDEX_PATH = bad_idx_path
        try:
            with contextlib.redirect_stdout(buf):
                reg2 = lp.sync_knowledge_index()
        finally:
            lp.PACKS_DIR, lp.LOCAL_INDEX_PATH = orig_packs, orig_local
        out_txt = buf.getvalue()
        assert_true([p["id"] for p in reg2["packs"]] == ["demo"], f"bad_kb & no_manifest_dir skipped: {reg2}")
        assert_true("原索引文件已损坏" in out_txt and "缺少 manifest.json" in out_txt and "bad_kb" in out_txt and "汇总" in out_txt, f"expected consolidated warnings, got:\n{out_txt}")
        print("[OK] 9. GBK/BOM decoding, atomic staging/recovery, lock & strict sync index")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def main():
    test_heading_hierarchy_and_prefix()
    test_overlap_within_section_and_no_cross_section()
    test_code_block_preservation_and_line_split()
    test_table_preservation_and_header_repeat()
    test_fragment_merging_preserves_paths()
    test_size_bounds_on_long_document()
    test_html_docx_pdf_parsers()
    test_e2e_embedding_compatibility()
    test_gbk_encoding_and_atomic_pack_recovery()
    print("[ALL 9 CHUNKING/PACK TESTS PASSED]")


if __name__ == "__main__":
    main()
