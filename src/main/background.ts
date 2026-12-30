import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron';
// 写进代码里：热更新的代码不在应用文件夹，按路径找不到图片。
import icon from '../../resources/tray/tray.png?inline';

let quitting = false;
/** 不留住引用的话，图标会被回收并消失。 */
let tray: Tray | undefined;

let openWindow: (() => BrowserWindow) | undefined;

/** 显示窗口。窗口已经不在时重新开一个。 */
export function showWindow(): void {
  // 还在启动时不用管，启动完会自己打开。
  if (!openWindow) return;
  const window = BrowserWindow.getAllWindows()[0] ?? open(openWindow);
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

/** 关闭按钮只收起窗口，Bot 继续执行。 */
function open(create: () => BrowserWindow): BrowserWindow {
  const window = create();
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (window.isFullScreen()) {
      // Mac 上直接收起全屏窗口会留下一块黑屏。
      window.once('leave-full-screen', () => window.hide());
      window.setFullScreen(false);
    } else {
      window.hide();
    }
  });
  return window;
}

/** 打开窗口，并让应用在窗口关闭后留在后台。Mac 用程序坞图标重新打开，不需要托盘。 */
export function startBackground(create: () => BrowserWindow): void {
  openWindow = create;
  app.on('before-quit', () => {
    quitting = true;
  });
  open(create);
  app.on('activate', showWindow);
  if (process.platform === 'darwin') return;
  tray = new Tray(nativeImage.createFromDataURL(icon));
  tray.setToolTip('Alveary');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开 Alveary', click: showWindow },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() },
    ]),
  );
  tray.on('click', showWindow);
}
