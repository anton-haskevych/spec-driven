# Code Map — Dead workers never block

Load-bearing files this spec depends on or introduces. Only list files a new agent
needs to know exist to navigate the code — not every file that's touched.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/crew/launch-released.ts` | The fact that a crew launch was closed: its file, written once | 1 |
| `skills/spec/tools/crew/build-launch-released.ts` | Heads, own commits and done tasks of a closed launch | 1 |
| `skills/spec/tools/crew/released-refusal.ts` | The table: which command a closed launch refuses | 1 |
| `skills/spec/tools/crew/write-command.ts` | What a command changes, from its arguments | 1 |
| `skills/spec/tools/crew/ownership-check.ts` | The check every entry point passes to the writer | 1 |
| `skills/spec/tools/runtime/liveness.ts` | Pure answer: running, ended or unknown | 2 |
| `skills/spec/tools/runtime/worker-readings.ts` | The port: what each host says about its workers | 2 |
| `skills/spec/tools/runtime/claude/workers.ts` | Reads the Claude job and session folders | 2 |
| `skills/spec/tools/crew/worker-facts.ts` | Which reading belongs to which record | 2 |
| `skills/spec/tools/crew/gather-liveness.ts` | Loads the readings and checks the Claude home | 2 |
| `skills/spec/tools/crew/holds.ts` | The one list of what occupies work | 2 |
| `skills/spec/tools/crew/held-work.ts` | Every crew reader asks here for holds and waiting dependents | 2 |
| `skills/spec/tools/commands/crew/not-offered.ts` | Names why the picker dropped the asked phase | 2 |
| `skills/spec/tools/workspaces/abandoned-lock.ts` | Who made a lock, whether it is abandoned, and clearing it | 3 |
| `skills/spec/tools/workspaces/lease-admission.ts` | Who may enter: conflicts between locks, and the reason for a refusal | 3 |
| `skills/spec/tools/crew/landed-work.ts` | Whether work reached the shared branch, and what dependents wait on | 4 |
| `skills/spec/tools/crew/settle-launch.ts` | The one path that closes an ended launch | 4 |
| `skills/spec/tools/commands/crew/settle-other-runs.ts` | Settles runs whose overseer is gone | 4 |
| `skills/spec/tools/crew/settle-claims.ts` | Frees claims and reservations of ended ordinary sessions | 4 |
| `skills/spec/tools/crew/claim-evidence.ts` | Evidence for `claimStatus` where the session list cannot judge | 4 |
| `skills/spec/tools/crew/claim-state.ts` | Whether a reserved worker holds, released or never took its claim | 4 |
| `skills/spec/tools/crew/lost-reply.ts` | Finds the worker of a launch whose reply was lost | 4 |
| `skills/spec/tools/crew/attempts.ts` | Counts tries without progress | 5 |
| `skills/spec/tools/crew/closed-work.ts` | What closed launches say about starting a phase again. Every caller of the picker passes it | 5 |
| `skills/spec/tools/crew/left-work.ts` | What the next worker is told, and who stays out of leftover edits | 5 |
| `skills/spec/tools/tests/restart-fixture.ts` | Real ticks and launches up to `claude --bg`, with workers that die on demand | 5 |
| `skills/spec/tools/tests/crew-unsent.ts` | Launches that stopped before their first message, from a process that exits | 6 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/crew/reservation-transaction.ts` | Every reservation removal passes here with its cause. The fact is written under the file lock | |
| `skills/spec/tools/crew/independent.ts` | Ordinary sessions hold reservations too | |
| `skills/spec/tools/runtime/legacy-writer.ts` | Door for Claude writes | |
| `skills/spec/tools/runtime/codex/ordinary-work.ts` | Door for Codex writes | |
| `skills/spec/tools/crew/pick.ts` | `openLaneAhead` is the only gate before a dependent phase | |
| `skills/spec/tools/commands/crew/targeted-launch.ts` | Holds and waiting dependents arrive apart. Every refusal has a reason | |
| `skills/spec/tools/commands/crew/tick-settle.ts` | The tick's closing loop and its lines (was `tick-retire.ts`) | |
| `skills/spec/tools/crew/retirement.ts` | Finishes the run file: row, grant, continuation | |
| `skills/spec/tools/workspaces/coordination.ts` | Locks, including `suspend` | |
| `skills/spec/tools/crew/background-admission.ts` | `releaseBackground` has its own test for "ended". Split in phase 4 | |
| `skills/spec/tools/crew/ordinary-capacity.ts` | `canDispatch` refuses any claim on the phase or folder | |
| `skills/spec/tools/trees/acquire.ts` | Makes a deleted lane folder again from its own branch | |
| `skills/spec/tools/crew/launch-receipt.ts` | Replaces ended rows chosen before the send | |
| `skills/spec/tools/crew/launch-recovery.ts` | Releases or confirms launches that have no worker to judge | `decision-launch-repairs-that-stay.md` |
| `skills/spec/tools/crew/launch-withdrawal.ts` | Proof that a launch was never sent | `decision-launch-repairs-that-stay.md` |
| `skills/spec/tools/crew/shared-lane.ts` | Whether a phase may start on files another lane changed (was `lane-close-out.ts`) | |
| `skills/spec/tools/workspaces/interrupted-launch.ts` | Existing proof that a launcher is gone | |
| `skills/spec/tools/trees/prune-background.ts` | Cleanup record, compared as exact text by older versions. Its owner is recorded beside it | |

## External references

-
