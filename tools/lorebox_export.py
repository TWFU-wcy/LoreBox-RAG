# -*- coding: utf-8 -*-
r"""
LoreBox RAG — 离线便携包一键打包工具
交互式向导选择要带走的本地模型 (.gguf) 和知识库 (knowledges/*)，
支持鼠标左键点击、滚轮、方向键、空格、翻页滚动与全选/不选操作栏，
自动校验必需文件、分卷完整性、磁盘空间与下载 SHA-256，
以原子方式生成开箱即用的离线便携 ZIP 压缩包（默认输出到 dist\），
解压到目标电脑后无需 Python 环境即可直接双击 LoreBox_启动.bat 运行。
"""
import argparse
import ctypes
from ctypes import wintypes
import datetime
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import unicodedata
import zipfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = BASE_DIR / "models"
KNOWLEDGES_DIR = BASE_DIR / "knowledges"
DIST_DIR = BASE_DIR / "dist"

# 二进制大文件（已高度压缩/量化）使用存储模式以实现秒级打包
STORE_EXTS = {".gguf", ".bin", ".onnx", ".zip", ".7z", ".png", ".jpg", ".jpeg", ".webp"}
LINE_WIDTH = 72
CANVAS_WIDTH = 78
SHARD_RE = re.compile(r"^(.*)-(\d{5})-of-(\d{5})\.gguf$", re.IGNORECASE)

# 官方上游轻量模型校验信息（与 tools/lorebox_helper.ps1 及 docs/CHECKSUMS.md 保持一致）
MODEL_3B_FILENAME = "qwen2.5-3b-instruct-q4_k_m.gguf"
MODEL_3B_SHA256 = "626b4a6678b86442240e33df819e00132d3ba7dddfe1cdc4fbb18e0a9615c62d"
MODEL_3B_BYTES = 2104932768
MODEL_3B_LICENSE_NOTICE = "许可提醒：已勾选 Qwen2.5-3B（Qwen Research License 非商用研究许可），仅供个人学习与研究评估，请勿用于商业用途。"

MODEL_15B_FILENAME = "qwen2.5-1.5b-instruct-q4_k_m.gguf"
MODEL_15B_SHA256 = "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e"
MODEL_15B_BYTES = 1117320736

# 官方运行组件精确字节数与 SHA-256 清单（与 tools/lorebox_helper.ps1 及 docs/CHECKSUMS.md 保持一致）
RUNTIME_CHECKSUM_MANIFEST = {
    "bin/llama-server.exe": (10240, "c411a9dcb733c1445107df83e439315e6838181c46be0349aa94bc208fb3c9ef"),
    "bin/llama-server-impl.dll": (10654208, "55ec123488d1fcaa5f40ef57ef7808530aee16d9bbbf8a53c14e1230b8d0dcaf"),
    "bin/llama-common.dll": (8945152, "45843ec748331db051f25adbfe14e4d98cb1a08bce244b9f9c630dbedac42fe7"),
    "bin/llama.dll": (4700672, "785f892304e4abe5d3afb09e92abe2a82df5c10e8b70c2607eceb20285a3ed7e"),
    "bin/mtmd.dll": (3515904, "adc32ae765418e41e58e73e8e070afd22b713018cddb8e6a4e1270e390fd69b8"),
    "bin/ggml.dll": (78848, "89c21eda5224ec31819cb83d5f48a5286d46270c0c1c27627274e3c7d487a3ec"),
    "bin/ggml-base.dll": (889856, "dc4c05d2e2eb3525dfc12910642a4fb7b338bbaab05f418bb71bfd0dc39d8fef"),
    "bin/ggml-vulkan.dll": (8462336, "27e41ee522890a3dc8e8799ded3c01068e3eef5d605a9ea02bd75f1acb78dcfa"),
    "bin/ggml-cpu-x64.dll": (1002496, "6664e3fd55d496bb850b9b1e3de526eb4ccecaef492ac284ea57b4a8b583c629"),
    "bin/libomp.dll": (856064, "1e4222f195d84e7355109d778e751dfe3c085e42c947f7fe3d7853181329dd40"),
    "web/assets/bge_model_quantized.onnx": (24010842, "15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc"),
    "web/assets/ort-wasm-simd.wasm": (10595041, "f533b5f21790563d7556c611c3835ac65848ee326da2689aac54ed7d9cc8c6a4"),
}

# 官方模型精确字节数、SHA-256 与选档说明（小写文件名 -> 元数据）
MODEL_CHECKSUM_MANIFEST = {
    "qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf": {
        "bytes": 3993201344,
        "sha256": "dfce12e3862a5283ccfb88221b48480e58745165de856439950d0f22590580db",
        "repo": "Qwen2.5-7B-Instruct-GGUF",
        "tier": "7b",
        "non_commercial": False,
        "suitability": "主力档，建议 8GB 显存独显或 16GB 内存，正确率最高",
    },
    "qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf": {
        "bytes": 689872288,
        "sha256": "539cf93f78e887edea1c04e2d7d8cdaca9d01dae9c9025bcb8accbe29df3d72a",
        "repo": "Qwen2.5-7B-Instruct-GGUF",
        "tier": "7b",
        "non_commercial": False,
        "suitability": "主力档，建议 8GB 显存独显或 16GB 内存，正确率最高",
    },
    MODEL_3B_FILENAME: {
        "bytes": MODEL_3B_BYTES,
        "sha256": MODEL_3B_SHA256,
        "repo": "Qwen2.5-3B-Instruct-GGUF",
        "tier": "3b",
        "non_commercial": True,
        "suitability": "均衡档，8GB 内存或核显优先推荐，正确率明显好于 1.5B（非商用研究许可）",
    },
    MODEL_15B_FILENAME: {
        "bytes": MODEL_15B_BYTES,
        "sha256": MODEL_15B_SHA256,
        "repo": "Qwen2.5-1.5B-Instruct-GGUF",
        "tier": "1.5b",
        "non_commercial": False,
        "suitability": "保底档，4GB 内存、纯 CPU 即可运行，老办公本可用",
    },
}

# 导出便携包必需的核心文件（缺失任何一项则中止导出，绝不静默跳过报成功）
REQUIRED_BASE_FILES = [
    "LoreBox_启动.bat",
    "LoreBox_停止.bat",
    "bin/llama-server.exe",
    "bin/llama-server-impl.dll",
    "bin/llama-common.dll",
    "bin/llama.dll",
    "bin/mtmd.dll",
    "bin/ggml.dll",
    "bin/ggml-base.dll",
    "bin/ggml-vulkan.dll",
    "bin/ggml-cpu-x64.dll",
    "bin/libomp.dll",
    "tools/lorebox_helper.ps1",
    "web/index.html",
    "web/assets/ort.wasm.min.js",
    "web/assets/vocab.txt",
    "web/assets/bge_model_quantized.onnx",
    "web/assets/ort-wasm-simd.wasm",
]

DISK_SAFETY_MARGIN = 256 * 1024 * 1024  # 预留 256 MB 磁盘余量

# 启动时放宽输出编码错误处理，避免 CP936 下遇到生僻字/Emoji 崩溃
for _stream in (sys.stdout, sys.stderr):
    if _stream is not None and hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(errors="replace")
        except Exception:
            pass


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


def display_width(text):
    """计算字符串在等宽终端中的显示列宽（CJK/全角占 2 列，ASCII 占 1 列）。"""
    if not text:
        return 0
    w = 0
    for ch in text:
        code = ord(ch)
        if code < 0x20:
            continue
        if code in (0x2014, 0x2026) or (0x2018 <= code <= 0x201F):
            w += 2
            continue
        ea = unicodedata.east_asian_width(ch)
        if ea in ("W", "F"):
            w += 2
        else:
            w += 1
    return w


def truncate_width(text, max_width):
    if not text:
        return ""
    if display_width(text) <= max_width:
        return text
    if max_width <= 3:
        return "." * max(0, max_width)
    limit = max_width - 3
    out = []
    w = 0
    for ch in text:
        cw = display_width(ch)
        if w + cw > limit:
            break
        out.append(ch)
        w += cw
    return "".join(out) + "..."


def pad_right(text, width):
    t = truncate_width(text, width)
    pad = width - display_width(t)
    return t + (" " * pad if pad > 0 else "")


def pad_left(text, width):
    t = truncate_width(text, width)
    pad = width - display_width(t)
    return (" " * pad if pad > 0 else "") + t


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


def verify_file_sha256(path, expected_sha256):
    """分块流式计算并校验文件 SHA-256，返回 (ok, actual_hex)。"""
    expected = (expected_sha256 or "").strip().lower()
    if not expected:
        return True, ""
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(4 * 1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    actual = h.hexdigest().lower()
    return actual == expected, actual


def check_free_disk_space(target_dir, required_bytes, label="操作", safety_margin=DISK_SAFETY_MARGIN):
    """检查目标目录所在磁盘剩余空间是否充足，返回 (ok, free_bytes, needed_bytes)。"""
    probe = Path(target_dir)
    while not probe.exists() and probe != probe.parent:
        probe = probe.parent
    needed = max(0, int(required_bytes)) + max(0, int(safety_margin))
    try:
        usage = shutil.disk_usage(str(probe))
        free_b = int(usage.free)
    except OSError:
        return True, -1, needed
    if free_b < needed:
        return False, free_b, needed
    return True, free_b, needed


def verify_gguf_header(path):
    """快速校验 GGUF 文件头（至少 24 字节、magic=GGUF、version 为 2 或 3）。"""
    try:
        p = Path(path)
        if not p.is_file() or p.stat().st_size < 24:
            return False
        with open(p, "rb") as f:
            hdr = f.read(8)
        if len(hdr) < 8 or hdr[:4] != b"GGUF":
            return False
        ver = int.from_bytes(hdr[4:8], "little")
        return ver in (2, 3)
    except OSError:
        return False


def has_3b_model(selected_models):
    """检测已选模型列表中是否包含 Qwen2.5-3B（非商用研究许可）。"""
    for m in (selected_models or []):
        name = str(m.get("name") or "").lower()
        if "qwen2.5-3b" in name:
            return True
        for fp in (m.get("files") or []):
            if "qwen2.5-3b" in Path(fp).name.lower():
                return True
    return False


def get_model_suitability_tag(name, size=0):
    low = str(name or "").lower()
    if "qwen2.5-7b" in low:
        return "主力档 · 8G显存/16G内存"
    if "qwen2.5-3b" in low:
        return "均衡档 · 8G内存/核显 · 非商用"
    if "qwen2.5-1.5b" in low:
        return "保底档 · 4G内存/纯CPU"
    if size >= int(3.2 * 1024 ** 3):
        return "大体积模型"
    if size >= int(1.6 * 1024 ** 3):
        return "中等体积模型"
    return "轻量模型"


def _quick_check_model_integrity(files, missing_shards):
    """扫描阶段快速完整性检查（缺分卷 / 官方精确大小 / GGUF 文件头）。"""
    if missing_shards:
        return f"缺少分卷 {', '.join(missing_shards)}"
    for fp in files:
        p = Path(fp)
        if not p.is_file() or p.stat().st_size == 0:
            return f"文件不存在或为空：{p.name}"
        if not verify_gguf_header(p):
            return f"文件头损坏（非有效 GGUF）：{p.name}"
        spec = MODEL_CHECKSUM_MANIFEST.get(p.name.lower())
        if spec and p.stat().st_size != spec["bytes"]:
            return f"大小异常（期望 {fmt_size(spec['bytes'])}，实际 {fmt_size(p.stat().st_size)}）：{p.name}"
    return ""


def scan_models():
    """扫描 models/*.gguf，自动将分卷模型合并为一条逻辑模型记录，并执行快速完整性预检。"""
    if not MODELS_DIR.exists():
        return []
    files = [p for p in sorted(MODELS_DIR.glob("*.gguf")) if p.is_file()]
    shard_groups = {}
    singles = []

    for p in files:
        match = SHARD_RE.match(p.name)
        if match:
            prefix = match.group(1)
            idx = int(match.group(2))
            total = int(match.group(3))
            key = (prefix.lower(), total)
            if key not in shard_groups:
                shard_groups[key] = {
                    "prefix": prefix,
                    "total": total,
                    "shards": {},
                }
            shard_groups[key]["shards"][idx] = p
        else:
            integrity_err = _quick_check_model_integrity([p], [])
            singles.append({
                "name": p.name,
                "files": [p],
                "path": p,
                "size": p.stat().st_size,
                "kind": "单文件",
                "missing_shards": [],
                "integrity_error": integrity_err,
            })

    out = []
    for key in sorted(shard_groups.keys()):
        g = shard_groups[key]
        prefix = g["prefix"]
        total = g["total"]
        shards = g["shards"]
        present_files = [shards[i] for i in sorted(shards.keys())]
        missing = []
        for i in range(1, total + 1):
            if i not in shards:
                missing.append(f"{prefix}-{i:05d}-of-{total:05d}.gguf")
        integrity_err = _quick_check_model_integrity(present_files, missing)
        out.append({
            "name": f"{prefix}.gguf",
            "files": present_files,
            "path": present_files[0],
            "size": sum(fp.stat().st_size for fp in present_files),
            "kind": f"分卷 {total} 卷",
            "missing_shards": missing,
            "integrity_error": integrity_err,
        })

    out.extend(singles)
    out.sort(key=lambda item: item["name"].lower())
    return out


def scan_knowledges(warnings_out=None):
    """扫描 knowledges/*/manifest.json；坏 manifest 告警跳过，重复 id 告警并消歧保留。"""
    if not KNOWLEDGES_DIR.exists():
        return []
    out = []
    seen_ids = set()
    for sub in sorted(KNOWLEDGES_DIR.iterdir()):
        if not sub.is_dir():
            continue
        mf = sub / "manifest.json"
        if not mf.exists():
            continue
        try:
            m = json.loads(mf.read_text(encoding="utf-8"))
            if not isinstance(m, dict):
                raise ValueError("manifest 根节点不是 JSON 对象")
        except Exception as e:
            msg = f"跳过损坏的知识库 manifest：{sub.name}/manifest.json（{e}）"
            if warnings_out is not None:
                warnings_out.append(msg)
            else:
                print(c(f"[提示] {msg}", "33"))
            continue

        files_cfg = m.get("files") if isinstance(m.get("files"), dict) else {}
        kb_name = files_cfg.get("kb") or "kb.json"
        if not (sub / kb_name).is_file():
            msg = f"跳过不完整的知识库：{sub.name}（缺少 {kb_name}）"
            if warnings_out is not None:
                warnings_out.append(msg)
            else:
                print(c(f"[提示] {msg}", "33"))
            continue

        pid = str(m.get("id") or sub.name).strip() or sub.name
        if pid in seen_ids:
            new_pid = f"{pid}__{sub.name}"
            suffix = 2
            while new_pid in seen_ids:
                new_pid = f"{pid}__{sub.name}_{suffix}"
                suffix += 1
            msg = f"检测到重复知识库 ID '{pid}'（目录：{sub.name}），已自动消歧为 '{new_pid}'。"
            if warnings_out is not None:
                warnings_out.append(msg)
            else:
                print(c(f"[提示] {msg}", "33"))
            pid = new_pid
        seen_ids.add(pid)

        stats = m.get("stats") if isinstance(m.get("stats"), dict) else {}
        out.append({
            "folder": sub.name,
            "path": sub,
            "id": pid,
            "name": str(m.get("name") or pid),
            "subtitle": str(m.get("subtitle") or ""),
            "icon": str(m.get("icon") or ""),
            "mode": str(m.get("mode") or "qa"),
            "modules": int(stats.get("modules", 0) or 0),
            "items": int(stats.get("items", 0) or 0),
            "size": dir_size(sub),
        })
    return out


def download_official_model(model_key="1.5b"):
    """通过国内魔搭优先线路下载官方推荐模型（'1.5b' 或 '3b'），含磁盘检查、停滞超时与 SHA-256 校验。"""
    key = str(model_key or "1.5b").strip().lower()
    if key == "3b":
        fname = MODEL_3B_FILENAME
        label = "均衡档 3B"
    else:
        fname = MODEL_15B_FILENAME
        label = "保底档 1.5B"
    spec = MODEL_CHECKSUM_MANIFEST[fname]
    expected_sha = spec["sha256"]
    expected_bytes = spec["bytes"]
    repo = spec["repo"]

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    dest_final = MODELS_DIR / fname
    dest_part = MODELS_DIR / (fname + ".part")

    if spec.get("non_commercial"):
        print(c(f"\n[提示] {MODEL_3B_LICENSE_NOTICE}", "33"))

    # 若目标文件已存在，先校验大小与完整性
    if dest_final.exists():
        print(c(f"\n  检测到本地已存在 {fname}，正在校验完整性与 SHA-256...", "90"))
        size_ok = dest_final.stat().st_size == expected_bytes
        ok_existing = size_ok and verify_file_sha256(dest_final, expected_sha)[0]
        if ok_existing:
            print(c(f"[完成] 已有{label}模型校验通过：{fname}", "32"))
            return {
                "name": fname,
                "files": [dest_final],
                "path": dest_final,
                "size": dest_final.stat().st_size,
                "kind": "单文件",
                "missing_shards": [],
                "integrity_error": "",
            }
        print(c(f"[提示] 已有文件 {fname} 校验未通过，已删除并重新下载。", "33"))
        dest_final.unlink(missing_ok=True)

    # 若 .part 文件已完整或超过预期大小，先验 SHA-256，防止 curl -C - 触发 416 卡死
    existing_part_size = dest_part.stat().st_size if dest_part.exists() else 0
    if existing_part_size >= expected_bytes:
        print(c(f"\n  检测到断点文件已达目标大小，正在校验 SHA-256：{dest_part.name}", "90"))
        ok_part = (existing_part_size == expected_bytes) and verify_file_sha256(dest_part, expected_sha)[0]
        if ok_part:
            os.replace(str(dest_part), str(dest_final))
            print(c(f"[完成] 断点文件校验通过，已就绪：{fname}", "32"))
            return {
                "name": fname,
                "files": [dest_final],
                "path": dest_final,
                "size": dest_final.stat().st_size,
                "kind": "单文件",
                "missing_shards": [],
                "integrity_error": "",
            }
        print(c(f"[提示] 断点文件异常（大小 {fmt_size(existing_part_size)} 但校验失败），已清理后重新下载。", "33"))
        dest_part.unlink(missing_ok=True)
        existing_part_size = 0

    # 检查磁盘剩余空间（抵扣已存在有效 .part 大小）
    need_more = max(0, expected_bytes - existing_part_size)
    space_ok, free_b, needed_b = check_free_disk_space(MODELS_DIR, need_more, f"下载{label}模型")
    if not space_ok:
        print(c(f"[错误] 磁盘空间不足！需要约 {fmt_size(needed_b)}，当前可用 {fmt_size(free_b)}。", "31"))
        return None

    urls = [
        f"https://modelscope.cn/models/Qwen/{repo}/resolve/master/{fname}",
        f"https://hf-mirror.com/Qwen/{repo}/resolve/main/{fname}",
        f"https://huggingface.co/Qwen/{repo}/resolve/main/{fname}",
    ]
    for u in urls:
        print(c(f"\n  正在下载{label}模型：{fname}", "36"))
        print(c(f"  线路：{u}", "90"))
        curl_cmd = [
            "curl.exe", "-fL", "--progress-bar", "-C", "-",
            "--connect-timeout", "15",
            "--speed-limit", "10240", "--speed-time", "30",
            "--retry", "2", "--retry-delay", "2",
            "-o", str(dest_part), u,
        ]
        try:
            rc = subprocess.call(curl_cmd)
        except FileNotFoundError:
            print(c("[错误] 未找到 curl.exe，请手动下载后放入 models\\ 目录。", "31"))
            return None

        # Range 错误（33）或 HTTP 416/22 且存在旧 .part 时：先验哈希，未通过则删 .part 从头重试一次
        if rc in (33, 22) and dest_part.exists():
            if dest_part.stat().st_size == expected_bytes:
                ok_p, _ = verify_file_sha256(dest_part, expected_sha)
                if ok_p:
                    os.replace(str(dest_part), str(dest_final))
                    print(c(f"[完成] 断点文件校验通过，已就绪：{fname}", "32"))
                    return {
                        "name": fname,
                        "files": [dest_final],
                        "path": dest_final,
                        "size": dest_final.stat().st_size,
                        "kind": "单文件",
                        "missing_shards": [],
                        "integrity_error": "",
                    }
            print(c("[提示] 续传偏移异常，正在清理断点文件并从头重试当前线路...", "33"))
            dest_part.unlink(missing_ok=True)
            retry_cmd = [
                "curl.exe", "-fL", "--progress-bar",
                "--connect-timeout", "15",
                "--speed-limit", "10240", "--speed-time", "30",
                "--retry", "1", "--retry-delay", "2",
                "-o", str(dest_part), u,
            ]
            rc = subprocess.call(retry_cmd)

        if rc == 0 and dest_part.exists() and dest_part.stat().st_size == expected_bytes:
            print(c(f"  正在校验 {fname} 的 SHA-256（可能需要几秒）...", "90"))
            ok_hash, actual = verify_file_sha256(dest_part, expected_sha)
            if ok_hash:
                os.replace(str(dest_part), str(dest_final))
                print(c(f"[完成] 校验通过，已就绪：{fname}", "32"))
                return {
                    "name": fname,
                    "files": [dest_final],
                    "path": dest_final,
                    "size": dest_final.stat().st_size,
                    "kind": "单文件",
                    "missing_shards": [],
                    "integrity_error": "",
                }
            print(c("[错误] SHA-256 校验失败，已删除损坏文件！", "31"))
            print(c(f"  期望：{expected_sha}", "33"))
            print(c(f"  实际：{actual}", "31"))
            dest_part.unlink(missing_ok=True)
            continue

        if dest_part.exists() and dest_part.stat().st_size >= expected_bytes:
            dest_part.unlink(missing_ok=True)
        print(c("[提示] 当前线路下载失败、停滞超时或文件不完整，正在切换下一条线路...", "33"))

    print(c(f"[错误] 下载或校验失败，已保留可用断点（如有）：{dest_part}", "31"))
    print(c(f"  国内手动直链：{urls[0]}", "36"))
    return None


def download_lightweight_model():
    """兼容旧调用：下载 Qwen2.5-1.5B-Instruct (Q4_K_M)。"""
    return download_official_model("1.5b")


def parse_selection_strict(raw, total, default_all=True):
    """严格解析选择表达式，返回 (indices, invalid_tokens)。"""
    s = (raw or "").strip().lower()
    if not s:
        return (list(range(total)) if default_all else []), []
    if s in ("all", "a", "*"):
        return list(range(total)), []
    if s in ("none", "n", "0", "-"):
        return [], []
    chosen = []
    invalid = []
    seen = set()
    for part in s.replace("，", ",").replace(" ", ",").split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            ab = part.split("-", 1)
            if ab[0].isdigit() and ab[1].isdigit():
                a, b = int(ab[0]), int(ab[1])
                lo, hi = min(a, b), max(a, b)
                if lo < 1 or hi > total:
                    invalid.append(part)
                    continue
                for idx in range(lo, hi + 1):
                    if (idx - 1) not in seen:
                        seen.add(idx - 1)
                        chosen.append(idx - 1)
            else:
                invalid.append(part)
        elif part.isdigit():
            idx = int(part)
            if 1 <= idx <= total:
                if (idx - 1) not in seen:
                    seen.add(idx - 1)
                    chosen.append(idx - 1)
            else:
                invalid.append(part)
        else:
            invalid.append(part)
    return chosen, invalid


def parse_selection(raw, total, default_all=True):
    chosen, _ = parse_selection_strict(raw, total, default_all=default_all)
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


def validate_export_prerequisites(selected_models, selected_kbs, base_dir=None, verify_checksums=True):
    """导出前强校验：核心文件（含 DLL）齐全且大小/SHA-256 匹配、已选模型完整且未损坏、已选知识库核心文件完整。"""
    base = Path(base_dir) if base_dir is not None else BASE_DIR
    errors = []

    for rel in REQUIRED_BASE_FILES:
        fp = base / rel
        if not fp.is_file() or fp.stat().st_size == 0:
            errors.append(f"缺少必需核心文件或文件为空：{rel}")

    if verify_checksums:
        for rel, (exp_bytes, exp_sha) in RUNTIME_CHECKSUM_MANIFEST.items():
            fp = base / rel
            if not fp.is_file():
                # 缺失已在 REQUIRED_BASE_FILES 中报错，避免重复
                if rel not in REQUIRED_BASE_FILES:
                    errors.append(f"缺少运行组件：{rel}")
                continue
            actual_bytes = fp.stat().st_size
            if actual_bytes != exp_bytes:
                errors.append(
                    f"运行组件大小异常（可能截断或版本不匹配）：{rel}（实际 {actual_bytes} B，期望 {exp_bytes} B）"
                )
                continue
            ok_sha, actual_sha = verify_file_sha256(fp, exp_sha)
            if not ok_sha:
                errors.append(
                    f"运行组件 SHA-256 校验失败：{rel}（实际 {actual_sha[:12]}...，期望 {exp_sha[:12]}...）"
                )

        # 额外检查 bin/ 下其他已存在的 DLL 不得为空或明显截断
        bin_dir = base / "bin"
        if bin_dir.is_dir():
            for dll in sorted(bin_dir.glob("*.dll")):
                rel_dll = f"bin/{dll.name}"
                if rel_dll in RUNTIME_CHECKSUM_MANIFEST:
                    continue
                try:
                    sz = dll.stat().st_size
                except OSError:
                    sz = 0
                if sz < 8192:
                    errors.append(f"推理引擎 DLL 异常或截断：{rel_dll}（大小 {sz} B）")

    for m in selected_models:
        if m.get("missing_shards"):
            errors.append(
                f"模型分卷不完整，禁止打包：{m['name']}（缺少：{', '.join(m['missing_shards'])}）"
            )
        files = m.get("files") or ([m["path"]] if m.get("path") else [])
        if not files:
            errors.append(f"模型未找到有效文件：{m.get('name', '?')}")
        for fp in files:
            p = Path(fp)
            if not p.is_file() or p.stat().st_size == 0:
                errors.append(f"模型文件不存在或为空：{p}")
                continue
            if not verify_checksums:
                continue
            if not verify_gguf_header(p):
                errors.append(f"模型文件头损坏（非有效 GGUF）：{p.name}")
                continue
            spec = MODEL_CHECKSUM_MANIFEST.get(p.name.lower())
            if spec:
                actual_bytes = p.stat().st_size
                if actual_bytes != spec["bytes"]:
                    errors.append(
                        f"模型文件大小异常（可能截断）：{p.name}（实际 {actual_bytes} B，期望 {spec['bytes']} B）"
                    )
                    continue
                ok_sha, actual_sha = verify_file_sha256(p, spec["sha256"])
                if not ok_sha:
                    errors.append(
                        f"模型文件 SHA-256 校验失败：{p.name}（实际 {actual_sha[:12]}...，期望 {spec['sha256'][:12]}...）"
                    )

    for k in selected_kbs:
        kpath = Path(k["path"])
        mf_path = kpath / "manifest.json"
        if not mf_path.is_file():
            errors.append(f"知识库缺少 manifest.json：{k.get('name', kpath.name)}")
            continue
        try:
            mf = json.loads(mf_path.read_text(encoding="utf-8"))
        except Exception as e:
            errors.append(f"知识库 manifest.json 损坏：{k.get('name', kpath.name)}（{e}）")
            continue
        files_cfg = mf.get("files") if isinstance(mf.get("files"), dict) else {}
        for req_key, default_name in (("kb", "kb.json"), ("embeddings", "embeddings.int8.bin")):
            fn = files_cfg.get(req_key) or default_name
            rf = kpath / fn
            if not rf.is_file() or rf.stat().st_size == 0:
                errors.append(f"知识库缺少核心文件或文件为空 {fn}：{k.get('name', kpath.name)}")
                continue
            if req_key == "kb":
                try:
                    json.loads(rf.read_text(encoding="utf-8"))
                except Exception as e:
                    errors.append(f"知识库 {fn} JSON 损坏：{k.get('name', kpath.name)}（{e}）")

    return errors


def add_file_to_zip(zf, abs_path, arc_path):
    ext = abs_path.suffix.lower()
    comp = zipfile.ZIP_STORED if ext in STORE_EXTS else zipfile.ZIP_DEFLATED
    zf.write(str(abs_path), arcname=arc_path, compress_type=comp)


def add_dir_to_zip(zf, abs_dir, arc_prefix, skip_rel=None):
    skip_rel = skip_rel or set()
    for root, dirs, files in os.walk(abs_dir):
        dirs[:] = [d for d in dirs if d != "__pycache__" and not d.startswith(".")]
        rel_root = Path(root).relative_to(abs_dir)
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


# ============================================================
# Win32 原生控制台 TUI 引擎（仅依赖 Python 标准库 ctypes）
# ============================================================
if os.name == "nt":
    class _COORD(ctypes.Structure):
        _fields_ = [("X", ctypes.c_short), ("Y", ctypes.c_short)]

    class _SMALL_RECT(ctypes.Structure):
        _fields_ = [
            ("Left", ctypes.c_short),
            ("Top", ctypes.c_short),
            ("Right", ctypes.c_short),
            ("Bottom", ctypes.c_short),
        ]

    class _CONSOLE_SCREEN_BUFFER_INFO(ctypes.Structure):
        _fields_ = [
            ("dwSize", _COORD),
            ("dwCursorPosition", _COORD),
            ("wAttributes", wintypes.WORD),
            ("srWindow", _SMALL_RECT),
            ("dwMaximumWindowSize", _COORD),
        ]

    class _CONSOLE_CURSOR_INFO(ctypes.Structure):
        _fields_ = [("dwSize", wintypes.DWORD), ("bVisible", wintypes.BOOL)]

    class _CHAR_UNION(ctypes.Union):
        _fields_ = [("UnicodeChar", wintypes.WCHAR), ("AsciiChar", ctypes.c_char)]

    class _KEY_EVENT_RECORD(ctypes.Structure):
        _fields_ = [
            ("bKeyDown", wintypes.BOOL),
            ("wRepeatCount", wintypes.WORD),
            ("wVirtualKeyCode", wintypes.WORD),
            ("wVirtualScanCode", wintypes.WORD),
            ("uChar", _CHAR_UNION),
            ("dwControlKeyState", wintypes.DWORD),
        ]

    class _MOUSE_EVENT_RECORD(ctypes.Structure):
        _fields_ = [
            ("dwMousePosition", _COORD),
            ("dwButtonState", wintypes.DWORD),
            ("dwControlKeyState", wintypes.DWORD),
            ("dwEventFlags", wintypes.DWORD),
        ]

    class _WINDOW_BUFFER_SIZE_RECORD(ctypes.Structure):
        _fields_ = [("dwSize", _COORD)]

    class _EVENT_UNION(ctypes.Union):
        _fields_ = [
            ("KeyEvent", _KEY_EVENT_RECORD),
            ("MouseEvent", _MOUSE_EVENT_RECORD),
            ("WindowBufferSizeEvent", _WINDOW_BUFFER_SIZE_RECORD),
        ]

    class _INPUT_RECORD(ctypes.Structure):
        _fields_ = [("EventType", wintypes.WORD), ("Event", _EVENT_UNION)]


class WinConsoleTui:
    STD_INPUT_HANDLE = -10
    STD_OUTPUT_HANDLE = -11
    ENABLE_ECHO_INPUT = 0x0004
    ENABLE_LINE_INPUT = 0x0002
    ENABLE_MOUSE_INPUT = 0x0010
    ENABLE_WINDOW_INPUT = 0x0008
    ENABLE_QUICK_EDIT_MODE = 0x0040
    ENABLE_EXTENDED_FLAGS = 0x0080
    ENABLE_VIRTUAL_TERMINAL_PROCESSING = 0x0004
    KEY_EVENT = 0x0001
    MOUSE_EVENT = 0x0002
    WINDOW_BUFFER_SIZE_EVENT = 0x0004
    FROM_LEFT_1ST_BUTTON_PRESSED = 0x0001
    DOUBLE_CLICK = 0x0002
    MOUSE_WHEELED = 0x0004
    LEFT_CTRL_PRESSED = 0x0008
    RIGHT_CTRL_PRESSED = 0x0004

    def __init__(self):
        self.k32 = ctypes.windll.kernel32 if os.name == "nt" else None
        self.h_in = None
        self.h_out = None
        self.saved_in_mode = None
        self.saved_out_mode = None
        self.saved_cursor = None
        self.prev_left_down = False
        self.vt_enabled = False

    @classmethod
    def is_interactive(cls):
        if os.name != "nt":
            return False
        if not (sys.stdin.isatty() and sys.stdout.isatty()):
            return False
        try:
            k32 = ctypes.windll.kernel32
            h_in = k32.GetStdHandle(cls.STD_INPUT_HANDLE)
            h_out = k32.GetStdHandle(cls.STD_OUTPUT_HANDLE)
            m_in = wintypes.DWORD()
            m_out = wintypes.DWORD()
            return bool(k32.GetConsoleMode(h_in, ctypes.byref(m_in)) and k32.GetConsoleMode(h_out, ctypes.byref(m_out)))
        except Exception:
            return False

    def __enter__(self):
        self.h_in = self.k32.GetStdHandle(self.STD_INPUT_HANDLE)
        self.h_out = self.k32.GetStdHandle(self.STD_OUTPUT_HANDLE)

        in_mode = wintypes.DWORD()
        if self.k32.GetConsoleMode(self.h_in, ctypes.byref(in_mode)):
            self.saved_in_mode = in_mode.value
            new_in = in_mode.value
            new_in &= ~self.ENABLE_QUICK_EDIT_MODE
            new_in &= ~self.ENABLE_LINE_INPUT
            new_in &= ~self.ENABLE_ECHO_INPUT
            new_in |= self.ENABLE_EXTENDED_FLAGS | self.ENABLE_MOUSE_INPUT | self.ENABLE_WINDOW_INPUT
            self.k32.SetConsoleMode(self.h_in, new_in)
            self.k32.FlushConsoleInputBuffer(self.h_in)

        out_mode = wintypes.DWORD()
        if self.k32.GetConsoleMode(self.h_out, ctypes.byref(out_mode)):
            self.saved_out_mode = out_mode.value
            if self.k32.SetConsoleMode(self.h_out, out_mode.value | self.ENABLE_VIRTUAL_TERMINAL_PROCESSING):
                self.vt_enabled = True

        cur = _CONSOLE_CURSOR_INFO()
        if self.k32.GetConsoleCursorInfo(self.h_out, ctypes.byref(cur)):
            self.saved_cursor = (cur.dwSize, cur.bVisible)
            hidden = _CONSOLE_CURSOR_INFO(cur.dwSize, False)
            self.k32.SetConsoleCursorInfo(self.h_out, ctypes.byref(hidden))

        self.prev_left_down = False
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        if self.saved_in_mode is not None:
            self.k32.SetConsoleMode(self.h_in, self.saved_in_mode)
            self.saved_in_mode = None
        if self.saved_out_mode is not None:
            self.k32.SetConsoleMode(self.h_out, self.saved_out_mode)
            self.saved_out_mode = None
        if self.saved_cursor is not None:
            cur = _CONSOLE_CURSOR_INFO(self.saved_cursor[0], self.saved_cursor[1])
            self.k32.SetConsoleCursorInfo(self.h_out, ctypes.byref(cur))
            self.saved_cursor = None
        self.prev_left_down = False

    def get_window_height(self):
        info = _CONSOLE_SCREEN_BUFFER_INFO()
        if self.k32 and self.h_out and self.k32.GetConsoleScreenBufferInfo(self.h_out, ctypes.byref(info)):
            h = int(info.srWindow.Bottom - info.srWindow.Top + 1)
            if h >= 10:
                return h
        return 30

    def set_cursor_pos(self, x, y):
        self.k32.SetConsoleCursorPosition(self.h_out, _COORD(max(0, x), max(0, y)))

    def clear_screen(self):
        if self.vt_enabled:
            sys.stdout.write("\x1b[2J\x1b[H")
            sys.stdout.flush()
        self.set_cursor_pos(0, 0)

    def write_frame(self, lines):
        self.set_cursor_pos(0, 0)
        buf = "\r\n".join(lines) + "\r\n"
        if self.vt_enabled:
            sys.stdout.write(buf)
        else:
            sys.stdout.write(re.sub(r"\x1b\[[0-9;]*m", "", buf))
        sys.stdout.flush()

    def read_event(self):
        rec = _INPUT_RECORD()
        read = wintypes.DWORD()
        while True:
            ok = self.k32.ReadConsoleInputW(self.h_in, ctypes.byref(rec), 1, ctypes.byref(read))
            if not ok or read.value == 0:
                return {"kind": "cancel"}
            etype = rec.EventType
            if etype == self.KEY_EVENT:
                ke = rec.Event.KeyEvent
                if ke.bKeyDown:
                    ctrl = bool(ke.dwControlKeyState & (self.LEFT_CTRL_PRESSED | self.RIGHT_CTRL_PRESSED))
                    vk = int(ke.wVirtualKeyCode)
                    ch = ke.uChar.UnicodeChar or ""
                    if ctrl and vk == 67:
                        return {"kind": "cancel"}
                    return {"kind": "key", "vk": vk, "ch": ch, "ctrl": ctrl}
            elif etype == self.MOUSE_EVENT:
                me = rec.Event.MouseEvent
                flags = int(me.dwEventFlags)
                btn = int(me.dwButtonState)
                left_down = bool(btn & self.FROM_LEFT_1ST_BUTTON_PRESSED)
                x = int(me.dwMousePosition.X)
                y = int(me.dwMousePosition.Y)
                if flags == self.MOUSE_WHEELED:
                    raw_delta = (btn >> 16) & 0xFFFF
                    if raw_delta >= 0x8000:
                        raw_delta -= 0x10000
                    return {"kind": "wheel", "delta": raw_delta, "x": x, "y": y}
                if flags == self.DOUBLE_CLICK and left_down:
                    self.prev_left_down = left_down
                    return {"kind": "click", "x": x, "y": y, "double": True}
                if flags == 0:
                    rising = left_down and not self.prev_left_down
                    self.prev_left_down = left_down
                    if rising:
                        return {"kind": "click", "x": x, "y": y, "double": False}
            elif etype == self.WINDOW_BUFFER_SIZE_EVENT:
                return {"kind": "resize"}


def _ansi(text, code):
    return f"\033[{code}m{text}\033[0m"


def _pad_styled(plain, ansi_str, width=CANVAS_WIDTH):
    pad = width - display_width(plain)
    return ansi_str + (" " * pad if pad > 0 else "")


def render_multiselect_frame(
    step_tag,
    title,
    subtitle,
    headers,
    items,
    selected_set,
    cursor_idx,
    focus_btn,
    buttons,
    summary_text,
    hint_text,
    prev_summary="",
    scroll_offset=0,
    page_size=None,
    status_notice="",
):
    """纯渲染函数（支持视口滚动）：返回 (ansi_lines, row_hitboxes, button_hitboxes)。"""
    lines = []
    row_hits = {}
    btn_hits = {}

    sep_eq = "=" * LINE_WIDTH
    sep_dash = "-" * LINE_WIDTH

    lines.append(_pad_styled(sep_eq, _ansi(sep_eq, "36")))
    left_title = "  知匣 LoreBox RAG  ·  离线便携包打包向导"
    right_tag = f"[{step_tag}]"
    gap_t = max(2, LINE_WIDTH - display_width(left_title) - display_width(right_tag) - 2)
    t_plain = f"{left_title}{' ' * gap_t}{right_tag}"
    t_ansi = _ansi(left_title, "1;37") + (" " * gap_t) + _ansi(right_tag, "1;36")
    lines.append(_pad_styled(t_plain, t_ansi))
    if subtitle:
        sub_plain = f"  {subtitle}"
        lines.append(_pad_styled(sub_plain, _ansi(sub_plain, "90")))
    lines.append(_pad_styled(sep_eq, _ansi(sep_eq, "36")))

    if prev_summary:
        ps = truncate_width(f"  {prev_summary}", CANVAS_WIDTH)
        lines.append(_pad_styled(ps, _ansi(ps, "90")))

    lines.append(_pad_styled("", ""))

    # 可点击操作栏
    btn_row_y = len(lines)
    bar_plain = "  "
    bar_ansi = "  "
    cur_x = 2
    for bi, btn in enumerate(buttons):
        lbl = f"[ {btn['label']} ]"
        lw = display_width(lbl)
        x1 = cur_x
        x2 = cur_x + lw - 1
        btn_hits[btn["id"]] = (btn_row_y, x1, x2)
        if focus_btn == bi:
            bar_ansi += _ansi(lbl, btn.get("active_code", "30;46"))
        else:
            bar_ansi += _ansi(lbl, btn.get("code", "37"))
        bar_plain += lbl
        cur_x += lw
        if bi < len(buttons) - 1:
            bar_plain += "   "
            bar_ansi += "   "
            cur_x += 3
    lines.append(_pad_styled(bar_plain, bar_ansi))
    lines.append(_pad_styled("", ""))

    # 标题与表头
    if title:
        tl = f"  {title}"
        lines.append(_pad_styled(tl, _ansi(tl, "1;36")))

    hdr_plain = "  " + pad_right("选择", 6)
    for h in headers:
        cell = pad_left(h["label"], h["width"]) if h.get("align") == "right" else pad_right(h["label"], h["width"])
        hdr_plain += cell + "  "
    lines.append(_pad_styled(hdr_plain, _ansi(hdr_plain, "90")))
    lines.append(_pad_styled(sep_dash, _ansi(sep_dash, "90")))

    # 数据行（支持视口滚动窗口）
    total_items = len(items)
    if total_items == 0:
        empty_plain = "  (未检测到可选项，可直接点击「下一步」继续)"
        lines.append(_pad_styled(empty_plain, _ansi(empty_plain, "90")))
    else:
        win = page_size if (page_size is not None and page_size > 0) else total_items
        start = max(0, min(scroll_offset, max(0, total_items - win)))
        end = min(total_items, start + win)
        for i in range(start, end):
            it = items[i]
            y = len(lines)
            row_hits[i] = y
            checked = i in selected_set
            is_cur = (focus_btn == -1 and i == cursor_idx)
            marker = ("> " if is_cur else "  ") + ("[x] " if checked else "[ ] ")
            body = ""
            for col_idx, h in enumerate(headers):
                val = it["cells"][col_idx] if col_idx < len(it["cells"]) else ""
                cell = pad_left(val, h["width"]) if h.get("align") == "right" else pad_right(val, h["width"])
                body += cell + "  "
            badge = f" {it['badge']}" if it.get("badge") else ""
            row_plain = f"  {marker}{body}{badge}"
            if is_cur:
                lines.append(_pad_styled(row_plain, _ansi(truncate_width(row_plain, CANVAS_WIDTH), "30;46")))
            elif it.get("disabled"):
                lines.append(_pad_styled(row_plain, _ansi(row_plain, "33")))
            elif checked:
                mk_ansi = _ansi("  [x] ", "1;32")
                bd_ansi = _ansi(body, "37") + (_ansi(badge, "33") if badge else "")
                lines.append(_pad_styled(row_plain, "  " + mk_ansi + bd_ansi))
            else:
                lines.append(_pad_styled(row_plain, _ansi(row_plain, "90")))

        if total_items > win:
            scroll_plain = f"  [显示第 {start + 1}-{end} 项 / 共 {total_items} 项 | 上下键/滚轮/PgUp/PgDn 滚动]"
            lines.append(_pad_styled(scroll_plain, _ansi(scroll_plain, "90")))

    lines.append(_pad_styled(sep_dash, _ansi(sep_dash, "90")))
    if summary_text:
        sm = truncate_width(f"  {summary_text}", CANVAS_WIDTH)
        lines.append(_pad_styled(sm, _ansi(sm, "37")))
    if status_notice:
        sn = truncate_width(f"  [提示] {status_notice}", CANVAS_WIDTH)
        lines.append(_pad_styled(sn, _ansi(sn, "31")))
    elif hint_text:
        ht = truncate_width(f"  {hint_text}", CANVAS_WIDTH)
        lines.append(_pad_styled(ht, _ansi(ht, "33")))
    lines.append(_pad_styled("", ""))
    kb_help = "  操作: 上下/滚轮/PgUp/PgDn | 空格/左键 勾选 | A 全选 | N 不选 | Enter 确认"
    lines.append(_pad_styled(kb_help, _ansi(kb_help, "90")))
    return lines, row_hits, btn_hits


def render_confirm_frame(step_tag, title, subtitle, info_lines, buttons, focus_btn, note=""):
    """纯渲染函数：确认/提示对话框，返回 (ansi_lines, button_hitboxes)。"""
    lines = []
    btn_hits = {}
    sep_eq = "=" * LINE_WIDTH
    sep_dash = "-" * LINE_WIDTH

    lines.append(_pad_styled(sep_eq, _ansi(sep_eq, "36")))
    left_title = "  知匣 LoreBox RAG  ·  离线便携包打包向导"
    right_tag = f"[{step_tag}]"
    gap_t = max(2, LINE_WIDTH - display_width(left_title) - display_width(right_tag) - 2)
    t_plain = f"{left_title}{' ' * gap_t}{right_tag}"
    t_ansi = _ansi(left_title, "1;37") + (" " * gap_t) + _ansi(right_tag, "1;36")
    lines.append(_pad_styled(t_plain, t_ansi))
    if subtitle:
        sp = f"  {subtitle}"
        lines.append(_pad_styled(sp, _ansi(sp, "90")))
    lines.append(_pad_styled(sep_eq, _ansi(sep_eq, "36")))
    lines.append(_pad_styled("", ""))

    if title:
        tl = f"  {title}"
        lines.append(_pad_styled(tl, _ansi(tl, "1;37")))
    lines.append(_pad_styled(sep_dash, _ansi(sep_dash, "90")))

    for entry in info_lines:
        if isinstance(entry, tuple):
            plain, code = entry
        else:
            plain, code = entry, "37"
        p_tr = truncate_width(f"  {plain}", CANVAS_WIDTH)
        lines.append(_pad_styled(p_tr, _ansi(p_tr, code)))

    lines.append(_pad_styled(sep_dash, _ansi(sep_dash, "90")))
    if note:
        nt = truncate_width(f"  {note}", CANVAS_WIDTH)
        lines.append(_pad_styled(nt, _ansi(nt, "33")))
    lines.append(_pad_styled("", ""))

    btn_row_y = len(lines)
    bar_plain = "  "
    bar_ansi = "  "
    cur_x = 2
    for bi, btn in enumerate(buttons):
        lbl = f"[ {btn['label']} ]"
        lw = display_width(lbl)
        x1 = cur_x
        x2 = cur_x + lw - 1
        btn_hits[btn["id"]] = (btn_row_y, x1, x2)
        if focus_btn == bi:
            bar_ansi += _ansi(lbl, btn.get("active_code", "30;42"))
        else:
            bar_ansi += _ansi(lbl, btn.get("code", "37"))
        bar_plain += lbl
        cur_x += lw
        if bi < len(buttons) - 1:
            bar_plain += "   "
            bar_ansi += "   "
            cur_x += 3
    lines.append(_pad_styled(bar_plain, bar_ansi))
    lines.append(_pad_styled("", ""))
    kb = "  操作: 左右/Tab 切换按钮  |  Enter/左键 点击执行  |  Esc 返回或取消"
    lines.append(_pad_styled(kb, _ansi(kb, "90")))
    return lines, btn_hits


def _compute_scroll(cursor_idx, scroll_offset, total, page_size):
    if total <= page_size:
        return 0
    off = max(0, min(scroll_offset, total - page_size))
    if cursor_idx < off:
        off = cursor_idx
    elif cursor_idx >= off + page_size:
        off = cursor_idx - page_size + 1
    return max(0, min(off, total - page_size))


def tui_multiselect(
    tui,
    step_tag,
    title,
    subtitle,
    headers,
    items,
    initial_selected,
    buttons,
    summary_fn,
    hint_text="",
    prev_summary="",
    esc_action="cancel",
):
    selected = {i for i in initial_selected if 0 <= i < len(items) and not items[i].get("disabled")}
    cursor_idx = 0
    scroll_offset = 0
    focus_btn = -1 if items else 0
    status_notice = ""
    tui.clear_screen()

    def toggle_item(idx):
        nonlocal status_notice
        if items[idx].get("disabled"):
            status_notice = items[idx].get("disabled_reason") or "该选项不完整或不可用，无法勾选。"
            return
        status_notice = ""
        if idx in selected:
            selected.remove(idx)
        else:
            selected.add(idx)

    while True:
        page_size = max(5, tui.get_window_height() - 16)
        scroll_offset = _compute_scroll(cursor_idx, scroll_offset, len(items), page_size)
        summary_text = summary_fn(selected)
        lines, row_hits, btn_hits = render_multiselect_frame(
            step_tag=step_tag,
            title=title,
            subtitle=subtitle,
            headers=headers,
            items=items,
            selected_set=selected,
            cursor_idx=cursor_idx,
            focus_btn=focus_btn,
            buttons=buttons,
            summary_text=summary_text,
            hint_text=hint_text,
            prev_summary=prev_summary,
            scroll_offset=scroll_offset,
            page_size=page_size,
            status_notice=status_notice,
        )
        tui.write_frame(lines)
        ev = tui.read_event()
        kind = ev["kind"]

        if kind == "cancel":
            return "cancel", sorted(selected)
        if kind == "resize":
            tui.clear_screen()
            continue

        if kind == "wheel":
            if items:
                focus_btn = -1
                if ev["delta"] > 0:
                    cursor_idx = max(0, cursor_idx - 1)
                elif ev["delta"] < 0:
                    cursor_idx = min(len(items) - 1, cursor_idx + 1)
            continue

        if kind == "click":
            x, y = ev["x"], ev["y"]
            hit_btn = None
            for bid, (by, bx1, bx2) in btn_hits.items():
                if y == by and bx1 <= x <= bx2:
                    hit_btn = bid
                    break
            if hit_btn == "all":
                status_notice = ""
                selected = {i for i, it in enumerate(items) if not it.get("disabled")}
                continue
            if hit_btn == "none":
                status_notice = ""
                selected = set()
                continue
            if hit_btn in ("next", "back", "cancel"):
                return hit_btn, sorted(selected)
            for idx, ry in row_hits.items():
                if y == ry:
                    cursor_idx = idx
                    focus_btn = -1
                    toggle_item(idx)
                    break
            continue

        if kind == "key":
            vk = ev["vk"]
            ch = (ev["ch"] or "").lower()
            if vk == 27:  # Esc
                return esc_action, sorted(selected)
            if ch == "a":
                status_notice = ""
                selected = {i for i, it in enumerate(items) if not it.get("disabled")}
                continue
            if ch == "n":
                status_notice = ""
                selected = set()
                continue
            if vk == 9:  # Tab
                if focus_btn == -1:
                    focus_btn = 0
                elif items:
                    focus_btn = -1
                else:
                    focus_btn = (focus_btn + 1) % len(buttons)
                continue
            if vk == 33 and items:  # PageUp
                focus_btn = -1
                cursor_idx = max(0, cursor_idx - page_size)
                continue
            if vk == 34 and items:  # PageDown
                focus_btn = -1
                cursor_idx = min(len(items) - 1, cursor_idx + page_size)
                continue
            if vk == 36 and items:  # Home
                focus_btn = -1
                cursor_idx = 0
                continue
            if vk == 35 and items:  # End
                focus_btn = -1
                cursor_idx = len(items) - 1
                continue
            if vk in (38,) or ch == "w":  # Up
                if focus_btn != -1 and items:
                    focus_btn = -1
                    cursor_idx = len(items) - 1
                elif items:
                    if cursor_idx == 0:
                        focus_btn = 0
                    else:
                        cursor_idx -= 1
                continue
            if vk in (40,) or ch == "s":  # Down
                if focus_btn != -1 and items:
                    focus_btn = -1
                    cursor_idx = 0
                elif items:
                    if cursor_idx == len(items) - 1:
                        focus_btn = 0
                    else:
                        cursor_idx += 1
                continue
            if vk == 37:  # Left
                if focus_btn != -1:
                    focus_btn = (focus_btn - 1) % len(buttons)
                continue
            if vk == 39:  # Right
                if focus_btn != -1:
                    focus_btn = (focus_btn + 1) % len(buttons)
                continue
            if vk == 32:  # Space
                if focus_btn == -1 and items:
                    toggle_item(cursor_idx)
                elif focus_btn != -1:
                    bid = buttons[focus_btn]["id"]
                    if bid == "all":
                        status_notice = ""
                        selected = {i for i, it in enumerate(items) if not it.get("disabled")}
                    elif bid == "none":
                        status_notice = ""
                        selected = set()
                    elif bid in ("next", "back", "cancel"):
                        return bid, sorted(selected)
                continue
            if vk == 13:  # Enter
                if focus_btn != -1:
                    bid = buttons[focus_btn]["id"]
                    if bid == "all":
                        status_notice = ""
                        selected = {i for i, it in enumerate(items) if not it.get("disabled")}
                        continue
                    if bid == "none":
                        status_notice = ""
                        selected = set()
                        continue
                    return bid, sorted(selected)
                return "next", sorted(selected)


def tui_confirm(tui, step_tag, title, subtitle, info_lines, buttons, default_btn=0, note="", esc_action="cancel"):
    focus_btn = max(0, min(len(buttons) - 1, default_btn))
    tui.clear_screen()

    while True:
        lines, btn_hits = render_confirm_frame(
            step_tag=step_tag,
            title=title,
            subtitle=subtitle,
            info_lines=info_lines,
            buttons=buttons,
            focus_btn=focus_btn,
            note=note,
        )
        tui.write_frame(lines)
        ev = tui.read_event()
        kind = ev["kind"]

        if kind == "cancel":
            return "cancel"
        if kind == "resize":
            tui.clear_screen()
            continue
        if kind == "click":
            x, y = ev["x"], ev["y"]
            for bid, (by, bx1, bx2) in btn_hits.items():
                if y == by and bx1 <= x <= bx2:
                    return bid
            continue
        if kind == "key":
            vk = ev["vk"]
            ch = (ev["ch"] or "").lower()
            if vk == 27:
                return esc_action
            if vk in (37, 38):  # Left / Up
                focus_btn = (focus_btn - 1) % len(buttons)
            elif vk in (39, 40, 9):  # Right / Down / Tab
                focus_btn = (focus_btn + 1) % len(buttons)
            elif vk == 13:
                return buttons[focus_btn]["id"]
            else:
                for btn in buttons:
                    hk = (btn.get("hotkey") or "").lower()
                    if hk and ch == hk:
                        return btn["id"]


def print_static_overview(models, kbs):
    print()
    print(c("=" * LINE_WIDTH, "36"))
    print(c("  知匣 LoreBox RAG  离线便携包打包工具", "1"))
    print(c("  自由勾选要带走的模型与知识库  ·  目标电脑解压即用", "90"))
    print(c("=" * LINE_WIDTH, "36"))

    print()
    print(c(f"[本地模型] 共 {len(models)} 个 (models/):", "36;1"))
    if models:
        hdr = f"  {pad_right('编号', 6)}{pad_right('模型名称', 36)}  {pad_right('格式', 10)}  {pad_left('大小', 10)}"
        print(c(hdr, "90"))
        for i, m in enumerate(models, 1):
            badge = " [缺分卷!]" if m["missing_shards"] else (" [已损坏!]" if m.get("integrity_error") else "")
            suit = get_model_suitability_tag(m["name"], m["size"])
            row = f"  {pad_right(f'[{i}]', 6)}{pad_right(m['name'], 36)}  {pad_right(m['kind'], 10)}  {pad_left(fmt_size(m['size']), 10)}{badge}"
            print(c(row, "33") if badge else row)
            print(c(f"        {suit}", "90"))
        print(c("  选档参考：1.5B(保底档:4GB/纯CPU) | 3B(均衡档:8GB/核显·非商用许可) | 7B(主力档:8G显存/16G内存)", "90"))
        print(c("  提示：若目标电脑已有相同模型（如增量更新），选择不带模型可跳过大文件。", "33"))
    else:
        print(c("  (未检测到 .gguf 模型，将生成不含模型的轻量包)", "90"))

    print()
    print(c(f"[本地知识库] 共 {len(kbs)} 个 (knowledges/):", "36;1"))
    if kbs:
        hdr = f"  {pad_right('编号', 6)}{pad_right('知识库名称', 26)}  {pad_right('规模', 18)}  {pad_left('大小', 10)}"
        print(c(hdr, "90"))
        for i, k in enumerate(kbs, 1):
            scale = f"{k['modules']} 模块 / {k['items']} 条"
            row = f"  {pad_right(f'[{i}]', 6)}{pad_right(k['name'], 26)}  {pad_right(scale, 18)}  {pad_left(fmt_size(k['size']), 10)}"
            print(row)
    else:
        print(c("  (未检测到知识库)", "90"))


def export_portable_zip(selected_models, selected_kbs, out_path, base_dir=None, check_space=True, verify_checksums=True):
    """强校验必需文件（含 DLL 与模型 SHA-256）及分卷完整性、检查磁盘空间，并以临时文件 + os.replace 原子写入 ZIP。"""
    base = Path(base_dir) if base_dir is not None else BASE_DIR
    out_path = Path(out_path)

    if verify_checksums:
        print(c("\n  正在校验运行组件（含核心 DLL）与已选模型的大小及 SHA-256...", "90"))
    errors = validate_export_prerequisites(selected_models, selected_kbs, base_dir=base, verify_checksums=verify_checksums)
    if errors:
        raise RuntimeError("打包前校验未通过：\n  - " + "\n  - ".join(errors))

    if check_space:
        est_bytes = sum(int(m["size"]) for m in selected_models) + sum(int(k["size"]) for k in selected_kbs) * 2
        est_bytes += dir_size(base / "bin") if (base / "bin").exists() else 0
        est_bytes += dir_size(base / "web") if (base / "web").exists() else 0
        space_ok, free_b, needed_b = check_free_disk_space(out_path.parent, est_bytes, "导出便携包")
        if not space_ok:
            raise RuntimeError(
                f"输出目录磁盘空间不足：预计需要约 {fmt_size(needed_b)}，当前可用 {fmt_size(free_b)}（{out_path.parent}）"
            )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_name(f"{out_path.name}.tmp.{os.getpid()}")
    root_name = "LoreBox_RAG"

    print()
    print(c("-" * LINE_WIDTH, "36"))
    print(c("[开始打包] ", "36;1") + str(out_path))
    print(c("提示：模型与向量采用直写模式，大文件也会很快完成...", "90"))
    print(c("-" * LINE_WIDTH, "36"))

    try:
        with zipfile.ZipFile(str(tmp_path), "w", compression=zipfile.ZIP_DEFLATED, allowZip64=True) as zf:
            for fn in ["LoreBox_启动.bat", "LoreBox_停止.bat", "LoreBox_导入知识库.bat", "使用前请看.txt", "README.md", "requirements.txt", "LICENSE", "THIRD_PARTY_NOTICES.md"]:
                fp = base / fn
                if fp.exists():
                    add_file_to_zip(zf, fp, f"{root_name}/{fn}")

            if (base / "bin").exists():
                print("  - 打包推理引擎 bin/ ...")
                add_dir_to_zip(zf, base / "bin", f"{root_name}/bin")

            if (base / "tools").exists():
                print("  - 打包工具脚本 tools/ ...")
                add_dir_to_zip(zf, base / "tools", f"{root_name}/tools")

            if (base / "web").exists():
                print("  - 打包离线前端 web/ ...")
                add_dir_to_zip(
                    zf,
                    base / "web",
                    f"{root_name}/web",
                    skip_rel={"knowledges", "knowledges_index.json", "knowledges_index.local.json"},
                )

            idx_obj = build_knowledges_index(selected_kbs)
            zf.writestr(
                f"{root_name}/web/knowledges_index.json",
                json.dumps(idx_obj, ensure_ascii=False, indent=2),
                compress_type=zipfile.ZIP_DEFLATED,
            )

            if selected_kbs:
                for k in selected_kbs:
                    print(f"  - 打包知识库：{k['name']} ({k['items']} 条, {fmt_size(k['size'])}) ...")
                    add_dir_to_zip(zf, k["path"], f"{root_name}/knowledges/{k['folder']}")
                    add_dir_to_zip(zf, k["path"], f"{root_name}/web/knowledges/{k['folder']}")
            else:
                zf.writestr(f"{root_name}/knowledges/.keep", "")
                zf.writestr(f"{root_name}/web/knowledges/.keep", "")

            if selected_models:
                for m in selected_models:
                    print(f"  - 打包模型：{m['name']} ({m['kind']}, {fmt_size(m['size'])}) ...")
                    for fp in m["files"]:
                        add_file_to_zip(zf, fp, f"{root_name}/models/{fp.name}")
            else:
                zf.writestr(f"{root_name}/models/.keep", "")

        os.replace(str(tmp_path), str(out_path))
    except BaseException:
        try:
            if tmp_path.exists():
                tmp_path.unlink()
        except OSError:
            pass
        raise

    final_size = out_path.stat().st_size
    print()
    print(c("=" * LINE_WIDTH, "32"))
    print(c("  [完成] 便携包已生成！", "32;1"))
    print(f"  文件位置：{out_path}")
    print(f"  压缩体积：{fmt_size(final_size)}")
    if has_3b_model(selected_models):
        print(c(f"  {MODEL_3B_LICENSE_NOTICE}", "33"))
    print(c("  下一步：拷给目标电脑 -> 完整解压 -> 双击 LoreBox_启动.bat（免 Python）", "90"))
    print(c("=" * LINE_WIDTH, "32"))
    return out_path


def _build_model_items(models):
    items = []
    for m in models:
        err = m.get("integrity_error") or ""
        badge = "[缺分卷!]" if m["missing_shards"] else ("[已损坏!]" if err else "")
        items.append({
            "cells": [m["name"], m["kind"], fmt_size(m["size"])],
            "badge": badge,
            "disabled": bool(m["missing_shards"] or err),
            "disabled_reason": (err or f"缺少分卷 {', '.join(m['missing_shards'])}，无法打包。") if (m["missing_shards"] or err) else "",
        })
    return items


def _build_kb_items(kbs):
    return [
        {
            "cells": [k["name"], f"{k['modules']} 模块 / {k['items']} 条", fmt_size(k["size"])],
            "badge": "",
            "disabled": False,
        }
        for k in kbs
    ]


def run_interactive_wizard(
    tui,
    models,
    kbs,
    out_path,
    force_overwrite=False,
    initial_step=1,
    initial_model_names=None,
    initial_kb_sel=None,
    light_asked=False,
):
    """运行 3 步交互式终端向导，返回 (sel_models, sel_kbs) / ('DOWNLOAD_LIGHT', model_names, kb_sel) / None。"""
    model_headers = [
        {"label": "模型名称", "width": 34, "align": "left"},
        {"label": "格式", "width": 9, "align": "left"},
        {"label": "大小", "width": 10, "align": "right"},
    ]
    kb_headers = [
        {"label": "知识库名称", "width": 26, "align": "left"},
        {"label": "规模", "width": 18, "align": "left"},
        {"label": "大小", "width": 10, "align": "right"},
    ]

    model_items = _build_model_items(models)
    kb_items = _build_kb_items(kbs)

    if initial_model_names is not None:
        want = {n.lower() for n in initial_model_names}
        model_sel = [i for i, m in enumerate(models) if m["name"].lower() in want and not m["missing_shards"] and not m.get("integrity_error")]
    else:
        model_sel = [i for i, m in enumerate(models) if not m["missing_shards"] and not m.get("integrity_error")]

    kb_sel = list(initial_kb_sel) if initial_kb_sel is not None else list(range(len(kbs)))
    step = initial_step
    extra_light_choice_asked = light_asked

    while True:
        if step == 1:
            model_buttons = [
                {"id": "all", "label": "全选 (A)", "code": "37", "active_code": "30;47"},
                {"id": "none", "label": "不选/跳过 (N)", "code": "33", "active_code": "30;43"},
                {"id": "next", "label": "下一步 (Enter)", "code": "1;32", "active_code": "30;42"},
                {"id": "cancel", "label": "取消 (Esc)", "code": "90", "active_code": "30;47"},
            ]
            action, model_sel = tui_multiselect(
                tui=tui,
                step_tag="步骤 1/3",
                title=f"本地模型（共 {len(models)} 个，models/）",
                subtitle="勾选要一起打包的本地模型；分卷模型已自动合并",
                headers=model_headers,
                items=model_items,
                initial_selected=model_sel,
                buttons=model_buttons,
                summary_fn=lambda s: f"已选：{len(s)} 个模型（约 {fmt_size(sum(models[i]['size'] for i in s))}）" if s else "已选：0 个模型（将生成不含模型的轻量更新包）",
                hint_text="1.5B保底(4G/CPU) | 3B均衡(8G/核显·非商用许可) | 7B主力(8G显存/16G内存)",
                esc_action="cancel",
            )
            if action == "cancel":
                return None

            chosen_models = [models[i] for i in model_sel]
            has_large = any(m["size"] >= int(2.5 * 1024 ** 3) for m in chosen_models)
            has_light_or_mid = any(m["size"] <= int(2.4 * 1024 ** 3) and not m["missing_shards"] and not m.get("integrity_error") for m in chosen_models)
            if has_large and not has_light_or_mid and not extra_light_choice_asked:
                extra_light_choice_asked = True
                unselected_alt_idx = next(
                    (
                        i for i, m in enumerate(models)
                        if i not in model_sel
                        and not m["missing_shards"]
                        and not m.get("integrity_error")
                        and m["size"] <= int(2.4 * 1024 ** 3)
                    ),
                    None,
                )
                if unselected_alt_idx is not None:
                    cand = models[unselected_alt_idx]
                    ans = tui_confirm(
                        tui=tui,
                        step_tag="步骤 1/3",
                        title="是否顺便附带中轻量模型？",
                        subtitle="兼容 8GB 内存/核显或老办公本",
                        info_lines=[
                            ("本次仅勾选了较大体积主力模型，在核显或内存较小的电脑上运行可能偏慢。", "33"),
                            (f"检测到本地已有：{cand['name']}（{fmt_size(cand['size'])} · {get_model_suitability_tag(cand['name'], cand['size'])}）", "37"),
                        ],
                        buttons=[
                            {"id": "yes", "label": "一并打包 (Y)", "code": "1;32", "active_code": "30;42", "hotkey": "y"},
                            {"id": "no", "label": "不用，继续 (N)", "code": "37", "active_code": "30;47", "hotkey": "n"},
                        ],
                        default_btn=1,
                        esc_action="no",
                    )
                    if ans == "cancel":
                        return None
                    if ans == "yes":
                        model_sel = sorted(set(model_sel) | {unselected_alt_idx})
                else:
                    ans = tui_confirm(
                        tui=tui,
                        step_tag="步骤 1/3",
                        title="是否顺便下载并附带 3B 或 1.5B 模型？",
                        subtitle="兼容核显 / 8GB 内存或老办公本",
                        info_lines=[
                            ("本次仅勾选了主力 7B 模型，低配电脑运行可能偏慢。", "33"),
                            ("3B（约 1.9GB）：均衡档，8GB 内存或核显，正确率明显好于 1.5B（非商用研究许可）", "37"),
                            ("1.5B（约 1.0GB）：保底档，4GB 内存、纯 CPU 即可运行，老办公本可用", "37"),
                        ],
                        buttons=[
                            {"id": "download_3b", "label": "下载 3B 均衡档 (3)", "code": "36", "active_code": "30;46", "hotkey": "3"},
                            {"id": "yes", "label": "下载 1.5B 保底档 (1)", "code": "1;32", "active_code": "30;42", "hotkey": "1"},
                            {"id": "no", "label": "跳过，继续 (N)", "code": "37", "active_code": "30;47", "hotkey": "n"},
                        ],
                        default_btn=2,
                        esc_action="no",
                    )
                    if ans == "cancel":
                        return None
                    if ans == "download_3b":
                        saved_names = [models[i]["name"] for i in model_sel]
                        return ("DOWNLOAD_3B", saved_names, kb_sel)
                    if ans == "yes":
                        # 按逻辑名称保存已选模型，防止下载后重新扫描导致索引漂移丢失 7B！
                        saved_names = [models[i]["name"] for i in model_sel]
                        return ("DOWNLOAD_LIGHT", saved_names, kb_sel)

            step = 2

        elif step == 2:
            sel_m = [models[i] for i in model_sel]
            prev_m = (
                f"上一步已选模型：{len(sel_m)} 个（{fmt_size(sum(m['size'] for m in sel_m))}）"
                if sel_m else "上一步已选模型：不带模型（轻量更新包）"
            )
            kb_buttons = [
                {"id": "all", "label": "全选 (A)", "code": "37", "active_code": "30;47"},
                {"id": "none", "label": "不选/跳过 (N)", "code": "33", "active_code": "30;43"},
                {"id": "back", "label": "上一步 (Esc)", "code": "90", "active_code": "30;47"},
                {"id": "next", "label": "下一步 (Enter)", "code": "1;32", "active_code": "30;42"},
            ]
            action, kb_sel = tui_multiselect(
                tui=tui,
                step_tag="步骤 2/3",
                title=f"本地知识库（共 {len(kbs)} 个，knowledges/）",
                subtitle="勾选要一起打包的知识库；目标电脑免 Python 即可直接检索",
                headers=kb_headers,
                items=kb_items,
                initial_selected=kb_sel,
                buttons=kb_buttons,
                summary_fn=lambda s: f"已选：{len(s)} 个知识库（约 {fmt_size(sum(kbs[i]['size'] for i in s))}）" if s else "已选：0 个知识库",
                prev_summary=prev_m,
                esc_action="back",
            )
            if action == "cancel":
                return None
            if action == "back":
                step = 1
                continue
            step = 3

        elif step == 3:
            sel_m = [models[i] for i in model_sel]
            sel_k = [kbs[i] for i in kb_sel]
            est_total = sum(m["size"] for m in sel_m) + sum(k["size"] for k in sel_k) * 2
            info_lines = [
                (f"已选模型  ：{', '.join(m['name'] for m in sel_m) if sel_m else '（不带模型 · 轻量更新包）'}", "32" if sel_m else "33"),
                (f"已选知识库：{', '.join(k['name'] for k in sel_k) if sel_k else '（无）'}", "32" if sel_k else "90"),
                (f"预计体积  ：约 {fmt_size(est_total)}（未含基础运行环境与前端）", "37"),
                (f"输出文件  ：{out_path}", "36"),
            ]
            if has_3b_model(sel_m):
                info_lines.append((MODEL_3B_LICENSE_NOTICE, "33"))
            note = "注意：目标文件已存在，继续将会在确认后询问是否覆盖。" if (out_path.exists() and not force_overwrite) else ""
            action = tui_confirm(
                tui=tui,
                step_tag="步骤 3/3",
                title="确认打包清单",
                subtitle="核对无误后点击「开始打包」，或返回上一步调整",
                info_lines=info_lines,
                buttons=[
                    {"id": "start", "label": "开始打包 (Enter)", "code": "1;32", "active_code": "30;42", "hotkey": "y"},
                    {"id": "back", "label": "返回上一步 (Esc)", "code": "37", "active_code": "30;47", "hotkey": "b"},
                    {"id": "cancel", "label": "取消 (Q)", "code": "33", "active_code": "30;43", "hotkey": "q"},
                ],
                default_btn=0,
                note=note,
                esc_action="back",
            )
            if action == "back":
                step = 2
                continue
            if action == "cancel":
                return None

            if out_path.exists() and not force_overwrite:
                ov = tui_confirm(
                    tui=tui,
                    step_tag="覆盖确认",
                    title="目标压缩包已存在，是否覆盖？",
                    subtitle="避免误操作覆盖已有便携包",
                    info_lines=[
                        (f"已存在文件：{out_path}", "33"),
                        (f"现有体积  ：{fmt_size(out_path.stat().st_size)}", "37"),
                    ],
                    buttons=[
                        {"id": "overwrite", "label": "确认覆盖 (Y)", "code": "33", "active_code": "30;43", "hotkey": "y"},
                        {"id": "back", "label": "取消并返回 (N)", "code": "37", "active_code": "30;47", "hotkey": "n"},
                    ],
                    default_btn=1,
                    esc_action="back",
                )
                if ov == "cancel":
                    return None
                if ov != "overwrite":
                    step = 3
                    continue
            return sel_m, sel_k


def prompt_selection_strict(prompt_label, total, default_all=True, disabled_map=None):
    """文本回退模式下严格读取并校验编号，非法输入提示重试而非静默忽略或回退默认。"""
    disabled_map = disabled_map or {}
    while True:
        try:
            raw = input(prompt_label)
        except EOFError:
            return None
        if raw.strip().lower() in ("q", "quit", "exit"):
            return None
        indices, invalid = parse_selection_strict(raw, total, default_all=default_all)
        if invalid:
            print(c(f"[提示] 存在无效或超出范围的编号：{', '.join(invalid)}（有效范围 1-{total} / all / none / q 取消），请重新输入。", "33"))
            continue
        # 若用户显式输入编号命中残缺分卷则提示重选；all/空回车自动跳过残缺分卷
        raw_low = raw.strip().lower()
        is_all = (raw_low == "" and default_all) or raw_low in ("all", "a", "*")
        bad = [i for i in indices if i in disabled_map]
        if bad:
            if is_all:
                for bi in bad:
                    print(c(f"[提示] 已自动跳过不可用项 [{bi + 1}]：{disabled_map[bi]}", "33"))
                indices = [i for i in indices if i not in disabled_map]
            else:
                desc = "；".join(f"[{bi + 1}] {disabled_map[bi]}" for bi in bad)
                print(c(f"[提示] 所选条目不完整，禁止打包：{desc}，请重新输入。", "33"))
                continue
        return indices


def main():
    parser = argparse.ArgumentParser(description="LoreBox RAG 离线便携包打包工具")
    parser.add_argument("--models", help="非交互指定模型编号（如 1,2 / all / none）")
    parser.add_argument("--kbs", help="非交互指定知识库编号（如 1,2 / all / none）")
    parser.add_argument("--out", help="自定义输出 zip 路径")
    parser.add_argument("--force", "-f", action="store_true", help="目标 zip 已存在时直接覆盖（不询问）")
    parser.add_argument("--list", action="store_true", help="仅列出可选模型和知识库")
    args = parser.parse_args()

    models = scan_models()
    kbs = scan_knowledges()

    if args.list:
        print_static_overview(models, kbs)
        return

    if args.out:
        out_path = Path(args.out)
    else:
        ts = datetime.datetime.now().strftime("%Y%m%d_%H%M")
        out_path = DIST_DIR / f"LoreBox_便携包_{ts}.zip"

    # 交互式 TUI 向导模式
    if args.models is None and args.kbs is None and WinConsoleTui.is_interactive():
        try:
            init_step = 1
            saved_names = None
            saved_kb_sel = None
            light_asked = False
            res = None
            while True:
                with WinConsoleTui() as tui:
                    res = run_interactive_wizard(
                        tui=tui,
                        models=models,
                        kbs=kbs,
                        out_path=out_path,
                        force_overwrite=args.force,
                        initial_step=init_step,
                        initial_model_names=saved_names,
                        initial_kb_sel=saved_kb_sel,
                        light_asked=light_asked,
                    )
                if isinstance(res, tuple) and len(res) == 3 and res[0] in ("DOWNLOAD_LIGHT", "DOWNLOAD_3B"):
                    tag, saved_names, saved_kb_sel = res
                    dl_key = "3b" if tag == "DOWNLOAD_3B" else "1.5b"
                    dl = download_official_model(dl_key)
                    models = scan_models()
                    if dl and dl["name"].lower() not in {n.lower() for n in saved_names}:
                        saved_names.append(dl["name"])
                    init_step = 2
                    light_asked = True
                    continue
                break

            if res is None:
                print()
                print(c("[提示] 已取消打包。", "33"))
                sys.exit(2)

            sel_models, sel_kbs = res
        except KeyboardInterrupt:
            print()
            print(c("[提示] 已取消打包。", "33"))
            sys.exit(2)
    else:
        # 非交互参数模式 / 非标准终端回退模式
        print_static_overview(models, kbs)
        disabled_models = {
            i: (m.get("integrity_error") or f"{m['name']} 缺少分卷 {', '.join(m['missing_shards'])}")
            for i, m in enumerate(models)
            if m["missing_shards"] or m.get("integrity_error")
        }

        if args.models is not None:
            m_indices, m_bad = parse_selection_strict(args.models, len(models), default_all=True)
            if m_bad:
                print(c(f"[错误] --models 存在无效编号：{', '.join(m_bad)}", "31"))
                sys.exit(1)
            raw_m_low = args.models.strip().lower()
            is_all_m = raw_m_low in ("", "all", "a", "*")
            bad_sel = [i for i in m_indices if i in disabled_models]
            if bad_sel:
                if is_all_m:
                    for bi in bad_sel:
                        print(c(f"[提示] 已自动跳过残缺模型：{disabled_models[bi]}", "33"))
                    m_indices = [i for i in m_indices if i not in disabled_models]
                else:
                    for bi in bad_sel:
                        print(c(f"[错误] 所选模型分卷不完整，禁止打包：{disabled_models[bi]}", "31"))
                    sys.exit(1)
        else:
            print("\n选择模型（如 1 / 1,2 / all 全选 / none 不带模型 / q 取消；直接回车=全选）：")
            m_indices = prompt_selection_strict("模型选择 [默认 all]: ", len(models), default_all=True, disabled_map=disabled_models)
            if m_indices is None:
                print(c("[提示] 已取消打包。", "33"))
                sys.exit(2)
        sel_models = [models[i] for i in m_indices]

        if args.models is None and sel_models:
            has_large = any(m["size"] >= int(2.5 * 1024 ** 3) for m in sel_models)
            has_light_or_mid = any(m["size"] <= int(2.4 * 1024 ** 3) and not m["missing_shards"] and not m.get("integrity_error") for m in sel_models)
            if has_large and not has_light_or_mid:
                sel_names = {m["name"] for m in sel_models}
                unselected_alt = [
                    m for m in models
                    if m["name"] not in sel_names
                    and not m["missing_shards"]
                    and not m.get("integrity_error")
                    and m["size"] <= int(2.4 * 1024 ** 3)
                ]
                print()
                print(c("[提示] 本次仅勾选了较大体积主力模型，在核显或内存较小的电脑上运行可能偏慢。", "33"))
                if unselected_alt:
                    cand = unselected_alt[0]
                    ans = input(f"       检测到本地已有 {cand['name']}（{fmt_size(cand['size'])} · {get_model_suitability_tag(cand['name'], cand['size'])}），是否一并打包？[y/N] (直接回车=跳过): ").strip().lower()
                    if ans in ("y", "yes"):
                        sel_models.append(cand)
                else:
                    print(c("       可选附带：3B（约 1.9GB，均衡档，8GB 内存/核显，非商用研究许可）", "33"))
                    print(c("                 1.5B（约 1.0GB，保底档，4GB 内存/纯 CPU，老办公本可用）", "33"))
                    ans = input("请输入要顺便下载并附带的档位 [3=下载3B / 1=下载1.5B / 直接回车=跳过]: ").strip().lower()
                    if ans in ("3", "3b"):
                        dl = download_official_model("3b")
                        if dl:
                            sel_models.append(dl)
                    elif ans in ("1", "1.5b", "y", "yes"):
                        dl = download_official_model("1.5b")
                        if dl:
                            sel_models.append(dl)

        if args.kbs is not None:
            k_indices, k_bad = parse_selection_strict(args.kbs, len(kbs), default_all=True)
            if k_bad:
                print(c(f"[错误] --kbs 存在无效编号：{', '.join(k_bad)}", "31"))
                sys.exit(1)
        else:
            print("\n选择知识库（如 1 / 1,2 / all 全选 / none 不带知识库 / q 取消；直接回车=全选）：")
            k_indices = prompt_selection_strict("知识库选择 [默认 all]: ", len(kbs), default_all=True)
            if k_indices is None:
                print(c("[提示] 已取消打包。", "33"))
                sys.exit(2)
        sel_kbs = [kbs[i] for i in k_indices]

        if out_path.exists() and not args.force:
            if sys.stdin.isatty():
                ov = input(f"[提示] 目标文件已存在：{out_path}，是否覆盖？[y/N]: ").strip().lower()
                if ov not in ("y", "yes"):
                    print(c("[提示] 已取消覆盖。", "33"))
                    sys.exit(2)
            else:
                print(c(f"[错误] 目标文件已存在：{out_path}（非交互模式请加 --force 覆盖）", "31"))
                sys.exit(1)

    print()
    print(c("-" * LINE_WIDTH, "90"))
    print("  已选模型  : " + (c(", ".join(m["name"] for m in sel_models), "32") if sel_models else c("（不带模型 · 轻量更新包）", "33")))
    if has_3b_model(sel_models):
        print(c(f"  {MODEL_3B_LICENSE_NOTICE}", "33"))
    print("  已选知识库: " + (c(", ".join(k["name"] for k in sel_kbs), "32") if sel_kbs else c("（无）", "90")))
    print(c("-" * LINE_WIDTH, "90"))

    try:
        export_portable_zip(sel_models, sel_kbs, out_path)
    except RuntimeError as e:
        print(c(f"\n[错误] {e}", "31"))
        sys.exit(1)
    except KeyboardInterrupt:
        print(c("\n[提示] 已取消打包，临时文件已清理。", "33"))
        sys.exit(2)


if __name__ == "__main__":
    main()
