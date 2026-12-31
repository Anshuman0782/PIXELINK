// Copies the WebAssembly runtimes out of node_modules so the site hosts everything itself.
import { cpSync, mkdirSync } from 'node:fs';
const jobs = [
  ['node_modules/@mediapipe/tasks-vision/wasm', 'public/runtime/vision', ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']],
  ['node_modules/onnxruntime-web/dist', 'public/runtime/ort', ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']],
  ['node_modules/@browsermt/bergamot-translator/worker', 'public/runtime/translate', ['translator-worker.js', 'bergamot-translator-worker.js', 'bergamot-translator-worker.wasm']],
];
for (const [from, to, files] of jobs) {
  mkdirSync(to, { recursive: true });
  for (const f of files) cpSync(`${from}/${f}`, `${to}/${f}`);
}
