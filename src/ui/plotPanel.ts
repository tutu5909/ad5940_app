/**
 * Plot panel: the measurements shown in the list (all of one plot kind), or
 * an empty plot of the chosen technique. PNG export of what is on screen.
 */
import { checkText, fitLine } from '../files/analysisText';
import { peakLines } from '../files/peakText';
import { t, type TextKey } from '../i18n';
import { plotKind } from '../library';
import type { Technique } from '../proto/protocol';
import { fileBase } from '../prefs';
import type { Session } from '../session';
import { TECHS, type PlotKind } from '../tech/defs';
import { h, onLang } from './dom';
import { createPlot, type Plot } from './plots';
import { composePng, downloadCanvas } from './png';
import { displayColor, onTheme, plotColors } from './theme';

export function plotPanel(session: Session, currentTech: () => Technique): HTMLElement {
  const title = h('h2');
  const sub = h('span', { class: 'muted plot-sub' });
  const btnPng = h('button', { class: 'btn btn-ghost btn-small', id: 'plot-png' });
  const body = h('div', { class: 'plot-body' });
  const empty = h('p', { class: 'plot-empty muted' });
  let plot: Plot | null = null;
  let plotKey: PlotKind | '' = '';

  const subText = (): string => {
    const items = session.library.shown();
    if (items.length === 0) return t(`tech.${currentTech()}.name` as TextKey);
    if (items.length === 1) return `${items[0]!.m.name} · ${t(`tech.${items[0]!.m.tech}.name` as TextKey)}`;
    return t('plot.compare', { n: items.length });
  };

  const sync = (): void => {
    const items = session.library.shown();
    const kind = items.length ? plotKind(items[0]!.m) : TECHS[currentTech()].plot;
    if (kind !== plotKey) {
      plotKey = kind;
      plot?.destroy();
      body.replaceChildren();
      plot = createPlot(kind);
      body.append(plot.el);
    }
    if (items.length === 0) {
      // On EIS over the Nyquist plot only: in the middle of the panel it would cover its axis.
      const home = body.querySelector<HTMLElement>('.plot-cell .plot-box') ?? body;
      if (empty.parentElement !== home) home.append(empty);
    } else empty.remove();
    sub.textContent = subText();
    btnPng.disabled = items.length === 0;
    plot?.update(items);
  };

  btnPng.addEventListener('click', () => {
    const items = session.library.shown();
    if (!plot || items.length === 0) return;
    const first = items[0]!.m;
    const dev = first.device;
    const footer = [`AD5941 potentiostat app ${__APP_VERSION__}`, dev ? `fw ${String(dev.fw ?? '?')} · ${String(dev.serial ?? '')}${dev.sim === true ? ' · SIM' : ''}` : '', first.startedAt.toLocaleString()].filter(Boolean).join(' · ');
    const notes = items.flatMap(({ m }) => {
      const a = m.analysis;
      if (!a) return [];
      const lines = a.kind === 'eis' ? [fitLine(a), ...(items.length === 1 ? [checkText(a)] : [])] : peakLines(a);
      return lines.map((l) => (items.length > 1 ? `${m.name}: ` : '') + l);
    });
    const canvas = composePng(plot.parts(), subText(), items.map((i) => ({ name: i.m.name, color: displayColor(i.color) })), footer, plotColors(), notes);
    const name = items.length > 1 ? `compare_${fileBase(first.tech, new Date()).replace(/^[a-z]+_/, '')}` : fileBase(first.tech, first.startedAt);
    void downloadCanvas(canvas, `${name}.png`);
  });

  onLang(() => {
    title.textContent = t('plot.title');
    empty.textContent = t('plot.empty');
    btnPng.textContent = t('plot.png');
    btnPng.title = t('plot.pngTitle');
    plotKey = '';
    sync();
  });
  // The plot colours come from the theme: a new theme draws the plot again.
  onTheme(() => {
    plotKey = '';
    sync();
  });
  session.subscribe(sync);
  session.onFrame(sync);

  return h('section', { class: 'panel plot-panel' }, h('header', { class: 'panel-head' }, title, sub, h('span', { class: 'spacer' }), btnPng), body);
}
