import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Skill } from '@shared/session';

const MAX_BYTES = 200_000;

interface SkillFile extends Skill {
  folder: string;
  body: string;
}

/** 只认 frontmatter 里的 `name` 和 `description`，包括 YAML 的折行写法。 */
export function parseSkill(text: string): { name?: string; description?: string; body: string } {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) return { body: text };
  const [, header = '', body = ''] = match;
  const field = (name: string): string | undefined => {
    const found = new RegExp(`^${name}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, 'm').exec(header)?.[1];
    const value = found
      ?.replace(/^[|>][+-]?\s*/, '')
      .replace(/\s*\r?\n\s*/g, ' ')
      .trim()
      .replace(/^(["'])(.*)\1$/, '$2');
    return value || undefined;
  };
  const name = field('name');
  const description = field('description');
  return { body, ...(name ? { name } : {}), ...(description ? { description } : {}) };
}

async function readFolder(root: string, source: Skill['source']): Promise<SkillFile[]> {
  const names = await readdir(root).catch(() => []);
  const skills = await Promise.all(
    names.map(async (name): Promise<SkillFile | null> => {
      const folder = join(root, name);
      const file = join(folder, 'SKILL.md');
      try {
        if ((await stat(file)).size > MAX_BYTES) return null;
        const parsed = parseSkill(await readFile(file, 'utf8'));
        return {
          id: `${source}:${name}`,
          name: parsed.name ?? name,
          description: parsed.description ?? '',
          source,
          folder,
          body: parsed.body,
        };
      } catch {
        return null;
      }
    }),
  );
  return skills.filter((skill) => skill !== null);
}

async function readAll(project: string, home: string): Promise<SkillFile[]> {
  const places: [string, Skill['source']][] = [
    [join(project, '.claude', 'skills'), 'project'],
    [join(project, '.agents', 'skills'), 'project'],
    [join(home, '.claude', 'skills'), 'user'],
    [join(home, '.agents', 'skills'), 'user'],
  ];
  const found = (
    await Promise.all(places.map(([root, source]) => readFolder(root, source)))
  ).flat();
  // 同名时项目里的优先。
  const byName = new Map<string, SkillFile>();
  for (const skill of found) if (!byName.has(skill.name)) byName.set(skill.name, skill);
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function listSkills(project: string, home = homedir()): Promise<Skill[]> {
  return (await readAll(project, home)).map(({ id, name, description, source }) => ({
    id,
    name,
    description,
    source,
  }));
}

/**
 * 把 skill 的说明放进提示词。不用代理自己的 skill 机制，
 * 因为那要加载用户和项目的代理设置，其中的放行规则会绕过项目规则。
 */
export async function withSkill(
  project: string,
  skillId: string,
  text: string,
  home = homedir(),
): Promise<{ name: string; prompt: string } | null> {
  const skill = (await readAll(project, home)).find((candidate) => candidate.id === skillId);
  if (!skill) return null;
  const prompt = [
    `请按照 skill“${skill.name}”的说明完成这次工作。说明里的相对路径以 ${skill.folder} 为准。`,
    `<skill name="${skill.name}">\n${skill.body.trim()}\n</skill>`,
    text && `用户的要求：${text}`,
  ];
  return { name: skill.name, prompt: prompt.filter(Boolean).join('\n\n') };
}
