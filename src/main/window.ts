import { dirname, join } from 'node:path';
import type { Theme } from '@shared/settings';
import { app, BrowserWindow, shell } from 'electron';

/** 首帧背景和 Windows 窗口按钮的颜色。与 tokens.css 的 --bg 和 --ink 保持一致。 */
const COLORS: Record<Theme, { background: string; ink: string }> = {
  paper: { background: '#FDFBF4', ink: '#2B2118' },
  cool: { background: '#FFFFFF', ink: '#15191A' },
  dark: { background: '#2B2118', ink: '#F7F1E6' },
};

function titleBarOverlay(theme: Theme) {
  const { background, ink } = COLORS[theme];
  // 顶栏高 44px，最下面 1px 是分隔线，不能盖住。
  return { color: background, symbolColor: ink, height: 43 };
}

/** Windows 的窗口按钮由系统画在顶栏里，换主题时要单独通知它。 */
export function applyTheme(theme: Theme): void {
  if (process.platform !== 'win32') return;
  for (const window of BrowserWindow.getAllWindows()) {
    window.setTitleBarOverlay(titleBarOverlay(theme));
  }
}

/** 界面所在的 out 文件夹。热更新只换界面时，会和主进程代码不在一处。 */
let interfaceRoot = dirname(import.meta.dirname);

function loadInterface(window: BrowserWindow): void {
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl && !app.isPackaged) void window.loadURL(devUrl);
  else void window.loadFile(join(interfaceRoot, 'renderer', 'index.html'));
}

/** 换成另一份界面，主进程和正在执行的 Bot 不受影响。 */
export function showInterface(root: string): void {
  interfaceRoot = root;
  for (const window of BrowserWindow.getAllWindows()) loadInterface(window);
}

export function createWindow(theme: Theme): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    show: false,
    title: 'Alveary',
    autoHideMenuBar: true,
    backgroundColor: COLORS[theme].background,
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 15 } }
      : {}),
    ...(process.platform === 'win32'
      ? { titleBarStyle: 'hidden' as const, titleBarOverlay: titleBarOverlay(theme) }
      : {}),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  window.once('ready-to-show', () => window.show());

  // 界面只加载自己的页面：不开新窗口，也不跳走。
  // 回答里的网页链接用系统浏览器打开。其他协议可能启动本机程序，一律不理。
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());

  loadInterface(window);

  return window;
}
