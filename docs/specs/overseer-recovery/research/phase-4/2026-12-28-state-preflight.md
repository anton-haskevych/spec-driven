# Project state preflight

## Findings that change the plan

- sync/fetch.ts:74–79 discards successful worker observations on fetch failure. sync/cloud-tips.ts:30–35 has no per-branch clock. tests/sync-round.test.ts:282 assumes an unwatched branch was read. A newer project timestamp cannot prove presence.
- crew/actions/carry-cloud.ts:137 uses open tasks after a scoped send. The local overlay of another session can survive it. The simulator alone misses commands/crew/cloud-ports.ts:96.
- plan/revision/publication.ts:24,50,67 and save.ts:75 treat all origins alike. commands/plan.ts:38 already uses the current store. There is no clone call here to delete.

## Clean architecture, SOLID, domain and code

record/ref.ts:51 owns verified local objects. record/read.ts:42 owns read reuse and fallback. Keep the distinct authority of remote evidence, local work and storage. sync/round.ts:50 owns persistence under the existing lease. Keep per-branch observations additive under hub/schema.ts:4. The crew receives phases, never a storage selector. tests/runtime-boundaries.test.ts:12 checks imports, so exercise the actual decisions through callers.

## Amendments

1. List before transfer. Reuse a matching confirmed view without marking a fetch, verify objects before moving refs and retain explicit timeouts. The absent-board test alone cannot detect a second listing or a shallow fetch. Cover an exact cold SHA and warm hit too.
2. Carry watched absence through a successful listing, independently of board transfer and provider status. Extract the provider cases from the oversized round test before extending it.
3. Use readPlansAt for ordinary crew decisions, a published observation for final credit, and preserve known seals during failure. Retain explicit clone diagnostics.
4. Keep existing review entry and commit builder. Bind the publication to a validated destination and observed branch base. Compare scoped files when local commits differ, keep the lease and leave unrelated commits in place. Exercise with the isolated origin. Preserve phase 3 ownership of revision and receipt code.

## Defaults applied

Use the existing hub migration path for branch observations and a bounded first history transfer.

## Forks for you

None.
