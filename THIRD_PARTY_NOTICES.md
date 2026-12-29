# Third-Party Notices

LoreBox RAG（知匣）uses or downloads the following third-party open-source software and models directly from their official upstream sources. Each component remains subject to its own license terms.

| Component | Role in LoreBox RAG | License | Copyright / Author | Official Source |
| :--- | :--- | :--- | :--- | :--- |
| **llama.cpp** | Local LLM inference server (`llama-server.exe` & Vulkan/CPU backend DLLs; pinned `b13559`, downloaded directly from official `llama.cpp` Releases by the launcher and verified via SHA-256) | **MIT License** | Copyright (c) 2023-2026 The ggml authors | https://github.com/ggml-org/llama.cpp · https://github.com/ggml-org/llama.cpp/releases/tag/b13559 |
| **ONNX Runtime** | Browser-side WASM SIMD runtime for embedding inference (`ort.wasm.min.js` v1.18.0 in repo; `ort-wasm-simd.wasm` v1.18.0 downloaded from `onnxruntime-web` npm release/mirror and verified via SHA-256) | **MIT License** | Copyright (c) Microsoft Corporation | https://github.com/microsoft/onnxruntime · https://github.com/microsoft/onnxruntime/releases/tag/v1.18.0 |
| **BGE (`BAAI/bge-small-zh-v1.5`)** | 512-dim Chinese embedding model (int8 quantized ONNX via `Xenova/bge-small-zh-v1.5`; `bge_model_quantized.onnx` downloaded directly from ModelScope / Hugging Face and verified via SHA-256) | **MIT License** | Beijing Academy of Artificial Intelligence (BAAI) | https://huggingface.co/BAAI/bge-small-zh-v1.5 · https://modelscope.cn/models/Xenova/bge-small-zh-v1.5/files |
| **Qwen2.5-7B-Instruct / Qwen2.5-1.5B-Instruct** | Recommended commercially-permissible local LLMs (`.gguf` weights downloaded directly by the launcher/user and verified via SHA-256) | **Apache License 2.0** | Alibaba Cloud / Qwen Team | https://modelscope.cn/models/Qwen/Qwen2.5-7B-Instruct-GGUF/files · https://modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/files |
| **Qwen2.5-3B-Instruct** | Optional balanced-tier local LLM for 8 GB RAM / integrated GPU systems (`.gguf` weight downloaded directly by the user/launcher and verified via SHA-256) | **Qwen Research License Agreement (Non-Commercial)** | Alibaba Cloud / Qwen Team | https://modelscope.cn/models/Qwen/Qwen2.5-3B-Instruct-GGUF/files |

## Notes

- **llama.cpp** license text: https://github.com/ggml-org/llama.cpp/blob/master/LICENSE
- **ONNX Runtime** license text: https://github.com/microsoft/onnxruntime/blob/main/LICENSE
- **Qwen2.5** licensing note: Per the official Qwen2.5 release announcement (https://qwen.ai/blog?id=qwen2.5), all open-source Qwen2.5 models except the 3B and 72B variants are licensed under Apache 2.0. **Qwen2.5-7B-Instruct** and **Qwen2.5-1.5B-Instruct** are Apache 2.0; **Qwen2.5-3B-Instruct** is licensed under the **Qwen Research License Agreement (non-commercial research/evaluation use only)** — users download and use it directly from official upstream sources for non-commercial purposes.
- Binary files (`bin/`, `*.onnx`, `*.wasm`, `*.gguf`, `*.bin`, except the tiny demo vector `knowledges/sample/embeddings.int8.bin`) are excluded from source control and from this repository's Releases. Users obtain them directly from the official upstream projects (or via `.01_LoreBox_启动.bat` with SHA-256 verification).
