# Phase 4 eligibility council (2026-12-26)

Scope covers code selection, dependency resolution and completion across plan sources.
The domain architect traced callers and inward dependencies. The migration reviewer checked compatibility and maintainability. The crew safety reviewer checked failure modes, clean code and test blind spots. They read the adjacent recon and preflight after tracing source independently.

## Verdicts

| Question | Domain | Migration | Crew safety |
|---|---|---|---|
| What counts? | Index named consumers | Keep both sources equivalent | Check question propagation too |
| What remains independent? | Release evidence | Named work after closure | Delivery and ownership |
| Missing proof | Fresh cross-spec waits | Readiness after ticks | Actual launches and the tick report |

## Adopted

| Change | Evidence at the starting commit |
|---|---|
| Project open consumers from files and current board, excluding whole references as demand. Preserve unreadable plan protection. | Domain and migration. plan/wait-graph.ts:19 skips committed files. sync/live-policy.ts:37 has them. plan/ops/live.ts:40 only checks changes to the producer. |
| Count actual implicit waits too. Retain both open branches of setup → code → ask when code skips setup. Compare after ticks. | Migration and domain. plan/file-obligations.ts:15 retains only the nearest open predecessor. |
| Apply the same selection to resume and the automatic fallback. Allow only named residual work from inferred closure. | Domain and migration. context/packs.ts:69,111 and commands/context.ts:67,165. |
| Account for unresolved card targets, named coverage and actual release stage. | Domain. cards/attention.ts:21 flattens away missing references. |
| Keep both delivery tests, check gates without question documents too, distinguish non-blocking work from unanswered questions. Report after the transactional finish. Read status after a background finish. | All three. crew/completion.ts:73–95, commands/crew/crew-board.ts:185, commands/crew/background-ticks.ts:91. |
| Exercise the real picker on mixed phases with an independent launch check. Cover whole versus named question holds and test a real tick. | Safety. commands/crew/tick-selection.ts:190, tests/simulator/plan.ts:48 and tests/tick-crew.test.ts:185. |

## Not adopted, and why

No stored provenance for implicit wait edges. A check with an open consumer holds whether the wait was explicit or a consequence of file order. Preserve the same effective waits on both sides of join. Explicit kinds and release evidence keep their existing format.
