import type { AlvearyApi } from '@shared/ipc';

declare global {
  /** 构建时写入的发布版本号，例如 0.0.0001。 */
  const __RELEASE_VERSION__: string;

  interface Window {
    alveary: AlvearyApi;
  }
}
