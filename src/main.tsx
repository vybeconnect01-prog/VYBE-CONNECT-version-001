import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// One-time safe eviction of obsolete v2 Service Worker caches without touching
// Firebase Auth IndexedDB sessions, E2EE keys, or genuine user localStorage.
if (typeof window !== 'undefined' && 'caches' in window) {
  const CACHE_MIGRATION_KEY = 'vybe_sw_cache_ver';
  try {
    if (window.localStorage.getItem(CACHE_MIGRATION_KEY) !== 'v3') {
      void window.caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => k.includes('vybe-connect-v2') || k === 'vybe-api-cache')
              .map((k) => window.caches.delete(k))
          )
        )
        .then(() => {
          window.localStorage.setItem(CACHE_MIGRATION_KEY, 'v3');
        })
        .catch(() => {});
    }
  } catch {
    // ignore storage restrictions
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
