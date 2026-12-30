import '@fontsource-variable/fraunces/opsz.css';
import '@fontsource-variable/fraunces/opsz-italic.css';
import '@fontsource-variable/instrument-sans';
import '@fontsource/jetbrains-mono';
import './styles/tokens.css';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

// 先拿到主题再渲染，避免首帧闪一下默认配色。
const settings = await window.alveary.getSettings();
document.documentElement.dataset.theme = settings.theme;
document.documentElement.dataset.platform = window.alveary.platform;

createRoot(root).render(
  <StrictMode>
    <App initialTheme={settings.theme} />
  </StrictMode>,
);
