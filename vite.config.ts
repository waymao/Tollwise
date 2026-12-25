import react from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
const index = 'web/public/roads/index.json', { id = 'none', bytes = 1 } = existsSync(index) ? JSON.parse(readFileSync(index, 'utf8')) : {};
export default defineConfig({
  root: 'web', base: './', plugins: [react()], define: { __ROADS__: JSON.stringify({ id, bytes }) },   // names the road files this build goes with
  server: { fs: { allow: ['..'] } }, preview: { port: Number(process.env.PORT ?? 8787), strictPort: true, host: process.env.HOST ?? '127.0.0.1' },
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1600 },
  worker: { format: 'es' },
  test: { root: '.', include: ['tests/**/*.test.ts'], testTimeout: 60000 },
});
