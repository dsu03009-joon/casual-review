// In-memory backend for tests.
import { createTreeBackend } from './tree-backend.js';

export function createMemoryBackend() {
  return createTreeBackend();
}
