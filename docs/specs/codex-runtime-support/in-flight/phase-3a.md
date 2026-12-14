# Phase 3a · Numbered execution choices

## 2026-12-12 · Rank 4/36 · Group R · Private implementation verified

INT2 combined INT1 `5f8331b065f229b09581c75c26488b551f20a520` and R `1be2aef9cc3870bbf50262a0d339490f9a244883` from common base `032416c5306d688ceab7b56c54ea761f914878d6`. INT1 includes Q `1056a299a2384434594fb8cde160f41961242f81`. All 183 original plan files matched before the merge. See [recon](../research/phase-3a/2026-12-12-int2-recon.md), [preflight](../research/phase-3a/2026-12-12-int2-preflight.md) and [council](../research/phase-3a/2026-12-12-int2-council-plan.md). Two explorers and three independent reviewers completed.

### What changed

- The numbered path sent zero turns to its just-opened idle receiver. The standalone control sent one. An independent discovery double rejected the unobserved reservation itself. Revocation during refresh instead permitted one unwanted turn.
- Only the execute delivery refresh can present the exact source-qualified root at its first destination. The full snapshot still reaches the physical cwd, start, coverage and idle checks. Full eligibility precedes reservation. The active caller capture, pinned approval and selection are checked for that reserved delivery, followed by writer, assets, checkout and lease checks.
- The final host factory lives in interactive-request.ts. This refines the council's proposed location and leaves numbered-menu.ts identical to INT1. The PR caller injects the same operation with its original held approval. No new dispatch or change to the persisted single-row approval.
- A lost result without an attempt ID previously met both callers' blocked predicate. Standalone delivery also omitted its pending status on an exception after send. Both paths now retain uncertainty. Immediate execute reconciliation checks the returned ID. Later explicit recovery still requires independent receipt evidence.

### Proof

With recording doubles and file-only Git origins, 28 tests passed with 321 assertions. The fresh idle receiver got one turn. A prior occupant, competing idle root, same ID from another source, aliased start, busy root, missing start and changed approval all prevented sending. Lost turns and transport close failures retained reservations without replay. For 2, 1, 3 the first acknowledgement survived the lost second reply. Only 3 retried after reranking. The batch remained pending.

The 70 focused tests passed with 996 assertions, including host selection, duplicate destinations, deferred rows and single-use retry. Typecheck and the unchanged fast tier passed with 4,420 tests, 19,431 assertions and a silent armed Git tripwire. The guarded writer test and roster doubles matched the reviewed gate revision. Local logs and isolated registrations are in the verification clone's .git/int2 directory.

### Holds

The approved batch retries only proven unsent work within that operation. No new cross-process retry authority. The installed controller's witness loop, real terminal placement, loaded revisions, both host directions and mixed acceptance remain unverified here. Preserve pending launches until verified. Keep the original [Q and R release checks](../pr-opening.md#installed-acceptance-by-group), full pre-PR suite and earlier integration holds open. No shared activation, publication or merge-back.
