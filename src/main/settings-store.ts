import { readFile } from 'node:fs/promises';
import { DEFAULT_SETTINGS, parseSettings, type Settings } from '@shared/settings';
import { writeJson } from './json-file';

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

  /** 排队写入，保证先后顺序。 */
  update(patch: unknown): Promise<Settings> {
    const next = this.#queue.then(async () => {
      const merged = parseSettings({ ...this.#value, ...(patch as Partial<Settings> | null) });
      await writeJson(this.file, merged);
      this.#value = merged;
      return merged;
    });
    this.#queue = next.catch(() => undefined);
    return next;
  }
}
