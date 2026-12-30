import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DEFAULT_SETTINGS, parseSettings, type Settings } from '@shared/settings';

export class SettingsStore {
  #value: Settings = DEFAULT_SETTINGS;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly file: string) {}

  get value(): Settings {
    return this.#value;
  }

  /** 文件不存在或内容损坏时用默认值，不让应用起不来。 */
  async load(): Promise<Settings> {
    try {
      this.#value = parseSettings(JSON.parse(await readFile(this.file, 'utf8')));
    } catch {
      this.#value = DEFAULT_SETTINGS;
    }
    return this.#value;
  }

  /** 排队写入，先写临时文件再改名，避免留下写了一半的设置。 */
  update(patch: unknown): Promise<Settings> {
    const next = this.#queue.then(async () => {
      const merged = parseSettings({ ...this.#value, ...(patch as Partial<Settings> | null) });
      await mkdir(dirname(this.file), { recursive: true });
      const temporary = `${this.file}.tmp`;
      await writeFile(temporary, `${JSON.stringify(merged, null, 2)}\n`);
      await rename(temporary, this.file);
      this.#value = merged;
      return merged;
    });
    this.#queue = next.catch(() => undefined);
    return next;
  }
}
