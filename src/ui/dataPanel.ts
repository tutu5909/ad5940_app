/**
 * Measurements panel (ROADMAP A4): the measurements of this page, run here or
 * opened from files. Each can be shown on the plot (several of one plot kind
 * together), renamed, given a note, saved as CSV or JSON and removed.
 */
import { FileFormatError, measurementCsv } from '../files/csv';
import { measurementJson } from '../files/json';
import { MAX_FILE_BYTES, parseMeasurement } from '../files/load';
import { t, type TextKey } from '../i18n';
import { csvExcel, fileBase, setCsvExcel } from '../prefs';
import type { Session } from '../session';
import type { Measurement } from '../tech/measurement';
import { clear, downloadText, h, onLang } from './dom';

/** Warn above this many points held by all measurements of the page. */
export const MEMORY_WARN_POINTS = 3_000_000;

function saveName(m: Measurement, ext: string): string {
  const base = m.source.kind === 'file' ? m.source.file.replace(/^.*[\\/]/, '').replace(/\.(csv|json|txt)$/i, '') : fileBase(m.tech, m.startedAt);
  return `${base}.${ext}`;
}

export function saveCsv(m: Measurement): void {
  const excel = csvExcel();
  downloadText(saveName(m, 'csv'), measurementCsv(m, { excel }), 'text/csv');
}

export function saveJson(m: Measurement): void {
  downloadText(saveName(m, 'json'), measurementJson(m), 'application/json');
}

/** Facts of one measurement for its row: technique, points, date, result, source. */
export function rowFacts(m: Measurement): string {
  const parts = [m.tech.toUpperCase(), t('data.points', { n: m.received })];
  if (m.keepEvery > 1) parts.push(t('data.thinned', { k: m.keepEvery }));
  if (!Number.isNaN(m.startedAt.getTime())) parts.push(m.startedAt.toLocaleString());
  parts.push(m.running ? t('data.running') : m.outcome ?? '?');
  if (m.source.kind === 'file') parts.push(t('data.fromFile', { file: m.source.file }));
  return parts.join(' · ');
}

export function fileError(e: unknown): string {
  if (e instanceof FileFormatError) return t(e.key as TextKey, e.vars);
  return e instanceof Error ? e.message : String(e);
}

export function dataPanel(session: Session): HTMLElement {
  const lib = session.library;
  const title = h('h2');
  const fileInput = h('input', { type: 'file', accept: '.csv,.json,.txt,text/csv,application/json', multiple: '', hidden: '', id: 'data-file' }) as HTMLInputElement;
  const btnOpen = h('button', { class: 'btn btn-small', id: 'data-open' });
  const fmtLabel = h('label', { for: 'data-fmt' });
  const fmt = h('select', { id: 'data-fmt' }, h('option', { value: 'std' }), h('option', { value: 'excel' })) as HTMLSelectElement;
  const btnClear = h('button', { class: 'btn btn-ghost btn-small' });
  const list = h('ul', { class: 'data-list' });
  const empty = h('p', { class: 'muted data-empty' });
  const memWarn = h('p', { class: 'warn-box', hidden: '' });
  const facts = new Map<number, HTMLElement>();
  let structure = '';

  fmt.value = csvExcel() ? 'excel' : 'std';
  fmt.addEventListener('change', () => setCsvExcel(fmt.value === 'excel'));
  btnOpen.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = '';
    void openFiles(files);
  });
  btnClear.addEventListener('click', () => {
    const n = lib.items.filter((m) => !m.running).length;
    if (n === 0 || !confirm(t('data.clearAsk', { n }))) return;
    lib.clear();
  });

  const openFiles = async (files: File[]): Promise<void> => {
    for (const f of files) {
      try {
        if (f.size > MAX_FILE_BYTES) throw new Error(t('data.tooBig', { mb: MAX_FILE_BYTES / 1024 / 1024 }));
        const m = parseMeasurement(await f.text(), f.name);
        // Joins the plot; one of another plot kind replaces what is shown (Library.setShown).
        lib.add(m, 'with');
        session.note(t('data.loaded', { file: f.name, tech: m.tech.toUpperCase(), n: m.length }));
      } catch (e) {
        session.note(t('data.loadFail', { file: f.name, msg: fileError(e) }), 'error');
      }
    }
  };

  // Drop files on the panel to open them.
  const panel = h('section', { class: 'panel data-panel' });
  panel.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      panel.classList.add('drop');
    }
  });
  panel.addEventListener('dragleave', () => panel.classList.remove('drop'));
  panel.addEventListener('drop', (e) => {
    panel.classList.remove('drop');
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    void openFiles([...e.dataTransfer.files]);
  });

  const row = (m: Measurement): HTMLElement => {
    const color = lib.colorOf(m);
    const show = h('input', { type: 'checkbox', class: 'data-show', title: t('data.show'), 'aria-label': t('data.show') }) as HTMLInputElement;
    show.checked = lib.isShown(m);
    show.addEventListener('change', () => lib.setShown(m, show.checked));
    const swatch = h('span', { class: 'swatch' });
    if (color) swatch.style.background = color;
    const name = h('input', { type: 'text', class: 'data-name', 'aria-label': t('data.name'), spellcheck: 'false' }) as HTMLInputElement;
    name.value = m.name;
    name.addEventListener('change', () => {
      m.name = name.value.trim() || m.name;
      name.value = m.name;
      session.changed();
    });
    const note = h('input', { type: 'text', class: 'data-note', placeholder: t('data.note'), 'aria-label': t('data.note') }) as HTMLInputElement;
    note.value = m.note;
    note.addEventListener('change', () => (m.note = note.value.trim()));
    const fact = h('span', { class: 'data-facts muted' }, rowFacts(m));
    facts.set(m.id, fact);
    const bCsv = h('button', { class: 'btn btn-small', title: t('data.saveCsv'), onclick: () => saveCsv(m) }, t('data.csv'));
    const bJson = h('button', { class: 'btn btn-small', title: t('data.saveJson'), onclick: () => saveJson(m) }, t('data.json'));
    const bDel = h('button', { class: 'btn btn-ghost btn-small', title: t('data.remove'), 'aria-label': t('data.remove'), onclick: () => lib.remove(m) }, '×');
    bDel.disabled = m.running;
    return h(
      'li',
      { class: `data-row${lib.isShown(m) ? ' shown' : ''}`, 'data-id': String(m.id) },
      h('label', { class: 'data-pick' }, show, swatch),
      h('div', { class: 'data-main' }, name, fact, note),
      h('div', { class: 'data-actions' }, bCsv, bJson, bDel),
    );
  };

  const sync = (force = false): void => {
    const key = lib.items.map((m) => `${m.id}:${lib.colorOf(m) ?? '-'}:${m.running}:${m.name}`).join('|');
    if (force || key !== structure) {
      structure = key;
      clear(list);
      facts.clear();
      // Newest first.
      for (const m of [...lib.items].reverse()) list.append(row(m));
    } else {
      for (const m of lib.items) {
        const el = facts.get(m.id);
        if (el && m.running) el.textContent = rowFacts(m);
      }
    }
    empty.hidden = lib.items.length > 0;
    btnClear.disabled = !lib.items.some((m) => !m.running);
    const total = lib.totalPoints;
    memWarn.hidden = total < MEMORY_WARN_POINTS;
    if (!memWarn.hidden) memWarn.textContent = t('data.memory', { n: total.toLocaleString() });
  };

  onLang(() => {
    title.textContent = t('data.title');
    btnOpen.textContent = t('data.open');
    btnOpen.title = t('data.openTitle');
    fmtLabel.textContent = t('data.format');
    fmt.title = t('data.fmtHelp');
    fmt.options[0]!.textContent = t('data.fmtStd');
    fmt.options[1]!.textContent = t('data.fmtExcel');
    btnClear.textContent = t('data.clear');
    empty.textContent = t('data.empty');
    sync(true);
  });
  session.subscribe(() => sync());
  session.onFrame(() => sync());

  panel.append(
    h('header', { class: 'panel-head' }, title, h('span', { class: 'spacer' }), btnOpen, fileInput),
    h('div', { class: 'data-body' }, h('div', { class: 'data-tools' }, fmtLabel, fmt, h('span', { class: 'spacer' }), btnClear), memWarn, empty, list),
  );
  return panel;
}
