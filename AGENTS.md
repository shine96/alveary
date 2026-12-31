# Alveary 开发约定

写给在这个仓库里工作的编码代理和开发者。产品介绍和安装方法见 `README.md`。

## 产品是什么

Alveary 是 Electron 桌面应用：多个 Bot 在**用户自己的电脑上**分工完成一项工作，用户负责批准关键决定。

- **Bot 独立于项目**：单独新建，可以加入几个项目。Bee 指加入了某个项目的 Bot。
- **Bot（Bee）是工作角色**，例如“合规审查”，不是聊天软件机器人。Bot 由某个代理驱动，但不等于那个代理。
- 蜂巢术语固定，代码和界面都用这一套：

| 术语     | 含义                             |
| -------- | -------------------------------- |
| Hive     | 一个项目及其 Bot，界面上叫“项目” |
| Bee      | 项目里的一个 Bot                 |
| Waggle   | Bot 之间的通信                   |
| Comb     | 共享记忆库                       |
| Quorum   | 决策共识                         |
| Propolis | 权限与审计                       |
| Honey    | 产出                             |

## 命令

| 命令                    | 用途                                     |
| ----------------------- | ---------------------------------------- |
| `npm run dev`           | 启动应用，界面热更新                     |
| `npm run check`         | 代码检查、类型检查和测试，提交前必须通过 |
| `npm run format`        | 自动修正格式                             |
| `npx vitest run <文件>` | 只跑一个测试文件                         |
| `npm run build`         | 构建到 `out/`                            |

## 目录

- `src/main/`：主进程。`hives/` 放蜂巢数据和审计，`sessions/` 放会话和权限判断，`agents/` 放代理驱动，`providers/` 放模型供应商和本地转发，`updates/` 放自动更新。
- `src/preload/`：把 `window.alveary` 暴露给界面，不写业务逻辑。
- `src/renderer/src/`：React 界面，按 `features/<功能>/` 组织。
- `src/shared/`：两侧共用的类型和纯函数，不能引用 Electron、Node 或 DOM。
- `resources/brand/`：品牌资源。

新增一个 IPC 能力要改四处：`src/shared/ipc.ts`、`src/main/ipc.ts`、`src/preload/index.ts`，以及界面里的调用。

## 蜂巢数据

- 数据模型和全部改动定义在 `src/shared/hive.ts`，用 zod 校验。界面只能 `import type` 这个文件，否则 zod 会被打进界面。
- 改动只有一条路：界面 `dispatch(action)`，主进程校验后交给 `src/main/hives/reducer.ts`。reducer 是纯函数，每项改动都要返回一句审计说明。
- 新增改动要加：`hiveAction` 里的 schema、reducer 分支、`store.test.ts` 里的测试。
- 修改持久化结构时要兼容旧的 `hives.json`。读不懂的文件会改名保留，不会被覆盖。
- Bot 列表是 `hives.json` 的 `bots`，项目里的 `bees` 带一份相同的资料，外加这个项目里的状态。改资料要两边一起改，用 `updateMember`。旧文件没有 `bots`，读取时从项目里收集。
- Bot 的角色定义（界面上叫“简介”）存在应用数据目录的 `bots/<Bot id>/SOUL.md`，由 `src/main/hives/soul-store.ts` 读写。以文件为准，`hives.json` 里的 `instructions` 只是最近一次读到的内容。不要挪进项目文件夹，否则 Bot 能改写自己的角色。
- 不加入项目也能和 Bot 对话。`HiveStore.find(<Bot id>)` 返回一个只有它自己、用默认规则的 `Hive`，会话、权限和审计都沿用项目的那一套，只在内存里，不写进 `hives.json`。文件夹是应用数据目录的 `workspaces/<Bot id>/`。
- 权限档位的安全底线在 `src/shared/rules.ts`，主进程会再校验一次。
- 每段对话的权限（只读、逐项审批、默认、完全访问）在 `src/shared/access.ts`，存在项目或 Bot 的 `access`，用 `accessOf` 读取，每次用工具前都重新读。“完全访问”只把“先问我”变成“直接做”：不放开“禁止”、对外发送、花钱、密码、认不出的工具和应用自己的数据目录。
- 项目文件夹只接受用户在系统对话框里选过的路径。

## 多个 Bot 协作

- 界面上“蜂巢”只指蜂巢模式。数据和代码里的 `Hive` 是项目，界面一律写“项目”。
- 编排模式和蜂巢模式的逻辑在 `src/main/sessions/team.ts`，不依赖具体代理。Bot 之间只通过 `TeamTool` 协作（`assign`、`claim`、`board`、`tell`），由各驱动翻译成代理能调用的工具。
- 对话按项目和 `threadId` 区分：`threadId` 是项目 id 时是团队对话，是 Bot id 时是在这个项目里单独对话。`hiveId` 和 `threadId` 都是 Bot id 时是不在项目里、直接和它对话。一个 Bot 同一时间只在一个对话里执行。
- 对话由 `src/main/sessions/conversations.ts` 存在应用数据目录的 `conversations/`，每段一个文件，退出前同步写完。只有项目或 Bot 被删除、或用户清空时才删文件。改 `SessionItem` 时要同时改里面的 schema，并兼容旧文件。
- 代理找不到 `resume` 指的会话时，驱动抛出 `SessionLost`，会话层重新开始并带上最近的对话。
- 每轮都重新生成 Bot 的说明，所以 Claude Code 驱动用 `snapshot: false`。去掉它，中途改职责、记忆或模式就不起作用。
- skill 由 `src/main/sessions/skills.ts` 读取并放进提示词，不启用代理自己的 skill 机制。

## 接入代理

| 代理        | 接入方式                  | 注意                                                                             |
| ----------- | ------------------------- | -------------------------------------------------------------------------------- |
| Claude Code | Claude Agent SDK          |                                                                                  |
| Codex       | `codex app-server`，stdio | 消息是省略 `jsonrpc` 字段的 JSON-RPC。类型用 `codex app-server generate-ts` 生成 |
| Pi          | `pi --mode rpc`，stdio    | 等到 `agent_settled` 才算本轮结束                                                |
| 其他代理    | ACP                       | 确认请求走 `session/request_permission`                                          |

- 代理用任何工具前都要先调用 `check`，结果是 `ask` 时再调用 `ask` 等用户决定，只读操作也不例外。判断逻辑只写在 `src/main/sessions/policy.ts`。
- 用户附在消息里的文件只能来自系统对话框。Bot 在这一轮读取它们不用再问，修改仍要问，密码文件仍按“密码”规则。
- 命令文本的识别只能让结果更严，不能用来放行。
- 不加载用户或项目里的代理设置（Claude Code 用 `settingSources: []`），其中的放行规则和 hooks 会绕过蜂巢规则。
- 驱动写好并真实运行过之后，才把 `RUNTIMES` 里的 `ready` 改成 `true`。没有用真实的模型账号测过的设 `preview: true`，在 Bot 详情里显示“试用”。设置里不显示：检测到的写“已接入”，没检测到的只放“安装”按钮。
- ACP 驱动在 `src/main/agents/acp/`，各代理的启动参数在 `launch.ts`。测试用的模拟代理是 `fake-agent.fixture.mjs`。
- ACP 代理用自己的账号登录，会读到自己的设置，所以有三层限制，都不能去掉：强制 `default` 模式，切不过去就不执行；文件和终端操作由我们代为执行，执行前重新判断；没有先问就做完的操作用 `report` 检查，规则不允许就停下。
- 对 ACP 代理只选“允许一次”，不选长期放行。
- DeepSeek Harness 和 Hermes 默认放行很多工具，所以由 `gate.ts` 在它们里面装一个插件，每次用工具前都来问，问不到就不执行。插件没报到之前不能发出用户的消息。插件源码是 `gate.ts` 里的字符串，启动时写进应用数据目录；`driver.test.ts` 会真实运行它们，其中 Hermes 的要用 `python3`。
- Hermes 用应用单独给的 `HERMES_HOME`，用不到用户自己的登录，所以必须指定模型（`needsModel`）。
- `hermes acp` 只是界面，工具在同一个数据目录的 `hermes gateway` 里执行，默认会一直留在后台，沿用第一轮的地址和令牌。所以由驱动每轮启动它、结束时停下，每个 Bot 用单独的目录，并且只认它的报到。
- Hermes 按数据目录找自己的依赖，换了目录就启动不了。`hermesPython` 先问出装好依赖的 Python，再直接用它启动，`HERMES_INSTALL_STATE_DIR` 保证不会改动用户的安装。
- Hermes 不自带 Messages 格式要用的包，所以走本机转发的 `/v1/chat/completions`，由 `chat-inbound.ts` 换成 Messages 格式。
- Hermes 把协作工具固定在会话里。服务器名每轮要相同，工具变了就抛出 `SessionLost` 新开会话。
- 每种接入方式实现 `src/main/agents/driver.ts` 里的 `AgentDriver`，把各自的协议翻译成 `AgentEvent`。界面和治理层不能出现某个代理专有的字段。
- 思考内容用 `thinking` 和 `thinking-end` 事件传给会话层，由它合成一段。Claude Code 要设 `display: 'summarized'` 才会返回思考内容。
- 回答边写边用 `writing` 事件传，`text` 是到目前为止的全部内容，不是增量，因为重试时会从头再写。写完必须再发一个 `text`。界面逐字补上，见 `Answer.tsx`。
- 解析 stdio 用 `JsonlDecoder`，不要用 `node:readline`，它会在 U+2028 和 U+2029 处误断行。
- 启动子进程用参数数组，不拼接 shell 字符串。
- 从访达启动时拿不到 shell 的 PATH，找命令要用 `searchPath()`，找代理用 `locate()`。`shell-path.ts` 会读取终端里的 PATH，Windows 上读注册表。
- 桌面版自带的代理也要能检测到，写在 `detect.ts` 的 `DESKTOP`。DeepSeek Harness 0.2 和 0.4 的模型写法不同，由 `dshHasProvider` 判断。
- 一键安装在 `install.ts`，命令全部来自 `RUNTIMES`，界面只能传代理的 id。没有终端，安装程序不能停下来提问，也不要求管理员密码。

## 模型供应商

- 厂商列表在 `src/shared/providers.ts`，地址以厂商官方文档为准，不要凭记忆写。[magpie](https://github.com/yetone/magpie) 只是自定义供应商的一种，没有它时其他功能照常可用。
- 模型引用写成 `供应商 id:模型 ID`。不带供应商的是 Claude Code 自己的登录账号；旧数据里的 `厂商/模型` 归 magpie，由 `parseModelRef` 兼容。
- 密钥用 `safeStorage` 加密后存在应用数据目录的 `providers.json`，只能写入，不能通过 IPC 读回。改了接口地址要重新填密钥。
- 代理不直接连厂商。`src/main/providers/gateway.ts` 在本机转发，代理只拿到一次性令牌，这样 Bot 的命令读不到真实密钥。不要把密钥放进代理的环境变量。
- 接口格式有三种：`anthropic` 原样转发，`chat` 和 `responses` 由 `convert.ts` 转换。OpenAI 的新模型只有 `responses` 支持边思考边用工具。Gemini 要求带回 `thought_signature`。
- `chat` 接口的 `reasoning_content` 转成带 `alveary:` 签名的思考块，由 Claude Code 存进会话再带回来。DeepSeek、Kimi 和 GLM 用工具时缺了它会报错。这种思考块不能发给 `anthropic` 接口，签名不对。
- 本机地址用 `node:http` 请求，因为 magpie 会拒绝带浏览器特征头的请求；外网用 Electron 的 `net.fetch`，它走系统代理。

## 安全底线

- 保持 `contextIsolation`、`sandbox` 开启，`nodeIntegration` 关闭。
- IPC 的输入一律当作不可信数据，在主进程校验后再用。不要暴露通用的“执行命令”或“读任意文件”接口。
- 花钱、改对外价格、对外发送内容，必须由用户批准，不能提供“直接做”选项。Bot 不能读取密码和钥匙串。
- Bot 自己不能放宽权限。只有用户能在对话里选“完全访问”，并且要先确认。
- 密钥不写进设置文件、日志或仓库，也不能出现在报错里。

## 界面

- 不显示竖向滚动条，规则在 `app.css` 开头，不要给单个区域再加样式。
- 没有底部状态栏，版本号只放在设置里。Windows 的窗口按钮画在顶栏里，颜色在 `src/main/window.ts`，要和 `tokens.css` 一致。
- 点关闭只收起窗口，Bot 继续执行，见 `src/main/background.ts`。Windows 用托盘图标重新打开或退出，Mac 用程序坞。
- 左侧只有“项目”和“Bot”两块，底部是设置。新建 Bot 只填头像、名字和简介，建好后直接进入对话。点 Bot 打开它的对话，点顶部的名字在右侧展开详情，对话保持不动。设置是弹窗，左侧选分组，右侧单独滚动，内容用 `SettingsGroup`。弹窗里不再叠弹窗，编辑供应商直接换掉右侧内容。项目的其他页面放在右侧顶部的标签里，不要再往左侧加。
- 三套主题：`paper` 暖白纸感（默认）、`cool` 冷灰、`dark` 深色。色值只写在 `src/renderer/src/styles/tokens.css`，新界面要在三套主题下都看过。
- 颜色有固定含义：蜂蜜金是执行中，陶土色（冷灰主题里是蓝色）是等用户处理，蜡色是空闲。不要只靠颜色表达状态，必须配文字。
- 品牌色：Honey `#D99A2B`、Honey Deep `#B9771A`、Honey Soft `#F3DDB0`、Wax `#EFE4CF`、Ink `#2B2118`、Paper `#F7F1E6`。
- 标志最小 24px，应用图标最小 16px。字标用 Fraunces 500，字距 0.02em。
- 界面文案用中文，蜂巢术语保留英文。按钮写清楚会发生什么，不用 emoji。
- 输入框只放必要的按钮：Bot 对话有权限和“发送”，模型和思考程度在 Bot 详情里设置；项目对话多一个模型选择。添加文件、图片、使用 skill、清空对话都在 `/` 菜单里，新操作也加在那里，识别规则在 `slash.ts`。
- Bot 的回答用 `components/Markdown.tsx` 显示：不用 innerHTML，HTML 显示成文字，不加载图片（地址由模型给出，会泄露内容），链接只认 http 和 https，用系统浏览器打开。
- 没实现的功能不要做成能点的样子。不内置示例数据。

## 版本与发布

- 版本号写在 `package.json` 的 `releaseVersion`，从 `0.0.0001` 开始。每次发布只把末尾加 1，除非维护者明确指定版本号。
- `version` 是安装包工具需要的 semver 写法，由脚本换算，不要手改。
- 发布步骤：`npm run version:next`（或 `npm run version:next -- 1.2.0` 指定版本），写更新日志，提交，打标签 `v<releaseVersion>`，推送标签。GitHub Actions 会构建三个安装包并创建 Release。
- 每个版本都要在 `CHANGELOG.md` 写好说明，和代码一起提交。写给用户看：改了什么、对他有什么影响，不写内部实现。没写时 `npm run check` 和发布流程都会失败。这一节会成为 Release 的说明。
- 目前发布的都是预览版：Release 标题、README 和设置里的版本号旁都标明“预览版”，维护者说转正式版时再一起去掉。不要用 GitHub 的 Pre-release，它不算最新版，已安装的应用会收不到更新。
- 已经发布的版本号不能重复使用。
- 应用靠 Release 里的 `SHA256SUMS.txt` 发现新版本，并按 `Alveary-<版本>-<平台>-<架构>` 找安装包。改这些名字会让旧版本再也收不到更新。
- 更新有两种。外壳没变时走热更新：只下载 `Alveary-<版本>-app-<外壳指纹>.bin`，里面是 `out/`。外壳变了才下载完整安装包。外壳指的是 Electron、Claude Agent SDK、图标、打包配置和 `src/main/bootstrap.ts`、`src/main/updates/code-store.ts`，指纹在 `electron.vite.config.ts` 里计算。
- 热更新的代码不在应用文件夹里，找不到 `node_modules`，所以依赖都打包进 `out/main`。用到应用里的文件时，从 `process.resourcesPath` 找。新增随应用分发的程序或文件，要一起算进外壳指纹。
- 版本号只能写进界面。写进主进程的话，就没法只换界面、不重启了。
- 改过更新、签名或安装包配置后，运行 `npm run package` 和 `node scripts/update-test.mjs`，确认旧版本能升级上来。发布流程也会跑一遍。

## 代码

- TypeScript 严格模式，不用 `any`。来自外部的数据用 `unknown` 接收，校验后再收窄。
- 标识符和测试名用英文，注释用中文，只解释原因和容易踩的坑。
- 测试放在被测文件旁边，命名为 `*.test.ts`。协议解析、权限判断和布局计算必须有测试。
- 新增依赖前先确认标准库或现有依赖做不到。
- 提交信息用英文祈使句，例如 `Add Codex app-server driver`。一次提交只做一件事。
