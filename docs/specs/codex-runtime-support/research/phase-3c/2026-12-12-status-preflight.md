# Phase 3c · Status preflight · 2026-12-12

## Findings that change the plan

1. tests/crew-status-child.ts:30,35,58,85 couples the sample to mixed discovery and ignores all but the first worker. Use a typed recording CrewStatusPorts reader and individual observer fixtures. The stored run and plan must still be read from disk. No native registry.
2. crew/managed-check.ts:28–42 can return reconcile for an owned row missing a matching observer as well as an unknown start. crew/managed-status.ts:20 must describe uncertainty without guessing that the launch failed. Keep the existing kind and slot text.
3. tests/crew-status-git.ts:79–97 compares final state alone. An attempted action that failed would escape. Record target requests, worker reads and attempted control calls independently of return values, and verify unchanged refs and files. Test second-read drift separately from refusal before observation.
4. tests/real-git-allowlist.test.ts:32–45,69–75 checks registration and helper imports. tests/real-git/tripwire.ts:5–11 excludes the Git suite. Neither proves test name selection or host isolation. Keep existing registration and isolate the exact case. No guard edits.

## Clean Code against status

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Names | Bites | managed-status.ts:19–20 keeps reconcile and explains the hold. |
| Functions | Bites | Split crewStatusCase at tests/crew-status-git.ts:25 by setup, observation and assertions. |
| Comments | Inert | |
| Objects vs data | Bites | Consume CrewCheck at managed-status.ts:15. |
| Errors | Bites | Preserve Result refusals at crew-status.ts:24,83–85 per house rule 15 over throwing. |
| Boundaries | Bites | Pass only WorkerObserver at worker-control.ts:11–18. |
| Tests | Bites | Start with a failing slot explanation at managed-status.ts:20. |
| Classes | Inert | |
| Simple design | Bites | Reuse tests/crew-observer-fixture.ts:5. |

## Clean Architecture against status

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Dependency direction | Bites | Keep native reads out of crew/managed-status.ts:1–3. |
| Circles | Bites | WorkerReservation is data, managedCheck policy, crewStatusReport presentation, Git fixture infrastructure (managed-tick.ts:138). |
| Data crossing | Bites | Pass normalized sessions from runtime-claim-factories.ts:9. |
| Humble object | Bites | Keep the child as fixture composition at crew-status-child.ts:84. |
| Policy and detail | Bites | Use managed-world.ts:64–81 to reject stale plans. |
| Cohesion REP CCP CRP | Bites | Keep both setups under tests/crew-status* beside the caller at crew-entry-git.ts:15. |
| Coupling ADP SDP SAP | Bites | No reverse import into worker-control.ts:11 or dependency on a concrete registry. |
| Screaming architecture | Inert | |
| Tests outermost | Bites | No production test modes in crew-status.ts:26. |

## SOLID against status

| Rule | Verdict | Concrete consequence |
|---|---|---|
| SRP | Bites | Overseer sees report at managed-status.ts:15. Test author controls sample at crew-status-child.ts:49. |
| OCP | Bites | A second worker uses the same observer protocol at managed-check.ts:37. |
| LSP | Bites | Failed observations remain holds via worker-reconcile.ts:78–82. |
| ISP | Bites | Keep the minimal ports at crew-status.ts:20. |
| DIP | Bites | Depend on WorkerObserver at worker-control.ts:11, no control adapter. |

## DDD against status

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Language | Bites | Distinguish held capacity from verified ownership at managed-status.ts:19. |
| Entities and values | Bites | Match full handles at managed-check.ts:37. |
| Invariant owner | Bites | managed-worker-question.ts:89–101 binds the preview. |
| Aggregate boundary | Bites | Keep the run generation at worker-authority.ts:53–63. |
| Cross-aggregate consistency | Bites | Use managed-tick.ts:138–155 resampling. No cross-record writes. |
| Repository | Inert | |
| Factories | Bites | Reuse record factories at crew-status-git.ts:22. |
| Services vs policies | Bites | managed-tick-picks.ts:119–135 selects independent starts. |
| Events | Inert | |
| Bounded context | Bites | Keep typed worker evidence at worker-control.ts:11. |
| Anti-corruption layer | Bites | Record snapshot via crew-status-child.ts:57. |
| Published language | Bites | Preserve the registered preview string at crew-status-git.ts:101. |
| Specification | Inert | |
| Purity and assertions | Bites | Test managed-status.ts:15 without Git. |

## Amendments

1. Keep the first test. Use generic uncertainty wording on reconcile. Preserve current attention, wait and preview behavior. No new production type or shared dependency.
2. Refactor the test-only child into small functions. Replace managedReaders with recorded runtimeSession inputs. Retain the existing disposable Codex socket and exact command double for controller capture only. No actual installed hosts or discovery. Keep isolated local Git and existing checks. Use explicit recorded coverage, refuse unavailable evidence.
3. Check paired and uncertain rows, wrong controller and wrong plan version, pin drift on resample, exact observer calls and absence of requested actions alongside state snapshots. Preserve independent offer and negative CLI cases.
4. Run only the registered status test by exact name after auditing collection or use an isolated test harness for that function. Keep under 250 lines per file and 50 per function. No oversized file, extra outcome, mandatory extraction or pending local prerequisite found.

## Defaults applied

Preserve existing status tokens and add a short explanation for uncertain slots. Keep registry and activation for their assigned owners. Shared ledger candidate for serialized owner only, crew/reservations.ts:56–96 may normalize noncanonical bytes on read.

## Forks for you

None.
