# LoreBox RAG（知匣）

> **纯离线、免安装的本地大模型知识库工作台（仅支持 Windows 10 / 11 64 位）**

作者：[@TWFU-wcy](https://github.com/TWFU-wcy) · 协议：[MIT License](./LICENSE) · 最新版本：[GitHub Releases](https://github.com/TWFU-wcy/LoreBox-RAG/releases/latest)

所有对话与检索都在你自己的电脑上完成，不依赖云端 API，不需要搭建数据库。  
本开源仓库仅包含工作台代码、工具链与一份极小的**示例知识库**（`knowledges/sample/`），不含大模型与完整领域知识库。

## 使用声明

- 仅供个人日常学习、自学和复习使用；考核场景是否允许使用请以学校/老师要求为准。
- 回答由本地模型根据知识库原文生成，可能有误，命令和配置请以原文为准。
- 完整知识库内容请勿转卖或公开传播。

## 核心特性

- **开箱即引导，国内镜像直连下载**：首次双击 `LoreBox_启动.bat`，缺少运行组件或模型时会主动询问是否通过国内镜像自动下载并放好（支持断点续传），无需手动翻找链接。
- **硬件自适应与防截断**：自动检测显卡（优先独显）、显存与内存，智能推荐合适模型并估算 GPU 卸载层数与上下文长度；前端自动读取服务端 `/props` 实际上下文并按空间裁剪证据，开启 `cache_prompt` 降低首字延迟。
- **离线语义混合检索 + 可溯源**：浏览器端 Web Worker 运行 `bge-small-zh` 量化向量，结合词法与 RRF 融合排序；回答先亮原文、支持点击角标定位，离线或模型繁忙时可随时切换「**只搜原文**」。
- **知识库热切换 & 跨设备便携**：支持多知识库顶栏秒切换（无须重启服务）；放现成知识库进 `knowledges\` 即可免 Python 自动识别；「离线便携包」支持同时打包标准版与轻量版模型，启动时自动按目标电脑配置推荐。

## 快速开始（3 步上手）

1. **下载压缩包并解压到本地硬盘**（不要在压缩软件内直接双击；根目录另有 `使用前请看.txt` 可随时用记事本打开）。
2. **双击 `LoreBox_启动.bat`**，按终端提示完成首次准备（已备齐组件和模型会直接秒启），就绪后浏览器自动打开工作台。
3. **用完双击 `LoreBox_停止.bat`**，或直接关掉任务栏最小化的黑色模型窗口（只关浏览器标签页不会停止后台模型）。

## 常用脚本一览

| 脚本 | 作用 | 是否需要 Python |
| :--- | :--- | :--- |
| **`LoreBox_启动.bat`** | 同步知识库、缺件国内镜像自动下载、挑显卡配参并启动工作台 | 不需要 |
| **`LoreBox_停止.bat`** | 安全关闭后台模型服务，释放显存与内存 | 不需要 |
| **`LoreBox_导入知识库.bat`** | 拖放文件夹或双击导入 `.md/.txt/.docx/.pdf/.html`（缺依赖可一键自动安装） | 需要 Python 3 |
| **`LoreBox_打包带走.bat`** | 勾选模型与知识库生成离线便携包（对方免 Python 解压即用） | 仅打包电脑需要 |

## 运行组件与推荐模型（手动参考）

正常情况下直接跟着 `LoreBox_启动.bat` 提示操作即可自动下载；如需手动获取：

- **运行组件包**（约 42 MB，解压覆盖到仓库根目录）：[Releases（Latest）](https://github.com/TWFU-wcy/LoreBox-RAG/releases/latest)（含 `bin/` 与 `web/assets/` 下的 `.onnx`、`.wasm`）。
- **推荐本地模型**（均为 Apache 2.0 协议，放入 `models/` 目录）：
  - **`Qwen2.5-7B-Instruct (Q4_K_M)`**：约 4.4 GB（2 个分卷都要下载），适合 8 GB 显存 / 16 GB 内存及以上电脑。[魔搭下载](https://modelscope.cn/models/Qwen/Qwen2.5-7B-Instruct-GGUF/files)
  - **`Qwen2.5-1.5B-Instruct (Q4_K_M)`**：约 1.0 GB（单文件），适合核显 / 轻薄本 / 低配置电脑。[魔搭下载](https://modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/files)

## 项目结构

```text
LoreBox-RAG/
├── LoreBox_启动.bat              # 一键启动（含缺件引导、自动选卡与参数估算）
├── LoreBox_停止.bat              # 安全关闭后台模型服务
├── LoreBox_导入知识库.bat         # 拖放/弹窗导入文档生成知识库
├── LoreBox_打包带走.bat           # 交互式打包离线便携包
├── 使用前请看.txt                 # 简洁使用声明与三步上手（随便携包带走）
├── requirements.txt              # 导入知识库工具链 Python 依赖
├── bin/                          # [不入库] llama-server.exe 与 Vulkan/CPU DLL
├── models/                       # [不入库] 本地 .gguf 模型（自动发现与推荐）
├── knowledges/
│   └── sample/                   # 开源附带的示例知识库（2 模块 / 10 条）
├── web/                          # 离线前端工作台（HTML/CSS/JS + 语义检索 Worker）
│   └── knowledges_index.json     # 随仓默认索引（本机运行时生成 .local.json 已忽略）
├── tools/
│   ├── lorebox_helper.ps1        # 终端交互美化、硬件检测与镜像下载助手（内部调用）
│   ├── lorebox_pack.py           # 知识库切片与离线 BGE 向量构建 CLI
│   ├── lorebox_export.py         # 离线便携包打包 CLI
│   └── inspect_pack.py           # 知识库完整性与向量一致性校验
├── tests/
│   └── test_lorebox_v2.js        # 核心引擎与渲染单元测试
├── LICENSE                       # MIT License
└── THIRD_PARTY_NOTICES.md        # 第三方组件与模型许可说明
```

## 开源许可与开发者自检

- 开源协议：[MIT License](./LICENSE) · 第三方声明：[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) · 导入依赖：[requirements.txt](./requirements.txt)
- 仅开发者自检用（普通用户忽略）：`node tests\test_lorebox_v2.js`、`python tools\inspect_pack.py`
