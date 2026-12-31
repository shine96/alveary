<p align="center">
  <img src="resources/brand/alveary-mark.svg" width="96" alt="Alveary 标志">
</p>

<h1 align="center">Alveary</h1>

<p align="center">
  <strong>Many minds, one hive.</strong><br>
  万智一巢，酿事成蜜。
</p>

Alveary 是一个桌面端多智能体工作台。你把一项工作交给一群 Bot，它们在你自己的电脑上分工、沟通、达成共识，关键决定由你批准。

> **目前发布的都是预览版。** 功能和数据格式还会变，请不要用在重要的工作上。项目管理和多 Bot 协作已经可用，由 Claude Code 驱动，但只用模拟模型测试过。

## 进度

已经可用：

- 新建 Bot 只需要选头像、填名字和简介，建好就能直接聊天，不需要先建项目
- 对话保存在本机，重新打开后可以接着聊，也可以清空
- Bot 独立于项目，有自己的简介（`SOUL.md`）、模型和工作文件夹，可以加入几个项目
- Waggle 留言，Comb 记忆库，Quorum 决策与批准
- 每段对话单独设置权限：只读、逐项审批、默认权限或完全访问
- Propolis 权限规则，以及可以导出 CSV 的审计记录
- 把一件事交给整个团队：编排模式由负责人拆分派活，蜂巢模式由 Bot 自己认领、互相通信
- 也可以单独和一个 Bot 对话。由 Claude Code 执行工作，敏感操作先问你
- 执行时显示思考过程，回答逐字出现，支持 Markdown
- 输入 `/` 可以添加文件、图片，使用 skill 或清空对话
- 每个 Bot 有自己的模型和思考程度，在对话里点顶部的名字就能修改；项目对话可以临时换模型
- 关闭窗口后在后台继续执行，Windows 从托盘图标打开
- 用 ⌘K 搜索 Bot、记忆、通信和决策
- 接入各大模型厂商：Anthropic、OpenAI、Gemini、Grok、DeepSeek、通义千问、Kimi、智谱、豆包、MiniMax、混元、千帆、小米 MiMo、阶跃星辰、硅基流动、OpenRouter，也可以添加自定义供应商
- 密钥加密保存在本机，Bot 读不到
- 检测本机安装的代理，可以一键安装并试用 Kimi Code、Qwen Code、CodeBuddy Code、Qoder CLI、DeepSeek Harness 和 Hermes
- 三套主题：暖白纸感、冷灰、深色

其他代理还在做，完整清单见 [docs/ROADMAP.md](docs/ROADMAP.md)。每个版本改了什么，见 [CHANGELOG.md](CHANGELOG.md)。

## 下载

在 [Releases](https://github.com/shine96/alveary/releases) 下载安装包，目前都是预览版：

| 电脑                     | 文件                           |
| ------------------------ | ------------------------------ |
| Mac（Apple 芯片）        | `Alveary-<版本>-mac-arm64.dmg` |
| Mac（Intel）             | `Alveary-<版本>-mac-x64.dmg`   |
| Windows 10 / 11（64 位） | `Alveary-<版本>-win-x64.exe`   |

安装包还没有代码签名，第一次打开会被系统拦下：

- **macOS**：先打开一次，再到“系统设置 → 隐私与安全性”点“仍要打开”。
- **Windows**：在 SmartScreen 提示里点“更多信息 → 仍要运行”。Bot 执行命令需要先安装 [Git for Windows](https://git-scm.com/downloads/win)。

从 0.0.0002 开始，应用会自动检查更新并在后台下载，可以在设置里关闭。从 0.0.0004 开始支持热更新：多数更新只下载几 MB，只改了界面时不用重启。0.0.0001 需要手动下载一次新版本。

## 从源码运行

需要 Node.js 22.12 或更高版本。目前只在 macOS 上运行过。

```bash
git clone git@github.com:shine96/alveary.git
cd alveary
npm install
npm run dev
```

要让 Bot 执行工作，准备以下任意一种：

- **模型厂商的密钥**：在“设置 → 模型”里选择厂商，填写密钥，读取并勾选要用的模型。
- **自定义供应商**：在同一页填写接口地址，支持 Claude 和 OpenAI 兼容格式，例如 [magpie](https://github.com/yetone/magpie)、Ollama 或公司内部的网关。
- **Claude Code 账号**：这台电脑上已经登录 Claude Code 的话，不用设置。

所有数据都保存在本机的应用数据目录里：项目和 Bot 在 `hives.json`，每个 Bot 的简介在 `bots/` 下各自的 `SOUL.md`，Bot 自己的工作文件夹在 `workspaces/`，对话在 `conversations/`，审计记录在 `audit.jsonl`，加密后的密钥在 `providers.json`。

## 项目里有什么

| 名称              | 作用                             |
| ----------------- | -------------------------------- |
| **Hive** 项目     | 一个项目，以及在其中工作的 Bot   |
| **Bee** Bot       | 一个工作角色，由你选择的代理驱动 |
| **Waggle** 通信   | Bot 之间的交接和结论             |
| **Comb** 记忆库   | 整个项目共享的事实、规则和文件   |
| **Quorum** 共识   | Bot 对决策的表态，重要的由你批准 |
| **Propolis** 治理 | 哪些事要先问你，以及操作记录     |
| **Honey** 产出    | 最终交付的文件                   |

## 支持的代理

四种接入方式使用同一套事件和确认流程。

| 代理                                            | 接入方式                                                 | 状态     |
| ----------------------------------------------- | -------------------------------------------------------- | -------- |
| Claude Code                                     | Claude Agent SDK                                         | 可以使用 |
| Codex                                           | `codex app-server`                                       | 计划中   |
| Pi                                              | RPC 模式                                                 | 计划中   |
| Kimi Code、Qwen Code、CodeBuddy Code、Qoder CLI | [Agent Client Protocol](https://agentclientprotocol.com) | 试用     |
| 其他代理                                        | [Agent Client Protocol](https://agentclientprotocol.com) | 计划中   |

“试用”指还没有用真实的模型账号测过。DeepSeek Harness 和 Hermes 已经用真实的程序配合模拟模型在 Mac 上测过，其他几家只用模拟的代理测过。使用前先装好对应的命令并登录：

| 代理           | 安装                                        | 登录                      | 模型                             |
| -------------- | ------------------------------------------- | ------------------------- | -------------------------------- |
| Kimi Code      | `npm install -g @moonshot-ai/kimi-code`     | `kimi login`              | 自己的账号，或在设置里添加的厂商 |
| Qwen Code      | `npm install -g @qwen-code/qwen-code`       | 运行 `qwen`，输入 `/auth` | 自己的账号，或在设置里添加的厂商 |
| CodeBuddy Code | `npm install -g @tencent-ai/codebuddy-code` | 运行 `codebuddy`          | 自己账号的默认模型               |
| Qoder CLI      | `npm install -g @qoder-ai/qodercli`         | `qodercli login`          | 自己账号的默认模型               |

这些代理是独立的程序，部分内置工具不会先来询问。Alveary 会把它们设成逐项询问的模式，命令由 Alveary 代为执行；发现没有先问就做了规则不允许的事，会立刻停下并记进审计，但那一步已经发生了。

## 参与开发

```bash
npm run check
```

这条命令会依次运行代码检查、类型检查和测试。目录结构、接入协议的注意事项和界面规范见 [AGENTS.md](AGENTS.md)。

技术栈：Electron、React、TypeScript、electron-vite、Vitest、Biome。
