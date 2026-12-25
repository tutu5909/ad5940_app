/**
 * Peaks on the I–E plot: baseline, height and number of each peak, drawn on
 * the canvas so that the PNG has them too; and the two handles for setting
 * bounds by hand, which are DOM elements over it.
 */
import type uPlot from 'uplot';
import { peaksOf } from '../analysis/result';
import type { Shown } from '../library';
import { h } from './dom';
import { onPeakEdit, peakEdit } from './peakEdit';

export interface PeakLayerOptions {
  items: () => Shown[];
  /** Divisor of the current axis (nA per unit). */
  div: () => number;
  color: (it: Shown, single: boolean) => string;
  ink: () => string;
  bg: () => string;
}

export function peakLayer(o: PeakLayerOptions): { plugin: uPlot.Plugin; destroy: () => void } {
  let plot: uPlot | null = null;
  const handles = ([0, 1] as const).map((k) => {
    const el = h('div', { class: 'pk-handle', role: 'slider', tabindex: 0, 'data-handle': k ? 'b' : 'a', hidden: true }, h('span', {}));
    let drag = false;
    const put = (x_mV: number): void => {
      const e = peakEdit();
      if (!e || !Number.isFinite(x_mV)) return;
      const x = Math.max(e.min_mV, Math.min(e.max_mV, x_mV));
      if (k) e.move(e.a_mV, x);
      else e.move(x, e.b_mV);
    };
    el.addEventListener('pointerdown', (ev) => {
      drag = true;
      el.setPointerCapture(ev.pointerId);
      ev.preventDefault();
      el.focus();
    });
    el.addEventListener('pointermove', (ev) => {
      if (drag && plot) put(plot.posToVal(ev.clientX - plot.over.getBoundingClientRect().left, 'x'));
    });
    for (const type of ['pointerup', 'pointercancel']) el.addEventListener(type, () => (drag = false));
    el.addEventListener('keydown', (ev) => {
      const dir = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[ev.key];
      const e = peakEdit();
      if (!dir || !e) return;
      ev.preventDefault();
      put((k ? e.b_mV : e.a_mV) + dir * e.step_mV * (ev.shiftKey ? 10 : 1));
    });
    return el;
  });

  const place = (): void => {
    const e = peakEdit();
    const on = !!plot && !!e && o.items().some((i) => i.m === e.m);
    handles.forEach((el, k) => {
      el.hidden = !on;
      if (!on) return;
      const v = k ? e.b_mV : e.a_mV;
      const { over } = plot!;
      Object.assign(el.style, { left: `${over.offsetLeft + plot!.valToPos(v, 'x')}px`, top: `${over.offsetTop}px`, height: `${over.clientHeight}px` });
      el.setAttribute('aria-label', e.labels[k]!);
      el.setAttribute('aria-valuemin', String(e.min_mV));
      el.setAttribute('aria-valuemax', String(e.max_mV));
      el.setAttribute('aria-valuenow', String(Math.round(v * 10) / 10));
      el.setAttribute('aria-valuetext', `${Math.round(v * 10) / 10} mV`);
    });
  };
  const off = onPeakEdit(place);

  const draw = (u: uPlot): void => {
    const items = o.items().filter((i) => peaksOf(i.m.analysis));
    const single = o.items().length === 1;
    const g = u.ctx;
    const px = devicePixelRatio;
    const X = (v: number): number => u.valToPos(v, 'x', true);
    const Y = (v: number): number => u.valToPos(v / o.div(), 'y', true);
    g.save();
    g.beginPath();
    g.rect(u.bbox.left, u.bbox.top, u.bbox.width, u.bbox.height);
    g.clip();
    const labels: [string, number, number, number][] = [];
    for (const it of items) {
      g.strokeStyle = g.fillStyle = o.color(it, single);
      peaksOf(it.m.analysis)!.peaks.forEach((p, i) => {
        const [e0, i0, e1, i1] = p.line;
        const at = (e: number): number => i0 + ((i1 - i0) * (e - e0)) / (e1 - e0 || 1);
        const stroke = (from: number, to: number, width: number, dash: number[]): void => {
          g.lineWidth = width * px;
          g.setLineDash(dash.map((d) => d * px));
          g.beginPath();
          g.moveTo(X(from), Y(at(from)));
          g.lineTo(X(to), Y(at(to)));
          g.stroke();
        };
        if (p.base === 'tangent') {
          // The fitted part, then its extension to the top.
          stroke(p.a_mV, p.b_mV, 2.5, []);
          stroke(p.b_mV, p.E_mV, 1.25, [5, 4]);
        } else stroke(e0, e1, 1.25, [5, 4]);
        g.lineWidth = 1.25 * px;
        g.setLineDash([]);
        g.beginPath();
        g.moveTo(X(p.E_mV), Y(at(p.E_mV)));
        g.lineTo(X(p.E_mV), Y(p.I_nA));
        g.stroke();
        if (single) labels.push([String(i + 1), X(p.E_mV), Y(p.I_nA), p.dir]);
      });
    }
    g.restore();
    g.save();
    g.font = `600 ${12 * px}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const [text, x, y, dir] of labels) {
      // Beyond the top; inside the plot when there is no room.
      const r = 9 * px;
      const cy = Math.max(u.bbox.top + r, Math.min(u.bbox.top + u.bbox.height - r, y - dir * 14 * px));
      g.fillStyle = o.ink();
      g.beginPath();
      g.arc(x, cy, r, 0, 2 * Math.PI);
      g.fill();
      g.fillStyle = o.bg();
      g.fillText(text, x, cy + px / 2);
    }
    g.restore();
  };

  return {
    plugin: {
      hooks: {
        init: (u: uPlot) => {
          plot = u;
          u.over.parentElement?.append(...handles);
        },
        draw: (u: uPlot) => {
          draw(u);
          place();
        },
        destroy: () => {
          plot = null;
        },
      },
    },
    destroy: off,
  };
}
