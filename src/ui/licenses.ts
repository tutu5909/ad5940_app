/**
 * "Licenses" window (footer link): the app's MIT licence, the licence of the
 * library bundled into the app (uPlot, MIT) and the licences of the firmware
 * file published with this site (Analog Devices code, Pico SDK, TinyUSB;
 * firmware docs/LICENSES.md, DECISIONS A-025).
 */
import appLicense from '../../LICENSE?raw';
import uplotLicense from 'uplot/LICENSE?raw';
import { t, type TextKey } from '../i18n';
import { FIRMWARE_DIR } from '../service/firmware';
import { h } from './dom';

export const FIRMWARE_LICENSE_ADI = 'LICENSE-ADI.txt';
export const FIRMWARE_LICENSES_OTHER = 'THIRD_PARTY_LICENSES.txt';

type Tab = 'app' | 'uplot' | 'adi' | 'other';
const TABS: Tab[] = ['app', 'uplot', 'adi', 'other'];

async function fetchText(file: string): Promise<string> {
  const r = await fetch(FIRMWARE_DIR + file, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

export function openLicenses(start: Tab = 'app'): void {
  const pre = h('pre', { class: 'lic-text', id: 'lic-text' });
  const intro = h('p', { class: 'lic-intro' });
  const link = h('a', { target: '_blank', rel: 'noopener', class: 'lic-link' });
  const buttons = new Map<Tab, HTMLButtonElement>();
  const show = (tab: Tab): void => {
    for (const [k, b] of buttons) b.classList.toggle('tab-on', k === tab);
    intro.textContent = t(`lic.${tab}.intro` as TextKey);
    link.hidden = tab === 'app' || tab === 'uplot';
    const file = tab === 'adi' ? FIRMWARE_LICENSE_ADI : FIRMWARE_LICENSES_OTHER;
    link.href = FIRMWARE_DIR + file;
    link.textContent = `firmware/${file}`;
    if (tab === 'app') pre.textContent = appLicense;
    else if (tab === 'uplot') pre.textContent = uplotLicense;
    else {
      pre.textContent = t('fw.latestLoading');
      fetchText(file)
        .then((txt) => {
          if (buttons.get(tab)?.classList.contains('tab-on')) pre.textContent = txt;
        })
        .catch((e: unknown) => {
          pre.textContent = t('lic.fail', { msg: e instanceof Error ? e.message : String(e) });
        });
    }
  };
  const tabs = h('div', { class: 'tabs lic-tabs' });
  for (const tab of TABS) {
    const b = h('button', { class: 'tab', id: `lic-${tab}` }, t(`lic.${tab}` as TextKey));
    b.addEventListener('click', () => show(tab));
    buttons.set(tab, b);
    tabs.append(b);
  }
  const close = h('button', { class: 'btn', id: 'lic-close' }, t('lic.close'));
  const dlg = h(
    'dialog',
    { class: 'confirm lic-dialog' },
    h('h3', {}, t('lic.title')),
    tabs,
    intro,
    link,
    pre,
    h('div', { class: 'confirm-actions' }, close),
  ) as HTMLDialogElement;
  close.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  show(start);
}
