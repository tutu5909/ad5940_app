# ad5940_app: web app for the AD5941 + RP2040 potentiostat

## Context
- Static web app (Chrome/Edge) that talks to the potentiostat over the Web Serial API. No backend: `dist/` is served as plain files.
- Firmware and protocol live in the repo `tutu5909/ad5940_firmware`: `docs/PROTOCOL.md` (source of truth for the protocol), `docs/HARDWARE.md`, `tools/potctl` (reference client in Python), `tools/simdev` (SIM firmware as a PC program, for tests).
- Owner: Miłosz. Reports and questions to him **in Polish, short and simple**, explaining new terms. Code, comments and commits in English.
- **Do not change the firmware from here.** If the protocol does not support something, write it to `docs/OPEN_QUESTIONS.md`.

## Stack
- TypeScript (strict) + Vite, no heavy framework (plain DOM helpers in `src/ui/dom.ts`), charts with uPlot.
- Tests: Vitest (`npm test`), typecheck `npm run typecheck`, build `npm run build` → `dist/`.
- UI in English with a Polish switch (`src/i18n.ts`, both dictionaries must have the same keys).
- Browser smoke test with simdev: `tools/smoke-simdev.mjs` (README).

## Structure
```
src/proto/     protocol: line splitter, encode/parse, DeviceClient (ids, queue, timeouts, abort)
src/serial/    Web Serial transport
src/tech/      technique definitions, validation (same rules as firmware), measurement model
src/analysis/  EIS circuit fit and Lin-KK check, peaks (CV, DPV, SWV), calibration line: pure functions, run in a Web Worker
src/ui/        panels (device, techniques, plots, log)
src/session.ts connection state shared by the UI
tests/         Vitest tests, tests/fixtures: recorded simdev sessions
tools/         helper scripts (smoke test, recording sessions)
docs/          ROADMAP, PROGRESS, DECISIONS, OPEN_QUESTIONS
```

## Work rules
- Work in stages from `docs/ROADMAP.md`, in order. At the start of a session read `docs/PROGRESS.md` and `docs/ROADMAP.md`.
- After each stage: typecheck, tests and build pass; tick the stage in ROADMAP; add a dated entry to PROGRESS (done, next, uncertain); Conventional Commit; push to the current work branch (now `claude/a3-techniques`; A1–A2 were on `claude/vibrant-wright-5ru74x`, merged in PR 1). Merge to `main` only with Miłosz's consent.
- Decisions with a sensible default: make them and record in `docs/DECISIONS.md` (A-NNN, 1–3 sentences). Ask only about business or irreversible things (licence, hosting, data format for other apps).
- Every limit taken from the firmware has a source comment, e.g. `// ad5940_firmware DECISIONS D-039`.
- Safety: `abort` is always available while connected; validate technique parameters before sending (same limits as firmware); never send `aux_power` on without an explicit user action.
- Units in names: `_mV`, `_nA`, `_Hz`, `_ms`, `_us`. Current in nA, IUPAC sign (anodic positive), as sent by the firmware.
