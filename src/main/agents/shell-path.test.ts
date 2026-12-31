import { describe, expect, it } from 'vitest';
import { parseEnvironment, parseRegistry } from './shell-path';

describe('shell path', () => {
  it.skipIf(process.platform === 'win32')('ignores what startup scripts print', () => {
    const text = 'Welcome!\nHOME=/home/me\nPATH=/a/bin:/b c/bin::relative\nSHLVL=1\n';
    expect(parseEnvironment(text)).toEqual(['/a/bin', '/b c/bin']);
    expect(parseEnvironment('zsh: command not found')).toEqual([]);
  });

  it('expands variables in the Windows registry', () => {
    const text =
      '\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\bin;C:\\Program Files\\x;%NOPE%\\y;\r\n\r\n';
    expect(parseRegistry(text, { UserProfile: 'C:\\Users\\me' })).toEqual([
      'C:\\Users\\me\\bin',
      'C:\\Program Files\\x',
      '%NOPE%\\y',
    ]);
    expect(parseRegistry('ERROR: not found', {})).toEqual([]);
  });
});
