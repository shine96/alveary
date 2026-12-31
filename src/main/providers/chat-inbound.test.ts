import { describe, expect, it } from 'vitest';
import { fromChatRequest, toChatChunks, toChatCompletion } from './chat-inbound';
import { ReplayMemory } from './convert';

type Json = Record<string, unknown>;
async function* stream(events: Json[]): AsyncGenerator<Json> {
  yield* events;
}
const call = (id: string, args: string) => ({
  id,
  type: 'function',
  function: { name: 'terminal', arguments: args },
});

describe('OpenAI requests from agents', () => {
  it('turns a conversation with tools into a Messages request', () => {
    const request = fromChatRequest(
      {
        messages: [
          { role: 'system', content: 'You are Scout.' },
          { role: 'user', content: 'hi' },
          { role: 'assistant', content: null, tool_calls: [call('a', '{"x":1}'), call('b', '')] },
          { role: 'tool', tool_call_id: 'a', content: 'one' },
          { role: 'tool', tool_call_id: 'b', content: 'two' },
          {
            role: 'user',
            content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }],
          },
        ],
        tools: [
          { type: 'function', function: { name: 'terminal', parameters: { type: 'object' } } },
        ],
        tool_choice: 'required',
      },
      's',
      new ReplayMemory(),
    );
    expect(request).toMatchObject({
      system: [{ text: 'You are Scout.' }],
      tools: [{ name: 'terminal', input_schema: { type: 'object' } }],
      tool_choice: { type: 'any' },
      messages: [
        { role: 'user', content: [{ text: 'hi' }] },
        {
          role: 'assistant',
          content: [
            { type: 'tool_use', id: 'a', input: { x: 1 } },
            { type: 'tool_use', id: 'b', input: {} },
          ],
        },
        {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'a', content: [{ text: 'one' }] },
            { type: 'tool_result', tool_use_id: 'b' },
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
          ],
        },
      ],
    });
  });

  const events: Json[] = [
    { type: 'message_start', message: { usage: { input_tokens: 3, cache_read_input_tokens: 4 } } },
    { type: 'content_block_start', content_block: { type: 'thinking', thinking: '' } },
    { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hmm' } },
    { type: 'content_block_delta', delta: { type: 'signature_delta', signature: 'sig' } },
    { type: 'content_block_stop' },
    { type: 'content_block_start', content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: 'ok' } },
    { type: 'content_block_start', content_block: { type: 'tool_use', id: 'a', name: 'terminal' } },
    { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{"x"' } },
    { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: ':1}' } },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 5 } },
    { type: 'message_stop' },
  ];

  it('turns the reply back and gives the thinking back with the next request', async () => {
    const memory = new ReplayMemory();
    const reply = await toChatCompletion(toChatChunks(stream(events), 'm', 's', memory));
    expect(reply).toMatchObject({
      object: 'chat.completion',
      model: 'm',
      usage: { prompt_tokens: 7, completion_tokens: 5, total_tokens: 12 },
      choices: [
        {
          finish_reason: 'tool_calls',
          message: { content: 'ok', reasoning_content: 'hmm', tool_calls: [call('a', '{"x":1}')] },
        },
      ],
    });
    const messages = [{ role: 'assistant', content: 'ok', tool_calls: [call('a', '{"x":1}')] }];
    const content = (scope: string) =>
      (fromChatRequest({ messages }, scope, memory).messages as Json[])[0]?.content;
    expect((content('s') as Json[])[0]).toEqual({
      type: 'thinking',
      thinking: 'hmm',
      signature: 'sig',
    });
    // 换了模型就不能带，签名不对会报错。
    expect((content('other') as Json[])[0]?.type).toBe('text');
  });

  it('fails when the reply is cut off or the provider reports an error', async () => {
    const run = (list: Json[]) =>
      toChatCompletion(toChatChunks(stream(list), 'm', 's', new ReplayMemory()));
    await expect(run(events.slice(0, -1))).rejects.toThrow('没有传完');
    await expect(run([{ type: 'error', error: { message: 'busy' } }])).rejects.toThrow('busy');
  });
});
