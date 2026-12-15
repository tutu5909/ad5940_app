/**
 * Settings of the published site (addresses and links).
 */

/**
 * Address for the "interested in the board" list. The form opens the
 * visitor's e-mail program with a message to this address (mailto:), so the
 * site stores nothing. Empty: the form is not shown.
 */
export const INTEREST_EMAIL = 'potentiostat@wavecross.eu'; // Q-A08, set by Miłosz 2026-12-15

/**
 * User guide on GitHub (the app repository is public, DECISIONS A-028):
 * Polish docs/GUIDE.md, English docs/GUIDE.en.md.
 */
export const GUIDE_BASE_URL = 'https://github.com/tutu5909/ad5940_app/blob/main/docs/';

/** Guide link for the page language. */
export function guideUrl(lang: string): string {
  return GUIDE_BASE_URL + (lang === 'pl' ? 'GUIDE.md' : 'GUIDE.en.md');
}
