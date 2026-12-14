/** Device panel: info, status, self-test and abort. */
import { t } from '../i18n';
import type { Msg } from '../proto/protocol';
import { payload } from '../proto/protocol';
import type { Session } from '../session';
import { clear, h, onLang, tx } from './dom';

function fmtValue(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function kvTable(title: string, msg: Msg): HTMLElement {
  const body = h('tbody');
  for (const [k, v] of Object.entries(payload(msg))) {
    body.append(h('tr', {}, h('th', { scope: 'row' }, k), h('td', {}, fmtValue(v))));
  }
  return h('div', { class: 'kv' }, h('h3', {}, title), h('table', { class: 'table' }, body));
}

function verdictClass(v: unknown): string {
  return `verdict verdict-${String(v ?? '').toLowerCase()}`;
}

function selftestTable(lines: Msg[], done: Msg | null): HTMLElement {
  const body = h('tbody');
  for (const st of lines) {
    if (st.type !== 'st') continue;
    const unit = st.unit ? ` ${String(st.unit)}` : '';
    const value = st.value === undefined ? '' : `${fmtValue(st.value)}${unit}`;
    const range = st.lo !== undefined && st.hi !== undefined ? `${fmtValue(st.lo)} … ${fmtValue(st.hi)}${unit}` : '';
    body.append(
      h('tr', {}, h('td', {}, String(st.name ?? '')), h('td', {}, h('span', { class: verdictClass(st.verdict) }, String(st.verdict ?? ''))), h('td', { class: 'num' }, value), h('td', { class: 'num' }, range), h('td', { class: 'note' }, st.note ? String(st.note) : '')),
    );
  }
  const head = h('thead', {}, h('tr', {}, tx('th', 'st.name'), tx('th', 'st.verdict'), tx('th', 'st.value'), tx('th', 'st.range'), tx('th', 'st.note')));
  const caption = done
    ? h('p', { class: 'st-summary' }, h('span', { class: verdictClass(done.overall) }, t('dev.selftestResult', { overall: String(done.overall ?? done.status ?? '?'), fail: String(done.fail ?? 0), warn: String(done.warn ?? 0) })))
    : h('p', { class: 'st-summary' }, t('dev.selftestRunning'));
  return h('div', { class: 'kv' }, h('h3', {}, t('dev.selftest')), caption, h('table', { class: 'table' }, head, body));
}

export function devicePanel(session: Session): HTMLElement {
  const content = h('div', { class: 'dev-content' });
  let stLines: Msg[] = [];
  let stDone: Msg | null = null;
  let stShown = false;

  const btnInfo = tx('button', 'dev.info', { class: 'btn' });
  const btnStatus = tx('button', 'dev.status', { class: 'btn' });
  const btnSelftest = tx('button', 'dev.selftest', { class: 'btn' });
  const btnAbort = tx('button', 'dev.abort', { class: 'btn btn-danger' });

  const render = (): void => {
    clear(content);
    if (!session.info && !session.status && !stShown) {
      content.append(h('p', { class: 'muted' }, t('dev.noData')));
    }
    if (session.info) content.append(kvTable(t('dev.info'), session.info));
    if (session.status) content.append(kvTable(t('dev.status'), session.status));
    if (stShown) content.append(selftestTable(stLines, stDone));
    const connected = session.state === 'connected';
    btnInfo.disabled = !connected;
    btnStatus.disabled = !connected;
    btnSelftest.disabled = !connected || session.busy !== null;
    btnAbort.disabled = !connected;
  };

  btnInfo.addEventListener('click', () => {
    void session.withClient(async (c) => {
      session.info = await c.request('info');
      session.changed();
    });
  });
  btnStatus.addEventListener('click', () => {
    void session.withClient(async (c) => {
      session.status = await c.request('status');
      session.changed();
    });
  });
  btnSelftest.addEventListener('click', () => {
    stLines = [];
    stDone = null;
    stShown = true;
    session.busy = 'selftest';
    session.changed();
    void session
      .withClient(async (c) => {
        const res = await c.runLong('selftest', {}, {
          onLine: (m) => {
            stLines.push(m);
            render();
          },
        });
        stDone = res.done;
        if (res.outcome !== 'ok') session.note(`selftest: ${res.outcome} ${res.message}`, 'warn');
      })
      .catch(() => {})
      .finally(() => {
        session.busy = null;
        session.changed();
      });
  });
  btnAbort.addEventListener('click', () => {
    void session.withClient((c) => c.abort()).catch(() => {});
  });

  session.subscribe(render);
  onLang(render);

  return h('section', { class: 'panel dev-panel' }, h('header', { class: 'panel-head' }, tx('h2', 'dev.title'), h('span', { class: 'spacer' }), btnInfo, btnStatus, btnSelftest, btnAbort), content);
}
