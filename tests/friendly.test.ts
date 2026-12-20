import { describe, expect, it } from 'vitest';
import { ERR_CODES, FRIENDLY_IDS, friendlyConn, friendlyErr, friendlyRun, friendlyWarns, paramLabel } from '../src/friendly';
import { DICTS } from '../src/i18n';
import { Measurement } from '../src/tech/measurement';

describe('friendly messages', () => {
  it('every message has a title and a "what to do" in both languages', () => {
    for (const id of FRIENDLY_IDS) {
      for (const d of [DICTS.en, DICTS.pl] as Record<string, string>[]) {
        expect(d[`msg.${id}`], id).toBeTruthy();
        expect(d[`msg.${id}.todo`], id).toBeTruthy();
      }
    }
  });

  it('maps every firmware err code, others to a general one', () => {
    for (const code of ERR_CODES) expect(friendlyErr({ type: 'err', code }).id).toBe(`err.${code}`);
    expect(friendlyErr({ type: 'err', code: 'new_code' }).id).toBe('err.other');
    expect(friendlyErr(null).id).toBe('err.other');
    const f = friendlyErr({ type: 'err', code: 'bad_param', param: 'E_v1_mV', msg: 'out of range' }, 'bad_param: out of range');
    expect(f.vars.field).toBe('First vertex');
    expect(f.detail).toBe('bad_param: out of range');
    expect(paramLabel('unknown_x')).toBe('unknown_x');
  });

  it('maps run outcomes', () => {
    const m = new Measurement('cv', {}, null);
    expect(friendlyRun(m)).toBeNull();
    m.finish({ outcome: 'ok', message: '', done: null } as never);
    expect(friendlyRun(m)).toBeNull();
    const out = (o: string): string | undefined => {
      const x = new Measurement('cv', {}, null);
      x.finish(null, o as never, 'detail');
      return friendlyRun(x)?.id;
    };
    expect(out('aborted')).toBe('run.aborted');
    expect(out('timeout')).toBe('run.timeout');
    expect(out('lost')).toBe('run.lost');
    expect(out('restarted')).toBe('run.restarted');
    expect(out('error')).toBe('run.error');
    const r = new Measurement('cv', {}, null);
    r.failure = { type: 'err', code: 'busy' };
    r.finish(null, 'rejected', 'busy: running');
    expect(friendlyRun(r)).toMatchObject({ id: 'err.busy', level: 'error', detail: 'rejected: busy: running' });
  });

  it('reads the warnings of a measurement', () => {
    const m = new Measurement('cv', {}, null);
    m.setAck({ type: 'ack', warn: 'settling: 400 us < 1100 us (5 x ...)', low_accuracy: true, rtia_ohm: 200 });
    m.addPoint({ type: 'pt', n: 0, t_us: 0, E_mV: 0, I_nA: 1, ovl: true });
    expect(friendlyWarns(m).map((f) => f.id)).toEqual(['warn.ovl', 'warn.settling', 'warn.lowAcc']);
    expect(friendlyWarns(m)[0]!.vars.n).toBe(1);
    const e = new Measurement('eis', {}, null);
    e.setAck({ type: 'ack', warn: 'RCAL signal 3000 uV peak < 4500 uV' });
    expect(friendlyWarns(e).map((f) => f.id)).toEqual(['warn.rcal']);
    const o = new Measurement('ocp', {}, null);
    o.setAck({ type: 'ack', warn: 'something new' });
    expect(friendlyWarns(o).map((f) => f.id)).toEqual(['warn.other']);
  });

  it('connection messages', () => {
    expect(friendlyConn('cancelled').level).toBe('info');
    expect(friendlyConn('protoMismatch', { proto: 2, app: 1 })).toMatchObject({ id: 'conn.protoMismatch', level: 'warn' });
    expect(friendlyConn('lost').level).toBe('error');
  });
});
