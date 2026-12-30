<p align="center">
  <img src="resources/brand/alveary-mark.svg" width="96" alt="Alveary 标志">
</p>

<h1 align="center">Alveary</h1>

<p align="center">
  <strong>Many minds, one hive.</strong><br>
  万智一巢，酿事成蜜。
</p>

Alveary 是一个桌面端多智能体工作台。你把一项工作交给一群 Bot，它们在你自己的电脑上分工、沟通、达成共识，关键决定由你批准。

> **项目处于早期阶段。** 目前只有应用框架和部分界面，还不能让 Bot 真正执行工作。

## 进度

已经可用：

- 应用外壳和三套主题：暖白纸感、冷灰、深色
- 蜂巢工作台界面，附一份示例数据
- 检测本机安装的 Claude Code、Codex、Pi、Gemini CLI 和 OpenCode
- 检测 magpie，列出它的路由组和模型

接下来：

1. 用 Claude Agent SDK 驱动 Claude Code，完成对话、查看改动和确认命令
2. 接入 Codex（app-server）、Pi（RPC）和其他代理（ACP）
3. 多个 Bot 协作：通信、共识、记忆、权限与审计
4. Bot 使用本机浏览器和桌面

## 开始使用

需要 Node.js 22.12 或更高版本。目前只在 macOS 上运行过。

```bash
git clone git@github.com:shine96/alveary.git
cd alveary
npm install
npm run dev
```

如果装有 [magpie](https://github.com/yetone/magpie)，先启动它，Alveary 会自动连接 `127.0.0.1:3425`。没有 magpie 也能使用 Alveary。

## 蜂巢里有什么

| 名称              | 作用                             |
| ----------------- | -------------------------------- |
| **Hive** 蜂巢     | 一个项目，以及在其中工作的 Bot   |
| **Bee** Bot       | 一个工作角色，由你选择的代理驱动 |
| **Waggle** 通信   | Bot 之间的交接和结论             |
| **Comb** 记忆库   | 整个蜂巢共享的事实、规则和文件   |
| **Quorum** 共识   | Bot 对决策的表态，重要的由你批准 |
| **Propolis** 治理 | 哪些事要先问你，以及操作记录     |
| **Honey** 产出    | 最终交付的文件                   |

## 支持的代理

计划通过四种方式接入，上层使用同一套事件和确认流程。

| 代理        | 接入方式                                                 |
| ----------- | -------------------------------------------------------- |
| Claude Code | Claude Agent SDK                                         |
| Codex       | `codex app-server`                                       |
| Pi          | RPC 模式                                                 |
| 其他代理    | [Agent Client Protocol](https://agentclientprotocol.com) |

## 参与开发

```bash
npm run check
```

这条命令会依次运行代码检查、类型检查和测试。目录结构、接入协议的注意事项和界面规范见 [AGENTS.md](AGENTS.md)。

技术栈：Electron、React、TypeScript、electron-vite、Vitest、Biome。
