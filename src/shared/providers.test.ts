import { describe, expect, it } from 'vitest';
import { modelRef, parseModelRef } from './providers';

describe('parseModelRef', () => {
  it('splits the provider from the model', () => {
    expect(parseModelRef(modelRef('openrouter', 'qwen/coder:free'))).toEqual({
      providerId: 'openrouter',
      model: 'qwen/coder:free',
    });
  });

  it('sends model ids from older versions to magpie', () => {
    expect(parseModelRef('deepseek/chat')).toEqual({
      providerId: 'magpie',
      model: 'deepseek/chat',
    });
    expect(parseModelRef('a/b:free')).toEqual({ providerId: 'magpie', model: 'a/b:free' });
  });

  it('leaves the default model and Claude aliases to Claude Code', () => {
    for (const ref of ['', 'opus', 'claude-opus-5-6', 'opus[1m]']) {
      expect(parseModelRef(ref)).toBeNull();
    }
  });
});
