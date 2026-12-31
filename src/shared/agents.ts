/** Alveary 能驱动的代理，以及各自的接入方式。 */
export type RuntimeTransport = 'claude-agent-sdk' | 'codex-app-server' | 'pi-rpc' | 'acp';

export interface RuntimeDefinition {
  id: string;
  name: string;
  /** 蜂室里显示的单个字符。 */
  glyph: string;
  transport: RuntimeTransport;
  /** 用来检测是否已安装的命令名。 */
  command: string;
  /** 驱动已经写好，并且用真实的代理运行过。 */
  ready: boolean;
  /** 驱动已经写好，但只用模拟的代理测过。可以选用，界面上必须说明。 */
  preview?: boolean;
  /** 用不了“设置 → 模型”里的模型，只能用它自己账号的默认模型。 */
  ownModelsOnly?: boolean;
  /** 由应用单独配置，用不到它自己的登录，必须选“设置 → 模型”里的模型。 */
  needsModel?: boolean;
  /** 安装命令。 */
  install?: string;
  /** Windows 上的安装命令，和其他系统不同时才写。 */
  installWindows?: string;
  /** 没有登录时告诉用户怎么做，一句完整的话，不带句号。 */
  login?: string;
}

/** 能不能让 Bot 用它执行工作。 */
export const canRun = (runtime: RuntimeDefinition | undefined): boolean =>
  !!runtime && (runtime.ready || !!runtime.preview);

export const RUNTIMES: readonly RuntimeDefinition[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    glyph: 'C',
    transport: 'claude-agent-sdk',
    command: 'claude',
    ready: true,
  },
  {
    id: 'codex',
    name: 'Codex',
    glyph: 'X',
    transport: 'codex-app-server',
    command: 'codex',
    ready: false,
  },
  { id: 'pi', name: 'Pi', glyph: 'π', transport: 'pi-rpc', command: 'pi', ready: false },
  {
    id: 'kimi',
    name: 'Kimi Code',
    glyph: 'K',
    transport: 'acp',
    command: 'kimi',
    ready: false,
    preview: true,
    install: 'npm install -g @moonshot-ai/kimi-code',
    login: '请在终端里运行 kimi login 登录',
  },
  {
    id: 'qwen',
    name: 'Qwen Code',
    glyph: 'Q',
    transport: 'acp',
    command: 'qwen',
    ready: false,
    preview: true,
    install: 'npm install -g @qwen-code/qwen-code',
    login: '请在终端里运行 qwen，输入 /auth 完成设置',
  },
  {
    id: 'codebuddy',
    name: 'CodeBuddy Code',
    glyph: 'B',
    transport: 'acp',
    command: 'codebuddy',
    ready: false,
    preview: true,
    ownModelsOnly: true,
    install: 'npm install -g @tencent-ai/codebuddy-code',
    login: '请在终端里运行 codebuddy，按提示登录',
  },
  {
    id: 'qoder',
    name: 'Qoder CLI',
    glyph: 'D',
    transport: 'acp',
    command: 'qodercli',
    ready: false,
    preview: true,
    ownModelsOnly: true,
    install: 'npm install -g @qoder-ai/qodercli',
    login: '请在终端里运行 qodercli login 登录',
  },
  {
    id: 'dsh',
    name: 'DeepSeek Harness',
    glyph: 'S',
    transport: 'acp',
    command: 'dsh',
    ready: false,
    preview: true,
    install: 'npm install -g @deepseek-ai/dsh',
    login: '请给 Bot 选一个模型，或者在它的桌面版（或 dsh web）的 Settings → Models 里填写密钥',
  },
  {
    id: 'hermes',
    name: 'Hermes',
    glyph: 'H',
    transport: 'acp',
    command: 'hermes',
    ready: false,
    preview: true,
    needsModel: true,
    install: 'curl -fsSL https://hermesagent.com/install.sh | bash',
    installWindows: 'iex (irm https://hermesagent.com/install.ps1)',
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    glyph: 'G',
    transport: 'acp',
    command: 'gemini',
    ready: false,
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    glyph: 'O',
    transport: 'acp',
    command: 'opencode',
    ready: false,
  },
];

/** 正在进行或没有成功的安装。装好后就没有了，重新检测即可。 */
export interface AgentInstall {
  id: string;
  running: boolean;
  /** 最近的进度，或没有装好的原因。 */
  message: string;
}

export interface DetectedRuntime extends RuntimeDefinition {
  installed: boolean;
  /** 桌面应用自带的，写应用的名字。 */
  app?: string;
  path?: string;
  version?: string;
}
