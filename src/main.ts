import './style.css';
import { friendlyConn, title as fTitle, todo as fTodo } from './friendly';
import { getLang, initLang, t } from './i18n';
import { LogModel } from './log';
import { PROTO_VERSION } from './proto/protocol';
import { DemoTransport } from './demo/transport';
import { guideDone, isAdvanced, onPrefs } from './prefs';
import { requestPort, WebSerialTransport, webSerialSupported } from './serial/webserial';
import { Session } from './session';
import { devicePanel, simCellSelect } from './ui/devicePanel';
import { h, onLang, tx } from './ui/dom';
import { logPanel } from './ui/logPanel';
import { dataPanel } from './ui/dataPanel';
import { plotPanel } from './ui/plotPanel';
import { analysisPanel } from './ui/analysisPanel';
import { peakPanel } from './ui/peakPanel';
import { aboutPanel } from './ui/aboutPanel';
import { guideUrl, productUrl } from './config';
import { guide } from './ui/guide';
import { waveIcon } from './ui/icons';
import { openLicenses } from './ui/licenses';
import { noticeArea } from './ui/notices';
import { servicePanel } from './ui/servicePanel';
import { settings } from './ui/settings';
import { techPanel } from './ui/techPanel';
import { initTheme } from './ui/theme';

initLang();
initTheme();
const log = new LogModel();
const session = new Session(log);

/** Connect the built-in demo device (src/demo): no hardware, any browser. */
async function connectDemo(): Promise<void> {
  if (session.state !== 'disconnected') return;
  try {
    await session.connect(new DemoTransport());
  } catch {
    // Session.connect already wrote the reason to the log.
  }
}

type Tab = 'data' | 'device' | 'service' | 'log';

function header(allPorts: () => boolean, settingsBtn: HTMLElement, settingsPop: HTMLElement): HTMLElement {
  const connBtn = h('button', { class: 'btn btn-primary', id: 'conn-btn' });
  const demoBtn = h('button', { class: 'btn', id: 'demo-btn' });
  const state = h('span', { class: 'conn-state' });
  const devLabel = h('span', { class: 'dev-label' });
  const pill = h('span', { class: 'pill conn-pill' }, h('span', { class: 'dot' }), state, devLabel);
  const demoLabel = h('b', {});
  const demoPill = h('span', { class: 'pill pill-demo', id: 'demo-pill', hidden: true }, demoLabel, h('span', { class: 'inp-sel pill-sel' }, simCellSelect(session)));

  const render = (): void => {
    const s = session.state;
    connBtn.textContent = s === 'disconnected' ? t('conn.connect') : t('conn.disconnect');
    connBtn.disabled = s === 'connecting' || (s === 'disconnected' && !webSerialSupported());
    demoBtn.hidden = s !== 'disconnected';
    demoBtn.textContent = t('conn.tryDemo');
    demoBtn.title = t('conn.demoHint');
    state.textContent = t(s === 'connected' ? 'conn.connected' : s === 'connecting' ? 'conn.connecting' : 'conn.disconnected');
    pill.className = `pill conn-pill conn-${s}`;
    const info = session.info;
    devLabel.textContent = '';
    if (info && s === 'connected') {
      const board = String(info.board ?? '?');
      devLabel.textContent = isAdvanced() ? `${board} · FW ${String(info.fw ?? '?')} · SN ${String(info.serial ?? '?')}` : board;
    }
    const demo = session.transport instanceof DemoTransport;
    demoPill.hidden = !(s === 'connected' && session.isSim);
    demoLabel.textContent = demo ? t('conn.demoPill') : t('dev.sim');
    demoPill.title = demo ? t('demo.banner') : t('dev.simHint');
  };

  connBtn.addEventListener('click', () => {
    if (session.state !== 'disconnected') {
      void session.disconnect();
      return;
    }
    void (async () => {
      let port: SerialPort;
      try {
        port = await requestPort(allPorts());
      } catch {
        session.note(t('conn.cancelled'));
        session.notify(friendlyConn('cancelled'), false);
        return;
      }
      try {
        await session.connect(new WebSerialTransport(port));
      } catch {
        // Session.connect already wrote the reason to the log and the notices.
      }
    })();
  });
  demoBtn.addEventListener('click', () => void connectDemo());

  session.subscribe(render);
  onLang(render);
  onPrefs(render);
  return h(
    'header',
    { class: 'topbar' },
    h('span', { class: 'brand' }, waveIcon('cv', 26), tx('h1', 'app.title')),
    pill,
    demoPill,
    h('span', { class: 'spacer' }),
    demoBtn,
    connBtn,
    settingsBtn,
    settingsPop,
  );
}

function footer(): HTMLElement {
  const version = h('span');
  const guideLink = h('a', { id: 'guide-link', target: '_blank', rel: 'noopener' }) as HTMLAnchorElement;
  const lic = h('a', { href: '#licenses', id: 'licenses-link' });
  const product = h('a', { id: 'product-link', target: '_blank', rel: 'noopener' }) as HTMLAnchorElement;
  lic.addEventListener('click', (e) => {
    e.preventDefault();
    openLicenses();
  });
  onLang(() => {
    version.textContent = t('footer.version', { version: __APP_VERSION__, git: __APP_GIT__, proto: PROTO_VERSION });
    lic.textContent = t('lic.title');
    guideLink.textContent = t('footer.guide');
    guideLink.href = guideUrl(getLang());
    product.textContent = t('footer.product');
    product.href = productUrl(getLang());
  });
  return h('footer', { class: 'footer' }, version, ' · ', product, ' · ', guideLink, ' · ', lic);
}

/** Right column: the measurements; in the advanced interface also the device, service and log tabs. */
function sidePanel(about: HTMLElement): { el: HTMLElement; show: (tab: Tab) => void } {
  const pages: Record<Tab, HTMLElement> = {
    data: h('div', { class: 'side-page', id: 'page-data' }, dataPanel(session), about),
    device: h('div', { class: 'side-page', id: 'page-device' }, devicePanel(session)),
    service: h('div', { class: 'side-page', id: 'page-service' }, servicePanel(session)),
    log: h(
      'div',
      { class: 'side-page side-page-fill', id: 'page-log' },
      logPanel(log, (line) => {
        void session.withClient((c) => c.sendRaw(line)).catch(() => {});
      }),
    ),
  };
  const keys: Record<Tab, 'tab.data' | 'tab.device' | 'tab.service' | 'tab.log'> = { data: 'tab.data', device: 'tab.device', service: 'tab.service', log: 'tab.log' };
  const tabs = h('nav', { class: 'side-tabs', role: 'tablist' });
  const buttons = (Object.keys(pages) as Tab[]).map((k) => {
    const b = tx('button', keys[k], { type: 'button', class: 'side-tab', id: `tab-${k}`, role: 'tab' });
    b.addEventListener('click', () => show(k));
    tabs.append(b);
    return b;
  });
  let current: Tab = 'data';
  const show = (tab: Tab): void => {
    current = isAdvanced() ? tab : 'data';
    tabs.hidden = !isAdvanced();
    (Object.keys(pages) as Tab[]).forEach((k, i) => {
      pages[k].hidden = k !== current;
      buttons[i]!.classList.toggle('on', k === current);
      buttons[i]!.setAttribute('aria-selected', k === current ? 'true' : 'false');
    });
  };
  onPrefs(() => show(current));
  show('data');
  return { el: h('section', { class: 'panel side-panel' }, tabs, h('div', { class: 'side-body' }, ...Object.values(pages))), show };
}

function mount(): void {
  const root = document.getElementById('app');
  if (!root) return;
  const tech = techPanel(session);
  const about = aboutPanel();
  const side = sidePanel(about);
  const help = guide({
    tryDemo: () => void connectDemo(),
    loadTest: () => tech.applyPreset('test-r10k'),
    connected: () => session.state !== 'disconnected',
  });
  const set = settings({
    openGuide: () => help.open(),
    openLicenses: () => openLicenses(),
    showAbout: () => {
      side.show('data');
      about.scrollIntoView({ behavior: 'smooth', block: 'start' });
      about.classList.add('flash');
      setTimeout(() => about.classList.remove('flash'), 1500);
    },
  });
  const banner = h('div', { class: 'banner banner-error', hidden: webSerialSupported() });
  const unsupported = friendlyConn('unsupported');
  onLang(() => banner.replaceChildren(h('b', {}, fTitle(unsupported)), ' ', fTodo(unsupported)));
  const syncMode = (): void => {
    root.classList.toggle('mode-advanced', isAdvanced());
    root.classList.toggle('mode-simple', !isAdvanced());
  };
  syncMode();
  onPrefs(syncMode);
  root.append(
    header(set.allPorts, set.button, set.pop),
    banner,
    h('main', { class: 'layout' }, h('div', { class: 'col col-left' }, tech.el), h('div', { class: 'col col-centre' }, plotPanel(session, tech.currentTech)), h('div', { class: 'col col-right' }, analysisPanel(session), peakPanel(session), side.el)),
    footer(),
    noticeArea(session),
    help.el,
  );
  if (!guideDone() && window.location.hash !== '#licenses') help.open();
}

mount();
// ?demo in the address: start in demo mode (for showing the app without a device).
if (new URLSearchParams(window.location.search).has('demo')) void connectDemo();
if (window.location.hash === '#licenses') openLicenses();
// Closing the page closes the port: the firmware then aborts a running measurement (PROTOCOL.md, D-046).
window.addEventListener('pagehide', () => {
  void session.disconnect();
});
