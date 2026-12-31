import { type ChildProcess, spawn } from 'node:child_process';

/** 结束一个进程和它启动的全部进程。启动时要用 `detached`（Windows 除外）。 */
export function killTree(child: ChildProcess, signal: NodeJS.Signals = 'SIGTERM'): void {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    }).on('error', () => child.kill());
    return;
  }
  const group = -child.pid;
  const send = (sent: NodeJS.Signals) => {
    try {
      process.kill(group, sent);
    } catch {
      // 已经结束了。
    }
  };
  // 发信号的瞬间刚启动的子进程会漏掉它，所以主进程退出后再清一次。
  if (child.exitCode === null && child.signalCode === null) {
    child.once('exit', () => send('SIGKILL'));
  }
  send(signal);
}

/** 先请它自己退出，来不及再强制结束。返回时已经退出。 */
export async function stopTree(child: ChildProcess, graceMs = 5000): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((done) => child.once('exit', () => done()));
  killTree(child);
  const force = setTimeout(() => killTree(child, 'SIGKILL'), graceMs);
  await exited;
  clearTimeout(force);
}
