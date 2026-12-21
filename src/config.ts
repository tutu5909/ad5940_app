/**
 * Settings of the published site (addresses and links).
 */

/**
 * Address for the "interested in the board" list. The form opens the
 * visitor's e-mail program with a message to this address (mailto:), so the
 * site stores nothing. Empty: the form is not shown.
 */
export const INTEREST_EMAIL = 'potentiostat@wavecross.eu'; // Q-A08, set by Miłosz 2026-12-15

/** Address of this app (GitHub Pages, custom domain set in the repo's Pages settings; public/CNAME records it). */
export const APP_URL = 'https://app.potentiostat.wavecross.eu';

/**
 * Product page of the board: a separate site, Polish at the root and English
 * under /en/ (its hreflang links say so).
 */
export const PRODUCT_URL = 'https://potentiostat.wavecross.eu/';

/** Product page link for the page language. */
export function productUrl(lang: string): string {
  return PRODUCT_URL + (lang === 'pl' ? '' : 'en/');
}

/**
 * User guide on GitHub (the app repository is public, DECISIONS A-028):
 * Polish docs/GUIDE.md, English docs/GUIDE.en.md.
 */
export const GUIDE_BASE_URL = 'https://github.com/tutu5909/ad5940_app/blob/main/docs/';

/** Guide link for the page language. */
export function guideUrl(lang: string): string {
  return GUIDE_BASE_URL + (lang === 'pl' ? 'GUIDE.md' : 'GUIDE.en.md');
}
