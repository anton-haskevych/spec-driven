# Phase 3d · INT5 owner preflight

## Findings that change the plan

1. The phase file stops at dispatch. The direct caller, lifecycle and scheduler each rebuild the port (runtime/codex/crew-worker.ts:55–58, worker-lifecycle.ts:30–40, world-schedule.ts:82–89). Preserve method receivers at each boundary. The normal crew-entry-control.ts:307 and worker-schedule.ts:10 need no change.
2. The typed failure at worker-start.ts:51,200 must survive crew/managed-tick.ts:96–104 and worker-lifecycle.ts:43. Keep the unconfirmed stop, reconcile outcome and occupied slot. Thrown calls and mismatched handles remain uncertain. No displayed native errors.
3. tests/crew-worker-lifecycle-git.ts:412 and tests/worker-proof-fixture.ts:27–54 bypass the normal fixture host. Preserve a supplied observation there too. Only scoped recording fixtures opt in. No installed provider at crew-registry.ts:8–13.
4. tests/real-git/tripwire.ts:5–19 covers Git only. The registry consumes observations at crew-registry-capacity.ts:175–202. Never reach its live roster or the writer-host installation path. Recheck all test effects separately.

## Clean Code against forwarding

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Retain observeDelegation throughout |
| Functions | Bites | Keep worker-lifecycle.start small, no new policy in crewWorkerPass |
| Comments | Inert | |
| Objects vs data | Bites | Bind methods on the supplied codex object |
| Errors | Bites | Result values per principles §15 take precedence over exceptions in attempt |
| Boundaries | Bites | WorkerStartPorts owns the native contract |
| Tests | Bites | Red through workerPassFixture before wiring |
| Classes | Inert | |
| Simple design | Bites | Leave scheduleWorkers intact |

## Clean Architecture against forwarding

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | managedTick imports no adapter |
| Circles | Bites | WorkerStartPorts stays outside crew policy |
| Plain data | Bites | Attempt carries a normalized reason |
| Humble object | Bites | Inject Host observation |
| Policy vs detail | Bites | qualified alone decides admission |
| Cohesion REP CCP CRP | Bites | Keep delegation with start transport |
| Coupling ADP SDP SAP | Bites | Use existing CrewEntryPorts types |
| Screaming architecture | Inert | |
| Tests outermost | Bites | Only fixtures supply positive capability |

## SOLID against forwarding

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Controller approves, adapter verifies, tick retains |
| OCP | Bites | A future installed reader can implement Host |
| LSP | Bites | Missing observer cannot silently admit execute |
| ISP | Bites | Receipt wrapper needs no observation |
| DIP | Bites | Keep the existing startOwned port |

## DDD against forwarding

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Owned describes the verified turn only |
| Entity vs value | Bites | Preserve reservation identity through attempt |
| Invariants | Bites | workerAuthority owns leased admission |
| Aggregate | Bites | Only recoverWorkerLaunch changes saved state |
| Cross-aggregate | Inert | |
| Repository | Inert | |
| Factories | Bites | Extend workerPassFixture with typed injection |
| Services vs policy | Bites | No duplicate managedPicks |
| Events | Inert | |
| Context and kernel | Bites | No host policy in managed-tick |
| Anti-corruption | Bites | qualified normalizes provider failure |
| Published language | Bites | Keep deliveryInput and Crew footer |
| Specification | Inert | |
| Pure assertions | Bites | Compare exact observed challenge to recorded delivery |

## Amendments

1. Forward optional observeDelegation along the private Host and ProofHost paths through runWorkerLifecycle and scheduleWorld with the original receiver. Keep receipt dispatch isolated and installed composition pending. Touch oversized wrappers only for necessary forwarding, no new decisions there. Align handoff.md:203 with execute.md:210.
2. Keep the explicit failure reason on unconfirmed attempts and surface it for a single matching reconcile attempt. Preserve lease, owner, cancellation, submitted turn and recovery checks. Generic fallback for ambiguous results.
3. Exercise one qualified pass, missing and insufficient evidence, changed authority, and replay through the actual composed ports. Use the real registry with injected observations. Restrict Git runs to audited names. Adapt only scoped positives including the separate proof double. Leave live proof unrun.

## Defaults applied

Use the incoming minimum of three independent reviewers after recon. No new policy, wire schema or fixture default for unscoped turns. No ledger edits under this assignment.

## Forks for you

None.
