/**
 * PNG of the plot: the uPlot canvases (axes and lines are drawn there) on the
 * background of the theme (the axes are drawn in its colours), with a title line and a legend of the shown measurements
 * and the notes (values of a fit) under them. The size is that of the plot on the screen times the device
 * pixel ratio.
 */
import type { PlotPart } from './plots';
import type { PlotColors } from './theme';

export interface LegendItem {
  name: string;
  color: string;
}

const LIGHT = { bg: '#ffffff', ink: '#1d2420', muted: '#4d5651' };

/** Break a text at spaces into lines no wider than max. */
export function wrap(text: string, max: number, width: (s: string) => number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && width(next) > max) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

export function composePng(parts: PlotPart[], title: string, legend: LegendItem[], footer: string, colors: Pick<PlotColors, 'bg' | 'ink' | 'muted'> = LIGHT, notes: string[] = []): HTMLCanvasElement {
  const dpr = parts[0] ? parts[0].canvas.width / Math.max(1, parts[0].canvas.clientWidth || parts[0].canvas.width) : 1;
  const s = (v: number): number => Math.round(v * dpr);
  const pad = s(12);
  const gap = s(16);
  const lineH = s(18);
  const hasTitles = parts.some((p) => p.title);
  const partTitleH = hasTitles ? lineH : 0;
  const plotW = parts.reduce((a, p) => a + p.canvas.width, 0) + gap * Math.max(0, parts.length - 1);
  const plotH = Math.max(0, ...parts.map((p) => p.canvas.height));

  // Legend in rows that fit the width.
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = `${s(12)}px system-ui, sans-serif`;
  const rows: { item: LegendItem; x: number }[][] = [[]];
  let x = 0;
  const width = Math.max(plotW, s(360)) + 2 * pad;
  for (const item of legend) {
    const w = s(22) + probe.measureText(item.name).width + s(18);
    if (x > 0 && x + w > width - 2 * pad) {
      rows.push([]);
      x = 0;
    }
    rows[rows.length - 1]!.push({ item, x });
    x += w;
  }
  const legendH = legend.length ? rows.length * lineH + s(6) : 0;
  const noteRows = notes.flatMap((n) => wrap(n, width - 2 * pad, (v) => probe.measureText(v).width));
  const notesH = noteRows.length ? noteRows.length * lineH + s(6) : 0;
  const height = pad + lineH + s(6) + partTitleH + plotH + s(8) + legendH + notesH + lineH + pad;

  const c = document.createElement('canvas');
  c.width = Math.ceil(width);
  c.height = Math.ceil(height);
  const g = c.getContext('2d')!;
  g.fillStyle = colors.bg;
  g.fillRect(0, 0, c.width, c.height);
  g.textBaseline = 'middle';
  g.fillStyle = colors.ink;
  g.font = `600 ${s(14)}px system-ui, sans-serif`;
  g.fillText(title, pad, pad + lineH / 2);
  let y = pad + lineH + s(6);
  let px = pad;
  g.font = `${s(12)}px system-ui, sans-serif`;
  for (const p of parts) {
    if (hasTitles) {
      g.fillStyle = colors.muted;
      g.fillText(p.title, px, y + lineH / 2);
    }
    g.drawImage(p.canvas, px, y + partTitleH);
    px += p.canvas.width + gap;
  }
  y += partTitleH + plotH + s(8);
  for (const row of rows) {
    for (const { item, x: lx } of row) {
      g.fillStyle = item.color;
      g.fillRect(pad + lx, y + lineH / 2 - s(2), s(16), s(4));
      g.fillStyle = colors.ink;
      g.fillText(item.name, pad + lx + s(22), y + lineH / 2);
    }
    y += lineH;
  }
  if (legend.length) y += s(6);
  g.fillStyle = colors.ink;
  for (const row of noteRows) {
    g.fillText(row, pad, y + lineH / 2);
    y += lineH;
  }
  if (noteRows.length) y += s(6);
  g.fillStyle = colors.muted;
  g.font = `${s(11)}px system-ui, sans-serif`;
  g.fillText(footer, pad, y + lineH / 2);
  return c;
}

export function downloadCanvas(c: HTMLCanvasElement, filename: string): Promise<void> {
  return new Promise((resolve, reject) => {
    c.toBlob((blob) => {
      if (!blob) return reject(new Error('toBlob'));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      resolve();
    }, 'image/png');
  });
}
