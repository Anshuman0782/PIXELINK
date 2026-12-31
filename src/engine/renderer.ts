import { breathe } from './breathe';
import * as T from 'three';
import type { Analysis } from './analyze';
import type { Atlas } from './atlas';
import type { Layout } from './layout';
import * as S from './shaders';
import type { Fine } from './fine';
import type { TileAtlas } from './tiles';
import type { Shot } from './shot';

/** Look settings that only touch uniforms, so they respond instantly. */
export interface Look {
  size: number; weight: number; ink: number; exposure: number; contrast: number; clarity: number;
  backdrop: number; edge: number; tint: number; halftone: number; halo: number;
  palette: number; stops: string[]; stops2: string[]; blend: number; angle: number; saturation: number;
  light: boolean; bg0: string; bg1: string; accent: string;
  glow: number; rays: number; dust: number; grain: number; vignette: number; aberration: number;
  relief: number; relight: number;
  /** How strongly each language is dyed in its own colour. */
  tongue: number;
}

/** Where the exported frame sits inside the drawing surface, in pixels. */
export interface Gate { x: number; y: number; w: number; h: number }
export interface Interaction { pointer: [number, number, number, number]; shocks: [number, number, number, number][]; split: number | null; pick?: [number, number] }

const FOV = 30;
/** One hue per language, close in lightness so none of them jumps out. */
export const TINTS = ['#ff6a4a', '#ffc145', '#35d6b4', '#6fb7ff', '#ff8fb8', '#c3e85a', '#ff9950', '#59dcef', '#e6a6ff', '#ffe58a', '#7ee08a', '#ff7d7d', '#9db4ff', '#f0c49b', '#4fd0a0', '#ffb3d9'];
const quad = new T.PlaneGeometry(2, 2);
const hex = (s: string) => { const n = parseInt(s.slice(1), 16); return new T.Vector3((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };

type U = Record<string, T.IUniform>;
const raw = (vertexShader: string, fragmentShader: string, uniforms: U, extra: Partial<T.ShaderMaterialParameters> = {}) =>
  new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
const OVER: Partial<T.ShaderMaterialParameters> = { transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendEquation: T.AddEquation };

export class Renderer {
  readonly gl: T.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  private cam = new T.PerspectiveCamera(FOV, 1, 0.002, 60);
  private scene = new T.Scene();
  private u: U = {};
  private glyphs: T.Mesh | null = null;
  private photo: T.Mesh;
  private dust: T.Points;
  private post = new T.Mesh(quad);
  private postScene = new T.Scene();
  private postCam = new T.Camera();
  private down: T.RawShaderMaterial; private up: T.RawShaderMaterial; private copy: T.RawShaderMaterial; private final: T.RawShaderMaterial;
  private main: T.WebGLRenderTarget | null = null;
  private cache = new Map<string, { main: T.WebGLRenderTarget; chain: T.WebGLRenderTarget[] }>();
  private accum: T.WebGLRenderTarget | null = null;
  private chain: T.WebGLRenderTarget[] = [];
  private look!: Look;
  private aspect = 1;
  private pupil: [number, number, number] = [0, 0, 0];
  private focus: [number, number] = [0, 0];
  private type: T.TextureDataType;
  secretSize: [number, number] = [0.05, 0.02];
  hasSecret = false;
  /** Set when the graphics context dies, so the UI can say so. */
  onLost: () => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.gl.autoClear = false;
    this.gl.outputColorSpace = T.LinearSRGBColorSpace;
    this.gl.setPixelRatio(1);
    this.type = this.gl.extensions.has('EXT_color_buffer_float') || this.gl.extensions.has('EXT_color_buffer_half_float') ? T.HalfFloatType : T.UnsignedByteType;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.onLost(); });

    const v = <X,>(value: X) => ({ value });
    const names = ['uAspect', 'uContrast', 'uExposure', 'uRelief', 'uSize', 'uPhase', 'uIn', 'uInWidth', 'uOut', 'uOutWidth', 'uSpread', 'uSwirl', 'uTurb', 'uTumble', 'uDrift', 'uInField', 'uInOrder', 'uOutField', 'uOutOrder', 'uBreathe', 'uRipple', 'uRippleAmp', 'uBeat', 'uTreble', 'uFocusDist', 'uAperture', 'uViewH', 'uTanFov', 'uRibbonLines', 'uRibbonH', 'uSecret', 'uPad', 'uPadUV', 'uEmojiPad', 'uBackdrop', 'uEdge', 'uRelight', 'uHalftone', 'uPalette', 'uBlend', 'uSaturation', 'uAngle', 'uGain', 'uLightMode', 'uInk', 'uClarity', 'uWeight', 'uGlow', 'uTint', 'uHalo', 'uAlpha', 'uSweep', 'uSweepAmp', 'uShow', 'uDust', 'uForm', 'uLangs', 'uLangA', 'uLangB', 'uLangMix', 'uLit', 'uTintAmt', 'uPicked', 'uPickAmt', 'uFinePadUV', 'uFloor'];
    for (const n of names) this.u[n] = v(0);
    Object.assign(this.u, {
      uFocus: v(new T.Vector2()), uPupil: v(new T.Vector3()), uPointer: v(new T.Vector4()), uLight: v(new T.Vector3(0, 0, 2)), uSplit: v(new T.Vector3()), uAccent: v(new T.Vector3(1, 1, 1)),
      uShock: v([new T.Vector4(), new T.Vector4(), new T.Vector4()]),
      uStops: v([0, 1, 2, 3].map(() => new T.Vector3())), uStops2: v([0, 1, 2, 3].map(() => new T.Vector3())),
      uPhoto: v(null), uMaps: v(null), uSDF: v(null), uEmoji: v(null), uFine: v(null), uFineSDF: v(null), uTints: v(TINTS.map(hex)), uInks: v(new Array(16).fill(1)),
    });
    const none = new T.DataTexture(new Float32Array(4), 1, 1, T.RGBAFormat, T.FloatType); none.needsUpdate = true;
    const blank = new T.DataArrayTexture(new Uint8Array(3), 1, 1, 3); blank.format = T.RedFormat; blank.unpackAlignment = 1; blank.needsUpdate = true;
    this.blank = [none, blank]; this.u.uFine.value = none; this.u.uFineSDF.value = blank;
    this.caption = raw(S.CAPTION_VERT, S.CAPTION_FRAG, { tex: v(null), uA: v(0), uT: v(0), uShade: v(new T.Vector3()), uBox: v(new T.Vector4()) }, OVER);
    this.photo = new T.Mesh(quad, raw(S.PHOTO_VERT, S.PHOTO_FRAG, this.u, OVER));
    this.photo.frustumCulled = false; this.photo.renderOrder = 0;
    const dg = new T.BufferGeometry(), seeds = new Float32Array(700 * 4);
    let s = 11;
    for (let i = 0; i < seeds.length; i++) { s = (s * 16807) % 2147483647; seeds[i] = s / 2147483647; }
    dg.setAttribute('aSeed', new T.BufferAttribute(seeds, 4));
    dg.setAttribute('position', new T.BufferAttribute(new Float32Array(700 * 3), 3));
    this.dust = new T.Points(dg, raw(S.DUST_VERT, S.DUST_FRAG, this.u, OVER));
    this.dust.frustumCulled = false; this.dust.renderOrder = 2;
    this.scene.add(this.photo, this.dust);

    this.postScene.add(this.post);
    this.post.frustumCulled = false;
    const px = () => v(new T.Vector2());
    this.down = raw(S.QUAD_VERT, S.DOWN_FRAG, { tex: v(null), px: px(), uFirst: v(0), uThreshold: v(0.5) });
    this.up = raw(S.QUAD_VERT, S.UP_FRAG, { tex: v(null), px: px(), uAmt: v(1) }, { transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor });
    this.copy = raw(S.QUAD_VERT, S.COPY_FRAG, { tex: v(null), uAmt: v(1) }, { transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor });
    this.final = raw(S.QUAD_VERT, S.FINAL_FRAG, {
      uScene: v(null), uBloom: v(null), uRaysTex: v(null), uTile: v(new T.Vector4(0, 0, 1, 1)), uGate: v(new T.Vector4(0, 0, 1, 1)), uBg0: v(new T.Vector3()), uBg1: v(new T.Vector3()), uAccent: this.u.uAccent,
      uBloomAmt: v(0), uRays: v(0), uVignette: v(0), uGrain: v(0), uAberration: v(0), uFade: v(1), uFlashAmt: v(0), uSeed: v(0), uLightMode: this.u.uLightMode, uGateDim: v(0), uFrameAspect: v(1), uGlowAt: v(new T.Vector2(0.5, 0.5)), uOutPx: px(), uSplit: v(new T.Vector3()),
    });
  }

  setPhoto(a: Analysis) {
    const u = this.u;
    u.uPhoto.value?.dispose(); u.uMaps.value?.dispose();
    const t = new T.CanvasTexture(a.photo);
    t.flipY = false; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.colorSpace = T.NoColorSpace;
    const d = new Uint8Array(a.mw * a.mh * 4);
    for (let i = 0; i < a.mw * a.mh; i++) { d[i * 4] = a.luma[i] * 255; d[i * 4 + 1] = a.mask[i] * 255; d[i * 4 + 2] = a.soft[i] * 255; d[i * 4 + 3] = a.detail[i] * 255; }
    const m = new T.DataTexture(d, a.mw, a.mh, T.RGBAFormat);
    m.generateMipmaps = true; m.minFilter = T.LinearMipmapLinearFilter; m.magFilter = T.LinearFilter; m.needsUpdate = true;
    u.uPhoto.value = t; u.uMaps.value = m;
    this.aspect = u.uAspect.value = a.aspect;
    this.focus = [(a.focus[0] - 0.5) * 2 * a.aspect, 1 - a.focus[1] * 2];
    (u.uFocus.value as T.Vector2).set(...this.focus);
  }

  private blank!: [T.DataTexture, T.DataArrayTexture];
  private caption!: T.RawShaderMaterial; private captions = new Map<string, T.CanvasTexture>();
  /** Draws the caption for a language at a given size; null when there are none. */
  captionArt: ((i: number, w: number, h: number) => HTMLCanvasElement) | null = null;
  clearCaptions() { this.captions.forEach((t) => t.dispose()); this.captions.clear(); }
  private fine: Fine | null = null;
  private map: Layout | null = null;

  /** Whole-word tiles, with the sharp set that is filled in as the camera gets close. */
  setTiles(a: TileAtlas, fine: Fine) {
    this.setSDF(a.sdf, a.sdfSize, a.pad, a.padUV);
    this.u.uInks.value = Array.from({ length: 16 }, (_, i) => a.tongues[i % a.tongues.length].ink);
    this.fine?.dispose(); this.fine = fine;
    this.u.uFine.value = fine.rects; this.u.uFineSDF.value = fine.sdf; this.u.uFinePadUV.value = fine.padUV;
  }
  private setSDF(sdf: Uint8Array, size: number, pad: number, padUV: number) {
    const u = this.u, t = new T.DataArrayTexture(sdf as Uint8Array<ArrayBuffer>, size, size, 3);
    u.uSDF.value?.dispose();
    t.format = T.RedFormat; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    u.uSDF.value = t; u.uPad.value = pad; u.uPadUV.value = padUV;
  }

  setAtlas(a: Atlas) {
    this.fine?.dispose(); this.fine = null; this.u.uFine.value = this.blank[0]; this.u.uFineSDF.value = this.blank[1];
    const u = this.u;
    this.setSDF(a.sdf, a.sdfSize, a.pad, a.padUV);
    u.uEmoji.value?.dispose();
    const e = new T.CanvasTexture(a.emoji);
    e.flipY = false; e.premultiplyAlpha = true; e.generateMipmaps = true; e.minFilter = T.LinearMipmapLinearFilter; e.colorSpace = T.NoColorSpace;
    u.uEmoji.value = e; u.uEmojiPad.value = a.emojiPadUV;
  }

  setLayout(l: Layout) {
    if (this.glyphs) { this.scene.remove(this.glyphs); this.glyphs.geometry.dispose(); }
    const g = new T.InstancedBufferGeometry();
    const base = quad.clone(); // own buffers: disposing this geometry must not touch the shared quad
    g.index = base.index; g.setAttribute('position', base.attributes.position);
    g.instanceCount = l.n;
    for (const [k, d] of [['aHome', l.home], ['aSize', l.size], ['aUV', l.uv], ['aRand', l.rand], ['aInfo', l.info]] as const) g.setAttribute(k, new T.InstancedBufferAttribute(d, 4));
    g.setAttribute('aWord', new T.InstancedBufferAttribute(l.word ?? new Float32Array(l.n), 1));
    this.map = l; this.u.uLangs.value = l.langs ?? 1; this.u.uFloor.value = l.word ? 1 : 0;
    this.glyphs = new T.Mesh(g, (this.glyphs?.material as T.Material) ?? raw(S.GLYPH_VERT, S.GLYPH_FRAG, this.u, OVER));
    this.glyphs.frustumCulled = false; this.glyphs.renderOrder = 1;
    this.scene.add(this.glyphs);
    this.pupil = l.pupil; this.secretSize = [l.secretW, l.secretH]; this.hasSecret = l.secretH > 0 && !l.word;
    this.u.uRibbonLines.value = l.ribbonLines; this.u.uRibbonH.value = l.ribbonH;
  }

  setLook(k: Look) {
    this.look = k;
    const u = this.u, set = (o: Record<string, number>) => { for (const n in o) u[n].value = o[n]; };
    set({ uSize: k.size, uWeight: k.weight, uInk: k.ink, uExposure: k.exposure, uContrast: k.contrast, uClarity: k.clarity, uBackdrop: k.backdrop, uEdge: k.edge, uTint: k.tint, uHalftone: k.halftone, uPalette: k.palette, uBlend: k.blend, uAngle: (k.angle * Math.PI) / 180, uSaturation: k.saturation, uLightMode: k.light ? 1 : 0, uGlow: k.glow, uGain: 1.25, uHalo: k.halo });
    k.stops.forEach((s, i) => (u.uStops.value as T.Vector3[])[i].copy(hex(s)));
    k.stops2.forEach((s, i) => (u.uStops2.value as T.Vector3[])[i].copy(hex(s)));
    (u.uAccent.value as T.Vector3).copy(hex(k.accent));
    this.final.uniforms.uBg0.value.copy(hex(k.bg0)); this.final.uniforms.uBg1.value.copy(hex(k.bg1));
  }

  /** Copies the last thumbnail into a 2D canvas. */
  grab(to: HTMLCanvasElement, w: number, h: number) {
    if (to.width !== w || to.height !== h) { to.width = w; to.height = h; }
    to.getContext('2d')!.drawImage(this.canvas, 0, this.canvas.height - h, w, h, 0, 0, w, h);
  }

  /** Height of the picture area, in world units, that a frame of this shape shows at distance 1. */
  span(fa: number) {
    const tan = Math.tan((FOV * Math.PI) / 360), fit = Math.max(1.04 / tan, (this.aspect * 1.04) / (tan * fa)), cover = Math.min(1.04 / tan, (this.aspect * 1.04) / (tan * fa));
    return 2 * tan * (fit * 0.6 + cover * 0.4);
  }
  /** The entry under a point, front to back, or -1. Works from any camera position. */
  hit(x: number, y: number, w: number, h: number, slack = 0): number {
    const m = this.map, c = this.cam.position;
    if (!m?.word) return -1;
    const p = new T.Vector3((x / w) * 2 - 1, 1 - (y / h) * 2, 0.5).unproject(this.cam).sub(c), r = this.u.uRelief.value as number, grow = this.u.uSize.value as number;
    let best = -1, near = 1;
    for (let i = m.n - 1; i >= 0; i--) {
      const q = i * 4, t = ((m.home[q + 2] - 0.5) * r - c.z) / (p.z || -1e-5), dx = Math.abs(c.x + p.x * t - m.home[q]), dy = Math.abs(c.y + p.y * t - m.home[q + 1]), s = slack * t * Math.hypot(p.x, p.y, p.z);
      const e = Math.max(dx / (m.size[q] * grow + s), dy / (m.size[q + 1] * grow + s));
      if (e < near) { near = e; best = i; }
    }
    return best;
  }
  /** Where an entry sits on the surface: centre and half size in pixels. */
  place(i: number, w: number, h: number): [number, number, number, number] {
    const m = this.map!, q = i * 4, z = (m.home[q + 2] - 0.5) * (this.u.uRelief.value as number), p = new T.Vector3(m.home[q], m.home[q + 1], z).project(this.cam), e = new T.Vector3(m.home[q] + m.size[q], m.home[q + 1] + m.size[q + 1], z).project(this.cam);
    return [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h, (Math.abs(e.x - p.x) / 2) * w, (Math.abs(e.y - p.y) / 2) * h];
  }
  /** Tiles that appear taller than `min` pixels from this viewpoint, biggest first. */
  large(s: Shot, W: number, H: number, min: number, into = new Map<number, number>()): Map<number, number> {
    const m = this.map;
    if (!m?.word) return into;
    const real = this.cam;
    this.cam = real.clone(); this.aim(s, W, H, { x: 0, y: 0, w: W, h: H }, null);
    const e = new T.Matrix4().multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse).elements, r = this.u.uRelief.value as number, k = this.cam.projectionMatrix.elements[5] * H;
    for (let i = 0; i < m.n; i++) {
      const q = i * 4, x = m.home[q], y = m.home[q + 1], z = (m.home[q + 2] - 0.5) * r, d = e[3] * x + e[7] * y + e[11] * z + e[15];
      if (d <= 0) continue;
      const px = (m.size[q + 1] * k) / d;
      if (px < min || Math.abs(e[0] * x + e[4] * y + e[8] * z + e[12]) > d * 1.1 + m.size[q] * 4 || Math.abs(e[1] * x + e[5] * y + e[9] * z + e[13]) > d * 1.15) continue;
      const t = m.word[i];
      if (px > (into.get(t) ?? 0)) into.set(t, px);
    }
    this.cam = real;
    return into;
  }
  sharpen(list: Map<number, number>) { return this.fine ? this.fine.want([...list].sort((a, b) => b[1] - a[1]).map((x) => x[0])) : Promise.resolve(); }

  /** Points the camera. The gate is the exported frame; the surface may extend past it. */
  private aim(s: Shot, w: number, h: number, gate: Gate, i: Interaction | null) {
    const c = this.cam, u = this.u, fa = gate.w / gate.h, form = this.look.relief * s.relief, close = this.map?.word ? 1 - Math.min(1, Math.max(0, (s.dist - 0.1) / 0.5)) : 0, relief = form * (1 - s.flat) * (1 - 0.7 * close); // up close, whole words stay side by side
    const fov = s.fov, tan = Math.tan((fov * Math.PI) / 360);
    const fit = Math.max(1.04 / tan, (this.aspect * 1.04) / (tan * fa));
    // Fill tall frames a little more than a strict fit would.
    const cover = Math.min(1.04 / tan, (this.aspect * 1.04) / (tan * fa));
    const base = fit * 0.6 + cover * 0.4;
    const eye = s.dive, dive = Math.max((this.secretSize[0] * 0.72) / (tan * fa), (this.secretSize[1] * 0.9) / tan);
    const dist = Math.exp(Math.log(base * s.dist) * (1 - eye) + Math.log(dive) * eye);
    const near = Math.min(1, eye * 1.6);
    const tx = (this.focus[0] * s.look + s.x) * (1 - near) + this.pupil[0] * near;
    const ty = (this.focus[1] * s.look + s.y) * (1 - near) + this.pupil[1] * near;
    const tz = (s.z + (s.depth - 0.5) * relief) * (1 - near) + (this.pupil[2] - 0.5) * relief * near;
    const cy = Math.cos(s.pitch);
    c.position.set(tx + Math.sin(s.yaw) * cy * dist, ty + Math.sin(s.pitch) * dist, tz + Math.cos(s.yaw) * cy * dist);
    c.up.set(Math.sin(s.roll), Math.cos(s.roll), 0);
    c.lookAt(tx, ty, tz);
    c.fov = fov; c.aspect = fa;
    c.near = Math.max(0.0008, dist * 0.02); c.far = 60;
    c.setViewOffset(gate.w, gate.h, -gate.x, -gate.y, w, h);
    c.updateProjectionMatrix(); c.updateMatrixWorld();
    u.uFocusDist.value = Math.max(0.01, dist - s.focusPull); u.uAperture.value = s.aperture * 0.03; u.uViewH.value = gate.h; u.uTanFov.value = tan;
    u.uRelief.value = relief;
    const set = (o: Record<string, number>) => { for (const n in o) u[n].value = o[n]; };
    set({ uPhase: s.phase, uIn: s.in, uInWidth: s.inWidth, uInField: s.inField, uInOrder: s.inOrder, uOut: s.out, uOutWidth: s.outWidth, uOutField: s.outField, uOutOrder: s.outOrder, uSpread: s.spread, uSwirl: s.swirl, uTurb: s.turb, uTumble: s.tumble, uDrift: s.drift, uForm: form, uLangA: s.lang, uLangB: s.lang2, uLangMix: s.mix, uLit: s.lit, uTintAmt: Math.min(1, this.look.tongue + s.tint), uPicked: i?.pick?.[0] ?? -1, uPickAmt: i?.pick?.[1] ?? 0, uBreathe: s.breathe, uRipple: s.ripple, uRippleAmp: s.rippleAmp, uBeat: s.beat, uTreble: s.treble, uSecret: this.hasSecret ? s.secret : 0, uSweep: s.sweep, uSweepAmp: s.sweepAmp, uAlpha: s.alpha, uShow: s.photo, uDust: this.look.light ? 0 : this.look.dust * s.dust, uRelight: this.look.light ? 0 : this.look.relight * s.relight });
    (u.uLight.value as T.Vector3).set(this.focus[0] + Math.cos(s.lightAngle) * 1.5, this.focus[1] + 0.35 + Math.sin(s.lightAngle) * 1.1, 1.25);
    (u.uPupil.value as T.Vector3).set(...this.pupil);
    (u.uPointer.value as T.Vector4).set(...(i?.pointer ?? [0, 0, 0.2, 0]));
    for (let k = 0; k < 3; k++) (u.uShock.value as T.Vector4[])[k].set(...(i?.shocks[k] ?? [0, 0, 0, 0]));
  }

  private targets(w: number, h: number, small = false) {
    const key = small ? `thumb ${w}x${h}` : `${w}x${h}`;
    let t = this.cache.get(key);
    if (!t) {
      for (const [k, v] of this.cache) if (small === k.startsWith('thumb')) { v.main.dispose(); v.chain.forEach((c) => c.dispose()); this.cache.delete(k); }
      const mk = (tw: number, th: number) => new T.WebGLRenderTarget(Math.max(1, tw), Math.max(1, th), { type: this.type, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
      t = { main: mk(w, h), chain: [] };
      for (let i = 0, cw = w >> 1, ch = h >> 1; i < 6 && Math.min(cw, ch) > 6; i++, cw >>= 1, ch >>= 1) t.chain.push(mk(cw, ch));
      this.cache.set(key, t);
    }
    this.main = t.main; this.chain = t.chain;
  }

  private pass(m: T.RawShaderMaterial, to: T.WebGLRenderTarget | null, clear = false) {
    this.post.material = m;
    this.gl.setRenderTarget(to);
    if (clear) { this.gl.setClearColor(0, 0); this.gl.clear(true, false, false); }
    this.gl.render(this.postScene, this.postCam);
  }

  private drawScene(to: T.WebGLRenderTarget) {
    this.photo.visible = this.u.uShow.value > 0.003 || this.u.uSplit.value.y > 0.5;
    this.dust.visible = this.u.uDust.value > 0.01;
    this.gl.setRenderTarget(to);
    this.gl.setClearColor(0, 0); this.gl.clear(true, false, false);
    this.gl.render(this.scene, this.cam);
  }

  private bloom(src: T.WebGLRenderTarget) {
    let from: T.WebGLRenderTarget = src;
    this.chain.forEach((c, i) => {
      const u = this.down.uniforms;
      u.tex.value = from.texture; u.px.value.set(1 / from.width, 1 / from.height); u.uFirst.value = i ? 0 : 1; u.uThreshold.value = 0.6;
      this.pass(this.down, c); from = c;
    });
    for (let i = this.chain.length - 1; i > 0; i--) {
      const u = this.up.uniforms, s = this.chain[i];
      u.tex.value = s.texture; u.px.value.set(1.4 / s.width, 1.4 / s.height); u.uAmt.value = 0.85;
      this.pass(this.up, this.chain[i - 1]);
    }
  }

  private finish(s: Shot, w: number, h: number, gate: Gate, seed: number, dim: number, tile: [number, number, number, number], split: number | null) {
    const u = this.final.uniforms, k = this.look;
    u.uScene.value = this.main!.texture; u.uBloom.value = this.chain[0].texture; u.uRaysTex.value = this.chain[Math.min(2, this.chain.length - 1)].texture;
    u.uTile.value.set(...tile);
    u.uGate.value.set(gate.x / w, 1 - (gate.y + gate.h) / h, gate.w / w, gate.h / h);
    u.uBloomAmt.value = (0.02 + k.glow * 0.26) * (this.map?.word ? 0.55 : 1) * s.bloom * (1 - s.flat * 0.6 * (1 - Math.min(1, s.dist))) * (1 - 0.85 * s.photo * (1 - s.in)); u.uRays.value = k.light ? 0 : k.rays * s.rays * 0.8;
    u.uVignette.value = k.vignette * 0.85; u.uGrain.value = k.grain * (1 - 0.45 * s.flat); u.uAberration.value = k.aberration * (1 - s.flat) + s.jolt * 1.6;
    u.uFade.value = s.fade; u.uFlashAmt.value = k.light ? 0 : s.flash; u.uSeed.value = seed % 17; u.uGateDim.value = dim; u.uFrameAspect.value = gate.w / gate.h;
    u.uOutPx.value.set(w, h);
    const p = new T.Vector3(this.focus[0], this.focus[1], 0).project(this.cam);
    const gx = (((p.x * 0.5 + 0.5) * w - gate.x) / gate.w), gy = ((p.y * 0.5 + 0.5) * h - (h - gate.y - gate.h)) / gate.h;
    const inside = Number.isFinite(gx) && Number.isFinite(gy);
    u.uGlowAt.value.set(inside ? Math.min(0.9, Math.max(0.1, gx)) : 0.5, inside ? Math.min(0.9, Math.max(0.1, gy)) : 0.5);
    u.uSplit.value.set(split ?? 0, split === null ? 0 : 1, w);
    this.pass(this.final, null);
  }

  /**
   * Draws one frame. `shots` holds one entry normally, or several moments of the same
   * frame when motion blur is on; they are averaged like a film shutter would.
   */
  frame(shots: Shot[], w: number, h: number, gate: Gate, opts: { seed?: number; dim?: number; interaction?: Interaction; thumb?: boolean; economy?: boolean } = {}) {
    if (!this.glyphs) return;
    const i = opts.interaction ?? null, split = i?.split ?? null;
    if (!opts.thumb && (this.canvas.width !== w || this.canvas.height !== h)) this.gl.setSize(w, h, false);
    this.gl.setViewport(0, 0, w, h);
    this.targets(w, h, opts.thumb);
    // On slow graphics cards only the frame itself is drawn, not the area around it.
    const m = this.main!, eco = !!opts.economy, box = [Math.max(0, Math.floor(gate.x)), Math.max(0, Math.floor(h - gate.y - gate.h)), Math.ceil(gate.w) + 1, Math.ceil(gate.h) + 1] as const;
    m.scissorTest = eco; if (eco) m.scissor.set(...box);
    if (eco) { this.gl.setRenderTarget(null); this.gl.setClearColor(0, 1); this.gl.clear(true, false, false); this.gl.setScissor(...box); }
    this.gl.setScissorTest(eco);
    this.u.uSplit.value.set(split ?? 0, split === null ? 0 : 1, 0);
    const mid = shots[shots.length >> 1];
    if (shots.length === 1) { this.aim(mid, w, h, gate, i); this.drawScene(this.main!); }
    else {
      if (this.accum && (this.accum.width !== w || this.accum.height !== h)) { this.accum.dispose(); this.accum = null; }
      this.accum ??= new T.WebGLRenderTarget(w, h, { type: this.type, depthBuffer: false });
      shots.forEach((s, n) => {
        this.aim(s, w, h, gate, i); this.drawScene(this.main!);
        this.copy.uniforms.tex.value = this.main!.texture; this.copy.uniforms.uAmt.value = 1 / shots.length;
        this.pass(this.copy, this.accum!, n === 0);
      });
      this.gl.setRenderTarget(this.main); this.gl.setClearColor(0, 0); this.gl.clear(true, false, false);
      this.copy.uniforms.tex.value = this.accum.texture; this.copy.uniforms.uAmt.value = 1;
      this.pass(this.copy, this.main);
      this.aim(mid, w, h, gate, i);
    }
    this.bloom(this.main!);
    this.finish(mid, w, h, gate, opts.seed ?? 0, opts.dim ?? 0, [0, 0, 1, 1], split);
    if (!opts.thumb && this.captionArt && mid.capA > 0.004) this.lowerThird(mid, w, h, gate);
    this.gl.setScissorTest(false);
  }

  private lowerThird(s: Shot, w: number, h: number, gate: Gate) {
    const cw = Math.round(gate.w), ch = Math.round(Math.min(gate.h * 0.4, gate.w * 0.34)), k = Math.min(1, 2600 / cw), key = `${s.cap}|${cw}|${ch}`, u = this.caption.uniforms;
    let t = this.captions.get(key);
    if (!t) {
      if (this.captions.size > 3) { const [old, tex] = this.captions.entries().next().value!; tex.dispose(); this.captions.delete(old); }
      t = new T.CanvasTexture(this.captionArt!(s.cap, Math.round(cw * k), Math.round(ch * k)));
      t.flipY = false; t.premultiplyAlpha = true; t.generateMipmaps = false; t.minFilter = T.LinearFilter; t.colorSpace = T.NoColorSpace;
      this.captions.set(key, t);
    }
    u.tex.value = t; u.uA.value = s.capA * s.fade; u.uT.value = s.capT; u.uShade.value.copy(hex(this.look.light ? this.look.bg0 : '#050302'));
    u.uBox.value.set((gate.x / w) * 2 - 1, 1 - ((gate.y + gate.h) / h) * 2, (gate.w / w) * 2, (ch / h) * 2);
    this.pass(this.caption, null);
  }

  /** Renders a large still in tiles, so print sizes work on modest graphics cards. */
  async still(shot: Shot, W: number, H: number, onProgress: (p: number) => void): Promise<HTMLCanvasElement> {
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const ctx = out.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('This size is too large for the browser.');
    // Glow is measured once on a small whole-picture pass, then shared by every tile.
    const bw = Math.round(W / Math.max(1, Math.max(W, H) / 1200)), bh = Math.round((bw * H) / W);
    this.gl.setSize(bw, bh, false); this.targets(bw, bh);
    this.u.uSplit.value.set(0, 0, 0);
    const whole: Gate = { x: 0, y: 0, w: W, h: H };
    this.aim(shot, W, H, whole, null); this.drawScene(this.main!); this.bloom(this.main!);
    const bloom = this.chain, ts = 1024, nx = Math.ceil(W / ts), ny = Math.ceil(H / ts);
    const tile = new T.WebGLRenderTarget(ts, ts, { type: this.type, depthBuffer: false });
    this.gl.setSize(ts, ts, false);
    const c = this.cam;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const X = x * ts, Y = y * ts;
      c.setViewOffset(W, H, X, Y, ts, ts); c.updateProjectionMatrix();
      this.main = tile; this.chain = bloom;
      this.drawScene(tile);
      const saved = c.projectionMatrix.clone();
      c.setViewOffset(W, H, 0, 0, W, H); c.updateProjectionMatrix();
      this.finish(shot, W, H, whole, 3 + x * 5 + y * 11, 0, [X / W, 1 - (Y + ts) / H, ts / W, ts / H], null);
      c.projectionMatrix.copy(saved);
      ctx.drawImage(this.canvas, X, Y);
      onProgress((y * nx + x + 1) / (nx * ny));
      await breathe();
    }
    if (this.captionArt && shot.capA > 0.01) { ctx.globalAlpha = Math.min(1, shot.capA); const ch = Math.round(Math.min(H * 0.4, W * 0.34)); ctx.drawImage(this.captionArt(shot.cap, W, ch), 0, H - ch); ctx.globalAlpha = 1; }
    tile.dispose(); this.main = null;
    return out;
  }

  /** Where a screen point (in surface pixels) meets the portrait. */
  pick(x: number, y: number, w: number, h: number): [number, number] {
    const p = new T.Vector3((x / w) * 2 - 1, 1 - (y / h) * 2, 0.5).unproject(this.cam).sub(this.cam.position);
    const t = -this.cam.position.z / (p.z || -1e-5);
    return [this.cam.position.x + p.x * t, this.cam.position.y + p.y * t];
  }
}
