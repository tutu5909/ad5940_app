/**
 * Calibration and service (ROADMAP A5):
 *  - RTIA calibration: cal_get table, cal_rtia (all ranges or one) after an
 *    explicit "cell disconnected from J2" confirmation, cal_clear, CSV report;
 *  - J3 expansion connector: 3V3_AUX on/off (only on a click, CLAUDE.md:
 *    never turn on 3V3_AUX without a command) and i2c_scan;
 *  - firmware: LED mode, reboot, reboot to BOOTSEL and how to load a .uf2.
 */
import type { Meta } from '../files/csv';
import { fmtSig } from '../format';
import { t, type TextKey } from '../i18n';
import { DeviceError } from '../proto/client';
import type { Msg } from '../proto/protocol';
import { fileBase } from '../prefs';
import { CAL_REASONS, calReportCsv, calRows, calState, hexAddr, type CalRow, type CalState } from '../service/calibration';
import { BOOTSEL_DRIVE, compareFirmware, fetchLatest, FIRMWARE_DIR, FIRMWARE_SIM_UF2, type FirmwareRelease } from '../service/firmware';
import { errText, type Session } from '../session';
import { confirmDialog } from './confirm';
import { clear, downloadText, h, onLang } from './dom';

/** RTIA range as text: 200 Ω, 10 kΩ, 512 kΩ. */
export function fmtRange(ohm: number): string {
  return ohm >= 1000 ? `${fmtSig(ohm / 1000, 4)} kΩ` : `${fmtSig(ohm, 4)} Ω`;
}

function fmtOhmCell(v: number | null): string {
  return v === null ? '–' : v.toFixed(v >= 10000 ? 0 : v >= 100 ? 1 : 3);
}

export function calStateText(s: CalState): string {
  if (s.source === 'flash') return t('cal.flash', { n: s.n_cal, total: s.n });
  const why = CAL_REASONS.includes(s.reason) ? t(`cal.reason.${s.reason}` as TextKey) : s.reason;
  return t('cal.none', { why });
}

export function servicePanel(session: Session): HTMLElement {
  // ---- calibration state ----
  let state: CalState | null = null;
  let stateAck: Msg | null = null;
  let rows: CalRow[] = [];
  let rowsFrom: 'cal_get' | 'cal_rtia' = 'cal_get';
  let calMsg = '';
  let calMsgClass = '';
  let progress = '';
  let i2c: number[] | null = null;
  let i2cMsg = '';

  const calStatus = h('p', { class: 'cal-state' });
  const calWarn = h('p', { class: 'warn-box', hidden: true });
  const calTable = h('div', { class: 'cal-table' });
  const calNote = h('p', { class: 'run-status' });
  const btnGet = h('button', { class: 'btn btn-small', id: 'cal-get' });
  const btnAll = h('button', { class: 'btn btn-small btn-primary', id: 'cal-all' });
  const rangeSel = h('select', { id: 'cal-range' }) as HTMLSelectElement;
  const btnOne = h('button', { class: 'btn btn-small', id: 'cal-one' });
  const btnClear = h('button', { class: 'btn btn-small btn-danger', id: 'cal-clear' });
  const btnReport = h('button', { class: 'btn btn-small btn-ghost', id: 'cal-report' });
  const btnStop = h('button', { class: 'btn btn-small btn-danger', id: 'cal-stop' });

  // ---- J3 ----
  const auxState = h('span', { class: 'aux-state' });
  const btnAuxOn = h('button', { class: 'btn btn-small', id: 'aux-on' });
  const btnAuxOff = h('button', { class: 'btn btn-small', id: 'aux-off' });
  const btnScan = h('button', { class: 'btn btn-small', id: 'i2c-scan' });
  const i2cOut = h('p', { class: 'i2c-out muted' });

  // ---- firmware ----
  const ledSel = h('select', { id: 'led-mode' }, ...['auto', 'off', 'on', 'blink'].map((m) => h('option', { value: m }, m))) as HTMLSelectElement;
  const btnLed = h('button', { class: 'btn btn-small', id: 'led-set' });
  const btnReboot = h('button', { class: 'btn btn-small', id: 'reboot' });
  const btnBootsel = h('button', { class: 'btn btn-small', id: 'reboot-bootsel' });
  const fwText = h('div', { class: 'fw-steps' });

  const sections = {
    cal: h('details', { class: 'svc', open: true }, h('summary'), h('div', { class: 'svc-body' }, calStatus, calWarn, h('div', { class: 'svc-row' }, btnGet, btnAll, btnStop), h('div', { class: 'svc-row' }, rangeSel, btnOne, h('span', { class: 'spacer' }), btnReport, btnClear), calNote, calTable)),
    j3: h('details', { class: 'svc' }, h('summary'), h('div', { class: 'svc-body' }, h('p', { class: 'muted svc-help' }), h('div', { class: 'svc-row' }, auxState, btnAuxOn, btnAuxOff, h('span', { class: 'spacer' }), btnScan), i2cOut)),
    fw: h('details', { class: 'svc' }, h('summary'), h('div', { class: 'svc-body' }, h('div', { class: 'svc-row' }, h('label', { for: 'led-mode', class: 'muted' }), ledSel, btnLed), h('div', { class: 'svc-row' }, btnReboot, btnBootsel), fwText)),
  };

  const setCalMsg = (text: string, cls = ''): void => {
    calMsg = text;
    calMsgClass = cls;
  };

  const auxOn = (): boolean | null => (typeof session.status?.aux === 'boolean' ? session.status.aux : null);

  const render = (): void => {
    const connected = session.state === 'connected';
    const busy = session.busy !== null;
    const calRunning = session.busy === 'cal_rtia' || session.busy === 'cal_get';
    calStatus.textContent = state ? calStateText(state) : t('cal.unknown');
    calStatus.className = `cal-state ${state?.source === 'flash' ? 'cal-ok' : state ? 'cal-nominal' : ''}`;
    calWarn.hidden = !session.calWarning;
    if (session.calWarning) calWarn.textContent = t('cal.recordUnused', { why: CAL_REASONS.includes(session.calWarning) ? t(`cal.reason.${session.calWarning}` as TextKey) : session.calWarning });
    calNote.textContent = progress || calMsg;
    calNote.className = `run-status ${progress ? 'run-idle' : calMsgClass}`;
    calNote.hidden = !progress && !calMsg;
    btnGet.disabled = !connected || busy;
    btnAll.disabled = !connected || busy;
    btnOne.disabled = !connected || busy || rangeSel.options.length === 0;
    rangeSel.disabled = rangeSel.options.length === 0;
    btnClear.disabled = !connected || busy;
    btnReport.disabled = rows.length === 0;
    btnStop.hidden = !calRunning;
    btnStop.disabled = !connected;

    const aux = auxOn();
    auxState.textContent = aux === null ? t('aux.unknown') : aux ? t('aux.isOn') : t('aux.isOff');
    auxState.className = `aux-state ${aux ? 'aux-on' : ''}`;
    btnAuxOn.disabled = !connected || busy || aux === true;
    btnAuxOff.disabled = !connected || busy || aux === false;
    btnScan.disabled = !connected || busy;
    i2cOut.textContent = i2cMsg || (i2c === null ? '' : i2c.length ? t('i2c.found', { n: i2c.length, list: i2c.map(hexAddr).join(', ') }) : t('i2c.none'));

    btnLed.disabled = !connected;
    btnReboot.disabled = !connected || busy;
    btnBootsel.disabled = !connected || busy;
  };

  const renderTable = (): void => {
    clear(calTable);
    if (!rows.length) return;
    const isRun = rowsFrom === 'cal_rtia';
    const head = h('tr', {}, h('th', {}, t('cal.range')), h('th', { class: 'num' }, t('cal.nom')), h('th', { class: 'num' }, t('cal.cal')), h('th', { class: 'num' }, isRun ? t('cal.ok') : t('cal.eff')), h('th', { class: 'num' }, t('cal.dev')));
    const body = h('tbody');
    for (const r of rows) {
      const bad = r.ok === false || (r.dev_pct !== null && Math.abs(r.dev_pct) > 20);
      const last = isRun ? (r.ok === null ? '' : r.ok ? '✓' : `✗ ${r.msg}`) : fmtOhmCell(r.eff_ohm);
      body.append(
        h(
          'tr',
          { class: bad ? 'cal-bad' : '' },
          h('td', { title: r.low_accuracy ? t('run.lowAcc') : '' }, fmtRange(r.rtia_ohm), r.low_accuracy ? ' ⚠' : ''),
          h('td', { class: 'num' }, fmtOhmCell(r.nom_ohm)),
          h('td', { class: 'num' }, fmtOhmCell(r.cal_ohm)),
          h('td', { class: 'num' }, last),
          h('td', { class: 'num' }, r.dev_pct === null ? '–' : `${r.dev_pct >= 0 ? '+' : ''}${r.dev_pct.toFixed(2)} %`),
        ),
      );
    }
    calTable.append(h('h3', {}, isRun ? t('cal.tableRun') : t('cal.tableGet')), h('table', { class: 'table' }, h('thead', {}, head), body));
  };

  const fillRanges = (): void => {
    const keep = rangeSel.value;
    clear(rangeSel);
    for (const r of rows) rangeSel.append(h('option', { value: String(r.rtia_ohm) }, fmtRange(r.rtia_ohm)));
    if (keep && [...rangeSel.options].some((o) => o.value === keep)) rangeSel.value = keep;
  };

  /** Run a long command with busy set and the panel updated. */
  const long = async (cmd: 'cal_get' | 'cal_rtia', params: Record<string, number | boolean>, onLine?: (m: Msg) => void, onAck?: (m: Msg) => void): Promise<{ ack: Msg | null; lines: Msg[]; done: Msg | null; outcome: string; message: string } | null> => {
    session.busy = cmd;
    session.changed();
    try {
      return await session.withClient((c) => c.runLong(cmd, params, { onLine, onAck }));
    } catch (e) {
      setCalMsg(e instanceof DeviceError && e.reply ? t('cal.refused', { msg: errText(e) }) : errText(e), 'run-bad');
      return null;
    } finally {
      session.busy = null;
      progress = '';
      session.changed();
    }
  };

  const readCal = async (): Promise<void> => {
    const res = await long('cal_get', {});
    if (!res || !res.ack) return;
    stateAck = res.ack;
    state = calState(res.ack);
    rows = calRows(res.lines);
    rowsFrom = 'cal_get';
    if (state.source === 'flash' && session.calWarning) session.calWarning = null;
    fillRanges();
    renderTable();
    render();
  };

  const calibrate = async (one: number | null): Promise<void> => {
    const ok = await confirmDialog({
      title: one === null ? t('cal.confirmAll') : t('cal.confirmOne', { range: fmtRange(one) }),
      body: [t('cal.confirmBody1'), t('cal.confirmBody2')],
      check: t('cal.confirmCheck'),
      ok: t('cal.start'),
    });
    if (!ok) return;
    setCalMsg('');
    const got: CalRow[] = [];
    let total = one === null ? Number(rows.length || 0) : 1;
    const params: Record<string, number | boolean> = { no_cell: true };
    if (one !== null) params.rtia_ohm = one;
    progress = t('cal.running', { k: 0, n: total || '?' });
    render();
    const res = await long('cal_rtia', params, (m) => {
      const r = calRows([m])[0];
      if (!r) return;
      got.push(r);
      progress = t('cal.running', { k: got.length, n: total || '?' });
      render();
    }, (ack) => {
      total = Number(ack.n ?? total);
      progress = t('cal.running', { k: got.length, n: total || '?' });
      render();
    });
    if (!res) return;
    total = Number(res.ack?.n ?? total);
    rows = got;
    rowsFrom = 'cal_rtia';
    renderTable();
    const d = res.done;
    if (res.outcome === 'ok' && d?.saved === true) {
      setCalMsg(t('cal.saved', { n: Number(d.n ?? got.length) }), 'run-ok');
      // Show what the measurements use now.
      const kept = rows;
      await readCal();
      rows = kept;
      rowsFrom = 'cal_rtia';
      fillRanges();
      renderTable();
    } else if (res.outcome === 'aborted') setCalMsg(t('cal.aborted'), 'run-warn');
    else setCalMsg(t('cal.notSaved', { msg: String(d?.msg ?? res.message ?? res.outcome) }), 'run-bad');
    render();
  };

  btnGet.addEventListener('click', () => void readCal());
  btnAll.addEventListener('click', () => void calibrate(null));
  btnOne.addEventListener('click', () => {
    const v = Number(rangeSel.value);
    if (Number.isFinite(v)) void calibrate(v);
  });
  btnStop.addEventListener('click', () => void session.withClient((c) => c.abort()).catch(() => {}));
  btnClear.addEventListener('click', () => {
    void (async () => {
      if (!(await confirmDialog({ title: t('cal.clearTitle'), body: [t('cal.clearBody')], ok: t('cal.clear'), danger: true }))) return;
      try {
        await session.withClient((c) => c.request('cal_clear'));
        setCalMsg(t('cal.cleared'), 'run-warn');
        session.calWarning = null;
        await readCal();
      } catch {
        /* in the log */
      }
      render();
    })();
  });
  btnReport.addEventListener('click', () => {
    const meta: Meta = [
      ['ad5940app_cal', 1],
      ['app', __APP_VERSION__],
      ['app_git', __APP_GIT__],
      ['command', rowsFrom],
      ['saved_at', new Date()],
      ...Object.entries(session.info ?? {})
        .filter(([k]) => !['type', 'id', 'cmd'].includes(k))
        .map(([k, v]) => [`info.${k}`, v] as [string, unknown]),
      ...Object.entries(stateAck ?? {})
        .filter(([k]) => !['type', 'id', 'cmd'].includes(k))
        .map(([k, v]) => [`cal_get.${k}`, v] as [string, unknown]),
    ];
    const serial = typeof session.info?.serial === 'string' ? `_${session.info.serial}` : '';
    downloadText(`${fileBase('rtia_cal', new Date())}${serial}.csv`, calReportCsv(meta, rows), 'text/csv');
  });

  const refreshStatus = async (): Promise<void> => {
    try {
      session.status = await session.withClient((c) => c.request('status'));
    } catch {
      /* in the log */
    }
    session.changed();
  };

  btnAuxOn.addEventListener('click', () => {
    void (async () => {
      if (!(await confirmDialog({ title: t('aux.onTitle'), body: [t('aux.onBody')], ok: t('aux.on') }))) return;
      try {
        await session.withClient((c) => c.request('aux_power', { on: true }));
      } catch {
        /* in the log */
      }
      await refreshStatus();
    })();
  });
  btnAuxOff.addEventListener('click', () => {
    void (async () => {
      try {
        await session.withClient((c) => c.request('aux_power', { on: false }));
        i2c = null;
      } catch {
        /* in the log */
      }
      await refreshStatus();
    })();
  });
  btnScan.addEventListener('click', () => {
    void (async () => {
      i2cMsg = '';
      try {
        const ack = await session.withClient((c) => c.request('i2c_scan'));
        i2c = Array.isArray(ack.addrs) ? ack.addrs.filter((a): a is number => typeof a === 'number') : [];
      } catch (e) {
        i2c = null;
        i2cMsg = e instanceof DeviceError && e.code === 'not_available' ? t('i2c.notAvailable') : errText(e);
      }
      render();
    })();
  });

  btnLed.addEventListener('click', () => void session.withClient((c) => c.request('led', { mode: ledSel.value })).catch(() => {}));
  const restart = (kind: 'reboot' | 'bootsel'): void => {
    void (async () => {
      const ok = await confirmDialog(
        kind === 'bootsel'
          ? { title: t('fw.bootselTitle'), body: [t('fw.bootselBody', { drive: BOOTSEL_DRIVE })], ok: t('fw.bootsel') }
          : { title: t('fw.rebootTitle'), body: [t('fw.rebootBody')], ok: t('fw.reboot') },
      );
      if (!ok) return;
      session.restarting = kind;
      try {
        await session.withClient((c) => c.request(kind === 'bootsel' ? 'reboot_bootsel' : 'reboot'));
      } catch {
        session.restarting = null;
      }
    })();
  };
  btnReboot.addEventListener('click', () => restart('reboot'));
  btnBootsel.addEventListener('click', () => restart('bootsel'));

  // The newest firmware published with this site (firmware/latest.json).
  let release: FirmwareRelease | null = null;
  let releaseErr = '';
  void fetchLatest()
    .then((r) => (release = r))
    .catch((e: unknown) => (releaseErr = e instanceof Error ? e.message : String(e)))
    .finally(() => renderFw());

  const renderFw = (): void => {
    clear(fwText);
    const file = release?.file ?? 'ad5941_pot-<version>.uf2';
    const latest = h('div', { class: 'fw-latest' });
    if (release) {
      const r = release;
      latest.append(
        h(
          'p',
          {},
          t('fw.latest', { fw: r.fw, git: r.git, kb: Math.round(r.size / 1024), date: r.published }),
          r.hwTested ? null : h('span', { class: 'badge badge-pre', id: 'fw-prerelease', title: t('fw.prereleaseHint') }, t('fw.prerelease')),
        ),
        h('p', {}, h('a', { href: FIRMWARE_DIR + r.file, download: r.file, id: 'fw-download', class: 'btn btn-small btn-primary' }, t('fw.downloadFile', { file: r.file }))),
        h('p', { class: 'muted fw-sha', title: r.sha256 }, `SHA-256: ${r.sha256}`),
      );
      if (!r.hwTested) latest.append(h('p', { class: 'fw-pre-note' }, t('fw.prereleaseHint')));
      const cmp = compareFirmware(session.info, r);
      if (cmp !== 'unknown') {
        const dev = `${String(session.info?.fw ?? '?')} (${String(session.info?.git ?? '?')})`;
        latest.append(h('p', { class: `fw-cmp fw-${cmp}` }, t(`fw.cmp.${cmp}` as TextKey, { dev })));
      }
      const lic = h('p', { class: 'muted fw-lic' });
      if (r.licenseAdi) lic.append(h('a', { href: FIRMWARE_DIR + r.licenseAdi, target: '_blank', rel: 'noopener', id: 'fw-license-adi' }, t('fw.licenseAdi')));
      if (r.licenses) lic.append(r.licenseAdi ? ' · ' : '', h('a', { href: FIRMWARE_DIR + r.licenses, target: '_blank', rel: 'noopener' }, t('fw.licenses')));
      if (lic.childNodes.length) latest.append(lic);
    } else latest.append(h('p', { class: 'muted' }, releaseErr ? t('fw.latestFail', { msg: releaseErr }) : t('fw.latestLoading')));
    fwText.append(
      latest,
      h('h3', {}, t('fw.howTitle')),
      h(
        'ol',
        { class: 'fw-list' },
        h('li', {}, t('fw.step1', { file })),
        h('li', {}, t('fw.step2')),
        h('li', {}, t('fw.step3', { drive: BOOTSEL_DRIVE, file })),
        h('li', {}, t('fw.step4')),
      ),
      h('p', { class: 'muted' }, t('fw.calKept')),
      h('p', { class: 'muted' }, t('fw.pico', { file: FIRMWARE_SIM_UF2 })),
    );
  };

  const title = h('h2');
  onLang(() => {
    title.textContent = t('svc.title');
    (sections.cal.firstChild as HTMLElement).textContent = t('cal.title');
    (sections.j3.firstChild as HTMLElement).textContent = t('aux.title');
    (sections.fw.firstChild as HTMLElement).textContent = t('fw.title');
    (sections.j3.querySelector('.svc-help') as HTMLElement).textContent = t('aux.help');
    (sections.fw.querySelector('label') as HTMLElement).textContent = t('fw.led');
    btnGet.textContent = t('cal.get');
    btnAll.textContent = t('cal.all');
    btnOne.textContent = t('cal.one');
    rangeSel.title = t('cal.rangeHelp');
    btnClear.textContent = t('cal.clear');
    btnReport.textContent = t('cal.report');
    btnStop.textContent = t('tech.stop');
    btnAuxOn.textContent = t('aux.on');
    btnAuxOff.textContent = t('aux.off');
    btnScan.textContent = t('i2c.scan');
    btnLed.textContent = t('fw.ledSet');
    btnReboot.textContent = t('fw.reboot');
    btnBootsel.textContent = t('fw.bootsel');
    if (state && calMsgClass === '') calMsg = '';
    renderTable();
    renderFw();
    render();
  });
  let fwInfo: unknown = null;
  session.subscribe(() => {
    if (session.info !== fwInfo) {
      fwInfo = session.info;
      renderFw();
    }
    if (session.state !== 'connected') {
      // A new connection may be another board: forget its calibration and bus.
      if (state || i2c) {
        state = null;
        stateAck = null;
        i2c = null;
        i2cMsg = '';
      }
    }
    render();
  });

  return h('section', { class: 'panel svc-panel' }, h('header', { class: 'panel-head' }, title), sections.cal, sections.j3, sections.fw);
}
