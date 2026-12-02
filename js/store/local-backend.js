// localStorage backend (?backend=local): lets several tabs on one computer share data
// for trying the app without Firebase.
import { createTreeBackend } from './tree-backend.js';

export function createLocalBackend(namespace = 'cr') {
  const key = `${namespace}:db`;
  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '{}');
    } catch {
      return {};
    }
  };
  const backend = createTreeBackend({
    load,
    save: (root) => {
      try {
        localStorage.setItem(key, JSON.stringify(root));
      } catch {
        /* storage full or blocked: keep working in memory */
      }
    },
  });
  window.addEventListener('storage', (e) => {
    if (e.key === key) backend._replaceRoot(load());
  });
  return backend;
}
