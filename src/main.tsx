import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Apenas em prévia/desenvolvimento: remove Service Worker de teste antigo para evitar tela em branco por cache vencido.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then(registrations => {
        registrations.forEach(reg => {
          void reg.unregister();
        });
      })
      .catch(() => {
        // Ignora erro caso o navegador bloqueie serviceWorker no iframe
      });
  }
  if ('caches' in window) {
    caches
      .keys()
      .then(keys => {
        keys
          .filter(key => key.includes('workbox-precache'))
          .forEach(key => {
            void caches.delete(key);
          });
      })
      .catch(() => {
        // Ignora erro caso Cache API não esteja disponível
      });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
