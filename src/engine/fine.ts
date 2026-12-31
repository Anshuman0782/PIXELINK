import * as T from 'three';
import { drawTile, PAD, type TileAtlas } from './tiles';

/**
 * A second, much larger set of word tiles for whatever is close to the camera.
 * Words are added as they come near and the longest unused ones make room, so zooming in always ends on sharp type.
 */
export class Fine {
  readonly sdf: T.DataArrayTexture; readonly rects: T.DataTexture; readonly padUV: number;
  readonly inner = 256;
  private size: number; private row: number; private rows: { x: number; used: number; words: number[] }[];
  private at = new Map<number, number>(); private pending = new Set<number>(); private clock = 0; private stale = false; private gone = false;
  onReady: () => void = () => {};

  constructor(private gl: T.WebGLRenderer, private atlas: TileAtlas) {
    const roomy = gl.capabilities.maxTextureSize >= 8192 && !/Mobi|Android|iPhone|iPad/.test(navigator.userAgent);
    this.size = roomy ? 4096 : 2048;
    const pad = Math.round(this.inner * PAD);
    this.row = this.inner + pad * 2; this.padUV = pad / this.size;
    this.rows = Array.from({ length: Math.floor(this.size / this.row) }, () => ({ x: 0, used: 0, words: [] }));
    this.sdf = new T.DataArrayTexture(new Uint8Array(this.size * this.size * 3), this.size, this.size, 3);
    this.sdf.format = T.RedFormat; this.sdf.minFilter = T.LinearMipmapLinearFilter; this.sdf.magFilter = T.LinearFilter; this.sdf.generateMipmaps = true; this.sdf.unpackAlignment = 1; this.sdf.needsUpdate = true;
    this.rects = new T.DataTexture(new Float32Array(Math.max(1, atlas.tiles.length) * 4), Math.max(1, atlas.tiles.length), 1, T.RGBAFormat, T.FloatType);
    this.rects.needsUpdate = true;
    gl.initTexture(this.sdf);
    (this.sdf.image as { data: unknown }).data = null; // lives on the graphics card from here on
  }
  get busy() { return this.pending.size > 0; }

  /** Asks for these words, most important first. Returns once they are all in place. */
  async want(words: number[]): Promise<void> {
    this.clock++;
    const fresh: Promise<void>[] = [];
    for (const w of words) { const r = this.at.get(w); if (r !== undefined) this.rows[r].used = this.clock; }
    for (const w of words) if (!this.at.has(w)) { const job = this.add(w); if (job === null) break; if (job) fresh.push(job); }
    if (fresh.length) { await Promise.all(fresh); this.flush(); }
  }

  private add(id: number): Promise<void> | null | undefined {
    const t = this.atlas.tiles[id], g = this.atlas.tongues[t.lang], pad = Math.round(this.inner * PAD), wide = Math.max(1, Math.round(t.adv * this.inner)), w = wide + pad * 2;
    if (w > this.size) return undefined;
    let r = this.rows.findIndex((q) => q.x + w <= this.size && (q.x > 0 || q.words.length === 0));
    if (r < 0) {
      let old = this.clock;
      this.rows.forEach((q, i) => { if (q.used < old && !q.words.some((x) => this.pending.has(x))) { old = q.used; r = i; } });
      if (r < 0) return null; // everything on the sheet is on screen right now
      for (const x of this.rows[r].words) { this.at.delete(x); this.rect(x, 0, 0, 0, 0); }
      this.rows[r] = { x: 0, used: 0, words: [] };
    }
    const q = this.rows[r], x = q.x, y = r * this.row;
    q.x += w; q.used = this.clock; q.words.push(id); this.at.set(id, r); this.pending.add(id);
    return Promise.all(this.atlas.weights.map((weight, l) => { const d = drawTile(t, g, weight, this.inner); return d.field.then((f) => this.place(f, x, y, l, d.w, d.h)); })).then(() => {
      this.pending.delete(id);
      if (this.at.get(id) === r) this.rect(id, (x + pad) / this.size, (y + pad) / this.size, wide / this.size, this.inner / this.size);
    });
  }
  private rect(id: number, ...v: [number, number, number, number]) { (this.rects.image.data as unknown as Float32Array).set(v, id * 4); this.rects.needsUpdate = true; }
  private handle() { return (this.gl.properties.get(this.sdf) as { __webglTexture: WebGLTexture }).__webglTexture; }
  private place(f: Uint8Array, x: number, y: number, layer: number, w: number, h: number) {
    if (this.gone) return;
    const c = this.gl.getContext() as WebGL2RenderingContext;
    this.gl.state.activeTexture(c.TEXTURE0); this.gl.state.bindTexture(c.TEXTURE_2D_ARRAY, this.handle());
    const keep = [c.UNPACK_ALIGNMENT, c.UNPACK_FLIP_Y_WEBGL, c.UNPACK_PREMULTIPLY_ALPHA_WEBGL].map((p) => [p, c.getParameter(p)] as const);
    c.pixelStorei(c.UNPACK_ALIGNMENT, 1); c.pixelStorei(c.UNPACK_FLIP_Y_WEBGL, false); c.pixelStorei(c.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    c.texSubImage3D(c.TEXTURE_2D_ARRAY, 0, x, y, layer, w, h, 1, c.RED, c.UNSIGNED_BYTE, f);
    keep.forEach(([p, v]) => c.pixelStorei(p, v));
    this.stale = true;
  }
  private flush() {
    if (!this.stale || this.gone) return;
    this.stale = false;
    const c = this.gl.getContext() as WebGL2RenderingContext;
    this.gl.state.activeTexture(c.TEXTURE0); this.gl.state.bindTexture(c.TEXTURE_2D_ARRAY, this.handle()); c.generateMipmap(c.TEXTURE_2D_ARRAY);
    this.onReady();
  }
  dispose() { this.gone = true; this.sdf.dispose(); this.rects.dispose(); }
}
