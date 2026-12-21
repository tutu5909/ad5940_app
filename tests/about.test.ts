import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { APP_URL, INTEREST_EMAIL, guideUrl, productUrl } from '../src/config';
import { interestMailto } from '../src/ui/aboutPanel';

describe('interest list (mailto)', () => {
  it('builds a mailto link with subject and note', () => {
    const href = interestMailto('list@example.com', 'EIS & corrosion?', 'en')!;
    const u = new URL(href);
    expect(u.protocol).toBe('mailto:');
    expect(u.pathname).toBe('list@example.com');
    expect(u.searchParams.get('subject')).toBe('AD5941 potentiostat: interest list');
    expect(u.searchParams.get('body')).toContain('EIS & corrosion?');
    expect(new URL(interestMailto('list@example.com', '', 'pl')!).searchParams.get('subject')).toMatch(/zainteresowanych/);
  });

  it('no link without a valid address (the form is hidden)', () => {
    expect(interestMailto('', 'x', 'en')).toBeNull();
    expect(interestMailto('not an address', 'x', 'en')).toBeNull();
    expect(interestMailto('a@b.c?cc=x@y.z', '', 'en')).toBeNull();
    expect(interestMailto('a@b.com?bcc=x', '', 'en')).toBeNull();
  });

  it('the site address (Q-A08) gives a valid link', () => {
    expect(INTEREST_EMAIL).toBe('potentiostat@wavecross.eu');
    expect(interestMailto(INTEREST_EMAIL, '', 'en')).toMatch(/^mailto:potentiostat@wavecross\.eu\?subject=/);
  });
});

describe('user guide link', () => {
  it('follows the page language and points at an existing file', () => {
    expect(guideUrl('pl')).toBe('https://github.com/tutu5909/ad5940_app/blob/main/docs/GUIDE.md');
    expect(guideUrl('en')).toBe('https://github.com/tutu5909/ad5940_app/blob/main/docs/GUIDE.en.md');
    for (const lang of ['pl', 'en']) {
      expect(existsSync(guideUrl(lang).replace(/^.*\/blob\/main\//, ''))).toBe(true);
    }
  });
});

describe('site addresses', () => {
  it('the product page follows the page language', () => {
    expect(productUrl('pl')).toBe('https://potentiostat.wavecross.eu/');
    expect(productUrl('en')).toBe('https://potentiostat.wavecross.eu/en/');
  });

  it('public/CNAME records the app domain', () => {
    expect(readFileSync('public/CNAME', 'utf8').trim()).toBe(new URL(APP_URL).hostname);
  });
});
