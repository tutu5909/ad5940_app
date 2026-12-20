/**
 * Light and dark theme (DECISIONS A-031). The colours live in CSS variables
 * (style.css, :root and [data-theme='dark']); the plots and the PNG read them
 * from there, so one place defines both themes. "system" follows the
 * operating system (prefers-color-scheme) and its changes.
 */
import { onPrefs, themePref } from '../prefs';

const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
const listeners = new Set<() => void>();
let current: 'light' | 'dark' | null = null;

export function resolvedTheme(pref = themePref(), systemDark = media?.matches ?? false): 'light' | 'dark' {
  return pref === 'system' ? (systemDark ? 'dark' : 'light') : pref;
}

export function isDark(): boolean {
  return current === 'dark';
}

/** Run fn when the shown theme changes (not now). */
export function onTheme(fn: () => void): void {
  listeners.add(fn);
}

function apply(): void {
  const next = resolvedTheme();
  if (next === current) return;
  const first = current === null;
  current = next;
  document.documentElement.dataset.theme = next;
  if (!first) for (const fn of listeners) fn();
}

export function initTheme(): void {
  apply();
  onPrefs(apply);
  media?.addEventListener('change', apply);
}

/** A CSS variable of the page, e.g. cssVar('--plot-grid'). */
export function cssVar(name: string, fallback = ''): string {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export interface PlotColors {
  axis: string;
  grid: string;
  second: string;
  third: string;
  bg: string;
  ink: string;
  muted: string;
}

export function plotColors(): PlotColors {
  return {
    axis: cssVar('--plot-axis', '#4d5651'),
    grid: cssVar('--plot-grid', '#e6e9e5'),
    second: cssVar('--plot-second', '#b5651d'),
    third: cssVar('--plot-third', '#5a6fb3'),
    bg: cssVar('--surface', '#ffffff'),
    ink: cssVar('--ink', '#1d2320'),
    muted: cssVar('--muted', '#69726d'),
  };
}

/** Colours of the measurement palette (library.ts) that need another shade on a dark background. */
const DARK_SWAP: Record<string, string> = { '#0b6e4f': '#3cb487', '#000000': '#e6e9e5', '#0072b2': '#3fa3e0', '#6a3d9a': '#a98ad6' };

/** Colour of a measurement as drawn in the present theme. */
export function displayColor(c: string, dark = isDark()): string {
  return dark ? (DARK_SWAP[c.toLowerCase()] ?? c) : c;
}
