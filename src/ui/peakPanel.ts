/**
 * Peaks panel (ROADMAP A10): shown when a CV, DPV or SWV measurement is on the
 * plot. Finds the peaks in the worker, lets the bounds and the baseline of
 * each be set by hand (numbers here, handles on the plot), and draws a
 * calibration line through measurements with a concentration.
 */
import uPlot from 'uplot';
import { AnalysisError, analyse } from '../analysis/client';
import type { Concentration, PeakAnalysis, PeakTask } from '../analysis/peakAnalysis';
import { PEAK_TECHS, type BaseKind, type ManualPeak, type PeakTech } from '../analysis/peaks';
import { peaksOf } from '../analysis/result';
import { fmtPct } from '../files/analysisText';
import { areaText, calClipboard, calCsv, dirText, equationText, fmtFixed, fmtSig, heightText, peakClipboard, peakCsv, potentialText, ratioName, signalUnit, warningText } from '../files/peakText';
import { t, type TextKey } from '../i18n';
import { concUnit, csvExcel, fileBase, isAdvanced, onPrefs, setConcUnit } from '../prefs';
import type { Session } from '../session';
import { CONC_UNITS, SAME_PEAK_mV, calibrationSet, convert, fromLine, matchPeak, type CalSet, type Quantity } from '../tech/calibrationSet';
import type { Measurement } from '../tech/measurement';
import { saveName } from './dataPanel';
import { clear, copyText, downloadText, h, onLang } from './dom';
import { peakEdit, setPeakEdit } from './peakEdit';
import { onTheme, plotColors } from './theme';

type Bounds = PeakTask['manual'];

/** A number typed by hand, with a comma or a point; null = empty, NaN = not a number. */
export function typed(text: string): number | null {
  const s = text.trim().replace(',', '.').replace('−', '-');
  return s ? Number(s) : null;
}

export function peakPanel(session: Session): HTMLElement {
  const title = h('h2');
  const body = h('div', { class: 'an-body' });
  const foot = h('div', { class: 'an-foot' });
  const panel = h('section', { class: 'panel an-panel', id: 'peaks', hidden: true }, h('header', { class: 'panel-head' }, title), body, foot);

  let picked: Measurement | null = null;
  /** Peak being adjusted (index), of the measurement shown. */
  let editing: number | null = null;
  const errors = new Map<number, string>();
  /** Per measurement: a task on its way and the one to run after it (dragging sends many). */
  const busy = new Map<number, (() => void) | null>();
  let quantity: Quantity = 'height';
  /** Peak of the calibration line, by potential, so that it means the same in each measurement. */
  let calRef: { tech: string; dir: 1 | -1; E_mV: number } | null = null;
  let calOpen = false;
  let chart: uPlot | null = null;
  let key = '';
  let view = '';

  const usable = (m: Measurement): boolean => PEAK_TECHS.includes(m.tech);
  const candidates = (): Measurement[] => session.library.shown().map((s) => s.m).filter(usable);
  const current = (): Measurement | null => {
    const c = candidates();
    return picked && c.includes(picked) ? picked : (c[c.length - 1] ?? null);
  };

  /** Run the analysis; keep (default) the concentration, the cycle and the bounds set by hand. */
  const run = async (m: Measurement, o: { manual?: Bounds; cycle?: number; concentration?: Concentration | null } = {}): Promise<void> => {
    if (busy.has(m.id)) {
      busy.set(m.id, () => void run(m, o));
      return;
    }
    busy.set(m.id, null);
    const old = peaksOf(m.analysis);
    const manual = o.manual !== undefined ? o.manual : old && old.peaks.some((p) => p.manual) ? old.peaks : null;
    const { E_mV, I_nA, t_s, ovl } = m.cols;
    try {
      const a = await analyse({
        kind: 'peaks',
        tech: m.tech as PeakTech,
        cols: { E_mV: E_mV!, I_nA: I_nA!, t_s: t_s!, ovl: ovl! },
        cycle: o.cycle ?? old?.cycle ?? 0,
        manual,
        concentration: o.concentration !== undefined ? o.concentration : (old?.concentration ?? null),
      });
      // A bound without a peak above the line: keep the last good result and say so.
      if (manual && a.peaks.length < manual.length) errors.set(m.id, t('pk.err.none'));
      else {
        errors.delete(m.id);
        m.setAnalysis(a);
      }
    } catch (e) {
      const f = e instanceof AnalysisError ? e.failure : { key: 'other', vars: { msg: String(e) } };
      errors.set(m.id, t('pk.err.failed', { msg: String(f.vars.msg ?? f.key) }));
    } finally {
      const next = busy.get(m.id);
      busy.delete(m.id);
      if (next) next();
      render(true);
      session.changed();
    }
  };

  const stopEdit = (): void => {
    editing = null;
    setPeakEdit(null);
  };

  /** Bounds of all peaks with one of them changed. */
  const changed = (a: PeakAnalysis, i: number, part: Partial<ManualPeak>): Bounds =>
    a.peaks.map((p, k) => {
      const { sweep, dir, base, a_mV, b_mV, cut, manual } = p;
      const m = { sweep, dir, base, a_mV, b_mV, ...(cut ? { cut } : {}), manual };
      return k === i ? { ...m, ...part, manual: true } : m;
    });

  const startEdit = (m: Measurement, i: number): void => {
    const a = peaksOf(m.analysis)!;
    const p = a.peaks[i]!;
    const s = a.sweeps.find((v) => v.index === p.sweep);
    const [lo, hi] = [Math.min(s?.from_mV ?? p.a_mV, s?.to_mV ?? p.b_mV), Math.max(s?.from_mV ?? p.a_mV, s?.to_mV ?? p.b_mV)];
    editing = i;
    setPeakEdit({
      m,
      a_mV: p.a_mV,
      b_mV: p.b_mV,
      min_mV: lo,
      max_mV: hi,
      step_mV: 1,
      labels: [t('pk.handleA'), t('pk.handleB')],
      move(a_mV, b_mV) {
        const now = peaksOf(m.analysis);
        if (!now?.peaks[i]) return;
        setPeakEdit({ ...peakEdit()!, a_mV, b_mV });
        for (const [id, v] of [['pk-a', a_mV], ['pk-b', b_mV]] as const) {
          const el = body.querySelector<HTMLInputElement>(`#${id}`);
          if (el && el !== document.activeElement) el.value = fmtFixed(v, 0);
        }
        void run(m, { manual: changed(now, i, { a_mV, b_mV }) });
      },
    });
    render(true);
  };

  const editor = (m: Measurement, a: PeakAnalysis, i: number): HTMLElement => {
    const p = a.peaks[i]!;
    const e = peakEdit();
    const input = (id: string, v: number, label: TextKey, set: (v: number) => void): HTMLElement => {
      const el = h('input', { type: 'text', class: 'an-code', id, inputmode: 'decimal', 'aria-label': t(label) });
      el.value = fmtFixed(v, 0);
      el.addEventListener('change', () => {
        const x = typed(el.value);
        const lim = peakEdit();
        if (x === null || !Number.isFinite(x) || !lim) {
          errors.set(m.id, t('pk.err.number'));
          render(true);
        } else set(Math.max(lim.min_mV, Math.min(lim.max_mV, x)));
      });
      return el;
    };
    const base = h('select', { class: 'an-pick', id: 'pk-base', 'aria-label': t('pk.base') }, ...(['chord', 'tangent'] as BaseKind[]).map((b) => h('option', { value: b, selected: b === p.base }, t(`pk.base.${b}`))));
    base.addEventListener('change', () => {
      const kind = base.value as BaseKind;
      const s = a.sweeps.find((v) => v.index === p.sweep)!;
      const d = Math.sign(s.to_mV - s.from_mV);
      // New bounds that fit the kind: feet around the top, or a part before it.
      const [x, y] = kind === 'chord' ? [p.E_mV - d * 150, p.E_mV + d * 150] : [p.E_mV - d * 230, p.E_mV - d * 150];
      const [lo, hi] = [Math.min(s.from_mV, s.to_mV), Math.max(s.from_mV, s.to_mV)];
      const clip = (v: number): number => Math.max(lo, Math.min(hi, v));
      const manual = changed(a, i, { base: kind, a_mV: clip(x), b_mV: clip(y), cut: undefined });
      void run(m, { manual }).then(() => {
        if (current() === m && peaksOf(m.analysis)?.peaks[i]) startEdit(m, i);
      });
    });
    return h(
      'div',
      { class: 'pk-edit' },
      h('label', { class: 'pk-row' }, h('span', {}, t('pk.base')), base),
      h('div', { class: 'an-range' }, t('pk.from'), input('pk-a', e?.a_mV ?? p.a_mV, 'pk.handleA', (v) => peakEdit()?.move(v, peakEdit()!.b_mV)), t('pk.to'), input('pk-b', e?.b_mV ?? p.b_mV, 'pk.handleB', (v) => peakEdit()?.move(peakEdit()!.a_mV, v)), 'mV'),
      h('p', { class: 'an-help' }, t(`pk.help.${p.base}`)),
      h(
        'div',
        { class: 'an-actions' },
        h('button', { class: 'btn btn-small btn-primary', id: 'pk-done', onclick: () => {
          stopEdit();
          errors.delete(m.id);
          render(true);
        } }, t('pk.done')),
        h('button', { class: 'btn btn-ghost btn-small', id: 'pk-del', onclick: () => {
          stopEdit();
          // The others stay as they are, also when they were found automatically.
          void run(m, { manual: changed(a, -1, {})!.filter((_p, k) => k !== i).map((v) => ({ ...v, manual: true })) });
        } }, t('pk.del')),
      ),
    );
  };

  /** A new peak in the middle of a sweep: then its handles are dragged to the right place. */
  const add = async (m: Measurement, sweep: number): Promise<void> => {
    const a = peaksOf(m.analysis)!;
    const s = a.sweeps.find((v) => v.index === sweep)!;
    const at = (k: number): number => s.from_mV + k * (s.to_mV - s.from_mV);
    const up = s.to_mV > s.from_mV ? 1 : -1;
    const n = a.peaks.length;
    // The direction of a CV peak is that of its sweep; in DPV and SWV it is tried both ways.
    const dirs: (1 | -1)[] = m.tech === 'cv' ? [up] : [a.peaks[0]?.dir ?? 1, a.peaks[0] ? (-a.peaks[0].dir as 1 | -1) : -1];
    for (const dir of dirs) {
      for (const [x, y] of [[0.3, 0.7], [0.1, 0.9], [0.05, 0.5], [0.5, 0.95]] as const) {
        await run(m, { manual: [...changed(a, -1, {})!, { sweep, dir, base: 'chord', a_mV: at(x), b_mV: at(y) }] });
        if ((peaksOf(m.analysis)?.peaks.length ?? 0) > n) {
          startEdit(m, n);
          return;
        }
      }
    }
  };

  const results = (m: Measurement, a: PeakAnalysis): HTMLElement[] => {
    const out: HTMLElement[] = [];
    const cv = m.tech === 'cv';
    if (cv && a.cycles > 1) {
      const sel = h('select', { class: 'an-pick', id: 'pk-cycle' }, ...Array.from({ length: a.cycles }, (_, i) => h('option', { value: i + 1, selected: a.cycle === i + 1 }, t('pk.cycleOf', { n: i + 1, all: a.cycles }))));
      sel.addEventListener('change', () => {
        stopEdit();
        void run(m, { cycle: Number(sel.value), manual: null });
      });
      out.push(h('label', { class: 'pk-row' }, h('span', {}, t('pk.cycle')), sel));
    }
    if (a.peaks.length === 0) out.push(h('div', { class: 'notice notice-info', id: 'pk-none' }, h('b', {}, t('pk.none')), t('pk.none.todo')));
    a.peaks.forEach((p, i) => {
      const card = h(
        'div',
        { class: `pk-card${editing === i ? ' on' : ''}`, 'data-peak': i + 1 },
        h(
          'div',
          { class: 'pk-head' },
          h('span', { class: 'pk-num' }, i + 1),
          h('b', {}, potentialText(p.E_mV)),
          h('span', { class: 'muted' }, `${dirText(p)}${p.manual ? ` · ${t('pk.manual')}` : ''}`),
          h('span', { class: 'spacer' }),
          editing !== i && h('button', { class: 'link-btn', 'data-fix': i + 1, onclick: () => startEdit(m, i) }, t('pk.fix')),
        ),
        h('div', { class: 'pk-vals' }, h('span', {}, h('small', {}, t('pk.height')), h('b', { 'data-v': 'height' }, heightText(p))), h('span', {}, h('small', {}, t(cv && p.charge_nC !== null ? 'pk.charge' : 'pk.area')), h('b', { 'data-v': 'area' }, areaText(p)))),
        p.edge && h('div', { class: 'pk-warn' }, t('pk.edge')),
        editing === i && editor(m, a, i),
      );
      out.push(card);
    });
    for (const p of a.pairs) {
      const row = (name: string, what: string, value: string, id: string): HTMLElement => h('tr', { 'data-pair': id }, h('td', {}, h('b', {}, name), h('small', {}, what)), h('td', {}, value));
      out.push(
        h(
          'table',
          { class: 'an-table pk-pair' },
          h('caption', {}, t('pk.pair', { a: p.anodic + 1, b: p.cathodic + 1 })),
          row('ΔEp', `${t('pk.dE')}. ${t('pk.dE.hint')}`, `${fmtFixed(p.dE_mV, 0)} mV`, 'dE'),
          row('E½', t('pk.half'), `${fmtFixed(p.E_half_mV, 0)} mV`, 'half'),
          row(ratioName(p), `${t('pk.ratio')}. ${t('pk.ratio.hint')}`, fmtFixed(p.ratio, 2), 'ratio'),
          ...(isAdvanced() && p.nicholson !== null ? [row(ratioName(p), t('pk.nicholson'), fmtFixed(p.nicholson, 2), 'nicholson')] : []),
        ),
      );
    }
    if (a.dropped > 0) out.push(h('p', { class: 'an-help' }, t('pk.dropped', { n: a.dropped })));

    const acts = h('div', { class: 'an-actions' });
    if (a.sweeps.length === 1) acts.append(h('button', { class: 'btn btn-small', id: 'pk-add', onclick: () => void add(m, a.sweeps[0]!.index) }, t('pk.add')));
    else if (a.sweeps.length > 1) {
      // CV: the sweep must be chosen, since both cover the same potentials.
      const sel = h('select', { class: 'an-pick pk-add', id: 'pk-add', 'aria-label': t('pk.add') }, h('option', { value: '' }, `${t('pk.add')}…`), ...a.sweeps.map((s) => h('option', { value: s.index }, t('pk.sweepOpt', { a: fmtFixed(s.from_mV, 0), b: fmtFixed(s.to_mV, 0) }))));
      sel.addEventListener('change', () => {
        if (sel.value) void add(m, Number(sel.value));
      });
      acts.append(sel);
    }
    if (a.peaks.some((p) => p.manual)) acts.append(h('button', { class: 'btn btn-small', id: 'pk-auto', onclick: () => {
      stopEdit();
      void run(m, { manual: null });
    } }, t('pk.auto')));
    if (a.peaks.length) {
      acts.append(copyBtn('pk-copy', () => peakClipboard(m, a)));
      acts.append(h('button', { class: 'btn btn-small', id: 'pk-csv', title: t('pk.csvTitle'), onclick: () => downloadText(saveName(m, 'csv').replace(/\.csv$/, '_peaks.csv'), peakCsv(m, a, { excel: csvExcel() }), 'text/csv') }, t('an.csv')));
    }
    acts.append(h('button', { class: 'btn btn-ghost btn-small', id: 'pk-remove', onclick: () => {
      stopEdit();
      errors.delete(m.id);
      m.setAnalysis(null);
      session.changed();
    } }, t('pk.remove')));
    out.push(acts);
    return out;
  };

  function copyBtn(id: string, text: () => string): HTMLElement {
    const btn = h('button', { class: 'btn btn-small', id }, t('an.copy'));
    btn.addEventListener('click', () => {
      void copyText(text()).then((ok) => {
        btn.textContent = t(ok ? 'an.copied' : 'an.copyFail');
        setTimeout(() => (btn.textContent = t('an.copy')), 1500);
      });
    });
    return btn;
  }

  // ---- calibration line ----

  const standards = (m: Measurement): Measurement[] => session.library.items.filter((v) => v.tech === m.tech && !v.running && v.length > 0);

  const drawChart = (box: HTMLElement, set: CalSet, unit: string, yUnit: string): void => {
    const pts = set.rows.filter((r) => r.status === 'used').sort((a, b) => a.x! - b.x!);
    const l = set.line!;
    const C = plotColors();
    const max = pts[pts.length - 1]!.x!;
    const xs = [...new Set([0, ...pts.map((p) => p.x!), max * 1.05])].sort((a, b) => a - b);
    // Replicates share x: each goes into its own series of points.
    const reps = Math.max(...xs.map((x) => pts.filter((p) => p.x === x).length));
    const cols = Array.from({ length: reps }, (_, k) => xs.map((x) => pts.filter((p) => p.x === x)[k]?.y ?? null));
    const axis = (label: string): uPlot.Axis => ({ label, stroke: C.axis, grid: { stroke: C.grid, width: 1 }, ticks: { stroke: C.grid, width: 1 }, font: '11px system-ui, sans-serif', labelFont: '12px system-ui, sans-serif', labelSize: 20 });
    chart = new uPlot(
      {
        width: Math.max(200, box.clientWidth),
        height: 190,
        legend: { show: false },
        cursor: { show: false },
        scales: { x: { time: false } },
        axes: [{ ...axis(`c / ${unit}`), size: 34 }, { ...axis(yUnit), size: 54 }],
        series: [{}, { stroke: C.ink, width: 1.25, points: { show: false } }, ...cols.map((): uPlot.Series => ({ stroke: C.second, paths: () => null, points: { show: true, size: 8, fill: C.second } }))],
      },
      [xs, xs.map((x) => l.intercept + l.slope * x), ...cols] as uPlot.AlignedData,
      box,
    );
  };

  const calibration = (m: Measurement): HTMLElement => {
    const ms = standards(m);
    const cv = m.tech === 'cv';
    const own = peaksOf(m.analysis)?.peaks ?? [];
    const given = ms.map((v) => peaksOf(v.analysis)?.concentration).find((c) => c);
    const unit = given?.unit ?? concUnit();
    // The peak: the one chosen, else the highest of this measurement (or of any other).
    const all = own.length ? own : ms.flatMap((v) => peaksOf(v.analysis)?.peaks ?? []);
    const top = all.reduce<(typeof all)[number] | null>((b, p) => (!b || Math.abs(p.height_nA) > Math.abs(b.height_nA) ? p : b), null);
    if (calRef && calRef.tech !== m.tech) calRef = null;
    const ref = (calRef && (matchPeak(all, calRef) ?? calRef)) || top;
    const set = calibrationSet(ms, ref, quantity, unit);
    const used = set.rows.filter((r) => r.status === 'used');

    const box = h('details', { class: 'pk-cal', id: 'pk-cal', open: calOpen }, h('summary', {}, t('pk.cal.title')), h('p', { class: 'an-help' }, t('pk.cal.intro')));
    box.addEventListener('toggle', () => {
      if (calOpen === box.open) return;
      calOpen = box.open;
      render(true);
    });
    if (!calOpen) return box;

    const units = [...Object.keys(CONC_UNITS), ...(CONC_UNITS[unit] ? [] : [unit])];
    const unitSel = h('select', { class: 'an-pick', id: 'pk-unit' }, ...units.map((u) => h('option', { value: u, selected: u === unit }, u)));
    unitSel.addEventListener('change', () => {
      const next = unitSel.value;
      setConcUnit(next);
      // The unit was wrong, not the numbers: they stay as typed.
      for (const v of ms) {
        const a = peaksOf(v.analysis);
        const x = a?.concentration ? convert(a.concentration.value, a.concentration.unit, unit) : null;
        if (a && x !== null) v.setAnalysis({ ...a, concentration: { value: x, unit: next } });
      }
      render(true);
      session.changed();
    });
    const opts = h('div', { class: 'pk-opts' }, h('label', { class: 'pk-row' }, h('span', {}, t('pk.cal.unit')), unitSel));
    if (own.length > 1) {
      const sel = h('select', { class: 'an-pick', id: 'pk-ref' }, ...own.map((p, i) => h('option', { value: i, selected: p === ref }, `${i + 1}: ${fmtFixed(p.E_mV, 0)} mV`)));
      sel.addEventListener('change', () => {
        const p = own[Number(sel.value)]!;
        calRef = { tech: m.tech, dir: p.dir, E_mV: p.E_mV };
        render(true);
      });
      opts.append(h('label', { class: 'pk-row' }, h('span', {}, t('pk.cal.peak')), sel));
    }
    const q = h('select', { class: 'an-pick', id: 'pk-quantity' }, ...(['height', 'area'] as Quantity[]).map((v) => h('option', { value: v, selected: v === quantity }, t(v === 'height' ? 'pk.height' : cv ? 'pk.charge' : 'pk.area'))));
    q.addEventListener('change', () => {
      quantity = q.value as Quantity;
      render(true);
    });
    opts.append(h('label', { class: 'pk-row' }, h('span', {}, t('pk.cal.signal')), q));
    box.append(opts);

    const table = h('table', { class: 'pk-std', id: 'pk-std' }, h('tr', {}, h('th', {}, t('pk.cal.name')), h('th', {}, `c / ${unit}`), h('th', {}, signalUnit(quantity, cv))));
    for (const r of set.rows) {
      const c = peaksOf(r.m.analysis)?.concentration ?? null;
      const inp = h('input', { type: 'text', class: 'an-code', inputmode: 'decimal', 'aria-label': t('pk.cal.conc', { name: r.m.name }), 'data-conc': r.m.id });
      inp.value = r.x === null ? '' : fmtSigInput(r.x);
      inp.addEventListener('change', () => {
        const v = typed(inp.value);
        if (v !== null && !(Number.isFinite(v) && v >= 0)) {
          inp.setAttribute('aria-invalid', 'true');
          return;
        }
        inp.removeAttribute('aria-invalid');
        const concentration = v === null ? null : { value: v, unit };
        const a = peaksOf(r.m.analysis);
        // The peaks are known already: only the number changes.
        if (a) {
          r.m.setAnalysis({ ...a, concentration });
          session.changed();
        } else if (concentration) void run(r.m, { concentration });
      });
      const signal = r.status === 'unit' ? t('pk.cal.otherUnit', { unit: c!.unit }) : r.y !== null ? fmtSig(r.y) : peaksOf(r.m.analysis) ? t('pk.cal.noPeak') : '';
      table.append(h('tr', { class: r.m === m ? 'on' : '' }, h('td', { title: r.m.name }, r.m.name), h('td', {}, inp), h('td', { class: r.y === null || r.status === 'unit' ? 'an-none' : '' }, signal)));
    }
    box.append(table);

    const line = set.line;
    if (!line) {
      box.append(h('p', { class: 'an-help', id: 'pk-need' }, t('pk.cal.need', { n: used.length })));
      return box;
    }
    const chartBox = h('div', { class: 'pk-chart' });
    box.append(chartBox);
    requestAnimationFrame(() => {
      if (chartBox.isConnected) drawChart(chartBox, set, unit, `${t(quantity === 'height' ? 'pk.height' : cv ? 'pk.charge' : 'pk.area')} / ${signalUnit(quantity, cv)}`);
    });
    const row = (name: string, what: string, value: string, id: string): HTMLElement => h('tr', { 'data-cal': id }, h('td', {}, h('b', {}, name), what ? h('small', {}, what) : null), h('td', {}, value));
    const res = h('table', { class: 'an-table', id: 'pk-line' }, row('R²', '', fmtFixed(line.r2, 4), 'r2'), row('LOD', t('pk.cal.lod'), `${fmtSig(line.lod, 2)} ${unit}`, 'lod'), row('LOQ', t('pk.cal.loq'), `${fmtSig(line.loq, 2)} ${unit}`, 'loq'));
    // This measurement has no concentration: read it from the line.
    const self = set.rows.find((r) => r.m === m);
    if (self && self.status === 'empty' && self.y !== null) {
      const x = fromLine(line, self.y);
      const max = Math.max(...used.map((r) => r.x!));
      const note = x === null || x < line.lod ? t('pk.cal.belowLod') : x > max ? t('pk.cal.outside') : '';
      res.append(row('c', [t('pk.cal.unknown', { name: m.name }), note].filter(Boolean).join('; '), x === null ? '–' : `${fmtSig(x, 3)} ${unit}`, 'unknown'));
    }
    box.append(h('p', { class: 'an-detail', id: 'pk-eq' }, equationText(set, quantity, cv, unit)), res, h('p', { class: 'an-help' }, t('pk.cal.formula', { s: `${fmtSig(line.s)} ${signalUnit(quantity, cv)}` })));
    for (const w of line.warnings) box.append(h('div', { class: 'pk-warn', 'data-warning': w }, warningText(w)));
    if (isAdvanced()) box.append(h('p', { class: 'an-detail' }, `b = ${fmtSig(line.slope)} ± ${fmtSig(line.slopeSe)} (${fmtPct(line.slopeSe / Math.abs(line.slope))}); a = ${fmtSig(line.intercept)} ± ${fmtSig(line.interceptSe)}; n = ${line.n}; ±${SAME_PEAK_mV} mV`));
    box.append(
      h(
        'div',
        { class: 'an-actions' },
        copyBtn('pk-cal-copy', () => calClipboard(set, quantity, cv, unit)),
        h('button', { class: 'btn btn-small', id: 'pk-cal-csv', title: t('pk.cal.csvTitle'), onclick: () => downloadText(`calibration_${fileBase(m.tech, new Date())}.csv`, calCsv(m.tech, set, quantity, unit, { excel: csvExcel() }), 'text/csv') }, t('an.csv')),
      ),
    );
    return box;
  };

  /** A typed number again, with all its digits. */
  function fmtSigInput(v: number): string {
    return fmtFixed(v, Math.min(12, (String(v).split('.')[1] ?? '').length));
  }

  const render = (force = false): void => {
    const m = current();
    panel.hidden = !m;
    if (!m) {
      key = '';
      if (editing !== null) stopEdit();
      return;
    }
    if (editing !== null && (peakEdit()?.m !== m || !peaksOf(m.analysis)?.peaks[editing])) stopEdit();
    const all = candidates();
    const k = [all.map((c) => `${c.id}:${c.name}`).join(), m.id, m.running, busy.has(m.id), standards(m).map((v) => `${v.id}:${v.name}:${v.analysis?.created ?? ''}:${peaksOf(v.analysis)?.concentration?.value ?? ''}`).join()].join('|');
    if (!force && k === key) return;
    key = k;
    // A field being typed in keeps the focus and its text.
    const active = document.activeElement instanceof HTMLInputElement && body.contains(document.activeElement) ? document.activeElement : null;
    const activeSel = active ? (active.id ? `#${active.id}` : active.dataset.conc ? `[data-conc="${active.dataset.conc}"]` : '') : '';
    const text = active?.value ?? '';
    const now = String(m.id);
    const scroll = now === view ? body.scrollTop : 0;
    view = now;
    chart?.destroy();
    chart = null;
    clear(body);
    clear(foot);
    if (all.length > 1) {
      const sel = h('select', { class: 'an-pick', id: 'pk-pick', 'aria-label': t('pk.which') }, ...all.map((c) => h('option', { value: String(c.id), selected: c === m }, c.name)));
      sel.addEventListener('change', () => {
        picked = all.find((c) => String(c.id) === sel.value) ?? null;
        stopEdit();
        render(true);
      });
      body.append(sel);
    }
    const a = peaksOf(m.analysis);
    const err = errors.get(m.id);
    if (err) body.append(h('div', { class: 'notice notice-error', id: 'pk-error', role: 'alert' }, err));
    if (a) body.append(...results(m, a));
    else {
      body.append(h('p', { class: 'an-help' }, t(m.tech === 'cv' ? 'pk.introCv' : 'pk.intro')));
      foot.append(h('button', { class: 'btn btn-primary', id: 'pk-find', disabled: m.running || busy.has(m.id), onclick: () => void run(m, { manual: null }) }, t(busy.has(m.id) ? 'an.busy' : 'pk.find')));
      if (m.running) foot.append(h('p', { class: 'an-help' }, t('an.wait')));
    }
    if (!m.running) body.append(calibration(m));
    foot.hidden = !foot.firstChild;
    if (activeSel) {
      const el = body.querySelector<HTMLInputElement>(activeSel);
      if (el) {
        if (el.id) el.value = text;
        el.focus({ preventScroll: true });
      }
    }
    body.scrollTop = scroll;
  };

  onLang(() => {
    title.textContent = t('pk.title');
    if (editing !== null) stopEdit();
    render(true);
  });
  onPrefs(() => render(true));
  onTheme(() => render(true));
  session.subscribe(() => render());
  return panel;
}
