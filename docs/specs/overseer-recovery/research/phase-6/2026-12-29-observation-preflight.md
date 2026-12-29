## Findings that change the plan

The base still calls sendFirst for preview in commands/plan.ts:46, despite the documented phase 3 contract. Limit it to apply without changing enrollment or revision authority. proposed-readiness.ts:27 bypasses the review flag from plan/state-source.ts, which board/lanes.ts:141 tests against explicit false. Keep the evidence from the observed board including questions.

## Clean Code, Clean Architecture, SOLID and domain ownership

Only the two launching callers supply real preconditions. Separate liveness and identity from closing, messages and placement. Preserve provider lookup and the second identity check in crew/worker-ports.ts:65. Separate the fresh board observer at tick-crew.ts:57 from scheduling. That file is 244 lines. Move code out before adding anything.
Use the existing selection rules, typed outcomes and a final renderer. Keep the published view distinct from proposals. A read adapter should not depend on core/git-seams.ts:5 to start a sender.

## Amendments

1. Test placement access at preview and status. Share one folder lookup per pass.
2. Reuse the observation across the plan and its explanation. Inspect reference metadata before narrowing expansion. Test unrelated input, incoming waits and full queries.
3. Compare real show and proposed recommendations with review absent and present. Protect both hosts and shared guidance against implicit saves.
4. Check actual initialization for help and reads. Defer unused construction through the existing table. Keep old clone diagnostics and startup checks.

## Defaults applied

Retain command text and local checkout precedence. Use existing fixtures and focused boundary checks.

## Forks for you

None.
