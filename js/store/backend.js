// Picks the backend: ?backend=local for trying the app on one computer, Firebase otherwise.
import { firebaseConfig } from '../config.js';

let cached;

export function isLocalMode() {
  return new URLSearchParams(location.search).get('backend') === 'local';
}

export async function createBackend() {
  if (cached) return cached;
  if (isLocalMode()) {
    const { createLocalBackend } = await import('./local-backend.js');
    cached = createLocalBackend();
  } else {
    const { createFirebaseBackend } = await import('./firebase-backend.js');
    cached = await createFirebaseBackend(firebaseConfig);
  }
  return cached;
}

// Keeps ?backend=local when moving between pages.
export function withMode(url) {
  if (!isLocalMode()) return url;
  return url + (url.includes('?') ? '&' : '?') + 'backend=local';
}
