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
}

export const RUNTIMES: readonly RuntimeDefinition[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    glyph: 'C',
    transport: 'claude-agent-sdk',
    command: 'claude',
  },
  { id: 'codex', name: 'Codex', glyph: 'X', transport: 'codex-app-server', command: 'codex' },
  { id: 'pi', name: 'Pi', glyph: 'π', transport: 'pi-rpc', command: 'pi' },
  { id: 'gemini', name: 'Gemini CLI', glyph: 'G', transport: 'acp', command: 'gemini' },
  { id: 'opencode', name: 'OpenCode', glyph: 'O', transport: 'acp', command: 'opencode' },
];

export interface DetectedRuntime extends RuntimeDefinition {
  installed: boolean;
  path?: string;
  version?: string;
}
