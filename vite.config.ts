import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  server: { port: 5199, strictPort: true },
  // The CSS minifier folds font-stretch into the font shorthand, which browsers reject.
  build: { target: 'es2022', cssMinify: false, chunkSizeWarningLimit: 1200 },
  worker: {
    format: 'es',
    // The worker loads its WebAssembly from public/runtime, so the second copy the bundler emits is dead weight.
    plugins: () => [{ name: 'drop-duplicate-wasm', generateBundle(_: unknown, bundle: Record<string, unknown>) { for (const f of Object.keys(bundle)) if (f.endsWith('.wasm')) delete bundle[f]; } }],
  },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
});
