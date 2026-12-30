import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CodeStore, sameMainCode } from './code-store';

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'alveary-code-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const open = (version = '0.0.0004', shell = 'shell-a') =>
  new CodeStore(join(folder, 'code'), { version, shell });

function stage(store: CodeStore, version: string): string {
  const file = join(folder, 'download.bin');
  writeFileSync(file, version);
  return store.stage(file, version, createHash('sha256').update(version).digest('hex'));
}

/** 下载、启动并成功显示界面。 */
function run(version: string): void {
  stage(open(), version);
  const store = open();
  store.choose();
  store.confirm(version);
}

describe('CodeStore', () => {
  it('uses the built-in code until something newer is staged', () => {
    expect(open().choose()).toBeNull();
    const root = stage(open(), '0.0.0005');
    expect(open().choose()).toBe(root);
  });

  it('returns to the previous code after two starts without an interface', () => {
    run('0.0.0005');
    const broken = stage(open(), '0.0.0006');
    expect(open().choose()).toBe(broken);
    expect(open().choose()).toBe(broken);
    const store = open();
    expect(store.choose()).toBe(store.rootOf('0.0.0005'));
    expect(store.failedVersion).toBe('0.0.0006');
  });

  it('never gives up on code that has worked', () => {
    run('0.0.0005');
    for (let start = 0; start < 5; start += 1) expect(open().choose()).not.toBeNull();
  });

  it('does not confirm a version that is only staged', () => {
    const store = open();
    stage(store, '0.0.0005');
    store.confirm('0.0.0004');
    open().choose();
    open().choose();
    expect(open().choose()).toBeNull();
  });

  it('ignores a damaged file but allows downloading it again', () => {
    stage(open(), '0.0.0005');
    writeFileSync(join(folder, 'code', '0.0.0005.asar'), 'damaged');
    const store = open();
    expect(store.choose()).toBeNull();
    expect(store.failedVersion).toBeNull();
  });

  it('drops the code when a full installer brought something newer or another shell', () => {
    run('0.0.0005');
    expect(open('0.0.0006').choose()).toBeNull();
    run('0.0.0005');
    const store = open('0.0.0004', 'shell-b');
    expect(store.choose()).toBeNull();
    store.cleanUp();
    expect(readdirSync(join(folder, 'code'))).toEqual(['state.json']);
  });

  it('starts with the built-in code when the state is unreadable or points elsewhere', () => {
    mkdirSync(join(folder, 'code'));
    const path = join(folder, 'code', 'state.json');
    writeFileSync(path, '{');
    expect(open().choose()).toBeNull();
    const active = { version: '../../evil', sha256: '', confirmed: true, attempts: 0 };
    writeFileSync(path, JSON.stringify({ shell: 'shell-a', active, previous: null, failed: null }));
    expect(open().choose()).toBeNull();
  });
});

describe('sameMainCode', () => {
  it('only looks at the main process and preload', () => {
    const [left, right] = [join(folder, 'left'), join(folder, 'right')];
    for (const name of ['main', 'preload', 'renderer']) {
      mkdirSync(join(left, name), { recursive: true });
      writeFileSync(join(left, name, 'index.js'), 'one');
    }
    cpSync(left, right, { recursive: true });
    writeFileSync(join(right, 'renderer', 'index.js'), 'two');
    expect(sameMainCode(left, right)).toBe(true);
    writeFileSync(join(right, 'preload', 'index.js'), 'two');
    expect(sameMainCode(left, right)).toBe(false);
  });
});
