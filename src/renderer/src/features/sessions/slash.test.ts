import { describe, expect, it } from 'vitest';
import { filterSlash, slashAt } from './slash';

const at = (text: string) => slashAt(text, text.length);

describe('slashAt', () => {
  it('finds the word being typed at the start, after a space or after Chinese text', () => {
    expect(at('/')).toEqual({ start: 0, query: '' });
    expect(at('看看 /文')).toEqual({ start: 3, query: '文' });
    expect(at('看看这个/')).toEqual({ start: 4, query: '' });
    expect(slashAt('a /im b', 5)).toEqual({ start: 2, query: 'im' });
  });

  it('leaves paths, links and dates alone', () => {
    for (const text of ['/usr/', 'src/', 'https:/', 'https://', '1/2', './', '~/', '/a b']) {
      expect(at(text)).toBeNull();
    }
    expect(slashAt('/abc', 2)).toBeNull();
  });
});

describe('filterSlash', () => {
  const options = [
    { name: '添加文件', about: 'file' },
    { name: 'review', about: 'reads a tmp file' },
  ];
  const names = (text: string) =>
    filterSlash(options, text, at(text) ?? { start: 0, query: '' }).map(({ name }) => name);

  it('searches descriptions only when nothing else was typed', () => {
    expect(names('/file')).toEqual(['添加文件', 'review']);
    expect(names('看看 /tmp')).toEqual([]);
    expect(names('看看 /rev')).toEqual(['review']);
    expect(names('用 /')).toHaveLength(2);
  });
});
