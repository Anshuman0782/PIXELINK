type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') e.className = v as string;
    else if (k in e && k !== 'list' && typeof v !== 'object') (e as unknown as Props)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...kids.filter((c): c is Node | string => !!c));
  return e;
}

const ICONS: Record<string, string> = {
  play: '<path d="M8 5.500v13l10.500-6.500z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8.500 6v12M15.500 6v12" stroke-width="3"/>',
  compare: '<path d="M12 3.500v17M4 7h5v10H4zM15 7h5v10h-5z"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.500"/><path d="M8.700 8.700h.01M15.300 15.300h.01M12 12h.01M15.300 8.700h.01M8.700 15.300h.01" stroke-width="2.400"/>',
  undo: '<path d="M8.500 5 4.500 9l4 4M5 9h8.500a5.500 5.500 0 0 1 0 11H9"/>',
  photo: '<rect x="3.500" y="5" width="17" height="14" rx="2.500"/><path d="m4 16.500 4.800-4.600 3.700 3.500 2.700-2.400 4.800 4"/><circle cx="15.500" cy="9.500" r="1.200"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  plus: '<path d="M12 5.500v13M5.500 12h13"/>', minus: '<path d="M5.500 12h13"/>',
  sound: '<path d="M5 9.700v4.600h3.200L12.500 18V6L8.200 9.700z"/><path d="M15.700 9.200a4 4 0 0 1 0 5.600M18 6.800a7.400 7.400 0 0 1 0 10.400"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};
export function icon(name: string): SVGElement {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  return t.content.firstElementChild as SVGElement;
}
let uid = 0;
export const nextId = (p: string) => `${p}-${++uid}`;

export interface Control { el: HTMLElement; sync: () => void }

export function slider(o: { label: string; min: number; max: number; step?: number; get: () => number; set: (v: number) => void; show?: (v: number) => string; reset?: number }): Control {
  const id = nextId('s'), out = h('output', { htmlFor: id });
  const input = h('input', { type: 'range', id, min: String(o.min), max: String(o.max), step: String(o.step ?? (o.max - o.min) / 100) });
  const paint = () => {
    const v = +input.value;
    input.style.setProperty('--p', `${((v - o.min) / (o.max - o.min)) * 100}%`);
    const text = o.show ? o.show(v) : String(Math.round(((v - o.min) / (o.max - o.min)) * 100));
    out.textContent = text; input.setAttribute('aria-valuetext', text);
  };
  input.addEventListener('input', () => { paint(); o.set(+input.value); });
  if (o.reset !== undefined) input.addEventListener('dblclick', () => { input.value = String(o.reset); paint(); o.set(o.reset!); });
  const sync = () => { input.value = String(o.get()); paint(); };
  sync();
  return { el: h('div', { class: 'ctl' }, h('label', { htmlFor: id }, o.label), out, input), sync };
}

export function choice<V extends string | number>(o: { label: string; options: { value: V; name: string }[]; get: () => V; set: (v: V) => void; hidden?: boolean }): Control {
  const id = nextId('c');
  const buttons = o.options.map((x) => h('button', { type: 'button', role: 'radio', onclick: () => { o.set(x.value); sync(); } }, x.name));
  const group = h('div', { class: 'seg', role: 'radiogroup', 'aria-labelledby': id }, ...buttons);
  group.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const i = (buttons.indexOf(document.activeElement as HTMLButtonElement) + d + buttons.length) % buttons.length;
    buttons[i].focus(); buttons[i].click();
  });
  const sync = () => buttons.forEach((b, i) => { const on = o.options[i].value === o.get(); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
  sync();
  return { el: h('div', { class: 'pick' }, h('span', { id, class: o.hidden ? 'sr' : 'name' }, o.label), group), sync };
}

export function toggle(o: { label: string; get: () => boolean; set: (v: boolean) => void }): Control {
  const input = h('input', { type: 'checkbox', id: nextId('t'), role: 'switch', onchange: () => o.set(input.checked) });
  const sync = () => { input.checked = o.get(); };
  sync();
  return { el: h('label', { class: 'switch' }, h('span', {}, o.label), input), sync };
}

export function colour(o: { label: string; get: () => string; set: (v: string) => void }): Control {
  const input = h('input', { type: 'color', 'aria-label': o.label, title: o.label, oninput: () => o.set(input.value) });
  const sync = () => { input.value = o.get(); };
  sync();
  return { el: input, sync };
}
