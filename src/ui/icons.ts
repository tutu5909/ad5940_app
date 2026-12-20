/** Small line icons: the potential waveform E(t) of each technique, and the settings gear. */
import type { Technique } from '../proto/protocol';

const NS = 'http://www.w3.org/2000/svg';

const WAVE: Record<Technique, string> = {
  cv: '<path d="M2 18 L11 4 L20 18 L29 4"/>',
  lsv: '<path d="M2 18 L29 4"/>',
  dpv: '<path d="M2 18h4v-2h2v2h3v-5h2v2h3v-5h2v2h3v-5h2v2h4"/>',
  swv: '<path d="M2 18h3v-6h3v4h3v-8h3v4h3v-8h3v4h3v-6h4"/>',
  ca: '<path d="M2 16h9V6h9v6h9"/>',
  ocp: '<path d="M2 11h27" stroke-dasharray="3 3"/><circle cx="15.5" cy="11" r="2.5"/>',
  eis: '<path d="M2 11 C4 2, 7 2, 9 11 S14 20, 16 11 S21 2, 23 11 S27 20, 29 11"/>',
};

function svg(viewBox: string, w: number, hh: number, inner: string, cls: string, strokeWidth = 2): SVGSVGElement {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', viewBox);
  el.setAttribute('width', String(w));
  el.setAttribute('height', String(hh));
  el.setAttribute('fill', 'none');
  el.setAttribute('stroke', 'currentColor');
  el.setAttribute('stroke-width', String(strokeWidth));
  el.setAttribute('stroke-linecap', 'round');
  el.setAttribute('stroke-linejoin', 'round');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('class', cls);
  // Static markup of this file only.
  el.innerHTML = inner;
  return el;
}

export function waveIcon(tech: Technique, size = 30): SVGSVGElement {
  return svg('0 0 31 22', size, Math.round((size * 22) / 31), WAVE[tech], 'wave');
}

export function gearIcon(): SVGSVGElement {
  return svg(
    '0 0 24 24',
    18,
    18,
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    'gear',
  );
}

/** DE-9 socket J2 seen from the front, with WE (5), RE (3) and CE (1) coloured as the cable (guide step 2). */
export function de9Icon(): SVGSVGElement {
  const colour: Record<number, string> = { 1: '#d33a2f', 3: '#f4f4f4', 5: '#1a8a4a' };
  const top = [1, 2, 3, 4, 5]
    .map((n, i) => `<circle cx="${32 + i * 26}" cy="34" r="8" fill="${colour[n] ?? 'var(--surface-2)'}" stroke="var(--muted)" stroke-width="1"/><text x="${32 + i * 26}" y="21" text-anchor="middle" font-size="10" fill="var(--muted)" stroke="none">${n}</text>`)
    .join('');
  const bottom = [6, 7, 8, 9]
    .map((n, i) => `<circle cx="${45 + i * 26}" cy="64" r="8" fill="var(--surface-2)" stroke="var(--muted)" stroke-width="1"/><text x="${45 + i * 26}" y="86" text-anchor="middle" font-size="10" fill="var(--muted)" stroke="none">${n}</text>`)
    .join('');
  return svg('0 0 170 96', 170, 96, `<path d="M8 10 H162 L148 88 H22 Z" fill="var(--surface)" stroke="var(--muted)"/>${top}${bottom}`, 'de9', 2);
}
