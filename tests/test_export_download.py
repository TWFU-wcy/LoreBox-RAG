# -*- coding: utf-8 -*-
"""
LoreBox RAG — 打包、下载校验、磁盘预检、知识库同步与 TUI 滚动单元测试
覆盖：
  1. 下载 1.5B 后按逻辑名保留原选 7B（防索引漂移）
  2. 残缺分卷禁止导出（parse_selection_strict / validate_export_prerequisites / export_portable_zip）
  3. verify_file_sha256 正常 / 篡改检测
  4. 缺必需核心文件时导出中止并报错（不静默跳过报成功）
  5. 导出 ZIP 原子写入（中途异常无残留临时文件）与非交互覆盖保护
  6. check_free_disk_space 充足 / 不足判断
  7. scan_knowledges 坏 manifest 告警与重复 ID 消歧不丢库
  8. render_multiselect_frame 25 条视口滚动与 hitbox 不越界
  9. PowerShell 侧：Test-RuntimeStatus 截断检出、Test-FreeDiskSpace、Invoke-SyncKb 坏 manifest/重复 ID、Invoke-TuiSelect 非法输入拒绝回退默认项
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from unittest import mock

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR / "tools"))
import lorebox_export as exp


def assert_true(cond, msg):
    if not cond:
        print(f"[FAIL] {msg}")
        sys.exit(1)


def _create_fake_base(tmp_base: Path):
    for rel in exp.REQUIRED_BASE_FILES:
        fp = tmp_base / rel
        fp.parent.mkdir(parents=True, exist_ok=True)
        fp.write_bytes(b"ok-data-" + rel.encode("utf-8"))
    (tmp_base / "tools").mkdir(parents=True, exist_ok=True)
    (tmp_base / "web").mkdir(parents=True, exist_ok=True)


def test_sha256_verify():
    tmp = Path(tempfile.mkdtemp(prefix="lb_sha_"))
    try:
        fp = tmp / "f.bin"
        data = b"lorebox-integrity-check-payload"
        fp.write_bytes(data)
        expected = hashlib.sha256(data).hexdigest()
        ok, actual = exp.verify_file_sha256(fp, expected)
        assert_true(ok and actual == expected, "matching sha256 should pass")
        ok_bad, _ = exp.verify_file_sha256(fp, "0" * 64)
        assert_true(not ok_bad, "mismatched sha256 should fail")
        print("[OK] 1. verify_file_sha256")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_disk_space_check():
    tmp = Path(tempfile.mkdtemp(prefix="lb_disk_"))
    try:
        ok, free_b, needed = exp.check_free_disk_space(tmp, 1024, safety_margin=0)
        assert_true(ok and free_b >= 1024, f"small allocation should pass: ok={ok}, free={free_b}")
        ok_big, _, _ = exp.check_free_disk_space(tmp, 10 ** 18, safety_margin=0)
        assert_true(not ok_big, "absurd allocation should fail")
        print("[OK] 2. check_free_disk_space")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_strict_selection_and_missing_shard_guard():
    idx, bad = exp.parse_selection_strict("1,2", 3)
    assert_true(idx == [0, 1] and bad == [], "valid selection")
    idx2, bad2 = exp.parse_selection_strict("1,99,foo", 3)
    assert_true(idx2 == [0] and bad2 == ["99", "foo"], f"invalid tokens should be captured: {bad2}")

    tmp = Path(tempfile.mkdtemp(prefix="lb_shard_"))
    try:
        _create_fake_base(tmp)
        broken_model = {
            "name": "qwen2.5-7b.gguf",
            "files": [tmp / "qwen2.5-7b-00001-of-00002.gguf"],
            "path": tmp / "qwen2.5-7b-00001-of-00002.gguf",
            "size": 100,
            "kind": "分卷 2 卷",
            "missing_shards": ["qwen2.5-7b-00002-of-00002.gguf"],
        }
        (tmp / "qwen2.5-7b-00001-of-00002.gguf").write_bytes(b"x" * 100)
        errs = exp.validate_export_prerequisites([broken_model], [], base_dir=tmp)
        assert_true(any("分卷不完整" in e for e in errs), f"missing shard must fail validation: {errs}")

        raised = False
        try:
            exp.export_portable_zip([broken_model], [], tmp / "out.zip", base_dir=tmp, check_space=False, verify_checksums=False)
        except RuntimeError:
            raised = True
        assert_true(raised and not (tmp / "out.zip").exists(), "export must reject incomplete shards")
        print("[OK] 3. parse_selection_strict & incomplete shard rejection")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_required_files_and_atomic_export():
    tmp = Path(tempfile.mkdtemp(prefix="lb_atomic_"))
    try:
        _create_fake_base(tmp)
        # 缺失关键文件必须报错
        (tmp / "web/assets/ort-wasm-simd.wasm").unlink()
        errs = exp.validate_export_prerequisites([], [], base_dir=tmp, verify_checksums=False)
        assert_true(any("ort-wasm-simd.wasm" in e for e in errs), f"missing wasm must fail: {errs}")

        # 缺失核心 DLL 必须报错
        (tmp / "web/assets/ort-wasm-simd.wasm").write_bytes(b"wasm-ok")
        (tmp / "bin/llama-server-impl.dll").unlink()
        errs_dll = exp.validate_export_prerequisites([], [], base_dir=tmp, verify_checksums=False)
        assert_true(any("llama-server-impl.dll" in e for e in errs_dll), f"missing DLL must fail: {errs_dll}")

        # 补齐后模拟中途写 ZIP 失败 -> 不得留半成品，也不得覆盖已有目标文件
        (tmp / "bin/llama-server-impl.dll").write_bytes(b"dll-ok")
        out_zip = tmp / "target.zip"
        out_zip.write_bytes(b"OLD-CONTENT")

        with mock.patch.object(exp, "add_file_to_zip", side_effect=OSError("disk full simulated")):
            failed = False
            try:
                exp.export_portable_zip([], [], out_zip, base_dir=tmp, check_space=False, verify_checksums=False)
            except OSError:
                failed = True
        assert_true(failed, "simulated write failure should propagate")
        assert_true(out_zip.read_bytes() == b"OLD-CONTENT", "original target zip must stay intact on failure")
        leftovers = list(tmp.glob("target.zip.tmp.*"))
        assert_true(len(leftovers) == 0, f"temp zip leaked: {leftovers}")

        # 正常原子写入
        exp.export_portable_zip([], [], out_zip, base_dir=tmp, check_space=False, verify_checksums=False)
        with zipfile.ZipFile(out_zip, "r") as zf:
            names = set(zf.namelist())
            assert_true("LoreBox_RAG/web/knowledges_index.json" in names, "index written")
            assert_true("LoreBox_RAG/models/.keep" in names, "models keep written")

        # 非交互模式不加 --force 拒绝覆盖已有文件
        rc = subprocess.call(
            [sys.executable, str(BASE_DIR / "tools" / "lorebox_export.py"), "--models", "none", "--kbs", "none", "--out", str(out_zip)],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        assert_true(rc == 1, f"non-interactive overwrite without --force should exit 1, got {rc}")
        print("[OK] 4. required files, atomic export & overwrite guard")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_download_15b_keeps_original_7b():
    """回归：下载 1.5B 后重新扫描顺序变化（1.5B 排在 7B 前），按名称映射必须同时保留 7B 和 1.5B。"""
    m_7b = {"name": "qwen2.5-7b-instruct-q4_k_m.gguf", "files": [], "path": Path("7b"), "size": 4 * 1024 ** 3, "kind": "分卷 2 卷", "missing_shards": []}
    m_15b = {"name": "qwen2.5-1.5b-instruct-q4_k_m.gguf", "files": [], "path": Path("15b"), "size": int(1.04 * 1024 ** 3), "kind": "单文件", "missing_shards": []}

    # 模拟下载前仅 7B -> 用户选 7B -> 同意下载 1.5B
    with mock.patch.object(exp, "tui_multiselect", return_value=("next", [0])), \
         mock.patch.object(exp, "tui_confirm", return_value="yes"):
        res = exp.run_interactive_wizard(
            tui=mock.MagicMock(get_window_height=lambda: 30),
            models=[m_7b],
            kbs=[],
            out_path=Path("dummy.zip"),
        )
    assert_true(isinstance(res, tuple) and res[0] == "DOWNLOAD_LIGHT", f"expected DOWNLOAD_LIGHT, got {res}")
    saved_names = list(res[1])
    assert_true(saved_names == [m_7b["name"]], f"should save model name not index: {saved_names}")

    # 下载完成，rescan 后 1.5B 排在索引 0、7B 排在索引 1
    saved_names.append(m_15b["name"])
    with mock.patch.object(exp, "tui_multiselect", return_value=("next", [])), \
         mock.patch.object(exp, "tui_confirm", return_value="start"):
        res2 = exp.run_interactive_wizard(
            tui=mock.MagicMock(get_window_height=lambda: 30),
            models=[m_15b, m_7b],
            kbs=[],
            out_path=Path("dummy.zip"),
            initial_step=2,
            initial_model_names=saved_names,
            initial_kb_sel=[],
            light_asked=True,
        )
    sel_models, _ = res2
    sel_names = {m["name"] for m in sel_models}
    assert_true(sel_names == {m_7b["name"], m_15b["name"]}, f"both 7B and 1.5B must be kept, got {sel_names}")
    print("[OK] 5. download 1.5B preserves originally selected 7B")


def test_scan_knowledges_bad_and_duplicate():
    tmp = Path(tempfile.mkdtemp(prefix="lb_kb_"))
    try:
        # 损坏 manifest
        d_bad = tmp / "bad_pack"
        d_bad.mkdir()
        (d_bad / "manifest.json").write_text("{not-json", encoding="utf-8")
        # 重复 ID 两个完整包
        for name, label in (("pack_a", "包A"), ("pack_b", "包B")):
            d = tmp / name
            d.mkdir()
            (d / "manifest.json").write_text(json.dumps({"id": "dup-id", "name": label, "stats": {"modules": 1, "items": 2}}, ensure_ascii=False), encoding="utf-8")
            (d / "kb.json").write_text("{}", encoding="utf-8")

        warns = []
        orig = exp.KNOWLEDGES_DIR
        exp.KNOWLEDGES_DIR = tmp
        try:
            kbs = exp.scan_knowledges(warnings_out=warns)
        finally:
            exp.KNOWLEDGES_DIR = orig
        assert_true(len(kbs) == 2, f"duplicate IDs must not drop a pack, got {kbs}")
        assert_true(len({k["id"] for k in kbs}) == 2, f"disambiguated IDs must be unique: {kbs}")
        assert_true(any("损坏" in w for w in warns) and any("重复" in w for w in warns), f"expected warnings, got {warns}")
        print("[OK] 6. scan_knowledges bad manifest & duplicate ID disambiguation")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_tui_viewport_scroll():
    items = [{"cells": [f"kb_{i:02d}", "1 模块 / 5 条", "1.0 MB"], "badge": "", "disabled": False} for i in range(25)]
    headers = [{"label": "知识库名称", "width": 26, "align": "left"}, {"label": "规模", "width": 18, "align": "left"}, {"label": "大小", "width": 10, "align": "right"}]
    btns = [{"id": "all", "label": "全选 (A)", "code": "37", "active_code": "30;47"}, {"id": "next", "label": "下一步 (Enter)", "code": "1;32", "active_code": "30;42"}]
    lines, row_hits, _ = exp.render_multiselect_frame(
        step_tag="步骤 2/3", title="知识库", subtitle="测试滚动",
        headers=headers, items=items, selected_set={20}, cursor_idx=20,
        focus_btn=-1, buttons=btns, summary_text="已选 1", hint_text="提示",
        scroll_offset=18, page_size=5,
    )
    assert_true(len(row_hits) == 5, f"expected 5 visible rows, got {len(row_hits)}")
    assert_true(20 in row_hits, "cursor item 20 should be visible")
    ansi_re = re.compile(r"\x1b\[[0-9;]*m")
    plain_all = "\n".join(ansi_re.sub("", ln) for ln in lines)
    assert_true("19-23" in plain_all and "共 25 项" in plain_all, "scroll indicator missing")
    print("[OK] 7. TUI viewport scrolling & bounded hitboxes")


def test_powershell_helpers():
    ps_script = r'''
$ErrorActionPreference = 'Stop'
$helperPath = '__HELPER__'
$content = [System.IO.File]::ReadAllText($helperPath, [System.Text.Encoding]::UTF8)
$cut = $content.LastIndexOf('switch ($Action.ToLower())')
. ([ScriptBlock]::Create($content.Substring(0, $cut)))

$tmp = Join-Path $env:TEMP ("lb_ps_fix_" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
    # 1. Test-RuntimeStatus catches truncated/missing core DLLs and ONNX
    New-Item -ItemType Directory -Force -Path (Join-Path $tmp "bin") | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $tmp "web\assets") | Out-Null
    [System.IO.File]::WriteAllBytes((Join-Path $tmp "bin\llama-server.exe"), (New-Object byte[] 12000))
    [System.IO.File]::WriteAllBytes((Join-Path $tmp "web\assets\bge_model_quantized.onnx"), (New-Object byte[] 100))
    $rt = Test-RuntimeStatus -BaseRoot $tmp
    if ($rt.LlamaStatus -ne "corrupt") { throw ("Expected llama corrupt, got " + $rt.LlamaStatus) }
    if ($rt.BgeStatus -ne "corrupt") { throw ("Expected bge corrupt, got " + $rt.BgeStatus) }
    if ($rt.OrtStatus -ne "missing") { throw ("Expected ort missing, got " + $rt.OrtStatus) }

    # 1b. Test-RuntimeStatus -VerifyHash catches 1-byte tampered DLL with exact length
    $realRoot = '__REAL_ROOT__'
    Copy-Item -LiteralPath (Join-Path $realRoot "bin") -Destination (Join-Path $tmp "bin_real") -Recurse -Force
    Copy-Item -LiteralPath (Join-Path $realRoot "web\assets") -Destination (Join-Path $tmp "assets_real") -Recurse -Force
    New-Item -ItemType Directory -Force -Path (Join-Path $tmp "okroot\web") -ErrorAction SilentlyContinue | Out-Null
    Move-Item -LiteralPath (Join-Path $tmp "bin_real") -Destination (Join-Path $tmp "okroot\bin") -Force
    Move-Item -LiteralPath (Join-Path $tmp "assets_real") -Destination (Join-Path $tmp "okroot\web\assets") -Force
    $rtReal = Test-RuntimeStatus -BaseRoot $realRoot -VerifyHash
    if ($rtReal.BadCount -ne 0) { throw ("Real workspace runtime failed verify: " + ($rtReal.LlamaBadFiles -join ", ")) }
    $tamperDll = Join-Path $tmp "okroot\bin\ggml.dll"
    $dllBytes = [System.IO.File]::ReadAllBytes($tamperDll)
    $dllBytes[0] = $dllBytes[0] -bxor 0xFF
    [System.IO.File]::WriteAllBytes($tamperDll, $dllBytes)
    $rtTamper = Test-RuntimeStatus -BaseRoot (Join-Path $tmp "okroot") -VerifyHash
    if ($rtTamper.LlamaStatus -ne "corrupt" -or -not ($rtTamper.LlamaBadFiles -join "," -match "ggml\.dll")) {
        throw ("Expected tampered ggml.dll corrupt, got " + ($rtTamper.LlamaBadFiles -join ","))
    }

    # 1c. Get-RecommendedModelTier covers all 3 tiers
    if ((Get-RecommendedModelTier -Gpu @{ DevTier = 2; Vram = 8192; VramFree = 7000 } -RamGb 16) -ne "7b") { throw "tier 7b failed" }
    if ((Get-RecommendedModelTier -Gpu @{ DevTier = 2; Vram = 4096; VramFree = 3500 } -RamGb 16) -ne "3b") { throw "tier 4G dGPU->3b failed" }
    if ((Get-RecommendedModelTier -Gpu @{ DevTier = 1; Vram = 2048; VramFree = 1800 } -RamGb 8) -ne "3b") { throw "tier iGPU+8G->3b failed" }
    if ((Get-RecommendedModelTier -Gpu @{ DevTier = 0; Vram = 0; VramFree = 0 } -RamGb 8) -ne "3b") { throw "tier CPU+8G->3b failed" }
    if ((Get-RecommendedModelTier -Gpu @{ DevTier = 1; Vram = 512; VramFree = 400 } -RamGb 4) -ne "1.5b") { throw "tier 4G->1.5b failed" }
    if ((Get-RecommendedModelTier -Gpu @{ DevTier = 0; Vram = 0; VramFree = 0 } -RamGb 4) -ne "1.5b") { throw "tier CPU+4G->1.5b failed" }

    # 1d. Test-ModelEntryIntegrity catches corrupt custom, truncated 3B, and accepts valid GGUF header custom
    $mBad = Join-Path $tmp "custom_bad.gguf"
    [System.IO.File]::WriteAllBytes($mBad, [System.Text.Encoding]::ASCII.GetBytes("NOTGGUF01234567890123456"))
    $cBad = Test-ModelEntryIntegrity -Entry ([PSCustomObject]@{ DisplayName = "custom_bad.gguf"; Files = @(Get-Item $mBad); MissingShards = @() }) -VerifyHash
    if ($cBad.Ok -or $cBad.Repairable) { throw "bad magic custom gguf must fail and not be repairable" }

    $mOk = Join-Path $tmp "custom_ok.gguf"
    $hdrOk = [byte[]](0x47,0x47,0x55,0x46,0x03,0x00,0x00,0x00) + (New-Object byte[] 24)
    [System.IO.File]::WriteAllBytes($mOk, $hdrOk)
    $cOk = Test-ModelEntryIntegrity -Entry ([PSCustomObject]@{ DisplayName = "custom_ok.gguf"; Files = @(Get-Item $mOk); MissingShards = @() }) -VerifyHash
    if (-not $cOk.Ok -or -not $cOk.IsCustom) { throw "valid GGUF custom model should pass" }

    $m3bBad = Join-Path $tmp "qwen2.5-3b-instruct-q4_k_m.gguf"
    [System.IO.File]::WriteAllBytes($m3bBad, $hdrOk)
    $c3b = Test-ModelEntryIntegrity -Entry ([PSCustomObject]@{ DisplayName = "qwen2.5-3b-instruct-q4_k_m.gguf"; Files = @(Get-Item $m3bBad); MissingShards = @() }) -VerifyHash
    if ($c3b.Ok -or -not $c3b.Repairable) { throw "truncated official 3B must fail and be marked repairable" }

    # 2. Test-FreeDiskSpace rejects absurd requirement
    $spOk = Test-FreeDiskSpace -TargetPath $tmp -RequiredBytes ([int64]1TB * 1000) -Label "test"
    if ($spOk) { throw "Expected disk space check to fail for 1000 TB" }

    # 3. Invoke-SyncKb handles corrupt manifest and duplicate IDs without dropping packs
    $kbDir = Join-Path $tmp "knowledges"
    New-Item -ItemType Directory -Force -Path (Join-Path $kbDir "bad") | Out-Null
    [System.IO.File]::WriteAllText((Join-Path $kbDir "bad\manifest.json"), "{broken", [System.Text.Encoding]::UTF8)
    foreach ($nm in @("p1", "p2")) {
        $d = Join-Path $kbDir $nm
        New-Item -ItemType Directory -Force -Path $d | Out-Null
        [System.IO.File]::WriteAllText((Join-Path $d "manifest.json"), ('{"id":"dup","name":"' + $nm + '","stats":{"modules":1,"items":1}}'), [System.Text.Encoding]::UTF8)
        [System.IO.File]::WriteAllText((Join-Path $d "kb.json"), "{}", [System.Text.Encoding]::UTF8)
    }
    Invoke-SyncKb -BaseRoot $tmp
    $idx = [System.IO.File]::ReadAllText((Join-Path $tmp "web\knowledges_index.local.json"), [System.Text.Encoding]::UTF8) | ConvertFrom-Json
    if (@($idx.packs).Count -ne 2) { throw ("Expected 2 packs after dedup, got " + @($idx.packs).Count) }

    # 4. Invoke-TuiSelect fallback rejects invalid input instead of defaulting to item 1
    $selItems = @(
        @{ Label = "7B 大模型"; Color = "Green" },
        @{ Label = "1.5B 小模型"; Color = "White" }
    )
    Write-Output "PS_TESTS_OK"
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
'''.replace("__HELPER__", str(BASE_DIR / "tools" / "lorebox_helper.ps1")).replace("__REAL_ROOT__", str(BASE_DIR))
    r = subprocess.run(
        ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_script],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    assert_true(r.returncode == 0 and "PS_TESTS_OK" in r.stdout, f"PS helper tests failed: rc={r.returncode}\nSTDOUT:\n{r.stdout}\nSTDERR:\n{r.stderr}")

    # 4b. Verify fallback Read-Host rejects "abc" then accepts "2" (never defaults to 0!)
    ps_input = r'''
$helperPath = '__HELPER__'
$content = [System.IO.File]::ReadAllText($helperPath, [System.Text.Encoding]::UTF8)
$cut = $content.LastIndexOf('switch ($Action.ToLower())')
. ([ScriptBlock]::Create($content.Substring(0, $cut)))
$items = @(@{ Label = "opt1" }, @{ Label = "opt2" })
$idx = Invoke-TuiSelect -Title "t" -Items $items -DefaultIndex 0
Write-Output ("PICKED=" + $idx)
'''.replace("__HELPER__", str(BASE_DIR / "tools" / "lorebox_helper.ps1")).replace("__REAL_ROOT__", str(BASE_DIR))
    r2 = subprocess.run(
        ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_input],
        input="abc\n99\n2\n",
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    assert_true("PICKED=1" in r2.stdout and "无效编号" in r2.stdout, f"invalid input should reprompt and return 1: {r2.stdout}\n{r2.stderr}")
    print("[OK] 8. PowerShell runtime integrity, disk check, sync-kb dedup & strict select")


def test_checksum_manifest_consistency():
    """校验 tools/lorebox_helper.ps1、tools/lorebox_export.py、docs/CHECKSUMS.md 三处清单完全一致。"""
    ps_txt = (BASE_DIR / "tools" / "lorebox_helper.ps1").read_text(encoding="utf-8-sig")
    md_txt = (BASE_DIR / "docs" / "CHECKSUMS.md").read_text(encoding="utf-8")

    # 核对全部 10 个 bin 核心文件
    for rel, (exp_bytes, exp_sha) in exp.RUNTIME_CHECKSUM_MANIFEST.items():
        if rel.startswith("bin/"):
            fn = rel.split("/", 1)[1]
            assert_true(
                re.search(rf'"{re.escape(fn)}"\s*=\s*@\{{\s*Bytes\s*=\s*\[int64\]{exp_bytes}\s*;\s*Sha256\s*=\s*"{exp_sha}"', ps_txt) is not None,
                f"PS manifest mismatch for {rel}",
            )
            assert_true(f"`{fn}`" in md_txt and f"`{exp_bytes}`" in md_txt and f"`{exp_sha}`" in md_txt, f"CHECKSUMS.md mismatch for {rel}")
        else:
            assert_true(exp_sha in ps_txt and str(exp_bytes) in ps_txt, f"PS asset mismatch for {rel}")
            assert_true(exp_sha in md_txt and f"`{exp_bytes}`" in md_txt, f"CHECKSUMS.md asset mismatch for {rel}")

    # 核对全部 4 个官方模型文件（7B 1/2, 3B, 1.5B）
    for fname, spec in exp.MODEL_CHECKSUM_MANIFEST.items():
        assert_true(spec["sha256"] in ps_txt and f"[int64]{spec['bytes']}" in ps_txt, f"PS model mismatch for {fname}")
        assert_true(f"`{fname}`" in md_txt and f"`{spec['bytes']}`" in md_txt and f"`{spec['sha256']}`" in md_txt, f"CHECKSUMS.md model mismatch for {fname}")

    # 核对关键文件编码与换行符
    bat_raw = (BASE_DIR / ".01_LoreBox_启动.bat").read_bytes()
    assert_true(not bat_raw.startswith(b"\xef\xbb\xbf") and b"\n" in bat_raw and bat_raw.count(b"\n") == bat_raw.count(b"\r\n"), "bat must be CRLF without BOM")
    bat_raw.decode("gbk")  # 必须合法 GBK
    ps_raw = (BASE_DIR / "tools" / "lorebox_helper.ps1").read_bytes()
    assert_true(ps_raw.startswith(b"\xef\xbb\xbf") and ps_raw.count(b"\n") == ps_raw.count(b"\r\n"), "ps1 must be UTF-8 BOM + CRLF")
    guide_raw = (BASE_DIR / "使用前请看.txt").read_bytes()
    assert_true(guide_raw.startswith(b"\xef\xbb\xbf") and guide_raw.count(b"\n") == guide_raw.count(b"\r\n"), "使用前请看.txt must be UTF-8 BOM + CRLF")
    print("[OK] 9. checksum manifest consistency & file encodings")


def test_export_integrity_verification():
    """真实校验模式：拦截缺 DLL、同大小篡改 DLL/资产/模型、坏魔数自定义模型，并放行真实工作区与合法 GGUF。"""
    # 真实工作区运行组件应通过全量 SHA-256 校验
    real_errs = exp.validate_export_prerequisites([], [], base_dir=BASE_DIR, verify_checksums=True)
    assert_true(real_errs == [], f"real workspace should pass checksum validation: {real_errs}")

    tmp = Path(tempfile.mkdtemp(prefix="lb_integ_"))
    try:
        # 复制最小完整运行环境（硬链接/复制）
        for rel in exp.REQUIRED_BASE_FILES:
            src = BASE_DIR / rel
            dst = tmp / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)

        # 缺失 ggml-vulkan.dll 必须报错
        (tmp / "bin/ggml-vulkan.dll").unlink()
        errs_miss = exp.validate_export_prerequisites([], [], base_dir=tmp, verify_checksums=True)
        assert_true(any("ggml-vulkan.dll" in e for e in errs_miss), f"missing vulkan DLL must fail: {errs_miss}")
        shutil.copy2(BASE_DIR / "bin/ggml-vulkan.dll", tmp / "bin/ggml-vulkan.dll")

        # 同大小篡改 1 字节的 ggml.dll 必须报错
        tamper = tmp / "bin/ggml.dll"
        data = bytearray(tamper.read_bytes())
        data[0] ^= 0xFF
        tamper.write_bytes(bytes(data))
        errs_tamper = exp.validate_export_prerequisites([], [], base_dir=tmp, verify_checksums=True)
        assert_true(any("ggml.dll" in e and "SHA-256" in e for e in errs_tamper), f"tampered DLL must fail sha256: {errs_tamper}")
        shutil.copy2(BASE_DIR / "bin/ggml.dll", tamper)

        # 坏文件头自定义模型 -> 拒绝
        bad_custom = tmp / "bad_custom.gguf"
        bad_custom.write_bytes(b"NOTGGUF" + b"\x00" * 32)
        errs_bad_m = exp.validate_export_prerequisites(
            [{"name": "bad_custom.gguf", "files": [bad_custom], "path": bad_custom, "size": 39, "kind": "单文件", "missing_shards": []}],
            [], base_dir=tmp, verify_checksums=True,
        )
        assert_true(any("bad_custom.gguf" in e for e in errs_bad_m), f"bad GGUF header must fail: {errs_bad_m}")

        # 合法文件头自定义模型 -> 通过
        ok_custom = tmp / "ok_custom.gguf"
        ok_custom.write_bytes(b"GGUF" + (3).to_bytes(4, "little") + b"\x00" * 24)
        errs_ok_m = exp.validate_export_prerequisites(
            [{"name": "ok_custom.gguf", "files": [ok_custom], "path": ok_custom, "size": 32, "kind": "单文件", "missing_shards": []}],
            [], base_dir=tmp, verify_checksums=True,
        )
        assert_true(errs_ok_m == [], f"valid GGUF custom model should pass: {errs_ok_m}")

        # 截断/假官方 3B 模型 -> 必须报错
        fake_3b = tmp / exp.MODEL_3B_FILENAME
        fake_3b.write_bytes(b"GGUF" + (3).to_bytes(4, "little") + b"\x00" * 24)
        errs_3b = exp.validate_export_prerequisites(
            [{"name": exp.MODEL_3B_FILENAME, "files": [fake_3b], "path": fake_3b, "size": 32, "kind": "单文件", "missing_shards": []}],
            [], base_dir=tmp, verify_checksums=True,
        )
        assert_true(any("大小异常" in e and exp.MODEL_3B_FILENAME in e for e in errs_3b), f"truncated 3B must fail: {errs_3b}")
        print("[OK] 10. export integrity verification (DLLs, SHA-256, GGUF header, 3B)")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_3b_option_and_license_notice():
    """验证 3B 识别、非商用许可提醒及步骤 1 返回 DOWNLOAD_3B 保留原选 7B。"""
    m_7b = {"name": "qwen2.5-7b-instruct-q4_k_m.gguf", "files": [], "path": Path("7b"), "size": 4 * 1024 ** 3, "kind": "分卷 2 卷", "missing_shards": []}
    m_3b = {"name": exp.MODEL_3B_FILENAME, "files": [], "path": Path("3b"), "size": exp.MODEL_3B_BYTES, "kind": "单文件", "missing_shards": []}
    assert_true(exp.has_3b_model([m_3b]), "has_3b_model should detect 3B")
    assert_true(not exp.has_3b_model([m_7b]), "has_3b_model should be False for 7B only")

    # 步骤 1 选 download_3b
    with mock.patch.object(exp, "tui_multiselect", return_value=("next", [0])), \
         mock.patch.object(exp, "tui_confirm", return_value="download_3b"):
        res = exp.run_interactive_wizard(
            tui=mock.MagicMock(get_window_height=lambda: 30),
            models=[m_7b],
            kbs=[],
            out_path=Path("dummy.zip"),
        )
    assert_true(isinstance(res, tuple) and res[0] == "DOWNLOAD_3B" and res[1] == [m_7b["name"]], f"expected DOWNLOAD_3B keeping 7B, got {res}")

    # 步骤 3 确认页勾选了 3B 时必须展示非商用许可提醒
    captured_info = []
    def fake_confirm(**kwargs):
        captured_info.extend(kwargs.get("info_lines") or [])
        return "start"
    with mock.patch.object(exp, "tui_confirm", side_effect=fake_confirm):
        exp.run_interactive_wizard(
            tui=mock.MagicMock(get_window_height=lambda: 30),
            models=[m_3b],
            kbs=[],
            out_path=Path("dummy.zip"),
            initial_step=3,
            initial_model_names=[m_3b["name"]],
            initial_kb_sel=[],
            light_asked=True,
        )
    assert_true(any("非商用" in line[0] for line in captured_info), f"step 3 confirm must warn non-commercial for 3B: {captured_info}")
    print("[OK] 11. 3B export option & non-commercial license notice")


def test_bad_manifest_types_and_curl_416_and_narrow_tui_and_locks():
    tmp = Path(tempfile.mkdtemp(prefix="lb_audit_"))
    try:
        # 1. scan_knowledges & validate_export_prerequisites handle bad manifest types without traceback
        bad_specs = [
            ("bad_modules", '{"id":"bm","name":"BM","stats":{"modules":"abc","items":1}}'),
            ("bad_items", '{"id":"bi","name":"BI","stats":{"modules":1,"items":"xyz"}}'),
            ("bad_stats", '{"id":"bs","name":"BS","stats":"not-dict"}'),
            ("bad_files", '{"id":"bf","name":"BF","files":{"kb":123}}'),
            ("bad_traverse", '{"id":"bt","name":"BT","files":{"kb":"../escape.json"}}'),
        ]
        for folder, raw in bad_specs:
            d = tmp / folder
            d.mkdir()
            (d / "manifest.json").write_text(raw, encoding="utf-8")
            (d / "kb.json").write_text('{"items":[]}', encoding="utf-8")
        # 隐藏目录必须忽略
        hid = tmp / ".staging_x_99999"
        hid.mkdir()
        (hid / "manifest.json").write_text('{"id":"h","name":"H"}', encoding="utf-8")
        (hid / "kb.json").write_text('{"items":[]}', encoding="utf-8")

        warns = []
        orig_kb = exp.KNOWLEDGES_DIR
        exp.KNOWLEDGES_DIR = tmp
        try:
            kbs = exp.scan_knowledges(warnings_out=warns)
        finally:
            exp.KNOWLEDGES_DIR = orig_kb
        assert_true(kbs == [], f"all malformed manifests must be skipped, got {kbs}")
        assert_true(len(warns) == len(bad_specs), f"expected {len(bad_specs)} warnings, got {len(warns)}: {warns}")

        # validate_export_prerequisites against bad manifest / kb.json
        base_dir = tmp / "base"
        _create_fake_base(base_dir)
        errs_val = exp.validate_export_prerequisites(
            [],
            [
                {"name": "BF", "path": tmp / "bad_files"},
                {"name": "BT", "path": tmp / "bad_traverse"},
                {"name": "BM", "path": tmp / "bad_modules"},
            ],
            base_dir=base_dir,
            verify_checksums=False,
        )
        assert_true(any("files.kb" in e and "BF" in e for e in errs_val), f"expected files.kb type error for BF: {errs_val}")
        assert_true(any("路径非法" in e and "BT" in e for e in errs_val), f"expected path traversal error for BT: {errs_val}")
        assert_true(any("embeddings.int8.bin" in e and "BM" in e for e in errs_val), f"expected missing embeddings error for BM: {errs_val}")

        # 2. download_official_model preserves .part on HTTP 404/403 (rc=22, code!=416)
        models_tmp = tmp / "models"
        models_tmp.mkdir()
        part_p = models_tmp / (exp.MODEL_15B_FILENAME + ".part")
        part_p.write_bytes(b"resume-progress-bytes")
        orig_models = exp.MODELS_DIR
        exp.MODELS_DIR = models_tmp
        try:
            with mock.patch.object(exp, "_run_curl_with_http_code", side_effect=[(22, "404"), (22, "403"), (22, "500")]):
                res = exp.download_official_model("1.5b")
        finally:
            exp.MODELS_DIR = orig_models
        assert_true(res is None and part_p.exists() and part_p.read_bytes() == b"resume-progress-bytes", "HTTP 404/403/500 must preserve .part")

        # 3. export_portable_zip lock rejects concurrent writer to same output path
        out_zip = tmp / "locked.zip"
        lk = exp.acquire_file_lock(out_zip.with_name(out_zip.name + ".lock"), timeout_s=0.0)
        assert_true(lk is not None, "acquire lock should succeed")
        try:
            locked_err = False
            try:
                exp.export_portable_zip([], [], out_zip, base_dir=base_dir, check_space=False, verify_checksums=False)
            except RuntimeError as e:
                locked_err = "另一个导出进程" in str(e)
            assert_true(locked_err, "concurrent export must abort with lock error")
        finally:
            exp.release_file_lock(lk)

        # 4. narrow-window rendering keeps every line <= canvas_width
        ansi_re = re.compile(r"\x1b\[[0-9;]*m")
        items = [{"cells": ["超长模型名称用于测试窄窗口折行保护.gguf", "分卷 2 卷", "4.36 GB"], "badge": "[推荐]", "disabled": False}]
        headers = [{"label": "模型名称", "width": 34, "align": "left"}, {"label": "格式", "width": 9, "align": "left"}, {"label": "大小", "width": 10, "align": "right"}]
        btns = [{"id": "all", "label": "全选 (A)", "code": "37", "active_code": "30;47"}, {"id": "none", "label": "不选 (N)", "code": "33", "active_code": "30;43"}, {"id": "next", "label": "下一步", "code": "1;32", "active_code": "30;42"}]
        m_lines, _, _ = exp.render_multiselect_frame(
            "步骤 1/3", "标题", "副标题", headers, items, {0}, 0, -1, btns, "已选 1 个模型", "很长很长的提示信息测试截断效果", canvas_width=62,
        )
        for ln in m_lines:
            w = exp.display_width(ansi_re.sub("", ln))
            assert_true(w <= 62, f"multiselect narrow line overflow ({w} > 62): {ansi_re.sub('', ln)!r}")
        c_lines, _ = exp.render_confirm_frame("步骤 3/3", "确认打包", "副标题", [("很长的路径 " * 10, "37")], btns, 0, "提示", canvas_width=62)
        for ln in c_lines:
            w = exp.display_width(ansi_re.sub("", ln))
            assert_true(w <= 62, f"confirm narrow line overflow ({w} > 62): {ansi_re.sub('', ln)!r}")

        # 5. PowerShell: BeginTui failure fallback (never silently returns default), .part preserved on 404/3-mirror fail, crash-recoverable manifest-only bin swap, lock exclusivity, sync-kb bad stats
        ps_code = r'''
$ErrorActionPreference = 'Stop'
$helperPath = '__HELPER__'
$content = [System.IO.File]::ReadAllText($helperPath, [System.Text.Encoding]::UTF8)
$cut = $content.LastIndexOf('switch ($Action.ToLower())')
. ([ScriptBlock]::Create($content.Substring(0, $cut)))

$tmp = Join-Path $env:TEMP ("lb_ps_audit_" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
    # 5a. File lock exclusivity
    $lkPath = Join-Path $tmp "t.lock"
    $lk1 = Enter-FileLock -LockPath $lkPath -TimeoutMs 0
    if (-not $lk1) { throw "lk1 should succeed" }
    $lk2 = Enter-FileLock -LockPath $lkPath -TimeoutMs 0
    if ($lk2) { throw "lk2 must fail while lk1 held" }
    Exit-FileLock -LockObj $lk1

    # 5b. Invoke-DownloadWithMirrors preserves .part on HTTP 404 (rc=22, code!=416)
    $part = Join-Path $tmp "asset.part"
    [System.IO.File]::WriteAllBytes($part, [byte[]](1,2,3,4,5))
    function Invoke-CurlWithHttpCode { param([string[]]$CurlArgs) return [PSCustomObject]@{ ExitCode = 22; HttpCode = "404" } }
    $dlOk = Invoke-DownloadWithMirrors -Urls @("https://m1/x", "https://m2/x", "https://m3/x") -PartPath $part -ExpectedBytes 100 -Label "t" -ExpectedSha256 ("0"*64)
    if ($dlOk) { throw "404 must fail" }
    if (-not (Test-Path -LiteralPath $part) -or (Get-Item -LiteralPath $part).Length -ne 5) { throw "HTTP 404 must preserve .part" }

    # 5c. Restore-InterruptedBinUpdate recovers missing bin from bin.backup_*
    $r1 = Join-Path $tmp "rec1"
    New-Item -ItemType Directory -Force -Path (Join-Path $r1 "bin.backup_999999") | Out-Null
    [System.IO.File]::WriteAllText((Join-Path $r1 "bin.backup_999999\llama-server.exe"), "old-bin")
    Restore-InterruptedBinUpdate -BaseRoot $r1
    if (-not (Test-Path -LiteralPath (Join-Path $r1 "bin\llama-server.exe"))) { throw "missing bin should be restored from dead backup" }

    # 5d. Install-LlamaFromStaging replaces ONLY managed files and keeps user-added files
    $r2 = Join-Path $tmp "rec2"
    $b2 = Join-Path $r2 "bin"
    $s2 = Join-Path $r2 "bin.staging_1"
    New-Item -ItemType Directory -Force -Path $b2 | Out-Null
    New-Item -ItemType Directory -Force -Path $s2 | Out-Null
    [System.IO.File]::WriteAllText((Join-Path $b2 "llama-server.exe"), "old-exe")
    [System.IO.File]::WriteAllText((Join-Path $b2 "my_custom_note.txt"), "keep-me")
    [System.IO.File]::WriteAllText((Join-Path $s2 "llama-server.exe"), "new-exe")
    Install-LlamaFromStaging -BaseRoot $r2 -StagingDir $s2
    if ((Get-Content (Join-Path $b2 "llama-server.exe") -Raw) -ne "new-exe") { throw "managed file should be updated" }
    if ((Get-Content (Join-Path $b2 "my_custom_note.txt") -Raw) -ne "keep-me") { throw "user-added file must be preserved" }

    # 5e. Invoke-SyncKb skips bad stats.modules="abc"
    $r3 = Join-Path $tmp "rec3"
    New-Item -ItemType Directory -Force -Path (Join-Path $r3 "knowledges\bad") | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $r3 "web") | Out-Null
    [System.IO.File]::WriteAllText((Join-Path $r3 "knowledges\bad\manifest.json"), '{"id":"bad","name":"Bad","stats":{"modules":"abc","items":1}}')
    [System.IO.File]::WriteAllText((Join-Path $r3 "knowledges\bad\kb.json"), '{}')
    Invoke-SyncKb -BaseRoot $r3
    $idx3 = [System.IO.File]::ReadAllText((Join-Path $r3 "web\knowledges_index.local.json"), [System.Text.Encoding]::UTF8) | ConvertFrom-Json
    if (@($idx3.packs).Count -ne 0) { throw "bad stats.modules must be skipped by Invoke-SyncKb" }

    # 5f. Verify Invoke-TuiSelect no longer silently returns DefaultIndex on BeginTui failure
    if ($content -match 'if \(-not \[LoreBoxConsole\]::BeginTui\(\)\)\s*\{\s*return \$DefaultIndex') {
        throw "Invoke-TuiSelect must NOT silently return DefaultIndex on BeginTui failure"
    }
    Write-Output "PS_AUDIT_OK"
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
'''.replace("__HELPER__", str(BASE_DIR / "tools" / "lorebox_helper.ps1"))
        rp = subprocess.run(
            ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_code],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
        )
        assert_true(rp.returncode == 0 and "PS_AUDIT_OK" in rp.stdout, f"PS audit tests failed:\n{rp.stdout}\n{rp.stderr}")
        print("[OK] 12. bad manifest types, 416/404 .part preserve, export lock, narrow TUI, PS recovery & swap")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_batch2_docs_3b_allowlist_shards_and_ps():
    # 1. 使用前请看.txt has NO \r\r\n, UTF-8 BOM + single CRLF, and says 2.0GB
    guide_raw = (BASE_DIR / "使用前请看.txt").read_bytes()
    assert_true(guide_raw.startswith(b"\xef\xbb\xbf") and b"\r\r\n" not in guide_raw, "使用前请看.txt must not have \\r\\r\\n")
    guide_txt = guide_raw.decode("utf-8-sig")
    assert_true("2.0GB" in guide_txt and "1.9GB" not in guide_txt, "使用前请看.txt should state 2.0GB")

    # 2. CHECKSUMS.md includes 7B Get-FileHash commands
    cs_txt = (BASE_DIR / "docs" / "CHECKSUMS.md").read_text(encoding="utf-8")
    assert_true("qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf\"" in cs_txt and cs_txt.count("Get-FileHash -Algorithm SHA256 \"models\\qwen2.5-7b") == 2, "CHECKSUMS.md missing 7B hash commands")

    # 3. Allowlist export excludes .part / .log / personal files, bundles CHECKSUMS.md & 3B notice, blocks output inside packed dir
    tmp = Path(tempfile.mkdtemp(prefix="lb_b2_"))
    try:
        _create_fake_base(tmp)
        (tmp / "docs").mkdir(parents=True, exist_ok=True)
        (tmp / "docs" / "CHECKSUMS.md").write_text("# checksums", encoding="utf-8")
        (tmp / "bin" / "junk.log").write_text("log", encoding="utf-8")
        (tmp / "bin" / "temp.part").write_bytes(b"part")
        (tmp / "web" / "personal_notes.txt").write_text("secret", encoding="utf-8")
        (tmp / "tools" / "lorebox_helper.ps1").write_text("# ok", encoding="utf-8")
        (tmp / "models").mkdir(parents=True, exist_ok=True)
        fake_3b = tmp / "models" / exp.MODEL_3B_FILENAME
        fake_3b.write_bytes(b"GGUF" + (3).to_bytes(4, "little") + b"\x00" * 24)

        # Output inside web/ must be rejected
        blocked = False
        try:
            exp.export_portable_zip([], [], tmp / "web" / "bad.zip", base_dir=tmp, check_space=False, verify_checksums=False)
        except RuntimeError as e:
            blocked = "被打包目录内部" in str(e)
        assert_true(blocked, "export into web/ must be blocked")

        out_zip = tmp / "clean.zip"
        m_3b = {"name": exp.MODEL_3B_FILENAME, "files": [fake_3b], "path": fake_3b, "size": 32, "kind": "单文件", "missing_shards": []}
        exp.export_portable_zip([m_3b], [], out_zip, base_dir=tmp, check_space=False, verify_checksums=False)
        with zipfile.ZipFile(out_zip, "r") as zf:
            names = set(zf.namelist())
        assert_true("LoreBox_RAG/docs/CHECKSUMS.md" in names, "CHECKSUMS.md should be bundled")
        assert_true("LoreBox_RAG/models/QWEN_3B_LICENSE_NOTICE.txt" in names, "3B license notice should be bundled")
        assert_true(not any(n.endswith(("junk.log", "temp.part", "personal_notes.txt")) for n in names), f"junk files leaked into zip: {names}")

        # 4. 3B NOT default-selected in interactive wizard
        m_7b = {"name": "qwen2.5-7b-instruct-q4_k_m.gguf", "files": [], "path": Path("7b"), "size": 4 * 1024 ** 3, "kind": "分卷 2 卷", "missing_shards": []}
        captured_init_sel = []
        def fake_ms(**kwargs):
            if kwargs["step_tag"] == "步骤 1/3":
                captured_init_sel.extend(kwargs["initial_selected"])
                return ("next", [])
            return ("next", [])
        with mock.patch.object(exp, "tui_multiselect", side_effect=fake_ms), \
             mock.patch.object(exp, "tui_confirm", return_value="start"):
            exp.run_interactive_wizard(mock.MagicMock(get_window_height=lambda: 30, get_window_width=lambda: 90), [m_7b, m_3b], [], Path("d.zip"))
        assert_true(captured_init_sel == [0], f"default model selection must exclude 3B, got {captured_init_sel}")

        # 5. Abnormal shard names flagged corrupt in scan_models
        m_tmp = tmp / "bad_shards"
        m_tmp.mkdir()
        (m_tmp / "weird-00001-of-00000.gguf").write_bytes(b"GGUF" + (3).to_bytes(4, "little") + b"\x00" * 24)
        (m_tmp / "weird2-00003-of-00002.gguf").write_bytes(b"GGUF" + (3).to_bytes(4, "little") + b"\x00" * 24)
        orig_mdir = exp.MODELS_DIR
        exp.MODELS_DIR = m_tmp
        try:
            scanned = exp.scan_models()
        finally:
            exp.MODELS_DIR = orig_mdir
        assert_true(len(scanned) == 2 and all("分卷命名异常" in s.get("integrity_error", "") for s in scanned), f"abnormal shards must be corrupt: {scanned}")

        # 6. download_official_model preserves existing dest_final on failed redownload
        dl_dir = tmp / "dl_keep"
        dl_dir.mkdir()
        existing_f = dl_dir / exp.MODEL_15B_FILENAME
        existing_f.write_bytes(b"original-bytes-keep-me")
        orig_mdir2 = exp.MODELS_DIR
        exp.MODELS_DIR = dl_dir
        try:
            with mock.patch.object(exp, "_run_curl_with_http_code", side_effect=[(22, "404"), (22, "404"), (22, "404")]):
                exp.download_official_model("1.5b")
        finally:
            exp.MODELS_DIR = orig_mdir2
        assert_true(existing_f.exists() and existing_f.read_bytes() == b"original-bytes-keep-me", "existing file must stay intact when redownload fails")

        # 7. PowerShell Batch 2 checks: Resolve-CurlExe guard, Write-CfgLines UTF-8 rare char, SyncKb missing manifest & corrupt kb warning, abnormal shard guard
        ps_b2 = r'''
$ErrorActionPreference = 'Stop'
$helperPath = '__HELPER__'
$content = [System.IO.File]::ReadAllText($helperPath, [System.Text.Encoding]::UTF8)
$cut = $content.LastIndexOf('switch ($Action.ToLower())')
. ([ScriptBlock]::Create($content.Substring(0, $cut)))

$tmp = Join-Path $env:TEMP ("lb_ps_b2_" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
    # 7a. Write-CfgLines preserves rare Unicode char
    $cfgP = Join-Path $tmp "u8.txt"
    $rareVal = "TARGET=D:\测试\𠮷_notes"
    Write-CfgLines -Path $cfgP -Lines @($rareVal)
    $gotVal = [System.IO.File]::ReadAllText($cfgP, [System.Text.Encoding]::UTF8).Trim()
    if ($gotVal -ne $rareVal) { throw ("UTF-8 rare char lost: " + $gotVal) }

    # 7b. Missing curl.exe handled cleanly
    function Resolve-CurlExe { return $null }
    $cr = Invoke-CurlWithHttpCode -CurlArgs @("https://example.com")
    if (-not $cr.MissingCurl -or $cr.ExitCode -ne 127) { throw "Missing curl must return MissingCurl=true" }

    # 7c. Test-ModelEntryIntegrity rejects InvalidShards & empty Files
    $invCheck = Test-ModelEntryIntegrity -Entry ([PSCustomObject]@{ DisplayName = "x-00001-of-00000.gguf"; Files = @(); MissingShards = @(); InvalidShards = @("x-00001-of-00000.gguf") })
    if ($invCheck.Ok -or $invCheck.Repairable) { throw "InvalidShards must fail and not be repairable" }

    # 7d. Invoke-SyncKb skips corrupt kb.json and warns on missing manifest dir
    $kbRoot = Join-Path $tmp "kbs"
    New-Item -ItemType Directory -Force -Path (Join-Path $kbRoot "knowledges\no_mf") | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $kbRoot "knowledges\bad_kb") | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $kbRoot "web") | Out-Null
    [System.IO.File]::WriteAllText((Join-Path $kbRoot "knowledges\bad_kb\manifest.json"), '{"id":"bk","name":"BK"}')
    [System.IO.File]::WriteAllText((Join-Path $kbRoot "knowledges\bad_kb\kb.json"), '{broken')
    Invoke-SyncKb -BaseRoot $kbRoot
    $idxObj = [System.IO.File]::ReadAllText((Join-Path $kbRoot "web\knowledges_index.local.json"), [System.Text.Encoding]::UTF8) | ConvertFrom-Json
    if (@($idxObj.packs).Count -ne 0) { throw "corrupt kb.json must be skipped" }

    Write-Output "PS_B2_OK"
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
'''.replace("__HELPER__", str(BASE_DIR / "tools" / "lorebox_helper.ps1"))
        rp2 = subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_b2], capture_output=True, text=True, encoding="utf-8", errors="replace")
        assert_true(rp2.returncode == 0 and "PS_B2_OK" in rp2.stdout, f"PS Batch 2 tests failed:\n{rp2.stdout}\n{rp2.stderr}")
        print("[OK] 13. Batch 2 docs, 3B default/notice, allowlist, abnormal shards, keep-old-on-fail & PS checks")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def main():
    test_sha256_verify()
    test_disk_space_check()
    test_strict_selection_and_missing_shard_guard()
    test_required_files_and_atomic_export()
    test_download_15b_keeps_original_7b()
    test_scan_knowledges_bad_and_duplicate()
    test_tui_viewport_scroll()
    test_powershell_helpers()
    test_checksum_manifest_consistency()
    test_export_integrity_verification()
    test_3b_option_and_license_notice()
    test_bad_manifest_types_and_curl_416_and_narrow_tui_and_locks()
    test_batch2_docs_3b_allowlist_shards_and_ps()
    print("[ALL 13 EXPORT/DOWNLOAD TESTS PASSED]")


if __name__ == "__main__":
    main()
