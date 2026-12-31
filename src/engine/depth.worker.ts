import * as ort from 'onnxruntime-web/wasm';

const PARTS = ['models/depth.part0', 'models/depth.part1'];
const TOTAL = 27258801;
let session: Promise<ort.InferenceSession> | null = null;

async function open(base: string, report: (p: number) => void) {
  ort.env.wasm.wasmPaths = base + 'runtime/ort/';
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  let got = 0;
  const bufs = await Promise.all(PARTS.map(async (p) => {
    const r = await fetch(base + p);
    if (!r.ok || !r.body) throw new Error('depth model missing');
    const chunks: Uint8Array[] = [];
    const rd = r.body.getReader();
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      chunks.push(value); got += value.length;
      report(Math.min(0.99, got / TOTAL));
    }
    return chunks;
  }));
  const all = new Uint8Array(got);
  let o = 0;
  for (const cs of bufs) for (const c of cs) { all.set(c, o); o += c.length; }
  return ort.InferenceSession.create(all, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}

self.onmessage = async (e: MessageEvent) => {
  const { id, base, px, w, h } = e.data as { id: number; base: string; px: Uint8ClampedArray; w: number; h: number };
  try {
    session ??= open(base, (progress) => self.postMessage({ id, progress }));
    session.catch(() => (session = null));
    const s = await session;
    self.postMessage({ id, progress: 1 });
    const n = w * h, x = new Float32Array(n * 3);
    const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = (px[i * 4 + c] / 255 - mean[c]) / std[c];
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, h, w]) });
    const t = out[s.outputNames[0]];
    const data = Float32Array.from(t.data as Float32Array), d = t.dims;
    self.postMessage({ id, depth: { data, w: d[d.length - 1], h: d[d.length - 2] } }, { transfer: [data.buffer] });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
