---
date: 2026-12-21
spec-phase-at-review: 1 — Refuse replaced workers (nothing started, plan v1, v2 after the council)
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: old-gates-under-new-answers
---

# Review — old-gates-under-new-answers

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

Paths start at `skills/spec/tools/`. "Verified" means the synthesizer opened the code. Nobody ran the crew. Council seats: Linus Torvalds (LT), flight-software engineer (FS), Robert C. Martin (RM), test engineer (TE), DX professional (DX). Reviewers: principal engineer (PE), integration architect (IA), adversarial tester (AT), code quality (CQ), prior art (PA).

## Summary

The design is right and all ten readers said so: "is anyone still working?" and "did the work land?" are separate, both computed, with one stored fact and one path that clears records. All five reviewers returned fix-then-proceed.

The trouble is where the new answers meet old gates. `releaseBackground`, `canDispatch`, `appendReceipt` and the closing journal each hold their own idea of "ended" or "taken". As written, the crashed worker would be judged ended and still refused by the function that clears it. The second cluster is joins between facts: which lock an owner file describes, which launch a reservation belongs to, which commits make a phase landed. The third is rebuilding what exists: `workspaces/pass-writer.ts`, the closing journal and the lane containment check.

The file written in phase 1 is permanent, so its fields had to be settled now.

## Forks put to the user

None. No finding changed the outcome, moved scope between specs or rejected the approach.

## Resolved by the synthesizer

- **Name `LaunchReleased`.** "Replaced" is false for most closed launches. "Ended" is already the liveness word.
- **`LandedWork` instead of `Delivery`.** `delivered()` already means a merged or held PR.
- **Everything holds unless ended.** One rule for reservations, claims and rows removes three special cases, and old Claude rows still stop holding because their liveness is ended.
- **A live process wins over a settled job.** 18 of 18 finished jobs on this Mac have no process, so a live one was resumed.
- **Extend `pass-writer.ts` into the record for every lock.** A second system would give two cleaners. The record is written right after the lock, with the lock's token and inode, so it cannot describe another lock. A crash in between leaves a lock that holds.
- **Keep the `Closing worker` journal.** It holds the outcome the fact leaves out, and `ship-completed-phases` builds on it. A failed final write ends that run's pass, because nothing else can be saved to that file either.
- **Release a claim with no receipt by exact match.** The alternative, teaching `canDispatch` about liveness, would weaken a write fence.
- **Old rows with no reservation get no fact.** Nothing would read it.
- **Progress is own commits or newly done tasks.** `phaseProgress` hashes notes and questions, and startup merges move HEAD.
- **Drop the hold for commands a dead worker left running.** Only the design's edge-case table had it, no contract could express it, no incident shows it, and the next worker is told about unsaved edits. Locks keep the check because the process table already gives it.
- **A tick settles its own run and runs with no live overseer.** A live overseer settles its own.
- **PR commands join the refusal table.** A replaced babysitter could otherwise still merge.

## Findings

### From the council (applied before the reviewers ran)

| # | Finding | Severity | Signal | Verified | Raised by |
|---|---|---|---|---|---|
| C1 | The fact was written for every removal, so releasing and retaking a phase locks a session out for good (`crew/independent.ts:126,137`) | critical | consensus | yes | all five |
| C2 | Dependents waited on launch rows, which settlement removes (`crew/pick.ts:82`) | critical | consensus | yes | LT FS RM DX |
| C3 | A damaged file cannot be tied to its worker, the key is inside it | high | consensus | yes | LT FS RM DX |
| C4 | The fact was written before the last checks, so a refused removal bans a live worker | high | consensus | yes | FS TE |
| C5 | A stop after the reservation is removed strands a Codex row | high | unique-insight | yes | FS |
| C6 | A launch not started yet counted as ended | high | unique-insight | yes | LT |
| C7 | A stored outcome goes stale | high | consensus | yes | LT FS RM TE |
| C8 | A job saved as working with no process record stayed unknown. 5 of 5 blocked jobs here have none | high | unique-insight | yes, measured | TE |
| C9 | Codex facts could not say "finished, shutdown unverified" | high | consensus | yes | RM TE DX |
| C10 | Removal happens in four places with no single seam | medium | consensus | yes | LT RM TE |
| C11 | A babysitter claim cannot go through `releaseStoppedClaim` | high | unique-insight | yes | LT |
| C12 | Settlement skipped the grant and continuation handling | high | unique-insight | yes | LT |
| C13 | Close-out and settlement were two paths | medium | unique-insight | yes | DX |
| C14 | Owner files raced with `suspend`, lacked `peers` and reused nonces | high | consensus | yes | LT FS TE |
| C15 | The rule for locks with no owner file cannot be computed | medium | consensus | yes | LT FS RM |
| C16 | The layer diagram was untrue, claims would import crew in a cycle | medium | consensus | yes | FS RM |
| C17 | The 34/2/4 fixture needed phase 4 code in phase 2 | medium | consensus | yes | TE DX |
| C18 | The two-try rule was prose, `endedLaunchKey` had no fate, "delivered" was overloaded, code map empty, guide tasks missing | low | consensus | yes | RM FS DX LT |

### From the reviewers

**R1 — The gate that clears a worker refuses the dead ones.** critical · consensus (PE IA CQ) · verified. `releaseBackground` needs exactly one roster job that passes `endedJob` (`crew/background-admission.ts:171,206`), the caller to be the run's overseer (`:153`) and the same generation (`:174`). A crashed or deleted job never clears, and neither does another run's row. Split it: exact row, control and compare-and-swap stay as the fence, `Liveness` is passed in, authority for other runs is defined.

**R2 — A dead claim with no receipt blocks for good.** high · consensus (PE IA CQ) · verified. `canDispatch` refuses any claim on the phase or folder (`crew/ordinary-capacity.ts:27`), before settlement can commit and before a new worker can reach `claim take`. An offline take leaves no receipt. Release by exact match.

**R3 — Dependents can wait forever.** high · consensus (PE IA AT CQ) · verified. "Waits while a fact names it" never ends, because facts are never deleted. Introduced by the council edit. Compare the closed launch's head with the shared branch instead.

**R4 — "Landed" was weaker than today's check.** high · consensus (AT PA CQ) · verified. `recordedCommit` is the last done task in list order (`plan/docs/task-evidence.ts:7`). `crew/lane-close-out.ts:88-93,140` checks every task commit and commits after the last tick. One predicate, all commits, plus the closed head.

**R5 — A stale owner file can clear a live lock.** critical · consensus (AT CQ) · verified. `workspace.lock` is one shared name (`workspaces/coordination.ts:191`). Bind the record to the exact token and inode.

**R6 — The lock record already exists.** high · consensus (IA PA) · verified. `workspaces/pass-writer.ts:42-64`. Generalize it and remove the separate copy.

**R7 — The fact lacked fields its readers need.** high · consensus (PE IA AT CQ) · verified. No folder for the `push` rule and no usable progress. Fixed before the format ships.

**R8 — A released worker passes while its own reservation remains.** high · unique-insight (AT) · verified in the spec. Current work must exclude launches that have a fact.

**R9 — Phase 2 allows a relaunch whose receipt is refused.** high · unique-insight (CQ) · verified. `crew/launch-receipt.ts:25,66` refuses a title already listed, after the worker was sent. Replace the ended row in the same write.

**R10 — A running Claude worker with only a row held nothing.** high · unique-insight (AT) · verified in the spec. Covered by "everything holds unless ended".

**R11 — Old Codex rows with no reservation never clear.** high · unique-insight (AT) · verified. Check the thread from its id. If that fails, print a real next step.

**R12 — A missing sessions folder reads as nobody alive.** high · consensus (PE AT) · verified. `runtime/claude/job-inventory.ts:48`. Lists are complete only when the folders exist and a Claude caller sees itself.

**R13 — A stop before the last step can disable a run's tick.** high · unique-insight (IA) · verified. `crew/retirement.ts:101` matches by title, `commands/crew/tick.ts:132` gives up. Match by launch key and worker id.

**R14 — PR commands were not refused.** high · unique-insight (IA) · verified. `runtime/codex/ordinary-work.ts:82-86`.

**R15 — The closing journal holds one launch.** medium · consensus (PE PA) · verified. `crew/retirement.ts:92`. Journal kept, see above.

**R16 — The pure lock rule forgot the checker itself and a reused PID.** high · unique-insight (AT) · verified. `workspaces/interrupted-launch.ts:50-53`.

**R17 — Import cycle and a process scan per lock.** medium · consensus (IA CQ) · verified. Scan measured at about 35 ms. Leaf module, one scan per process, a failed scan still takes the lock.

**R18 — The grace period started before the send.** medium · unique-insight (CQ) · verified. `crew/background-admission.ts:73`. Use the row's `at`.

**R19 — The prune record's owner changes hands.** medium · unique-insight (AT) · verified. The child records itself when it starts running. `running.lock` is covered.

**R20 — The dead worker's child process.** high as raised (PE) · verified as a contradiction. Promise dropped, see above.

**R21 — The reservation transaction must not gather facts.** medium · unique-insight (PE) · verified. The caller builds the fact, the transaction checks and writes it.

**R22 — Three reservation functions only tests call.** low · unique-insight (IA) · verified. `crew/reservations.ts:93,98,103`. `beforeRemoval` is also set only in tests (PA).

**R23 — Undeclared narrowed decisions.** low · unique-insight (IA) · verified. `codex-runtime-support` capacity rule and `overseer-delivery` admission rule.

**R24 — Probe copies had no task, and long positional parameter lists.** low · PA, CQ · verified.

**R25 — A done phase that never landed was not offered again.** high · found in synthesis · verified. `dropFinished` (`crew/retirement.ts:43`) removes the continuation once the board says done, so nobody would merge it back.

## Rejected or unverified

- **Whether finished jobs can keep a process (IA F6).** Measured, not seen in 18 of 18. The rule order stays, the design text now matches it.
- **How often the lock race happens (AT, CQ).** Inferred. Fixed anyway, two writers under one lease is the worst outcome here.
- **Finish step 6 from the fact alone (PE preferred, PA against).** The journal stays. Recomputing the grant from a board that cannot be read would lose it.
- **`row-<run>` facts for old rows (council).** Superseded. No reader needs them.
- **Agreeing one owner with `ship-completed-phases` (PA F2).** Partly. That spec records what a release contained. The containment check here is what it can reuse, so it stays in `crew/landed-work.ts`.
