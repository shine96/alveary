import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import type { RuleId, RuleLevel, Rules } from '@shared/rules';
import type { ToolRequest } from '../agents/driver';

export interface Ruling {
  level: RuleLevel;
  /** 决定结果的那条规则。 */
  rule: RuleId | 'outside-project' | 'unknown-tool' | 'internal';
}

/** 解析 `~`、相对路径和符号链接。文件还不存在时，解析到最近的上级目录。 */
function realPath(path: string, cwd: string): string {
  const absolute = resolve(cwd, path.replace(/^~(?=$|[/\\])/, homedir()));
  let existing = absolute;
  while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing);
  return resolve(realpathSync.native(existing), relative(existing, absolute));
}

/** Windows 的路径不分大小写。 */
const comparable = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path);

function isInside(candidate: string, container: string): boolean {
  const path = comparable(candidate);
  const folder = comparable(container);
  return path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);
}

const SECRET_FOLDERS = ['.ssh', '.gnupg', '.aws', '.config/gcloud', 'Library/Keychains'];

function isSecret(path: string): boolean {
  const home = realPath('~', '/');
  return (
    SECRET_FOLDERS.some((folder) => isInside(path, join(home, folder))) ||
    /^(\.env(\..+)?|\.netrc|\.npmrc|id_[a-z0-9]+|.+\.(pem|p12|keychain-db))$/i.test(basename(path))
  );
}

/*
 * 从命令文本猜测它会做什么。只能让结果更严，不能用来放行：
 * 脚本和变量可以藏住任何操作，真正的边界是“运行终端命令”这条规则。
 */
const COMMAND_HINTS: [RuleId, RegExp][] = [
  [
    'secrets',
    /\.ssh\b|\bcmdkey\b|\bvaultcmd\b|\.gnupg\b|\.aws\b|\.netrc\b|\.env\b|keychain|\bsecurity\s+(find|dump|export)|\bprintenv\b/i,
  ],
  [
    'outbound',
    /\bgit\s+(\S+\s+)*push\b|\b(npm|pnpm|yarn|cargo|gem|twine)\s+(publish|upload|push)\b|\bgh\s|\b(curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|scp|rsync|ssh|nc|sendmail|mail)\b/i,
  ],
  [
    'destructive',
    /\b(rm|del|erase|rd|Remove-Item|rmdir|unlink|shred|truncate|dd|mkfs\S*)\b|\s-delete\b|\bgit\s+(\S+\s+)*(reset|clean|checkout|restore)\b|(^|[^>&\d])>(?!>|&)|\bmv\b/i,
  ],
];

const STRICTNESS: RuleLevel[] = ['allow', 'ask', 'deny'];

/**
 * 判断一次工具调用。命中多条规则时取最严的一条。
 * `attached` 是用户附在这条消息里的文件，等于已经同意读取它们，但不包括修改。
 */
export function judge(
  request: ToolRequest,
  rules: Rules,
  folder: string,
  attached: string[] = [],
): Ruling {
  const strictest = (ids: RuleId[]): Ruling =>
    ids
      .map((rule) => ({ rule, level: rules[rule] }))
      .reduce((a, b) => (STRICTNESS.indexOf(b.level) > STRICTNESS.indexOf(a.level) ? b : a));

  switch (request.kind) {
    case 'internal':
      return { level: 'allow', rule: 'internal' };
    case 'command': {
      const hinted = COMMAND_HINTS.filter(([, hint]) => hint.test(request.command ?? ''));
      return strictest(['terminal', ...hinted.map(([rule]) => rule)]);
    }
    case 'network':
      return strictest(['outbound']);
    case 'other':
      return { level: 'ask', rule: 'unknown-tool' };
    case 'read':
    case 'write':
    case 'edit': {
      const root = realPath(folder, '/');
      const path = realPath(request.path ?? folder, root);
      if (isSecret(path)) return strictest(['secrets']);
      if (
        request.kind === 'read' &&
        attached.some((file) => comparable(realPath(file, root)) === comparable(path))
      ) {
        return strictest(['project-files']);
      }
      const overwrites = request.kind === 'write' && existsSync(path);
      const ruling = strictest(overwrites ? ['project-files', 'destructive'] : ['project-files']);
      // 项目之外没有对应的规则，至少要问一次。
      if (!isInside(path, root) && ruling.level === 'allow') {
        return { level: 'ask', rule: 'outside-project' };
      }
      return ruling;
    }
  }
}
