# Phase 1 — Refuse replaced workers

**Goal:** a worker whose launch was released can no longer claim, tick, hand off or merge back.

**Outcome:** a late worker cannot take over or change work that was given to someone else · one small file per launch and one extra check on worker writes · low risk, sessions outside a crew see no change.

**Files to touch:**
- `skills/spec/tools/crew/launch-replaced.ts` (new)
- `skills/spec/tools/crew/background-admission.ts`, `crew/reservations.ts`
- `skills/spec/tools/runtime/legacy-writer.ts`, `crew/pickup.ts`, `crew/independent.ts`
- `skills/spec/tools/runtime/codex/ordinary-work.ts`, `runtime/codex/worker-message.ts`
- `skills/spec/tools/tests/runtime-legacy-readers.git.test.ts` and new frozen readers

## Implementation guidance

Read technical.md → *LaunchReplaced* and *Ownership check*. Start with a failing replay of the hole: remove a row, then let its worker claim. Today it becomes an independent session (`crew/independent.ts:108`).

Write the fact in every place a reservation is removed, before the removal, using the exact row. The filename hashes folder, branch and head, so it cannot be computed later. Existing release paths keep their conditions here. This phase adds the fact and the refusal, and frees nothing new.

Claude commands pass through one door in `runtime/legacy-writer.ts`. Put the check there and repeat it inside the lease. `--take-over` skips the pickup check today because of its argument count (`crew/pickup.ts:24`), so cover it by name. Codex workers with a row are already checked. The gap is the fall-through after the row is gone.

Freeze the 2.96.0 readers in this phase. Every later phase relies on them.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- A delivered worker still runs `session end` and its cleanup after release. Do not refuse those.
- A user who reopens an old worker chat on purpose gets the refusal too. A new session on the phase is the way forward.
