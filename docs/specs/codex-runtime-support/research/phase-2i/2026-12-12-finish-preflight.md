# 2i · Owner preflight for board requests

## Findings that change the plan

1. Original question-request.ts:97–109 and paired-questions.ts:35–59 lose the ID spelling after selection. board-decision.ts:111–124 assumes phase only and a missing observation takes the generic path. Bind ID and optional version to the native prompt and previous message. Require restart evidence for this path.
2. coordination-request.ts:71–105 and paired-cards.ts:47–51 lack the private entry for these actions. Route explicitly with existing validators. Keep the phase binding exclusive. Source approval names the quote separately. Do not rewrite original quotes.
3. Original question-list.ts:33–39 uses projected rows. Include validated ask and answer actors when available. Keep legacy records readable.
4. tests/board-command-fixture.ts:86–98 supplies params only. That would miss the very defect. Observe the restarted selection and simulate the external history reads including independent changes to the paginated view. Real-git-allowlist.test.ts:27–77 checks registration, not consent. Never exercise the original live confirmation without the isolated history port.
5. board-decision.ts has 249 lines. Replace the phase-specific construction inline using a pure selector module shared with preview. Original parser and unchanged record code retain the earlier preflight. House caps and dependency direction apply.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Keep questionVersion distinct from optional ifVersion. |
| Functions | Bites | Separate history connection from runQuestionRequest. |
| Comments | Inert | |
| Objects | Bites | BoardDecisionScope carries native selection beside target. |
| Errors | Bites | Coordination reports blocked or uncertain reply. |
| Boundaries | Bites | BoardReaders cannot fall back to a live daemon. |
| Tests | Bites | Prove no send and unchanged tip through runCoordinationRequest. |
| Classes | Inert | |
| Simple design | Bites | Reuse fieldsOf and sourceTarget for card updates. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | Keep commands free of native receipts. |
| Circles | Bites | Existing plans, commands, Codex adapter and Git port remain distinct. |
| Crossing | Bites | ConfirmedAnswer shape remains exact. |
| Humble object | Bites | Supply PlanningReads at board host. |
| Policy | Bites | managedBoard owns publication. |
| Cohesion | Bites | Group selector evidence with question parsing. |
| Coupling | Bites | No import from decision back to request. |
| Screaming architecture | Inert | |
| Tests | Bites | Recorded reads only at external boundaries. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Host checks input. Managed writer checks plan. |
| OCP | Bites | Alternate selector uses the same managed target. |
| LSP | Bites | Recorded history must satisfy checkReceipts. |
| ISP | Bites | Only question replies need history. |
| DIP | Bites | Supply PlanningReads via BoardReaders. |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Approval and ordinary answer remain distinct. |
| Entity and value | Bites | Question ID identifies the document, Git blob pins it. |
| Invariants | Bites | selectQuestion checks uniqueness. Revise neither gate semantics nor legacy phase approval. |
| Aggregate | Bites | Record tip binds stamp and edit. |
| Cross-aggregate | Inert | |
| Repository | Bites | Keep gitRecordPort. |
| Factories | Bites | Seed sessionDoc and cardDoc. |
| Services | Bites | Reuse updateCardPlan and askPlan. |
| Events | Inert | |
| Context | Bites | No native input in shared policy. |
| Translation | Bites | Preserve exact request text through previousRequest. |
| Published language | Bites | Keep existing record layout and quote keys. |
| Specification | Inert | |
| Purity | Bites | Test pure request spelling against the resolved target. |

## Amendments

1. Carry an optional ID selection beside the resolved operation through receipt and BoardDecisionScope. Bind prompt code to it and require observed restart for ID answers. Preserve phase-only hashes. No fallback to a reconstructed phase.
2. Expose exact private coordination routes for list, questions, sources and card update. Reuse registration, source approvals, shared edit policy and typed dependencies. No public changes.
3. Keep routing red first. Add registered Git coverage through coordination with independent history, malformed proof, stale versions, wrong actor, unchanged ref checks and exact raw readback. Keep previous lifecycle coverage.

## Defaults applied

Retain phase shorthand for gates. Use explicit reply routes and keep the registration open. No forks.
