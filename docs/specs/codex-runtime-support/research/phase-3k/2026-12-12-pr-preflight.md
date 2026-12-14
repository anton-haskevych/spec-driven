# Phase 3k · owner preflight · 2026-12-12

## Findings that change the plan

1. A green board cell is a summary. board/flight-pr.ts:52–58 and board/load.ts:177 reduce external checks before display. launch/interactive-pr.ts:145–160 ignores counts, verdict and incomplete group rows. Check agreement with the detailed rollup while preserving current red and configured exclusions.
2. pr/babysit/wait-step.ts:31–41 admits prefixes and immediately settles MERGED. Neither verifies that the approved checks and review belong to the delivered full head. launch/held-pr-reader.ts:111–131 checks the commit but pr/checks/types.ts:4–28 loses that binding in normalized checks. Require explicit provenance for the simulation.
3. launch/interactive-hold.ts:90–155,175–248 already couples host inspection and reservation. It accepts only explicit holds. Keep it unchanged. launch/interactive.ts:90–104 supplies a delivered target with its effective hold. Recomputing from current review alone would release a prior hold.
4. tests/real-git-allowlist.test.ts:32–59 tests registration and imports. It cannot observe a stale merge approval. Use a recorded effect count and exact arguments. The tripwire cannot attest installed host isolation. Keep those checks separate.

House rules from ../principles.md and technical.md:39–52,173–175,213 take precedence. No repo rule directory or persona index. Paths relative to skills/spec/tools. Existing Result errors take precedence over exception-oriented design.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish InteractiveMergeApproval from the launch choice at interactive-pr.ts:21. |
| Functions | Bites | Split eligibility from close in interactive-pr.ts. |
| Comments | Inert | |
| Objects and data | Bites | Carry InteractiveTarget as data from interactive.ts:47. |
| Errors | Bites | Preserve uncertainty after an attempted operation per routing.ts:207–222. |
| Boundaries | Bites | Inject observations and compare-and-merge, never call pr/actions/merge.ts:43. |
| Tests | Bites | Start with failing planner assertion at tests/launch-interactive-pr.test.ts:58. |
| Classes | Inert | |
| Simple design | Bites | Reuse checksVerdict at pr/checks/verdict.ts:14. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | No new runtime import into interactive-pr.ts. |
| Four circles | Bites | PR values, policy and port in interactive-pr.ts, recording adapter in tests, no infrastructure. |
| Plain crossings | Bites | Pass InteractiveTarget and ManagedTarget base. |
| Humble object | Bites | Leave the installed host in interactive-hold.ts. |
| Policy and detail | Bites | Keep deployment verification independent of Git in interactive-pr.ts. |
| Cohesion REP CCP CRP | Bites | Keep both PR decisions next to planInteractivePr. |
| Coupling ADP SDP SAP | Bites | Type-only target reference, no import of crew/held-pr-close-out.ts. |
| Screaming architecture | Inert | |
| Tests outermost | Bites | tests/continuation-fixture.ts:24 supplies recorded transport. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Reviewer grants permission, deployment owner supplies live evidence. Split checks in interactive-pr.ts. |
| OCP | Bites | Another terminal still uses continuation-entry.ts:35. |
| LSP | Bites | Recorded port must preserve pending outcomes per routing.ts:161. |
| ISP | Bites | Use a narrow merge port without the interactive-hold.ts:170 host. |
| DIP | Bites | Keep pr/actions/merge.ts:60 writes out of policy. |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Preserve hold-for-review per ../babysit.md:9. |
| Entity and value | Bites | PR number alone lacks origin and head at interactive-pr.ts:76. |
| Invariants | Bites | planInteractivePr owns launch eligibility. |
| Aggregate | Bites | Match the exact delivered PR target from interactive.ts:99. |
| Cross-aggregate | Bites | Check live deployment after independent merge receipt per crew/held-pr-close-out.ts:154. |
| Repository | Inert | |
| Factories | Bites | Reuse tests/pr-factories.ts:3. |
| Services | Bites | Pure check policy from pr/checks/verdict.ts. |
| Events | Inert | |
| Context | Bites | Keep shared activation outside interactive-hold.ts. |
| Translation | Bites | Reader owns wire decoding at held-pr-reader.ts:158. |
| Published language | Inert | |
| Specification | Bites | Reuse completedGroup at interactive-pr.ts:118. |
| Side effects | Bites | Record zero merge attempts after a refusal. |

## Amendments

1. Strengthen planInteractivePr against incomplete groups, conflicting checks and explicitly stale check heads. Use a real summarized board row for the first test. Model detailed observations from the existing exact-commit reader. Never force green to start.
2. Add a private simulateInteractiveMerge in launch/interactive-pr.ts. Pin an InteractiveMergeApproval to the delivered target, base, merge method, external patterns and applicable deploy gate. Inject an InteractiveMergePort with fresh approval and PR reads, an expected-head simulated merge and independent close evidence. Require current exact checks, approved head, clear threads, no hold and clean mergeability. Keep lost or contradictory receipts pending. Check merge SHA, method, released claim, close evidence and exact live deployment when required. No host default.
3. Clarify the verified route in ../babysit.md. Use the existing recorded continuation path with a disposable origin. Preserve installed-only checks, shared registration and final receiver composition for serialized review.

## Defaults applied

For this private proof, require an explicit current merge approval and exact approved review even on an auto launch. Existing ship mode and public permissions stay unchanged.

## Forks for you

None. No shared ledger edits. Carry the distinction between normalized and head-bound check evidence to the serialized owner.
