import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dshHasProvider, prepare, resolveShim } from './launch';
import { describeTool, isTeamCall, mergeCall, toRequests } from './tools';

// npm 生成的启动文件，两种 Node 版本的写法。
const shim = (target: string) => `@ECHO off\r
IF EXIST "%dp0%\\node.exe" (\r
  SET "_prog=%dp0%\\node.exe"\r
)\r
endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\${target}" %*\r
`;

describe('launch', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'alveary-launch-'));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  it('runs the script behind a Windows npm shim directly', async () => {
    const path = join(directory, 'qwen.cmd');
    const node = join(directory, process.platform === 'win32' ? 'node.exe' : 'node');
    await writeFile(node, '');
    await chmod(node, 0o755);
    await writeFile(path, shim('node_modules\\@qwen-code\\qwen-code\\cli-entry.js'));
    const script = join(directory, 'node_modules', '@qwen-code', 'qwen-code', 'cli-entry.js');
    expect(await resolveShim(path, [])).toEqual({ file: node, args: [script] });
    await writeFile(path, 'echo');
    await expect(resolveShim(path, [])).rejects.toThrow('看不懂');
    expect(await resolveShim('/bin/kimi', [])).toEqual({ file: '/bin/kimi', args: [] });
  });

  it('tells the old model format of DeepSeek Harness from the new one', async () => {
    const modules = join(directory, 'node_modules', '@deepseek-ai');
    const script = join(modules, 'dsh', 'lib', 'bin.js');
    const adapter = join(modules, 'dsh-llm-pi-ai');
    await mkdir(join(script, '..'), { recursive: true });
    await writeFile(script, '');
    const step = { file: '/any', args: [script] };
    expect(await dshHasProvider(step)).toBe(true);
    await mkdir(adapter);
    const manifest = (exports: object) =>
      writeFile(
        join(adapter, 'package.json'),
        JSON.stringify({ name: 'x', exports: { './package.json': './package.json', ...exports } }),
      );
    await manifest({});
    expect(await dshHasProvider(step)).toBe(false);
  });

  it.skipIf(process.platform === 'win32')(
    'always starts in the asking mode and passes only the temporary token',
    async () => {
      const bin = join(directory, 'bin');
      await mkdir(bin);
      for (const command of ['kimi', 'qwen', 'codebuddy', 'qodercli', 'dsh', 'hermes']) {
        await writeFile(join(bin, command), '');
        await chmod(join(bin, command), 0o755);
      }
      vi.stubEnv('PATH', bin);
      const gateway = { url: 'http://127.0.0.1:1', token: 'temporary', official: false };
      const start = (id: string, command: string, options = {}) =>
        prepare({ id, name: id, command }, directory, options);
      const qwen = await start('qwen', 'qwen', { model: 'm', gateway });
      expect(qwen.args).toEqual(['--acp', '--approval-mode', 'default', '--auth-type=anthropic']);
      expect(qwen.env).toMatchObject({ ANTHROPIC_API_KEY: 'temporary', ANTHROPIC_MODEL: 'm' });
      const kimi = await start('kimi', 'kimi', { model: 'm', gateway });
      expect(kimi.env).toMatchObject({ KIMI_MODEL_API_KEY: 'temporary', KIMI_MODEL_NAME: 'm' });
      expect((await start('kimi', 'kimi')).env.KIMI_CODE_HOME).toBeUndefined();
      for (const [id, command] of [
        ['codebuddy', 'codebuddy'],
        ['qoder', 'qodercli'],
      ] as const) {
        const { args } = await start(id, command);
        expect(args.join(' ')).toContain('--permission-mode default');
        const rules = await readFile(args.at(-1) ?? '', 'utf8');
        expect(JSON.parse(rules).permissions.ask).toContain('Bash');
      }
      const gate = { url: 'http://127.0.0.1:2', token: 'gate' };
      const dsh = await start('dsh', 'dsh', { model: 'm', gateway, gate });
      expect(dsh.args.at(-1)).toBe(join(directory, 'dsh', 'model.patch.yml'));
      expect(dsh.env).toMatchObject({
        ALVEARY_GATE_TOKEN: 'gate',
        ALVEARY_MODEL_TOKEN: 'temporary',
        DSH_PERMISSION_MODE: 'workspace-write',
      });
      expect((await start('dsh', 'dsh', { gate })).env.DSH_HOME).toBeUndefined();
      const hermes = await start('hermes', 'hermes', { model: 'm', gateway, gate });
      const config = await readFile(join(hermes.env.HERMES_HOME ?? '', 'config.yaml'), 'utf8');
      expect(config).not.toContain('temporary');
      expect(JSON.parse(config)).toMatchObject({
        model: { provider: 'custom:alveary', default: `$\{ALVEARY_MODEL}` },
        plugins: { enabled: ['alveary-gate'] },
      });
      expect(hermes.background?.args.slice(0, 2)).toEqual(['gateway', 'run']);
      expect(hermes.env).toMatchObject({ HERMES_YOLO_MODE: '', HERMES_TUI_GATEWAY_URL: '' });
      const other = await start('hermes', 'hermes', { model: 'm', gateway, gate, botId: 'b' });
      expect(other.env.HERMES_HOME).not.toBe(hermes.env.HERMES_HOME);
      await expect(start('gone', 'gone')).rejects.toThrow('还没有接入');
      await rm(join(bin, 'qwen'));
      await expect(start('qwen', 'qwen')).rejects.toThrow('没找到');
    },
  );
});

describe('tool calls', () => {
  const call = (extra: object) => toRequests({ toolCallId: 'c', title: 'T', ...extra });

  it('judges anything with a command as a command', () => {
    expect(call({ kind: 'read', rawInput: { command: 'cat x' } })).toMatchObject([
      { kind: 'command', command: 'cat x' },
    ]);
    expect(call({ kind: 'execute', rawInput: { command: ['ls', '-l'] } })).toMatchObject([
      { command: 'ls -l' },
    ]);
  });

  it('checks every file a call touches', () => {
    const locations = [{ path: '/a' }, { path: '/b' }];
    expect(call({ kind: 'edit', locations }).map(({ kind, path }) => [kind, path])).toEqual([
      ['edit', '/a'],
      ['edit', '/b'],
    ]);
    expect(call({ kind: 'delete', locations })[0]).toMatchObject({ kind: 'write' });
    expect(call({ kind: 'edit', rawInput: { file_path: '/a', content: 'x' } })).toMatchObject([
      { kind: 'write', path: '/a' },
    ]);
  });

  it('treats unknown kinds and edits without a path as unknown tools', () => {
    expect(call({})[0]?.kind).toBe('other');
    expect(call({ kind: 'edit' })[0]?.kind).toBe('other');
    expect(call({ kind: 'switch_mode' })[0]?.kind).toBe('other');
  });

  it('lets known bookkeeping tools through, but not web tools or sub-agents', () => {
    const started = mergeCall(undefined, { toolCallId: 'c', title: 'TodoList', kind: 'other' });
    const running = mergeCall(started, { toolCallId: 'c', title: 'Doing it', kind: null });
    expect(toRequests(running)[0]?.kind).toBe('internal');
    expect(call({ title: 'Agent', kind: 'other' })[0]?.kind).toBe('other');
    expect(call({ title: 'TodoList', kind: 'fetch' })[0]?.kind).toBe('network');
    expect(call({ title: 'TodoList', rawInput: { path: '/a' } })[0]?.kind).toBe('other');
  });

  it('judges the tools reported by a plugin by what they touch', () => {
    const of = (tool: string, args: object) =>
      toRequests(describeTool('c', tool, { ...args })).map(({ kind, command, path }) =>
        [kind, command ?? path].filter(Boolean).join(' '),
      );
    expect(of('read', { file_path: 'a' })).toEqual(['read a']);
    expect(of('write', { file_path: 'a', content: '' })).toEqual(['write a']);
    expect(of('patch', { mode: 'replace', path: 'a', old_string: 'x' })).toEqual(['edit a']);
    expect(of('bash', { command: 'ls', workdir: '/etc' })).toEqual(['command ls（在 /etc）']);
    expect(of('execute_code', { code: 'import os' })).toEqual(['command import os']);
    expect(of('grep', { pattern: '^/x' })).toEqual(['read .']);
    expect(of('glob', { pattern: '~/.ssh/*' })).toEqual(['read .', 'read ~/.ssh/']);
    expect(of('glob', { pattern: 'src/**' })).toEqual(['read .']);
    expect(of('web_extract', { urls: ['https://a.test'] })).toEqual(['network']);
    expect(of('todo_write', { todos: [] })).toEqual(['internal']);
    expect(of('delegate_task', { path: 'a' })).toEqual(['other']);
    const patch = '*** Begin Patch\n***Update File: a\n@@\n*** Move File: b -> ../c\n*** End Patch';
    expect(of('apply_patch', { input: patch })).toEqual(['write a', 'write b', 'write ../c']);
    expect(of('patch', { mode: 'patch', patch: '*** Add File: n' })).toEqual(['edit n']);
    expect(of('apply_patch', { input: 'garbage' })).toEqual(['other']);
  });

  it('recognises team tools only by their exact name', () => {
    const team = (extra: object) => isTeamCall({ toolCallId: 'c', ...extra }, 'srv', ['tell']);
    expect(team({ title: 'mcp__srv__tell' })).toBe(true);
    expect(team({ title: 'tell (srv MCP Server): {"to":"x"}' })).toBe(true);
    expect(team({ title: 'mcp__editor_srv_28a2d12a__tell' })).toBe(true);
    expect(team({ title: 'mcp__editor_srv_28a2d12a__tell: x' })).toBe(true);
    expect(team({ title: 'mcp__editor_srv_x__tell' })).toBe(false);
    expect(team({ title: 'mcp__editor_other_28a2d12a__tell' })).toBe(false);
    expect(team({ title: 'mcp__other__tell' })).toBe(false);
    expect(team({ title: 'mcp__srv__tellall' })).toBe(false);
    expect(team({ title: 'run mcp__srv__tell' })).toBe(false);
    expect(team({ title: 'mcp__srv__tell', kind: 'execute' })).toBe(false);
    expect(team({ title: 'mcp__srv__tell', rawInput: { command: 'x' } })).toBe(false);
  });
});
