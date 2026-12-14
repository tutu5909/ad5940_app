/**
 * English / Polish texts. English is the default (DECISIONS A-006); the choice
 * is stored in localStorage. Every key must exist in both dictionaries
 * (tests/i18n.test.ts).
 */
const en = {
  'app.title': 'AD5941 Potentiostat',
  'app.unsupported': 'This browser has no Web Serial API. Use Chrome or Edge (version 89 or newer) on a desktop computer, over https or localhost.',
  'lang.switch': 'Polski',
  'conn.connect': 'Connect',
  'conn.disconnect': 'Disconnect',
  'conn.allPorts': 'show all serial ports',
  'conn.disconnected': 'Not connected',
  'conn.connecting': 'Connecting…',
  'conn.connected': 'Connected',
  'conn.lost': 'Connection lost: {reason}',
  'conn.noAnswer': 'The port opened, but the device does not answer. Is it the potentiostat?',
  'conn.protoMismatch': 'Device speaks protocol {proto}, this app speaks {app}. Some functions may not work.',
  'conn.restarted': 'The device restarted.',
  'conn.cancelled': 'No port selected.',
  'dev.title': 'Device',
  'dev.info': 'Info',
  'dev.status': 'Status',
  'dev.selftest': 'Self-test',
  'dev.abort': 'Abort',
  'dev.sim': 'SIM',
  'dev.simHint': 'SIM firmware: a model of the dummy cell, no AD5941',
  'dev.noData': 'Connect a device and press Info or Status.',
  'dev.selftestRunning': 'Self-test running…',
  'dev.selftestResult': 'Self-test: {overall} (fail {fail}, warn {warn})',
  'dev.field': 'Field',
  'dev.value': 'Value',
  'st.name': 'Test',
  'st.verdict': 'Verdict',
  'st.value': 'Value',
  'st.range': 'PASS range',
  'st.note': 'Note',
  'log.title': 'Communication log',
  'log.clear': 'Clear',
  'log.save': 'Save',
  'log.showPt': 'show data points',
  'log.autoscroll': 'autoscroll',
  'log.hiddenPt': '{n} data points hidden',
  'log.placeholder': 'Command: info, status, or JSON {"type":"cmd","cmd":"led","mode":"blink"}',
  'log.send': 'Send',
  'err.generic': 'Error: {msg}',
  'footer.version': 'App {version} ({git}) · protocol v{proto}',
};

export type TextKey = keyof typeof en;
type Dict = Record<TextKey, string>;

const pl: Dict = {
  'app.title': 'Potencjostat AD5941',
  'app.unsupported': 'Ta przeglądarka nie ma Web Serial API. Użyj Chrome albo Edge (wersja 89 lub nowsza) na komputerze, przez https albo localhost.',
  'lang.switch': 'English',
  'conn.connect': 'Połącz',
  'conn.disconnect': 'Rozłącz',
  'conn.allPorts': 'pokaż wszystkie porty',
  'conn.disconnected': 'Brak połączenia',
  'conn.connecting': 'Łączenie…',
  'conn.connected': 'Połączono',
  'conn.lost': 'Połączenie przerwane: {reason}',
  'conn.noAnswer': 'Port jest otwarty, ale urządzenie nie odpowiada. Czy to na pewno potencjostat?',
  'conn.protoMismatch': 'Urządzenie mówi protokołem {proto}, aplikacja protokołem {app}. Część funkcji może nie działać.',
  'conn.restarted': 'Urządzenie zrestartowało się.',
  'conn.cancelled': 'Nie wybrano portu.',
  'dev.title': 'Urządzenie',
  'dev.info': 'Info',
  'dev.status': 'Stan',
  'dev.selftest': 'Self-test',
  'dev.abort': 'Przerwij',
  'dev.sim': 'SIM',
  'dev.simHint': 'Firmware SIM: model sztucznej celki, bez AD5941',
  'dev.noData': 'Połącz urządzenie i naciśnij Info albo Stan.',
  'dev.selftestRunning': 'Trwa self-test…',
  'dev.selftestResult': 'Self-test: {overall} (błędy {fail}, ostrzeżenia {warn})',
  'dev.field': 'Pole',
  'dev.value': 'Wartość',
  'st.name': 'Test',
  'st.verdict': 'Wynik',
  'st.value': 'Wartość',
  'st.range': 'Zakres PASS',
  'st.note': 'Uwagi',
  'log.title': 'Log komunikacji',
  'log.clear': 'Wyczyść',
  'log.save': 'Zapisz',
  'log.showPt': 'pokaż punkty pomiaru',
  'log.autoscroll': 'przewijaj',
  'log.hiddenPt': 'ukryte punkty pomiaru: {n}',
  'log.placeholder': 'Komenda: info, status albo JSON {"type":"cmd","cmd":"led","mode":"blink"}',
  'log.send': 'Wyślij',
  'err.generic': 'Błąd: {msg}',
  'footer.version': 'Aplikacja {version} ({git}) · protokół v{proto}',
};

export const DICTS = { en, pl } as const;
export type Lang = keyof typeof DICTS;

const STORAGE_KEY = 'ad5940app.lang';
let lang: Lang = 'en';
const langListeners = new Set<() => void>();

export function initLang(): void {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'pl') lang = saved;
  } catch {
    /* no storage (private mode): keep English */
  }
  document.documentElement.lang = lang;
}

export function getLang(): Lang {
  return lang;
}

export function setLang(next: Lang): void {
  lang = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* ignore */
  }
  document.documentElement.lang = next;
  for (const fn of langListeners) fn();
}

export function onLangChange(fn: () => void): void {
  langListeners.add(fn);
}

/** Text for key in the current language, with {name} placeholders filled in. */
export function t(key: TextKey, vars: Record<string, string | number> = {}): string {
  return format(DICTS[lang][key] ?? en[key], vars);
}

export function format(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}
