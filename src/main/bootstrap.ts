import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import { CodeStore, readAppInfo } from './updates/code-store';

/**
 * 启动程序：选出最新可用的应用代码再运行。它只随完整安装包更新，要保持很小。
 * 改了这个文件或 code-store.ts，下一版会自动改用完整安装包。
 */
function chooseCode(): { store: CodeStore; root: string } | null {
  if (!app.isPackaged) return null;
  try {
    const store = new CodeStore(
      join(app.getPath('userData'), 'code'),
      readAppInfo(dirname(import.meta.dirname)),
    );
    const root = store.choose();
    return root ? { store, root } : null;
  } catch (error) {
    console.error('Failed to choose the app code', error);
    return null;
  }
}

// 先拿到锁再选代码：重复打开应用时第二个进程会马上退出，不能算成一次启动失败。
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  const chosen = chooseCode();
  if (!chosen) {
    await import('./index');
  } else {
    try {
      await import(pathToFileURL(join(chosen.root, 'main', 'index.js')).href);
    } catch (error) {
      console.error('The downloaded code does not start', error);
      chosen.store.fail();
      app.relaunch();
      app.exit(1);
    }
  }
}
