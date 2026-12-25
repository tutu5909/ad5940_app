/** Runs analysis tasks in the worker, one worker for the page, started with the first task. */
import type { PeakAnalysis, PeakTask } from './peakAnalysis';
import type { Analysis, EisAnalysis, EisTask } from './result';
import type { Failure, Reply, Task } from './worker';

/** A task takes well under a second; past this something is wrong. */
const TIMEOUT_ms = 30_000;

export class AnalysisError extends Error {
  constructor(readonly failure: Failure) {
    super(failure.key);
  }
}

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, (r: Reply) => void>();

function stop(msg: string): void {
  worker?.terminate();
  worker = null;
  for (const [id, done] of [...waiting]) done({ id, ok: false, error: { key: 'other', vars: { msg } } });
}

function start(): Worker {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  w.addEventListener('message', (e: MessageEvent<Reply>) => waiting.get(e.data.id)?.(e.data));
  w.addEventListener('error', (e) => stop(e.message || 'worker'));
  return w;
}

export function analyse(task: EisTask): Promise<EisAnalysis>;
export function analyse(task: PeakTask): Promise<PeakAnalysis>;
export function analyse(task: Task): Promise<Analysis> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => stop('timeout'), TIMEOUT_ms);
    waiting.set(id, (r) => {
      clearTimeout(timer);
      waiting.delete(id);
      if (r.ok) resolve(r.result);
      else reject(new AnalysisError(r.error));
    });
    try {
      worker ??= start();
      worker.postMessage({ id, task });
    } catch (e) {
      stop(e instanceof Error ? e.message : String(e));
    }
  });
}
