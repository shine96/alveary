import { describe, expect, it } from 'vitest';
import { encodeJsonl, JsonlDecoder } from './jsonl';

describe('JsonlDecoder', () => {
  it('joins records split across chunks, even inside a multi-byte character', () => {
    const bytes = Buffer.from(encodeJsonl({ text: '蜂巢' }));
    const decoder = new JsonlDecoder();
    const cut = bytes.indexOf(Buffer.from('蜂')) + 1;
    expect(decoder.push(bytes.subarray(0, cut))).toEqual([]);
    expect(decoder.push(bytes.subarray(cut))).toEqual([{ text: '蜂巢' }]);
  });

  it('does not split on U+2028 or U+2029', () => {
    const record = { text: 'a\u2028b\u2029c' };
    expect(new JsonlDecoder().push(Buffer.from(encodeJsonl(record)))).toEqual([record]);
  });

  it('reads several records at once and skips blank lines and CRLF', () => {
    expect(new JsonlDecoder().push(Buffer.from('{"a":1}\r\n\r\n{"a":2}\n'))).toEqual([
      { a: 1 },
      { a: 2 },
    ]);
  });
});
