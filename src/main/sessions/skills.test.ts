import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listSkills, parseSkill, withSkill } from './skills';

describe('skills', () => {
  let project: string;
  let home: string;
  beforeEach(async () => {
    project = await mkdtemp(join(tmpdir(), 'alveary-skills-'));
    home = join(project, 'home');
  });
  afterEach(() => rm(project, { recursive: true, force: true }));

  async function add(root: string, folder: string, text: string) {
    await mkdir(join(root, folder), { recursive: true });
    await writeFile(join(root, folder, 'SKILL.md'), text);
  }

  it('reads quoted, folded and missing fields', () => {
    expect(parseSkill('---\nname: "pdf"\ndescription: >\n  Read\n  PDFs\nx: 1\n---\nBody')).toEqual(
      {
        name: 'pdf',
        description: 'Read PDFs',
        body: 'Body',
      },
    );
    expect(parseSkill('Just text')).toEqual({ body: 'Just text' });
  });

  it('prefers project skills and ignores folders without SKILL.md', async () => {
    await add(
      join(project, '.claude/skills'),
      'review',
      '---\nname: review\ndescription: P\n---\nA',
    );
    await add(join(home, '.claude/skills'), 'review', '---\nname: review\ndescription: U\n---\nB');
    await add(join(home, '.agents/skills'), 'notes', 'C');
    await mkdir(join(home, '.claude/skills/empty'));
    expect(await listSkills(project, home)).toEqual([
      { id: 'user:notes', name: 'notes', description: '', source: 'user' },
      { id: 'project:review', name: 'review', description: 'P', source: 'project' },
    ]);
  });

  it('puts the instructions into the prompt and only accepts listed skills', async () => {
    await add(join(project, '.claude/skills'), 'review', '---\nname: review\n---\nStep 1');
    const loaded = await withSkill(project, 'project:review', '看 a.ts', home);
    expect(loaded?.prompt).toContain('Step 1');
    expect(loaded?.prompt).toContain('用户的要求：看 a.ts');
    expect(await withSkill(project, 'project:../../etc', '', home)).toBeNull();
  });
});
