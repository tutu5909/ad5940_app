/** Small settings kept in localStorage. */
const KEY_EXCEL = 'ad5940app.csvExcel';

export function csvExcel(): boolean {
  try {
    return localStorage.getItem(KEY_EXCEL) === '1';
  } catch {
    return false;
  }
}

export function setCsvExcel(on: boolean): void {
  try {
    localStorage.setItem(KEY_EXCEL, on ? '1' : '0');
  } catch {
    /* storage disabled */
  }
}

/** File name of a measurement, as potctl names them: cv_20261211-120000 (csvio.default_name). */
export function fileBase(tech: string, d: Date): string {
  if (Number.isNaN(d.getTime())) return tech;
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${tech}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
