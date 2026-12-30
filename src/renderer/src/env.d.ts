import type { AlvearyApi } from '@shared/ipc';

declare global {
  interface Window {
    alveary: AlvearyApi;
  }
}
