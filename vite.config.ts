import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Ruta relativa por defecto: funciona en https://roycastun.github.io/neuro-deck/
  base: process.env.BASE_PATH ?? './',
  plugins: [react()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 700,
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules\/three\// }] } } },
  },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000, silent: false },
});
