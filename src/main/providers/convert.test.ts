import { describe, expect, it } from 'vitest';
import {
  dropConvertedThinking,
  type Part,
  ReplayMemory,
  readChat,
  readEvents,
  readResponses,
  type Target,
  toChatRequest,
  toMessage,
  toMessageEvents,
  toResponsesRequest,
} from './convert';

const target = (extra: Partial<Target> = {}): Target => ({
  vendor: 'custom',
  model: 'm',
  scope: 'p:m',
  memory: new ReplayMemory(),
  ...extra,
});
const collect = async (parts: AsyncIterable<Part>) => {
  const all: Part[] = [];
  for await (const part of parts) all.push(part);
  return all;
};
async function* stream<Item>(...items: Item[]) {
  yield* items;
}
const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA' } };
const conversation = {
  system: [
    { type: 'text', text: 'x-anthropic-billing-header: a' },
    { type: 'text', text: 'Be brief', cache_control: { type: 'ephemeral' } },
  ],
  messages: [
    { role: 'user', content: [{ type: 'text', text: 'hi' }, image] },
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '…', signature: 's' },
        { type: 'text', text: 'ok' },
        { type: 'tool_use', id: 'c1', name: 'Read', input: { a: 1 } },
        { type: 'tool_use', id: 'c2', name: 'Read', input: {} },
      ],
    },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'c1', content: [{ type: 'text', text: 'one' }, image] },
        { type: 'tool_result', tool_use_id: 'c2', content: 'bad', is_error: true },
        { type: 'text', text: 'next' },
      ],
    },
    { role: 'system', content: 'note' },
  ],
  tools: [
    {
      name: 'Read',
      description: 'd',
      input_schema: {
        $schema: 'x',
        type: 'object',
        additionalProperties: false,
        properties: { additionalProperties: { type: 'string' } },
      },
    },
    { type: 'web_search_20250305', name: 'web_search' },
  ],
};

describe('toChatRequest', () => {
  it('keeps tool results right after their calls', () => {
    const body = toChatRequest(conversation, target({ effort: 'max' })) as {
      messages: Record<string, unknown>[];
    };
    expect(body.messages.map((message) => message.role)).toEqual([
      'system',
      'user',
      'assistant',
      'tool',
      'tool',
      'user',
      'user',
    ]);
    expect(body.messages[0]).toEqual({ role: 'system', content: 'Be brief' });
    expect(body.messages[2]).toMatchObject({
      content: 'ok',
      tool_calls: [{ id: 'c1', function: { name: 'Read', arguments: '{"a":1}' } }, { id: 'c2' }],
    });
    expect(body.messages[4]).toMatchObject({ tool_call_id: 'c2', content: 'Error: bad' });
    expect(body.messages[5]?.content).toMatchObject([
      { image_url: { url: 'data:image/png;base64,AA' } },
      { text: 'next' },
    ]);
    expect(body).toMatchObject({ reasoning_effort: 'high' });
  });

  it('drops schema keywords but not parameters with the same name', () => {
    const { tools } = toChatRequest(conversation, target());
    expect(tools).toEqual([
      {
        type: 'function',
        function: {
          name: 'Read',
          description: 'd',
          parameters: { type: 'object', properties: { additionalProperties: { type: 'string' } } },
        },
      },
    ]);
  });

  it('returns Gemini signatures, or the documented placeholder without one', () => {
    const google = target({ vendor: 'google' });
    const calls = () => {
      const { messages } = toChatRequest(conversation, google) as {
        messages: { tool_calls?: unknown[] }[];
      };
      return messages[2]?.tool_calls;
    };
    expect(calls()).toMatchObject([
      { extra_content: { google: { thought_signature: 'skip_thought_signature_validator' } } },
      { id: 'c2' },
    ]);
    google.memory.set('p:m:c1', { google: { thought_signature: 'sig' } });
    expect(calls()).toMatchObject([
      { extra_content: { google: { thought_signature: 'sig' } } },
      {},
    ]);
  });
});

describe('toResponsesRequest', () => {
  it('replays reasoning before the call it belongs to', () => {
    const options = target({ effort: 'xhigh' });
    options.memory.set('p:m:c1', [{ type: 'reasoning', encrypted_content: 'e' }]);
    const body = toResponsesRequest(conversation, options) as { input: Record<string, unknown>[] };
    expect(body).toMatchObject({
      instructions: 'Be brief',
      store: false,
      reasoning: { effort: 'xhigh' },
    });
    expect(body.input.map((item) => item.type ?? item.role)).toEqual([
      'user',
      'assistant',
      'reasoning',
      'function_call',
      'function_call',
      'function_call_output',
      'function_call_output',
      'user',
      'developer',
    ]);
    expect(body.input[5]?.output).toMatchObject([{ text: 'one\n[图片]' }, { type: 'input_image' }]);
  });
});

describe('readEvents', () => {
  it('handles split chunks, multi-byte characters and a missing last newline', async () => {
    const bytes = new TextEncoder().encode(
      ': hi\n\ndata: {"a":"蜂"}\r\n\r\ndata: [DONE]\n\ndata: {"b":1}',
    );
    const single = stream(...[...bytes].map((byte) => Uint8Array.of(byte)));
    const all = [];
    for await (const event of readEvents(single)) all.push(event);
    expect(all).toEqual([{ a: '蜂' }, { b: 1 }]);
  });
});

describe('readChat', () => {
  const call = (tool: object) => ({ choices: [{ delta: { tool_calls: [tool] } }] });

  it('joins split tool calls and remembers extra content', async () => {
    const options = target();
    const parts = await collect(
      readChat(
        stream<Record<string, unknown>>(
          { choices: [{ delta: { content: 'hi' } }] },
          call({ index: 0, id: 'a', function: { name: 'F', arguments: '{"x"' }, extra_content: 1 }),
          call({ index: 0, function: { arguments: ':1}' } }),
          { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
          {
            choices: [],
            usage: {
              prompt_tokens: 9,
              completion_tokens: 2,
              prompt_tokens_details: { cached_tokens: 4 },
            },
          },
        ),
        options,
      ),
    );
    expect(parts).toEqual([
      { type: 'text', text: 'hi' },
      { type: 'tool', id: 'a', name: 'F', input: '{"x":1}' },
      { type: 'end', reason: 'end_turn', usage: { input: 9, cached: 4, output: 2 } },
    ]);
    expect(options.memory.get('p:m:a')).toBe(1);
  });

  it('hands thinking to Claude Code and gets it back for the same model only', async () => {
    const options = target();
    const parts = readChat(
      stream<Record<string, unknown>>(
        { choices: [{ delta: { reasoning_content: 'let ' } }] },
        { choices: [{ delta: { reasoning_content: 'me see' } }] },
        call({ index: 0, id: 'a', function: { name: 'F', arguments: '{}' } }),
        { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
      ),
      options,
    );
    const { role, content } = await toMessage(toMessageEvents(parts, 'm'));
    expect(content).toMatchObject([{ type: 'thinking', thinking: 'let me see' }, { id: 'a' }]);
    const body = { messages: [{ role, content }] };
    expect(toChatRequest(body, options).messages).toMatchObject([
      { reasoning_content: 'let me see', tool_calls: [{ id: 'a' }] },
    ]);
    const other = toChatRequest(body, target({ scope: 'q:m' }));
    expect(JSON.stringify(other)).not.toContain('let me see');
    expect(dropConvertedThinking(body).messages).toMatchObject([{ content: [{ id: 'a' }] }]);
    expect(dropConvertedThinking(conversation).messages).toEqual(conversation.messages);
  });

  it('only shows thinking that does not need to be sent back', async () => {
    const delta = { reasoning: 'hm', reasoning_details: [{ text: 'hm' }] };
    const parts = readChat(
      stream<Record<string, unknown>>(
        { choices: [{ delta }] },
        { choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }] },
      ),
      target(),
    );
    const message = await toMessage(toMessageEvents(parts, 'm'));
    expect(message.content).toMatchObject([{ thinking: 'hm' }, { text: 'x' }]);
    expect(JSON.stringify(toChatRequest({ messages: [message] }, target()))).not.toContain('hm');
  });

  it('separates calls that come without an index', async () => {
    const parts = await collect(
      readChat(
        stream<Record<string, unknown>>(
          call({ id: 'a', function: { name: 'F', arguments: '{}' } }),
          call({ id: 'b', function: { name: 'G', arguments: '{}' } }),
          { choices: [{ delta: {}, finish_reason: 'stop' }] },
        ),
        target(),
      ),
    );
    expect(parts.filter((part) => part.type === 'tool')).toMatchObject([{ id: 'a' }, { id: 'b' }]);
  });

  it('fails when the reply is cut off or reports an error', async () => {
    const cut = readChat(stream({ choices: [{ delta: { content: 'h' } }] }), target());
    await expect(collect(cut)).rejects.toThrow('没有传完');
    const failed = readChat(stream({ error: { message: 'boom' } }), target());
    await expect(collect(failed)).rejects.toThrow('boom');
  });
});

describe('readResponses', () => {
  it('reads text, calls and reasoning', async () => {
    const options = target();
    const reasoning = { type: 'reasoning', encrypted_content: 'e' };
    const parts = await collect(
      readResponses(
        stream<Record<string, unknown>>(
          { type: 'response.output_text.delta', delta: 'hi' },
          { type: 'response.output_item.done', item: reasoning },
          {
            type: 'response.output_item.done',
            item: { type: 'function_call', call_id: 'c', name: 'F', arguments: '{}' },
          },
          {
            type: 'response.completed',
            response: { usage: { input_tokens: 5, output_tokens: 1 } },
          },
        ),
        options,
      ),
    );
    expect(parts.map((part) => part.type)).toEqual(['text', 'tool', 'end']);
    expect(options.memory.get('p:m:c')).toEqual([reasoning]);
  });

  it('reads reasoning summaries as separate paragraphs', async () => {
    const delta = (summary_index: number, text: string) => ({
      type: 'response.reasoning_summary_text.delta',
      item_id: 'r',
      summary_index,
      delta: text,
    });
    const parts = await collect(
      readResponses(
        stream<Record<string, unknown>>(delta(0, 'a'), delta(0, 'b'), delta(1, 'c'), {
          type: 'response.completed',
          response: {},
        }),
        target(),
      ),
    );
    expect(parts.map((part) => (part.type === 'thinking' ? part.text : ''))).toEqual([
      'a',
      'b',
      '\n\nc',
      '',
    ]);
  });

  it('reports failures', async () => {
    const failed = { type: 'response.failed', response: { error: { message: 'no quota' } } };
    await expect(collect(readResponses(stream(failed), target()))).rejects.toThrow('no quota');
    await expect(collect(readResponses(stream(), target()))).rejects.toThrow('没有传完');
  });
});

describe('toMessage', () => {
  it('builds the whole message', async () => {
    const parts = stream<Part>(
      { type: 'text', text: 'a' },
      { type: 'text', text: 'b' },
      { type: 'tool', id: 'c', name: 'F', input: '{"x":1}' },
      { type: 'end', reason: 'end_turn', usage: { input: 5, cached: 2, output: 1 } },
    );
    expect(await toMessage(toMessageEvents(parts, 'm'))).toMatchObject({
      role: 'assistant',
      stop_reason: 'tool_use',
      content: [
        { type: 'text', text: 'ab' },
        { type: 'tool_use', id: 'c', name: 'F', input: { x: 1 } },
      ],
      usage: { input_tokens: 3, cache_read_input_tokens: 2, output_tokens: 1 },
    });
  });
});
