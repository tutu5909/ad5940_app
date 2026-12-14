/** Plot panel: the plot of the last measurement, or an empty plot of the chosen technique. */
import { t, type TextKey } from '../i18n';
import type { Technique } from '../proto/protocol';
import type { Session } from '../session';
import { TECHS } from '../tech/defs';
import { createPlot, type Plot } from './plots';
import { h, onLang } from './dom';

export function plotPanel(session: Session, currentTech: () => Technique): HTMLElement {
  const title = h('h2');
  const sub = h('span', { class: 'muted plot-sub' });
  const body = h('div', { class: 'plot-body' });
  const empty = h('p', { class: 'plot-empty muted' });
  let plot: Plot | null = null;
  let plotKey = '';

  const sync = (): void => {
    // The last measurement while it runs or when it is of the chosen technique;
    // otherwise an empty plot of the chosen technique.
    const last = session.measurement;
    const m = last && (last.state !== 'finished' || last.tech === currentTech()) ? last : null;
    const tech = m?.tech ?? currentTech();
    const key = `${tech}:${m ? 'm' : 'empty'}:${m?.startedAt.getTime() ?? 0}`;
    if (key !== plotKey) {
      plotKey = key;
      plot?.destroy();
      body.replaceChildren();
      plot = createPlot(TECHS[tech].plot, tech === 'dpv' || tech === 'swv');
      body.append(plot.el);
      if (!m) body.append(empty);
      sub.textContent = t(`tech.${tech}.name` as TextKey);
    }
    plot?.update(m);
  };

  onLang(() => {
    title.textContent = t('plot.title');
    empty.textContent = t('plot.empty');
    plotKey = '';
    sync();
  });
  session.subscribe(sync);
  session.onFrame(sync);

  return h('section', { class: 'panel plot-panel' }, h('header', { class: 'panel-head' }, title, sub), body);
}
