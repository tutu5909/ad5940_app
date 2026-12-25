/**
 * Analysis panel (ROADMAP A9): shown only when an EIS measurement is on the
 * plot. One button runs the data check and the fit in a worker; the result is
 * kept on the measurement, drawn on the plots and saved with it. The simple
 * interface offers four circuits in plain words; the advanced one adds R + RC,
 * an own circuit, the frequency range and the details of both methods.
 */
import { AnalysisError, analyse } from '../analysis/client';
import { CIRCUITS, type CircuitId } from '../analysis/circuit';
import type { FitParam } from '../analysis/eisFit';
import { eisOf, fitQuality, type EisAnalysis } from '../analysis/result';
import type { FreqRange } from '../analysis/spectrum';
import { checkText, circuitName, curveCsv, fitClipboard, fitCsv, fmtHz, fmtPct, fmtPm, noValue, paramText, problemText } from '../files/analysisText';
import { hasText, t, type TextKey } from '../i18n';
import { plotKind } from '../library';
import { csvExcel, isAdvanced, onPrefs } from '../prefs';
import type { Session } from '../session';
import type { Measurement } from '../tech/measurement';
import { saveName } from './dataPanel';
import { clear, copyText, downloadText, h, onLang } from './dom';

const ORDER: CircuitId[] = [...CIRCUITS.map((c) => c.id), 'custom'];
const ADVANCED_ONLY = new Set<CircuitId>(['rrc', 'custom']);
const SYMBOL_KEY: Record<string, string> = { α: 'alpha', σ: 'sigma' };

function meaning(a: EisAnalysis, p: FitParam): string {
  if (a.fit.circuit === 'custom' || a.fit.circuit === 'rrc') return '';
  const key = `an.p.${SYMBOL_KEY[p.symbol] ?? p.symbol}`;
  return hasText(key) ? t(key) : '';
}

/** A frequency typed by hand; empty = no limit, NaN = not a number. */
function freq(text: string): number | null {
  const s = text.trim().replace(',', '.');
  if (!s) return null;
  const v = Number(s);
  return v > 0 ? v : NaN;
}

export function analysisPanel(session: Session): HTMLElement {
  const title = h('h2');
  const body = h('div', { class: 'an-body' });
  /** The Fit button stays in view while the circuits scroll. */
  const foot = h('div', { class: 'an-foot' });
  const panel = h('section', { class: 'panel an-panel', id: 'analysis', hidden: true }, h('header', { class: 'panel-head' }, title), body, foot);

  let circuit: CircuitId = 'randles';
  let code = 'R0-p(R1-W1,CPE1)';
  let range: [string, string] = ['', ''];
  /** The measurement chosen by hand among the shown ones. */
  let picked: Measurement | null = null;
  /** Measurements being calculated now, and the last error of each. */
  const busy = new Set<number>();
  const errors = new Map<number, string>();
  /** The circuit choice is open although there is a result. */
  let choosing = false;
  let key = '';
  /** What the body shows: the scroll position stays only while it is the same. */
  let view = '';

  const candidates = (): Measurement[] => session.library.shown().map((s) => s.m).filter((m) => plotKind(m) === 'EIS');
  const current = (): Measurement | null => {
    const c = candidates();
    return picked && c.includes(picked) ? picked : (c[c.length - 1] ?? null);
  };

  const run = async (m: Measurement): Promise<void> => {
    const use = !isAdvanced() && ADVANCED_ONLY.has(circuit) ? 'randles' : circuit;
    let part: FreqRange | null = null;
    if (isAdvanced()) {
      const lim: FreqRange = { min_Hz: freq(range[0]), max_Hz: freq(range[1]) };
      if (Number.isNaN(lim.min_Hz) || Number.isNaN(lim.max_Hz) || (lim.min_Hz !== null && lim.max_Hz !== null && lim.min_Hz >= lim.max_Hz)) {
        errors.set(m.id, t('an.err.badRange'));
        render(true);
        return;
      }
      if (lim.min_Hz !== null || lim.max_Hz !== null) part = lim;
    }
    busy.add(m.id);
    errors.delete(m.id);
    render(true);
    try {
      const { f_Hz, Zre_ohm, Zim_ohm, ovl } = m.cols;
      m.setAnalysis(await analyse({ kind: 'eis', cols: { f_Hz: f_Hz!, Zre_ohm: Zre_ohm!, Zim_ohm: Zim_ohm!, ovl: ovl! }, circuit: use, code, range: part }));
      choosing = false;
    } catch (e) {
      const f = e instanceof AnalysisError ? e.failure : { key: 'other', vars: { msg: String(e) } };
      errors.set(m.id, t(`an.err.${f.key}` as TextKey, f.vars));
    } finally {
      busy.delete(m.id);
      render(true);
      session.changed();
    }
  };

  const choice = (m: Measurement): HTMLElement[] => {
    const shown = ORDER.filter((id) => isAdvanced() || !ADVANCED_ONLY.has(id));
    if (!shown.includes(circuit)) circuit = 'randles';
    const codeInput = h('input', { type: 'text', class: 'an-code', id: 'an-code', spellcheck: 'false', autocomplete: 'off', 'aria-label': t('an.code') });
    codeInput.value = code;
    codeInput.addEventListener('input', () => (code = codeInput.value));
    const custom = h('div', { hidden: circuit !== 'custom' }, codeInput, h('p', { class: 'an-help' }, t('an.customHelp')));
    const cards = h('fieldset', { class: 'an-cards', 'aria-label': t('an.ask') });
    for (const id of shown) {
      const radio = h('input', { type: 'radio', name: 'an-circuit', value: id, checked: id === circuit });
      radio.addEventListener('change', () => {
        circuit = id;
        custom.hidden = id !== 'custom';
      });
      cards.append(h('label', { class: 'an-card' }, radio, h('b', {}, t(`an.c.${id}` as TextKey)), h('span', {}, t(`an.c.${id}.what` as TextKey))));
    }
    const out: HTMLElement[] = [h('p', { class: 'an-help' }, t('an.ask')), cards];
    if (isAdvanced()) {
      const input = (i: 0 | 1, id: string): HTMLElement => {
        const el = h('input', { type: 'text', class: 'an-code', id, inputmode: 'decimal', placeholder: t('an.all'), 'aria-label': `${t(i ? 'an.rangeTo' : 'an.range')} / Hz` });
        el.value = range[i];
        el.addEventListener('input', () => (range[i] = el.value));
        return el;
      };
      out.push(custom, h('div', { class: 'an-range' }, t('an.range'), input(0, 'an-fmin'), t('an.rangeTo'), input(1, 'an-fmax'), 'Hz'));
    }
    const working = busy.has(m.id);
    const btn = h('button', { class: 'btn btn-primary', id: 'an-fit', disabled: working || m.running, onclick: () => void run(m) }, t(working ? 'an.busy' : m.analysis ? 'an.again' : 'an.fit'));
    foot.append(btn);
    if (m.running) foot.append(h('p', { class: 'an-help' }, t('an.wait')));
    const err = errors.get(m.id);
    if (err) foot.append(h('div', { class: 'notice notice-error', id: 'an-error', role: 'alert' }, err));
    return out;
  };

  const result = (m: Measurement, a: EisAnalysis): HTMLElement[] => {
    const q = fitQuality(a);
    const good = a.check.verdict === 'ok';
    /** Wrong data come before any talk about the circuit. */
    const badData = ['low', 'high', 'bad', 'outliers'].includes(a.check.verdict);
    const check = h('div', { class: `notice notice-${good ? 'ok' : a.check.verdict === 'tooFew' ? 'info' : 'warn'}`, id: 'an-check', 'data-verdict': a.check.verdict }, h('b', {}, t('an.kk.title')), checkText(a));
    const table = h('table', { class: 'an-table', id: 'an-values' });
    for (const p of a.fit.params) {
      table.append(
        h('tr', { class: p.problem ? 'an-warn' : '', 'data-param': p.symbol }, h('td', {}, h('b', {}, p.symbol), h('small', {}, meaning(a, p))), h('td', { class: noValue(p) ? 'an-none' : '' }, paramText(p))),
      );
      if (p.problem) table.append(h('tr', { class: 'an-warn-row' }, h('td', { colspan: 2 }, h('div', {}, problemText(p)))));
    }
    for (const d of a.fit.derived) table.append(h('tr', { 'data-param': d.symbol }, h('td', {}, h('b', {}, d.symbol), h('small', {}, t('an.derivedCdl'))), h('td', {}, `≈ ${fmtPm(d.value, null, d.unit)}`)));

    const btnCopy = h('button', { class: 'btn btn-small', id: 'an-copy' }, t('an.copy'));
    btnCopy.addEventListener('click', () => {
      void copyText(fitClipboard(m, a)).then((ok) => {
        btnCopy.textContent = t(ok ? 'an.copied' : 'an.copyFail');
        setTimeout(() => (btnCopy.textContent = t('an.copy')), 1500);
      });
    });
    const save = (suffix: string, text: string): void => downloadText(saveName(m, 'csv').replace(/\.csv$/, `_${suffix}.csv`), text, 'text/csv');
    const out: HTMLElement[] = [
      h('div', { class: 'an-sel' }, h('b', { id: 'an-circuit' }, circuitName(a)), h('span', { class: 'spacer' }), h('button', { class: 'link-btn', id: 'an-change', onclick: () => {
        choosing = true;
        circuit = a.fit.circuit;
        if (circuit === 'custom') code = a.fit.code;
        render(true);
      } }, t('an.change'))),
      h('div', { class: `notice notice-${q === 'good' ? 'ok' : 'warn'}`, id: 'an-quality', 'data-quality': q }, h('b', {}, t(`an.q.${q}`)), t(badData && q !== 'good' ? 'an.q.data.todo' : `an.q.${q}.todo`, { rms: fmtPct(a.fit.rms) })),
      table,
      h('p', { class: 'an-help' }, t('an.pmHint')),
    ];
    if (badData) out.splice(1, 0, check);
    else out.push(check);
    if (a.dropped > 0) out.push(h('p', { class: 'an-help' }, t('an.dropped', { n: a.dropped })));
    if (isAdvanced()) {
      const f = a.fit;
      const max = a.check.f.reduce((v, _f, i) => Math.max(v, Math.hypot(a.check.dRe[i]!, a.check.dIm[i]!)), 0);
      out.push(h('p', { class: 'an-detail' }, f.code));
      out.push(h('p', { class: 'an-detail' }, t('an.detail.fit', { chi2: f.chi2.toPrecision(3), n: f.points, f0: fmtHz(f.f_min_Hz), f1: fmtHz(f.f_max_Hz), a: f.startsAgree, b: f.starts })));
      if (a.check.f.length) out.push(h('p', { class: 'an-detail' }, t('an.detail.kk', { M: a.check.M, mu: a.check.mu.toFixed(2), max: fmtPct(max), limit: fmtPct(a.check.limit) })));
      if (f.correlated.length) out.push(h('p', { class: 'an-detail' }, t('an.detail.corr', { list: f.correlated.map((c) => `${c.a}–${c.b} (${c.r.toFixed(3)})`).join(', ') })));
    }
    out.push(
      h(
        'div',
        { class: 'an-actions' },
        btnCopy,
        h('button', { class: 'btn btn-small', id: 'an-csv', title: t('an.csvTitle'), onclick: () => save('fit', fitCsv(m, a, { excel: csvExcel() })) }, t('an.csv')),
        isAdvanced() && h('button', { class: 'btn btn-small', id: 'an-curve', title: t('an.curveTitle'), onclick: () => save('fit_curve', curveCsv(m, a, { excel: csvExcel() })) }, t('an.curve')),
        h('button', { class: 'btn btn-ghost btn-small', id: 'an-remove', onclick: () => {
          m.setAnalysis(null);
          session.changed();
        } }, t('an.remove')),
      ),
    );
    return out;
  };

  const render = (force = false): void => {
    const m = current();
    panel.hidden = !m;
    if (!m) {
      key = '';
      return;
    }
    const all = candidates();
    const k = [all.map((c) => `${c.id}:${c.name}`).join(), m.id, m.running, m.analysis?.created ?? '', busy.has(m.id)].join('|');
    if (!force && k === key) return;
    key = k;
    const now = `${m.id}|${choosing}|${m.analysis?.created ?? ''}`;
    const top = now === view ? body.scrollTop : 0;
    view = now;
    clear(body);
    clear(foot);
    if (all.length > 1) {
      const sel = h('select', { class: 'an-pick', id: 'an-pick', 'aria-label': t('an.which') }, ...all.map((c) => h('option', { value: String(c.id), selected: c === m }, c.name)));
      sel.addEventListener('change', () => {
        picked = all.find((c) => String(c.id) === sel.value) ?? null;
        choosing = false;
        render(true);
      });
      body.append(sel);
    }
    body.append(...(eisOf(m.analysis) && !choosing && !busy.has(m.id) ? result(m, eisOf(m.analysis)!) : choice(m)));
    foot.hidden = !foot.firstChild;
    body.scrollTop = top;
  };

  onLang(() => {
    title.textContent = t('an.title');
    render(true);
  });
  onPrefs(() => render(true));
  session.subscribe(() => render());
  return panel;
}
