/**
 * The measurements of this page: those run here and those opened from files.
 * Some of them are shown on the plot; all shown ones have the same kind of
 * plot (I–E, I–t, E–t or EIS), so they can share the axes (ROADMAP A4).
 * Each shown measurement gets a colour that it keeps while shown.
 */
import { TECHS, type PlotKind } from './tech/defs';
import type { Measurement } from './tech/measurement';

/** Colours of shown measurements: the app green first, then Okabe–Ito (colour-blind safe). */
export const PALETTE = ['#0b6e4f', '#d55e00', '#0072b2', '#cc79a7', '#e69f00', '#56b4e9', '#6a3d9a', '#000000'];

export function plotKind(m: Measurement): PlotKind {
  return TECHS[m.tech].plot;
}

export interface Shown {
  m: Measurement;
  color: string;
}

export class Library {
  readonly items: Measurement[] = [];
  private readonly colors = new Map<number, number>();

  constructor(private readonly changed: () => void = () => {}) {}

  /** Add a measurement; "alone" shows only it, "with" adds it to the plot when it fits. */
  add(m: Measurement, show: 'alone' | 'with' | 'hidden' = 'alone'): void {
    if (!this.items.includes(m)) this.items.push(m);
    if (show === 'alone') {
      this.colors.clear();
      this.setShown(m, true, false);
    } else if (show === 'with') this.setShown(m, true, false);
    this.changed();
  }

  remove(m: Measurement): void {
    const i = this.items.indexOf(m);
    if (i < 0 || m.running) return;
    this.items.splice(i, 1);
    this.colors.delete(m.id);
    this.changed();
  }

  /** Remove all finished measurements. */
  clear(): void {
    for (const m of [...this.items]) if (!m.running) this.remove(m);
  }

  isShown(m: Measurement): boolean {
    return this.colors.has(m.id);
  }

  /** Show or hide; showing one of another plot kind hides the others. */
  setShown(m: Measurement, on: boolean, notify = true): void {
    if (!on) this.colors.delete(m.id);
    else if (!this.colors.has(m.id)) {
      const kind = plotKind(m);
      for (const s of this.shown()) if (plotKind(s.m) !== kind) this.colors.delete(s.m.id);
      const used = new Set(this.colors.values());
      let c = 0;
      while (used.has(c) && c < PALETTE.length) c++;
      this.colors.set(m.id, c % PALETTE.length);
    }
    if (notify) this.changed();
  }

  colorOf(m: Measurement): string | null {
    const c = this.colors.get(m.id);
    return c === undefined ? null : PALETTE[c]!;
  }

  /** Shown measurements in list order, with their colours. */
  shown(): Shown[] {
    return this.items.filter((m) => this.colors.has(m.id)).map((m) => ({ m, color: PALETTE[this.colors.get(m.id)!]! }));
  }

  /** Points held in memory by all measurements (for a warning). */
  get totalPoints(): number {
    return this.items.reduce((a, m) => a + m.length, 0);
  }
}
