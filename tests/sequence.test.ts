/** EIS at OCP (DECISIONS A-033): OCP 10 s, then EIS at the mean of its last 2 s, on the demo device. */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DemoTransport } from '../src/demo/transport';
import { LogModel } from '../src/log';
import { runEisAtOcp, type EisAtOcpResult } from '../src/run';
import { Session } from '../src/session';
import { findPreset, presetValues } from '../src/tech/presets';
import { ocpBias } from '../src/tech/simple';

beforeAll(() => {
  // Session.startFrames redraws per animation frame; there is none in node.
  (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (fn: () => void) => setTimeout(fn, 16);
});

let session: Session | null = null;
afterEach(async () => {
  await session?.disconnect();
  session = null;
});

async function connected(): Promise<{ s: Session; tick: () => Promise<void> }> {
  let now = 0;
  const s = new Session(new LogModel());
  await s.connect(new DemoTransport({ speed: 1, now: () => now }));
  session = s;
  // The demo runs on its own clock: 1 s per tick.
  const tick = async (): Promise<void> => {
    now += 1000;
    await new Promise((r) => setTimeout(r, 1));
  };
  return { s, tick };
}

async function until<T>(p: Promise<T>, tick: () => Promise<void>, ticks = 2000): Promise<T> {
  let done = false;
  void p.then(() => (done = true), () => (done = true));
  for (let i = 0; i < ticks && !done; i++) await tick();
  return p;
}

describe('EIS at OCP', () => {
  it('measures the OCP, then the EIS at its mean; both go to the list', async () => {
    const { s, tick } = await connected();
    const values = presetValues(findPreset('eis-ocp')!);
    const res: EisAtOcpResult = await until(runEisAtOcp(s, values, { cancelled: false }), tick);
    expect(res.problem).toBeNull();
    expect(res.ocp.tech).toBe('ocp');
    expect(res.ocp.params).toEqual({ t_ms: 10_000, dt_ms: 100 });
    expect(res.ocp.outcome).toBe('ok');
    expect(res.ocp.length).toBe(100);
    const bias = ocpBias(res.ocp.cols.t_s!, res.ocp.cols.E_mV!);
    expect(res.bias).toBe(bias);
    expect(res.eis?.outcome).toBe('ok');
    expect(res.eis?.params.E_dc_mV).toBe(bias);
    expect(res.eis?.name).toBe(`EIS at OCP (E dc = ${bias} mV)`);
    expect(res.eis?.extra.some(([k]) => k === 'eis_at_ocp')).toBe(true);
    expect(s.library.items.map((m) => m.tech)).toEqual(['ocp', 'eis']);
    expect(s.sequence).toBeNull();
  });

  it('Stop during the OCP ends the sequence without EIS', async () => {
    const { s, tick } = await connected();
    const seq = { cancelled: false };
    const p = runEisAtOcp(s, presetValues(findPreset('eis-ocp')!), seq);
    for (let i = 0; i < 3; i++) await tick();
    expect(s.sequence).toBe(seq);
    seq.cancelled = true;
    await s.client!.abort();
    const res = await until(p, tick);
    expect(res.ocp.outcome).toBe('aborted');
    expect(res.eis).toBeNull();
    expect(res.problem).toBeNull();
    expect(s.library.items.map((m) => m.tech)).toEqual(['ocp']);
    expect(s.sequence).toBeNull();
  });

  it('an OCP that does not fit the EIS limits stops before the EIS', async () => {
    const { s, tick } = await connected();
    // The EIS values are checked again with the measured bias; here f_end is below the EIS limit (0.1 Hz).
    const values = { ...presetValues(findPreset('eis-ocp')!), f_end_Hz: '0.01' };
    const res = await until(runEisAtOcp(s, values, { cancelled: false }), tick);
    expect(res.eis).toBeNull();
    expect(res.problem?.id).toBe('seq.eisInvalid');
    expect(res.problem?.vars.E).toBe(res.bias);
  });
});
