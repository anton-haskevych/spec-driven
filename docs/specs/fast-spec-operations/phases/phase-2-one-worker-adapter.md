# Phase 2 — One adapter for Claude and Codex workers

**Goal:** One interface starts, lists, messages, stops and watches workers on both hosts, and one rule judges whether a worker runs.

**Outcome:** an overseer hears about a finished, stuck or crashed worker within seconds instead of up to 30 minutes. Medium risk: it touches how crews start and close workers.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `runtime/worker-host.ts` (new), `runtime/claude/worker-host.ts` (new), `runtime/codex/worker-host.ts` (new)
- `runtime/liveness.ts`, `runtime/crew-host.ts`, `runtime/worker-readings.ts`
- `crew/wait-loop.ts`, `crew/roster.ts`, `crew/wait-signals.ts`, `commands/crew/*`
- `tests/runtime-boundaries.test.ts`

## Implementation guidance

Build the interface from `technical.md` §2 around `WorkerReaders`, the cleanest of the four that exist. Move one action at a time and delete the old path in the same commit.

Take the 11 other answers to "is it running?" from wave 1, section 4 of the hosts report, one by one. Each ends up calling `livenessOf` or being deleted. `crew wait` must use it too: today it compares raw job states and skips `working`, so a crash that leaves `working` behind is noticed only at the 30-minute mark.

Replace file watches with comparing the list every 2 seconds for watched sessions. Bun's watches came late or never in tests.

Settle by trying it once: does `claude --bg --resume <id>` reopen an ended background worker with a new message? If not, a message to an ended Claude worker starts a new worker with the note, and `technical.md` §2 changes.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Release 2.97.26 fixed only part of the missed wake-ups.
- A failed read must stay "unknown". Copy the fault-injection style of `close-gather.test.ts`.
- Codex interruption leaves background terminals running (`gotcha-native-interrupt-needs-terminal-cleanup`).
- Read each host's session list with its own damage limited to one row.
