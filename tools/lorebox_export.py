# -*- coding: utf-8 -*-
r"""
LoreBox RAG — 离线便携包一键打包工具
交互式向导选择要带走的本地模型 (.gguf) 和知识库 (knowledges/*)，
支持鼠标左键点击、滚轮、方向键、空格、翻页滚动与全选/不选操作栏，
自动校验必需文件、分卷完整性、磁盘空间与下载 SHA-256，
以原子方式生成开箱即用的离线便携 ZIP 压缩包（默认输出到 dist\），
解压到目标电脑后无需 Python 环境即可直接双击 .01_LoreBox_启动.bat 运行。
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
import time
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
MIN_TUI_WIDTH = 60
MIN_TUI_HEIGHT = 14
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
        "suitability": "主力档，需 6GB+ 显存独显（推荐 8GB）且 12GB+ 内存（推荐 16GB），正确率最高",
    },
    "qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf": {
        "bytes": 689872288,
        "sha256": "539cf93f78e887edea1c04e2d7d8cdaca9d01dae9c9025bcb8accbe29df3d72a",
        "repo": "Qwen2.5-7B-Instruct-GGUF",
        "tier": "7b",
        "non_commercial": False,
        "suitability": "主力档，需 6GB+ 显存独显（推荐 8GB）且 12GB+ 内存（推荐 16GB），正确率最高",
    },
    MODEL_3B_FILENAME: {
        "bytes": MODEL_3B_BYTES,
        "sha256": MODEL_3B_SHA256,
        "repo": "Qwen2.5-3B-Instruct-GGUF",
        "tier": "3b",
        "non_commercial": True,
        "suitability": "均衡档，8GB+ 内存的核显、纯 CPU 或 4GB 独显优先推荐，正确率明显好于 1.5B（非商用研究许可）",
    },
    MODEL_15B_FILENAME: {
        "bytes": MODEL_15B_BYTES,
        "sha256": MODEL_15B_SHA256,
        "repo": "Qwen2.5-1.5B-Instruct-GGUF",
        "tier": "1.5b",
        "non_commercial": False,
        "suitability": "保底档，内存不足 8GB（如 4GB 老办公本）纯 CPU 可用",
    },
}

# 导出白名单定义（避免将 .part / .lock / 日志 / 个人杂文件打入便携包）
EXPORT_ROOT_FILES = [
    ".01_LoreBox_启动.bat",
    ".02_LoreBox_停止.bat",
    ".03_LoreBox_导入知识库.bat",
    "使用前请看.txt",
    "README.md",
    "requirements.txt",
    "LICENSE",
    "THIRD_PARTY_NOTICES.md",
]
EXPORT_TOOLS_FILES = [
    "lorebox_helper.ps1",
    "lorebox_pack.py",
    "lorebox_export.py",
    "inspect_pack.py",
]
EXPORT_WEB_ASSETS = [
    "ort.wasm.min.js",
    "vocab.txt",
    "bge_model_quantized.onnx",
    "ort-wasm-simd.wasm",
]

# 导出便携包必需的核心文件（缺失任何一项则中止导出，绝不静默跳过报成功）
REQUIRED_BASE_FILES = [
    ".01_LoreBox_启动.bat",
    ".02_LoreBox_停止.bat",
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


def is_3b_model_entry(m):
    if not m:
        return False
    name = str(m.get("name") or "").lower()
    if "qwen2.5-3b" in name:
        return True
    for fp in (m.get("files") or []):
        if "qwen2.5-3b" in Path(fp).name.lower():
            return True
    return False


def has_3b_model(selected_models):
    """检测已选模型列表中是否包含 Qwen2.5-3B（非商用研究许可）。"""
    return any(is_3b_model_entry(m) for m in (selected_models or []))


def get_model_suitability_tag(name, size=0):
    low = str(name or "").lower()
    if "qwen2.5-7b" in low:
        return "主力档 · 6G+独显且12G+内存"
    if "qwen2.5-3b" in low:
        return "均衡档 · 8G+核显/CPU/4G独显 · 非商用"
    if "qwen2.5-1.5b" in low:
        return "保底档 · 内存<8G/纯CPU"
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
            if total < 1 or idx < 1 or idx > total:
                singles.append({
                    "name": p.name,
                    "files": [p],
                    "path": p,
                    "size": p.stat().st_size,
                    "kind": "异常分卷",
                    "missing_shards": [],
                    "integrity_error": f"分卷命名异常（索引或总卷数越界）：{p.name}",
                })
                continue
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


def acquire_file_lock(lock_path, timeout_s=0.0):
    """跨进程独占文件锁（Windows 使用 CreateFileW dwShareMode=0，与 PowerShell FileShare.None 互斥；进程崩溃由 OS 自动释放）。"""
    lock_p = Path(lock_path)
    lock_p.parent.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + max(0.0, float(timeout_s or 0.0))
    if os.name == "nt":
        GENERIC_READ = 0x80000000
        GENERIC_WRITE = 0x40000000
        OPEN_ALWAYS = 4
        FILE_ATTRIBUTE_NORMAL = 0x80
        INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value
        k32 = ctypes.windll.kernel32
        k32.CreateFileW.restype = ctypes.c_void_p
        k32.CreateFileW.argtypes = [
            ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32,
            ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p,
        ]
        while True:
            handle = k32.CreateFileW(
                str(lock_p),
                GENERIC_READ | GENERIC_WRITE,
                0,
                None,
                OPEN_ALWAYS,
                FILE_ATTRIBUTE_NORMAL,
                None,
            )
            if handle and handle != INVALID_HANDLE_VALUE:
                try:
                    pid_bytes = f"{os.getpid()}\n".encode("ascii")
                    written = ctypes.c_uint32(0)
                    k32.SetFilePointer(ctypes.c_void_p(handle), 0, None, 0)
                    k32.WriteFile(ctypes.c_void_p(handle), pid_bytes, len(pid_bytes), ctypes.byref(written), None)
                    k32.SetEndOfFile(ctypes.c_void_p(handle))
                except Exception:
                    pass
                return {"kind": "win32", "handle": handle, "path": str(lock_p)}
            if time.monotonic() >= deadline:
                return None
            time.sleep(0.1)
    else:
        import fcntl
        f = open(lock_p, "a+")
        while True:
            try:
                fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                f.seek(0)
                f.truncate()
                f.write(f"{os.getpid()}\n")
                f.flush()
                return {"kind": "posix", "file": f, "path": str(lock_p)}
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    f.close()
                    return None
                time.sleep(0.1)


def release_file_lock(lock_obj):
    if not lock_obj:
        return
    path = lock_obj.get("path")
    try:
        if lock_obj.get("kind") == "win32":
            ctypes.windll.kernel32.CloseHandle(ctypes.c_void_p(lock_obj["handle"]))
        elif lock_obj.get("kind") == "posix":
            import fcntl
            f = lock_obj["file"]
            try:
                fcntl.flock(f.fileno(), fcntl.LOCK_UN)
            finally:
                f.close()
    except Exception:
        pass
    if path:
        try:
            os.remove(path)
        except OSError:
            pass


def _parse_nonneg_int(val, field_name):
    if val is None:
        return 0
    if isinstance(val, bool):
        raise ValueError(f"{field_name} 不能是布尔值")
    if isinstance(val, int):
        if val < 0:
            raise ValueError(f"{field_name} 不能为负数: {val}")
        return val
    if isinstance(val, float) and val.is_integer() and val >= 0:
        return int(val)
    if isinstance(val, str) and val.strip().isdigit():
        return int(val.strip())
    raise ValueError(f"{field_name} 类型无效: {val!r}")


def _validate_rel_filename(val, default_name, field_name):
    if val is None or val == "":
        return default_name
    if not isinstance(val, str):
        raise ValueError(f"{field_name} 必须是字符串: {val!r}")
    if os.path.isabs(val) or ".." in val.replace("\\", "/").split("/"):
        raise ValueError(f"{field_name} 路径非法: {val!r}")
    return val


def _validate_str_field(val, default_val, field_name):
    if val is None:
        return default_val
    if not isinstance(val, str):
        raise ValueError(f"{field_name} 必须是字符串: {val!r}")
    return val


def scan_knowledges(warnings_out=None):
    """扫描 knowledges/*/manifest.json；严格校验字段类型，坏 manifest 告警跳过，重复 id 告警并消歧保留。"""
    if not KNOWLEDGES_DIR.exists():
        return []
    out = []
    seen_ids = set()
    for sub in sorted(KNOWLEDGES_DIR.iterdir()):
        if not sub.is_dir() or sub.name.startswith("."):
            continue
        mf = sub / "manifest.json"
        if not mf.exists():
            msg = f"跳过缺少 manifest.json 的目录：{sub.name}"
            if warnings_out is not None:
                warnings_out.append(msg)
            else:
                print(c(f"[提示] {msg}", "33"))
            continue
        try:
            m = json.loads(mf.read_text(encoding="utf-8"))
            if not isinstance(m, dict):
                raise ValueError("manifest 根节点不是 JSON 对象")
            files_raw = m.get("files")
            if files_raw is not None and not isinstance(files_raw, dict):
                raise ValueError("files 字段必须是 JSON 对象")
            files_cfg = files_raw or {}
            kb_name = _validate_rel_filename(files_cfg.get("kb"), "kb.json", "files.kb")
            kb_path = sub / kb_name
            if not kb_path.is_file():
                msg = f"跳过不完整的知识库：{sub.name}（缺少 {kb_name}）"
                if warnings_out is not None:
                    warnings_out.append(msg)
                else:
                    print(c(f"[提示] {msg}", "33"))
                continue
            try:
                kb_obj = json.loads(kb_path.read_text(encoding="utf-8"))
                if not isinstance(kb_obj, dict):
                    raise ValueError("根节点不是 JSON 对象")
                if "items" in kb_obj and not isinstance(kb_obj["items"], list):
                    raise ValueError("items 字段不是数组")
            except Exception as ke:
                msg = f"跳过数据损坏的知识库：{sub.name}（{kb_name}: {ke}）"
                if warnings_out is not None:
                    warnings_out.append(msg)
                else:
                    print(c(f"[提示] {msg}", "33"))
                continue

            stats_raw = m.get("stats")
            if stats_raw is not None and not isinstance(stats_raw, dict):
                raise ValueError("stats 字段必须是 JSON 对象")
            stats = stats_raw or {}
            mods_n = _parse_nonneg_int(stats.get("modules"), "stats.modules")
            items_n = _parse_nonneg_int(stats.get("items"), "stats.items")

            raw_id = _validate_str_field(m.get("id"), sub.name, "id")
            raw_name = _validate_str_field(m.get("name"), "", "name")
            raw_subtitle = _validate_str_field(m.get("subtitle"), "", "subtitle")
            raw_icon = _validate_str_field(m.get("icon"), "", "icon")
            raw_mode = _validate_str_field(m.get("mode"), "qa", "mode")

            pid = raw_id.strip() or sub.name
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

            out.append({
                "folder": sub.name,
                "path": sub,
                "id": pid,
                "name": raw_name or pid,
                "subtitle": raw_subtitle,
                "icon": raw_icon,
                "mode": raw_mode or "qa",
                "modules": mods_n,
                "items": items_n,
                "size": dir_size(sub),
            })
        except Exception as e:
            msg = f"跳过损坏的知识库 manifest：{sub.name}/manifest.json（{e}）"
            if warnings_out is not None:
                warnings_out.append(msg)
            else:
                print(c(f"[提示] {msg}", "33"))
            continue
    return out


def _run_curl_with_http_code(cmd):
    """运行 curl.exe（附加 -w '%{http_code}'），stdout 捕获状态码，stderr 保持进度条输出。"""
    full_cmd = list(cmd) + ["-w", "%{http_code}"]
    proc = subprocess.run(full_cmd, stdout=subprocess.PIPE, stderr=None, text=True, errors="replace")
    http_code = (proc.stdout or "").strip()
    return proc.returncode, http_code


def download_official_model(model_key="1.5b"):
    """通过国内魔搭优先线路下载官方推荐模型（'1.5b' 或 '3b'），含目标锁、磁盘检查、416 精准判断与 SHA-256 校验。"""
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
    lock_obj = acquire_file_lock(dest_part.with_name(dest_part.name + ".lock"), timeout_s=0.0)
    if not lock_obj:
        print(c(f"[错误] 另一个进程正在下载 {fname}，已中止以避免冲突或损坏断点文件。", "31"))
        return None

    try:
        if spec.get("non_commercial"):
            print(c(f"\n[提示] {MODEL_3B_LICENSE_NOTICE}", "33"))

        # 若目标文件已存在，先校验大小与完整性；若校验失败则保留原文件直至新文件下载校验通过
        existing_bad = False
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
            existing_bad = True
            print(c(f"[提示] 已有文件 {fname} 校验未通过，将在新文件下载并校验通过后再替换。", "33"))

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

        # 检查最坏情况磁盘剩余空间（保留旧文件直到新文件校验通过；抵扣有效 .part 大小）
        need_more = expected_bytes if (existing_bad and existing_part_size >= expected_bytes) else max(0, expected_bytes - existing_part_size)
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
                rc, http_code = _run_curl_with_http_code(curl_cmd)
            except FileNotFoundError:
                print(c("[错误] 未找到 curl.exe，请手动下载后放入 models\\ 目录。", "31"))
                return None

            # 仅在确认 Range 错误（exit 33）或 HTTP 416（exit 22 且状态码为 416）时做校验并决定是否清理断点重下
            if (rc == 33 or (rc == 22 and http_code == "416")) and dest_part.exists():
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
                print(c("[提示] 续传偏移异常（HTTP 416 / Range 错误），正在清理断点文件并从头重试当前线路...", "33"))
                dest_part.unlink(missing_ok=True)
                retry_cmd = [
                    "curl.exe", "-fL", "--progress-bar",
                    "--connect-timeout", "15",
                    "--speed-limit", "10240", "--speed-time", "30",
                    "--retry", "1", "--retry-delay", "2",
                    "-o", str(dest_part), u,
                ]
                rc, http_code = _run_curl_with_http_code(retry_cmd)
            elif rc == 22:
                print(c(f"[提示] 当前线路返回 HTTP {http_code or '4xx/5xx'}，保留断点进度并切换下一条线路...", "33"))
                continue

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
                ok_p2, _ = verify_file_sha256(dest_part, expected_sha) if dest_part.stat().st_size == expected_bytes else (False, "")
                if ok_p2:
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
                dest_part.unlink(missing_ok=True)
            print(c("[提示] 当前线路下载失败、停滞超时或文件不完整，已保留断点进度并切换下一条线路...", "33"))

        print(c(f"[错误] 下载或校验失败，已保留可用断点（如有）：{dest_part}", "31"))
        print(c(f"  国内手动直链：{urls[0]}", "36"))
        return None
    finally:
        release_file_lock(lock_obj)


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
            if not isinstance(mf, dict):
                raise ValueError("manifest 根节点不是 JSON 对象")
            files_raw = mf.get("files")
            if files_raw is not None and not isinstance(files_raw, dict):
                raise ValueError("files 字段必须是 JSON 对象")
            files_cfg = files_raw or {}
        except Exception as e:
            errors.append(f"知识库 manifest.json 损坏：{k.get('name', kpath.name)}（{e}）")
            continue
        for req_key, default_name in (("kb", "kb.json"), ("embeddings", "embeddings.int8.bin")):
            try:
                fn = _validate_rel_filename(files_cfg.get(req_key), default_name, f"files.{req_key}")
            except ValueError as e:
                errors.append(f"知识库 manifest.json 文件路径非法：{k.get('name', kpath.name)}（{e}）")
                continue
            rf = kpath / fn
            if not rf.is_file() or rf.stat().st_size == 0:
                errors.append(f"知识库缺少核心文件或文件为空 {fn}：{k.get('name', kpath.name)}")
                continue
            if req_key == "kb":
                try:
                    kb_obj = json.loads(rf.read_text(encoding="utf-8"))
                    if not isinstance(kb_obj, dict) or not isinstance(kb_obj.get("items"), list):
                        raise ValueError("缺少 items 数组")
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

    @classmethod
    def can_use_tui(cls):
        if not cls.is_interactive():
            return False
        try:
            k32 = ctypes.windll.kernel32
            h_out = k32.GetStdHandle(cls.STD_OUTPUT_HANDLE)
            info = _CONSOLE_SCREEN_BUFFER_INFO()
            if k32.GetConsoleScreenBufferInfo(h_out, ctypes.byref(info)):
                w = int(info.srWindow.Right - info.srWindow.Left + 1)
                h = int(info.srWindow.Bottom - info.srWindow.Top + 1)
                return w >= MIN_TUI_WIDTH and h >= MIN_TUI_HEIGHT
        except Exception:
            pass
        sz = shutil.get_terminal_size((80, 30))
        return sz.columns >= MIN_TUI_WIDTH and sz.lines >= MIN_TUI_HEIGHT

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

    def get_window_width(self):
        info = _CONSOLE_SCREEN_BUFFER_INFO()
        if self.k32 and self.h_out and self.k32.GetConsoleScreenBufferInfo(self.h_out, ctypes.byref(info)):
            w = int(info.srWindow.Right - info.srWindow.Left + 1)
            if w >= 20:
                return w
        return shutil.get_terminal_size((80, 30)).columns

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


def _scale_headers(headers, canvas_width):
    """当终端窄于默认宽度时按比例缩放列宽，保证行内容不折行。"""
    if not headers:
        return []
    # 行固定开销：2(左边距) + 6(选择标记) + len*2(列间距) + 2(右余量)
    overhead = 2 + 6 + len(headers) * 2 + 2
    avail = max(len(headers) * 6, canvas_width - overhead)
    total_w = sum(h["width"] for h in headers)
    if total_w <= avail:
        return [dict(h) for h in headers]
    scaled = []
    used = 0
    for idx, h in enumerate(headers):
        if idx == len(headers) - 1:
            nw = max(6, avail - used)
        else:
            nw = max(6, int(h["width"] * avail / total_w))
        item = dict(h)
        item["width"] = nw
        scaled.append(item)
        used += nw
    return scaled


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
    canvas_width=None,
):
    """纯渲染函数（支持动态宽度与视口滚动）：返回 (ansi_lines, row_hitboxes, button_hitboxes)。"""
    cw = CANVAS_WIDTH if canvas_width is None else max(MIN_TUI_WIDTH - 1, min(CANVAS_WIDTH, int(canvas_width)))
    lw = min(LINE_WIDTH, cw)
    eff_headers = _scale_headers(headers, cw)
    lines = []
    row_hits = {}
    btn_hits = {}

    sep_eq = "=" * lw
    sep_dash = "-" * lw

    lines.append(_pad_styled(sep_eq, _ansi(sep_eq, "36"), cw))
    left_title = "  知匣 LoreBox RAG  ·  离线便携包打包向导"
    right_tag = f"[{step_tag}]"
    max_left = max(10, lw - display_width(right_tag) - 2)
    left_tr = truncate_width(left_title, max_left)
    gap_t = max(2, lw - display_width(left_tr) - display_width(right_tag))
    t_plain = f"{left_tr}{' ' * gap_t}{right_tag}"
    t_ansi = _ansi(left_tr, "1;37") + (" " * gap_t) + _ansi(right_tag, "1;36")
    lines.append(_pad_styled(t_plain, t_ansi, cw))
    if subtitle:
        sub_plain = truncate_width(f"  {subtitle}", cw)
        lines.append(_pad_styled(sub_plain, _ansi(sub_plain, "90"), cw))
    lines.append(_pad_styled(sep_eq, _ansi(sep_eq, "36"), cw))

    if prev_summary:
        ps = truncate_width(f"  {prev_summary}", cw)
        lines.append(_pad_styled(ps, _ansi(ps, "90"), cw))

    lines.append(_pad_styled("", "", cw))

    # 可点击操作栏（按 cw 收缩间距，确保不折行）
    btn_row_y = len(lines)
    btn_gap = 3
    total_btn_w = 2 + sum(display_width(f"[ {b['label']} ]") for b in buttons) + btn_gap * max(0, len(buttons) - 1)
    if total_btn_w > cw and len(buttons) > 1:
        btn_gap = 1
    bar_plain = "  "
    bar_ansi = "  "
    cur_x = 2
    for bi, btn in enumerate(buttons):
        lbl = f"[ {btn['label']} ]"
        lw_b = display_width(lbl)
        if cur_x + lw_b > cw:
            break
        x1 = cur_x
        x2 = cur_x + lw_b - 1
        btn_hits[btn["id"]] = (btn_row_y, x1, x2)
        if focus_btn == bi:
            bar_ansi += _ansi(lbl, btn.get("active_code", "30;46"))
        else:
            bar_ansi += _ansi(lbl, btn.get("code", "37"))
        bar_plain += lbl
        cur_x += lw_b
        if bi < len(buttons) - 1 and cur_x + btn_gap < cw:
            bar_plain += " " * btn_gap
            bar_ansi += " " * btn_gap
            cur_x += btn_gap
    lines.append(_pad_styled(bar_plain, bar_ansi, cw))
    lines.append(_pad_styled("", "", cw))

    # 标题与表头
    if title:
        tl = truncate_width(f"  {title}", cw)
        lines.append(_pad_styled(tl, _ansi(tl, "1;36"), cw))

    hdr_plain = "  " + pad_right("选择", 6)
    for h in eff_headers:
        cell = pad_left(h["label"], h["width"]) if h.get("align") == "right" else pad_right(h["label"], h["width"])
        hdr_plain += cell + "  "
    hdr_plain = truncate_width(hdr_plain, cw)
    lines.append(_pad_styled(hdr_plain, _ansi(hdr_plain, "90"), cw))
    lines.append(_pad_styled(sep_dash, _ansi(sep_dash, "90"), cw))

    # 数据行（支持视口滚动窗口）
    total_items = len(items)
    if total_items == 0:
        empty_plain = truncate_width("  (未检测到可选项，可直接点击「下一步」继续)", cw)
        lines.append(_pad_styled(empty_plain, _ansi(empty_plain, "90"), cw))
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
            for col_idx, h in enumerate(eff_headers):
                val = it["cells"][col_idx] if col_idx < len(it["cells"]) else ""
                cell = pad_left(val, h["width"]) if h.get("align") == "right" else pad_right(val, h["width"])
                body += cell + "  "
            badge = f" {it['badge']}" if it.get("badge") else ""
            row_plain = truncate_width(f"  {marker}{body}{badge}", cw)
            if is_cur:
                lines.append(_pad_styled(row_plain, _ansi(row_plain, "30;46"), cw))
            elif it.get("disabled"):
                lines.append(_pad_styled(row_plain, _ansi(row_plain, "33"), cw))
            elif checked:
                mk_ansi = _ansi("  [x] ", "1;32")
                rem_w = max(0, cw - display_width("    [x] "))
                body_tr = truncate_width(body + badge, rem_w)
                bd_ansi = _ansi(body_tr, "37")
                lines.append(_pad_styled(row_plain, "  " + mk_ansi + bd_ansi, cw))
            else:
                lines.append(_pad_styled(row_plain, _ansi(row_plain, "90"), cw))

        if total_items > win:
            scroll_plain = truncate_width(f"  [显示第 {start + 1}-{end} 项 / 共 {total_items} 项 | 上下键/滚轮/PgUp/PgDn 滚动]", cw)
            lines.append(_pad_styled(scroll_plain, _ansi(scroll_plain, "90"), cw))

    lines.append(_pad_styled(sep_dash, _ansi(sep_dash, "90"), cw))
    if summary_text:
        sm = truncate_width(f"  {summary_text}", cw)
        lines.append(_pad_styled(sm, _ansi(sm, "37"), cw))
    if status_notice:
        sn = truncate_width(f"  [提示] {status_notice}", cw)
        lines.append(_pad_styled(sn, _ansi(sn, "31"), cw))
    elif hint_text:
        ht = truncate_width(f"  {hint_text}", cw)
        lines.append(_pad_styled(ht, _ansi(ht, "33"), cw))
    lines.append(_pad_styled("", "", cw))
    kb_help = truncate_width("  操作: 上下/滚轮/PgUp/PgDn | 空格/左键 勾选 | A 全选 | N 不选 | Enter 确认", cw)
    lines.append(_pad_styled(kb_help, _ansi(kb_help, "90"), cw))
    return lines, row_hits, btn_hits


def render_confirm_frame(step_tag, title, subtitle, info_lines, buttons, focus_btn, note="", canvas_width=None):
    """纯渲染函数：确认/提示对话框（支持动态宽度），返回 (ansi_lines, button_hitboxes)。"""
    cw = CANVAS_WIDTH if canvas_width is None else max(MIN_TUI_WIDTH - 1, min(CANVAS_WIDTH, int(canvas_width)))
    lw = min(LINE_WIDTH, cw)
    lines = []
    btn_hits = {}
    sep_eq = "=" * lw
    sep_dash = "-" * lw

    lines.append(_pad_styled(sep_eq, _ansi(sep_eq, "36"), cw))
    left_title = "  知匣 LoreBox RAG  ·  离线便携包打包向导"
    right_tag = f"[{step_tag}]"
    max_left = max(10, lw - display_width(right_tag) - 2)
    left_tr = truncate_width(left_title, max_left)
    gap_t = max(2, lw - display_width(left_tr) - display_width(right_tag))
    t_plain = f"{left_tr}{' ' * gap_t}{right_tag}"
    t_ansi = _ansi(left_tr, "1;37") + (" " * gap_t) + _ansi(right_tag, "1;36")
    lines.append(_pad_styled(t_plain, t_ansi, cw))
    if subtitle:
        sp = truncate_width(f"  {subtitle}", cw)
        lines.append(_pad_styled(sp, _ansi(sp, "90"), cw))
    lines.append(_pad_styled(sep_eq, _ansi(sep_eq, "36"), cw))
    lines.append(_pad_styled("", "", cw))

    if title:
        tl = truncate_width(f"  {title}", cw)
        lines.append(_pad_styled(tl, _ansi(tl, "1;37"), cw))
    lines.append(_pad_styled(sep_dash, _ansi(sep_dash, "90"), cw))

    for entry in info_lines:
        if isinstance(entry, tuple):
            plain, code = entry
        else:
            plain, code = entry, "37"
        p_tr = truncate_width(f"  {plain}", cw)
        lines.append(_pad_styled(p_tr, _ansi(p_tr, code), cw))

    lines.append(_pad_styled(sep_dash, _ansi(sep_dash, "90"), cw))
    if note:
        nt = truncate_width(f"  {note}", cw)
        lines.append(_pad_styled(nt, _ansi(nt, "33"), cw))
    lines.append(_pad_styled("", "", cw))

    btn_row_y = len(lines)
    btn_gap = 3
    total_btn_w = 2 + sum(display_width(f"[ {b['label']} ]") for b in buttons) + btn_gap * max(0, len(buttons) - 1)
    if total_btn_w > cw and len(buttons) > 1:
        btn_gap = 1
    bar_plain = "  "
    bar_ansi = "  "
    cur_x = 2
    for bi, btn in enumerate(buttons):
        lbl = f"[ {btn['label']} ]"
        lw_b = display_width(lbl)
        if cur_x + lw_b > cw:
            break
        x1 = cur_x
        x2 = cur_x + lw_b - 1
        btn_hits[btn["id"]] = (btn_row_y, x1, x2)
        if focus_btn == bi:
            bar_ansi += _ansi(lbl, btn.get("active_code", "30;42"))
        else:
            bar_ansi += _ansi(lbl, btn.get("code", "37"))
        bar_plain += lbl
        cur_x += lw_b
        if bi < len(buttons) - 1 and cur_x + btn_gap < cw:
            bar_plain += " " * btn_gap
            bar_ansi += " " * btn_gap
            cur_x += btn_gap
    lines.append(_pad_styled(bar_plain, bar_ansi, cw))
    lines.append(_pad_styled("", "", cw))
    kb = truncate_width("  操作: 左右/Tab 切换按钮  |  Enter/左键 点击执行  |  Esc 返回或取消", cw)
    lines.append(_pad_styled(kb, _ansi(kb, "90"), cw))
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
        win_w = tui.get_window_width() if hasattr(tui, "get_window_width") else CANVAS_WIDTH + 1
        if win_w < MIN_TUI_WIDTH:
            return "fallback_text", sorted(selected)
        canvas_w = max(MIN_TUI_WIDTH - 1, min(CANVAS_WIDTH, win_w - 1))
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
            canvas_width=canvas_w,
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
        win_w = tui.get_window_width() if hasattr(tui, "get_window_width") else CANVAS_WIDTH + 1
        if win_w < MIN_TUI_WIDTH:
            return "fallback_text"
        canvas_w = max(MIN_TUI_WIDTH - 1, min(CANVAS_WIDTH, win_w - 1))
        lines, btn_hits = render_confirm_frame(
            step_tag=step_tag,
            title=title,
            subtitle=subtitle,
            info_lines=info_lines,
            buttons=buttons,
            focus_btn=focus_btn,
            note=note,
            canvas_width=canvas_w,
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
        print(c("  选档参考：1.5B(内存<8G/纯CPU) | 3B(8G+核显/CPU/4G独显·非商用) | 7B(6G+独显且12G+内存)", "90"))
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


def is_path_inside(child_path, parent_dir):
    try:
        child_r = Path(child_path).resolve()
        parent_r = Path(parent_dir).resolve()
        return child_r == parent_r or parent_r in child_r.parents
    except OSError:
        return False


def _collect_export_plan(base, selected_models, selected_kbs):
    """基于白名单收集所有待打包文件 (abs_path, arc_path)，彻底杜绝 .part/日志/个人文件混入。"""
    plan = []
    root_name = "LoreBox_RAG"

    for fn in EXPORT_ROOT_FILES:
        fp = base / fn
        if fp.is_file():
            plan.append((fp, f"{root_name}/{fn}"))

    checksums_fp = base / "docs" / "CHECKSUMS.md"
    if checksums_fp.is_file():
        plan.append((checksums_fp, f"{root_name}/docs/CHECKSUMS.md"))

    bin_dir = base / "bin"
    if bin_dir.is_dir():
        for fp in sorted(bin_dir.iterdir()):
            if not fp.is_file():
                continue
            low = fp.name.lower()
            if low == "llama-server.exe" or low.endswith(".dll"):
                plan.append((fp, f"{root_name}/bin/{fp.name}"))

    tools_dir = base / "tools"
    if tools_dir.is_dir():
        for fn in EXPORT_TOOLS_FILES:
            fp = tools_dir / fn
            if fp.is_file():
                plan.append((fp, f"{root_name}/tools/{fn}"))

    web_dir = base / "web"
    if web_dir.is_dir():
        idx_html = web_dir / "index.html"
        if idx_html.is_file():
            plan.append((idx_html, f"{root_name}/web/index.html"))
        css_dir = web_dir / "css"
        if css_dir.is_dir():
            for fp in sorted(css_dir.iterdir()):
                if fp.is_file() and fp.suffix.lower() == ".css":
                    plan.append((fp, f"{root_name}/web/css/{fp.name}"))
        js_dir = web_dir / "js"
        if js_dir.is_dir():
            for fp in sorted(js_dir.iterdir()):
                if fp.is_file() and fp.suffix.lower() == ".js":
                    plan.append((fp, f"{root_name}/web/js/{fp.name}"))
        assets_dir = web_dir / "assets"
        if assets_dir.is_dir():
            for fn in EXPORT_WEB_ASSETS:
                fp = assets_dir / fn
                if fp.is_file():
                    plan.append((fp, f"{root_name}/web/assets/{fn}"))

    for k in selected_kbs:
        kpath = Path(k["path"])
        mf_path = kpath / "manifest.json"
        if not mf_path.is_file():
            continue
        allowed = ["manifest.json"]
        try:
            mf = json.loads(mf_path.read_text(encoding="utf-8"))
            files_cfg = mf.get("files") if isinstance(mf, dict) and isinstance(mf.get("files"), dict) else {}
        except Exception:
            files_cfg = {}
        for key, default_fn in (("kb", "kb.json"), ("embeddings", "embeddings.int8.bin"), ("profile", "profile.json"), ("anchors", "anchors.json")):
            val = files_cfg.get(key)
            fn = val if isinstance(val, str) and val.strip() else default_fn
            try:
                fn = _validate_rel_filename(fn, default_fn, f"files.{key}")
            except ValueError:
                continue
            if fn not in allowed:
                allowed.append(fn)
        for rel_fn in allowed:
            fp = kpath / rel_fn
            if fp.is_file():
                rel_posix = Path(rel_fn).as_posix()
                plan.append((fp, f"{root_name}/knowledges/{k['folder']}/{rel_posix}"))
                plan.append((fp, f"{root_name}/web/knowledges/{k['folder']}/{rel_posix}"))

    for m in selected_models:
        for fp in m["files"]:
            fp_p = Path(fp)
            if fp_p.is_file():
                plan.append((fp_p, f"{root_name}/models/{fp_p.name}"))

    return plan


def export_portable_zip(selected_models, selected_kbs, out_path, base_dir=None, check_space=True, verify_checksums=True):
    """强校验必需文件（含 DLL 与模型 SHA-256）、白名单过滤、禁止输出到被打包目录、按精确体积预检磁盘，并原子写入 ZIP。"""
    base = Path(base_dir) if base_dir is not None else BASE_DIR
    out_path = Path(out_path)

    for src_sub in ("bin", "tools", "web", "models"):
        if is_path_inside(out_path, base / src_sub):
            raise RuntimeError(f"禁止将导出包输出到被打包目录内部：{out_path}（位于 {src_sub}/ 内）")
    for k in selected_kbs:
        if is_path_inside(out_path, k["path"]):
            raise RuntimeError(f"禁止将导出包输出到被打包知识库目录内部：{out_path}")

    if verify_checksums:
        print(c("\n  正在校验运行组件（含核心 DLL）与已选模型的大小及 SHA-256...", "90"))
    errors = validate_export_prerequisites(selected_models, selected_kbs, base_dir=base, verify_checksums=verify_checksums)
    if errors:
        raise RuntimeError("打包前校验未通过：\n  - " + "\n  - ".join(errors))

    plan = _collect_export_plan(base, selected_models, selected_kbs)
    if check_space:
        raw_total = sum(fp.stat().st_size for fp, _ in plan if fp.is_file())
        est_bytes = int(raw_total * 1.10) + 32 * 1024 * 1024
        space_ok, free_b, needed_b = check_free_disk_space(out_path.parent, est_bytes, "导出便携包")
        if not space_ok:
            raise RuntimeError(
                f"输出目录磁盘空间不足：预计需要约 {fmt_size(needed_b)}，当前可用 {fmt_size(free_b)}（{out_path.parent}）"
            )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    lock_obj = acquire_file_lock(out_path.with_name(out_path.name + ".lock"), timeout_s=0.0)
    if not lock_obj:
        raise RuntimeError(f"目标便携包正被另一个导出进程写入，请等待其完成后重试：{out_path}")
    tmp_path = out_path.with_name(f"{out_path.name}.tmp.{os.getpid()}")
    root_name = "LoreBox_RAG"

    print()
    print(c("-" * LINE_WIDTH, "36"))
    print(c("[开始打包] ", "36;1") + str(out_path))
    print(c("提示：已启用白名单模式，仅打包必需运行文件、所选知识库与模型...", "90"))
    print(c("-" * LINE_WIDTH, "36"))

    try:
        with zipfile.ZipFile(str(tmp_path), "w", compression=zipfile.ZIP_DEFLATED, allowZip64=True) as zf:
            for fp, arc in plan:
                add_file_to_zip(zf, fp, arc)

            idx_obj = build_knowledges_index(selected_kbs)
            zf.writestr(
                f"{root_name}/web/knowledges_index.json",
                json.dumps(idx_obj, ensure_ascii=False, indent=2),
                compress_type=zipfile.ZIP_DEFLATED,
            )

            if not selected_kbs:
                zf.writestr(f"{root_name}/knowledges/.keep", "")
                zf.writestr(f"{root_name}/web/knowledges/.keep", "")

            if not selected_models:
                zf.writestr(f"{root_name}/models/.keep", "")
            elif has_3b_model(selected_models):
                notice_txt = (
                    "Qwen2.5-3B-Instruct 许可说明\r\n"
                    "============================================================\r\n"
                    "本便携包包含 Qwen2.5-3B-Instruct (Q4_K_M) 模型。\r\n"
                    "该模型采用 Qwen Research License（非商用研究许可），并非 Apache 2.0。\r\n"
                    "仅供个人学习与研究评估使用，请勿用于任何商业用途。\r\n"
                    "完整校验值与来源见 docs/CHECKSUMS.md 与 THIRD_PARTY_NOTICES.md。\r\n"
                )
                zf.writestr(
                    f"{root_name}/models/QWEN_3B_LICENSE_NOTICE.txt",
                    notice_txt.encode("utf-8"),
                    compress_type=zipfile.ZIP_DEFLATED,
                )

        os.replace(str(tmp_path), str(out_path))
    except BaseException:
        try:
            if tmp_path.exists():
                tmp_path.unlink()
        except OSError:
            pass
        raise
    finally:
        release_file_lock(lock_obj)

    final_size = out_path.stat().st_size
    print()
    print(c("=" * LINE_WIDTH, "32"))
    print(c("  [完成] 便携包已生成！", "32;1"))
    print(f"  文件位置：{out_path}")
    print(f"  压缩体积：{fmt_size(final_size)}")
    if has_3b_model(selected_models):
        print(c(f"  {MODEL_3B_LICENSE_NOTICE}", "33"))
    print(c("  下一步：拷给目标电脑 -> 完整解压 -> 双击 .01_LoreBox_启动.bat（免 Python）", "90"))
    print(c("=" * LINE_WIDTH, "32"))
    return out_path


def _build_model_items(models):
    items = []
    for m in models:
        err = m.get("integrity_error") or ""
        badge = "[缺分卷!]" if m["missing_shards"] else ("[已损坏!]" if err else ("[非商用]" if is_3b_model_entry(m) else ""))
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
    kb_warnings=None,
):
    """运行 3 步交互式终端向导（默认不勾选非商用 3B，并支持异常知识库汇总提示），返回 (sel_models, sel_kbs) / ('DOWNLOAD_*', model_names, kb_sel) / 'FALLBACK_TEXT' / None。"""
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
        # 默认全选排除 Qwen2.5-3B（非商用研究许可），防止一路回车误打包传播
        model_sel = [
            i for i, m in enumerate(models)
            if not m["missing_shards"] and not m.get("integrity_error") and not is_3b_model_entry(m)
        ]

    kb_sel = list(initial_kb_sel) if initial_kb_sel is not None else list(range(len(kbs)))
    step = initial_step
    extra_light_choice_asked = light_asked
    license_3b_confirmed = False
    kb_warn_hint = ""
    if kb_warnings:
        kb_warn_hint = f"已跳过 {len(kb_warnings)} 个异常知识库目录（如：{kb_warnings[0][:28]}）"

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
                subtitle="勾选要一起打包的本地模型；分卷自动合并；3B 需显式勾选确认非商用许可",
                headers=model_headers,
                items=model_items,
                initial_selected=model_sel,
                buttons=model_buttons,
                summary_fn=lambda s: f"已选：{len(s)} 个模型（约 {fmt_size(sum(models[i]['size'] for i in s))}）" if s else "已选：0 个模型（将生成不含模型的轻量更新包）",
                hint_text="1.5B保底(内存<8G) | 3B均衡(8G+核显/CPU·非商用) | 7B主力(6G+独显且12G+内存)",
                esc_action="cancel",
            )
            if action == "fallback_text":
                return "FALLBACK_TEXT"
            if action == "cancel":
                return None

            chosen_models = [models[i] for i in model_sel]
            has_large = any(m["size"] >= int(2.5 * 1024 ** 3) for m in chosen_models)
            has_light_or_mid = any(m["size"] <= int(2.4 * 1024 ** 3) and not m["missing_shards"] and not m.get("integrity_error") for m in chosen_models)
            if has_large and not has_light_or_mid and not extra_light_choice_asked:
                extra_light_choice_asked = True
                unselected_alts = [
                    i for i, m in enumerate(models)
                    if i not in model_sel
                    and not m["missing_shards"]
                    and not m.get("integrity_error")
                    and m["size"] <= int(2.4 * 1024 ** 3)
                ]
                if unselected_alts:
                    alt_lines = [("本次仅勾选了较大体积主力模型，在核显或内存较小的电脑上运行可能偏慢。", "33")]
                    alt_btns = []
                    for bi_alt, a_idx in enumerate(unselected_alts[:2]):
                        cand = models[a_idx]
                        alt_lines.append((f"检测到本地已有：{cand['name']}（{fmt_size(cand['size'])} · {get_model_suitability_tag(cand['name'], cand['size'])}）", "37"))
                        short_lbl = "3B" if is_3b_model_entry(cand) else ("1.5B" if "1.5b" in cand["name"].lower() else f"项{bi_alt + 1}")
                        alt_btns.append({"id": f"pick_{a_idx}", "label": f"附带 {short_lbl} ({bi_alt + 1})", "code": "1;32", "active_code": "30;42", "hotkey": str(bi_alt + 1)})
                    if len(unselected_alts) >= 2:
                        alt_btns.append({"id": "pick_all", "label": "全部附带 (A)", "code": "36", "active_code": "30;46", "hotkey": "a"})
                    alt_btns.append({"id": "no", "label": "不用，继续 (N)", "code": "37", "active_code": "30;47", "hotkey": "n"})
                    ans = tui_confirm(
                        tui=tui,
                        step_tag="步骤 1/3",
                        title="是否顺便附带中轻量模型？",
                        subtitle="兼容 8GB+ 核显/CPU 或 4GB 老办公本",
                        info_lines=alt_lines,
                        buttons=alt_btns,
                        default_btn=len(alt_btns) - 1,
                        esc_action="no",
                    )
                    if ans == "fallback_text":
                        return "FALLBACK_TEXT"
                    if ans == "cancel":
                        return None
                    if ans == "pick_all":
                        model_sel = sorted(set(model_sel) | set(unselected_alts))
                    elif isinstance(ans, str) and ans.startswith("pick_"):
                        model_sel = sorted(set(model_sel) | {int(ans.split("_", 1)[1])})
                else:
                    ans = tui_confirm(
                        tui=tui,
                        step_tag="步骤 1/3",
                        title="是否顺便下载并附带 3B 或 1.5B 模型？",
                        subtitle="兼容核显 / 8GB 内存或老办公本",
                        info_lines=[
                            ("本次仅勾选了主力 7B 模型，低配电脑运行可能偏慢。", "33"),
                            ("3B（约 2.0GB）：均衡档，8GB+ 核显/CPU/4GB 独显，正确率明显好于 1.5B（非商用研究许可）", "37"),
                            ("1.5B（约 1.0GB）：保底档，内存不足 8GB（如 4GB 老办公本）纯 CPU 可用", "37"),
                        ],
                        buttons=[
                            {"id": "download_3b", "label": "下载 3B 均衡档 (3)", "code": "36", "active_code": "30;46", "hotkey": "3"},
                            {"id": "yes", "label": "下载 1.5B 保底档 (1)", "code": "1;32", "active_code": "30;42", "hotkey": "1"},
                            {"id": "no", "label": "跳过，继续 (N)", "code": "37", "active_code": "30;47", "hotkey": "n"},
                        ],
                        default_btn=2,
                        esc_action="no",
                    )
                    if ans == "fallback_text":
                        return "FALLBACK_TEXT"
                    if ans == "cancel":
                        return None
                    if ans == "download_3b":
                        saved_names = [models[i]["name"] for i in model_sel]
                        return ("DOWNLOAD_3B", saved_names, kb_sel)
                    if ans == "yes":
                        # 按逻辑名称保存已选模型，防止下载后重新扫描导致索引漂移丢失 7B！
                        saved_names = [models[i]["name"] for i in model_sel]
                        return ("DOWNLOAD_LIGHT", saved_names, kb_sel)

            chosen_after = [models[i] for i in model_sel]
            if has_3b_model(chosen_after) and not license_3b_confirmed and not force_overwrite:
                lic_ans = tui_confirm(
                    tui=tui,
                    step_tag="许可确认",
                    title="已勾选 Qwen2.5-3B（非商用研究许可），是否确认继续？",
                    subtitle="请确认接收方仅将本便携包用于个人学习与研究评估",
                    info_lines=[
                        (MODEL_3B_LICENSE_NOTICE, "33"),
                        ("若要向他人分发且不希望涉及非商用许可限制，请返回取消勾选 3B（可改用 1.5B 或 7B）。", "37"),
                    ],
                    buttons=[
                        {"id": "confirm", "label": "确认仅限非商用学习研究 (Y)", "code": "33", "active_code": "30;43", "hotkey": "y"},
                        {"id": "back", "label": "返回重新选择 (N)", "code": "37", "active_code": "30;47", "hotkey": "n"},
                    ],
                    default_btn=1,
                    esc_action="back",
                )
                if lic_ans == "fallback_text":
                    return "FALLBACK_TEXT"
                if lic_ans == "cancel":
                    return None
                if lic_ans != "confirm":
                    step = 1
                    continue
                license_3b_confirmed = True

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
                hint_text=kb_warn_hint,
                prev_summary=prev_m,
                esc_action="back",
            )
            if action == "fallback_text":
                return "FALLBACK_TEXT"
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
            if action == "fallback_text":
                return "FALLBACK_TEXT"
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
                if ov == "fallback_text":
                    return "FALLBACK_TEXT"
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
    kb_warnings = []
    kbs = scan_knowledges(warnings_out=kb_warnings)

    if args.list:
        print_static_overview(models, kbs)
        for w in kb_warnings:
            print(c(f"[提示] {w}", "33"))
        return

    if args.out:
        out_path = Path(args.out)
    else:
        ts = datetime.datetime.now().strftime("%Y%m%d_%H%M")
        out_path = DIST_DIR / f"LoreBox_便携包_{ts}.zip"

    # 交互式 TUI 向导模式（窗口过窄或缩小低于阈值时自动回退文本输入模式）
    use_text_mode = True
    sel_models = []
    sel_kbs = []
    if args.models is None and args.kbs is None and WinConsoleTui.is_interactive():
        if not WinConsoleTui.can_use_tui():
            print(c(f"[提示] 当前终端窗口过窄或过矮（需 >= {MIN_TUI_WIDTH}x{MIN_TUI_HEIGHT}），已自动回退为文本编号输入模式。", "33"))
        else:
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
                            kb_warnings=kb_warnings,
                        )
                    if res == "FALLBACK_TEXT":
                        print(c(f"\n[提示] 窗口已缩小低于 {MIN_TUI_WIDTH} 列，已自动回退为文本编号输入模式。", "33"))
                        break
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
                    use_text_mode = False
                    break

                if not use_text_mode:
                    if res is None:
                        print()
                        print(c("[提示] 已取消打包。", "33"))
                        sys.exit(2)
                    sel_models, sel_kbs = res
            except KeyboardInterrupt:
                print()
                print(c("[提示] 已取消打包。", "33"))
                sys.exit(2)

    if use_text_mode:
        # 非交互参数模式 / 非标准终端回退模式
        print_static_overview(models, kbs)
        if kb_warnings:
            for w in kb_warnings:
                print(c(f"[提示] {w}", "33"))
            print(c(f"[提示] 知识库扫描汇总：已跳过或消歧 {len(kb_warnings)} 项。", "33"))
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
            print("\n选择模型（如 1 / 1,2 / all 全选 / none 不带模型 / q 取消；直接回车=默认全选并跳过非商用 3B）：")
            m_indices = prompt_selection_strict("模型选择 [默认 all(不含3B)]: ", len(models), default_all=True, disabled_map=disabled_models)
            if m_indices is None:
                print(c("[提示] 已取消打包。", "33"))
                sys.exit(2)
            # 文本模式默认全选时显式跳过 3B（如需打包需手动指定编号）
            if any(is_3b_model_entry(models[i]) for i in m_indices):
                m_indices_no_3b = [i for i in m_indices if not is_3b_model_entry(models[i])]
                if len(m_indices_no_3b) != len(m_indices) and (len(m_indices) == len([x for x in range(len(models)) if x not in disabled_models])):
                    print(c("[提示] 默认全选已跳过非商用研究许可模型 Qwen2.5-3B；如需打包请手动输入其编号。", "33"))
                    m_indices = m_indices_no_3b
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
                    for ai, cand in enumerate(unselected_alt, 1):
                        print(f"       [{ai}] {cand['name']}（{fmt_size(cand['size'])} · {get_model_suitability_tag(cand['name'], cand['size'])}）")
                    ans = input("请输入要一并打包的编号（如 1 / 1,2 / all / 直接回车=跳过）: ").strip().lower()
                    if ans and ans not in ("n", "no", "none", "0"):
                        a_idx, a_bad = parse_selection_strict(ans, len(unselected_alt), default_all=False)
                        if not a_bad:
                            for idx in a_idx:
                                sel_models.append(unselected_alt[idx])
                        else:
                            print(c(f"[提示] 忽略无效编号：{', '.join(a_bad)}", "33"))
                else:
                    print(c("       可选附带：3B（约 2.0GB，均衡档，8GB+ 核显/CPU/4GB 独显，非商用研究许可）", "33"))
                    print(c("                 1.5B（约 1.0GB，保底档，内存不足 8GB/纯 CPU 可用）", "33"))
                    ans = input("请输入要顺便下载并附带的档位 [3=下载3B / 1=下载1.5B / 直接回车=跳过]: ").strip().lower()
                    if ans in ("3", "3b"):
                        dl = download_official_model("3b")
                        if dl:
                            sel_models.append(dl)
                    elif ans in ("1", "1.5b", "y", "yes"):
                        dl = download_official_model("1.5b")
                        if dl:
                            sel_models.append(dl)

        if has_3b_model(sel_models) and not args.force and sys.stdin.isatty():
            print(c(f"\n[许可确认] {MODEL_3B_LICENSE_NOTICE}", "33"))
            ok_3b = input("请确认仅将包含 3B 的便携包用于非商用学习与研究评估？[y/N]: ").strip().lower()
            if ok_3b not in ("y", "yes"):
                print(c("[提示] 未确认非商用研究许可，已取消打包。", "33"))
                sys.exit(2)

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
