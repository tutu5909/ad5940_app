/**
 * A modal question before actions that change the hardware (calibration
 * drives SE0, 3V3_AUX powers J3, restarts drop the connection). With "check"
 * the OK button stays off until the user ticks the box (PROTOCOL.md: cal_rtia
 * needs "no_cell":true, an explicit confirmation, firmware D-065).
 */
import { t } from '../i18n';
import { h } from './dom';

export interface ConfirmOptions {
  title: string;
  body: (string | Node)[];
  /** Text of a box the user must tick first. */
  check?: string;
  ok: string;
  danger?: boolean;
}

export function confirmDialog(o: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const box = o.check ? (h('input', { type: 'checkbox', id: 'confirm-check' }) as HTMLInputElement) : null;
    const ok = h('button', { class: `btn ${o.danger ? 'btn-danger' : 'btn-primary'}`, id: 'confirm-ok', value: 'ok' }, o.ok);
    const cancel = h('button', { class: 'btn', id: 'confirm-cancel', value: 'cancel' }, t('svc.cancel'));
    if (box) {
      ok.disabled = true;
      box.addEventListener('change', () => (ok.disabled = !box.checked));
    }
    const dlg = h(
      'dialog',
      { class: 'confirm' },
      h('h3', {}, o.title),
      ...o.body.map((b) => (typeof b === 'string' ? h('p', {}, b) : b)),
      box ? h('label', { class: 'confirm-check', for: 'confirm-check' }, box, o.check!) : null,
      h('div', { class: 'confirm-actions' }, cancel, ok),
    ) as HTMLDialogElement;
    let answered = false;
    const done = (v: boolean): void => {
      if (answered) return;
      answered = true;
      dlg.close();
      dlg.remove();
      resolve(v);
    };
    ok.addEventListener('click', () => done(!box || box.checked));
    cancel.addEventListener('click', () => done(false));
    dlg.addEventListener('cancel', () => done(false));
    document.body.append(dlg);
    dlg.showModal();
    (box ?? cancel).focus();
  });
}
