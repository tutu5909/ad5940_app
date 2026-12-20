/**
 * Technique panel (ROADMAP A8): technique cards, ready settings (presets),
 * the parameter form with validation, Start and Stop pinned at the bottom,
 * the run status and its messages. The simple interface shows plain labels,
 * the current as a range list and durations in seconds; the advanced one
 * shows every parameter in protocol units and the technical details.
 * The form always stores protocol values (ms, nA) and validates them as
 * before (src/tech/validate.ts).
 */
import { canRecord, LiveRecorder, pickRecordFile } from '../files/record';
import { fmtCurrent, fmtDuration, fmtOhm } from '../format';
import { friendlyRun, friendlyWarns, title as fTitle, todo as fTodo, type Friendly } from '../friendly';
import { getLang, t, type TextKey } from '../i18n';
import type { Technique } from '../proto/protocol';
import { runEisAtOcp, runMeasurement, type Sequence } from '../run';
import { csvExcel, fileBase, isAdvanced, onPrefs } from '../prefs';
import { errText, type Session } from '../session';
import { initialValues, TECH_ORDER, TECHS, type FieldDef } from '../tech/defs';
import type { Measurement } from '../tech/measurement';
import { findPreset, ownPresets, PRESETS, presetValues, removeOwnPreset, saveOwnPreset, type Preset } from '../tech/presets';
import { CURRENT_RANGES_nA, inSeconds, msToS, rangeLabel, rangeOptions, rangeValue, resistanceOf, RESISTOR_MIN_R2, secondsVars, sToMs } from '../tech/simple';
import { validate, type Validation } from '../tech/validate';
import { clear, h, onLang } from './dom';
import { waveIcon } from './icons';

const KEY_TECH = 'ad5940app.tech';
const KEY_FORM = 'ad5940app.form.';
const KEY_REC = 'ad5940app.record';
/** EIS at OCP on or off (DECISIONS A-033); on when never set. */
const KEY_AT_OCP = 'ad5940app.eisAtOcp';
/** Simple-interface fields that go under "More options" besides the advanced ones. */
const SIMPLE_MORE: Partial<Record<Technique, readonly string[]>> = { cv: ['E_end_mV'] };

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

/** Numbers in the text with the decimal separator of the language. */
function localNum(s: string): string {
  return getLang() === 'pl' ? s.replace(/(\d)\.(\d)/g, '$1,$2') : s;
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

/** R of a finished CV or LSV whose I–E is a straight line (the dummy cell), else null. */
export function resistorReading(m: Measurement | null): number | null {
  if (!m || m.state !== 'finished' || m.outcome !== 'ok' || (m.tech !== 'cv' && m.tech !== 'lsv')) return null;
  const r = resistanceOf(m.cols.E_mV ?? [], m.cols.I_nA ?? []);
  return r && r.r2 >= RESISTOR_MIN_R2 ? r.R_ohm : null;
}

/** One message box: title, what to do, and (advanced) the technical details. */
export function noticeBox(f: Friendly, advanced: boolean): HTMLElement {
  const box = h('div', { class: `notice notice-${f.level}`, 'data-msg': f.id }, h('b', {}, fTitle(f)), h('span', { class: 'notice-todo' }, fTodo(f)));
  if (advanced && f.detail) box.append(h('code', { class: 'notice-detail' }, f.detail));
  return box;
}

export interface TechPanel {
  el: HTMLElement;
  currentTech: () => Technique;
  /** Fill the form from a preset (and pick its demo cell). */
  applyPreset: (id: string) => void;
}

export function techPanel(session: Session): TechPanel {
  const savedTech = load<Technique | null>(KEY_TECH, null);
  let tech: Technique = savedTech && TECH_ORDER.includes(savedTech) ? savedTech : 'cv';
  // First visit: the technique cards are open.
  let picking = !savedTech;
  let values = loadValues(tech);
  let atOcp = load<boolean>(KEY_AT_OCP, true);
  let v: Validation = validate(tech, values);
  let presetId = '';
  let ackAt = 0;
  let lastAck: unknown = null;
  let seqProblem: Friendly | null = null;
  let msgKey = '';

  const pickBox = h('div', { class: 'tech-pick' });
  const selBox = h('div', { class: 'tech-sel' });
  const presetSel = h('select', { id: 'preset' }) as HTMLSelectElement;
  const presetSave = h('button', { class: 'link-btn', id: 'preset-save', type: 'button' });
  const presetDel = h('button', { class: 'link-btn link-quiet', id: 'preset-del', type: 'button', hidden: true });
  const presetHint = h('p', { class: 'preset-hint', id: 'preset-hint', hidden: true });
  const presetLabel = h('label', { for: 'preset', class: 'sec-label' });
  const presetBox = h('div', { class: 'preset-box' }, h('div', { class: 'sec-head' }, presetLabel, h('span', { class: 'spacer' }), presetSave), h('span', { class: 'inp inp-sel' }, presetSel), presetHint, presetDel);
  const paramsLabel = h('div', { class: 'sec-head' });
  const form = h('div', { class: 'form' });
  const plan = h('p', { class: 'plan' });
  const btnStart = h('button', { class: 'btn btn-primary btn-big', id: 'tech-start' });
  const btnStop = h('button', { class: 'btn btn-stop btn-big', id: 'tech-stop' });
  const btnReset = h('button', { class: 'link-btn link-quiet', id: 'tech-reset', type: 'button' });
  const status = h('p', { class: 'run-status', 'aria-live': 'polite' });
  const seqLine = h('p', { class: 'seq-step', hidden: true });
  const msgs = h('div', { class: 'run-msgs' });
  const ackInfo = h('div', { class: 'run-info' });
  const recBox = h('input', { type: 'checkbox', id: 'rec-live' }) as HTMLInputElement;
  const recText = h('span');
  const recLabel = h('label', { class: 'check rec-live', for: 'rec-live' }, recBox, recText);
  recBox.checked = load<boolean>(KEY_REC, false);
  recBox.addEventListener('change', () => save(KEY_REC, recBox.checked));
  const errEls = new Map<string, HTMLElement>();
  const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>();

  const simple = (): boolean => !isAdvanced();
  const recAllowed = (): boolean => canRecord() && isAdvanced();
  /** Values as validated before the start: with EIS at OCP the bias is not known yet, 0 stands for it. */
  const checkValues = (): Record<string, string> => (tech === 'eis' && atOcp ? { ...values, E_dc_mV: '0' } : values);

  const chooseTech = (id: Technique): void => {
    picking = false;
    if (id !== tech) {
      tech = id;
      values = loadValues(tech);
      presetId = '';
    }
    save(KEY_TECH, tech);
    render();
    session.changed();
  };

  const techTitle = (id: Technique): string => `${t(`tech.${id}` as TextKey)} · ${t(`tech.${id}.name` as TextKey)}`;

  const card = (id: Technique): HTMLElement =>
    h(
      'button',
      { class: `tcard${id === tech && savedTech ? ' on' : ''}`, type: 'button', 'data-tech': id, onclick: () => chooseTech(id) },
      waveIcon(id),
      h('span', { class: 'tcard-text' }, h('span', { class: 'tcard-name' }, techTitle(id)), h('span', { class: 'tcard-desc' }, t(`tech.${id}.desc` as TextKey))),
    );

  const renderPick = (): void => {
    clear(pickBox);
    clear(selBox);
    pickBox.hidden = !picking;
    selBox.hidden = picking;
    if (picking) {
      pickBox.append(h('h3', { class: 'sec-label' }, t('tech.pick')), h('div', { class: 'tcards' }, ...TECH_ORDER.map(card)));
      return;
    }
    selBox.append(
      waveIcon(tech, 34),
      h('span', { class: 'tsel-text' }, h('span', { class: 'tsel-name' }, techTitle(tech)), h('span', { class: 'tsel-desc' }, t(`tech.${tech}.desc` as TextKey))),
      h(
        'button',
        {
          class: 'link-btn',
          id: 'tech-change',
          type: 'button',
          onclick: () => {
            picking = true;
            render();
          },
        },
        t('tech.change'),
      ),
    );
  };

  const presetName = (p: Preset): string => p.label ?? (p.nameKey ? t(p.nameKey) : p.id);

  const renderPresets = (): void => {
    clear(presetSel);
    presetSel.append(h('option', { value: '' }, t('preset.choose')));
    const builtIn = h('optgroup', { label: t('preset.builtIn') });
    for (const p of PRESETS) builtIn.append(h('option', { value: p.id }, presetName(p)));
    presetSel.append(builtIn);
    const own = ownPresets();
    if (own.length) {
      const g = h('optgroup', { label: t('preset.own') });
      for (const p of own) g.append(h('option', { value: p.id }, `${presetName(p)} (${p.tech.toUpperCase()})`));
      presetSel.append(g);
    }
    const p = findPreset(presetId);
    presetSel.value = p ? presetId : '';
    presetHint.hidden = !p;
    presetHint.textContent = p ? (p.hintKey ? t(p.hintKey) : techTitle(p.tech)) : '';
    presetDel.hidden = !p?.label;
  };

  const applyPreset = (id: string): void => {
    const p = findPreset(id);
    if (!p) return;
    tech = p.tech;
    picking = false;
    values = presetValues(p);
    if (p.atOcp !== undefined) {
      atOcp = p.atOcp;
      save(KEY_AT_OCP, atOcp);
    }
    presetId = p.id;
    save(KEY_TECH, tech);
    save(KEY_FORM + tech, values);
    render();
    session.changed();
    // The demo and the SIM firmware: the dummy cell this preset is for.
    if (p.simCell && session.state === 'connected' && session.isSim && session.simCell !== p.simCell && !session.busy) void session.selectSimCell(p.simCell).catch(() => {});
  };

  presetSel.addEventListener('change', () => {
    if (presetSel.value) applyPreset(presetSel.value);
    else {
      presetId = '';
      renderPresets();
    }
  });
  presetSave.addEventListener('click', () => {
    const name = prompt(t('preset.savePrompt'), '');
    if (!name?.trim()) return;
    const p = saveOwnPreset(name, tech, values, tech === 'eis' ? atOcp : undefined);
    presetId = p.id;
    renderPresets();
    session.note(t('preset.saved', { name: p.label ?? '' }));
  });
  presetDel.addEventListener('click', () => {
    const p = findPreset(presetId);
    if (!p?.label || !confirm(t('preset.removeAsk', { name: p.label }))) return;
    removeOwnPreset(p.id);
    presetId = '';
    renderPresets();
  });

  /** A value was edited: it is no longer the preset. */
  const edited = (): void => {
    if (!presetId) return;
    presetId = '';
    renderPresets();
  };

  const field = (f: FieldDef): HTMLElement => {
    const id = `f-${tech}-${f.key}`;
    const secs = simple() && inSeconds(tech, f.key);
    let input: HTMLInputElement | HTMLSelectElement;
    let unit = secs ? 's' : f.unit;
    let label = t(`f.${f.key}` as TextKey);
    let help = t(`fh.${f.key}` as TextKey);
    if (f.key === 'I_max_nA' && simple()) {
      // The current as a range list (DECISIONS A-032).
      const comma = getLang() === 'pl';
      const now = rangeValue(values[f.key] ?? '');
      const std = CURRENT_RANGES_nA as readonly number[];
      input = h('select', { id }, ...rangeOptions(values[f.key] ?? '').map((nA) => h('option', { value: String(nA) }, std.includes(nA) ? rangeLabel(nA, comma) : t('f.rangeOwn', { r: rangeLabel(nA, comma) }))));
      if (now !== null) input.value = String(now);
      unit = '';
      label = t('f.range');
      help = t('fh.range');
    } else if (f.kind === 'enum') {
      input = h('select', { id }, ...(f.options ?? []).map((o) => h('option', { value: o }, o)));
      input.value = values[f.key] || f.fwDefault || '';
    } else {
      input = h('input', { id, type: 'text', inputmode: f.kind === 'list' ? 'text' : 'decimal', spellcheck: 'false', autocomplete: 'off' });
      input.value = secs ? msToS(values[f.key] ?? '') : (values[f.key] ?? '');
      let fw = f.fwDefault;
      if (fw && secs && /^\d/.test(fw)) fw = msToS(fw);
      if (fw === 'E_start_mV') fw = t('f.E_start_mV');
      const ph = f.kind === 'list' ? t('tech.listHint') : fw ? t('tech.default', { v: fw }) : '';
      if (ph) input.placeholder = ph;
    }
    const el = input;
    el.addEventListener(el instanceof HTMLSelectElement ? 'change' : 'input', () => {
      values[f.key] = secs ? sToMs(el.value) : el.value;
      save(KEY_FORM + tech, values);
      edited();
      revalidate();
    });
    inputs.set(f.key, el);
    const err = h('span', { class: 'field-err', id: `${id}-err` });
    errEls.set(f.key, err);
    if (isAdvanced()) help = `${help}\n(${f.key})`;
    const box = h('span', { class: `inp${el instanceof HTMLSelectElement ? ' inp-sel' : ''}` }, el, unit ? h('span', { class: 'unit' }, unit) : null);
    return h('div', { class: 'field', 'data-key': f.key }, h('label', { for: id, title: help }, label), box, err);
  };

  /** EIS at OCP: the DC potential comes from the OCP run. */
  const syncOcp = (): void => {
    const e = inputs.get('E_dc_mV') as HTMLInputElement | undefined;
    if (!e) return;
    e.disabled = atOcp;
    e.value = atOcp ? '' : (values.E_dc_mV ?? '');
    e.placeholder = atOcp ? t('f.fromOcp') : t('tech.default', { v: '0' });
  };

  const ocpField = (): HTMLElement => {
    const box = h('input', { type: 'checkbox', id: 'f-eis-at_ocp' }) as HTMLInputElement;
    box.checked = atOcp;
    box.addEventListener('change', () => {
      atOcp = box.checked;
      save(KEY_AT_OCP, atOcp);
      edited();
      syncOcp();
      revalidate();
    });
    return h('div', { class: 'field field-check' }, h('label', { class: 'check-row', for: 'f-eis-at_ocp', title: t('fh.at_ocp') }, box, h('span', {}, h('b', {}, t('f.at_ocp')), h('span', { class: 'muted check-help' }, t('fh.at_ocp')))));
  };

  const renderForm = (): void => {
    clear(form);
    errEls.clear();
    inputs.clear();
    const def = TECHS[tech];
    const extraMore = simple() ? (SIMPLE_MORE[tech] ?? []) : [];
    const isMore = (f: FieldDef): boolean => (f.advanced === true && !(simple() && f.key === 'I_max_nA')) || extraMore.includes(f.key);
    if (tech === 'eis') form.append(ocpField());
    for (const f of def.fields.filter((x) => !isMore(x))) form.append(field(f));
    const more = def.fields.filter(isMore);
    if (more.length) {
      const details = h('details', { class: 'more' }, h('summary', {}, t('tech.more')));
      for (const f of more) details.append(field(f));
      if (isAdvanced() || more.some((f) => (values[f.key] ?? '') !== f.initial)) details.open = true;
      form.append(details);
    }
    syncOcp();
    revalidate();
  };

  const running = (): boolean => session.sequence !== null || session.measurement?.state === 'starting' || session.measurement?.state === 'running';

  const updateButtons = (): void => {
    const connected = session.state === 'connected';
    btnStart.disabled = picking || !connected || !v.ok || session.busy !== null || session.sequence !== null;
    btnStop.disabled = !connected || !running();
    btnStart.title = !connected ? t('tech.needConn') : session.busy ? t('tech.busy', { cmd: session.busy }) : !v.ok ? t('tech.invalid') : '';
  };

  function revalidate(): void {
    v = validate(tech, checkValues());
    for (const [key, el] of errEls) {
      const e = v.errors.find((x) => x.param === key);
      const vars = e && simple() && inSeconds(tech, key) ? secondsVars(e.vars) : (e?.vars ?? {});
      el.textContent = e ? t(e.key as TextKey, vars) : '';
      const input = inputs.get(key);
      input?.closest('.inp')?.classList.toggle('invalid', !!e);
      input?.setAttribute('aria-invalid', e ? 'true' : 'false');
    }
    if (!v.ok) plan.textContent = t('tech.invalid');
    else if (tech === 'eis') plan.textContent = atOcp ? t('tech.planOcp', { n: v.nPoints ?? '?' }) : t('tech.planEis', { n: v.nPoints ?? '?' });
    else plan.textContent = t('tech.plan', { n: v.nPoints ?? '?', d: fmtDuration(v.durationMs ?? NaN) });
    plan.classList.toggle('plan-bad', !v.ok);
    updateButtons();
  }

  const renderRun = (): void => {
    const m = session.measurement;
    if (m?.ack && m.ack !== lastAck) {
      lastAck = m.ack;
      ackAt = performance.now();
    }
    const adv = isAdvanced();
    const outcome = m ? friendlyRun(m) : null;
    // Simple interface: a bad end is said in plain words; the box under it says what to do.
    status.textContent = !adv && outcome && outcome.level === 'error' ? fTitle(outcome) : runStatus(m, performance.now(), ackAt);
    status.className = `run-status run-${m?.state === 'finished' ? (m.outcome === 'ok' ? 'ok' : m.outcome === 'aborted' ? 'warn' : 'bad') : m ? 'busy' : 'idle'}`;
    const seq = session.sequence;
    seqLine.hidden = !seq;
    if (seq && m) seqLine.textContent = m.tech === 'ocp' ? t('run.seqOcp') : t('run.seqEis', { E: String(m.params.E_dc_mV ?? '?') });

    const list: Friendly[] = [];
    if (seqProblem && !seq) list.push(seqProblem);
    if (outcome) list.push(outcome);
    if (m) list.push(...friendlyWarns(m));
    const R = resistorReading(m);
    const key = `${getLang()}|${adv}|${list.map((f) => `${f.id}:${JSON.stringify(f.vars)}`).join(',')}|${R ?? ''}`;
    if (key !== msgKey) {
      msgKey = key;
      clear(msgs);
      for (const f of list) msgs.append(noticeBox(f, adv));
      if (R !== null) msgs.append(h('div', { class: 'notice notice-ok', id: 'run-resistor' }, h('b', {}, t('run.resistor', { R: localNum(fmtOhm(R, 4)) })), h('span', { class: 'notice-todo' }, t('run.resistorHint'))));
    }

    clear(ackInfo);
    ackInfo.hidden = !adv;
    const ack = m?.ack;
    if (!ack || !adv || ack.rtia_ohm === undefined) return;
    const parts = [`RTIA ${fmtOhm(Number(ack.rtia_ohm))}`, t('run.fs', { ifs: fmtCurrent(Number(ack.I_fs_nA)) })];
    // "cal" is only in the ack of the low power techniques (PROTOCOL.md, F6).
    if (typeof ack.cal === 'boolean') parts.push(t('run.cal', { cal: ack.cal ? t('run.calYes') : t('run.calNo') }));
    if (ack.rf_ohm !== undefined) parts.push(`RF ${fmtOhm(Number(ack.rf_ohm))}`);
    ackInfo.append(h('p', { class: 'muted' }, parts.join(' · ')));
  };

  const start = (rec: LiveRecorder | null): void => {
    ackAt = performance.now();
    seqProblem = null;
    if (tech === 'eis' && atOcp) {
      const seq: Sequence = { cancelled: false };
      void runEisAtOcp(session, { ...values }, seq, rec)
        .then((res) => {
          if (!res.problem) return;
          seqProblem = res.problem;
          session.notify(res.problem);
          msgKey = '';
          renderRun();
        })
        .catch(() => {});
      return;
    }
    void runMeasurement(session, tech, v.params, rec).catch(() => {});
  };

  btnStart.addEventListener('click', () => {
    v = validate(tech, checkValues());
    if (!v.ok || session.busy || session.sequence || !session.client) return;
    if (!recBox.checked || !recAllowed()) return start(null);
    // The file picker needs the click itself, so it comes before anything else.
    btnStart.disabled = true;
    const excel = csvExcel();
    pickRecordFile(`${fileBase(tech, new Date())}.csv`)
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
    if (session.sequence) session.sequence.cancelled = true;
    void session.withClient((c) => c.abort()).catch(() => {});
  });
  btnReset.addEventListener('click', () => {
    values = initialValues(tech);
    presetId = '';
    save(KEY_FORM + tech, values);
    render();
  });

  function render(): void {
    renderPick();
    paramsLabel.hidden = picking;
    form.hidden = picking;
    plan.hidden = picking;
    recLabel.hidden = !recAllowed();
    renderPresets();
    if (!picking) renderForm();
    else revalidate();
    msgKey = '';
    renderRun();
  }

  onLang(() => {
    btnStart.textContent = t('tech.start');
    btnStop.textContent = t('tech.stop');
    btnReset.textContent = t('tech.reset');
    recText.textContent = t('rec.label');
    recLabel.title = t('rec.help');
    presetLabel.textContent = t('preset.label');
    presetSave.textContent = t('preset.save');
    presetDel.textContent = t('preset.remove');
    paramsLabel.replaceChildren(h('h3', { class: 'sec-label' }, t('tech.params')), h('span', { class: 'spacer' }), btnReset);
    render();
  });
  onPrefs(render);
  session.subscribe(() => {
    updateButtons();
    renderRun();
  });
  session.onFrame(renderRun);

  const panel = h(
    'section',
    { class: 'panel tech-panel' },
    h('div', { class: 'tech-scroll' }, pickBox, selBox, presetBox, paramsLabel, form, plan),
    h('div', { class: 'tech-foot' }, seqLine, status, msgs, ackInfo, h('div', { class: 'tech-actions' }, btnStart, btnStop), recLabel),
  );
  return { el: panel, currentTech: () => tech, applyPreset };
}
