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
  /** 驱动已经写好，可以真正执行工作。 */
  ready: boolean;
}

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

export interface DetectedRuntime extends RuntimeDefinition {
  installed: boolean;
  path?: string;
  version?: string;
}
