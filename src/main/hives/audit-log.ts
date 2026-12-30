import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AuditEntry } from '@shared/audit';

/** 只追加的审计记录，每行一条 JSON。删除蜂巢不会删除它的记录。 */
export class AuditLog {
  constructor(private readonly file: string) {}

  async append(entry: Omit<AuditEntry, 'id'>): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    await appendFile(this.file, `${JSON.stringify({ id: randomUUID(), ...entry })}\n`);
  }

  /** 最近的在前。 */
  async list(hiveId: string): Promise<AuditEntry[]> {
    let text: string;
    try {
      text = await readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    return text
      .split('\n')
      .flatMap((line) => {
        try {
          const entry = JSON.parse(line) as AuditEntry;
          return entry.hiveId === hiveId ? [entry] : [];
        } catch {
          // 空行，或写到一半时断电留下的残行。
          return [];
        }
      })
      .reverse();
  }
}

function csvCell(value: string): string {
  // 以这些字符开头的内容会被表格软件当成公式执行。
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function toCsv(entries: AuditEntry[]): string {
  const rows = [
    ['时间', '操作者', '做了什么', '依据'],
    ...entries.map((entry) => [
      entry.at,
      entry.actor === 'user' ? '你' : entry.actor,
      entry.action,
      entry.basis,
    ]),
  ];
  // 开头的 BOM 让 Excel 按 UTF-8 打开。
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
