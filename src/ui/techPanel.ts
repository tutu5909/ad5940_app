/** Technique panel: choice of technique, parameter form with validation, start and stop, run status. */
import { canRecord, LiveRecorder, pickRecordFile } from '../files/record';
import { fmtCurrent, fmtDuration, fmtOhm } from '../format';
import { t, type TextKey } from '../i18n';
import type { Technique } from '../proto/protocol';
import { runMeasurement } from '../run';
import { csvExcel, fileBase } from '../prefs';
import { errText, type Session } from '../session';
import { initialValues, TECH_ORDER, TECHS, type FieldDef } from '../tech/defs';
import type { Measurement } from '../tech/measurement';
import { validate, type Validation } from '../tech/validate';
import { clear, h, onLang } from './dom';

const KEY_TECH = 'ad5940app.tech';
const KEY_FORM = 'ad5940app.form.';
const KEY_REC = 'ad5940app.record';

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or disabled */
  }
}

function loadValues(tech: Technique): Record<string, string> {
  const saved = load<Record<string, string>>(KEY_FORM + tech, {});
  const out = initialValues(tech);
  for (const k of Object.keys(out)) if (typeof saved[k] === 'string') out[k] = saved[k];
  return out;
}

/** Status line of a measurement, in the current language. */
export function runStatus(m: Measurement | null, nowMs = performance.now(), ackAtMs = 0): string {
  if (!m) return t('run.idle');
  const n = m.length;
  switch (m.state) {
    case 'starting':
      return t('run.starting');
    case 'running': {
      const T = Number(m.ack?.duration_ms);
      if (m.tech === 'eis' && n === 0) return t('run.rcal', { t: fmtDuration(T / 2) });
      return t('run.running', { n, N: m.planned ?? '?', t: fmtDuration(nowMs - ackAtMs), T: fmtDuration(T) });
    }
    case 'finished': {
      const took = m.finishedAt ? m.finishedAt.getTime() - m.startedAt.getTime() : NaN;
      switch (m.outcome) {
        case 'ok':
          return t('run.ok', { n, t: fmtDuration(took) });
        case 'aborted':
          return t('run.aborted', { n });
        case 'timeout':
          return t('run.timeout');
        case 'lost':
          return t('run.lost');
        case 'restarted':
          return t('run.restarted');
        case 'rejected':
          return t('run.rejected', { msg: m.message });
        default:
          return t('run.error', { msg: m.message || String(m.done?.msg ?? '') });
      }
    }
  }
}

export interface TechPanel {
  el: HTMLElement;
  currentTech: () => Technique;
}

export function techPanel(session: Session): TechPanel {
  let tech: Technique = load<Technique>(KEY_TECH, 'cv');
  if (!TECH_ORDER.includes(tech)) tech = 'cv';
  let values = loadValues(tech);
  let v: Validation = validate(tech, values);
  let ackAt = 0;
  let lastAck: unknown = null;

  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const techName = h('p', { class: 'tech-name' });
  const form = h('div', { class: 'form' });
  const plan = h('p', { class: 'plan' });
  const btnStart = h('button', { class: 'btn btn-primary' });
  const btnStop = h('button', { class: 'btn btn-danger' });
  const btnReset = h('button', { class: 'btn btn-ghost' });
  const status = h('p', { class: 'run-status', 'aria-live': 'polite' });
  const ackInfo = h('div', { class: 'run-info' });
  const recBox = h('input', { type: 'checkbox', id: 'rec-live' }) as HTMLInputElement;
  const recText = h('span');
  const recLabel = h('label', { class: 'check rec-live', for: 'rec-live' }, recBox, recText);
  recBox.checked = load<boolean>(KEY_REC, false);
  recBox.addEventListener('change', () => save(KEY_REC, recBox.checked));
  if (!canRecord()) recLabel.hidden = true;
  const errEls = new Map<string, HTMLElement>();
  const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>();

  const field = (f: FieldDef): HTMLElement => {
    const id = `f-${tech}-${f.key}`;
    let input: HTMLInputElement | HTMLSelectElement;
    if (f.kind === 'enum') {
      input = h('select', { id }, ...(f.options ?? []).map((o) => h('option', { value: o }, o)));
      input.value = values[f.key] || f.fwDefault || '';
    } else {
      input = h('input', { id, type: 'text', inputmode: f.kind === 'list' ? 'text' : 'decimal', spellcheck: 'false', autocomplete: 'off' });
      input.value = values[f.key] ?? '';
      const ph = f.kind === 'list' ? t('tech.listHint') : f.fwDefault ? t('tech.default', { v: f.fwDefault }) : '';
      if (ph) input.placeholder = ph;
    }
    input.addEventListener('input', () => {
      values[f.key] = input.value;
      save(KEY_FORM + tech, values);
      revalidate();
    });
    inputs.set(f.key, input);
    const err = h('span', { class: 'field-err' });
    errEls.set(f.key, err);
    const help = t(`fh.${f.key}` as TextKey);
    return h('div', { class: 'field' }, h('label', { for: id, title: help }, t(`f.${f.key}` as TextKey)), input, h('span', { class: 'unit' }, f.unit), err);
  };

  const renderForm = (): void => {
    clear(tabs);
    for (const id of TECH_ORDER) {
      tabs.append(
        h(
          'button',
          {
            class: `tab${id === tech ? ' tab-on' : ''}`,
            role: 'tab',
            'aria-selected': id === tech ? 'true' : 'false',
            title: t(`tech.${id}.name` as TextKey),
            onclick: () => {
              if (id === tech) return;
              tech = id;
              save(KEY_TECH, tech);
              values = loadValues(tech);
              renderForm();
              session.changed();
            },
          },
          t(`tech.${id}` as TextKey),
        ),
      );
    }
    techName.textContent = t(`tech.${tech}.name` as TextKey);
    clear(form);
    errEls.clear();
    inputs.clear();
    const def = TECHS[tech];
    for (const f of def.fields.filter((x) => !x.advanced)) form.append(field(f));
    const adv = def.fields.filter((x) => x.advanced);
    if (adv.length) {
      const details = h('details', { class: 'more' }, h('summary', {}, t('tech.more')));
      for (const f of adv) details.append(field(f));
      if (adv.some((f) => (values[f.key] ?? '') !== f.initial)) details.open = true;
      form.append(details);
    }
    revalidate();
  };

  const revalidate = (): void => {
    v = validate(tech, values);
    for (const [key, el] of errEls) {
      const e = v.errors.find((x) => x.param === key);
      el.textContent = e ? t(e.key as TextKey, e.vars ?? {}) : '';
      inputs.get(key)?.classList.toggle('invalid', !!e);
      inputs.get(key)?.setAttribute('aria-invalid', e ? 'true' : 'false');
    }
    if (!v.ok) plan.textContent = t('tech.invalid');
    else if (tech === 'eis') plan.textContent = t('tech.planEis', { n: v.nPoints ?? '?' });
    else plan.textContent = t('tech.plan', { n: v.nPoints ?? '?', d: fmtDuration(v.durationMs ?? NaN) });
    plan.classList.toggle('plan-bad', !v.ok);
    updateButtons();
  };

  const updateButtons = (): void => {
    const connected = session.state === 'connected';
    const running = session.measurement?.state === 'starting' || session.measurement?.state === 'running';
    btnStart.disabled = !connected || !v.ok || session.busy !== null;
    btnStop.disabled = !connected || !running;
    btnStart.title = !connected ? t('tech.needConn') : session.busy ? t('tech.busy', { cmd: session.busy }) : !v.ok ? t('tech.invalid') : '';
  };

  const renderRun = (): void => {
    const m = session.measurement;
    if (m?.ack && m.ack !== lastAck) {
      lastAck = m.ack;
      ackAt = performance.now();
    }
    status.textContent = runStatus(m, performance.now(), ackAt);
    status.className = `run-status run-${m?.state === 'finished' ? (m.outcome === 'ok' ? 'ok' : m.outcome === 'aborted' ? 'warn' : 'bad') : 'idle'}`;
    clear(ackInfo);
    const ack = m?.ack;
    if (!ack) return;
    if (ack.rtia_ohm !== undefined) {
      const parts = [`RTIA ${fmtOhm(Number(ack.rtia_ohm))}`, t('run.fs', { ifs: fmtCurrent(Number(ack.I_fs_nA)) })];
      // "cal" is only in the ack of the low power techniques (PROTOCOL.md, F6).
      if (typeof ack.cal === 'boolean') parts.push(t('run.cal', { cal: ack.cal ? t('run.calYes') : t('run.calNo') }));
      if (ack.rf_ohm !== undefined) parts.push(`RF ${fmtOhm(Number(ack.rf_ohm))}`);
      ackInfo.append(h('p', { class: 'muted' }, parts.join(' · ')));
    }
    // PROTOCOL.md: low_accuracy must be shown as a warning (D-079, HW-047).
    if (ack.low_accuracy === true) ackInfo.append(h('p', { class: 'warn-box' }, t('run.lowAcc')));
    if (typeof ack.warn === 'string') ackInfo.append(h('p', { class: 'warn-box' }, t('run.warn', { msg: ack.warn })));
    if (m.nOvl > 0) ackInfo.append(h('p', { class: 'warn-box' }, t('run.ovl', { n: m.nOvl })));
    if (m.keepEvery > 1) ackInfo.append(h('p', { class: 'warn-box' }, t('run.thinned', { k: m.keepEvery })));
  };

  btnStart.addEventListener('click', () => {
    v = validate(tech, values);
    if (!v.ok || session.busy || !session.client) return;
    const run = tech;
    const params = v.params;
    const start = (rec: LiveRecorder | null): void => {
      ackAt = performance.now();
      void runMeasurement(session, run, params, rec).catch(() => {});
    };
    if (!recBox.checked || recLabel.hidden) return start(null);
    // The file picker needs the click itself, so it comes before anything else.
    btnStart.disabled = true;
    const excel = csvExcel();
    pickRecordFile(`${fileBase(run, new Date())}.csv`)
      .then((f) => {
        updateButtons();
        if (!f || session.busy || !session.client) return;
        start(new LiveRecorder(f.out, f.name, { excel }, Date.now, (e) => session.note(t('rec.failed', { msg: e.message }), 'error')));
      })
      .catch((e: unknown) => {
        updateButtons();
        session.note(errText(e), 'error');
      });
  });
  btnStop.addEventListener('click', () => {
    void session.withClient((c) => c.abort()).catch(() => {});
  });
  btnReset.addEventListener('click', () => {
    values = initialValues(tech);
    save(KEY_FORM + tech, values);
    renderForm();
  });

  onLang(() => {
    btnStart.textContent = t('tech.start');
    btnStop.textContent = t('tech.stop');
    btnReset.textContent = t('tech.reset');
    recText.textContent = t('rec.label');
    recLabel.title = t('rec.help');
    renderForm();
    renderRun();
  });
  session.subscribe(() => {
    updateButtons();
    renderRun();
  });
  session.onFrame(renderRun);

  const panel = h(
    'section',
    { class: 'panel tech-panel' },
    h('header', { class: 'panel-head' }, h('h2', {}, ''), tabs),
    h('div', { class: 'tech-body' }, techName, form, plan, h('div', { class: 'tech-actions' }, btnStart, btnStop, h('span', { class: 'spacer' }), btnReset), recLabel, status, ackInfo),
  );
  const title = panel.querySelector('h2')!;
  onLang(() => (title.textContent = t('tech.title')));
  return { el: panel, currentTech: () => tech };
}
