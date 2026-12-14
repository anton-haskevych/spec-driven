# Personal preflight · 3h · 2026-12-12

## Findings that change the plan

1. The phase starts at shared wait, check and tick. The missing caller is runtime/codex/joined-crew.ts:64–82. Keep policy in crew and wire the adapter to existing ownership and process proof.
2. crew-controller-record.ts:34–35 needs a narrow exception for the verified execution registration on follow-up. Fresh registration must still reject competition. Verify the original qualified input and question against the saved dispatch before acting.
3. worker-publication.ts:100–124 consumes legacy evidence. release-decision.ts:72–90 saves an attempt. Bind a verified 2o result to its exact intent, child and release readback. Preserve W history and reject unrelated drift.
4. crew/crew-line.ts:11–24 defaults missing fields. Require a single exact final footer matching the published commit for this path. worker-observe.ts:102–120 rejects later turns. Keep the separate installed multi-turn gap visible.
5. tests/real-git/tripwire.ts:4–13 excludes Git tests and cannot catch host commands. Use explicit isolated Git registration plus audit of subprocess runners. Keep recording guard 850ef0a7 unchanged.

## Clean code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Name the joined follow-up separately from joined-selection.ts:74 |
| Functions | Bites | Split joined-crew.ts:40 before adding control |
| Comments | Bites | Explain the original turn pin at worker-dispatch.ts:162 |
| Data | Bites | Pass WorkerHandle at worker-trial.ts:33 |
| Errors | Bites | Use pending from crew-worker-read.ts:31 |
| Boundaries | Bites | Extend tests/crew-joined-socket.ts:32 |
| Tests | Bites | Verify the first red in the real command |
| Classes | Inert | |
| Simple design | Bites | One scheduler at crew/managed-tick.ts:187 |

## Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | crew/managed-check.ts:36 continues to consume observations |
| Circles | Bites | Host follow-up composes crew policy and external I/O |
| Data crossing | Bites | WorkerObservation remains plain |
| Humble object | Bites | Use process reads at worker-processes.ts:184 |
| Policy | Bites | W owns deadlines at crew/intervention.ts:7 |
| Cohesion | Bites | Keep result checking beside worker-publication.ts:94 |
| Coupling | Bites | Use type imports for JoinedCrewPorts |
| Discoverability | Bites | Place joined follow-up next to joined-crew.ts |
| Tests | Bites | Register beside tests/crew-tick.git.test.ts:34 |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Controller verifies, worker releases in commands/handoff-release.ts:67 |
| OCP | Bites | Keep legacy worker-trial.ts:72 evidence intact |
| LSP | Bites | Missing process evidence still holds |
| ISP | Bites | Only external notification, time, authority, process and archive ports |
| DIP | Bites | WorkerObserver feeds crew/managed-check.ts:36 |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Separate released claim and closed slot |
| Identity | Bites | Pin worker-dispatch.ts:162 handle |
| Invariants | Bites | crew/reservations.ts:185 owns removal |
| Aggregate | Bites | Preserve run identity |
| Cross aggregate | Bites | Reconcile refs before archive |
| Repository | Inert | |
| Factories | Bites | Extend tests/crew-joined-socket.ts:32 |
| Services | Bites | Reuse managedWait and managedTick |
| Events | Inert | |
| Context | Bites | Keep release evidence separate from decisions |
| Translation | Bites | WorkerReads decodes native observations |
| Wire | Bites | Validate the complete crew line |
| Specification | Inert | |
| Purity | Bites | Test footer parsing without Git |

## Amendments

- Route only the confirmed original worker to a joined follow-up. Perform bounded wait and an observation-only tick with W, preserving capacity. No change to status authority.
- Exercise real publication and requestRelease with recorded external host choices. Require exact final release evidence, per-group refs, clean board and checkout, no outstanding question and the verified dispatch before 3f archive. Test adverse reads.
- Reconstruct the caller from durable records after close. Require fresh scheduler confirmation. Keep the run and registration stable. Test second close too.

## Defaults applied

Use existing per-group private file-origin support. Hold unsupported spec-branch merges. Keep fresh approval per refill.

## Forks for you

None.
