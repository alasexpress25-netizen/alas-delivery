import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from '@/App';
import '@/index.css';

// Si tras una actualización la app pide un archivo que ya no existe (la PWA abierta quedó con una versión vieja),
// se recarga una vez para tomar la versión nueva en lugar de quedarse colgada.
window.addEventListener('vite:preloadError', () => {
  try {
    const last = Number(sessionStorage.getItem('alas_chunk_reload') || 0);
    if (Date.now() - last < 60000) return;
    sessionStorage.setItem('alas_chunk_reload', String(Date.now()));
  } catch { /* ignorar */ }
  window.location.reload();
});

// Register Service Worker for PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
      .then(registration => {
        console.log('SW registered: ', registration);
      })
      .catch(registrationError => {
        console.log('SW registration failed: ', registrationError);
      });
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
    <App />
  </BrowserRouter>
);