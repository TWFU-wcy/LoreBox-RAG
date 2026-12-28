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
    "============================================================",
    "  知匣 LoreBox RAG  ·  离线本地知识库工作台",
    "  @TWFU-wcy  |  https://github.com/TWFU-wcy/LoreBox-RAG",
    "============================================================",
    "",
    "使用声明",
    "- 仅供个人日常学习、自学和复习使用；考核场景是否允许请以学校/老师要求为准。",
    "- 回答由本地模型根据原文生成，可能有误，命令和配置请以原文为准。",
    "- 知识库内容请勿转卖或公开传播。",
    "",
    "三步上手（日常使用不需要安装 Python）",
    "1. 把压缩包完整解压到本地硬盘（不要在压缩软件里直接双击）。",
    "2. 双击 LoreBox_启动.bat，等待浏览器自动打开。",
    "   （如果缺少组件或模型，脚本会自动检测配置并引导你一键下载。）",
    "3. 用完后双击 LoreBox_停止.bat，或直接关掉任务栏最小化的黑色模型窗口。",
    "   （只关浏览器标签页不会停止后台模型。）",
    "",
    "其他操作",
    "- 导入自己的文档：双击 LoreBox_导入知识库.bat（或把文件夹拖到它图标上），按提示一步步来。",
    "- 复制现成知识库：直接把知识库文件夹放进 knowledges\\ 目录，再双击启动即可。",
    "- 增加或换模型：把 .gguf 模型放进 models\\ 目录（分卷模型两个都要放），再双击启动即可。",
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


def c(text, code):
    return f"\033[{code}m{text}\033[0m" if _COLOR_ON else text


def export_portable_zip(selected_models, selected_kbs, out_path):
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    root_name = "LoreBox_RAG"

    print()
    print(c("------------------------------------------------------------", "36"))
    print(c("[开始打包] ", "36;1") + str(out_path))
    print(c("提示：模型与向量采用直写模式，大文件也会很快完成...", "90"))
    print(c("------------------------------------------------------------", "36"))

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
    print()
    print(c("============================================================", "32"))
    print(c("  [完成] 便携包已生成！", "32;1"))
    print(f"  文件位置：{out_path}")
    print(f"  压缩体积：{fmt_size(final_size)}")
    print(c("  下一步：拷给目标电脑 -> 完整解压 -> 双击 LoreBox_启动.bat（免 Python）", "90"))
    print(c("============================================================", "32"))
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

    print()
    print(c("============================================================", "36"))
    print(c("  知匣 LoreBox RAG  U盘便携包打包工具", "1"))
    print(c("  自由勾选要带走的模型与知识库  ·  目标电脑解压即用", "90"))
    print(c("============================================================", "36"))

    print()
    print(c(f"[本地模型] 共 {len(models)} 个 (models/):", "36;1"))
    if models:
        print(c(f"  {'编号':<4} {'文件名':<40} {'大小':>10}", "90"))
        for i, m in enumerate(models, 1):
            nm = m["name"] if len(m["name"]) <= 38 else (m["name"][:35] + "...")
            print(f"  [{i}]  {nm:<40} {fmt_size(m['size']):>10}")
        print(c("  提示：目标电脑已有相同模型（如机房更新）可输入 none，只打轻量更新包。", "33"))
    else:
        print(c("  (未检测到 .gguf 模型，将生成不含模型的轻量包)", "90"))

    print()
    print(c(f"[本地知识库] 共 {len(kbs)} 个 (knowledges/):", "36;1"))
    if kbs:
        print(c(f"  {'编号':<4} {'知识库名称':<22} {'规模':<18} {'大小':>10}", "90"))
        for i, k in enumerate(kbs, 1):
            scale = f"{k['modules']} 模块 / {k['items']} 条"
            print(f"  [{i}]  {k['name']:<22} {scale:<18} {fmt_size(k['size']):>10}")
    else:
        print(c("  (未检测到知识库)", "90"))

    if args.list:
        return

    if args.models is not None:
        m_indices = parse_selection(args.models, len(models), default_all=True)
    else:
        print("\n选择模型（如 1 / 1,2 / all 全选 / none 不带模型；直接回车=全选）：")
        m_raw = input("模型选择 [默认 all]: ")
        m_indices = parse_selection(m_raw, len(models), default_all=True)

    if args.kbs is not None:
        k_indices = parse_selection(args.kbs, len(kbs), default_all=True)
    else:
        print("\n选择知识库（如 1 / 1,2 / all 全选 / none 不带知识库；直接回车=全选）：")
        k_raw = input("知识库选择 [默认 all]: ")
        k_indices = parse_selection(k_raw, len(kbs), default_all=True)

    sel_models = [models[i] for i in m_indices]
    sel_kbs = [kbs[i] for i in k_indices]

    print()
    print(c("------------------------------------------------------------", "90"))
    print("  已选模型  : " + (c(", ".join(m["name"] for m in sel_models), "32") if sel_models else c("（不带模型 · 轻量更新包）", "33")))
    print("  已选知识库: " + (c(", ".join(k["name"] for k in sel_kbs), "32") if sel_kbs else c("（无）", "90")))
    print(c("------------------------------------------------------------", "90"))

    if args.out:
        out_path = Path(args.out)
    else:
        ts = datetime.datetime.now().strftime("%Y%m%d_%H%M")
        out_path = DIST_DIR / f"LoreBox_便携包_{ts}.zip"

    export_portable_zip(sel_models, sel_kbs, out_path)


if __name__ == "__main__":
    main()
