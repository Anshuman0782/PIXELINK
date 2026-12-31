import type { FaceLandmarker, ImageSegmenter } from '@mediapipe/tasks-vision';

export interface FaceData {
  /** 478 landmarks as x,y,z in 0..1 image space, or null when no face was found. */
  points: Float32Array | null;
  mask: Float32Array | null;
  maskW: number;
  maskH: number;
}

const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
let tools: Promise<[FaceLandmarker, ImageSegmenter]> | null = null;

function load() {
  tools ??= (async () => {
    const { FilesetResolver, FaceLandmarker, ImageSegmenter } = await import('@mediapipe/tasks-vision');
    const files = await FilesetResolver.forVisionTasks(base + 'runtime/vision');
    return Promise.all([
      FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: base + 'models/face_landmarker.task', delegate: 'CPU' },
        runningMode: 'IMAGE', numFaces: 1, minFaceDetectionConfidence: 0.3, minFacePresenceConfidence: 0.3,
      }),
      ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: base + 'models/selfie_segmenter.tflite', delegate: 'CPU' },
        runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
      }),
    ]);
  })();
  tools.catch(() => (tools = null));
  return tools;
}

/** Finds the face and cuts out the person. Runs on this device; nothing is uploaded. */
export async function readFace(photo: HTMLCanvasElement): Promise<FaceData | null> {
  try {
    const [faces, seg] = await load();
    const k = Math.min(1, 900 / Math.max(photo.width, photo.height));
    const c = document.createElement('canvas');
    c.width = Math.round(photo.width * k); c.height = Math.round(photo.height * k);
    c.getContext('2d')!.drawImage(photo, 0, 0, c.width, c.height);
    const found = faces.detect(c).faceLandmarks[0];
    let points: Float32Array | null = null;
    if (found) {
      points = new Float32Array(found.length * 3);
      found.forEach((p, i) => points!.set([p.x, p.y, p.z], i * 3));
    }
    const out: FaceData = { points, mask: null, maskW: 0, maskH: 0 };
    seg.segment(c, (r) => {
      const masks = r.confidenceMasks;
      const m = masks?.[masks.length - 1];
      if (!m) return;
      out.mask = m.getAsFloat32Array().slice();
      out.maskW = m.width; out.maskH = m.height;
    });
    return out;
  } catch (e) {
    console.warn('Face reading unavailable, using a simple centre focus.', e);
    return null;
  }
}

let worker: Worker | null = null;
let job = 0;

/** Estimates depth with a small model in a worker. Resolves null if a newer photo replaces it. */
export function readDepth(photo: HTMLCanvasElement, onProgress: (p: number) => void) {
  const id = ++job;
  worker ??= new Worker(new URL('./depth.worker.ts', import.meta.url), { type: 'module' });
  const w = worker;
  const k = 392 / Math.max(photo.width, photo.height);
  const iw = Math.max(14, Math.round((photo.width * k) / 14) * 14), ih = Math.max(14, Math.round((photo.height * k) / 14) * 14);
  const c = document.createElement('canvas');
  c.width = iw; c.height = ih;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(photo, 0, 0, iw, ih);
  const px = x.getImageData(0, 0, iw, ih).data;
  return new Promise<{ data: Float32Array; w: number; h: number } | null>((res, rej) => {
    const on = (e: MessageEvent) => {
      if (e.data.id !== id) return;
      if (e.data.progress !== undefined) return void (id === job && onProgress(e.data.progress));
      w.removeEventListener('message', on);
      if (e.data.error) rej(new Error(e.data.error));
      else res(id === job ? e.data.depth : null);
    };
    w.addEventListener('message', on);
    w.postMessage({ id, base, px, w: iw, h: ih }, [px.buffer]);
  });
}
