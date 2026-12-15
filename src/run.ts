/**
 * Running a measurement: sends the technique command, fills a Measurement
 * from the ack and the points, and keeps the UI informed. Points do not
 * re-render the whole page: the plot and the status line redraw once per
 * animation frame through Session.onFrame. With a LiveRecorder the points
 * also go to a file as they come (DECISIONS A-019).
 */
import type { LiveRecorder } from './files/record';
import { t } from './i18n';
import { DeviceError } from './proto/client';
import { formatErr, type Params, type Technique } from './proto/protocol';
import { errText, type Session } from './session';
import { Measurement } from './tech/measurement';

export async function runMeasurement(session: Session, tech: Technique, params: Params, rec: LiveRecorder | null = null): Promise<Measurement> {
  const client = session.client;
  if (!client) throw new Error('not connected');
  const m = new Measurement(tech, params, session.info);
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
    if (e instanceof DeviceError && e.reply) m.finish(null, 'rejected', formatErr(e.reply));
    else m.finish(null, 'error', e instanceof Error ? e.message : String(e));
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
