import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** 先写临时文件再改名，避免中途退出时留下写了一半的文件。 */
export async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temporary, file);
}
