import { defineConfig } from 'vite';

export default defineConfig({
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  server: { proxy: { '/ws': { target: 'ws://localhost:3001', ws: true } } },
});
