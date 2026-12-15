/**
 * Live plots with uPlot (DECISIONS A-013).
 *  - IE: current against potential (CV, LSV, DPV, SWV). E goes up and down,
 *    so this uses uPlot mode 2 (x–y pairs) with its own path builder.
 *  - It: current against time with the potential on a second axis (CA).
 *  - Et: potential against time (OCP).
 *  - EIS: Nyquist (−Zim against Zre, equal scales) and Bode (|Z| and phase
 *    against log f).
 * Current is shown in nA, µA or mA, whichever fits the largest value.
 */
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { t } from '../i18n';
import type { PlotKind } from '../tech/defs';
import type { Measurement } from '../tech/measurement';
import { h } from './dom';

const C = {
  main: '#0b6e4f',
  second: '#b5651d',
  third: '#5a6fb3',
  grid: '#e6e9e5',
  axis: '#4d5651',
};

/** Above this many points, plots draw every k-th point (data stay whole). */
export const PLOT_MAX_POINTS = 20_000;

export interface CurrentUnit {
  unit: string;
  div: number;
}

/** Pick nA, µA or mA for the largest |I| (in nA). */
export function currentUnit(maxAbs_nA: number): CurrentUnit {
  if (maxAbs_nA >= 1e6) return { unit: 'mA', div: 1e6 };
  if (maxAbs_nA >= 1e3) return { unit: 'µA', div: 1e3 };
  return { unit: 'nA', div: 1 };
}

export function maxAbs(a: number[]): number {
  let m = 0;
  for (const v of a) if (Number.isFinite(v) && Math.abs(v) > m) m = Math.abs(v);
  return m;
}

/** Range with 5 % margin; a flat or empty range gets a sensible width. */
export function padRange(min: number, max: number, minWidth = 1): [number, number] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [-minWidth, minWidth];
  if (max - min < minWidth * 1e-9) {
    const c = (min + max) / 2;
    const w = Math.max(Math.abs(c) * 0.05, minWidth);
    return [c - w, c + w];
  }
  const m = (max - min) * 0.05;
  return [min - m, max + m];
}

export function minMax(a: number[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of a) {
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

function stride(n: number): number {
  return n > PLOT_MAX_POINTS ? Math.ceil(n / PLOT_MAX_POINTS) : 1;
}

function thin(a: number[], k: number): number[] {
  if (k <= 1) return a;
  const out: number[] = [];
  for (let i = 0; i < a.length; i += k) out.push(a[i]!);
  if ((a.length - 1) % k !== 0) out.push(a[a.length - 1]!);
  return out;
}

/** Path for x–y data in mode 2: a line through the points in order, with optional markers. */
function xyPath(markers: number): uPlot.Series.PathBuilder {
  return (u, sidx) => {
    const d = u.data[sidx] as unknown as [number[], number[]];
    const series = u.series[sidx] as uPlot.Series & { facets?: { scale: string }[] };
    const sx = series.facets?.[0]?.scale ?? 'x';
    const sy = series.facets?.[1]?.scale ?? 'y';
    const line = new Path2D();
    let pen = false;
    const xs = d[0] ?? [];
    const ys = d[1] ?? [];
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i]!;
      const y = ys[i]!;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        pen = false;
        continue;
      }
      const px = u.valToPos(x, sx, true);
      const py = u.valToPos(y, sy, true);
      if (pen) line.lineTo(px, py);
      else line.moveTo(px, py);
      pen = true;
      if (markers > 0) {
        const r = markers * devicePixelRatio;
        line.moveTo(px + r, py);
        line.arc(px, py, r, 0, 2 * Math.PI);
        line.moveTo(px, py);
      }
    }
    return { stroke: line, fill: null, clip: null, band: null, gaps: null, flags: 0 } as unknown as uPlot.Series.Paths;
  };
}

/** Mode 2 does not rescale on new data: set the data, then both scales. */
function setXY(u: uPlot, data: unknown[], xr: [number, number], yr: [number, number]): void {
  u.batch(() => {
    u.setData(data as unknown as uPlot.AlignedData, false);
    u.setScale('x', { min: xr[0], max: xr[1] });
    u.setScale('y', { min: yr[0], max: yr[1] });
  });
}

export interface Plot {
  readonly el: HTMLElement;
  /** Redraw from the measurement (cheap to call often). */
  update(m: Measurement | null): void;
  destroy(): void;
}

function axis(label: string, side?: number, scale?: string): uPlot.Axis {
  return {
    label,
    stroke: C.axis,
    grid: { stroke: C.grid, width: 1 },
    ticks: { stroke: C.grid, width: 1 },
    font: '11px system-ui, sans-serif',
    labelFont: '12px system-ui, sans-serif',
    ...(side !== undefined ? { side } : {}),
    ...(scale ? { scale } : {}),
  };
}

/** Wrap a uPlot that follows the size of its box. */
function sized(box: HTMLElement, make: (w: number, h: number) => uPlot): { get: () => uPlot | null; rebuild: () => void; destroy: () => void } {
  let plot: uPlot | null = null;
  // The plot sits absolutely inside the box (CSS), so it cannot change the
  // box size and start a resize loop. The legend takes about 28 px below.
  const legendH = (): number => (box.querySelector('.u-legend') as HTMLElement | null)?.offsetHeight ?? 0;
  const size = (): [number, number] => [Math.max(200, box.clientWidth), Math.max(140, box.clientHeight - legendH())];
  const ro = new ResizeObserver(() => {
    const [w, hh] = size();
    if (!plot) plot = make(w, hh);
    else plot.setSize({ width: w, height: hh });
  });
  ro.observe(box);
  return {
    get: () => plot,
    /** Create the plot again (uPlot cannot change an axis label in place). */
    rebuild: () => {
      if (!plot) return;
      plot.destroy();
      const [w, hh] = size();
      plot = make(w, hh);
    },
    destroy: () => {
      ro.disconnect();
      plot?.destroy();
    },
  };
}

// ---- I–E (mode 2) ----------------------------------------------------------

function ieSeries(withParts: boolean): uPlot.Series[] {
  const s: uPlot.Series[] = [{}, { label: 'I', stroke: C.main, width: 1.5, paths: xyPath(0), points: { show: false } } as uPlot.Series];
  if (withParts) {
    s.push({ label: 'I1', stroke: C.second, width: 1, dash: [4, 3], paths: xyPath(0), points: { show: false } } as uPlot.Series);
    s.push({ label: 'I2', stroke: C.third, width: 1, dash: [4, 3], paths: xyPath(0), points: { show: false } } as uPlot.Series);
  }
  return s;
}

function iePlot(withParts: boolean): Plot {
  const box = h('div', { class: 'plot-box' });
  let xr: [number, number] = [-1, 1];
  let yr: [number, number] = [-1, 1];
  let unit = currentUnit(0);
  let lastVersion = -1;
  let lastM: Measurement | null = null;
  const p = sized(box, (w, hh) =>
    new uPlot(
      {
        mode: 2,
        width: w,
        height: hh,
        legend: { show: false },
        cursor: { show: false },
        scales: { x: { time: false, auto: false }, y: { auto: false } },
        axes: [axis('E / mV'), axis(`I / ${unit.unit}`)],
        series: ieSeries(withParts),
      },
      [null, [[], []]] as unknown as uPlot.AlignedData,
      box,
    ),
  );
  const draw = (m: Measurement | null): void => {
    const u = p.get();
    if (!u) return;
    const E = m?.cols.E_mV ?? [];
    const keys = withParts ? ['I_nA', 'I1_nA', 'I2_nA'] : ['I_nA'];
    const all = keys.flatMap((k) => m?.cols[k] ?? []);
    const nu = currentUnit(maxAbs(all));
    if (nu.unit !== unit.unit) {
      unit = nu;
      p.rebuild();
    }
    const k = stride(E.length);
    const ex = thin(E, k);
    const series = keys.map((key) => [ex, thin((m?.cols[key] ?? []).map((v) => v / unit.div), k)]);
    const [x0, x1] = minMax(E);
    xr = padRange(x0, x1, 10);
    const ys = series.flatMap((s) => s[1]!);
    const [y0, y1] = minMax(ys);
    yr = padRange(y0, y1, 1);
    setXY(p.get()!, [null, ...series], xr, yr);
  };
  return {
    el: box,
    update(m) {
      if (m === lastM && m?.version === lastVersion) return;
      lastM = m;
      lastVersion = m?.version ?? -1;
      draw(m);
    },
    destroy: p.destroy,
  };
}

// ---- time plots (mode 1) ---------------------------------------------------------

function timePlot(kind: 'It' | 'Et'): Plot {
  const box = h('div', { class: 'plot-box' });
  let unit = currentUnit(0);
  let lastVersion = -1;
  let lastM: Measurement | null = null;
  const series: uPlot.Series[] =
    kind === 'It'
      ? [{ label: 't / s' }, { label: 'I / nA', stroke: C.main, width: 1.5, scale: 'I', points: { show: false } }, { label: 'E / mV', stroke: C.second, width: 1, scale: 'E', paths: uPlot.paths.stepped!({ align: 1 }), points: { show: false } }]
      : [{ label: 't / s' }, { label: 'E / mV', stroke: C.main, width: 1.5, scale: 'E', points: { show: false } }];
  const axes = (): uPlot.Axis[] => (kind === 'It' ? [axis('t / s'), axis(`I / ${unit.unit}`, 3, 'I'), { ...axis('E / mV', 1, 'E'), grid: { show: false } }] : [axis('t / s'), axis('E / mV', 3, 'E')]);
  const p = sized(box, (w, hh) =>
    new uPlot(
      {
        width: w,
        height: hh,
        scales: { x: { time: false }, I: { auto: true }, E: { auto: true, range: (_u, a, b) => padRange(a, b, 1) } },
        axes: axes(),
        series,
        legend: { live: true },
      },
      series.map(() => []) as unknown as uPlot.AlignedData,
      box,
    ),
  );
  return {
    el: box,
    update(m) {
      if (m === lastM && m?.version === lastVersion) return;
      lastM = m;
      lastVersion = m?.version ?? -1;
      const u = p.get();
      if (!u) return;
      const tcol = m?.cols.t_s ?? [];
      const k = stride(tcol.length);
      const tx = thin(tcol, k);
      const E = thin(m?.cols.E_mV ?? [], k);
      if (kind === 'Et') {
        u.setData([tx, E]);
        return;
      }
      const I = m?.cols.I_nA ?? [];
      const nu = currentUnit(maxAbs(I));
      if (nu.unit !== unit.unit) {
        unit = nu;
        series[1]!.label = `I / ${unit.unit}`;
        p.rebuild();
      }
      p.get()!.setData([tx, thin(I, k).map((v) => v / unit.div), E]);
    },
    destroy: p.destroy,
  };
}

// ---- EIS: Nyquist + Bode ---------------------------------------------------------

function eisPlot(): Plot {
  const el = h('div', { class: 'plot-eis' });
  const nyqBox = h('div', { class: 'plot-box' });
  const bodeBox = h('div', { class: 'plot-box' });
  el.append(h('div', { class: 'plot-cell' }, h('div', { class: 'plot-title' }, t('plot.nyquist')), nyqBox), h('div', { class: 'plot-cell' }, h('div', { class: 'plot-title' }, t('plot.bode')), bodeBox));
  let xr: [number, number] = [0, 1];
  let yr: [number, number] = [0, 1];
  let lastVersion = -1;
  let lastM: Measurement | null = null;
  const nyq = sized(nyqBox, (w, hh) =>
    new uPlot(
      {
        mode: 2,
        width: w,
        height: hh,
        legend: { show: false },
        cursor: { show: false },
        scales: { x: { time: false, auto: false }, y: { auto: false } },
        axes: [axis("Z' / Ω"), axis('−Z" / Ω')],
        series: [{}, { label: 'Z', stroke: C.main, width: 1.5, paths: xyPath(2.5), points: { show: false } } as uPlot.Series],
      },
      [null, [[], []]] as unknown as uPlot.AlignedData,
      nyqBox,
    ),
  );
  const bode = sized(bodeBox, (w, hh) =>
    new uPlot(
      {
        width: w,
        height: hh,
        scales: { x: { time: false, distr: 3 }, Z: { distr: 3 }, ph: { auto: false, range: [-90, 0] } },
        axes: [axis('f / Hz'), axis('|Z| / Ω', 3, 'Z'), { ...axis('φ / °', 1, 'ph'), grid: { show: false } }],
        series: [
          { label: 'f / Hz' },
          { label: '|Z| / Ω', stroke: C.main, width: 1.5, scale: 'Z', points: { show: true, size: 5 } },
          { label: 'φ / °', stroke: C.second, width: 1.5, scale: 'ph', points: { show: true, size: 5 } },
        ],
      },
      [[], [], []],
      bodeBox,
    ),
  );
  return {
    el,
    update(m) {
      if (m === lastM && m?.version === lastVersion) return;
      lastM = m;
      lastVersion = m?.version ?? -1;
      const re = m?.cols.Zre_ohm ?? [];
      const im = (m?.cols.Zim_ohm ?? []).map((v) => -v);
      // Equal scales on both axes, so a semicircle looks round: the larger span wins.
      const [a0, a1] = minMax(re);
      const [b0, b1] = minMax(im);
      const span = Math.max(a1 - a0, b1 - b0, 1);
      const lo = Math.min(0, a0, b0);
      xr = padRange(Math.min(lo, a0), Math.min(lo, a0) + span, 1);
      yr = padRange(Math.min(lo, b0), Math.min(lo, b0) + span, 1);
      const nu = nyq.get();
      if (nu) setXY(nu, [null, [re, im]], xr, yr);
      // Bode: uPlot needs ascending x.
      const f = m?.cols.f_Hz ?? [];
      const order = f.map((_, i) => i).filter((i) => Number.isFinite(f[i]!)).sort((i, j) => f[i]! - f[j]!);
      const ph = order.map((i) => m!.cols.phase_deg![i]!);
      const [p0, p1] = minMax(ph);
      const b = bode.get();
      if (b) {
        b.scales.ph!.range = (): [number, number] => [Math.min(-90, Math.floor((p0 - 5) / 15) * 15), Math.max(0, Math.ceil((p1 + 5) / 15) * 15)];
        b.setData([order.map((i) => f[i]!), order.map((i) => m!.cols.Zmag_ohm![i]!), ph]);
      }
    },
    destroy() {
      nyq.destroy();
      bode.destroy();
    },
  };
}

export function createPlot(kind: PlotKind, withParts = false): Plot {
  switch (kind) {
    case 'IE':
      return iePlot(withParts);
    case 'It':
      return timePlot('It');
    case 'Et':
      return timePlot('Et');
    case 'EIS':
      return eisPlot();
  }
}
