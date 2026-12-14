# 3gc · Owner preflight

## Findings that change the plan

1. crew-confirmation.ts:72 and worker-dispatch.ts:188 couple dispatch to the reply. Pin the original verified request to enrollment. Give each assignment its own immutable dispatch record. Keep historical and receipt-only paths separate.
2. runtime/writer-state.ts:41–50 refuses active crews. The test's lease-only writer in tests/crew-worker-publication.ts:39 conceals this. Account only for the exact live owner during scoped verification. Leave ordinary checks and transitions unchanged.
3. commands/managed-progress.ts:175 requires published code before ticking. Verify the code prefix before the final send. Keep the task, note, branch, registration deletion and mirror readbacks separate.
4. crew/reservations.ts:151–163 can remove the worker before joined-follow.ts:144 seals closure. Persist the verified archive under the final fence before removal, reconcile only matching evidence.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions | Bites | Use run for joined scheduling. Keep legacy confirmation in crew-entry-control.ts. |
| Comments, classes | Inert | |
| Objects, data | Bites | WorkerHandle identifies the exact reservation. |
| Errors | Bites | Preserve pending in joined-selection.ts on drift. |
| Boundaries, tests | Bites | First frame via runCodexCommand. Observe both releases. |
| Simple design | Bites | Reuse pinWorkerControl. |

## Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency, circles | Bites | Host reads in joined-controller, decisions in crew. |
| Plain data, humble objects | Bites | Use qualifiedSend and observeWorker for wire evidence. |
| Policy, detail | Bites | Keep managedPicks and managedBoard authoritative. |
| Cohesion, coupling | Bites | Keep release policy independent of native capture. |
| Discoverability, tests | Bites | Reuse joined test registration. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Separate controller admission from worker progress. |
| OCP | Bites | Keep later ship automation outside joined scheduling. |
| LSP | Bites | Delivery never grants execution in crew-worker.ts. |
| ISP | Bites | Narrow worker evidence to the owned turn. |
| DIP | Bites | Keep native reads behind existing worker ports. |

## Domain model

| Rule | Verdict | Consequence |
|---|---|---|
| Language, values | Bites | A dispatch has its own identity within WorkerRun. |
| Invariants, aggregates | Bites | Preserve reservations until verified archive. |
| Cross-aggregate, repository | Bites | Verify origin and local mirrors separately in releasePublished. |
| Factories | Bites | Retain typed phaseDoc fixtures. |
| Services, policies | Bites | Use managed progress and shared release. |
| Events | Inert | |
| Contexts, adapters, wire | Bites | Keep socket shape outside crew. |
| Specification, purity | Bites | Compare exact scope before effects. |

## Amendments

Use the registered first-frame assertion. Replace the joined fixture's manual completion with scoped application calls. Check the record after each effect. The Git tripwire excludes Git tests and cannot detect host discovery. Audit both paths and preserve the writer preload.

## Defaults applied

Exercise the existing joined per-group publication path under the private binding. Keep unsupported lane cleanup held.

## Forks for you

None.
