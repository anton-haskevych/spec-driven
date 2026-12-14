# Phase 2t owner preflight

## Findings that change the plan

1. Plain merge-back also runs before coding (execute.md:55). Preserve local-only preparation. Use the existing explicit publish-lane request for the whole permitted finish. No reply or caller-provided gate proof.
2. A successful preparation invalidates board-invocation.ts:80. Reacquire the writer and compare scope, claim, registration, command mapping and original turn with the expected new head. Do not broaden the old binding.
3. managed-lane-git.ts:113 discards the failure class. Permit fresh preparation only for a proven atomic stale spec lease and unchanged other tips. Retain uncertain attempts. Test a real competing commit and a policy rejection separately.
4. commands/handoff-release.ts:102 may see the origin claim gone. Resolve the original attempt before current target discovery. Reuse scoped-release.ts:16 and exact registration child checks. Correct the release fault switch in tests.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names and functions | Bites | Separate preparation from publication and close in lane-request.ts |
| Comments | Bites | Explain only the non-obvious stale proof |
| Data and objects | Bites | Keep PreparedLane and CheckedLane |
| Errors | Bites | Keep Result and fail closed on ambiguous output |
| Boundaries | Bites | Parse push porcelain outside the runner |
| Tests | Bites | First assert observable close through coordination-request.ts:194 |
| Classes | Inert | |
| Simple design | Bites | Share scoped-release.ts with 2s |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency direction | Bites | publish owns leases and Git facts |
| Circles | Bites | Native evidence stays in runtime/codex |
| Crossing | Bites | Use LaneRequest values |
| Humble edge | Bites | Keep the runner as external boundary |
| Policy | Bites | Keep laneGates tied to main |
| Cohesion | Bites | Extract retry interpretation beside managed-lane-git.ts |
| Coupling | Bites | Avoid reverse runtime imports in publish |
| Discoverability | Bites | Keep lane names |
| Tests | Bites | Real disposable origin via reviewed-lane-fixture.ts |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Writer supplies evidence, Git verifies refs |
| OCP | Bites | New scoped path retains historical readers |
| LSP | Bites | No success variant for uncertainty |
| ISP | Bites | Reuse Selection for release |
| DIP | Bites | Keep LaneReaders injected |

## Domain rules

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Separate landed and released |
| Identity | Bites | Pin original claim and actor |
| Invariants | Bites | Keep laneScope and verifyLaneOwner |
| Aggregate | Bites | Reserve under workspace lease |
| Across records | Bites | Verify exact board child and mirror after send |
| Repository | Bites | Reuse laneAttemptFile |
| Factories | Bites | Extend laneFixture |
| Policies | Bites | Preserve done check in release-check.ts:60 |
| Events | Inert | |
| Context | Bites | No PR authority |
| Translation | Bites | Native binding stays at edge |
| Published language | Bites | No visible internal digest |

## Amendments and defaults

Apply all four findings. The first test stands. A retry must rerun trusted gates on the rebuilt tree and retain evidence of the rejected attempt. Hold a missing receipt. Use existing claim and registration scope. No product forks.
