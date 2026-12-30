import { StringDecoder } from 'node:string_decoder';

/**
 * 把 stdout 的字节流切成 JSON 记录。Codex app-server、Pi RPC 和 ACP 的 stdio 都按行传 JSON。
 *
 * 只按 LF 切分。不要换成 node:readline：它还会在 U+2028 和 U+2029 处断行，
 * 而这两个字符可以合法地出现在 JSON 字符串里。
 */
export class JsonlDecoder {
  #decoder = new StringDecoder('utf8');
  #buffer = '';

  push(chunk: Uint8Array): unknown[] {
    this.#buffer += this.#decoder.write(chunk);
    const lines = this.#buffer.split('\n');
    this.#buffer = lines.pop() ?? '';
    return lines.filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as unknown);
  }
}

export function encodeJsonl(record: unknown): string {
  return `${JSON.stringify(record)}\n`;
}
