import type { Effort } from '@shared/session';

/*
 * 把 Claude Code 用的 Messages 格式，和 OpenAI 的两种格式互相转换。
 * 都是纯函数，不发请求。
 */

type Json = Record<string, unknown>;

/** 上游回复里的一段，两种格式都先翻译成它。 */
export type Part =
  | { type: 'text'; text: string }
  /** `signature` 省略时只用来显示，不带回给模型。 */
  | { type: 'thinking'; text: string; signature?: string }
  | { type: 'tool'; id: string; name: string; input: string }
  | {
      type: 'end';
      reason: 'end_turn' | 'max_tokens' | 'refusal';
      usage: { input: number; cached: number; output: number };
    };

/**
 * 有的模型要求把思考内容原样带回，Messages 格式里没有地方放，所以按工具调用的 id 记在这里。
 * 对话本身也只在内存里，应用退出后一起消失。
 */
export class ReplayMemory {
  readonly #values = new Map<string, unknown>();

  constructor(private readonly limit = 5000) {}

  set(key: string, value: unknown): void {
    this.#values.delete(key);
    this.#values.set(key, value);
    const [oldest] = this.#values.keys();
    if (this.#values.size > this.limit && oldest !== undefined) this.#values.delete(oldest);
  }

  get(key: string): unknown {
    return this.#values.get(key);
  }
}

export interface Target {
  vendor: string;
  model: string;
  /** 用户选过才发送，很多模型不认识这个参数。 */
  effort?: Effort;
  /** 不同供应商和模型的思考内容不能混用。 */
  scope: string;
  memory: ReplayMemory;
}

/**
 * 我们转换出来的思考内容用它当签名开头，说明不是 Anthropic 签发的。
 * Claude Code 会把思考内容连同签名存进会话，之后原样带回来，重启后也在。
 */
export const THINKING_MARK = 'alveary:';
const DISPLAY_ONLY = `${THINKING_MARK}display`;
const signatureOf = (target: Target) => `${THINKING_MARK}${target.scope}`;

/** 去掉我们转换出来的思考内容。别家的接口会因为签名不对而报错。 */
export function dropConvertedThinking(body: Json): Json {
  if (!Array.isArray(body.messages)) return body;
  return {
    ...body,
    messages: body.messages.map((message: Json) =>
      Array.isArray(message.content)
        ? {
            ...message,
            content: message.content.filter(
              (block: Json) =>
                block.type !== 'thinking' || !string(block.signature).startsWith(THINKING_MARK),
            ),
          }
        : message,
    ),
  };
}

const object = (value: unknown): Json =>
  value && typeof value === 'object' ? (value as Json) : {};
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(object) : []);
const string = (value: unknown): string => (typeof value === 'string' ? value : '');
const number = (value: unknown): number => (typeof value === 'number' ? value : 0);
const blocks = (content: unknown): Json[] =>
  typeof content === 'string' ? [{ type: 'text', text: content }] : list(content);

const UNSUPPORTED = '[这里有一个附件，当前模型的接口不支持]';

function imageUrl(block: Json): string | null {
  const source = object(block.source);
  if (source.type === 'base64') return `data:${source.media_type};base64,${source.data}`;
  return source.type === 'url' ? string(source.url) : null;
}

/** 工具结果拆成文字和图片。 */
function toolOutput(block: Json): { text: string; images: string[] } {
  const images: string[] = [];
  const text = blocks(block.content)
    .map((part) => {
      if (part.type === 'text') return string(part.text);
      const url = part.type === 'image' ? imageUrl(part) : null;
      if (!url) return UNSUPPORTED;
      images.push(url);
      return '[图片]';
    })
    .join('\n');
  return { text: block.is_error ? `Error: ${text}` : text || '(empty)', images };
}

const systemText = (system: unknown): string =>
  blocks(system)
    .map((block) => string(block.text))
    // 只对 Anthropic 有意义的计费标记。
    .filter((text) => text && !text.startsWith('x-anthropic-billing-header'))
    .join('\n\n');

/** 部分兼容接口遇到不认识的 JSON Schema 关键字会报错。 */
const SCHEMA_EXTRAS = new Set([
  '$schema',
  'propertyNames',
  'additionalProperties',
  'exclusiveMinimum',
  'exclusiveMaximum',
]);

function simplifySchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(simplifySchema);
  if (!schema || typeof schema !== 'object') return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => !SCHEMA_EXTRAS.has(key))
      .map(([key, value]) => [
        key,
        // properties 里的键是参数名，不是关键字。
        key === 'properties'
          ? Object.fromEntries(
              Object.entries(object(value)).map(([name, one]) => [name, simplifySchema(one)]),
            )
          : simplifySchema(value),
      ]),
  );
}

/** 只留普通工具。带 type 的是 Anthropic 服务器执行的工具，别家没有。 */
const customTools = (body: Json): Json[] =>
  list(body.tools).filter((tool) => tool.input_schema && (!tool.type || tool.type === 'custom'));

function jsonFormat(body: Json): Json | null {
  const format = object(object(body.output_config).format);
  return format.type === 'json_schema' ? object(format.schema) : null;
}

export function toChatRequest(body: Json, target: Target): Json {
  const messages: Json[] = [];
  const system = systemText(body.system);
  if (system) messages.push({ role: 'system', content: system });

  for (const message of list(body.messages)) {
    const content = blocks(message.content);
    if (message.role === 'assistant') {
      const text = content.flatMap((b) => (b.type === 'text' ? [string(b.text)] : [])).join('\n');
      const calls = content
        .filter((block) => block.type === 'tool_use')
        .map((block, index) => {
          const saved = target.memory.get(`${target.scope}:${block.id}`);
          // Gemini 要求每一步的第一个调用带签名。换过模型就没有，用官方给的占位值。
          const extra =
            saved ??
            (target.vendor === 'google' && index === 0
              ? { google: { thought_signature: 'skip_thought_signature_validator' } }
              : undefined);
          return {
            id: block.id,
            type: 'function',
            function: { name: block.name, arguments: JSON.stringify(block.input ?? {}) },
            ...(extra ? { extra_content: extra } : {}),
          };
        });
      // DeepSeek、Kimi 和 GLM 要求用工具时把思考内容带回去，否则会报错。
      const reasoning = content
        .filter((b) => b.type === 'thinking' && b.signature === signatureOf(target))
        .map((b) => string(b.thinking))
        .join('');
      if (!text && calls.length === 0) continue;
      messages.push({
        role: 'assistant',
        content: text || null,
        ...(reasoning ? { reasoning_content: reasoning } : {}),
        ...(calls.length > 0 ? { tool_calls: calls } : {}),
      });
      continue;
    }
    const parts: Json[] = [];
    for (const block of content) {
      if (block.type === 'tool_result') {
        // 工具结果必须紧跟在调用后面，所以先放，其余内容放到后面一条消息。
        const { text, images } = toolOutput(block);
        messages.push({ role: 'tool', tool_call_id: block.tool_use_id, content: text });
        for (const url of images) parts.push({ type: 'image_url', image_url: { url } });
        continue;
      }
      if (block.type === 'text') {
        const text = string(block.text);
        // 不少接口只接受开头有系统消息。
        const wrapped =
          message.role === 'system' ? `<system-reminder>\n${text}\n</system-reminder>` : text;
        if (text) parts.push({ type: 'text', text: wrapped });
        continue;
      }
      const url = block.type === 'image' ? imageUrl(block) : null;
      parts.push(
        url ? { type: 'image_url', image_url: { url } } : { type: 'text', text: UNSUPPORTED },
      );
    }
    if (parts.length === 0) continue;
    const plain = parts.every((part) => part.type === 'text');
    messages.push({
      role: 'user',
      content: plain ? parts.map((part) => part.text).join('\n\n') : parts,
    });
  }

  const tools = customTools(body).map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: simplifySchema(tool.input_schema),
    },
  }));
  const choice = object(body.tool_choice);
  const schema = jsonFormat(body);
  return {
    model: target.model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    ...(tools.length > 0 ? { tools } : {}),
    ...(tools.length > 0 && choice.type === 'any' ? { tool_choice: 'required' } : {}),
    ...(tools.length > 0 && choice.type === 'none' ? { tool_choice: 'none' } : {}),
    ...(tools.length > 0 && choice.type === 'tool'
      ? { tool_choice: { type: 'function', function: { name: choice.name } } }
      : {}),
    ...(schema
      ? {
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'output', schema: simplifySchema(schema) },
          },
        }
      : {}),
    // 不是每家都支持更高的两档。
    ...(target.effort
      ? { reasoning_effort: ['xhigh', 'max'].includes(target.effort) ? 'high' : target.effort }
      : {}),
  };
}

export function toResponsesRequest(body: Json, target: Target): Json {
  const input: Json[] = [];
  for (const message of list(body.messages)) {
    const { role } = message;
    let parts: Json[] = [];
    const flush = () => {
      if (parts.length > 0)
        input.push({ role: role === 'system' ? 'developer' : role, content: parts });
      parts = [];
    };
    for (const block of blocks(message.content)) {
      if (block.type === 'text') {
        if (block.text) {
          parts.push({
            type: role === 'assistant' ? 'output_text' : 'input_text',
            text: block.text,
          });
        }
      } else if (block.type === 'tool_use') {
        flush();
        input.push(...list(target.memory.get(`${target.scope}:${block.id}`)), {
          type: 'function_call',
          call_id: block.id,
          name: block.name,
          arguments: JSON.stringify(block.input ?? {}),
        });
      } else if (block.type === 'tool_result') {
        flush();
        const { text, images } = toolOutput(block);
        input.push({
          type: 'function_call_output',
          call_id: block.tool_use_id,
          output:
            images.length === 0
              ? text
              : [
                  { type: 'input_text', text },
                  ...images.map((url) => ({ type: 'input_image', image_url: url })),
                ],
        });
      } else if (role !== 'assistant') {
        const url = block.type === 'image' ? imageUrl(block) : null;
        parts.push(
          url ? { type: 'input_image', image_url: url } : { type: 'input_text', text: UNSUPPORTED },
        );
      }
    }
    flush();
  }

  const tools = customTools(body).map((tool) => ({
    type: 'function',
    name: tool.name,
    description: tool.description,
    parameters: tool.input_schema,
    strict: false,
  }));
  const choice = object(body.tool_choice);
  const instructions = systemText(body.system);
  const schema = jsonFormat(body);
  return {
    model: target.model,
    ...(instructions ? { instructions } : {}),
    input,
    stream: true,
    // 不让厂商保存对话，思考内容由我们加密带回。
    store: false,
    include: ['reasoning.encrypted_content'],
    ...(tools.length > 0 ? { tools } : {}),
    ...(tools.length > 0 && choice.type === 'any' ? { tool_choice: 'required' } : {}),
    ...(tools.length > 0 && choice.type === 'none' ? { tool_choice: 'none' } : {}),
    ...(tools.length > 0 && choice.type === 'tool'
      ? { tool_choice: { type: 'function', name: choice.name } }
      : {}),
    ...(schema
      ? { text: { format: { type: 'json_schema', name: 'output', schema, strict: false } } }
      : {}),
    // 不要求的话不会返回思考内容。
    reasoning: { summary: 'auto', ...(target.effort ? { effort: target.effort } : {}) },
  };
}

/** 解析 SSE，只取 data 里的 JSON。 */
export async function* readEvents(body: AsyncIterable<Uint8Array>): AsyncGenerator<Json> {
  const decoder = new TextDecoder();
  let buffer = '';
  let data: string[] = [];
  function* take(line: string): Generator<Json> {
    if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    if (line !== '' || data.length === 0) return;
    const text = data.join('\n');
    data = [];
    if (text !== '[DONE]') yield object(JSON.parse(text));
  }
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) yield* take(line);
  }
  // 有的服务器最后不带空行。
  yield* take(buffer);
  yield* take('');
}

/** 上游在回复途中报告的错误。 */
export class UpstreamError extends Error {}

function throwIfError(event: Json): void {
  const error = object(event.error);
  if (event.error)
    throw new UpstreamError(string(error.message) || string(event.error) || '未知错误');
}

export async function* readChat(events: AsyncIterable<Json>, target: Target): AsyncGenerator<Part> {
  interface Call {
    index: unknown;
    id: string;
    name: string;
    input: string;
    extra?: unknown;
  }
  const calls: Call[] = [];
  let finish = '';
  let usage: Json = {};
  for await (const event of events) {
    throwIfError(event);
    if (event.usage) usage = object(event.usage);
    const [choice] = list(event.choices);
    if (!choice) continue;
    if (choice.finish_reason) finish = string(choice.finish_reason);
    const delta = object(choice.delta);
    // DeepSeek、Kimi、GLM 和 Qwen 用 reasoning_content，OpenRouter 用 reasoning。
    if (delta.reasoning_content) {
      const signature = signatureOf(target);
      yield { type: 'thinking', text: string(delta.reasoning_content), signature };
    } else if (typeof delta.reasoning === 'string' && delta.reasoning) {
      yield { type: 'thinking', text: delta.reasoning };
    }
    const text = blocks(delta.content ?? '')
      .map((block) => string(block.text))
      .join('');
    if (text) yield { type: 'text', text };
    for (const piece of list(delta.tool_calls)) {
      const { name, arguments: input } = object(piece.function);
      // Gemini 曾经不给 index，那时每段都是一个完整的新调用。
      let call =
        piece.index === undefined
          ? piece.id
            ? calls.find((one) => one.id === piece.id)
            : calls.at(-1)
          : calls.find((one) => one.index === piece.index);
      if (!call) {
        call = { index: piece.index, id: string(piece.id), name: '', input: '' };
        calls.push(call);
      }
      if (name) call.name = string(name);
      call.input += string(input);
      if (piece.extra_content) call.extra = piece.extra_content;
    }
  }
  // 没有结束标记说明连接断了，报错让 Claude Code 重试。
  if (!finish) throw new UpstreamError('回复没有传完，连接中断了');
  for (const call of calls) {
    const id = call.id || `call_${crypto.randomUUID().replaceAll('-', '')}`;
    if (call.extra) target.memory.set(`${target.scope}:${id}`, call.extra);
    yield { type: 'tool', id, name: call.name, input: call.input };
  }
  yield {
    type: 'end',
    reason:
      finish === 'length' ? 'max_tokens' : finish === 'content_filter' ? 'refusal' : 'end_turn',
    usage: {
      input: number(usage.prompt_tokens),
      cached: number(object(usage.prompt_tokens_details).cached_tokens),
      output: number(usage.completion_tokens),
    },
  };
}

export async function* readResponses(
  events: AsyncIterable<Json>,
  target: Target,
): AsyncGenerator<Part> {
  let reasoning: Json[] = [];
  let summary: unknown;
  for await (const event of events) {
    const item = object(event.item);
    switch (event.type) {
      case 'response.output_text.delta':
      case 'response.refusal.delta':
        yield { type: 'text', text: string(event.delta) };
        break;
      case 'response.reasoning_summary_text.delta':
      case 'response.reasoning_text.delta': {
        // 摘要分成几段，段与段之间没有换行。
        const part = `${event.item_id}/${event.summary_index ?? event.content_index}`;
        const gap = summary !== undefined && summary !== part ? '\n\n' : '';
        summary = part;
        yield { type: 'thinking', text: gap + string(event.delta) };
        break;
      }
      case 'response.output_item.done':
        if (item.type === 'reasoning') reasoning.push(item);
        if (item.type === 'function_call') {
          const id = string(item.call_id);
          if (reasoning.length > 0) target.memory.set(`${target.scope}:${id}`, reasoning);
          reasoning = [];
          yield { type: 'tool', id, name: string(item.name), input: string(item.arguments) };
        }
        break;
      case 'response.completed':
      case 'response.incomplete': {
        const response = object(event.response);
        const usage = object(response.usage);
        const why = object(response.incomplete_details).reason;
        yield {
          type: 'end',
          reason:
            why === 'max_output_tokens'
              ? 'max_tokens'
              : why === 'content_filter'
                ? 'refusal'
                : 'end_turn',
          usage: {
            input: number(usage.input_tokens),
            cached: number(object(usage.input_tokens_details).cached_tokens),
            output: number(usage.output_tokens),
          },
        };
        return;
      }
      case 'response.failed':
        throwIfError(object(event.response));
        throw new UpstreamError('请求失败');
      case 'error':
        throw new UpstreamError(
          string(event.message) || string(object(event.error).message) || '请求失败',
        );
    }
  }
  throw new UpstreamError('回复没有传完，连接中断了');
}

/** 把各段写成 Messages 格式的流式事件。 */
export async function* toMessageEvents(
  parts: AsyncIterable<Part>,
  model: string,
): AsyncGenerator<Json & { type: string }> {
  yield {
    type: 'message_start',
    message: {
      id: `msg_${crypto.randomUUID().replaceAll('-', '')}`,
      type: 'message',
      role: 'assistant',
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0 },
    },
  };
  let index = 0;
  let writing: 'text' | 'thinking' | null = null;
  let signature = '';
  let usedTool = false;
  for await (const part of parts) {
    if (writing && part.type !== writing) {
      if (writing === 'thinking') {
        const delta = { type: 'signature_delta', signature };
        yield { type: 'content_block_delta', index, delta };
      }
      yield { type: 'content_block_stop', index };
      index += 1;
      writing = null;
    }
    if (part.type === 'thinking') {
      if (!writing) {
        const block = { type: 'thinking', thinking: '', signature: '' };
        yield { type: 'content_block_start', index, content_block: block };
      }
      writing = 'thinking';
      signature = part.signature ?? DISPLAY_ONLY;
      const delta = { type: 'thinking_delta', thinking: part.text };
      yield { type: 'content_block_delta', index, delta };
    } else if (part.type === 'text') {
      if (!writing) {
        yield { type: 'content_block_start', index, content_block: { type: 'text', text: '' } };
      }
      writing = 'text';
      yield { type: 'content_block_delta', index, delta: { type: 'text_delta', text: part.text } };
    } else if (part.type === 'tool') {
      usedTool = true;
      const { id, name } = part;
      yield {
        type: 'content_block_start',
        index,
        content_block: { type: 'tool_use', id, name, input: {} },
      };
      yield {
        type: 'content_block_delta',
        index,
        delta: { type: 'input_json_delta', partial_json: part.input || '{}' },
      };
      yield { type: 'content_block_stop', index };
      index += 1;
    } else {
      const { input, cached, output } = part.usage;
      yield {
        type: 'message_delta',
        delta: { stop_reason: usedTool ? 'tool_use' : part.reason, stop_sequence: null },
        usage: {
          input_tokens: Math.max(0, input - cached),
          cache_read_input_tokens: cached,
          output_tokens: output,
        },
      };
      yield { type: 'message_stop' };
    }
  }
}

/** 不用流式时，把事件合成一条完整的消息。 */
export async function toMessage(events: AsyncIterable<Json & { type: string }>): Promise<Json> {
  let message: Json = {};
  const content: Json[] = [];
  for await (const event of events) {
    const block = content.at(-1);
    const delta = object(event.delta);
    if (event.type === 'message_start') message = object(event.message);
    else if (event.type === 'content_block_start') content.push({ ...object(event.content_block) });
    else if (event.type === 'content_block_delta' && block) {
      if (delta.type === 'text_delta') block.text = string(block.text) + string(delta.text);
      else if (delta.type === 'thinking_delta')
        block.thinking = string(block.thinking) + string(delta.thinking);
      else if (delta.type === 'signature_delta') block.signature = delta.signature;
      else block.input = JSON.parse(string(delta.partial_json));
    } else if (event.type === 'message_delta') {
      message = { ...message, ...delta, usage: event.usage };
    }
  }
  return { ...message, content };
}
