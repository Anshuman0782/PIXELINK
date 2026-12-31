import { MAX_ZOOM, type Found, type Studio } from '../studio';
import { language } from '../translate/languages';
import { h, icon } from './dom';

/** Looking around in the artwork: wheel, drag, pinch, double tap and keys, plus the label on each word. */
export function viewer(view: HTMLCanvasElement, studio: Studio, blocked: () => boolean) {
  const name = h('strong'), english = h('span'), word = h('p', { class: 'said' }), line = h('p', { class: 'line-in' });
  const listen = h('button', { type: 'button', class: 'chip', onclick: () => speak() }, icon('sound'), 'Listen'), closer = h('button', { type: 'button', class: 'chip', onclick: () => { if (held) studio.flyToWord(held); } }, icon('plus'), 'Closer');
  const tip = h('div', { class: 'tip', role: 'status' }, h('div', { class: 'who' }, name, english), word, line, h('div', { class: 'acts' }, listen, closer));
  const amount = h('button', { type: 'button', class: 'amount', title: 'Fit the whole picture (0)', 'aria-label': 'Fit the whole picture', onclick: () => { drop(); studio.fit(); } }, '100%');
  const middle = (): [number, number] => [studio.gate.x + studio.gate.w / 2, studio.gate.y + studio.gate.h / 2];
  const by = (k: number) => studio.zoomAt(...middle(), k);
  const hud = h('div', { class: 'zoom', role: 'group', 'aria-label': 'Zoom' }, h('button', { type: 'button', 'aria-label': 'Zoom in', title: 'Zoom in (+)', onclick: () => by(1.8) }, icon('plus')), amount, h('button', { type: 'button', 'aria-label': 'Zoom out', title: 'Zoom out (−)', onclick: () => by(1 / 1.8) }, icon('minus')));
  const touch = matchMedia('(pointer:coarse)').matches;
  const hint = h('p', { class: 'hint' }, touch ? 'Pinch to zoom, then tap any word' : 'Scroll to zoom, drag to move, click any word');

  let held: Found | null = null, pinned = false, hintDone = false;
  const local = (code: string) => { const v = language(code).voice.toLowerCase(); return typeof speechSynthesis === 'undefined' ? undefined : speechSynthesis.getVoices().find((x) => x.localService && (x.lang.toLowerCase().replace('_', '-') === v || x.lang.toLowerCase().split(/[-_]/)[0] === v.split('-')[0])); };
  function speak() {
    if (!held) return;
    const v = local(held.code), u = new SpeechSynthesisUtterance(held.line);
    if (!v) return;
    u.voice = v; u.lang = v.lang; u.rate = 0.9; speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
  function show(f: Found | null, pin = false) {
    if (!f) { if (!held) return; held = null; pinned = false; tip.classList.remove('on', 'pinned'); studio.mark(null); return; }
    const l = language(f.code);
    if (held?.index !== f.index) { name.textContent = l.native; name.lang = l.voice; english.textContent = l.name === l.native ? '' : l.name; word.textContent = f.word; word.lang = line.lang = l.voice; word.dir = line.dir = 'auto'; line.textContent = f.line; }
    held = f; pinned = pin; tip.classList.add('on'); tip.classList.toggle('pinned', pin);
    listen.hidden = !pin || !local(f.code); studio.mark(f); follow();
  }
  const drop = () => show(null);
  /** Keeps the label beside its word while the picture moves. */
  function follow() {
    const f = held && studio.marked();
    if (!f) { if (held) drop(); return; }
    closer.hidden = f.hw > studio.gate.w * 0.16;
    const g = studio.gate, w = tip.offsetWidth, t = tip.offsetHeight, room = g.x + g.w, over = f.y - f.hh - t - 12, below = f.y + f.hh + 12, low = innerHeight - t - 8;
    const x = Math.max(8, Math.min(Math.max(room, g.x + w) - w + 20, innerWidth - w - 8, f.x - w / 2)), y = over > 8 ? over : below < low ? below : Math.max(8, f.y - t / 2);
    tip.style.transform = `translate(${Math.round(x)}px,${Math.round(Math.min(low, y))}px)`;
    tip.classList.toggle('off', f.x < g.x - 30 || f.x > room + 30 || f.y < g.y - 30 || f.y > g.y + g.h + 30);
  }
  let shown = '';
  function tick() {
    if (held) follow();
    const z = studio.zoom, t = z < 10 ? `${Math.round(z * 100)}%` : `${Math.round(z)}×`;
    if (t !== shown) { shown = t; amount.textContent = t; hud.classList.toggle('in', z > 1.01); view.classList.toggle('near', z > 1.01); if (z > 1.3) endHint(); }
  }
  const endHint = () => { if (!hintDone) { hintDone = true; hint.classList.remove('on'); } };
  const offer = () => { if (!hintDone && studio.section === 'languages') { hint.classList.add('on'); setTimeout(() => hint.classList.remove('on'), 9000); } };

  // ---------- gestures ----------
  const down = new Map<number, { x: number; y: number }>();
  let moved = 0, vx = 0, vy = 0, stamp = 0, span = 0, last = { x: 0, y: 0, at: 0 }, peek = 0;
  const roams = () => studio.section === 'languages' || studio.zoom > 1.01;
  view.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (blocked()) return;
    if (!pinned) drop();
    studio.zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode ? 30 : 1))) * (e.ctrlKey ? 0.011 : 0.0021)));
  }, { passive: false });
  view.addEventListener('pointerdown', (e) => {
    if (blocked() || (e.pointerType === 'mouse' && e.button)) return;
    down.set(e.pointerId, { x: e.clientX, y: e.clientY }); view.setPointerCapture(e.pointerId);
    if (down.size === 1) { moved = 0; vx = vy = 0; stamp = e.timeStamp; } else { const [a, b] = [...down.values()]; span = Math.hypot(a.x - b.x, a.y - b.y); moved = 99; }
  });
  view.addEventListener('pointermove', (e) => {
    const p = down.get(e.pointerId);
    if (!p) { // just looking
      if (e.pointerType !== 'mouse' || pinned || blocked() || studio.section !== 'languages') return;
      const { clientX: x, clientY: y } = e;
      cancelAnimationFrame(peek); peek = requestAnimationFrame(() => { const g = studio.gate, inside = x > g.x && x < g.x + g.w && y > g.y && y < g.y + g.h; if (!pinned && !down.size) show(inside ? studio.find(x, y, 2) : null); });
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (down.size === 2) {
      const [a, b] = [...down.values()], s = Math.hypot(a.x - b.x, a.y - b.y);
      studio.panBy(dx / 2, dy / 2);
      if (span > 0 && s > 0) studio.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, s / span);
      span = s;
      return;
    }
    moved += Math.hypot(dx, dy);
    if (!roams() || moved < 5) return;
    if (!pinned) drop();
    if (studio.mode === 'film') return;
    view.classList.add('moving');
    const dt = Math.max(1, e.timeStamp - stamp); stamp = e.timeStamp;
    vx = vx * 0.6 + (dx / dt) * 0.4; vy = vy * 0.6 + (dy / dt) * 0.4;
    studio.panBy(dx, dy);
  });
  const up = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return;
    view.classList.remove('moving');
    if (down.size || e.type === 'pointercancel') { if (down.size) moved = 99; return; }
    if (moved > 5) { if (roams() && moved < 1e6 && e.timeStamp - stamp < 60 && Math.hypot(vx, vy) > 0.15) studio.panBy(vx * 150, vy * 150); if (moved < 12) tap(e); return; }
    tap(e);
  };
  function tap(e: PointerEvent) {
    const twice = e.timeStamp - last.at < 340 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 26;
    last = { x: e.clientX, y: e.clientY, at: twice ? 0 : e.timeStamp };
    if (twice) { drop(); if (studio.zoom > MAX_ZOOM * 0.4) studio.fit(); else studio.zoomAt(e.clientX, e.clientY, 3); return; }
    if (studio.section === 'languages') { const f = studio.find(e.clientX, e.clientY, e.pointerType === 'mouse' ? 3 : 12); show(pinned && held?.index === f?.index ? null : f, true); }
    else if (studio.mode === 'rest') studio.burst(e.clientX, e.clientY);
  }
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  view.addEventListener('pointerleave', () => { cancelAnimationFrame(peek); if (!pinned && !down.size) drop(); });

  /** Zoom and move with the keyboard. Returns true when the key was used. */
  function key(k: string): boolean {
    const step = 90;
    if (k === '+' || k === '=') by(1.5); else if (k === '-' || k === '_') by(1 / 1.5); else if (k === '0') { drop(); studio.fit(); }
    else if (k === 'Escape' && held) drop();
    else if (studio.zoom > 1.01 && studio.mode === 'rest' && k.startsWith('Arrow')) studio.panBy(k === 'ArrowLeft' ? step : k === 'ArrowRight' ? -step : 0, k === 'ArrowUp' ? step : k === 'ArrowDown' ? -step : 0);
    else return false;
    return true;
  }
  return { tip, hud, hint, tick, drop, key, offer };
}
