/**
 * Running a measurement: sends the technique command, fills a Measurement
 * from the ack and the points, and keeps the UI informed. Points do not
 * re-render the whole page: the plot and the status line redraw once per
 * animation frame through Session.onFrame.
 */
import { DeviceError } from './proto/client';
import { formatErr, type Params, type Technique } from './proto/protocol';
import { errText, type Session } from './session';
import { Measurement } from './tech/measurement';

export async function runMeasurement(session: Session, tech: Technique, params: Params): Promise<Measurement> {
  const client = session.client;
  if (!client) throw new Error('not connected');
  const m = new Measurement(tech, params, session.info);
  session.measurement = m;
  session.busy = tech;
  session.changed();
  session.startFrames();
  try {
    const res = await client.runLong(tech, params, {
      onAck: (ack) => {
        m.setAck(ack);
        session.changed();
      },
      onLine: (msg) => {
        if (msg.type === 'pt') m.addPoint(msg);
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
  return m;
}
