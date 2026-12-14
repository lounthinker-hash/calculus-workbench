import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import './styles-study.css';
import './styles-designs.css';

// Apply saved structural design synchronously before first paint to avoid flash.
try {
  const valid = new Set(['classic', 'study-os']);
  // 「极简题册」已删除：旧设置迁到清简工作台。
  if (localStorage.getItem('cs_design') === 'problem-book') localStorage.setItem('cs_design', 'study-os');
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('design');
  if (fromUrl && valid.has(fromUrl)) localStorage.setItem('cs_design', fromUrl);
  const saved = localStorage.getItem('cs_design');
  document.documentElement.dataset.design = saved && valid.has(saved) ? saved : 'classic';
} catch {
  document.documentElement.dataset.design = 'classic';
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
