import { type ReplayMemory, UpstreamError } from './convert';

/*
 * 有的代理只会用 OpenAI 的 chat 格式。这里把它的请求换成 Messages 格式，
 * 再把 Messages 的流式事件换回去，中间沿用同一套转发。
 */

type Json = Record<string, unknown>;

const object = (value: unknown): Json =>
  value && typeof value === 'object' ? (value as Json) : {};
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(object) : []);
const string = (value: unknown): string => (typeof value === 'string' ? value : '');
const number = (value: unknown): number => (typeof value === 'number' ? value : 0);

/** Messages 格式必须写明上限。 */
const MAX_TOKENS = 16_000;
const CACHE = { cache_control: { type: 'ephemeral' } };

function parseArguments(text: unknown): Json {
  try {
    return object(JSON.parse(string(text) || '{}'));
  } catch {
    return {};
  }
}

function toBlocks(content: unknown): Json[] {
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
  return list(content).flatMap((part): Json[] => {
    if (part.type === 'text') return part.text ? [{ type: 'text', text: part.text }] : [];
    const url = string(object(part.image_url).url);
    if (!url) return [];
    const [, media_type, data] = /^data:([^;,]+);base64,(.+)$/s.exec(url) ?? [];
    const source = data ? { type: 'base64', media_type, data } : { type: 'url', url };
    return [{ type: 'image', source }];
  });
}

/** `scope` 区分供应商和模型，它们的思考内容不能混用。 */
export function fromChatRequest(body: Json, scope: string, memory: ReplayMemory): Json {
  const system: Json[] = [];
  const messages: { role: string; content: Json[] }[] = [];
  const add = (role: string, content: Json[]) => {
    if (content.length === 0) return;
    const last = messages.at(-1);
    // Messages 格式要求同一次的工具结果放在一条消息里。
    if (last?.role === role) last.content.push(...content);
    else messages.push({ role, content });
  };
  for (const message of list(body.messages)) {
    const content = toBlocks(message.content);
    if (message.role === 'system' || message.role === 'developer') {
      if (messages.length === 0) system.push(...content);
      else add('user', content);
    } else if (message.role === 'tool') {
      add('user', [{ type: 'tool_result', tool_use_id: message.tool_call_id, content }]);
    } else if (message.role === 'assistant') {
      const calls = list(message.tool_calls).map((call) => ({
        type: 'tool_use',
        id: call.id,
        name: object(call.function).name,
        input: parseArguments(object(call.function).arguments),
      }));
      // 对方不会把思考内容带回来，从记下来的里面补。
      const thinking = calls[0] && memory.get(`${scope}:thinking:${calls[0].id}`);
      add('assistant', [...list(thinking), ...content, ...calls]);
    } else {
      add('user', content);
    }
  }
  // 从这里往前的内容下一次可以用缓存，便宜很多。
  for (const blocks of [system, messages.at(-1)?.content]) {
    const last = blocks?.at(-1);
    if (last) Object.assign(last, CACHE);
  }

  const tools = list(body.tools).map(({ function: tool }) => ({
    name: object(tool).name,
    description: object(tool).description,
    input_schema: object(tool).parameters ?? { type: 'object', properties: {} },
  }));
  const wanted = object(object(body.tool_choice).function).name;
  const choice = wanted
    ? { type: 'tool', name: wanted }
    : { required: { type: 'any' }, none: { type: 'none' } }[string(body.tool_choice)];
  const schema = object(object(body.response_format).json_schema).schema;
  return {
    model: body.model,
    max_tokens: number(body.max_tokens) || number(body.max_completion_tokens) || MAX_TOKENS,
    stream: true,
    messages,
    ...(system.length > 0 ? { system } : {}),
    ...(tools.length > 0 ? { tools } : {}),
    ...(tools.length > 0 && choice ? { tool_choice: choice } : {}),
    ...(schema ? { output_config: { format: { type: 'json_schema', schema } } } : {}),
  };
}

const FINISH: Record<string, string> = {
  tool_use: 'tool_calls',
  max_tokens: 'length',
  refusal: 'content_filter',
};

export async function* toChatChunks(
  events: AsyncIterable<Json>,
  model: string,
  scope: string,
  memory: ReplayMemory,
): AsyncGenerator<Json> {
  const base = {
    id: `chatcmpl-${crypto.randomUUID()}`,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model,
  };
  const chunk = (delta: Json, finish_reason: string | null = null) => ({
    ...base,
    choices: [{ index: 0, delta, finish_reason }],
  });
  const thinking: Json[] = [];
  let usage: Json = {};
  let tool = -1;
  let finish = 'stop';
  let done = false;
  yield chunk({ role: 'assistant', content: '' });
  for await (const event of events) {
    const delta = object(event.delta);
    switch (event.type) {
      case 'message_start':
        usage = object(object(event.message).usage);
        break;
      case 'content_block_start': {
        const block = object(event.content_block);
        if (block.type === 'thinking' || block.type === 'redacted_thinking') {
          thinking.push({ ...block });
        } else if (block.type === 'text' && block.text) {
          yield chunk({ content: block.text });
        } else if (block.type === 'tool_use') {
          tool += 1;
          if (tool === 0 && thinking.length > 0) {
            memory.set(`${scope}:thinking:${block.id}`, thinking);
          }
          const call = { name: block.name, arguments: '' };
          yield chunk({
            tool_calls: [{ index: tool, id: block.id, type: 'function', function: call }],
          });
        }
        break;
      }
      case 'content_block_delta': {
        const thought = thinking.at(-1);
        if (delta.type === 'text_delta') yield chunk({ content: delta.text });
        else if (delta.type === 'input_json_delta') {
          const call = { arguments: delta.partial_json };
          yield chunk({ tool_calls: [{ index: tool, function: call }] });
        } else if (thought && delta.type === 'thinking_delta') {
          thought.thinking = string(thought.thinking) + string(delta.thinking);
          yield chunk({ reasoning_content: delta.thinking });
        } else if (thought && delta.type === 'signature_delta') {
          thought.signature = string(thought.signature) + string(delta.signature);
        }
        break;
      }
      case 'message_delta':
        usage = { ...usage, ...object(event.usage) };
        finish = FINISH[string(delta.stop_reason)] ?? 'stop';
        break;
      case 'message_stop':
        done = true;
        break;
      case 'error':
        throw new UpstreamError(string(object(event.error).message) || '模型接口报错');
    }
  }
  if (!done) throw new UpstreamError('回复没有传完，连接中断了');
  yield chunk({}, finish);
  const cached = number(usage.cache_read_input_tokens);
  const prompt = number(usage.input_tokens) + cached + number(usage.cache_creation_input_tokens);
  const completion = number(usage.output_tokens);
  yield {
    ...base,
    choices: [],
    usage: {
      prompt_tokens: prompt,
      completion_tokens: completion,
      total_tokens: prompt + completion,
      prompt_tokens_details: { cached_tokens: cached },
    },
  };
}

/** 不用流式时，把各段合成一个完整的回复。 */
export async function toChatCompletion(chunks: AsyncIterable<Json>): Promise<Json> {
  let result: Json = {};
  let content = '';
  let reasoning = '';
  let finish_reason: unknown = 'stop';
  const calls: Json[] = [];
  for await (const { choices, usage, ...base } of chunks) {
    result = { ...base, object: 'chat.completion', ...(usage ? { usage } : {}) };
    const [choice] = list(choices);
    if (!choice) continue;
    finish_reason = choice.finish_reason ?? finish_reason;
    const delta = object(choice.delta);
    content += string(delta.content);
    reasoning += string(delta.reasoning_content);
    for (const { index, ...call } of list(delta.tool_calls)) {
      const { function: previous } = object(calls[number(index)]);
      const { function: next } = call;
      const text = string(object(previous).arguments) + string(object(next).arguments);
      calls[number(index)] = {
        ...calls[number(index)],
        ...call,
        function: { ...object(previous), ...object(next), arguments: text },
      };
    }
  }
  const message = {
    role: 'assistant',
    content: content || null,
    ...(reasoning ? { reasoning_content: reasoning } : {}),
    ...(calls.length > 0 ? { tool_calls: calls } : {}),
  };
  return { ...result, choices: [{ index: 0, message, finish_reason }] };
}
