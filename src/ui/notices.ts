/**
 * Messages for people on the page (ROADMAP A8): connection problems and the
 * like appear in a corner for a while, instead of only in the log. Errors
 * stay until closed; the same message is not shown twice at once.
 */
import type { Friendly } from '../friendly';
import { t } from '../i18n';
import { isAdvanced } from '../prefs';
import type { Session } from '../session';
import { h } from './dom';
import { noticeBox } from './techPanel';

/** How long an information or a warning stays, ms. */
const SHOW_ms = 9000;

export function noticeArea(session: Session): HTMLElement {
  const area = h('div', { class: 'toasts', id: 'toasts', role: 'status', 'aria-live': 'polite' });
  const shown = new Map<string, HTMLElement>();
  session.onNotice((f: Friendly) => {
    shown.get(f.id)?.remove();
    const box = noticeBox(f, isAdvanced());
    box.classList.add('toast');
    const close = h('button', { class: 'toast-close', type: 'button', title: t('notice.close'), 'aria-label': t('notice.close') }, '×');
    const remove = (): void => {
      box.remove();
      if (shown.get(f.id) === box) shown.delete(f.id);
    };
    close.addEventListener('click', remove);
    box.prepend(close);
    area.append(box);
    shown.set(f.id, box);
    if (f.level !== 'error') setTimeout(remove, SHOW_ms);
  });
  return area;
}
