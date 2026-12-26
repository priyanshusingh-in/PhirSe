import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: {
    fs: {
      allow: [
        fileURLToPath(new URL('.', import.meta.url)),
        fileURLToPath(new URL('../../packages/shared', import.meta.url)),
      ],
    },
    proxy: {
      '/v1': 'http://localhost:8787',
    },
  },
  test: {
    environment: 'jsdom',
  },
});
