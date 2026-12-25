/** Web Worker: the analysis runs on its own thread, so a running measurement and the page never wait for it. */
import { CircuitError } from './circuit';
import { FitError } from './eisFit';
import { analysePeaks, type PeakTask } from './peakAnalysis';
import { analyseEis, type Analysis, type EisTask } from './result';

export type Task = EisTask | PeakTask;
export interface Failure {
  /** i18n key after "an.err.". */
  key: string;
  vars: Record<string, string | number>;
}
export type Reply = { id: number; ok: true; result: Analysis } | { id: number; ok: false; error: Failure };

export function failureOf(e: unknown): Failure {
  if (e instanceof CircuitError) return { key: `circuit.${e.key}`, vars: { at: e.at } };
  if (e instanceof FitError) return { key: e.key, vars: e.vars };
  return { key: 'other', vars: { msg: e instanceof Error ? e.message : String(e) } };
}

export function runTask(task: Task): Analysis {
  return task.kind === 'peaks' ? analysePeaks(task) : analyseEis(task);
}

// In the page (tests, fallback) this module only gives the functions above.
declare const WorkerGlobalScope: (new () => unknown) | undefined;
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.addEventListener('message', (e: MessageEvent<{ id: number; task: Task }>) => {
    const { id, task } = e.data;
    let reply: Reply;
    try {
      reply = { id, ok: true, result: runTask(task) };
    } catch (err) {
      reply = { id, ok: false, error: failureOf(err) };
    }
    (self as unknown as { postMessage(m: Reply): void }).postMessage(reply);
  });
}
