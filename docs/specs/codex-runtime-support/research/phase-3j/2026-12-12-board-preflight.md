# Personal preflight · 3j

## Findings that change the plan

1. The named phase files alone miss the real caller. runtime/codex/joined-crew.ts:47 rejects an unnamed request before shared policy. Exercise the private runCodexCommand entry.
2. The shared board tick test at tests/crew-managed-world-board.test.ts:100 skips registration, admission through world-schedule.ts:87 and the child restart. Keep its fast checks and add a command proof.
3. worker-record-changes.ts:26 treats another owned worker's question as unrelated drift. Qualify peer deltas by target, path, source, actor and machine. Preserve the strict release rule.
4. A board controller has no single planVersion. sessions/stamp.ts:54 can register it without a spec. Keep exact writer authorization, registration readback and exclusion on retry in paired-session.ts:168. At 240 lines this needs a small adjacent operation, not a second writer.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish run scope from choice.target.spec in crew-entry-selection.ts:32 |
| Functions | Bites | Keep board registration outside paired-session.ts:121 orchestration |
| Comments | Inert | |
| Objects | Bites | Pass plain WorkerRun to dispatch |
| Errors | Bites | Keep crew-worker-read.ts:32 pending on ambiguity |
| Boundaries | Bites | Keep paired authorization and socket recording |
| Tests | Bites | Assert the command first and count sends |
| Classes | Inert | |
| Simple design | Bites | Reuse managedPicks |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | crew/managed-world.ts owns eligibility |
| Circles | Bites | JoinedCrew composes external adapters |
| Crossing | Bites | Keep source-qualified WorkerHandle |
| Humble object | Bites | joinedSocket replaces external observations |
| Policy | Bites | W owns answer authority |
| Cohesion | Bites | Keep controller and registration together |
| Coupling | Bites | No new host import in crew |
| Screaming architecture | Inert | |
| Tests | Bites | Register through crew-tick.git.test.ts |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Controller selects, workerAuthority admits |
| OCP | Bites | world-schedule.ts pins ship per target |
| LSP | Bites | Preserve named confirmations in crew-confirmation.ts |
| ISP | Inert | |
| DIP | Bites | JoinedCrewPorts remains injected |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Board scope follows WorkerRun.spec |
| Entity | Bites | Question ID is local to the spec |
| Invariant | Bites | managed-tick.ts:91 rechecks occupancy |
| Aggregate | Bites | Keep conditional answerPlan writes |
| Cross-aggregate | Bites | Recompute after answer |
| Repository | Inert | |
| Factory | Bites | Reuse joinedDocs and sessionDoc |
| Policy | Bites | Preserve boardScope exclusions |
| Events | Inert | |
| Context | Bites | Never replay native input in joined-follow.ts |
| Translation | Bites | Match the original dispatch in worker-dispatch.ts |
| Wire | Bites | Preserve named receipts |
| Specification | Bites | Preserve verifiedSpec |
| Pure logic | Bites | Filter questions before rendering |

## Amendments

1. Bind the unnamed private request to a board controller and run.md. Reuse conditional paired registration and 3i admission, with separate run and target identity.
2. Isolate peer questions and surface qualified current decisions. Preserve W and human gates. Keep paused launches held.
3. Challenge the proposed red with owner, parked and unready candidates, lost reply and exact process restart. Verify answered work can start once without releasing any live claim.

## Defaults applied

Keep one approved execution per pass and the existing single-controller restriction. No public binding.

## Forks for you

None.
