# SHA-256 校验值清单

本文档记录知匣 LoreBox RAG 运行组件与推荐本地模型的官方上游 SHA-256 校验值，用于人工核对下载文件完整性，与 [`tools/lorebox_helper.ps1`](../tools/lorebox_helper.ps1) 顶部「官方上游组件配置区」保持一致。

## 1. 运行组件（由启动脚本直连官方上游下载）

| 组件 | 上游版本 / 文件名 | 大小（字节） | 安装位置 | SHA-256 | 来源 |
| :--- | :--- | ---: | :--- | :--- | :--- |
| **`llama.cpp` 推理引擎** | `b13559` / `llama-b13559-bin-win-vulkan-x64.zip` | `31118973` | 解压 `llama-server.exe` 与 `*.dll` 到 `bin\` | `4d21c498e36e6ae685ad5a42deffb3b1824957e4fce7b522069fa341ee137031` | `ggml-org/llama.cpp` 官方 Release API `digest` 与实下载 `Get-FileHash` 一致 |
| **中文语义检索模型** | `Xenova/bge-small-zh-v1.5` / `onnx/model_quantized.onnx` | `24010842` | 重命名为 `web\assets\bge_model_quantized.onnx` | `15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc` | ModelScope 官方 API 与 `hf-mirror.com` LFS OID、本机现有文件三方一致 |
| **ONNX Runtime WASM** | `onnxruntime-web@1.18.0` / `dist/ort-wasm-simd.wasm` | `10595041` | `web\assets\ort-wasm-simd.wasm` | `f533b5f21790563d7556c611c3835ac65848ee326da2689aac54ed7d9cc8c6a4` | `registry.npmmirror.com`、`unpkg.com` 与本机现有文件三方一致 |

### 1.1 `llama.cpp b13559` 解压后必需核心文件（`bin\`）

启动脚本与导出打包工具会对以下 10 个核心文件逐一核对精确字节数与 SHA-256；缺失任一 DLL、大小不符或哈希不一致均会提示修复或中止打包。

| 文件名 | 大小（字节） | 安装位置 | SHA-256 |
| :--- | ---: | :--- | :--- |
| `llama-server.exe` | `10240` | `bin\` | `c411a9dcb733c1445107df83e439315e6838181c46be0349aa94bc208fb3c9ef` |
| `llama-server-impl.dll` | `10654208` | `bin\` | `55ec123488d1fcaa5f40ef57ef7808530aee16d9bbbf8a53c14e1230b8d0dcaf` |
| `llama-common.dll` | `8945152` | `bin\` | `45843ec748331db051f25adbfe14e4d98cb1a08bce244b9f9c630dbedac42fe7` |
| `llama.dll` | `4700672` | `bin\` | `785f892304e4abe5d3afb09e92abe2a82df5c10e8b70c2607eceb20285a3ed7e` |
| `mtmd.dll` | `3515904` | `bin\` | `adc32ae765418e41e58e73e8e070afd22b713018cddb8e6a4e1270e390fd69b8` |
| `ggml.dll` | `78848` | `bin\` | `89c21eda5224ec31819cb83d5f48a5286d46270c0c1c27627274e3c7d487a3ec` |
| `ggml-base.dll` | `889856` | `bin\` | `dc4c05d2e2eb3525dfc12910642a4fb7b338bbaab05f418bb71bfd0dc39d8fef` |
| `ggml-vulkan.dll` | `8462336` | `bin\` | `27e41ee522890a3dc8e8799ded3c01068e3eef5d605a9ea02bd75f1acb78dcfa` |
| `ggml-cpu-x64.dll` | `1002496` | `bin\` | `6664e3fd55d496bb850b9b1e3de526eb4ccecaef492ac284ea57b4a8b583c629` |
| `libomp.dll` | `856064` | `bin\` | `1e4222f195d84e7355109d778e751dfe3c085e42c947f7fe3d7853181329dd40` |

## 2. 推荐本地模型（GGUF）

以下哈希值取自魔搭（ModelScope）官方仓库文件 API（`modelscope.cn/api/v1/models/Qwen/.../repo/files`），并与 `hf-mirror.com` 同名文件 LFS OID 交叉核对一致。

| 模型 | 文件名 | 大小（字节） | 安装位置 | 许可 | SHA-256 |
| :--- | :--- | ---: | :--- | :--- | :--- |
| `Qwen2.5-7B-Instruct (Q4_K_M)` 分卷 1/2 | `qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf` | `3993201344` | `models\` | Apache 2.0 | `dfce12e3862a5283ccfb88221b48480e58745165de856439950d0f22590580db` |
| `Qwen2.5-7B-Instruct (Q4_K_M)` 分卷 2/2 | `qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf` | `689872288` | `models\` | Apache 2.0 | `539cf93f78e887edea1c04e2d7d8cdaca9d01dae9c9025bcb8accbe29df3d72a` |
| `Qwen2.5-3B-Instruct (Q4_K_M)` 单文件 | `qwen2.5-3b-instruct-q4_k_m.gguf` | `2104932768` | `models\` | **Qwen Research License（非商用研究许可）** | `626b4a6678b86442240e33df819e00132d3ba7dddfe1cdc4fbb18e0a9615c62d` |
| `Qwen2.5-1.5B-Instruct (Q4_K_M)` 单文件 | `qwen2.5-1.5b-instruct-q4_k_m.gguf` | `1117320736` | `models\` | Apache 2.0 | `6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e` |

## 3. 手动核对方法（Windows PowerShell）

在 PowerShell 中执行以下命令（将路径替换为你的实际文件路径）：

```powershell
Get-FileHash -Algorithm SHA256 "C:\下载目录\llama-b13559-bin-win-vulkan-x64.zip"
Get-FileHash -Algorithm SHA256 "bin\llama-server-impl.dll"
Get-FileHash -Algorithm SHA256 "web\assets\bge_model_quantized.onnx"
Get-FileHash -Algorithm SHA256 "web\assets\ort-wasm-simd.wasm"
Get-FileHash -Algorithm SHA256 "models\qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf"
Get-FileHash -Algorithm SHA256 "models\qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf"
Get-FileHash -Algorithm SHA256 "models\qwen2.5-3b-instruct-q4_k_m.gguf"
Get-FileHash -Algorithm SHA256 "models\qwen2.5-1.5b-instruct-q4_k_m.gguf"
```

输出结果（不区分大小写）与上表一致即说明文件未被篡改或损坏。`.01_LoreBox_启动.bat` 启动时和 `.04_LoreBox_打包带走.bat` 导出前均内置相同的大小与 SHA-256 校验；不一致会提示重新下载补齐或明确报错中止，不会带着坏文件放行。
