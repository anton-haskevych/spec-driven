# Personal preflight for 3ga

## Findings that change the plan

1. commands/crew/launch-session.ts:52–72 and launch/background.ts:30–34 require two stages. Reserve before placement. Bind the real checkout before sending and keep an uncertain receipt until exact reconciliation. A short job ID grants no native turn.
2. crew/managed-run-capacity.ts:19–24 can lose the machine lease after refresh. Compose the write fence with workspace verification at crew/reservations.ts:79–90.
3. runtime/codex/crew-registry-read.ts:116–165 and crew-entry-control.ts:96–108 couple durable identity to a changing census. Keep immutable run, machine, source and local registration evidence. Recheck mutable work for admission independently.
4. tests/crew-status-child.ts:119 and tests/crew-tick-fast.ts:35 replace critical evidence. Record external reads and sends only. The fast tripwire sees Git, while tests/writer-readiness-preload.ts:10–27 guards nested discovery for the writer tests. Preserve both unchanged.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions, commands and queries | Bites | Separate machine read from enrollment at managed-run-capacity.ts:10 |
| Comments, classes | Inert | |
| Data, errors and boundaries | Bites | Preserve Result refusals from reservations.ts:63 |
| Tests and simple design | Bites | One launch invariant through both callers at launch-session.ts:40 |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency, circles, plain data and humble adapters | Bites | crew/worker-authority.ts:137 owns counting. Keep native reads outside |
| Policy, cohesion, coupling, naming | Bites | Shared crew module beside managed-run-capacity.ts:10, no runtime imports into policy |
| Outermost tests | Bites | Record native I/O in tests/crew-capacity-fixture.ts:36 |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Scheduler at managed-tick.ts:90 leaves storage to the lease owner |
| OCP, LSP | Bites | Treat manual and managed requests equally in reservations.ts:103 |
| ISP, DIP | Bites | Supply observations through the existing registry port at crew-registry-read.ts:36 |

## Domain design

| Rule | Verdict | Consequence |
|---|---|---|
| Language, entity, value, wire and adapter | Bites | sessions/agents.ts:13–24 keeps job and session identities distinct |
| Aggregate, repository and invariant | Bites | reservations-document.ts:48 owns local workers. Technical §Shared worker admission requires synchronous cross-repository serialization |
| Factories, policies, shared kernel, specification and pure assertions | Bites | Test accountCapacity at worker-authority.ts:137 with typed jobs |
| Domain events | Inert | |

## Amendments

1. Durable machine index with canonical repository and source identities. Require explicit reconciled enrollment or verified drain before activation. Fail closed on loss. Read the actual participant files under both leases before committing.
2. Keep dynamic participation outside stable worker identity. Join exact qualified evidence, validate legacy run files and preserve ambiguity. Use a shared reader for registry, status and admission.
3. Exercise the relaunch, a real two-repository race, lock loss, changed membership, restart and unverified sources. Verify registered Git coverage separately from historical mixed-host labs.

## Defaults applied

Keep enrollment additive until verified drain. Missing enrollment requires reconciliation.

## Forks for you

None.
