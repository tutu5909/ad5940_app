import { describe, expect, it } from 'vitest';
import { INTEREST_EMAIL } from '../src/config';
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
