/**
 * First-run guide (ROADMAP A8): four short steps, from connecting the board
 * to the dummy cell test. It opens once by itself, can be skipped at any
 * step, and comes back from Settings → Show the guide.
 */
import { t, type TextKey } from '../i18n';
import { setGuideDone } from '../prefs';
import { h, onLang } from './dom';
import { de9Icon } from './icons';

export interface GuideHooks {
  /** Connect the demo device (step 1). */
  tryDemo: () => void;
  /** Load the 10 kΩ cell test into the form (step 3). */
  loadTest: () => void;
  connected: () => boolean;
}

const N = 4;

export function guide(hooks: GuideHooks): { el: HTMLDialogElement; open: () => void } {
  const dlg = h('dialog', { class: 'guide', id: 'guide' }) as HTMLDialogElement;
  let step = 1;
  const bars = h('div', { class: 'guide-steps' });
  const count = h('p', { class: 'guide-count' });
  const title = h('h2', { id: 'guide-title' });
  const body = h('div', { class: 'guide-body' });
  const skip = h('button', { type: 'button', class: 'link-btn link-quiet', id: 'guide-skip' });
  const back = h('button', { type: 'button', class: 'btn', id: 'guide-back' });
  const next = h('button', { type: 'button', class: 'btn btn-primary', id: 'guide-next' });
  dlg.setAttribute('aria-labelledby', 'guide-title');
  dlg.append(bars, count, title, body, h('div', { class: 'guide-foot' }, skip, h('span', { class: 'spacer' }), back, next));

  const close = (): void => {
    setGuideDone(true);
    if (dlg.open) dlg.close();
  };
  // Esc and the backdrop close it too; it counts as seen.
  dlg.addEventListener('close', () => setGuideDone(true));
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) close();
  });

  const p = (key: TextKey): HTMLElement => h('p', {}, t(key));
  const wire = (color: string, key: TextKey): HTMLElement => h('li', {}, h('span', { class: 'wire', style: `background:${color}` }), t(key));

  const render = (): void => {
    bars.replaceChildren(...Array.from({ length: N }, (_, i) => h('i', { class: i < step ? 'on' : '' })));
    count.textContent = t('guide.step', { n: step, N });
    title.textContent = t(`guide.s${step}.title` as TextKey);
    body.replaceChildren();
    if (step === 1) {
      body.append(p('guide.s1.text'));
      if (!hooks.connected()) {
        body.append(
          h(
            'button',
            {
              type: 'button',
              class: 'btn',
              id: 'guide-demo',
              onclick: () => {
                hooks.tryDemo();
                step = 2;
                render();
              },
            },
            t('conn.tryDemo'),
          ),
        );
      }
    } else if (step === 2) {
      body.append(
        p('guide.s2.text'),
        h('div', { class: 'pins' }, de9Icon(), h('ul', { class: 'pin-list' }, wire('#1a8a4a', 'guide.we'), wire('#f4f4f4', 'guide.re'), wire('#d33a2f', 'guide.ce'), wire('#222', 'guide.gnd'))),
        p('guide.s2.jp1'),
      );
    } else if (step === 3) {
      body.append(
        p('guide.s3.text'),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary',
            id: 'guide-test',
            onclick: () => {
              hooks.loadTest();
              close();
            },
          },
          t('guide.s3.run'),
        ),
      );
    } else {
      body.append(h('ul', { class: 'guide-list' }, ...(['guide.s4.left', 'guide.s4.centre', 'guide.s4.right', 'guide.s4.settings'] as TextKey[]).map((k) => h('li', {}, t(k)))));
    }
    skip.textContent = t('guide.skip');
    back.textContent = t('guide.back');
    back.hidden = step === 1;
    next.textContent = step === N ? t('guide.done') : t('guide.next');
  };

  skip.addEventListener('click', close);
  back.addEventListener('click', () => {
    step = Math.max(1, step - 1);
    render();
  });
  next.addEventListener('click', () => {
    if (step === N) return close();
    step++;
    render();
  });
  onLang(render);

  return {
    el: dlg,
    open: () => {
      step = 1;
      render();
      if (!dlg.open) dlg.showModal();
    },
  };
}
