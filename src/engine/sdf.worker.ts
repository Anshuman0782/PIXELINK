import { distanceField } from './sdf';
self.onmessage = ({ data: { id, bits, w, h, spread } }: MessageEvent<{ id: number; bits: Uint8ClampedArray; w: number; h: number; spread: number }>) => {
  const out = distanceField(bits, w, h, spread);
  (self as unknown as Worker).postMessage({ id, out }, [out.buffer]);
};
