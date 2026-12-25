/** Small settings kept in localStorage: CSV format, interface mode, theme, first-run guide (DECISIONS A-030). */
const KEY_EXCEL = 'ad5940app.csvExcel';
const KEY_MODE = 'ad5940app.mode';
const KEY_THEME = 'ad5940app.theme';
const KEY_GUIDE = 'ad5940app.guideDone';
const KEY_CONC = 'ad5940app.concUnit';

export type UiMode = 'simple' | 'advanced';
export type ThemePref = 'light' | 'dark' | 'system';

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage disabled */
  }
}

const listeners = new Set<() => void>();

/** Run fn whenever the mode or the theme changes. */
export function onPrefs(fn: () => void): void {
  listeners.add(fn);
}

function changed(): void {
  for (const fn of listeners) fn();
}

export function csvExcel(): boolean {
  return get(KEY_EXCEL) === '1';
}

export function setCsvExcel(on: boolean): void {
  set(KEY_EXCEL, on ? '1' : '0');
}

/** Unit of the concentrations typed last. */
export function concUnit(): string {
  return get(KEY_CONC) ?? 'µM';
}

export function setConcUnit(unit: string): void {
  set(KEY_CONC, unit);
}

/** Simple (the default) or advanced interface. */
export function uiMode(): UiMode {
  return get(KEY_MODE) === 'advanced' ? 'advanced' : 'simple';
}

export function setUiMode(mode: UiMode): void {
  if (mode === uiMode()) return;
  set(KEY_MODE, mode);
  changed();
}

export function isAdvanced(): boolean {
  return uiMode() === 'advanced';
}

export function themePref(): ThemePref {
  const v = get(KEY_THEME);
  return v === 'light' || v === 'dark' ? v : 'system';
}

export function setThemePref(theme: ThemePref): void {
  if (theme === themePref()) return;
  set(KEY_THEME, theme);
  changed();
}

export function guideDone(): boolean {
  return get(KEY_GUIDE) === '1';
}

export function setGuideDone(done: boolean): void {
  set(KEY_GUIDE, done ? '1' : '0');
}

/** File name of a measurement, as potctl names them: cv_20261211-120000 (csvio.default_name). */
export function fileBase(tech: string, d: Date): string {
  if (Number.isNaN(d.getTime())) return tech;
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${tech}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
