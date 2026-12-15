import './style.css';
import { getLang, initLang, setLang, t } from './i18n';
import { LogModel } from './log';
import { PROTO_VERSION } from './proto/protocol';
import { DemoTransport } from './demo/transport';
import { requestPort, WebSerialTransport, webSerialSupported } from './serial/webserial';
import { Session } from './session';
import { devicePanel } from './ui/devicePanel';
import { bindText, h, onLang, tx } from './ui/dom';
import { logPanel } from './ui/logPanel';
import { dataPanel } from './ui/dataPanel';
import { plotPanel } from './ui/plotPanel';
import { aboutPanel } from './ui/aboutPanel';
import { guideUrl } from './config';
import { openLicenses } from './ui/licenses';
import { servicePanel } from './ui/servicePanel';
import { techPanel } from './ui/techPanel';

initLang();
const log = new LogModel();
const session = new Session(log);

function header(): HTMLElement {
  const connBtn = h('button', { class: 'btn btn-primary' });
  const demoBtn = tx('button', 'conn.demo', { class: 'btn', id: 'demo-btn' });
  const allPorts = h('input', { type: 'checkbox' });
  const state = h('span', { class: 'conn-state' });
  const devLabel = h('span', { class: 'dev-label' });
  const langBtn = h('button', { class: 'btn btn-ghost', onclick: () => setLang(getLang() === 'en' ? 'pl' : 'en') });
  bindText(langBtn, 'lang.switch');

  const render = (): void => {
    const s = session.state;
    connBtn.textContent = s === 'disconnected' ? t('conn.connect') : t('conn.disconnect');
    connBtn.disabled = s === 'connecting' || (s === 'disconnected' && !webSerialSupported());
    demoBtn.disabled = s !== 'disconnected';
    demoBtn.title = t('conn.demoHint');
    state.textContent = t(s === 'connected' ? 'conn.connected' : s === 'connecting' ? 'conn.connecting' : 'conn.disconnected');
    state.className = `conn-state conn-${s}`;
    devLabel.replaceChildren();
    const info = session.info;
    if (info && s === 'connected') {
      devLabel.append(`${String(info.board ?? '?')} · FW ${String(info.fw ?? '?')} · SN ${String(info.serial ?? '?')}`);
      if (info.sim === true) devLabel.append(' ', h('span', { class: 'badge badge-sim', title: t('dev.simHint') }, t('dev.sim')));
    }
  };

  connBtn.addEventListener('click', () => {
    if (session.state !== 'disconnected') {
      void session.disconnect();
      return;
    }
    void (async () => {
      let port: SerialPort;
      try {
        port = await requestPort(allPorts.checked);
      } catch {
        session.note(t('conn.cancelled'));
        return;
      }
      try {
        await session.connect(new WebSerialTransport(port));
      } catch {
        // Session.connect already wrote the reason to the log.
      }
    })();
  });

  demoBtn.addEventListener('click', () => {
    void connectDemo();
  });

  session.subscribe(render);
  onLang(render);
  return h(
    'header',
    { class: 'topbar' },
    tx('h1', 'app.title'),
    state,
    devLabel,
    h('span', { class: 'spacer' }),
    h('label', { class: 'check' }, allPorts, tx('span', 'conn.allPorts')),
    demoBtn,
    connBtn,
    langBtn,
  );
}

/** Connect the built-in demo device (src/demo): no hardware, any browser. */
async function connectDemo(): Promise<void> {
  if (session.state !== 'disconnected') return;
  try {
    await session.connect(new DemoTransport());
  } catch {
    // Session.connect already wrote the reason to the log.
  }
}

function footer(): HTMLElement {
  const version = h('span');
  const guide = h('a', { id: 'guide-link', target: '_blank', rel: 'noopener' }) as HTMLAnchorElement;
  const lic = h('a', { href: '#licenses', id: 'licenses-link' });
  lic.addEventListener('click', (e) => {
    e.preventDefault();
    openLicenses();
  });
  onLang(() => {
    version.textContent = t('footer.version', { version: __APP_VERSION__, git: __APP_GIT__, proto: PROTO_VERSION });
    lic.textContent = t('lic.title');
    guide.textContent = t('footer.guide');
    guide.href = guideUrl(getLang());
  });
  return h('footer', { class: 'footer' }, version, ' · ', guide, ' · ', lic);
}

function mount(): void {
  const root = document.getElementById('app');
  if (!root) return;
  const banner = h('div', { class: 'banner banner-error', hidden: webSerialSupported() });
  bindText(banner, 'app.unsupported');
  const demoBanner = h('div', { class: 'banner banner-demo', id: 'demo-banner', hidden: true });
  bindText(demoBanner, 'demo.banner');
  session.subscribe(() => {
    demoBanner.hidden = !(session.transport instanceof DemoTransport);
  });
  const tech = techPanel(session);
  root.append(
    header(),
    banner,
    demoBanner,
    h(
      'main',
      { class: 'layout' },
      h('div', { class: 'col col-side' }, tech.el, devicePanel(session), servicePanel(session), aboutPanel()),
      h(
        'div',
        { class: 'col col-main' },
        plotPanel(session, tech.currentTech),
        dataPanel(session),
        logPanel(log, (line) => {
          void session.withClient((c) => c.sendRaw(line)).catch(() => {});
        }),
      ),
    ),
    footer(),
  );
}

mount();
// ?demo in the address: start in demo mode (for showing the app without a device).
if (new URLSearchParams(window.location.search).has('demo')) void connectDemo();
if (window.location.hash === '#licenses') openLicenses();
// Closing the page closes the port: the firmware then aborts a running measurement (PROTOCOL.md, D-046).
window.addEventListener('pagehide', () => {
  void session.disconnect();
});
