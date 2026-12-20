/**
 * Running a measurement: sends the technique command, fills a Measurement
 * from the ack and the points, and keeps the UI informed. Points do not
 * re-render the whole page: the plot and the status line redraw once per
 * animation frame through Session.onFrame. With a LiveRecorder the points
 * also go to a file as they come (DECISIONS A-019).
 */
import type { LiveRecorder } from './files/record';
import type { Friendly } from './friendly';
import { t, type TextKey } from './i18n';
import { DeviceError } from './proto/client';
import { formatErr, type Params, type Technique } from './proto/protocol';
import { errText, type Session } from './session';
import { Measurement } from './tech/measurement';
import { OCP_BEFORE_EIS, OCP_MEAN_WINDOW_ms, ocpBias } from './tech/simple';
import { validate } from './tech/validate';

export async function runMeasurement(session: Session, tech: Technique, params: Params, rec: LiveRecorder | null = null, name?: string): Promise<Measurement> {
  const client = session.client;
  if (!client) throw new Error('not connected');
  const m = new Measurement(tech, params, session.info);
  if (name) m.name = name;
  if (session.info?.sim === true && typeof session.simCell === 'string') m.extra.push(['sim_cell', session.simCell]);
  session.measurement = m;
  session.busy = tech;
  session.library.add(m, 'alone');
  session.startFrames();
  try {
    const res = await client.runLong(tech, params, {
      onAck: (ack) => {
        m.setAck(ack);
        rec?.start(m);
        session.changed();
      },
      onLine: (msg) => {
        if (msg.type !== 'pt') return;
        m.addPoint(msg);
        rec?.point(m, msg);
      },
    });
    m.finish(res);
  } catch (e) {
    if (e instanceof DeviceError && e.reply) {
      m.failure = e.reply;
      m.finish(null, 'rejected', formatErr(e.reply));
    } else m.finish(null, 'error', e instanceof Error ? e.message : String(e));
    session.note(errText(e), 'error');
  } finally {
    session.busy = null;
    session.changed();
  }
  if (rec) {
    await rec.finish(m);
    if (!rec.error) session.note(t('rec.saved', { file: rec.fileName, n: rec.rows }));
  }
  return m;
}

/** A run of several measurements; Stop sets cancelled (the running one gets abort). */
export interface Sequence {
  cancelled: boolean;
}

export interface EisAtOcpResult {
  ocp: Measurement;
  eis: Measurement | null;
  /** The E dc used: mean of the end of the OCP run, mV. */
  bias: number | null;
  /** Why the EIS did not start (not for Stop). */
  problem: Friendly | null;
}

/**
 * EIS at the open circuit potential (DECISIONS A-033): the protocol's EIS
 * takes an absolute E_dc_mV (vs RE), so the app measures the OCP for 10 s
 * first and starts the EIS at the mean of its last 2 s. Both measurements
 * go to the list. A firmware option for this is proposed in OPEN_QUESTIONS
 * (Q-A09).
 */
export async function runEisAtOcp(session: Session, eisValues: Record<string, string>, seq: Sequence, rec: LiveRecorder | null = null): Promise<EisAtOcpResult> {
  session.sequence = seq;
  session.changed();
  try {
    const ocp = await runMeasurement(session, 'ocp', { ...OCP_BEFORE_EIS }, null, t('seq.ocpName'));
    const res: EisAtOcpResult = { ocp, eis: null, bias: null, problem: null };
    if (seq.cancelled || ocp.outcome === 'aborted') return res;
    const bias = ocp.outcome === 'ok' ? ocpBias(ocp.cols.t_s ?? [], ocp.cols.E_mV ?? []) : null;
    if (bias === null) {
      res.problem = { id: 'seq.ocpFailed', level: 'error', vars: {}, detail: ocp.resultText };
      return res;
    }
    res.bias = bias;
    const v = validate('eis', { ...eisValues, E_dc_mV: String(bias) });
    if (!v.ok) {
      const e = v.errors[0]!;
      res.problem = { id: 'seq.eisInvalid', level: 'error', vars: { E: bias }, detail: `${e.param}: ${t(e.key as TextKey, e.vars ?? {})}` };
      return res;
    }
    if (!session.client || seq.cancelled) return res;
    const eis = await runMeasurement(session, 'eis', v.params, rec, t('seq.eisName', { E: bias }));
    eis.extra.push(['eis_at_ocp', `E_dc_mV ${bias} = mean E of the last ${OCP_MEAN_WINDOW_ms / 1000} s of ${ocp.name}`]);
    res.eis = eis;
    return res;
  } finally {
    session.sequence = null;
    session.changed();
  }
}
