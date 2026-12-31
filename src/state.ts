import type { Look } from './engine/renderer';
import type { Ending } from './engine/sequences';
import { FIRST_LANGUAGES } from './translate/languages';

export interface Settings extends Look {
  text: string; secret: string; caps: boolean; font: string;
  density: number; faceDetail: number; tracking: number; leading: number; wordGap: number;
  style: string;
  sequence: string; duration: number; ending: Ending; camera: number;
  score: string; volume: number; react: number;
  format: string; resolution: number; fps: number; container: 'mp4' | 'webm'; quality: number; shutter: boolean;
  // languages
  phrase: string; source: string; langs: string[]; lines: Record<string, string>; weave: boolean; captions: boolean;
}

export interface Style { id: string; name: string; patch: Partial<Settings> }

const same = (s: string[]) => ({ stops: s, stops2: s, blend: 0 });
const NEUTRAL: Partial<Settings> = {
  size: 1, weight: 0.22, halo: 0.42, ink: 0.75, exposure: 1, contrast: 0.15, clarity: 0.45, backdrop: 0.3, edge: 0.16, tint: 0.35, halftone: 0.7,
  palette: 0, blend: 0, angle: 45, saturation: 1.1, light: false, glow: 0.4, rays: 0.4, dust: 0.5, grain: 0.35, vignette: 0.5, aberration: 0.15, relief: 0.5, relight: 0.4, caps: true, font: 'archivo', tracking: 0.03, leading: 0.05, wordGap: 0.28,
};

export const STYLES: Style[] = [
  { id: 'natural', name: 'Natural', patch: { ...same(['#0d0a09', '#6b4a3c', '#d8a483', '#fff1e2']), bg0: '#1a1210', bg1: '#070505', accent: '#ffc9a0' } },
  { id: 'silver', name: 'Silver print', patch: { palette: 1, ...same(['#0b0b0c', '#5a5753', '#c3bdb3', '#fffaf0']), bg0: '#161514', bg1: '#050505', accent: '#fff2dc', contrast: 0.35, glow: 0.3, grain: 0.7, aberration: 0, font: 'shoulders' } },
  { id: 'safelight', name: 'Safelight', patch: { palette: 1, ...same(['#1a0303', '#8a120c', '#ff4a2e', '#ffe3cf']), bg0: '#2a0705', bg1: '#080202', accent: '#ff5a38', contrast: 0.3, glow: 0.6, rays: 0.6, font: 'anybody' } },
  { id: 'newsprint', name: 'Newsprint', patch: { palette: 1, light: true, ...same(['#15120f', '#3b342c', '#7c7061', '#b9ab95']), bg0: '#efe5d1', bg1: '#d9cbb0', accent: '#b3261e', font: 'fraunces', caps: false, contrast: 0.3, glow: 0, rays: 0, dust: 0, vignette: 0.25, grain: 0.6, aberration: 0, backdrop: 0.45, leading: 0.04, weight: 0.2 } },
  { id: 'cyanotype', name: 'Cyanotype', patch: { palette: 1, ...same(['#0a2a4a', '#2f6f9f', '#a9d3e4', '#fbfff6']), bg0: '#0e3a63', bg1: '#061d38', accent: '#d9f4ff', contrast: 0.25, glow: 0.22, grain: 0.6, rays: 0.25, aberration: 0, font: 'fraunces', caps: false, leading: 0.04, weight: 0.22 } },
  { id: 'phosphor', name: 'Phosphor', patch: { palette: 1, ...same(['#02110a', '#0b6b3a', '#4dff9a', '#eafff0']), bg0: '#04190f', bg1: '#010604', accent: '#7dffb4', contrast: 0.35, glow: 0.75, font: 'mono', grain: 0.4, aberration: 0.4, wordGap: 0.6 } },
  { id: 'goldleaf', name: 'Gold leaf', patch: { palette: 1, stops: ['#1a0f05', '#7d4a12', '#e8b04a', '#fff3c4'], stops2: ['#140a08', '#8a3b1c', '#f0a070', '#fff0dc'], blend: 0.7, bg0: '#0d2420', bg1: '#040d0c', accent: '#ffd98a', relight: 0.9, glow: 0.45, font: 'fraunces', weight: 0.2 } },
  { id: 'infrared', name: 'Infrared', patch: { palette: 1, stops: ['#0a0f3c', '#3a2bd0', '#ff3d6e', '#fff27a'], stops2: ['#052b3f', '#0a8fb0', '#ff7a3c', '#fffbd6'], blend: 1, angle: 60, bg0: '#101542', bg1: '#04061a', accent: '#ff7d92', glow: 0.55, contrast: 0.25, font: 'shoulders' } },
  { id: 'tide', name: 'Tide', patch: { palette: 0.85, stops: ['#04161a', '#0c6b72', '#7fe0cf', '#fdfff2'], stops2: ['#1c0a12', '#a3324c', '#ff9d7a', '#fff4e4'], blend: 1, angle: 0, bg0: '#0b2226', bg1: '#040a0c', accent: '#bff7e8', glow: 0.45 } },
];

export const DEFAULTS: Settings = {
  ...(NEUTRAL as Settings), ...(STYLES[0].patch as Settings),
  text: '', secret: '', density: 0.5, faceDetail: 0.6, style: 'natural',
  sequence: 'constellation', duration: 11, ending: 'dissolve', camera: 1,
  score: 'drift', volume: 0.8, react: 0.6,
  format: '4:5', resolution: 1080, fps: 30, container: 'mp4', quality: 0.7, shutter: false,
  phrase: '', source: 'en', langs: [], lines: {}, weave: false, captions: true, tongue: 0,
};
/** Where the languages section starts. */
export const WORLD_DEFAULTS: Settings = { ...DEFAULTS, density: 0.5, faceDetail: 0.6, backdrop: 0.62, leading: 0.1, wordGap: 0.3, edge: 0.1, sequence: 'tour', duration: 20, langs: FIRST_LANGUAGES };
export const wordsFor = (density: number) => Math.round((700 * Math.pow(22, density)) / 50) * 50;

export const withStyle = (s: Settings, id: string): Settings => {
  const st = STYLES.find((x) => x.id === id) ?? STYLES[0];
  // The typed words, density and film settings stay; the look is replaced as a whole.
  const spacing = s.langs.length ? { wordGap: s.wordGap, leading: s.leading, backdrop: Math.max(s.backdrop, st.patch.backdrop ?? 0), edge: s.edge } : {};
  return { ...s, ...NEUTRAL, ...st.patch, ...spacing, style: st.id };
};
export const countFor = (density: number) => Math.round(2500 * Math.pow(24, density) / 100) * 100;
export const FORMATS: Record<string, number> = { '9:16': 9 / 16, '4:5': 4 / 5, '1:1': 1, '16:9': 16 / 9 };

const pick = <X,>(a: readonly X[]) => a[(Math.random() * a.length) | 0];
const hsl = (h: number, s: number, l: number) => {
  const f = (n: number) => { const k = (n + (((h % 360) + 360) % 360) / 30) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
};

/** Surprise: invents a whole look and film. Hues follow simple harmonies so results stay pleasant. */
export function surprise(s: Settings, sequences: { id: string; seconds: number }[], fonts: string[]): Settings {
  const r = Math.random, h = r() * 360, gap = pick([25, 40, 150, 180, 210]), seq = pick(sequences.filter((q) => q.id !== s.sequence));
  const base = withStyle(s, pick(STYLES).id);
  if (r() < 0.65) {
    const mk = (a: number) => [hsl(a - 20, 0.7, 0.05), hsl(a, 0.75, 0.3), hsl(a + 18, 0.9, 0.64), hsl(a + 40, 0.9, 0.93)];
    Object.assign(base, { palette: pick([0.75, 1]), light: false, stops: mk(h), stops2: mk(h + gap), blend: r(), angle: Math.round(r() * 360), bg0: hsl(h + gap, 0.5, 0.1), bg1: hsl(h, 0.6, 0.025), accent: hsl(h + 25, 0.95, 0.78), glow: 0.3 + r() * 0.5, rays: r() * 0.8, dust: r(), aberration: r() * 0.5, contrast: 0.15 + r() * 0.3 });
  }
  return { ...base, style: 'custom', font: pick(fonts), relief: 0.3 + r() * 0.6, relight: r(), faceDetail: 0.45 + r() * 0.45, leading: r() * 0.18, sequence: seq.id, duration: seq.seconds, score: pick(['drift', 'pulse', 'glass']), ending: pick(['dissolve', 'loop', 'hold'] as const) };
}
