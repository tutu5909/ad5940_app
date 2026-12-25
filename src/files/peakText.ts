/** Peaks and the calibration line as text: panel, clipboard, PNG and separate CSV files (like analysisText.ts for EIS). */
import { LOD_FACTOR, LOQ_FACTOR } from '../analysis/calibration';
import type { PeakAnalysis } from '../analysis/peakAnalysis';
import type { Peak, PeakPair } from '../analysis/peaks';
import { getLang, t, type TextKey } from '../i18n';
import type { CalSet, Quantity } from '../tech/calibrationSet';
import type { Measurement } from '../tech/measurement';
import { fmtPm, table } from './analysisText';
import { startMeta, type CsvOptions, type Meta } from './csv';

const round = (v: number, digits = 8): number => Number(v.toPrecision(digits));

/** Decimals for a table: a comma in Polish. */
export function fmtFixed(v: number, decimals: number, lang: string = getLang()): string {
  // No "−0".
  const r = Number(v.toFixed(decimals)) || 0;
  return r.toLocaleString(lang === 'pl' ? 'pl-PL' : 'en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false });
}

/** Significant digits (4) without a unit. */
export function fmtSig(v: number, digits = 4): string {
  return round(v, digits).toLocaleString(getLang() === 'pl' ? 'pl-PL' : 'en-US', { maximumSignificantDigits: digits, useGrouping: false });
}

export function heightText(p: Peak): string {
  return fmtPm(p.height_nA * 1e-9, null, 'A');
}

/** CV: charge; DPV and SWV: area. 1 nA·mV = 1e-12 A·V. */
export function areaText(p: Peak): string {
  return p.charge_nC !== null ? fmtPm(p.charge_nC * 1e-9, null, 'C') : fmtPm(p.area_nAmV * 1e-12, null, 'A·V');
}

export function potentialText(E_mV: number): string {
  return `${fmtFixed(E_mV, 1)} mV`;
}

export function dirText(p: Pick<Peak, 'dir'>): string {
  return t(p.dir > 0 ? 'pk.anodic' : 'pk.cathodic');
}

/** The ratio with what it is: "|Ipc/Ipa| = 0.99". */
export function ratioName(p: PeakPair): string {
  return p.anodicFirst ? '|Ipc/Ipa|' : '|Ipa/Ipc|';
}

function pairLine(p: PeakPair): string {
  return `${p.anodic + 1}–${p.cathodic + 1}: ΔEp = ${fmtFixed(p.dE_mV, 1)} mV; E½ = ${potentialText(p.E_half_mV)}; ${ratioName(p)} = ${fmtFixed(p.ratio, 2)}`;
}

/** Lines under the plot in the PNG. */
export function peakLines(a: PeakAnalysis): string[] {
  const lines = a.peaks.map((p, i) => `${i + 1}: Ep = ${potentialText(p.E_mV)}; Ip = ${heightText(p)}; ${p.charge_nC !== null ? 'Q' : t('pk.area')} = ${areaText(p)}${p.edge ? ' (!)' : ''}`);
  return [...lines, ...a.pairs.map(pairLine)];
}

function lists(p: Peak): [number, number] {
  return p.a_mV < p.b_mV ? [p.a_mV, p.b_mV] : [p.b_mV, p.a_mV];
}

/** For the clipboard: a table separated by tabs, then the pairs. */
export function peakClipboard(m: Measurement, a: PeakAnalysis): string {
  const lang = getLang();
  const n = (v: number | null): string => (v === null ? '' : lang === 'pl' ? String(round(v, 6)).replace('.', ',') : String(round(v, 6)));
  const cv = m.tech === 'cv';
  return (
    [
      `${m.name}: ${t('pk.title')}`,
      [t('pk.col.peak'), t('pk.col.dir'), 'Ep / mV', 'Ip / nA', cv ? 'Q / nC' : `${t('pk.area')} / nA·mV`, `${t('pk.col.from')} / mV`, `${t('pk.col.to')} / mV`].join('\t'),
      ...a.peaks.map((p, i) => [String(i + 1), dirText(p), n(p.E_mV), n(p.height_nA), n(cv ? p.charge_nC : p.area_nAmV), ...lists(p).map(n)].join('\t')),
      ...a.pairs.map(pairLine),
    ].join('\n') + '\n'
  );
}

function peakMeta(m: Measurement, a: PeakAnalysis, o: CsvOptions): Meta {
  const meta: Meta = [
    // Not "command": potctl and this app must not take the file for a measurement.
    ...startMeta(m, o).filter(([k]) => ['app', 'app_git', 'name', 'note', 'started'].includes(k)),
    ['analysis', 'peaks'],
    ['analysed', a.created],
    ['technique', m.tech],
  ];
  if (m.tech === 'cv') meta.push(['cycle', a.cycle], ['cycles', a.cycles]);
  if (a.concentration) meta.push(['concentration', a.concentration.value], ['concentration_unit', a.concentration.unit]);
  a.pairs.forEach((p, i) => {
    const k = `pair${i + 1}`;
    meta.push([`${k}.peaks`, [p.anodic + 1, p.cathodic + 1]], [`${k}.dEp_mV`, round(p.dE_mV)], [`${k}.E_half_mV`, round(p.E_half_mV)], [`${k}.ratio`, `${ratioName(p)} ${round(p.ratio)}`]);
    if (p.nicholson !== null) meta.push([`${k}.ratio_nicholson`, round(p.nicholson)]);
  });
  return meta;
}

/** CSV of the peaks: one row per peak. */
export function peakCsv(m: Measurement, a: PeakAnalysis, o: CsvOptions = {}): string {
  return table(
    peakMeta(m, a, o),
    ['peak', 'direction', 'Ep_mV', 'Ip_nA', 'I_nA', 'area_nA_mV', 'charge_nC', 'baseline', 'from_mV', 'to_mV', 'bounds', 'cut_off'],
    a.peaks.map((p, i) => [i + 1, p.dir > 0 ? 'anodic' : 'cathodic', round(p.E_mV), round(p.height_nA), round(p.I_nA), round(p.area_nAmV), p.charge_nC === null ? null : round(p.charge_nC), p.base, ...lists(p).map((v) => round(v)), p.manual ? 'manual' : 'auto', p.edge ? 1 : 0]),
    !!o.excel,
  );
}

// ---- calibration line ----------------------------------------------------------

/** What y is and its unit as stored: the set holds nA, nC or nA·mV. */
export function signalUnit(q: Quantity, cv: boolean): string {
  return q === 'height' ? 'nA' : cv ? 'nC' : 'nA·mV';
}

export function equationText(s: CalSet, q: Quantity, cv: boolean, unit: string): string {
  const l = s.line!;
  return `y = ${fmtSig(l.slope)}·c ${l.intercept < 0 ? '−' : '+'} ${fmtSig(Math.abs(l.intercept))}   (y: ${signalUnit(q, cv)}, c: ${unit})`;
}

export function warningText(w: string): string {
  return t(`pk.cal.warn.${w}` as TextKey);
}

export function calClipboard(s: CalSet, q: Quantity, cv: boolean, unit: string): string {
  const lang = getLang();
  const n = (v: number | null): string => (v === null ? '' : lang === 'pl' ? String(round(v, 6)).replace('.', ',') : String(round(v, 6)));
  const l = s.line;
  const rows = s.rows.filter((r) => r.status === 'used');
  return (
    [
      t('pk.cal.title'),
      [t('pk.cal.name'), `c / ${unit}`, `${t(q === 'height' ? 'pk.height' : 'pk.area')} / ${signalUnit(q, cv)}`].join('\t'),
      ...rows.map((r) => [r.m.name, n(r.x), n(r.y)].join('\t')),
      ...(l
        ? [equationText(s, q, cv, unit), `R²\t${n(l.r2)}`, `${t('pk.cal.lod')}\t${n(l.lod)}\t${unit}\t${LOD_FACTOR}·s/|b|`, `${t('pk.cal.loq')}\t${n(l.loq)}\t${unit}\t${LOQ_FACTOR}·s/|b|`, `s\t${n(l.s)}\t${signalUnit(q, cv)}`, ...l.warnings.map(warningText)]
        : []),
    ].join('\n') + '\n'
  );
}

/** CSV of the calibration line: one row per standard, the line in the header. */
export function calCsv(tech: string, s: CalSet, q: Quantity, unit: string, o: CsvOptions = {}, now = new Date()): string {
  const l = s.line!;
  const cv = tech === 'cv';
  const rows = s.rows.filter((r) => r.status === 'used');
  const meta: Meta = [
    ...startMeta(rows[0]!.m, o).filter(([k]) => ['app', 'app_git'].includes(k)),
    ['analysis', 'calibration'],
    ['analysed', now],
    ['technique', tech],
    ['signal', q === 'height' ? 'peak height' : cv ? 'charge' : 'peak area'],
    ['signal_unit', signalUnit(q, cv)],
    ['concentration_unit', unit],
    ['slope', round(l.slope)],
    ['slope_std_err', round(l.slopeSe)],
    ['intercept', round(l.intercept)],
    ['intercept_std_err', round(l.interceptSe)],
    ['r_squared', round(l.r2)],
    ['residual_sd', round(l.s)],
    ['lod', round(l.lod)],
    ['lod_formula', `${LOD_FACTOR} * residual_sd / |slope| (ICH Q2(R1))`],
    ['loq', round(l.loq)],
    ['loq_formula', `${LOQ_FACTOR} * residual_sd / |slope| (ICH Q2(R1))`],
    ['warnings', l.warnings],
  ];
  return table(
    meta,
    ['measurement', 'concentration', 'signal', 'line', 'residual', 'Ep_mV'],
    rows.map((r) => {
      const y = l.intercept + l.slope * r.x!;
      return [`"${r.m.name.replace(/"/g, '""')}"`, r.x, round(r.y!), round(y), round(r.y! - y), round(r.peak!.E_mV)];
    }),
    !!o.excel,
  );
}
