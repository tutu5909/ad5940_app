/** Communication log panel with a command line. */
import { t } from '../i18n';
import { formatTime, type LogEntry, type LogModel } from '../log';
import { bindText, clear, downloadText, fileStamp, h, onLang, tx } from './dom';

const MAX_DOM_ROWS = 1500;

export function logPanel(model: LogModel, onSend: (line: string) => void): HTMLElement {
  const list = h('div', { class: 'log-list', role: 'log', 'aria-live': 'off' });
  const hidden = h('span', { class: 'log-hidden' });
  const autoscroll = h('input', { type: 'checkbox', checked: true });
  const showPt = h('input', { type: 'checkbox' });
  const input = h('input', { type: 'text', class: 'log-input', spellcheck: 'false', autocomplete: 'off' });
  bindText(input, 'log.placeholder', 'placeholder');

  const row = (e: LogEntry): HTMLElement =>
    h('div', { class: `log-row log-${e.dir}` }, h('span', { class: 'log-time' }, formatTime(e.time)), h('span', { class: 'log-dir' }, e.dir === 'tx' ? '>>' : e.dir === 'rx' ? '<<' : '··'), h('span', { class: 'log-text' }, e.text));

  const updateHidden = (): void => {
    hidden.textContent = model.hiddenPoints > 0 && !model.showPoints ? t('log.hiddenPt', { n: model.hiddenPoints }) : '';
  };
  const redraw = (): void => {
    clear(list);
    for (const e of model.all().slice(-MAX_DOM_ROWS)) list.append(row(e));
    updateHidden();
    if (autoscroll.checked) list.scrollTop = list.scrollHeight;
  };
  let scrollPending = false;
  model.subscribe((e) => {
    if (!e) {
      // Hidden points only change the counter; a cleared log needs a redraw.
      if (model.all().length === 0 || list.childElementCount > model.all().length) redraw();
      else updateHidden();
      return;
    }
    list.append(row(e));
    while (list.childElementCount > MAX_DOM_ROWS) list.firstElementChild?.remove();
    if (autoscroll.checked && !scrollPending) {
      scrollPending = true;
      requestAnimationFrame(() => {
        scrollPending = false;
        list.scrollTop = list.scrollHeight;
      });
    }
  });
  onLang(updateHidden);

  showPt.addEventListener('change', () => {
    model.showPoints = showPt.checked;
    updateHidden();
  });

  const history: string[] = [];
  let histPos = 0;
  const send = (): void => {
    const line = input.value.trim();
    if (!line) return;
    history.push(line);
    histPos = history.length;
    input.value = '';
    onSend(line);
  };
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') send();
    else if (ev.key === 'ArrowUp' && histPos > 0) input.value = history[--histPos] ?? '';
    else if (ev.key === 'ArrowDown' && histPos < history.length) input.value = history[++histPos] ?? '';
    else return;
    ev.preventDefault();
  });

  return h(
    'section',
    { class: 'panel log-panel' },
    h(
      'header',
      { class: 'panel-head' },
      tx('h2', 'log.title'),
      h('label', { class: 'check' }, showPt, tx('span', 'log.showPt')),
      h('label', { class: 'check' }, autoscroll, tx('span', 'log.autoscroll')),
      hidden,
      h('span', { class: 'spacer' }),
      tx('button', 'log.save', { class: 'btn btn-ghost', onclick: () => downloadText(`ad5940-log_${fileStamp()}.txt`, model.toText()) }),
      tx('button', 'log.clear', { class: 'btn btn-ghost', onclick: () => model.clear() }),
    ),
    list,
    h('div', { class: 'log-cmd' }, input, tx('button', 'log.send', { class: 'btn', onclick: send })),
  );
}
