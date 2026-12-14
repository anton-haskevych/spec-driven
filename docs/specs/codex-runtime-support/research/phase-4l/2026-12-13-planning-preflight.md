# Personal preflight · December 13

## Findings that change the plan

1. A question-only test misses the generated reply copied into evidence by planning-decisions.ts:83–94. Assert real messages and effects through the copied request and the idle verifier.
2. planning-entry.ts:171 refuses any revision. Preserve the saved source and exact prior proposal before updating a brief. Distinguish corrections from approval and pause.
3. shared-review-cases.ts:39–53 starts with a local invitation. It cannot authorize publication. Offer managed delivery with destination and optional fresh review directly. Recheck the prior publication attempt before any launch.
4. review-history.ts:76 and author-review-plan.ts:59 assume six turns. Update both readers and review-entry-native.ts:21–38, preserving historical evidence. The fast Git tripwire cannot observe a host probe. Keep 850ef0a7 and audit the selected fixtures.

## Clean code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions, cohesion, simple design | Bites | Split presentation from planning-entry.ts:187. Keep questions and evidence distinct. |
| Objects, errors, tests | Bites | Preserve Result refusal and assert effects at planning-request.ts:121. |
| Classes, external libraries, comments | Inert | No new dependency. |

## Clean architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency direction, policy, data boundaries | Bites | Keep intent in plan and native reads in runtime/codex. Use planning-evidence.ts:12 data. |
| Cohesion, coupling, test boundary | Bites | Preserve existing launch and publication ports in author-review.ts:127. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP, OCP | Bites | Separate author decisions from transport in publication-request.ts:38. |
| DIP, ISP | Bites | Reuse PlanningReads at planning-decisions-native.ts:15. |
| LSP | Inert | No hierarchy. |

## Domain rules

| Rule | Verdict | Consequence |
|---|---|---|
| Language, values, identity, invariants, specification | Bites | Tie assent to author, proposal and native history. Bind route and destination privately under planning-decisions.ts:36. |
| Aggregate, repository, wire, adapter | Bites | Keep exact child, pending and published states in planning-publication.ts:160–200. |
| Events, new factories | Inert | Existing fixtures suffice. |

## Amendments

Start with registered CLI regression. Use shared natural intent, private proposal bindings, actual text and exact ordered history. Support revised brief and draft and the post-research stop. Use one scoped managed offer and verify publication in the selection turn. Keep local review independent and 2v explicit apply unchanged. Test drift, uncertain sends and receiver checks.

## Defaults applied

Keep local delivery as default. Treat managed docs delivery as a distinct scope requiring verified policy. No new host capability or user-facing command.

## Forks for you

None.
