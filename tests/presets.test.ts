import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DICTS } from '../src/i18n';
import { findPreset, ownPresets, PRESETS, presetValues, removeOwnPreset, saveOwnPreset } from '../src/tech/presets';
import { validate } from '../src/tech/validate';

class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, v);
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
  clear(): void {
    this.m.clear();
  }
}

beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = new MemStorage();
});

describe('presets', () => {
  it('every built-in preset passes validation', () => {
    for (const p of PRESETS) {
      const values = presetValues(p);
      // EIS at OCP: the bias comes later; 0 stands for it, as in the form.
      const v = validate(p.tech, p.atOcp ? { ...values, E_dc_mV: '0' } : values);
      expect(v.errors, p.id).toEqual([]);
      expect(v.ok, p.id).toBe(true);
    }
  });

  it('have the values agreed in A8', () => {
    const r10k = validate('cv', presetValues(findPreset('test-r10k')!));
    expect(r10k.params).toMatchObject({ E_start_mV: 0, E_v1_mV: 500, E_v2_mV: -500, E_step_mV: 10, rate_mV_s: 100, I_max_nA: 100_000 });
    expect(r10k.nPoints).toBe(201);
    expect(findPreset('test-r10k')!.simCell).toBe('r10k');
    const randles = findPreset('test-randles')!;
    expect(randles).toMatchObject({ tech: 'eis', atOcp: false, simCell: 'randles' });
    expect(validate('eis', presetValues(randles)).nPoints).toBe(51);
    expect(validate('cv', presetValues(findPreset('ferri-cv')!)).params).toMatchObject({ E_v1_mV: 600, E_v2_mV: -200, rate_mV_s: 50, E_step_mV: 5, I_max_nA: 1_000_000 });
    expect(findPreset('eis-ocp')!.atOcp).toBe(true);
    expect(validate('ocp', presetValues(findPreset('ocp-60')!)).params).toEqual({ t_ms: 60_000, dt_ms: 100 });
  });

  it('have a name and a hint in both languages', () => {
    for (const p of PRESETS) {
      for (const d of [DICTS.en, DICTS.pl] as Record<string, string>[]) {
        expect(d[p.nameKey!], p.id).toBeTruthy();
        expect(d[p.hintKey!], p.id).toBeTruthy();
      }
    }
    // The ferri/ferro hint names the quasi-reference wire and the pencil lead (A8).
    expect(DICTS.pl['preset.ferri.hint']).toMatch(/chlorkowany drut srebrny/);
    expect(DICTS.pl['preset.ferri.hint']).toMatch(/rysik/);
  });

  it('own presets are saved, replaced by name and removed', () => {
    expect(ownPresets()).toEqual([]);
    const a = saveOwnPreset('  My CV ', 'cv', { E_start_mV: '100' });
    expect(a.label).toBe('My CV');
    saveOwnPreset('My CV', 'cv', { E_start_mV: '200' });
    expect(ownPresets()).toHaveLength(1);
    expect(ownPresets()[0]!.values.E_start_mV).toBe('200');
    const b = saveOwnPreset('EIS here', 'eis', {}, false);
    expect(findPreset(b.id)?.atOcp).toBe(false);
    removeOwnPreset(b.id);
    expect(ownPresets().map((p) => p.label)).toEqual(['My CV']);
  });

  it('gives unique ids to presets saved in the same millisecond', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    try {
      const a = saveOwnPreset('A', 'cv', {});
      const b = saveOwnPreset('B', 'cv', {});
      const c = saveOwnPreset('C', 'eis', {}, false);
      expect(new Set([a.id, b.id, c.id]).size).toBe(3);
      expect(findPreset(c.id)?.label).toBe('C');
      removeOwnPreset(b.id);
      expect(ownPresets().map((p) => p.label)).toEqual(['A', 'C']);
    } finally {
      now.mockRestore();
    }
  });

  it('ignores broken storage', () => {
    localStorage.setItem('ad5940app.presets', '{bad');
    expect(ownPresets()).toEqual([]);
    localStorage.setItem('ad5940app.presets', JSON.stringify([{ id: 'x', tech: 'zzz', values: {}, label: 'x' }, 5]));
    expect(ownPresets()).toEqual([]);
  });
});
