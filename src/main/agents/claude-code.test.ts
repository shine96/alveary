import { describe, expect, it } from 'vitest';
import { environment } from './claude-code';

const gateway = { url: 'http://127.0.0.1:1', token: 'temporary', official: false };

describe('environment', () => {
  it('hides the real key and other provider settings from the agent', () => {
    const base = {
      PATH: '/bin',
      NO_PROXY: 'corp',
      ANTHROPIC_API_KEY: 'real',
      CLAUDE_CODE_USE_BEDROCK: '1',
    };
    const env = environment(gateway, 'glm', base);
    expect(Object.values(env)).not.toContain('real');
    expect(env.CLAUDE_CODE_USE_BEDROCK).toBeUndefined();
    expect(env).toMatchObject({
      PATH: '/bin',
      NO_PROXY: 'corp,127.0.0.1',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:1',
      ANTHROPIC_AUTH_TOKEN: 'temporary',
      ANTHROPIC_DEFAULT_HAIKU_MODEL: 'glm',
      CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS: '1',
    });
    expect(base.ANTHROPIC_API_KEY).toBe('real');
  });

  it('keeps everything as is without a provider', () => {
    const base = { ANTHROPIC_API_KEY: 'own' };
    expect(environment(undefined, 'opus', base)).toBe(base);
  });
});
