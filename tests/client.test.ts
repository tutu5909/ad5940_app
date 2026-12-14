import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ABORT_TIMEOUT_MS, ACK_TIMEOUT_MS, ConnectionLost, DeviceClient, DeviceError, DeviceTimeout, measureTimeoutMs } from '../src/proto/client';
import { FakeTransport, flush } from './fakeTransport';

async function setup(): Promise<{ tr: FakeTransport; c: DeviceClient }> {
  const tr = new FakeTransport();
  const c = new DeviceClient(tr);
  await c.open();
  return { tr, c };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('DeviceClient: short commands', () => {
  it('sends with a new id and resolves with the ack', async () => {
    const { tr, c } = await setup();
    const p = c.request('info');
    await flush();
    expect(tr.lastSent()).toEqual({ type: 'cmd', id: 1, cmd: 'info' });
    tr.feed({ type: 'ack', id: 1, cmd: 'info', fw: '0.1.0', proto: 1 });
    await expect(p).resolves.toMatchObject({ fw: '0.1.0' });
  });

  it('rejects with DeviceError carrying the err line', async () => {
    const { tr, c } = await setup();
    const p = c.request('led', { mode: 'strobe' });
    await flush();
    tr.feed({ type: 'err', id: 1, cmd: 'led', code: 'bad_param', msg: 'mode: auto, off, on or blink', param: 'mode' });
    const err = await p.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DeviceError);
    expect((err as DeviceError).code).toBe('bad_param');
  });

  it('times out after ACK_TIMEOUT_MS', async () => {
    const { c } = await setup();
    const p = c.request('status');
    const check = expect(p).rejects.toBeInstanceOf(DeviceTimeout);
    await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS + 1);
    await check;
  });

  it('ignores answers with another id', async () => {
    const { tr, c } = await setup();
    const p = c.request('info');
    await flush();
    tr.feed({ type: 'ack', id: 99, cmd: 'info' }, { type: 'ack', cmd: 'info' }, 'garbage');
    tr.feed({ type: 'ack', id: 1, cmd: 'info', ok: true });
    await expect(p).resolves.toMatchObject({ ok: true });
  });
});

describe('DeviceClient: queue', () => {
  it('sends the next command only after the previous answer', async () => {
    const { tr, c } = await setup();
    const a = c.request('info');
    const b = c.request('status');
    await flush();
    expect(tr.sent.length).toBe(1);
    tr.feed({ type: 'ack', id: 1, cmd: 'info' });
    await a;
    await flush();
    expect(tr.sent.length).toBe(2);
    expect(tr.lastSent()).toMatchObject({ id: 2, cmd: 'status' });
    tr.feed({ type: 'ack', id: 2, cmd: 'status', state: 'idle' });
    await expect(b).resolves.toMatchObject({ state: 'idle' });
  });

  it('moves on after a timeout', async () => {
    const { tr, c } = await setup();
    const a = c.request('info').catch((e: unknown) => e);
    const b = c.request('status');
    await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS + 1);
    expect(await a).toBeInstanceOf(DeviceTimeout);
    await flush();
    expect(tr.lastSent()).toMatchObject({ id: 2, cmd: 'status' });
    tr.feed({ type: 'ack', id: 2, cmd: 'status' });
    await expect(b).resolves.toBeTruthy();
  });

  it('abort skips the queue and drops queued commands', async () => {
    const { tr, c } = await setup();
    const a = c.request('info');
    const b = c.request('status').catch((e: unknown) => e);
    const ab = c.abort();
    await flush();
    expect(tr.sentObjs().map((o) => o.cmd)).toEqual(['info', 'abort']);
    expect(await b).toBeInstanceOf(DeviceError);
    tr.feed({ type: 'ack', id: 3, cmd: 'abort', was_running: false });
    tr.feed({ type: 'ack', id: 1, cmd: 'info' });
    await expect(ab).resolves.toMatchObject({ was_running: false });
    await expect(a).resolves.toBeTruthy();
  });
});

describe('DeviceClient: long commands', () => {
  it('collects ack, data lines and done; other commands may run meanwhile', async () => {
    const { tr, c } = await setup();
    const pts: unknown[] = [];
    const acks: unknown[] = [];
    const run = c.runLong('lsv', { E_start_mV: 0, E_end_mV: 100, E_step_mV: 50, rate_mV_s: 500 }, { onAck: (a) => acks.push(a), onLine: (m) => pts.push(m) });
    await flush();
    tr.feed({ type: 'ack', id: 1, cmd: 'lsv', n_points: 3, duration_ms: 300 });
    await flush();
    expect(acks.length).toBe(1);
    expect(c.running).toEqual([{ id: 1, cmd: 'lsv' }]);
    const st = c.request('status');
    await flush();
    expect(tr.lastSent()).toMatchObject({ id: 2, cmd: 'status' });
    tr.feed({ type: 'pt', id: 1, cmd: 'lsv', n: 0, E_mV: 0, I_nA: 72.086 });
    tr.feed({ type: 'ack', id: 2, cmd: 'status', state: 'busy' });
    tr.feed({ type: 'pt', id: 1, cmd: 'lsv', n: 1, E_mV: 49.96, I_nA: 4981.399 });
    tr.feed({ type: 'pt', id: 1, cmd: 'lsv', n: 2, E_mV: 99.93, I_nA: 10031.81 });
    tr.feed({ type: 'done', id: 1, cmd: 'lsv', status: 'ok', n: 3, n_ovl: 0 });
    await expect(st).resolves.toMatchObject({ state: 'busy' });
    const res = await run;
    expect(res.outcome).toBe('ok');
    expect(res.nPoints).toBe(3);
    expect(pts.length).toBe(3);
    expect(c.running).toEqual([]);
  });

  it('rejects when the device refuses the command', async () => {
    const { tr, c } = await setup();
    const run = c.runLong('cv', { E_start_mV: 5000 });
    await flush();
    tr.feed({ type: 'err', id: 1, cmd: 'cv', code: 'bad_param', param: 'E_start_mV' });
    await expect(run).rejects.toBeInstanceOf(DeviceError);
  });

  it('abort: points and done come before the ack of abort', async () => {
    const { tr, c } = await setup();
    const run = c.runLong('ca', { E_mV: 100, t_ms: 10000, dt_ms: 100 });
    await flush();
    tr.feed({ type: 'ack', id: 1, cmd: 'ca', n_points: 100, duration_ms: 10000 });
    const ab = c.abort();
    await flush();
    tr.feed({ type: 'pt', id: 1, cmd: 'ca', n: 0 });
    tr.feed({ type: 'done', id: 1, cmd: 'ca', status: 'aborted', n: 1 });
    tr.feed({ type: 'ack', id: 2, cmd: 'abort', was_running: true });
    const res = await run;
    expect(res.outcome).toBe('aborted');
    expect(res.nPoints).toBe(1);
    await expect(ab).resolves.toMatchObject({ was_running: true });
  });

  it('sends abort itself when done does not come in time', async () => {
    const { tr, c } = await setup();
    const run = c.runLong('cv', {});
    await flush();
    const ack = { type: 'ack', id: 1, cmd: 'cv', n_points: 10, duration_ms: 1000 };
    tr.feed(ack);
    await vi.advanceTimersByTimeAsync(measureTimeoutMs(ack) + 1);
    expect(tr.lastSent()).toMatchObject({ cmd: 'abort' });
    tr.feed({ type: 'done', id: 1, cmd: 'cv', status: 'aborted' });
    const res = await run;
    expect(res.outcome).toBe('timeout');
  });

  it('ends the measurement as timeout even when the device stays silent', async () => {
    const { tr, c } = await setup();
    const run = c.runLong('cv', {});
    await flush();
    const ack = { type: 'ack', id: 1, cmd: 'cv', duration_ms: 0 };
    tr.feed(ack);
    await vi.advanceTimersByTimeAsync(measureTimeoutMs(ack) + ABORT_TIMEOUT_MS + 2);
    expect((await run).outcome).toBe('timeout');
  });

  it('a hello after an answer means restart', async () => {
    const { tr, c } = await setup();
    const hellos: boolean[] = [];
    c.addListener({ hello: (_m, r) => hellos.push(r) });
    tr.feed({ type: 'hello', fw: '0.1.0', proto: 1 });
    const run = c.runLong('ocp', { t_ms: 1000, dt_ms: 100 });
    await flush();
    tr.feed({ type: 'ack', id: 1, cmd: 'ocp', duration_ms: 1000 });
    tr.feed({ type: 'hello', fw: '0.1.0', proto: 1 });
    expect((await run).outcome).toBe('restarted');
    expect(hellos).toEqual([false, true]);
    expect(c.restarted).toBe(true);
  });

  it('connection loss: measurement ends as lost, waiting commands reject', async () => {
    const { tr, c } = await setup();
    const run = c.runLong('cv', {});
    await flush();
    tr.feed({ type: 'ack', id: 1, cmd: 'cv', duration_ms: 10000 });
    const st = c.request('status').catch((e: unknown) => e);
    await flush();
    tr.drop();
    expect((await run).outcome).toBe('lost');
    expect(await st).toBeInstanceOf(ConnectionLost);
    await expect(c.request('info')).rejects.toBeInstanceOf(ConnectionLost);
  });

  it('a failed write rejects the command', async () => {
    const { tr, c } = await setup();
    tr.failWrites = true;
    await expect(c.request('info')).rejects.toBeInstanceOf(ConnectionLost);
  });
});

describe('measureTimeoutMs', () => {
  it('is duration × 1.2 + 10 s', () => {
    expect(measureTimeoutMs({ type: 'ack', duration_ms: 20_000 })).toBe(34_000);
    expect(measureTimeoutMs({ type: 'ack' })).toBe(10_000);
  });
});

describe('DeviceClient: safety', () => {
  it('sends abort when a technique gets no ack (it may have started)', async () => {
    const { tr, c } = await setup();
    const run = c.runLong('ca', { E_mV: 100, t_ms: 1000, dt_ms: 10 }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS + 1);
    expect(await run).toBeInstanceOf(DeviceTimeout);
    expect(tr.lastSent()).toMatchObject({ cmd: 'abort' });
  });

  it('does not send abort when selftest gets no ack', async () => {
    const { tr, c } = await setup();
    const run = c.runLong('selftest').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS + 1);
    expect(await run).toBeInstanceOf(DeviceTimeout);
    expect(tr.sentObjs().map((o) => o.cmd)).toEqual(['selftest']);
  });

  it('abort cancels a measurement still waiting in the queue', async () => {
    const { tr, c } = await setup();
    const st = c.request('status');
    const run = c.runLong('cv', {}).catch((e: unknown) => e);
    void c.abort();
    await flush();
    expect(tr.sentObjs().map((o) => o.cmd)).toEqual(['status', 'abort']);
    expect(await run).toBeInstanceOf(DeviceError);
    tr.feed({ type: 'ack', id: 1, cmd: 'status' });
    await st;
  });

  it('an encoding error rejects at once and does not block the queue', async () => {
    const { tr, c } = await setup();
    await expect(c.request('cv', { E_start_mV: Number.NaN })).rejects.toThrow(/finite/);
    const p = c.request('info');
    await flush();
    tr.feed({ type: 'ack', id: 2, cmd: 'info' });
    await expect(p).resolves.toBeTruthy();
  });
});
