---
date: 2026-12-21
wave: 2
lens: implementation
slug: proof-and-consumers
brief: product-brief.md
---

# Recon Wave 2 — Proof of death, locks, late workers, old repairs

*Source of record — do not edit. Distilled into the spec by `/spec create`.* Paths start at `skills/spec/tools/`. Four agents read code and tests. Lines marked ✓ were reread by the author. Nothing here was executed.

## Verified

### Proof of death
- Claude: `endedJob` (`sessions/agents.ts:32`) needs a settled job state. `runtime/claude/job-inventory.ts:50-56` ✓ upgrades a job to working when its process lives and never downgrades it, so a crashed job stays out forever. Best reusable proof is `sessions/live.ts:92` with `sessions/proc-starts.ts:42-87` (process gone, or a different start time). `sessions/capacity-roster.ts:42` says a missing PID alone proves nothing.
- Codex: an unloaded thread decodes to success with no session (`runtime/codex/decode.ts:52` ✓) and the scan still reports complete coverage (`scan.ts:44-56` ✓). **Absence is not death.** Positive proof is `inspect` in `worker-status.ts:67`: finished last turn, history and shutdown, for an owned row.
- `worker-capacity.ts:7` returns an empty list both for "daemon down" and "none stopped".
- Claim take, board, place and prune read only Claude session files.
- Take-over refuses an unknown holder even with `--take-over` (`commands/claim.ts:79` ✓), although the refusal suggests it.
- One malformed job folder, session file or crew record fails the whole inventory (`job-inventory.ts:24-37`, `sessions/live.ts:111`, `crew/machine-participants.ts:95`).

### Who decides "still out" today
About 25 places. Shared answer fits: `targeted-launch.ts:64,101`, `ordinary-picks.ts:31-61`, `tick-step.ts:17`, `tick-refill.ts:101`, `tick-selection.ts:163`, `ordinary-capacity.ts:66-141`, `close-out-run.ts:51,80,156`, `completion.ts:61,81`, `commands/crew/overseer.ts:136-148`, `independent.ts:90-108`, `commands/crew/check.ts:34-40`, `claims/rules.ts:40`, `commands/claim.ts:79`, `claims/live.ts:32`, `trees/find.ts:29,59,81`, `trees/prune-guard.ts:46-55`, `board/claim-index.ts:10`. Keep as write fences: `canDispatch` (`ordinary-capacity.ts:27`), the reservation transaction, `background-admission.ts:147-211`.

### Locks
- `workspace.legacy-*` stores pid and nonce, no host or start time. `workspace.lock` stores no pid. Only `retireLauncher` clears one, for bare or `prepare:` tokens (`workspaces/interrupted-launch.ts:82`).
- `spec:` scopes are also written by foreground `crew tick --spec` and `crew continue` (`crew/spec-scope.ts:30-37` ✓). A caller with no scope conflicts with any marker (`workspaces/coordination.ts:53` ✓), so one dead lock can refuse unscoped writes across the repository.
- A stopped prune leaves `running.json`, which stays "uncertain" with no way to clear it (`trees/prune-background.ts:86-88`).
- Five definitions of a dead process: `core/pid-file.ts:14`, `claims/crew-lock.ts:18`, `workspaces/publication-token.ts:8`, `workspaces/interrupted-launch.ts:48`, `crew/coordinator-process.ts:74`. `abandoned` in `interrupted-launch.ts` also checks the process group. Crew locks already reclaim themselves.
- The filesystem-monitor bypass and time limit cover only `git status --porcelain` (`core/run.ts:45-68` ✓). `trees/uncommitted.ts:7` ✓, the call that stalled, has neither. `git worktree remove` (`trees/prune.ts:121`) has neither.
- Only `page/serve.ts:50` handles SIGTERM. Lease release relies on `finally`.

### Lost reasons
`background-admission.ts:201-211` returns booleans, `tick-retire.ts:63,90` drops them, `tick.ts:163` prints "close-out changed". Same loss at `launch-session.ts:102,125`, `launch-recovery.ts:74,92`, `tick.ts:105`. One failed retirement aborts the whole tick.

### Late and replaced workers
- The launch key never reaches the worker (`crew/brief.ts:16-29`). Titles are identical across attempts.
- With a replacement row present, a late claim is refused (`independent.ts:97-107`). **With the old row removed and no replacement yet, a late worker on either host can claim as an independent session** (`crew/pickup.ts:51,68-71`, `independent.ts:108`).
- After pickup, Claude ticks, notes, merge-back and push never check ownership. Codex checks every command while its row exists.
- `endedLaunchKey` already marks a kept row whose old worker is refused. Claude only (`worker-ownership.ts:86` ✓).
- Version limits: a new key inside `reservation` or `checkout` is accepted and kept by the current reader ✓. A new worker-row key, state, top-level key or schema version rejects the whole file. A new claim key is dropped. A new run-file section survives. Older cached releases were not checked.
- No attempt count exists. "Stopped before claim" relaunches without limit outside delegated runs (`tick-step.ts:39-41` ✓).
- A successor entering a folder with unsaved edits is told nothing (`launch/place-for-launch.ts:28`). Published handoffs refuse a dirty folder (`tick-selection.ts:106` ✓), which conflicts with the brief.

### What relies on close-out proving delivery
- **Cross-lane dependents break** if closing stops proving merge-back: `waitsOnOpenLane` (`crew/pick.ts:79-91` ✓) is their only check, and `ready/ready-set.ts:46` ✓ looks only at done. Finishing a run (`completion.ts:56-86`) and the PR moment (`commands/crew/delivery.ts:33-48`) have the same gap.
- Shared-file lanes and prune check independently.

### Old repairs

| Path | Lines | Removable? |
|---|---|---|
| `crew/pruned-execution.ts` and `--verified-prune` | 88 | Yes, no other reliance. Replay in `crew-incident.ts:57-86` |
| `crew/launch-withdrawal.ts` | 21 | Yes, with launch recovery |
| `crew/launch-recovery.ts` | 95 | Mostly. Replays in `crew-worker-restart`, `crew-recovery`, `crew-ordinary-capacity` |
| `crew/launch-receipt.ts` | 72 | Partly. Normal launch uses `appendReceipt` |
| `interruptedRetirement` in `retirement.ts` | 23 | Candidate. `crew-host.test.ts:114` |
| `releaseUnplacedTab` in `independent.ts` | 13 | Candidate |
| `crew/ordinary-recovery.ts`, `claim-recovery.ts`, `pickup-evidence.ts` | 312 | **No.** Normal admission, messaging and launch evidence use them |

So the earlier estimate of about 500 removable lines was too high. Roughly 200 to 300 plus tests and guidance is realistic.

## Reuse
Process check with start time, `abandoned` for process groups, Codex `inspect`, `sessionPresence` (live, absent, unknown), `endedLaunchKey`, per-launch evidence files (`attemptFile`), exact-row transactions, `sharedLaneProblem` ancestry, `releaseStoppedClaim`.

## Must be built
One answer with a reason for rows, reservations, claims and locks. Proof for crashed Claude jobs. A Codex read that separates "could not read" from "not finished". A merge-back check for dependents, finishing and the PR moment. A lasting "this launch was replaced" fact. An "ended, not delivered" outcome. An unsaved-edits notice. An attempt count with a progress test. Settling for dead markers and stopped prune jobs. Limits on the remaining Git calls.

## Rules to respect
- `docs/specs/fast-reliable-commands/ledger/gotcha-interrupted-writer.md`: a missing reply or PID alone does not prove abandonment.
- `docs/specs/oversee-one-spec/ledger/decision-cross-lane-needs-wait-for-close-out.md`: rejected a Git call inside the picker. The new check belongs in the inputs, not the picker.
- `docs/specs/codex-runtime-support/ledger/decision-execution-capacity.md`: blocked and uncertain workers keep their slot.
- Project lessons: `principle-fault-inject-a-gatherer-that-can-say-safe`, `gotcha-remote-claims-never-read-as-done`, `gotcha-session-files-span-every-repo`, `gotcha-fast-crew-tests-use-crew-fake-deps`.
- Tests that pin today's holds and will change: `crew-ordinary-capacity:231`, `crew-capacity-restart:37`, `claim-command.git:104`, `trees-prune-background:175,210`, `crew-legacy-pr:52`, `legacy-writer:133`.

## Neighbors
- `overseer-continuity` (prep), `ship-completed-phases` (open): related. Both edit the crew tick. Phase 1 here lands first.
- `fast-reliable-crews`, `overseer-delivery`, `overseers-never-stall`, `fast-reliable-commands`: related. This work changes their holds and keeps their guarantees.
- No neighbor owns part of this change.

## Still open
None that forces a guess about where the change lives. Two choices go to the design: how the "replaced" fact is stored, and whether Claude writes after pickup check ownership.
