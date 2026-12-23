import { defineConfig } from 'vite';

// Compila los scripts de Node a JS: no todos los Node traen soporte de TypeScript.
export default defineConfig({
  publicDir: false,
  logLevel: 'warn',
  build: {
    ssr: true,
    target: 'node22',
    outDir: '.scripts',
    emptyOutDir: false,
    rollupOptions: {
      input: { bench: 'scripts/bench.ts', identify: 'scripts/identify.ts' },
      output: { entryFileNames: '[name].js' },
    },
  },
});
