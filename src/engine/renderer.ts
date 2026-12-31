import { breathe } from './breathe';
import * as T from 'three';
import type { Analysis } from './analyze';
import type { Atlas } from './atlas';
import type { Layout } from './layout';
import * as S from './shaders';
import type { Shot } from './shot';

/** Look settings that only touch uniforms, so they respond instantly. */
export interface Look {
  size: number; weight: number; ink: number; exposure: number; contrast: number; clarity: number;
  backdrop: number; edge: number; tint: number; halftone: number; halo: number;
  palette: number; stops: string[]; stops2: string[]; blend: number; angle: number; saturation: number;
  light: boolean; bg0: string; bg1: string; accent: string;
  glow: number; rays: number; dust: number; grain: number; vignette: number; aberration: number;
  relief: number; relight: number;
}

/** Where the exported frame sits inside the drawing surface, in pixels. */
export interface Gate { x: number; y: number; w: number; h: number }
export interface Interaction { pointer: [number, number, number, number]; shocks: [number, number, number, number][]; split: number | null }

const FOV = 30;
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
    const names = ['uAspect', 'uContrast', 'uExposure', 'uRelief', 'uSize', 'uPhase', 'uIn', 'uInWidth', 'uOut', 'uOutWidth', 'uSpread', 'uSwirl', 'uTurb', 'uTumble', 'uDrift', 'uInField', 'uInOrder', 'uOutField', 'uOutOrder', 'uBreathe', 'uRipple', 'uRippleAmp', 'uBeat', 'uTreble', 'uFocusDist', 'uAperture', 'uViewH', 'uTanFov', 'uRibbonLines', 'uRibbonH', 'uSecret', 'uPad', 'uPadUV', 'uEmojiPad', 'uBackdrop', 'uEdge', 'uRelight', 'uHalftone', 'uPalette', 'uBlend', 'uSaturation', 'uAngle', 'uGain', 'uLightMode', 'uInk', 'uClarity', 'uWeight', 'uGlow', 'uTint', 'uHalo', 'uAlpha', 'uSweep', 'uSweepAmp', 'uShow', 'uDust'];
    for (const n of names) this.u[n] = v(0);
    Object.assign(this.u, {
      uFocus: v(new T.Vector2()), uPupil: v(new T.Vector3()), uPointer: v(new T.Vector4()), uLight: v(new T.Vector3(0, 0, 2)), uSplit: v(new T.Vector3()), uAccent: v(new T.Vector3(1, 1, 1)),
      uShock: v([new T.Vector4(), new T.Vector4(), new T.Vector4()]),
      uStops: v([0, 1, 2, 3].map(() => new T.Vector3())), uStops2: v([0, 1, 2, 3].map(() => new T.Vector3())),
      uPhoto: v(null), uMaps: v(null), uSDF: v(null), uEmoji: v(null),
    });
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

  setAtlas(a: Atlas) {
    const u = this.u;
    u.uSDF.value?.dispose(); u.uEmoji.value?.dispose();
    const t = new T.DataArrayTexture(a.sdf as Uint8Array<ArrayBuffer>, a.sdfSize, a.sdfSize, 3);
    t.format = T.RedFormat; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    const e = new T.CanvasTexture(a.emoji);
    e.flipY = false; e.premultiplyAlpha = true; e.generateMipmaps = true; e.minFilter = T.LinearMipmapLinearFilter; e.colorSpace = T.NoColorSpace;
    u.uSDF.value = t; u.uEmoji.value = e;
    u.uPad.value = a.pad; u.uPadUV.value = a.padUV; u.uEmojiPad.value = a.emojiPadUV;
  }

  setLayout(l: Layout) {
    if (this.glyphs) { this.scene.remove(this.glyphs); this.glyphs.geometry.dispose(); }
    const g = new T.InstancedBufferGeometry();
    const base = quad.clone(); // own buffers: disposing this geometry must not touch the shared quad
    g.index = base.index; g.setAttribute('position', base.attributes.position);
    g.instanceCount = l.n;
    for (const [k, d] of [['aHome', l.home], ['aSize', l.size], ['aUV', l.uv], ['aRand', l.rand], ['aInfo', l.info]] as const) g.setAttribute(k, new T.InstancedBufferAttribute(d, 4));
    this.glyphs = new T.Mesh(g, (this.glyphs?.material as T.Material) ?? raw(S.GLYPH_VERT, S.GLYPH_FRAG, this.u, OVER));
    this.glyphs.frustumCulled = false; this.glyphs.renderOrder = 1;
    this.scene.add(this.glyphs);
    this.pupil = l.pupil; this.secretSize = [l.secretW, l.secretH]; this.hasSecret = l.secretH > 0;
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

  /** Points the camera. The gate is the exported frame; the surface may extend past it. */
  /** Copies the last thumbnail into a 2D canvas. */
  grab(to: HTMLCanvasElement, w: number, h: number) {
    if (to.width !== w || to.height !== h) { to.width = w; to.height = h; }
    to.getContext('2d')!.drawImage(this.canvas, 0, this.canvas.height - h, w, h, 0, 0, w, h);
  }

  private aim(s: Shot, w: number, h: number, gate: Gate, i: Interaction | null) {
    const c = this.cam, u = this.u, fa = gate.w / gate.h, relief = this.look.relief * s.relief;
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
    const tz = s.z * (1 - near) + (this.pupil[2] - 0.5) * relief * near;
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
    set({ uPhase: s.phase, uIn: s.in, uInWidth: s.inWidth, uInField: s.inField, uInOrder: s.inOrder, uOut: s.out, uOutWidth: s.outWidth, uOutField: s.outField, uOutOrder: s.outOrder, uSpread: s.spread, uSwirl: s.swirl, uTurb: s.turb, uTumble: s.tumble, uDrift: 1, uBreathe: s.breathe, uRipple: s.ripple, uRippleAmp: s.rippleAmp, uBeat: s.beat, uTreble: s.treble, uSecret: this.hasSecret ? s.secret : 0, uSweep: s.sweep, uSweepAmp: s.sweepAmp, uAlpha: s.alpha, uShow: s.photo, uDust: this.look.light ? 0 : this.look.dust * s.dust, uRelight: this.look.light ? 0 : this.look.relight * s.relight });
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
    u.uBloomAmt.value = (0.02 + k.glow * 0.26) * s.bloom * (1 - 0.85 * s.photo * (1 - s.in)); u.uRays.value = k.light ? 0 : k.rays * s.rays * 0.8;
    u.uVignette.value = k.vignette * 0.85; u.uGrain.value = k.grain; u.uAberration.value = k.aberration + s.jolt * 1.6;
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
    this.gl.setScissorTest(false);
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
