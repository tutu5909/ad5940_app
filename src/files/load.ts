/** Opening measurement files (CSV of potctl or of the app, JSON of the app). */
import { Measurement } from '../tech/measurement';
import { parseCsv } from './csv';
import { parseJson } from './json';

/** Largest file the app reads (it is read whole into memory). */
export const MAX_FILE_BYTES = 512 * 1024 * 1024;

export function parseMeasurement(text: string, file: string): Measurement {
  const s = text.replace(/^﻿/, '').trimStart();
  return Measurement.restore(s.startsWith('{') ? parseJson(s, file) : parseCsv(text, file));
}
