import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        bring: resolve(__dirname, 'what-humans-bring/index.html'),
        stand: resolve(__dirname, 'where-humans-stand/index.html'),
      },
    },
  },
});
