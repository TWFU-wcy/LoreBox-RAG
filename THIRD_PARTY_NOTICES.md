# Third-Party Notices

LoreBox RAG（知匣）uses or recommends the following third-party open-source software and models. Each component remains subject to its own license terms.

| Component | Role in LoreBox RAG | License | Copyright / Author | Official Source |
| :--- | :--- | :--- | :--- | :--- |
| **llama.cpp** | Local LLM inference server (`llama-server.exe` & Vulkan/CPU backend DLLs; distributed separately via Releases, not committed to Git) | **MIT License** | Copyright (c) 2023-2026 The ggml authors | https://github.com/ggml-org/llama.cpp |
| **ONNX Runtime** | Browser-side WASM SIMD runtime for embedding inference (`ort.wasm.min.js`, `ort-wasm-simd.wasm`) | **MIT License** | Copyright (c) Microsoft Corporation | https://github.com/microsoft/onnxruntime |
| **BGE (`BAAI/bge-small-zh-v1.5`)** | 512-dim Chinese embedding model (int8 quantized ONNX via `Xenova/bge-small-zh-v1.5`; `bge_model_quantized.onnx` distributed separately, not committed to Git) | **MIT License** | Beijing Academy of Artificial Intelligence (BAAI) | https://huggingface.co/BAAI/bge-small-zh-v1.5 |
| **Qwen2.5-7B-Instruct / Qwen2.5-1.5B-Instruct** | Recommended commercially-permissible local LLMs (`.gguf` weights downloaded by the user, not included in this repository) | **Apache License 2.0** | Alibaba Cloud / Qwen Team | https://modelscope.cn/models/Qwen/Qwen2.5-7B-Instruct-GGUF · https://modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF (Mirror: Hugging Face) |

## Notes

- **llama.cpp** license text: https://github.com/ggml-org/llama.cpp/blob/master/LICENSE
- **ONNX Runtime** license text: https://github.com/microsoft/onnxruntime/blob/main/LICENSE
- **Qwen2.5** licensing note: Per the official Qwen2.5 release announcement (https://qwen.ai/blog?id=qwen2.5), all open-source Qwen2.5 models except the 3B and 72B variants are licensed under Apache 2.0. This repository recommends **Qwen2.5-7B-Instruct** and **Qwen2.5-1.5B-Instruct** (both Apache 2.0).
- Binary files (`bin/`, `*.onnx`, `*.wasm`, `*.gguf`, `*.bin`, except the tiny demo vector `knowledges/sample/embeddings.int8.bin`) are excluded from source control; users obtain them from the official upstream projects or release attachments.
