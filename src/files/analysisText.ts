/**
 * The analysis as text: rows for the panel, the clipboard, the PNG and CSV.
 * The CSV files are separate from the CSV of the measurement, whose layout
 * belongs to potctl (DECISIONS A-016, A-041).
 */
import { fitCurve, type FitParam } from '../analysis/eisFit';
import type { EisAnalysis } from '../analysis/result';
import { spectrumOf } from '../analysis/spectrum';
import { getLang, t, type TextKey } from '../i18n';
import type { Measurement } from '../tech/measurement';
import { headerRow, metaLines, startMeta, type CsvOptions, type Meta } from './csv';

const PREFIXES: [number, string][] = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f']];

function local(v: number, decimals: number, lang: string): string {
  return v.toLocaleString(lang === 'pl' ? 'pl-PL' : 'en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false });
}

/** Value with an SI prefix and its error with 2 significant digits: "10.002 ± 0.007 kΩ"; without an error 4 digits. */
export function fmtPm(value: number, se: number | null, unit: string, lang: string = getLang()): string {
  if (!Number.isFinite(value)) return '?';
  const a = Math.abs(value);
  const [k, prefix] = unit && a > 0 ? (PREFIXES.find(([m]) => a >= m * 0.99995) ?? PREFIXES[PREFIXES.length - 1]!) : [1, ''];
  const v = value / k;
  const s = se === null ? null : se / k;
  const digits = (x: number, sig: number): number => Math.max(0, Math.min(6, sig - 1 - Math.floor(Math.log10(Math.abs(x)))));
  // Never more than 6 significant digits of the value, however small the error.
  const most = v ? digits(v, 6) : 6;
  const dec = s && s > 0 ? Math.min(most, digits(s, 2)) : v ? digits(v, 4) : 0;
  const u = unit ? ` ${prefix}${unit}` : '';
  if (s === null) return `${local(v, dec, lang)}${u}`;
  const err = s < 0.5 * 10 ** -dec ? `< ${local(10 ** -dec, dec, lang)}` : local(s, dec, lang);
  return `${local(v, dec, lang)} ± ${err}${u}`;
}

export function fmtHz(f: number, lang: string = getLang()): string {
  const [k, u] = f >= 999.5 ? [1e3, 'kHz'] : [1, 'Hz'];
  return `${Number((f / k).toPrecision(2)).toLocaleString(lang === 'pl' ? 'pl-PL' : 'en-US', { maximumFractionDigits: 6 })} ${u}`;
}

export function fmtPct(x: number, lang: string = getLang()): string {
  const v = 100 * x;
  return `${Number(v.toPrecision(2)).toLocaleString(lang === 'pl' ? 'pl-PL' : 'en-US', { maximumFractionDigits: 3 })} %`;
}

/** No number to show: the data do not contain it. */
export function noValue(p: FitParam): boolean {
  return p.problem === 'noEffect' || p.problem === 'limit';
}

export function paramText(p: FitParam): string {
  return noValue(p) ? t('an.noValue') : fmtPm(p.value, p.se, p.unit);
}

export function problemText(p: FitParam): string {
  return p.problem ? t(`an.prob.${p.problem}` as TextKey, { f: p.apex_Hz ? fmtHz(p.apex_Hz) : '' }) : '';
}

/** The sentence of the data check. */
export function checkText(a: EisAnalysis): string {
  const c = a.check;
  return t(`an.kk.${c.verdict}` as TextKey, {
    f: c.verdict === 'outliers' ? c.outliers_Hz.map((f) => fmtHz(f)).join(', ') : c.bound_Hz ? fmtHz(c.bound_Hz) : '',
    noise: fmtPct(c.noise),
  });
}

export function circuitName(a: EisAnalysis): string {
  return t(`an.c.${a.fit.circuit}` as TextKey);
}

/** One line for the PNG: "Randles: Rs = 100.0 ± 0.1 Ω; Rct = ...". */
export function fitLine(a: EisAnalysis): string {
  const vals = [...a.fit.params.map((p) => `${p.symbol} = ${paramText(p)}${p.problem && !noValue(p) ? ' (!)' : ''}`), ...a.fit.derived.map((d) => `${d.symbol} = ${fmtPm(d.value, null, d.unit)}`)];
  return `${circuitName(a)}: ${vals.join('; ')}; ${t('an.deviation')} ${fmtPct(a.fit.rms)}`;
}

/** For the clipboard: a table separated by tabs, which pastes into a spreadsheet, then the two sentences. */
export function fitClipboard(m: Measurement, a: EisAnalysis): string {
  const lang = getLang();
  const n = (v: number | null): string => (v === null ? '' : lang === 'pl' ? String(Number(v.toPrecision(6))).replace('.', ',') : String(Number(v.toPrecision(6))));
  const rows = a.fit.params.map((p) => [p.symbol, noValue(p) ? '' : n(p.value), noValue(p) ? '' : n(p.se), p.unit, problemText(p)]);
  for (const d of a.fit.derived) rows.push([d.symbol, n(d.value), '', d.unit, t('an.derivedCdl')]);
  return [
    `${m.name}: ${circuitName(a)}, ${a.fit.code}`,
    [t('an.col.param'), t('an.col.value'), t('an.col.se'), t('an.col.unit'), t('an.col.note')].join('\t'),
    ...rows.map((r) => r.join('\t')),
    `${t('an.deviation')}\t${fmtPct(a.fit.rms)}`,
    checkText(a),
  ].join('\n') + '\n';
}

function fitMeta(m: Measurement, a: EisAnalysis, o: CsvOptions): Meta {
  const f = a.fit;
  const c = a.check;
  return [
    // Not "command": potctl and this app must not take the file for a measurement.
    ...startMeta(m, o).filter(([k]) => ['app', 'app_git', 'name', 'note', 'started'].includes(k)),
    ['analysis', 'eis_fit'],
    ['analysed', a.created],
    ['circuit_id', f.circuit],
    ['circuit', f.code],
    ['weighting', '1/|Z|'],
    ['fit_points', f.points],
    ['fit_f_min_Hz', f.f_min_Hz],
    ['fit_f_max_Hz', f.f_max_Hz],
    ['fit_rms_pct', Number((100 * f.rms).toPrecision(4))],
    ['fit_chi2', Number(f.chi2.toPrecision(6))],
    ['check', `lin_kk ${c.verdict}`],
    ['check_bound_Hz', c.bound_Hz],
    ['check_outliers_Hz', c.outliers_Hz],
    ['check_M', c.M],
    ['check_mu', Number(c.mu.toPrecision(4))],
  ];
}

const cell = (v: string | number | null, excel: boolean): string => (v === null ? '' : typeof v === 'number' ? (excel ? String(v).replace('.', ',') : String(v)) : v);

export function table(meta: Meta, cols: string[], rows: (string | number | null)[][], excel: boolean): string {
  return `${excel ? '\ufeff' : ''}${metaLines(meta)}${headerRow(cols, excel)}${rows.map((r) => r.map((v) => cell(v, excel)).join(excel ? ';' : ',')).join('\n')}\n`;
}

/** CSV of the fitted values: one row per parameter, in SI units; std_err is 1 σ. */
export function fitCsv(m: Measurement, a: EisAnalysis, o: CsvOptions = {}): string {
  const r = (v: number | null): number | null => (v === null ? null : Number(v.toPrecision(8)));
  const rows: (string | number | null)[][] = a.fit.params.map((p) => [p.symbol, p.name, r(p.value), r(p.se), p.unit, p.problem ?? 'ok']);
  for (const d of a.fit.derived) rows.push([d.symbol, 'derived', r(d.value), null, d.unit, 'ok']);
  return table(fitMeta(m, a, o), ['param', 'element', 'value', 'std_err', 'unit', 'status'], rows, !!o.excel);
}

/** CSV of the curve at the measured frequencies, with the residuals (% of |Z|) of the fit and of the data check. */
export function curveCsv(m: Measurement, a: EisAnalysis, o: CsvOptions = {}): string {
  const s = spectrumOf(m.cols);
  const z = fitCurve(a.fit, s.f);
  const r = (v: number | undefined): number | null => (v === undefined || !Number.isFinite(v) ? null : Number(v.toPrecision(8)));
  const kk = new Map(a.check.f.map((f, i) => [f, i]));
  const rows = s.f.map((f, i) => {
    const mag = Math.hypot(s.re[i]!, s.im[i]!);
    const k = kk.get(f) ?? -1;
    return [f, r(s.re[i]!), r(s.im[i]!), r(z.re[i]!), r(z.im[i]!), r((100 * (s.re[i]! - z.re[i]!)) / mag), r((100 * (s.im[i]! - z.im[i]!)) / mag), r(100 * a.check.dRe[k]!), r(100 * a.check.dIm[k]!)];
  });
  return table(fitMeta(m, a, o), ['f_Hz', 'Zre_ohm', 'Zim_ohm', 'fit_Zre_ohm', 'fit_Zim_ohm', 'fit_dre_pct', 'fit_dim_pct', 'kk_dre_pct', 'kk_dim_pct'], rows, !!o.excel);
}
