# Phase 3 persona council on the plan (2026-12-28)

Scope covers review corrections competing with work and surviving lost answers.
Architecture reviewed ownership and layers. Concurrency reviewed races and failure modes. Durability reviewed identity, clean code and test coverage.
Inputs were the code, phase and adjacent recon and preflight. Opinions only.

## Verdicts

| Question | Architecture | Concurrency | Durability |
| --- | --- | --- | --- |
| Shared workflow | Amend overlay | Amend admission | Tighten proof |
| First test | Ordinary tick and child commit | Keep competing move | Preserve gate and IDs |

## Adopted

| Change | Evidence |
| --- | --- |
| decideRevision takes plan facts. Move task allocation and preference validation into leaves. Render structured incoming refs only for users. Keep new diff fields optional. | Architecture, revision/history.ts imports and sessions/news-rules.ts:201 |
| Check scoped pending intents including unreplayable ones. Never write the overlay. | Architecture and concurrency, record/with-unsent.ts:10 |
| Publish absent-only claim markers in the same atomic change. Recognize exact markers in the claim adapter, including after a crash. Preserve replacements by lease. Compare selected work with live facts in both post-take paths. | Concurrency, claims/claim-store.ts:41 and plan/release-request.ts:52 |
| Bind destination, outputs, ordered proposal and base. Check scoped history before replanning on every new tip. Preserve legacy positive receipts. Separate accepted commit from later edits and checkout. | Durability, revision/publication.ts:19 and record/git-history.ts:26 |
| Race an ordinary completion with a phase 2 addition. Assert parent, evidence, gate, IDs and version. Keep a conflicting move, a contradictory deadline, interrupted claim cleanup, lost reply, later identical addition and unavailable history. | All, tests/plan-revision.test.ts:37,146 |

## Not adopted, and why

Use an isolated runner for later document pushes. The project gate reserves real Git runs for named tests. A legacy client cannot acquire new admission behavior through a payload. Keep its existing occupied-claim behavior.
