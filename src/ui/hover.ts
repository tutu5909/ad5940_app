/**
 * Hover read-out for the plots (DECISIONS A-029): the measured point nearest
 * to the mouse gets a marker, dashed lines down to the x axis and across to
 * its y axis, the values as tags on both axes, and a tooltip with the values.
 * It works the same in uPlot mode 1 (shared x) and mode 2 (x–y pairs), and
 * only adds DOM elements over the canvas, so PNG exports stay clean.
 */
import type uPlot from 'uplot';
import { getLang } from '../i18n';

export interface HoverOptions {
  /** uPlot mode 2: each series holds its own [x[], y[]]. */
  xy?: boolean;
  /** Extra tooltip lines for point i of series s (indices as plotted). */
  extra?: (u: uPlot, s: number, i: number) => string[];
}

export interface Candidate {
  s: number;
  i: number;
  px: number;
  py: number;
}

/** Nearest point to (mx, my) on screen; points outside the w×h area are skipped. */
export function nearest(points: Iterable<Candidate>, mx: number, my: number, w: number, h: number): Candidate | null {
  let best: Candidate | null = null;
  let bestD = Infinity;
  for (const p of points) {
    if (!Number.isFinite(p.px) || !Number.isFinite(p.py)) continue;
    if (p.px < -0.5 || p.px > w + 0.5 || p.py < -0.5 || p.py > h + 0.5) continue;
    const d = (p.px - mx) ** 2 + (p.py - my) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** A number with 4 significant digits, in the page's number format. */
export function fmtNum(v: number, lang: string = getLang()): string {
  if (!Number.isFinite(v)) return String(v);
  const r = Number(v.toPrecision(4));
  return r.toLocaleString(lang === 'pl' ? 'pl-PL' : 'en-US', { maximumFractionDigits: 12, useGrouping: Math.abs(r) >= 1e4 });
}

/** "E / mV" and 12.3 → "E = 12.3 mV"; a label without a unit → "Z = 12.3". */
export function fmtValue(label: string, v: number, lang: string = getLang()): string {
  const m = /^(.*?)\s*\/\s*(.+)$/.exec(label.trim());
  const name = m ? m[1]! : label.trim();
  const unit = m ? ` ${m[2]!}` : '';
  return `${name} = ${fmtNum(v, lang)}${unit}`;
}

interface Track {
  xs: ArrayLike<number | null | undefined>;
  ys: ArrayLike<number | null | undefined>;
  sx: string;
  sy: string;
}

function track(u: uPlot, s: number, xy: boolean): Track | null {
  const ser = u.series[s] as (uPlot.Series & { facets?: { scale: string }[] }) | undefined;
  if (!ser || ser.show === false) return null;
  if (xy) {
    const d = u.data[s] as unknown as [number[], number[]] | null;
    if (!d) return null;
    return { xs: d[0] ?? [], ys: d[1] ?? [], sx: ser.facets?.[0]?.scale ?? 'x', sy: ser.facets?.[1]?.scale ?? 'y' };
  }
  return { xs: u.data[0] ?? [], ys: (u.data[s] ?? []) as ArrayLike<number | null>, sx: 'x', sy: ser.scale ?? 'y' };
}

/**
 * Mode 1, one measurement: the other quantities at the same x (e.g. E when
 * the mouse is on I in CA, φ when it is on |Z| in Bode), by series label.
 */
export function companions(u: uPlot, s: number, i: number): string[] {
  const out: string[] = [];
  for (let k = 1; k < u.series.length; k++) {
    const sr = u.series[k]!;
    const v = (u.data[k] as ArrayLike<number | null | undefined> | undefined)?.[i];
    if (k === s || sr.show === false || v == null || !Number.isFinite(v)) continue;
    out.push(fmtValue(String(sr.label ?? ''), v));
  }
  return out;
}

function strokeOf(u: uPlot, s: number): string {
  const st = u.series[s]?.stroke as unknown;
  const v = typeof st === 'function' ? (st as (u: uPlot, s: number) => unknown)(u, s) : st;
  return typeof v === 'string' ? v : '#333';
}

function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  d.hidden = true;
  return d;
}

export function hoverPlugin(opts: HoverOptions = {}): uPlot.Plugin {
  const xy = opts.xy ?? false;
  let mouse: [number, number] | null = null;
  let frame = 0;
  const vLine = div('hv-line hv-v');
  const hLine = div('hv-line hv-h');
  const dot = div('hv-dot');
  const xTag = div('hv-tag hv-xtag');
  const yTag = div('hv-tag hv-ytag');
  const tip = div('hv-tip');
  const all = [vLine, hLine, dot, xTag, yTag, tip];

  const hide = (): void => {
    for (const e of all) e.hidden = true;
  };

  function* candidates(u: uPlot): Generator<Candidate> {
    for (let s = 1; s < u.series.length; s++) {
      const tr = track(u, s, xy);
      if (!tr) continue;
      const n = Math.min(tr.xs.length, tr.ys.length);
      for (let i = 0; i < n; i++) {
        const x = tr.xs[i];
        const y = tr.ys[i];
        if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) continue;
        yield { s, i, px: u.valToPos(x, tr.sx), py: u.valToPos(y, tr.sy) };
      }
    }
  }

  function show(u: uPlot): void {
    if (!mouse) return hide();
    const w = u.over.clientWidth;
    const hh = u.over.clientHeight;
    const c = nearest(candidates(u), mouse[0], mouse[1], w, hh);
    if (!c) return hide();
    const tr = track(u, c.s, xy)!;
    const x = tr.xs[c.i] as number;
    const y = tr.ys[c.i] as number;
    const yAxis = u.axes.find((a, k) => k > 0 && (a.scale ?? 'y') === tr.sy) ?? u.axes[1];
    const right = yAxis?.side === 1;
    const color = strokeOf(u, c.s);
    const ox = u.over.offsetLeft;
    const oy = u.over.offsetTop;

    // Lines from the point to the axes (inside the plot area).
    Object.assign(vLine.style, { left: `${ox + c.px}px`, top: `${oy + c.py}px`, height: `${Math.max(0, hh - c.py)}px` });
    Object.assign(hLine.style, right
      ? { left: `${ox + c.px}px`, top: `${oy + c.py}px`, width: `${Math.max(0, w - c.px)}px` }
      : { left: `${ox}px`, top: `${oy + c.py}px`, width: `${Math.max(0, c.px)}px` });
    Object.assign(dot.style, { left: `${ox + c.px}px`, top: `${oy + c.py}px`, borderColor: color });

    // The values as tags on the axes, where the lines meet them.
    xTag.textContent = fmtNum(x);
    Object.assign(xTag.style, { left: `${ox + c.px}px`, top: `${oy + hh + 2}px` });
    yTag.textContent = fmtNum(y);
    yTag.style.top = `${oy + c.py}px`;
    yTag.classList.toggle('hv-right', right);
    if (right) {
      yTag.style.left = `${ox + w + 2}px`;
      yTag.style.right = '';
    } else {
      yTag.style.left = '';
      yTag.style.right = `${(u.over.parentElement?.clientWidth ?? 0) - ox + 2}px`;
    }

    // Tooltip: series name (several), x, y, extras.
    const dataSeries = u.series.filter((sr, k) => k > 0 && sr.show !== false).length;
    const lines: string[] = [];
    const name = u.series[c.s]?.label;
    const named = dataSeries > 1 && typeof name === 'string' && name !== '' && name !== yAxis?.label;
    if (named) lines.push(name);
    lines.push(fmtValue(String(u.axes[0]?.label ?? 'x'), x));
    lines.push(fmtValue(String(yAxis?.label ?? 'y'), y));
    if (opts.extra) lines.push(...opts.extra(u, c.s, c.i));
    tip.replaceChildren(...lines.map((l, k) => {
      const e = document.createElement('div');
      e.textContent = l;
      if (k === 0 && named) e.className = 'hv-name';
      return e;
    }));
    tip.style.borderColor = color;
    for (const e of all) e.hidden = false;
    // Keep the tooltip inside the plot area: flip left/up near the edges.
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    const tx = c.px + 12 + tw > w ? c.px - 12 - tw : c.px + 12;
    const ty = c.py - 12 - th < 0 ? c.py + 12 : c.py - 12 - th;
    Object.assign(tip.style, { left: `${ox + Math.max(0, tx)}px`, top: `${oy + Math.max(0, Math.min(ty, hh - th))}px` });
  }

  const schedule = (u: uPlot): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      show(u);
    });
  };

  return {
    hooks: {
      init: (u: uPlot) => {
        u.over.parentElement?.append(...all);
        u.over.addEventListener('pointermove', (e) => {
          const r = u.over.getBoundingClientRect();
          mouse = [e.clientX - r.left, e.clientY - r.top];
          schedule(u);
        });
        u.over.addEventListener('pointerleave', () => {
          mouse = null;
          hide();
        });
      },
      // New data during a live run: follow the point under the mouse.
      draw: (u: uPlot) => {
        if (mouse) schedule(u);
      },
      destroy: () => {
        if (frame) cancelAnimationFrame(frame);
      },
    },
  };
}
