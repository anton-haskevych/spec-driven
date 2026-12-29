## Findings that change the plan

- ready/refs.ts:41-53 collapses closure before learning the requested evidence. ready/build-order.ts:52 resolves twice. ready/release-graph.ts:67 and plan/merge-proof.ts:59 also use the answer.
- commands/crew/tick-selection.ts:146 checks the next approval only for handoff. At :207 retries can skip a missing board row. Inspect review, owner, gate policy and work that only needs merge-back separately.
- commands/crew/start-check.ts:65 compares edges and handoff. plan/release-request.ts:78 compares the claimed phase and questions only. Neither identifies a changed producer that still looks ready. Phase 2's previousDelivery remains authoritative.

## Design against the caller

Keep completion and release obligations in the pure resolver, with typed facts for selection and explanation. Keep Git at placement and claim. Reuse phaseMerged and the recorded merge identities. Keep capacity and provider selection in initialPicks. A preview must never import launch code, as checked transitively by tests/module-boundaries.test.ts:66. The structural guard cannot see a false positive from empty obligations. Exercise the actual caller.

## Amendments

1. Share resolution across readiness, ordering and evidence readers. Preserve plain closure, required checks and explicit ranges.
2. Carry only affected facts across selection, placement and claim. Recheck publication, release, ownership and layout. Preserve unrelated progress.
3. Verify merge containment on the prepared checkout. Use existing cloud integration for an independent lane missing required code. Keep local edits safe.

## Defaults applied

Keep the existing non-code completion rule and avoid updating branches without a merge requirement. Use a sibling launch test as recorded in recon.

## Forks for you

None identified.
