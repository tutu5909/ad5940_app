/**
 * "About the device" panel: what the board is, where it stands, and a
 * sign-up for news by e-mail (mailto:, DECISIONS A-026). The form appears
 * only when INTEREST_EMAIL (src/config.ts) is set.
 */
import { INTEREST_EMAIL, productUrl } from '../config';
import { getLang, t } from '../i18n';
import { h, onLang, tx } from './dom';

/** mailto: link with the subject and the visitor's note; null without an address. */
export function interestMailto(email: string, note: string, lang: string): string | null {
  const to = email.trim();
  // Plain addresses only: nothing that could add headers to the mailto: link.
  if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(to)) return null;
  const subject = lang === 'pl' ? 'Potencjostat AD5941: lista zainteresowanych' : 'AD5941 potentiostat: interest list';
  const lines = [
    lang === 'pl' ? 'Proszę o informację, gdy płytka będzie dostępna.' : 'Please let me know when the board is available.',
    '',
    note.trim(),
  ];
  const body = lines.join('\n').trim();
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function aboutPanel(email: string = INTEREST_EMAIL): HTMLElement {
  const text = tx('p', 'about.text');
  const status = tx('p', 'about.status', { class: 'muted' });
  const product = h('a', { id: 'about-product', target: '_blank', rel: 'noopener' }) as HTMLAnchorElement;
  const note = h('textarea', { id: 'interest-note', rows: 2, maxlength: 500 }) as HTMLTextAreaElement;
  const btn = h('button', { class: 'btn btn-primary', id: 'interest-send', type: 'submit' });
  const valid = interestMailto(email, '', 'en') !== null;
  // Plain address too, for visitors whose browser has no e-mail program set up.
  const direct = h(
    'p',
    { class: 'muted interest-direct' },
    tx('span', 'about.direct'),
    ' ',
    h('a', { href: valid ? `mailto:${email.trim()}` : '#', id: 'interest-address' }, email.trim()),
  );
  const form = h(
    'form',
    { class: 'interest', id: 'interest-form', hidden: !valid },
    tx('h3', 'about.listTitle'),
    tx('p', 'about.listText', { class: 'muted' }),
    h('label', { class: 'interest-note', for: 'interest-note' }, tx('span', 'about.note'), note),
    btn,
    direct,
  ) as HTMLFormElement;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const href = interestMailto(email, note.value, getLang());
    // A link click opens the e-mail program in every browser (and tests can catch it).
    if (!href) return;
    const a = h('a', { href, id: 'interest-mailto', hidden: true });
    form.append(a);
    a.click();
    a.remove();
  });
  onLang(() => {
    btn.textContent = t('about.send');
    note.placeholder = t('about.notePlaceholder');
    product.textContent = t('about.product');
    product.href = productUrl(getLang());
  });
  return h('section', { class: 'panel about-panel' }, h('header', { class: 'panel-head' }, tx('h2', 'about.title')), h('div', { class: 'about-body' }, text, h('p', {}, product), status, form));
}
