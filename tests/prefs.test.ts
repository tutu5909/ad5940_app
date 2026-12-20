import { beforeEach, describe, expect, it } from 'vitest';
import { guideDone, isAdvanced, onPrefs, setGuideDone, setThemePref, setUiMode, themePref, uiMode } from '../src/prefs';
import { displayColor, resolvedTheme } from '../src/ui/theme';

class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, v);
  }
}

beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = new MemStorage();
});

describe('interface settings', () => {
  it('simple interface, system theme and the guide by default', () => {
    expect(uiMode()).toBe('simple');
    expect(isAdvanced()).toBe(false);
    expect(themePref()).toBe('system');
    expect(guideDone()).toBe(false);
  });

  it('keeps the choices and tells the page', () => {
    let calls = 0;
    onPrefs(() => calls++);
    setUiMode('advanced');
    setThemePref('dark');
    setGuideDone(true);
    expect([uiMode(), themePref(), guideDone()]).toEqual(['advanced', 'dark', true]);
    expect(calls).toBe(2);
    // The same value again is no change.
    setUiMode('advanced');
    expect(calls).toBe(2);
    localStorage.setItem('ad5940app.mode', 'nonsense');
    expect(uiMode()).toBe('simple');
  });

  it('resolves the theme', () => {
    expect(resolvedTheme('system', true)).toBe('dark');
    expect(resolvedTheme('system', false)).toBe('light');
    expect(resolvedTheme('light', true)).toBe('light');
    expect(displayColor('#0b6e4f', true)).toBe('#3cb487');
    expect(displayColor('#0b6e4f', false)).toBe('#0b6e4f');
    expect(displayColor('#d55e00', true)).toBe('#d55e00');
  });
});
