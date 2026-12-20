/**
 * Settings (⚙ in the top bar, ROADMAP A8): interface mode, theme, language,
 * CSV format, all serial ports, and links to the guide, the manual, the
 * licences and the device description.
 */
import { guideUrl } from '../config';
import { getLang, setLang, t, type Lang, type TextKey } from '../i18n';
import { csvExcel, onPrefs, setCsvExcel, setThemePref, setUiMode, themePref, uiMode, type ThemePref, type UiMode } from '../prefs';
import { h, onLang } from './dom';
import { gearIcon } from './icons';

export interface SettingsHooks {
  openGuide: () => void;
  openLicenses: () => void;
  showAbout: () => void;
}

export interface Settings {
  button: HTMLElement;
  pop: HTMLElement;
  /** "Show all serial ports" for the port choice. */
  allPorts: () => boolean;
}

interface SegItem<T extends string> {
  value: T;
  key: TextKey;
}

function seg<T extends string>(idBase: string, items: SegItem<T>[], get: () => T, set: (v: T) => void): { el: HTMLElement; sync: () => void } {
  const buttons = items.map((it) => {
    const b = h('button', { type: 'button', class: 'seg-btn', id: `${idBase}-${it.value}` });
    b.addEventListener('click', () => {
      set(it.value);
      sync();
    });
    return b;
  });
  const sync = (): void => {
    const v = get();
    buttons.forEach((b, i) => {
      const on = items[i]!.value === v;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.textContent = t(items[i]!.key);
    });
  };
  onLang(sync);
  onPrefs(sync);
  return { el: h('span', { class: 'seg', role: 'group' }, ...buttons), sync };
}

export function settings(hooks: SettingsHooks): Settings {
  const button = h('button', { class: 'btn icon-btn', id: 'settings-btn', type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false' }, gearIcon());
  const mode = seg<UiMode>('mode', [{ value: 'simple', key: 'set.simple' }, { value: 'advanced', key: 'set.advanced' }], uiMode, setUiMode);
  const theme = seg<ThemePref>('theme', [{ value: 'light', key: 'set.light' }, { value: 'dark', key: 'set.dark' }, { value: 'system', key: 'set.system' }], themePref, setThemePref);
  // Language names stay in their own language.
  const langSeg = h('span', { class: 'seg', role: 'group' });
  const langBtns = (['en', 'pl'] as Lang[]).map((l) => {
    const b = h('button', { type: 'button', class: 'seg-btn', id: `lang-${l}` }, l === 'en' ? 'English' : 'Polski');
    b.addEventListener('click', () => setLang(l));
    langSeg.append(b);
    return b;
  });
  const fmt = h('select', { id: 'data-fmt' }, h('option', { value: 'std' }), h('option', { value: 'excel' })) as HTMLSelectElement;
  fmt.value = csvExcel() ? 'excel' : 'std';
  fmt.addEventListener('change', () => setCsvExcel(fmt.value === 'excel'));
  const ports = h('input', { type: 'checkbox', id: 'all-ports' }) as HTMLInputElement;
  const modeHint = h('p', { class: 'pop-hint' });
  const lblMode = h('span');
  const lblTheme = h('span');
  const lblLang = h('span');
  const lblFmt = h('label', { for: 'data-fmt' });
  const lblPorts = h('span');
  const lGuide = h('button', { type: 'button', class: 'link-btn', id: 'set-guide' });
  const lManual = h('a', { class: 'link-btn', id: 'set-manual', target: '_blank', rel: 'noopener' }) as HTMLAnchorElement;
  const lLic = h('button', { type: 'button', class: 'link-btn', id: 'set-licenses' });
  const lAbout = h('button', { type: 'button', class: 'link-btn', id: 'set-about' });
  const title = h('h3');
  const pop = h(
    'div',
    { class: 'pop', id: 'settings', hidden: true, role: 'dialog' },
    title,
    h('div', { class: 'prow' }, lblMode, mode.el),
    modeHint,
    h('div', { class: 'prow' }, lblTheme, theme.el),
    h('div', { class: 'prow' }, lblLang, langSeg),
    h('div', { class: 'prow' }, lblFmt, h('span', { class: 'inp inp-sel' }, fmt)),
    h('label', { class: 'prow prow-check', for: 'all-ports' }, lblPorts, ports),
    h('div', { class: 'pop-links' }, lGuide, lManual, lAbout, lLic),
  );

  const open = (on: boolean): void => {
    pop.hidden = !on;
    button.setAttribute('aria-expanded', on ? 'true' : 'false');
  };
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    open(pop.hidden);
  });
  document.addEventListener('click', (e) => {
    if (!pop.hidden && e.target instanceof Node && !pop.contains(e.target)) open(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) open(false);
  });
  lGuide.addEventListener('click', () => {
    open(false);
    hooks.openGuide();
  });
  lLic.addEventListener('click', () => {
    open(false);
    hooks.openLicenses();
  });
  lAbout.addEventListener('click', () => {
    open(false);
    hooks.showAbout();
  });

  onLang(() => {
    button.title = t('set.open');
    button.setAttribute('aria-label', t('set.open'));
    title.textContent = t('set.title');
    lblMode.textContent = t('set.mode');
    modeHint.textContent = t('set.modeHint');
    lblTheme.textContent = t('set.theme');
    lblLang.textContent = t('set.lang');
    lblFmt.textContent = t('data.format');
    fmt.title = t('data.fmtHelp');
    fmt.options[0]!.textContent = t('data.fmtStd');
    fmt.options[1]!.textContent = t('data.fmtExcel');
    lblPorts.textContent = t('conn.allPorts');
    lGuide.textContent = t('set.guide');
    lManual.textContent = t('footer.guide');
    lManual.href = guideUrl(getLang());
    lLic.textContent = t('lic.title');
    lAbout.textContent = t('set.about');
    const l = getLang();
    langBtns.forEach((b, i) => {
      const on = (['en', 'pl'] as Lang[])[i] === l;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  });
  return { button, pop, allPorts: () => ports.checked };
}
