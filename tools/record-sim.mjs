#!/usr/bin/env node
// Record protocol sessions from simdev (ad5940_firmware tools/simdev) as test
// fixtures: tests/fixtures/<name>.session, one line per protocol line,
// ">> " sent, "<< " received, in the order they happened.
//
//   node tools/record-sim.mjs --simdev PATH [--only NAME]
//
// The scripts are in tests/fixtures/sessions.json. Ids go up from 1 in the
// order DeviceClient would give them, so tests/sessions.test.ts can replay a
// session through the real client. Commands follow the client's rules: one
// command waits for its answer at a time, abort skips the queue.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const simdevPath = opt('--simdev', process.env.SIMDEV);
const only = opt('--only');
if (!simdevPath || !existsSync(simdevPath)) {
  console.error('usage: record-sim.mjs --simdev PATH [--only NAME]');
  process.exit(2);
}
const fixtures = resolve('tests/fixtures');
const { sessions } = JSON.parse(readFileSync(resolve(fixtures, 'sessions.json'), 'utf8'));
const ANSWER_TIMEOUT_MS = 10_000;
const LONG_TIMEOUT_MS = 120_000;

function encode(id, cmd, params = {}) {
  return JSON.stringify({ type: 'cmd', id, cmd, ...params });
}

async function record(session) {
  const proc = spawn(simdevPath, ['--speed', String(session.speed ?? 1), ...(session.args ?? [])], { stdio: ['pipe', 'pipe', 'inherit'] });
  const out = [];
  const waiters = new Map(); // id -> (msg) => void
  let rawWaiter = null;
  let nextId = 1;
  let info = null;
  const exited = new Promise((r) => proc.on('exit', r));

  createInterface({ input: proc.stdout }).on('line', (line) => {
    out.push('<< ' + line);
    let msg = null;
    try {
      msg = JSON.parse(line);
    } catch {
      /* not JSON */
    }
    if (msg && msg.type === 'hello' && !info) info = msg;
    if (msg && msg.type === 'ack' && msg.cmd === 'info') info = msg;
    if (msg && typeof msg.id === 'number' && waiters.has(msg.id)) waiters.get(msg.id)(msg);
    else if (rawWaiter && msg && msg.type !== 'hello' && msg.type !== 'log') {
      const w = rawWaiter;
      rawWaiter = null;
      w(msg);
    }
  });

  const write = (line) => {
    out.push('>> ' + line);
    proc.stdin.write(line + '\n');
  };

  const withTimeout = (p, ms, what) =>
    Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout: ${what}`)), ms))]);

  // Short command or the ack/err of a long one.
  const answer = (id, cmd) =>
    withTimeout(
      new Promise((res) => waiters.set(id, (m) => m.type === 'ack' || m.type === 'err' ? (waiters.delete(id), res(m)) : undefined)),
      ANSWER_TIMEOUT_MS,
      cmd,
    );

  // Queue of actions triggered during a measurement: sequential, abort skips it.
  let chain = Promise.resolve();
  const pendingSide = [];

  async function runStep(step, inSide = false) {
    if (step.raw !== undefined) {
      const p = withTimeout(new Promise((res) => (rawWaiter = res)), ANSWER_TIMEOUT_MS, 'raw');
      write(step.raw);
      return p;
    }
    const id = nextId++;
    const cmd = step.cmd;
    if (!step.long) {
      const p = answer(id, cmd);
      write(encode(id, cmd, step.params));
      return p;
    }
    const at = step.at ?? {};
    let n = 0;
    const done = new Promise((resDone) => {
      waiters.set(id, (m) => {
        if (m.type === 'ack' || m.type === 'err') {
          ackRes(m);
          if (m.type === 'err') {
            waiters.delete(id);
            resDone(m);
          }
          return;
        }
        if (m.type === 'done') {
          waiters.delete(id);
          resDone(m);
          return;
        }
        n++;
        for (const action of at[String(n)] ?? []) {
          if (action.cmd === 'abort') {
            pendingSide.push(runStep(action, true));
          } else {
            chain = chain.then(() => runStep(action, true)).catch(() => {});
            pendingSide.push(chain);
          }
        }
      });
    });
    let ackRes;
    const ack = new Promise((r) => (ackRes = r));
    write(encode(id, cmd, step.params));
    await withTimeout(ack, ANSWER_TIMEOUT_MS, cmd);
    if (inSide) return ack; // a long command sent during a measurement: only its answer matters
    return withTimeout(done, LONG_TIMEOUT_MS, `${cmd} done`);
  }

  // Wait for the hello.
  await new Promise((r) => setTimeout(r, 200));
  for (const step of session.steps) {
    await runStep(step);
    await Promise.all(pendingSide.splice(0));
  }
  await new Promise((r) => setTimeout(r, 100));
  proc.stdin.end();
  await exited;
  const header = [
    `# session: ${session.name}`,
    `# recorded by tools/record-sim.mjs from simdev ${info ? `fw ${info.fw}${info.git ? ` git ${info.git}` : ''}` : ''} --speed ${session.speed ?? 1} ${(session.args ?? []).join(' ')}`.trimEnd(),
    `# ">>" app -> device, "<<" device -> app`,
  ];
  const file = resolve(fixtures, `${session.name}.session`);
  writeFileSync(file, header.concat(out).join('\n') + '\n');
  console.log(`${session.name}: ${out.length} lines -> ${file}`);
}

for (const s of sessions) {
  if (only && s.name !== only) continue;
  await record(s);
}
