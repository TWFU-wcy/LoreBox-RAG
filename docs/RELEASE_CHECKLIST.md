# 发版检查清单（纯源码 Release 模式）

本仓库 GitHub Release **不再上传任何二进制运行组件包**，只发布 GitHub 自动生成的源码包（`Source code (zip)` / `Source code (tar.gz)`）。用户解压后双击 `.01_LoreBox_启动.bat`，脚本会直接从 `llama.cpp`、`Xenova/bge-small-zh-v1.5`、`onnxruntime-web` 与 `Qwen2.5` 的官方上游渠道下载并校验 SHA-256。

每次发版前请按本清单核对：

## 1. 仓库洁净与隐私检查

- [ ] `knowledges/` 下仅包含示例库 `sample/`，无私有/完整领域知识库。
- [ ] `web/knowledges_index.json` 仅登记 `sample`，无本机知识库信息。
- [ ] 未暂存或提交 `web/knowledges/`、`web/knowledges_index.local.json`、`models/*.gguf`、`bin/`、`dist/`、`web/assets/*.onnx`、`web/assets/*.wasm` 或个人隐私文件。
- [ ] 核对文件编码与换行符：
  - `*.bat`：GBK（CP936）+ CRLF，中文无乱码。
  - `tools/lorebox_helper.ps1`：UTF-8 with BOM（`EF BB BF`）+ CRLF，中文无乱码。

## 2. 上游组件与文档同步（仅在主动升级上游时修改）

- [ ] 若升级了 `llama.cpp`、`onnxruntime-web` 或推荐模型版本，同步更新：
  - `tools/lorebox_helper.ps1` 顶部「官方上游组件配置区」（版本、官方链接与 SHA-256）。
  - `.01_LoreBox_启动.bat` 中 `helper.ps1` 缺失时的 `llama.cpp` 兜底提示链接（保持 GBK + CRLF）。
  - `docs/CHECKSUMS.md` 中的精确字节数、SHA-256 与来源。
  - `README.md`「运行组件与推荐模型（官方上游手动参考）」与「配置要求」中的下载体积。
  - `THIRD_PARTY_NOTICES.md` 中的版本号与官方链接。
- [ ] 若界面有明显改动，重拍并替换 `docs/ScreenShot_2026-12-29_235513_420.png`（建议优先使用示例知识库截图）。

## 3. 自动化与本地自检

- [ ] 运行 `node tests\test_lorebox_v2.js`（确认 `[ALL 41 LOREBOX TESTS PASSED]`）、`python tests\test_export_download.py` 与 `python tests\test_pack_chunking.py`。
- [ ] 运行 `python tools\inspect_pack.py`，确认示例知识库校验通过。
- [ ] 对空临时目录执行 `powershell -NoProfile -ExecutionPolicy Bypass -File tools\lorebox_helper.ps1 ensure-runtime -Root <临时目录> -DryRun`，确认 3 个官方上游地址与 SHA-256 输出正确。
- [ ] （升级上游后必测）在空临时目录真实走一遍 `ensure-runtime` 下载、校验与解压流程。

## 4. Release 发布方式

- [ ] 创建 Git Tag 并发布 Release，**不上传任何手动二进制附件**（仅保留 GitHub 自动生成的 `Source code (zip)` 和 `Source code (tar.gz)`）。
- [ ] 在 Release 说明里写清：本次改动内容、下载底部的 `Source code (zip)` 解压后双击 `.01_LoreBox_启动.bat` 即可由官方上游自动下载并校验运行组件与模型。

---

## 附：本次纯源码 Release 说明草稿（例如 `v0.4.1`）

```markdown
本版本切换为**纯源码 Release**：不再在本仓库附件中重复上传运行组件包。请直接下载本页底部的 **`Source code (zip)`**，完整解压到本地硬盘后双击 `.01_LoreBox_启动.bat`，脚本会自动从各组件官方上游下载并校验 SHA-256。

### 本次更新
- **直连官方上游下载运行组件**：移除从本仓库 Release 拉取运行组件包的逻辑，改为分别从 `ggml-org/llama.cpp`（`b13559`）、`Xenova/bge-small-zh-v1.5` 与 `onnxruntime-web`（`1.18.0`）官方渠道（优先国内镜像）直接下载并安装。
- **全链路 SHA-256 校验**：`tools/lorebox_helper.ps1` 新增共用校验函数，所有运行组件与推荐模型下载后均自动核对 SHA-256；校验失败时拒绝解压/使用、清理损坏文件（含 `.part` 续传临时文件）并给出官方手动下载地址。
- **文档与链接整理**：README 新增示例知识库工作台截图、配置要求与常见问题；全部链接改为真实有效的官方上游地址，移除失效说法；新增 `docs/CHECKSUMS.md` 与 `docs/RELEASE_CHECKLIST.md`。

### 官方上游组件校验值
见仓库内 `docs/CHECKSUMS.md`。
```
