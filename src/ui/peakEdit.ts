/**
 * The peak whose bounds are being set by hand: the panel says which, the I–E
 * plot shows two handles for them and reports where they are dragged.
 */
import type { Measurement } from '../tech/measurement';

export interface PeakEdit {
  m: Measurement;
  /** Bounds in mV. */
  a_mV: number;
  b_mV: number;
  /** Limits: the potential range of the sweep. */
  min_mV: number;
  max_mV: number;
  /** One arrow key press. */
  step_mV: number;
  labels: [string, string];
  move(a_mV: number, b_mV: number): void;
}

let current: PeakEdit | null = null;
const listeners = new Set<() => void>();

export function peakEdit(): PeakEdit | null {
  return current;
}

export function setPeakEdit(e: PeakEdit | null): void {
  if (!e && !current) return;
  current = e;
  for (const fn of listeners) fn();
}

/** Run fn on every change; returns the function that stops it. */
export function onPeakEdit(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
