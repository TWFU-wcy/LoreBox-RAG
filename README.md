# LoreBox RAG（知匣）

**纯离线、免安装的本地大模型知识库工作台。** 所有对话与检索都在你自己电脑上完成，不依赖云端 API。

> 本开源仓库只包含工作台代码与一份极小的**示例知识库**（`knowledges/sample/`），不含大模型与完整领域知识库。

## 使用声明

- 仅供个人日常学习、自学和复习使用；考核场景是否允许使用请以学校/老师要求为准。
- 回答由本地模型根据知识库原文生成，可能有误，命令和配置请以原文为准。
- 完整知识库内容请勿转卖或公开传播。

## 快速开始（3 步上手）

1. **下载本仓库**（或直接解压别人发你的便携包到**本地硬盘**）。
2. **双击 `LoreBox_启动.bat`**。
   - 缺运行组件？脚本会提示你是否通过**国内镜像自动下载并解压放好**。
   - 缺本地模型？脚本会自动检测你的**显卡/显存/内存**，推荐合适版本并通过**国内魔搭直连一键下载**（支持断点续传）。
   - 一切就绪后会自动打开浏览器，直接提问或切「只搜原文」即可。
3. **用完双击 `LoreBox_停止.bat`**（或直接关掉任务栏最小化的黑色模型窗口；只关浏览器标签页不会停止后台模型）。

## 常用工具（全部内置交互引导）

| 脚本 | 作用 | 是否需要 Python |
| :--- | :--- | :--- |
| **`LoreBox_启动.bat`** | 自动选卡、按显存配参、缺件自动下载并启动工作台 | 不需要 |
| **`LoreBox_停止.bat`** | 安全关闭后台模型服务，释放显存与内存 | 不需要 |
| **`LoreBox_导入知识库.bat`** | 拖放文件夹或双击导入 `.md/.txt/.docx/.pdf/.html`（缺依赖可一键自动安装） | 需要 Python 3 |
| **`LoreBox_打包带走.bat`** | 勾选模型与知识库生成 U 盘离线包（对方免 Python 解压即用） | 仅打包电脑需要 |

> 如果已有别人打包好的知识库文件夹，直接放进 `knowledges\` 目录再双击 `LoreBox_启动.bat` 即可自动识别，不需要 Python。

## 开发者资料

- 系统架构：[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- 演进路线：[docs/ROADMAP.md](./docs/ROADMAP.md)
- 导入依赖：[requirements.txt](./requirements.txt)
- 开源协议：[MIT License](./LICENSE) · [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)

```powershell
# 运行单元测试 / 校验本地知识库
node tests\test_lorebox_v2.js
python tools\inspect_pack.py
```
