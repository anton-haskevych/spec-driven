# Phase 1 — Refuse workers whose launch was closed

**Goal:** a worker whose launch was released can no longer claim, tick, hand off or merge back.

**Outcome:** a late worker cannot take over or change work that was given to someone else · one small file per launch and one extra check on worker writes · low risk, sessions outside a crew see no change.

**Files to touch:**
- `skills/spec/tools/crew/launch-released.ts` (new)
- `skills/spec/tools/crew/reservation-transaction.ts`, `crew/reservations.ts`, `crew/launch-recovery.ts`, `crew/background-admission.ts`
- `skills/spec/tools/runtime/legacy-writer.ts`, `crew/pickup.ts`, `crew/independent.ts`
- `skills/spec/tools/runtime/codex/ordinary-work.ts`, `runtime/codex/worker-message.ts`
- `skills/spec/tools/tests/runtime-legacy-readers.git.test.ts` and new frozen readers

## Implementation guidance

Read technical.md → *LaunchReleased* and *Ownership check*. Start with a failing replay of the hole: remove a row, then let its worker claim. Today it becomes an independent session (`crew/independent.ts:108`).

Rows are removed in four places today (`crew/reservations.ts:88,168,192`, `crew/launch-recovery.ts:71`). Make the transaction demand a cause first, then write the fact there for `released` only. Ordinary sessions hold reservations too (`crew/independent.ts:126`), so a normal `claim release` must leave no fact. Existing release paths keep their conditions here. This phase adds the fact and the refusal, and frees nothing new.

Claude commands pass through one door in `runtime/legacy-writer.ts`. The entry point passes the check in, and it runs on first entry and again when a suspended writer resumes. `--take-over` skips the pickup check today because of its argument count (`crew/pickup.ts:24`), so cover it by name. Codex workers with a row are already checked. The gap is the fall-through after the row is gone.

`crew/reservations.ts:88` is reached only through `recoverWorkerLaunch`, `observeReservedWorker` and `sampleReservedWorker`, which only tests call. Remove them first, so no cause is built for a path nobody runs.

The file format is permanent from this release. Phase 4 reads `endHead` and phase 5 reads `ownCommits` and `doneTasks`, so all fields ship now.

Freeze the 2.96.0 readers in this phase. Every later phase relies on them.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- A delivered worker still runs `session end` and its cleanup after release. Do not refuse those.
- A user who reopens an old worker chat on purpose gets the refusal too. A new session on the phase is the way forward.
