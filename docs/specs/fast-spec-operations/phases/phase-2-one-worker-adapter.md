# Phase 2 — One adapter for Claude and Codex workers

**Goal:** One interface starts, finds, lists, messages and stops workers on both hosts, and one rule judges whether a worker runs.

**Outcome:** an overseer hears about a finished, stuck or crashed worker within seconds instead of up to 30 minutes. Medium risk: it touches how crews start and close workers.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `runtime/worker-host.ts` (new), `runtime/claude/worker-host.ts` (new), `runtime/codex/worker-host.ts` (new)
- `runtime/liveness.ts`, `runtime/crew-host.ts` (only its worker half goes), `runtime/worker-readings.ts`
- `crew/tell-worker.ts` (new), `claims/rules.ts`
- `crew/wait-loop.ts`, `crew/roster.ts`, `crew/wait-signals.ts`, `commands/crew/*`
- `tests/runtime-boundaries.test.ts`

## Implementation guidance

Build the interface from `technical.md` §2 around `WorkerReaders`, the cleanest of the four that exist. Move one action at a time and delete the old path in the same commit.

Take the 11 other answers to "is it running?" from wave 1, section 4 of the hosts report, one by one. Each ends up calling `livenessOf` or being deleted. `crew wait` must use it too: today it compares raw job states and skips `working`, so a crash that leaves `working` behind is noticed only at the 30-minute mark.

Replace file watches with comparing the list every 2 seconds for watched sessions. Bun's watches came late or never in tests.

Settle by trying it once: does `claude --bg --resume <id>` reach an ended background worker, and one that is alive and idle? An idle worker matters most: it asked something, or ended its turn while holding its phase, and no hook runs in it. If an ended one can't be reached, a new worker starts with the note. If an idle one can't, the overseer keeps sending it `SendMessage`. Update `technical.md` §2 with the answer.

A Codex start has two steps, and today the thread id is saved between them (`runtime/codex/native-crew.ts:192`). Keep that as `onIdentity`. Without the id a start that lost its reply can never be found, and its slot stays taken. Until phase 5 the id and an unconfirmed message are kept where they are today, in the reservation and the `.message` receipt.

`SessionHost` also says who is calling and what a Codex planning session may publish. Those readers stay (`publish/save-scope.ts:59`, `commands/plan.ts:86`, `sessions/own.ts:13`, `record/intent-actor.ts:14`). Rename what is left to `CallerContext`.

The adapter knows nothing of the hub, the crew or claims. `WorkerFacts` in `runtime/liveness.ts` stays the input of `livenessOf`, and crew code builds it from the adapter's `HostReading` and the claim.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Release 2.97.26 fixed only part of the missed wake-ups.
- A failed read must stay "unknown". Copy the fault-injection style of `close-gather.test.ts`.
- Codex interruption leaves background terminals running (`gotcha-native-interrupt-needs-terminal-cleanup`).
- Read each host's session list with its own damage limited to one row.
