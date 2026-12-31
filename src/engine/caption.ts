import { language } from '../translate/languages';
/** The lower third of a language film: the language in its own script, its English name, and the line itself. */
export interface CaptionText { title: string; name: string; line: string; family: string; code: string; rtl: boolean }
export function drawCaption(t: CaptionText, w: number, h: number, light: boolean, accent: string): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d')!, u = Math.min(w, h * 3.4) / 100, m = u * 7, ink = light ? '#1b1512' : '#fff6ec';
  const fit = (text: string, weight: number, px: number, family: string, room: number) => {
    let s = px;
    do { x.font = `${weight} ${s}px ${family}`; if (x.measureText(text).width <= room) break; s *= 0.94; } while (s > px * 0.45);
    return s;
  };
  x.textAlign = 'left'; x.fillStyle = ink; x.lang = language(t.code).voice;
  if (!light) { x.shadowColor = '#000b'; x.shadowBlur = u * 2.4; }
  const base = h - u * 8.5;
  x.globalAlpha = 0.86; fit(t.line, 500, u * 3.3, t.family, w - m * 2); x.direction = t.rtl ? 'rtl' : 'ltr'; x.fillText(t.line, m, base); x.direction = 'ltr';
  x.globalAlpha = 1;
  const s = fit(t.title, 750, u * 8.6, t.family, w - m * 2 - u * 16), y = base - u * 7;
  x.fillText(t.title, m, y);
  if (t.name && t.name !== t.title) { const at = m + x.measureText(t.title).width + s * 0.32; x.font = `500 ${u * 3.3}px 'Instrument Sans Variable',sans-serif`; x.fillStyle = light ? ink : accent; x.fillText(t.name, at, y); }
  return c;
}
