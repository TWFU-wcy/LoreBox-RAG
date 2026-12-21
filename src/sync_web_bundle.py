# -*- coding: utf-8 -*-
"""
同步脚本：将 src/ai_solver_v5.js 与 src/app_controller_v5.js 注入 web/index.html，
并自动补充 .ai-subq-hd 样式，同时校验 searchable 条目数与原文件一致性（确保 doc_embeddings_int8.bin 100% 对齐），
严禁修改上层目录的速查页 HTML 与 Word 文档。
"""
import os
import re
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(BASE_DIR, "src")
WEB_HTML = os.path.join(BASE_DIR, "web", "index.html")
AI_SOLVER_JS = os.path.join(SRC_DIR, "ai_solver_v5.js")
APP_CTRL_JS = os.path.join(SRC_DIR, "app_controller_v5.js")

SUBQ_CSS = """  .ai-subq-hd {
    margin: 12px 0 6px;
    padding: 4px 10px;
    border-left: 3px solid var(--ai);
    background: var(--ai-soft);
    color: var(--ai);
    font-weight: 700;
    font-size: 13.5px;
    border-radius: 0 5px 5px 0;
  }
"""


def main():
    with open(WEB_HTML, "r", encoding="utf-8") as f:
        html = f.read()
    with open(AI_SOLVER_JS, "r", encoding="utf-8") as f:
        ai_js = f.read().strip()
    with open(APP_CTRL_JS, "r", encoding="utf-8") as f:
        app_js = f.read().strip()

    before_searchable = len(re.findall(r'data-searchable=["\']1["\']', html))

    # 1. 注入 .ai-subq-hd 样式（幂等）
    if ".ai-subq-hd" not in html:
        anchor = "  .ai-verdict {"
        if anchor not in html:
            raise RuntimeError("未找到 .ai-verdict CSS 锚点")
        html = html.replace(anchor, SUBQ_CSS + anchor, 1)

    # 2. 替换 AI_SOLVER_START .. AI_SOLVER_END
    ai_pat = re.compile(
        r"// === AI_SOLVER_START ===[\s\S]*?// === AI_SOLVER_END ==="
    )
    if not ai_pat.search(html):
        raise RuntimeError("未找到 AI_SOLVER_START / AI_SOLVER_END 标记")
    html = ai_pat.sub(lambda _: ai_js, html, count=1)

    # 3. 替换 APP_CONTROLLER（兼容首次无标记与后续有标记两种状态）
    app_marked_pat = re.compile(
        r"// === APP_CONTROLLER_START ===[\s\S]*?// === APP_CONTROLLER_END ==="
    )
    if app_marked_pat.search(html):
        html = app_marked_pat.sub(lambda _: app_js, html, count=1)
    else:
        tail_pat = re.compile(
            r"(// === AI_SOLVER_END ===\s*\n)\s*\(function \(\) \{[\s\S]*?\}\)\(\);\s*(\n</script>)"
        )
        if not tail_pat.search(html):
            raise RuntimeError("未找到 app_controller IIFE 块")
        html = tail_pat.sub(lambda m: m.group(1) + "\n" + app_js + "\n" + m.group(2), html, count=1)

    after_searchable = len(re.findall(r'data-searchable=["\']1["\']', html))
    if before_searchable != after_searchable:
        raise RuntimeError(
            f"searchable 条目数发生变化 ({before_searchable} -> {after_searchable})，已中止写入以保护向量索引对齐！"
        )

    with open(WEB_HTML, "w", encoding="utf-8", newline="\n") as f:
        f.write(html)

    print(f"[OK] 已同步 ai_solver_v5.js + app_controller_v5.js -> {WEB_HTML}")
    print(f"[OK] data-searchable='1' 条目数保持不变: {after_searchable}")
    print(f"[OK] web/index.html 大小: {len(html.encode('utf-8')):,} bytes")


if __name__ == "__main__":
    main()
