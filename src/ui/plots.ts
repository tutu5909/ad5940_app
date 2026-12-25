/**
 * Live plots with uPlot (DECISIONS A-013).
 *  - IE: current against potential (CV, LSV, DPV, SWV). E goes up and down,
 *    so this uses uPlot mode 2 (x–y pairs) with its own path builder.
 *  - It: current against time with the potential on a second axis (CA).
 *  - Et: potential against time (OCP).
 *  - EIS: Nyquist (−Zim against Zre, equal scales) and Bode (|Z| and phase
 *    against log f). A fitted circuit is a line; the measured points then
 *    lose theirs and stay as markers.
 * Current is shown in nA, µA or mA, whichever fits the largest value.
 * Several measurements of the same plot kind can be shown together, each in
 * its own colour (ROADMAP A4); the time and Bode plots then align them on a
 * common x with uPlot.join.
 */
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { curveFreqs, fitCurve } from '../analysis/eisFit';
import { eisOf, peaksOf, type EisAnalysis } from '../analysis/result';
import { t } from '../i18n';
import type { PlotKind } from '../tech/defs';
import { PALETTE, type Shown } from '../library';
import { h } from './dom';
import { companions, fmtValue, hoverPlugin } from './hover';
import { peakLayer } from './peakLayer';
import { displayColor, plotColors, type PlotColors } from './theme';

/** Axis, grid and second-line colours of the theme (CSS variables), read again for each new plot. */
let C: PlotColors = plotColors();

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
function xyPath(markers: number, joined = true): uPlot.Series.PathBuilder {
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
      if (pen && joined) line.lineTo(px, py);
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

export interface PlotPart {
  title: string;
  canvas: HTMLCanvasElement;
}

export interface Plot {
  readonly el: HTMLElement;
  /** Redraw from the shown measurements (cheap to call often). */
  update(items: Shown[]): void;
  /** The canvases for a PNG, with their titles. */
  parts(): PlotPart[];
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
function sized(box: HTMLElement, make: (w: number, h: number) => uPlot, onReady: () => void, onResize?: () => void, legend = false): { get: () => uPlot | null; rebuild: () => void; destroy: () => void } {
  let plot: uPlot | null = null;
  // The plot sits absolutely inside the box (CSS), so it cannot change the
  // box size and start a resize loop. The legend takes about 28 px below.
  const legendH = (): number => (box.querySelector('.u-legend') as HTMLElement | null)?.offsetHeight ?? 0;
  const size = (): [number, number] => [Math.max(200, box.clientWidth), Math.max(140, box.clientHeight - legendH())];
  // The legend has a height only after the plot is made: make room for it then.
  const create = (): uPlot => {
    const u = make(...size());
    // uPlot sets its width in a microtask; before that the legend would wrap in no width.
    if (legend)
      queueMicrotask(() => {
        if (plot !== u) return;
        const [width, height] = size();
        u.setSize({ width, height });
      });
    return u;
  };
  const ro = new ResizeObserver(() => {
    const [w, hh] = size();
    if (!plot) {
      plot = create();
      // Data that came before the box had a size.
      onReady();
    } else {
      plot.setSize({ width: w, height: hh });
      onResize?.();
    }
  });
  ro.observe(box);
  return {
    get: () => plot,
    /** Create the plot again (new series, or uPlot cannot change an axis label in place). */
    rebuild: () => {
      if (!plot) return;
      plot.destroy();
      plot = create();
    },
    destroy: () => {
      ro.disconnect();
      plot?.destroy();
    },
  };
}

/** Key of what is shown: redraw only when a measurement or a colour changes. */
function viewKey(items: Shown[]): string {
  return items.map((i) => `${i.m.id}:${i.m.version}:${i.color}`).join('|');
}

/** Key of the series layout: rebuild the uPlot only when it changes. */
function layoutKey(items: Shown[], extra: string): string {
  return items.map((i) => `${i.m.id}:${i.color}:${i.m.name}`).join('|') + '#' + extra;
}

function xyLine(label: string, stroke: string, width: number, dash?: number[], markers = 0, joined = true): uPlot.Series {
  return { label, stroke, width, ...(dash ? { dash } : {}), paths: xyPath(markers, joined), points: { show: false } } as uPlot.Series;
}

function canvasOf(u: uPlot | null): HTMLCanvasElement[] {
  return u ? [u.ctx.canvas] : [];
}

// ---- I–E (mode 2) ----------------------------------------------------------

function iePlot(): Plot {
  const box = h('div', { class: 'plot-box' });
  let unit = currentUnit(0);
  // uPlot mode 2 needs at least one data series.
  let series: uPlot.Series[] = [{}, xyLine('I', displayColor(PALETTE[0]!), 1.5)];
  let layout = '';
  let view = '\0';
  let last: Shown[] = [];
  const peaks = peakLayer({ items: () => last, div: () => unit.div, color: (it, single) => (single ? C.ink : displayColor(it.color)), ink: () => C.ink, bg: () => C.bg });
  const p = sized(box, (w, hh) =>
    new uPlot(
      {
        mode: 2,
        width: w,
        height: hh,
        legend: { show: false },
        cursor: { show: false },
        plugins: [peaks.plugin, hoverPlugin({ xy: true })],
        scales: { x: { time: false, auto: false }, y: { auto: false } },
        axes: [axis('E / mV'), axis(`I / ${unit.unit}`)],
        series,
      },
      [null, ...series.slice(1).map(() => [[], []])] as unknown as uPlot.AlignedData,
      box,
    ),
    () => draw(last),
  );
  function draw(items: Shown[]): void {
    // DPV and SWV alone: also the two currents of each pulse (I1, I2). Not with peaks: next to those
    // large currents the peak and its baseline would be too small to see.
    const parts = items.length === 1 && !peaksOf(items[0]!.m.analysis)?.peaks.length && (items[0]!.m.tech === 'dpv' || items[0]!.m.tech === 'swv');
    const keys = parts ? ['I_nA', 'I1_nA', 'I2_nA'] : ['I_nA'];
    const all = items.flatMap((it) => keys.flatMap((k) => it.m.cols[k] ?? []));
    const nu = currentUnit(maxAbs(all));
    const lk = layoutKey(items, `${parts}:${nu.unit}`);
    if (lk !== layout) {
      layout = lk;
      unit = nu;
      series = [{}];
      for (const it of items) series.push(xyLine(items.length > 1 ? it.m.name : 'I', displayColor(it.color), 1.5));
      if (parts) series.push(xyLine('I1', C.second, 1, [4, 3]), xyLine('I2', C.third, 1, [4, 3]));
      if (items.length === 0) series.push(xyLine('I', displayColor(PALETTE[0]!), 1.5));
      p.rebuild();
    }
    const u = p.get();
    if (!u) return;
    const data: [number[], number[]][] = [];
    const add = (E: number[], I: number[]): void => {
      const k = stride(E.length);
      data.push([thin(E, k), thin(I, k).map((v) => v / unit.div)]);
    };
    for (const it of items) add(it.m.cols.E_mV ?? [], it.m.cols.I_nA ?? []);
    if (parts) for (const key of ['I1_nA', 'I2_nA']) add(items[0]!.m.cols.E_mV ?? [], items[0]!.m.cols[key] ?? []);
    if (data.length === 0) data.push([[], []]);
    const [x0, x1] = minMax(data.flatMap((d) => d[0]));
    const [y0, y1] = minMax(data.flatMap((d) => d[1]));
    setXY(u, [null, ...data], padRange(x0, x1, 10), padRange(y0, y1, 1));
  }
  return {
    el: box,
    update(items) {
      last = items;
      const vk = viewKey(items);
      if (vk === view && p.get()) return;
      view = vk;
      draw(items);
    },
    parts: () => canvasOf(p.get()).map((canvas) => ({ title: '', canvas })),
    destroy() {
      peaks.destroy();
      p.destroy();
    },
  };
}

// ---- time plots (mode 1) ---------------------------------------------------------

function timePlot(kind: 'It' | 'Et'): Plot {
  const box = h('div', { class: 'plot-box' });
  let unit = currentUnit(0);
  let series: uPlot.Series[] = [{ label: 't / s' }, { label: kind === 'It' ? 'I / nA' : 'E / mV', scale: kind === 'It' ? 'I' : 'E' }];
  let axes: uPlot.Axis[] = kind === 'It' ? [axis('t / s'), axis('I / nA', 3, 'I')] : [axis('t / s'), axis('E / mV', 3, 'E')];
  let layout = '';
  let view = '\0';
  let last: Shown[] = [];
  const p = sized(box, (w, hh) =>
    new uPlot(
      {
        width: w,
        height: hh,
        scales: { x: { time: false }, I: { auto: true }, E: { auto: true, range: (_u, a, b) => padRange(a, b, 1) } },
        axes,
        series,
        // Values come from the hover read-out; uPlot's own cursor lines are off.
        legend: { live: false },
        cursor: { x: false, y: false, points: { show: false } },
        plugins: [hoverPlugin({ extra: (u, s, i) => (last.length === 1 ? companions(u, s, i) : []) })],
      },
      series.map(() => []) as unknown as uPlot.AlignedData,
      box,
    ),
    () => draw(last),
  );
  function draw(items: Shown[]): void {
    const single = items.length <= 1;
    const nu = kind === 'It' ? currentUnit(maxAbs(items.flatMap((it) => it.m.cols.I_nA ?? []))) : unit;
    const lk = layoutKey(items, `${nu.unit}`);
    if (lk !== layout) {
      layout = lk;
      unit = nu;
      const label = (it: Shown, q: string): string => (single ? q : it.m.name);
      series = [{ label: 't / s' }];
      if (kind === 'It') {
        for (const it of items) series.push({ label: label(it, `I / ${unit.unit}`), stroke: displayColor(it.color), width: 1.5, scale: 'I', spanGaps: true, points: { show: false } });
        // One measurement: its potential steps on the right axis.
        if (single) series.push({ label: 'E / mV', stroke: C.second, width: 1, scale: 'E', paths: uPlot.paths.stepped!({ align: 1 }), spanGaps: true, points: { show: false } });
        axes = [axis('t / s'), axis(`I / ${unit.unit}`, 3, 'I'), ...(single ? [{ ...axis('E / mV', 1, 'E'), grid: { show: false } }] : [])];
      } else {
        for (const it of items) series.push({ label: label(it, 'E / mV'), stroke: displayColor(it.color), width: 1.5, scale: 'E', spanGaps: true, points: { show: false } });
        axes = [axis('t / s'), axis('E / mV', 3, 'E')];
      }
      if (items.length === 0) series.push({ label: kind === 'It' ? `I / ${unit.unit}` : 'E / mV', scale: kind === 'It' ? 'I' : 'E' });
      p.rebuild();
    }
    const u = p.get();
    if (!u) return;
    const tables: uPlot.AlignedData[] = items.map((it) => {
      const tcol = it.m.cols.t_s ?? [];
      const k = stride(tcol.length);
      const cols = [thin(tcol, k)];
      if (kind === 'It') {
        cols.push(thin(it.m.cols.I_nA ?? [], k).map((v) => v / unit.div));
        if (single) cols.push(thin(it.m.cols.E_mV ?? [], k));
      } else cols.push(thin(it.m.cols.E_mV ?? [], k));
      return cols as unknown as uPlot.AlignedData;
    });
    if (tables.length === 0) u.setData(series.map(() => []) as unknown as uPlot.AlignedData);
    else if (tables.length === 1) u.setData(tables[0]!);
    else u.setData(uPlot.join(tables));
  }
  return {
    el: box,
    update(items) {
      last = items;
      const vk = viewKey(items);
      if (vk === view && p.get()) return;
      view = vk;
      draw(items);
    },
    parts: () => canvasOf(p.get()).map((canvas) => ({ title: '', canvas })),
    destroy: p.destroy,
  };
}

// ---- EIS: Nyquist + Bode ---------------------------------------------------------

interface FitLine {
  f: number[];
  re: number[];
  im: number[];
}

const fitLines = new WeakMap<EisAnalysis, FitLine>();

/** The fitted curve on a dense frequency grid, computed once per analysis. */
function fitLineOf(a: EisAnalysis): FitLine {
  let z = fitLines.get(a);
  if (!z) {
    const f = curveFreqs(a.fit.f_min_Hz, a.fit.f_max_Hz);
    z = { f, ...fitCurve(a.fit, f) };
    fitLines.set(a, z);
  }
  return z;
}

function eisPlot(): Plot {
  const el = h('div', { class: 'plot-eis' });
  const nyqBox = h('div', { class: 'plot-box' });
  const bodeBox = h('div', { class: 'plot-box' });
  el.append(h('div', { class: 'plot-cell' }, h('div', { class: 'plot-title' }, t('plot.nyquist')), nyqBox), h('div', { class: 'plot-cell' }, h('div', { class: 'plot-title' }, t('plot.bode')), bodeBox));
  let nyqSeries: uPlot.Series[] = [{}, xyLine('Z', displayColor(PALETTE[0]!), 1.5, undefined, 2.5)];
  let bodeSeries: uPlot.Series[] = [{ label: 'f / Hz' }, { label: '|Z| / Ω', scale: 'Z' }, { label: 'φ / °', scale: 'ph' }];
  let phRange: [number, number] = [-90, 0];
  let layout = '';
  let view = '\0';
  let last: Shown[] = [];
  /** Shown measurements with a fit, in the order of their extra series. */
  const fitted = (items: Shown[]): Shown[] => items.filter((it) => eisOf(it.m.analysis));
  const nyqFreq = (s: number, i: number): string[] => {
    const a = last[s - 1] ? null : eisOf(fitted(last)[s - 1 - last.length]?.m.analysis);
    const f = a ? fitLineOf(a).f[i] : last[s - 1]?.m.cols.f_Hz?.[i];
    return f !== undefined && Number.isFinite(f) ? [fmtValue('f / Hz', f)] : [];
  };
  const nyq = sized(nyqBox, (w, hh) =>
    new uPlot(
      {
        mode: 2,
        width: w,
        height: hh,
        legend: { show: false },
        cursor: { show: false },
        // The frequency of the point too: it is not on either axis.
        plugins: [hoverPlugin({ xy: true, extra: (_u, s, i) => nyqFreq(s, i) })],
        scales: { x: { time: false, auto: false }, y: { auto: false } },
        axes: [axis("Z' / Ω"), axis('−Z" / Ω')],
        series: nyqSeries,
      },
      [null, ...nyqSeries.slice(1).map(() => [[], []])] as unknown as uPlot.AlignedData,
      nyqBox,
    ),
    () => draw(last),
    () => draw(last),
  );
  const bode = sized(bodeBox, (w, hh) =>
    new uPlot(
      {
        width: w,
        height: hh,
        // Without data the axes still show what will come.
        scales: { x: { time: false, distr: 3, ...(last.length ? {} : { range: [1, 1e5] as [number, number] }) }, Z: { distr: 3, ...(last.length ? {} : { range: [10, 1e5] as [number, number] }) }, ph: { auto: false, range: () => phRange } },
        axes: [axis('f / Hz'), axis('|Z| / Ω', 3, 'Z'), { ...axis('φ / °', 1, 'ph'), grid: { show: false } }],
        series: bodeSeries,
        // Several measurements: the list has their colours, a legend would take the room of the plot.
        legend: { live: false, show: last.length <= 1 },
        cursor: { x: false, y: false, points: { show: false } },
        plugins: [hoverPlugin({ extra: (u, s, i) => (last.length === 1 ? companions(u, s, i) : []) })],
      },
      bodeSeries.map(() => []) as unknown as uPlot.AlignedData,
      bodeBox,
    ),
    () => draw(last),
    undefined,
    true,
  );
  function draw(items: Shown[]): void {
    const single = items.length <= 1;
    const fits = fitted(items);
    const lk = layoutKey(items, fits.map((it) => it.m.id).join());
    if (lk !== layout) {
      layout = lk;
      nyqSeries = [{}, ...items.map((it) => xyLine(it.m.name, displayColor(it.color), 1.5, undefined, 2.5, !it.m.analysis))];
      const fitName = (it: Shown): string => (single ? t('an.fitLine') : `${it.m.name} ${t('an.fitLine')}`);
      const fitColor = (it: Shown): string => (single ? C.ink : displayColor(it.color));
      for (const it of fits) nyqSeries.push(xyLine(fitName(it), fitColor(it), 1.25));
      if (items.length === 0) nyqSeries.push(xyLine('Z', displayColor(PALETTE[0]!), 1.5, undefined, 2.5));
      bodeSeries = [{ label: 'f / Hz' }];
      for (const it of items) {
        const name = single ? '' : `${it.m.name} `;
        // uPlot draws no line for a null path; the points stay.
        const markersOnly = it.m.analysis ? { paths: () => null } : {};
        bodeSeries.push({ label: `${name}|Z| / Ω`, stroke: displayColor(it.color), width: 1.5, scale: 'Z', spanGaps: true, points: { show: true, size: 5 }, ...markersOnly });
        bodeSeries.push({ label: `${name}φ / °`, stroke: single ? C.second : displayColor(it.color), width: 1.5, dash: single ? undefined : [5, 3], scale: 'ph', spanGaps: true, points: { show: true, size: 5 }, ...markersOnly } as uPlot.Series);
      }
      for (const it of fits) {
        const line = { stroke: fitColor(it), width: 1.25, spanGaps: true, points: { show: false } };
        bodeSeries.push({ label: `|Z| ${fitName(it)} / Ω`, scale: 'Z', ...line }, { label: `φ ${fitName(it)} / °`, scale: 'ph', ...line, ...(single ? {} : { dash: [5, 3] }) });
      }
      if (single && items.length === 0) bodeSeries.push({ label: '|Z| / Ω', scale: 'Z' }, { label: 'φ / °', scale: 'ph' });
      nyq.rebuild();
      bode.rebuild();
    }
    const lines = fits.map((it) => fitLineOf(eisOf(it.m.analysis)!));
    // Nyquist: equal scales on both axes in pixels, so a semicircle looks round: the larger span wins.
    const re = items.map((it) => it.m.cols.Zre_ohm ?? []);
    const im = items.map((it) => (it.m.cols.Zim_ohm ?? []).map((v) => -v));
    const [a0, a1] = minMax(re.flat());
    const [b0, b1] = minMax(im.flat());
    const nb = nyq.get()?.bbox;
    const aspect = nb && nb.width > 0 && nb.height > 0 ? nb.height / nb.width : 1;
    // Both axes start at 0 (or below, for negative values) and reach the largest value.
    const x0 = Number.isFinite(a0) ? Math.min(0, a0) : 0;
    const y0 = Number.isFinite(b0) ? Math.min(0, b0) : 0;
    const spanX = Math.max(Number.isFinite(a1) ? a1 - x0 : 0, Number.isFinite(b1) ? (b1 - y0) / aspect : 0, 1);
    const xr = padRange(x0, x0 + spanX, 1);
    const yr = padRange(y0, y0 + spanX * aspect, 1);
    const nu = nyq.get();
    if (nu) setXY(nu, [null, ...(items.length ? items.map((_, i) => [re[i]!, im[i]!]) : [[[], []]]), ...lines.map((z) => [z.re, z.im.map((v) => -v)])], xr, yr);
    // Bode: uPlot needs ascending x.
    const tables = items.map((it) => {
      const f = it.m.cols.f_Hz ?? [];
      const order = f.map((_, i) => i).filter((i) => Number.isFinite(f[i]!) && f[i]! > 0).sort((i, j) => f[i]! - f[j]!);
      return [order.map((i) => f[i]!), order.map((i) => it.m.cols.Zmag_ohm![i]!), order.map((i) => it.m.cols.phase_deg![i]!)] as unknown as uPlot.AlignedData;
    });
    const ph = tables.flatMap((tb) => tb[2] as number[]);
    for (const z of lines) tables.push([z.f, z.re.map((v, i) => Math.hypot(v, z.im[i]!)), z.re.map((v, i) => (Math.atan2(z.im[i]!, v) * 180) / Math.PI)] as unknown as uPlot.AlignedData);
    const [p0, p1] = minMax(ph);
    phRange = Number.isFinite(p0) ? [Math.min(-90, Math.floor((p0 - 5) / 15) * 15), Math.max(0, Math.ceil((p1 - 1) / 15) * 15)] : [-90, 0];
    const b = bode.get();
    if (!b) return;
    b.batch(() => {
      b.setData(tables.length === 0 ? (bodeSeries.map(() => []) as unknown as uPlot.AlignedData) : tables.length === 1 ? tables[0]! : uPlot.join(tables));
      b.setScale('ph', { min: phRange[0], max: phRange[1] });
    });
  }
  return {
    el,
    update(items) {
      last = items;
      const vk = viewKey(items);
      if (vk === view && nyq.get() && bode.get()) return;
      view = vk;
      draw(items);
    },
    parts: () => [
      ...canvasOf(nyq.get()).map((canvas) => ({ title: t('plot.nyquist'), canvas })),
      ...canvasOf(bode.get()).map((canvas) => ({ title: t('plot.bode'), canvas })),
    ],
    destroy() {
      nyq.destroy();
      bode.destroy();
    },
  };
}

export function createPlot(kind: PlotKind): Plot {
  C = plotColors();
  switch (kind) {
    case 'IE':
      return iePlot();
    case 'It':
      return timePlot('It');
    case 'Et':
      return timePlot('Et');
    case 'EIS':
      return eisPlot();
  }
}
