# SHA-256 校验值清单

本文档记录知匣 LoreBox RAG 运行组件与推荐本地模型的官方上游 SHA-256 校验值，用于人工核对下载文件完整性，与 [`tools/lorebox_helper.ps1`](../tools/lorebox_helper.ps1) 顶部「官方上游组件配置区」保持一致。

## 1. 运行组件（由启动脚本直连官方上游下载）

| 组件 | 上游版本 / 文件名 | 大小（字节） | 安装位置 | SHA-256 | 来源 |
| :--- | :--- | ---: | :--- | :--- | :--- |
| **`llama.cpp` 推理引擎** | `b13559` / `llama-b13559-bin-win-vulkan-x64.zip` | `31118973` | 解压 `llama-server.exe` 与 `*.dll` 到 `bin\` | `4d21c498e36e6ae685ad5a42deffb3b1824957e4fce7b522069fa341ee137031` | `ggml-org/llama.cpp` 官方 Release API `digest` 与实下载 `Get-FileHash` 一致 |
| **中文语义检索模型** | `Xenova/bge-small-zh-v1.5` / `onnx/model_quantized.onnx` | `24010842` | 重命名为 `web\assets\bge_model_quantized.onnx` | `15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc` | ModelScope 官方 API 与 `hf-mirror.com` LFS OID、本机现有文件三方一致 |
| **ONNX Runtime WASM** | `onnxruntime-web@1.18.0` / `dist/ort-wasm-simd.wasm` | `10595041` | `web\assets\ort-wasm-simd.wasm` | `f533b5f21790563d7556c611c3835ac65848ee326da2689aac54ed7d9cc8c6a4` | `registry.npmmirror.com`、`unpkg.com` 与本机现有文件三方一致 |

## 2. 推荐本地模型（GGUF）

以下哈希值取自魔搭（ModelScope）官方仓库文件 API（`modelscope.cn/api/v1/models/Qwen/.../repo/files`），并与 `hf-mirror.com` 同名文件 LFS OID 交叉核对一致。

| 模型 | 文件名 | 大小（字节） | 安装位置 | SHA-256 |
| :--- | :--- | ---: | :--- | :--- |
| `Qwen2.5-7B-Instruct (Q4_K_M)` 分卷 1/2 | `qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf` | `3993201344` | `models\` | `dfce12e3862a5283ccfb88221b48480e58745165de856439950d0f22590580db` |
| `Qwen2.5-7B-Instruct (Q4_K_M)` 分卷 2/2 | `qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf` | `689872288` | `models\` | `539cf93f78e887edea1c04e2d7d8cdaca9d01dae9c9025bcb8accbe29df3d72a` |
| `Qwen2.5-1.5B-Instruct (Q4_K_M)` 单文件 | `qwen2.5-1.5b-instruct-q4_k_m.gguf` | `1117320736` | `models\` | `6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e` |

## 3. 手动核对方法（Windows PowerShell）

在 PowerShell 中执行以下命令（将路径替换为你的实际文件路径）：

```powershell
Get-FileHash -Algorithm SHA256 "C:\下载目录\llama-b13559-bin-win-vulkan-x64.zip"
Get-FileHash -Algorithm SHA256 "web\assets\bge_model_quantized.onnx"
Get-FileHash -Algorithm SHA256 "web\assets\ort-wasm-simd.wasm"
Get-FileHash -Algorithm SHA256 "models\qwen2.5-1.5b-instruct-q4_k_m.gguf"
```

输出结果（不区分大小写）与上表一致即说明文件未被篡改或损坏。`LoreBox_启动.bat` 自动下载上述运行组件和模型时，已内置相同的 SHA-256 自动校验；不一致会拒绝使用并删除异常文件（含 `.part` 续传临时文件）。
