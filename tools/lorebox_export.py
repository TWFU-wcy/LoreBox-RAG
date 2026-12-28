# -*- coding: utf-8 -*-
r"""
LoreBox RAG — U盘便携包一键打包工具
交互式选择要带走的本地模型 (.gguf) 和知识库 (knowledges/*)，
自动生成开箱即用的离线便携 ZIP 压缩包（默认输出到 dist\），
解压到目标电脑后无需 Python 环境即可直接双击 LoreBox_启动.bat 运行。
"""
import argparse
import datetime
import json
import os
import sys
import zipfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = BASE_DIR / "models"
KNOWLEDGES_DIR = BASE_DIR / "knowledges"
DIST_DIR = BASE_DIR / "dist"

# 二进制大文件（已高度压缩/量化）使用存储模式以实现秒级打包
STORE_EXTS = {".gguf", ".bin", ".onnx", ".zip", ".7z", ".png", ".jpg", ".jpeg", ".webp"}

README_BEFORE_USE_TEXT = "\r\n".join([
    "====================================================================",
    "                  知匣 LoreBox RAG · 使用前请看",
    "                        由 @TWFU-wcy 制作",
    "                 GitHub: https://github.com/TWFU-wcy",
    "====================================================================",
    "",
    "使用声明",
    "--------------------------------------------------------------------",
    "知匣是课程资料的本地检索与复习工具，仅供个人日常学习、自学和复习使用。",
    "- 是否允许在考试、测验或其他考核中使用，以任课老师和学校的要求为准，由使用者自行判断并承担责任。",
    "- 回答由本地模型根据知识库原文生成，可能有错，命令和配置请以原文为准。",
    "- 知识库内容仅供个人学习，请勿转卖或公开传播。",
    "",
    "一、使用前请注意电脑配置",
    "--------------------------------------------------------------------",
    "1. 系统与浏览器：建议使用 Windows 10 / 11（64 位）及新版 Edge / Chrome 浏览器。",
    "2. 显卡与显存（自动检测 NVIDIA / AMD / Intel Vulkan 显卡，优先独显、同级选显存最大）：",
    "   - 按所选模型文件大小、GGUF 层数与当前空闲显存自动估算 GPU 卸载层数（-ngl）与上下文长度（-c 8192 或 4096）；",
    "     估算失败时回退旧版显存分级（>= 6.5 GB 全层 / 3.5~6.5 GB 混合 / < 3.5 GB 纯 CPU）。",
    "   - 无独显或空闲显存不足（或 GPU 启动超时）：自动切换为纯 CPU 模式（上下文自动降为 4096），",
    "     仍可正常使用，但回答生成速度会明显变慢；低配电脑建议换用 1.5B 的轻量 .gguf 模型。",
    "3. 内存与硬盘：",
    "   - 运行 7B 模型建议至少 16 GB 内存；运行 1.5B 模型 8 GB 内存即可。",
    "   - 建议将压缩包解压到本地硬盘后运行，避免直接在 U 盘里读写导致加载过慢。",
    "4. 运行环境：日常检索与问答全程纯离线、无需安装 Python；仅在本地新建/导入知识库时需要 Python 3 环境。",
    "",
    "二、快速启动与关闭",
    "--------------------------------------------------------------------",
    "1. 请先将压缩包完整解压到本地目录，切勿在压缩软件内直接双击运行。",
    "2. 双击 LoreBox_启动.bat，等待模型加载就绪（约 3~15 秒），浏览器会自动打开本地页面。",
    "   （默认自动探测 8787~8795 空闲端口，仅监听本机 127.0.0.1，不上传任何数据。）",
    "3. 使用结束后，双击 LoreBox_停止.bat 即可安全关闭后台服务。",
    "",
    "三、如何导入知识库",
    "--------------------------------------------------------------------",
    "支持格式：.md / .txt / .docx / .pdf / .html（首次导入需安装 Python 3 并运行 pip install -r requirements.txt）",
    "1. 方式一（拖拽导入）：直接把文档文件夹（或单个文件）拖到 LoreBox_导入知识库.bat 图标上松手。",
    "2. 方式二（双击选择）：双击 LoreBox_导入知识库.bat，在弹出窗口中选择目标文档文件夹。",
    "3. 按提示输入知识库名称（直接回车默认使用文件夹名），脚本会自动切片、编码并同步到前端目录。",
    "4. 导入完成后，回到浏览器点击顶部知识库下拉框旁的刷新按钮即可立即切换，无需重启服务。",
    "5. 免 Python 复用：若已有打包好的知识库文件夹，直接复制到 knowledges\\ 目录下，",
    "   重新双击 LoreBox_启动.bat 即可自动识别使用。",
    "",
    "四、如何增加或切换本地模型",
    "--------------------------------------------------------------------",
    "1. 准备 .gguf 格式的本地量化模型（推荐 Q4_K_M 量化版本，如 Qwen2.5-7B / 1.5B 等）。",
    "2. 将下载好的 .gguf 文件直接放入根目录的 models\\ 文件夹内（若是分卷模型如 00001-of-00002 / 00002-of-00002，请把所有分卷一并放入）。",
    "3. 重新双击 LoreBox_启动.bat：",
    "   - models\\ 中只有 1 个模型时，自动直接加载启动。",
    "   - models\\ 中有多个模型时，终端会列出编号菜单，输入对应数字回车即可切换底座模型（回车默认选 1）。",
    "",
])


def fmt_size(num_bytes):
    if num_bytes >= 1024 ** 3:
        return f"{num_bytes / (1024 ** 3):.2f} GB"
    if num_bytes >= 1024 ** 2:
        return f"{num_bytes / (1024 ** 2):.1f} MB"
    if num_bytes >= 1024:
        return f"{num_bytes / 1024:.1f} KB"
    return f"{num_bytes} B"


def dir_size(path):
    total = 0
    for root, _, files in os.walk(path):
        for fn in files:
            try:
                total += os.path.getsize(os.path.join(root, fn))
            except OSError:
                pass
    return total


def scan_models():
    if not MODELS_DIR.exists():
        return []
    out = []
    for p in sorted(MODELS_DIR.glob("*.gguf")):
        if p.is_file():
            out.append({"name": p.name, "path": p, "size": p.stat().st_size})
    return out


def scan_knowledges():
    if not KNOWLEDGES_DIR.exists():
        return []
    out = []
    for sub in sorted(KNOWLEDGES_DIR.iterdir()):
        if not sub.is_dir():
            continue
        mf = sub / "manifest.json"
        if not mf.exists():
            continue
        try:
            m = json.loads(mf.read_text(encoding="utf-8"))
        except Exception:
            continue
        stats = m.get("stats") or {}
        out.append({
            "folder": sub.name,
            "path": sub,
            "id": m.get("id") or sub.name,
            "name": m.get("name") or sub.name,
            "subtitle": m.get("subtitle") or "",
            "icon": m.get("icon") or "",
            "mode": m.get("mode") or "qa",
            "modules": stats.get("modules", 0),
            "items": stats.get("items", 0),
            "size": dir_size(sub),
        })
    return out


def parse_selection(raw, total, default_all=True):
    s = (raw or "").strip().lower()
    if not s:
        return list(range(total)) if default_all else []
    if s in ("all", "a", "*"):
        return list(range(total))
    if s in ("none", "n", "0", "-"):
        return []
    chosen = []
    seen = set()
    for part in s.replace("，", ",").replace(" ", ",").split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            ab = part.split("-", 1)
            if ab[0].isdigit() and ab[1].isdigit():
                a, b = int(ab[0]), int(ab[1])
                for idx in range(min(a, b), max(a, b) + 1):
                    if 1 <= idx <= total and (idx - 1) not in seen:
                        seen.add(idx - 1)
                        chosen.append(idx - 1)
        elif part.isdigit():
            idx = int(part)
            if 1 <= idx <= total and (idx - 1) not in seen:
                seen.add(idx - 1)
                chosen.append(idx - 1)
    return chosen


def build_knowledges_index(selected_kbs):
    packs = []
    for k in selected_kbs:
        packs.append({
            "id": k["id"],
            "path": k["folder"],
            "name": k["name"],
            "subtitle": k["subtitle"],
            "icon": k["icon"],
            "mode": k["mode"],
            "modules": k["modules"],
            "items": k["items"],
        })
    return {
        "schemaVersion": 2,
        "defaultPack": packs[0]["id"] if packs else "",
        "packs": packs,
    }


def add_file_to_zip(zf, abs_path, arc_path):
    ext = abs_path.suffix.lower()
    comp = zipfile.ZIP_STORED if ext in STORE_EXTS else zipfile.ZIP_DEFLATED
    zf.write(str(abs_path), arcname=arc_path, compress_type=comp)


def add_dir_to_zip(zf, abs_dir, arc_prefix, skip_rel=None):
    skip_rel = skip_rel or set()
    for root, dirs, files in os.walk(abs_dir):
        dirs[:] = [d for d in dirs if d != "__pycache__" and not d.startswith(".")]
        rel_root = Path(root).relative_to(abs_dir)
        # 跳过指定子目录
        rel_posix = rel_root.as_posix()
        if rel_posix in skip_rel:
            dirs[:] = []
            continue
        for fn in sorted(files):
            if fn.endswith(".pyc") or fn.startswith("."):
                continue
            fp = Path(root) / fn
            rel_file = (rel_root / fn).as_posix()
            if rel_file in skip_rel:
                continue
            arc = f"{arc_prefix}/{rel_file}" if rel_file != "." else arc_prefix
            add_file_to_zip(zf, fp, arc)


def export_portable_zip(selected_models, selected_kbs, out_path):
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    root_name = "LoreBox_RAG"

    print(f"\n[开始打包] 目标文件：{out_path}")
    print("提示：.gguf 模型与 .bin 向量采用高速直写模式，大文件也会很快完成...")

    with zipfile.ZipFile(str(out_path), "w", compression=zipfile.ZIP_DEFLATED, allowZip64=True) as zf:
        # 1. 启动器与说明
        for fn in ["LoreBox_启动.bat", "LoreBox_停止.bat", "LoreBox_导入知识库.bat", "README.md", "requirements.txt", "LICENSE", "THIRD_PARTY_NOTICES.md"]:
            fp = BASE_DIR / fn
            if fp.exists():
                add_file_to_zip(zf, fp, f"{root_name}/{fn}")

        # 写入「使用前请看.txt」（UTF-8 with BOM + CRLF，兼容各版本 Windows 记事本）
        zf.writestr(
            f"{root_name}/使用前请看.txt",
            README_BEFORE_USE_TEXT.encode("utf-8-sig"),
            compress_type=zipfile.ZIP_DEFLATED,
        )

        # 2. 推理引擎 bin/
        if (BASE_DIR / "bin").exists():
            print("  - 打包推理引擎 bin/ ...")
            add_dir_to_zip(zf, BASE_DIR / "bin", f"{root_name}/bin")

        # 3. 工具脚本 tools/
        if (BASE_DIR / "tools").exists():
            print("  - 打包工具脚本 tools/ ...")
            add_dir_to_zip(zf, BASE_DIR / "tools", f"{root_name}/tools")

        # 4. 前端 web/（跳过旧 web/knowledges 与本机索引，按勾选重建）
        if (BASE_DIR / "web").exists():
            print("  - 打包离线前端 web/ ...")
            add_dir_to_zip(
                zf,
                BASE_DIR / "web",
                f"{root_name}/web",
                skip_rel={"knowledges", "knowledges_index.json", "knowledges_index.local.json"},
            )

        # 5. 写入仅含所选知识库的 web/knowledges_index.json
        idx_obj = build_knowledges_index(selected_kbs)
        zf.writestr(
            f"{root_name}/web/knowledges_index.json",
            json.dumps(idx_obj, ensure_ascii=False, indent=2),
            compress_type=zipfile.ZIP_DEFLATED,
        )

        # 6. 写入所选知识库（同步写入 knowledges/ 和 web/knowledges/，目标电脑免 Python 也能直接跑）
        if selected_kbs:
            for k in selected_kbs:
                print(f"  - 打包知识库：{k['name']} ({k['items']} 条, {fmt_size(k['size'])}) ...")
                add_dir_to_zip(zf, k["path"], f"{root_name}/knowledges/{k['folder']}")
                add_dir_to_zip(zf, k["path"], f"{root_name}/web/knowledges/{k['folder']}")
        else:
            zf.writestr(f"{root_name}/knowledges/.keep", "")
            zf.writestr(f"{root_name}/web/knowledges/.keep", "")

        # 7. 写入所选模型
        if selected_models:
            for m in selected_models:
                print(f"  - 打包模型：{m['name']} ({fmt_size(m['size'])}) ...")
                add_file_to_zip(zf, m["path"], f"{root_name}/models/{m['name']}")
        else:
            zf.writestr(f"{root_name}/models/.keep", "")

    final_size = out_path.stat().st_size
    print(f"\n[完成] 便携包已生成：{out_path}")
    print(f"       压缩包体积：{fmt_size(final_size)}")
    print("       使用方式：复制到 U 盘 -> 在目标电脑解压 -> 双击 LoreBox_启动.bat 即可离线使用。")
    return out_path


def main():
    parser = argparse.ArgumentParser(description="LoreBox RAG U盘便携包打包工具")
    parser.add_argument("--models", help="非交互指定模型编号（如 1,2 / all / none）")
    parser.add_argument("--kbs", help="非交互指定知识库编号（如 1,2 / all / none）")
    parser.add_argument("--out", help="自定义输出 zip 路径")
    parser.add_argument("--list", action="store_true", help="仅列出可选模型和知识库")
    args = parser.parse_args()

    models = scan_models()
    kbs = scan_knowledges()

    print("============================================================")
    print("  知匣 LoreBox RAG — U盘便携包打包工具")
    print("============================================================\n")

    print(f"[本地模型] 共 {len(models)} 个 (models/):")
    if models:
        for i, m in enumerate(models, 1):
            print(f"  [{i}] {m['name']}  ({fmt_size(m['size'])})")
    else:
        print("  (未检测到 .gguf 模型)")

    print(f"\n[本地知识库] 共 {len(kbs)} 个 (knowledges/):")
    if kbs:
        for i, k in enumerate(kbs, 1):
            print(f"  [{i}] {k['name']}  ({k['modules']} 模块 / {k['items']} 条, {fmt_size(k['size'])})")
    else:
        print("  (未检测到知识库)")

    if args.list:
        return

    if args.models is not None:
        m_indices = parse_selection(args.models, len(models), default_all=True)
    else:
        print("\n请选择要带走的模型（输入编号，多个用逗号分隔如 1,2；输入 all 全选；输入 none 不带模型；直接回车默认全选）：")
        m_raw = input("模型选择 [默认 all]: ")
        m_indices = parse_selection(m_raw, len(models), default_all=True)

    if args.kbs is not None:
        k_indices = parse_selection(args.kbs, len(kbs), default_all=True)
    else:
        print("\n请选择要带走的知识库（输入编号，多个用逗号分隔；输入 all 全选；输入 none 不带知识库；直接回车默认全选）：")
        k_raw = input("知识库选择 [默认 all]: ")
        k_indices = parse_selection(k_raw, len(kbs), default_all=True)

    sel_models = [models[i] for i in m_indices]
    sel_kbs = [kbs[i] for i in k_indices]

    print("\n已选清单：")
    print("  模型  :", ", ".join(m["name"] for m in sel_models) if sel_models else "（无）")
    print("  知识库:", ", ".join(k["name"] for k in sel_kbs) if sel_kbs else "（无）")

    if args.out:
        out_path = Path(args.out)
    else:
        ts = datetime.datetime.now().strftime("%Y%m%d_%H%M")
        out_path = DIST_DIR / f"LoreBox_便携包_{ts}.zip"

    export_portable_zip(sel_models, sel_kbs, out_path)


if __name__ == "__main__":
    main()
