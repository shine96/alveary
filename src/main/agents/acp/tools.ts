import type { ToolRequest } from '../driver';
import { asObject, type Json } from './connection';

/** 一次工具调用。ACP 分多次发来，后面的只带有变化的字段。 */
export type ToolCall = Json & { toolCallId: string };

export function mergeCall(previous: ToolCall | undefined, update: ToolCall): ToolCall {
  const changed = Object.entries(update).filter(([, value]) => value != null);
  return {
    // 第一次的标题通常是工具名，后面会换成描述。
    firstTitle: update.title,
    ...previous,
    ...Object.fromEntries(changed),
    toolCallId: update.toolCallId,
  };
}

/**
 * 只改动代理自己的状态、不会来问的内置工具。不包括子代理和网页工具：
 * 它们会执行别的操作，却不经过我们。
 */
const HARMLESS = new Set([
  // Kimi Code
  ...['TodoList', 'SetTodoList', 'Reading todo list', 'Updating todo list', 'Clearing todo list'],
  ...['TaskList', 'TaskOutput', 'WaitFor', 'CronList', 'NotifyUser', 'Skill', 'select_tools'],
  ...['CreateGoal', 'GetGoal', 'SetGoalBudget', 'UpdateGoal'],
  // Qwen Code
  ...['todo_write', 'skill', 'tool_search', 'task_list', 'task_create', 'task_update'],
  ...['get_context_remaining', 'list_agents'],
  // CodeBuddy Code 和 Qoder CLI
  ...['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskGet', 'ToolSearch', 'BashOutput'],
]);

const PATH_KEYS = ['file_path', 'filePath', 'absolute_path', 'path', 'notebook_path', 'directory'];

function commandOf(input: Json): string | undefined {
  const { command } = input;
  if (typeof command === 'string' && command) return command;
  return Array.isArray(command) && command.length > 0 ? command.join(' ') : undefined;
}

function pathsOf(call: ToolCall, input: Json): string[] {
  const located = Array.isArray(call.locations)
    ? call.locations.map((location) => asObject(location).path)
    : [];
  const edited = Array.isArray(call.content) ? call.content.map((item) => asObject(item).path) : [];
  const all = [...PATH_KEYS.map((key) => input[key]), ...located, ...edited];
  return [...new Set(all.filter((path): path is string => typeof path === 'string' && !!path))];
}

/** 翻译成要按规则判断的操作。涉及几个文件就有几项，每一项都要允许才能执行。 */
export function toRequests(call: ToolCall): ToolRequest[] {
  const callId = call.toolCallId;
  const input = asObject(call.rawInput);
  const title = typeof call.title === 'string' ? call.title : '';
  const command = commandOf(input);
  // 分类是代理自己写的，带着命令的一律按命令算。
  if (command || call.kind === 'execute') {
    const text = command ?? title;
    return [{ callId, kind: 'command', summary: text || '运行命令', command: text }];
  }
  const paths = pathsOf(call, input);
  const files = (kind: ToolRequest['kind'], verb: string): ToolRequest[] =>
    paths.length > 0
      ? paths.map((path) => ({ callId, kind, summary: `${verb} ${path}`, path }))
      : [{ callId, kind: kind === 'read' ? 'read' : 'other', summary: `${verb}：${title}` }];
  switch (call.kind) {
    case 'read':
      return files('read', '读取');
    case 'search':
      return files('read', '搜索');
    case 'edit':
      // 带完整内容的是整个覆盖，按写入判断。
      return typeof input.content === 'string' ? files('write', '写入') : files('edit', '修改');
    case 'delete':
      return files('write', '删除');
    case 'move':
      return files('write', '移动');
    case 'fetch':
      return [
        {
          callId,
          kind: 'network',
          summary: `访问 ${typeof input.url === 'string' ? input.url : title}`,
        },
      ];
    case 'think':
      return [{ callId, kind: 'internal', summary: title || '思考' }];
    default:
      if (paths.length === 0 && HARMLESS.has(String(call.name ?? call.firstTitle ?? title))) {
        return [{ callId, kind: 'internal', summary: title }];
      }
      return [{ callId, kind: 'other', summary: `使用工具 ${title || '（没有名称）'}` }];
  }
}

/** DeepSeek Harness 和 Hermes 的内置工具。它们在 ACP 里不带准确的分类。 */
const KINDS: Record<string, string> = {
  ...{ read: 'read', read_image: 'read', read_file: 'read' },
  ...{ glob: 'search', grep: 'search', search_files: 'search' },
  ...{ write: 'edit', edit: 'edit', write_file: 'edit', patch: 'edit', apply_patch: 'edit' },
  ...{ bash: 'execute', pwsh: 'execute', terminal: 'execute', execute_code: 'execute' },
  ...{ web_fetch: 'fetch', web_search: 'fetch', web_extract: 'fetch', browser_navigate: 'fetch' },
};
/** 只改动代理自己的状态。`memory` 写在应用单独给它的数据目录里。 */
const BOOKKEEPING = new Set([
  ...['todo_write', 'skill', 'get_goal', 'create_goal', 'update_goal', 'list_agents'],
  ...['todo', 'memory', 'session_search', 'skill_view', 'skills_list', 'clarify'],
]);

/** 把插件报来的工具名和参数写成 ACP 的样子，后面用同一套判断。 */
export function describeTool(id: string, tool: string, args: Json): ToolCall {
  const call: ToolCall = { toolCallId: id, title: tool, rawInput: args };
  if (BOOKKEEPING.has(tool)) return { ...call, kind: 'think' };
  const kind = KINDS[tool];
  if (kind === 'execute') {
    const text = String(commandOf(args) ?? args.code ?? '');
    const command = args.workdir ? `${text}（在 ${args.workdir}）` : text;
    return { ...call, kind, rawInput: { command } };
  }
  if (kind === 'search') {
    // 按文件名搜索时，样式里也能写别处的路径。
    const pattern = tool === 'glob' || args.target === 'files' ? String(args.pattern ?? '') : '';
    const elsewhere = /^([/~\\]|[a-z]:)|\.\./i.test(pattern);
    const fixed = elsewhere && pattern.replace(/[^/\\]*[*?[{].*$/, '');
    // 省略时搜索当前文件夹。
    const locations = [{ path: args.path || '.' }, ...(fixed ? [{ path: fixed }] : [])];
    return { ...call, kind, rawInput: {}, locations };
  }
  if (kind === 'fetch') {
    const target = args.url ?? args.urls ?? args.query;
    return { ...call, kind, rawInput: { url: [target].flat().join('、') } };
  }
  const patch = args.patch ?? args.input;
  if (kind === 'edit' && typeof patch === 'string') {
    const files = [...patch.matchAll(/^\s*\*{3}\s*(Add|Update|Delete|Move)\b[^:\n]*:(.+)$/gim)];
    const paths = files.flatMap(([, , names = '']) => names.split(' -> ')).map((n) => n.trim());
    // 删除和移动要按更严的规则判断。
    const risky = files.some(([, verb = '']) => /delete|move/i.test(verb));
    const locations = [...paths, args.path, args.file_path]
      .filter(Boolean)
      .map((path) => ({ path }));
    return { ...call, kind: risky ? 'delete' : 'edit', rawInput: {}, locations };
  }
  return kind ? { ...call, kind } : call;
}

/** 协作工具的完整名字。Hermes 会在服务器名前后加上 `editor_` 和一段标记。 */
export function isTeamTool(name: string, server: string, tools: string[]): boolean {
  return tools.some(
    (tool) =>
      name === `mcp__${server}__${tool}` ||
      (name.startsWith(`mcp__editor_${server}_`) &&
        /^[0-9a-f]+$/.test(name.slice(`mcp__editor_${server}_`.length, -`__${tool}`.length)) &&
        name.endsWith(`__${tool}`)),
  );
}

/**
 * 是不是我们自己提供的协作工具。服务器名字是随机的，别的 MCP 服务器冒充不了。
 * 只认工具名开头的位置：标题的其余部分可能是模型写的。
 */
export function isTeamCall(call: ToolCall, server: string, tools: string[]): boolean {
  if (call.kind === 'execute' || commandOf(asObject(call.rawInput))) return false;
  return [call.name, call.title].some(
    (text) =>
      typeof text === 'string' &&
      (isTeamTool(text.split(/:? /)[0] ?? '', server, tools) ||
        tools.some(
          (tool) =>
            text === `${tool} (${server} MCP Server)` ||
            text.startsWith(`${tool} (${server} MCP Server): `),
        )),
  );
}
