/** Tiny DOM helpers: no framework (DECISIONS A-003). */
import { onLangChange, t, type TextKey } from '../i18n';

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | null | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2), v);
    } else if (k === 'class') {
      el.className = String(v);
    } else if (v === true) {
      el.setAttribute(k, '');
    } else {
      el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el: Element, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
}

/** Element whose text follows the language. */
export function tx<K extends keyof HTMLElementTagNameMap>(tag: K, key: TextKey, attrs: Attrs = {}): HTMLElementTagNameMap[K] {
  const el = h(tag, attrs);
  bindText(el, key);
  return el;
}

const bound = new Map<Element, () => void>();
onLangChange(() => {
  for (const [el, fn] of bound) {
    if (!el.isConnected) bound.delete(el);
    else fn();
  }
});

/** Keep el's text (or an attribute) in the current language. */
export function bindText(el: Element, key: TextKey, attr?: string): void {
  const apply = (): void => {
    if (attr) el.setAttribute(attr, t(key));
    else el.textContent = t(key);
  };
  apply();
  bound.set(el, apply);
}

/** Run fn now and on every language change (for elements rebuilt by the caller). */
export function onLang(fn: () => void): void {
  fn();
  onLangChange(fn);
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function downloadText(filename: string, text: string | string[], mime = 'text/plain'): void {
  const blob = new Blob(Array.isArray(text) ? text : [text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Put text on the clipboard; false when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Without permission, or not over https: the old way.
    const area = h('textarea', { class: 'copy-area' });
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

/** Local time stamp for file names: 2026-12-14_10-05-33. */
export function fileStamp(d = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}
