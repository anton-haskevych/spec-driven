# Findings that change the plan

1. codex.ts:49 and runtime/codex/entry.ts:62 never reach crew control. Gate the ordinary invocation with private dependencies only. Keep public defaults closed.
2. paired-session.ts:164 checks only this actor. Require a fresh joined controller on the exact main checkout and reject competing registrations at the record write, including retries. crew-worker-read.ts:34 rejects legacy run identity.
3. crew/managed-world-offers.ts:95 and runtime/codex/world-schedule.ts:73 conflate a review hold with an execute argument. Keep explicit holds and compatibility. Carry review policy in the scoped brief at worker-start.ts:92.
4. tests/crew-shared-admission.test.ts:42–56 bypasses question routing. crew-worker.ts:101 would rediscover hosts. Real dispatch and Git registration must be observable from the same command.

## Clean Code
|Rule|Verdict|Consequence|
|---|---|---|
|Names|Bites|Use joined crew and registration as in crew-registry-read.ts:45.|
|Functions|Bites|Split orchestration from crew-entry-control.ts:175.|
|Comments|Inert| |
|Objects|Bites|Keep transport behind workerSender at crew-worker-host.ts:32.|
|Errors|Bites|Reuse restartHold at worker-restart.ts:103.|
|Boundaries|Bites|Inject recorded I/O beside InstalledMachine at crew-registry.ts:12.|
|Tests|Bites|Assert effects above crew-worker.ts:84.|
|Classes|Inert| |
|Simple design|Bites|One scheduler at managed-tick.ts:90.|

## Clean Architecture
|Rule|Verdict|Consequence|
|---|---|---|
|Dependency rule|Bites|Keep native calls outside managed-world.ts:111.|
|Circles|Bites|entry.ts:62 routes, managed-tick.ts:90 owns reservation.|
|Boundary data|Bites|ManagedChoice at managed-world-offers.ts:19.|
|Humble object|Bites|Record external transport at crew-worker-host.ts:32.|
|Policy|Bites|Use managedPicks at managed-tick-picks.ts:56.|
|Cohesion|Bites|Keep admission in crew-registry.ts:23.|
|Coupling|Bites|No reverse import into worker-restart.ts:115.|
|Discoverability|Bites|Route from entry.ts:62.|
|Tests outside|Bites|Reuse tests/git-repo.ts:17.|

## SOLID
|Rule|Verdict|Consequence|
|---|---|---|
|SRP|Bites|Separate writer registration from scheduler at paired-session.ts:164.|
|OCP|Bites|Preserve legacy offers at managed-world-offers.ts:95.|
|LSP|Bites|Maintain WorkerWorld contract at crew-worker-read.ts:70.|
|ISP|Bites|No controls on status at crew-status.ts:31.|
|DIP|Bites|Use InstalledMachine and observation at crew-registry.ts:12.|

## Domain model
|Rule|Verdict|Consequence|
|---|---|---|
|Language|Bites|Distinguish shipping and argument at worker-start.ts:75.|
|Identity|Bites|Keep generation at crew-registry-read.ts:118.|
|Invariants|Bites|Check plan inside paired-session.ts:164.|
|Aggregate|Bites|Keep reservation under managed-tick.ts:95.|
|Cross aggregate|Bites|Hold on registration uncertainty at paired-session.ts:181.|
|Repository|Bites|Use singleRun at crew-worker-read.ts:34.|
|Factories|Bites|Reuse run-state.ts:70.|
|Domain services|Bites|managedCheck at managed-tick.ts:140.|
|Events|Inert| |
|Context|Bites|Keep worker-dispatch.ts:37 native.|
|Translation|Bites|Use crew-confirmation.ts:78.|
|Wire language|Bites|Retain worker-start.ts:95 input.|
|Specification|Bites|Reuse verifiedSpec at managed-world.ts:64.|
|Pure checks|Bites|Derive candidate identities from joined state at managed-world.ts:120.|

## Amendments and guard gaps

1. Add private JoinedCrewPorts at the native command boundary. Resolve enrolled participation before host reads. Use exact current controller input, paired notice and authorized registration and exclusive one-spec run creation. No auto mode, takeover or implicit approval.
2. Derive candidates from joined plan and linked worktrees, apply managedCheck and revalidate through controlCrew and installed worker lifecycle. Reconstruct recovery from the reservation before any fresh pick. Keep status read-only.
3. Exercise real Git registration with recorded native inputs. The fast tripwire at tests/real-git/tripwire.ts:4 excludes Git cases. Run them explicitly. Require duplicate, unsupported, lost acknowledgement and held shipping cases.

## Defaults applied

Use an existing linked lane and one held scheduling pass. Preserve the registered controller and reservation on uncertainty.

## Forks for you

None.
