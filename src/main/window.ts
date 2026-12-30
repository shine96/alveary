import { join } from 'node:path';
import type { Theme } from '@shared/settings';
import { BrowserWindow } from 'electron';

/** 首帧背景，避免启动时闪白。与 tokens.css 的 --bg 保持一致。 */
const BACKGROUND: Record<Theme, string> = { paper: '#FDFBF4', cool: '#FFFFFF', dark: '#2B2118' };

export function createWindow(theme: Theme): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    show: false,
    title: 'Alveary',
    autoHideMenuBar: true,
    backgroundColor: BACKGROUND[theme],
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 15 } }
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
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) void window.loadURL(devUrl);
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'));

  return window;
}
