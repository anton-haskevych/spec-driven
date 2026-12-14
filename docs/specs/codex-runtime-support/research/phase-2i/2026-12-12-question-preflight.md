# 2i · Owner preflight on the exact question lifecycle

## Findings that change the plan

1. The phase names three files. runtime/codex/paired-questions.ts:72–88 accepts an unchecked ID before discovery. question-list.ts is absent. Include both assigned seams, using the canonical ID decoder and a published snapshot.
2. board-decision.ts:100–105 verifies the prior phase string. An ID request cannot pass that restart path. Leave its authority intact. Hand the exact selector check to the serialized owner. Local selection and managed writes are testable without installed proof.
3. questions/read.ts:5–14 silently skips mismatches. questions/question-doc.ts:42–54 omits actor extensions. Validate completeness and attribution against raw data before presenting a scoped list or selecting an open ID. Preserve unqualified legacy history.
4. card-source-preview.ts:55–102 and commands/managed-cards.ts:61–105 already pin the edit. Verify acknowledgement against attemptedBy (commands/managed-board.ts:86–89). A mismatched receipt needs reconciliation.
5. tests/real-git-allowlist.test.ts:27–77 checks collection and imports. The tripwire (tests/real-git/tripwire.ts:5–20) detects Git only. No positive native calls even with injected catalogs. Use a standalone fixture like tests/fixtures/board-action-proof.ts:13–53, with local compare-and-swap via core/git-seams.ts:8–31 instead of any push. Register through the dedicated suite if safe.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names and distinctions | Bites | registered-question.ts:25 distinguish phase, ID, ifVersion and tip |
| Function size and level | Bites | question-request.ts:43–92 extract opening prompt before extension |
| Arguments and flags | Bites | question-request.ts:34 represent selector as a value union |
| Side effects and queries | Bites | record/view.ts:16–25 keep snapshot projection pure |
| Comments | Inert | |
| Objects and data | Bites | questions/list.ts:16 keep QuestionRow as the projection |
| Errors and special cases | Bites | question-request.ts:26 return refusal or reconcile per local Result idiom over exceptions |
| Third-party boundaries | Inert | |
| Learning tests | Inert | |
| TDD and FIRST | Bites | tests/question-request.test.ts:5 add a behavior red and race assertions |
| Classes | Inert | |
| Simple design | Bites | questions/plans.ts:61 keep one ID allocator |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency direction | Bites | registered-question.ts:25 consumes questions/read.ts:5, no reverse edge |
| Circles | Bites | question-list.ts adapter over questions/list.ts:16 and record/view.ts:16 |
| Plain crossing data | Bites | commands/managed-questions.ts:34–51 reuse QuestionRequest |
| Humble object | Bites | board-invocation.ts:43 stays at the edge |
| Policy and detail | Bites | commands/managed-questions.ts:104–146 retains write policy |
| REP | Inert | |
| CCP | Bites | question-request.ts:34 keep selector syntax together |
| CRP | Bites | questions/list.ts:16 reuse row projections |
| ADP | Bites | registered-question.ts:25 must not import request entry |
| SDP | Bites | questions/question-doc.ts:74 owns ID parsing |
| SAP | Inert | |
| Screaming architecture | Bites | question-list.ts named for queries as in questions/list.ts:16 |
| Outer tests | Bites | tests/managed-questions.test.ts:17 use existing typed factories |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | reader lists, responder confirms, managed writer enforces at commands/managed-questions.ts:82 |
| OCP | Bites | question-request.ts:34 add ID selector, preserve phase form |
| LSP | Bites | registered-question.ts:25 keep phase caller working |
| ISP | Bites | record/view.ts:8 supply RecordView to pure projection |
| DIP | Bites | core/git-seams.ts:8 supplies test publication port |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | questions/plans.ts:61 park opens a question |
| Entity and value | Bites | questions/read.ts:5 spec and ID identify document, blob pins value |
| Invariants | Bites | commands/managed-questions.ts:104–146 owns competing opens and answer |
| Aggregate | Bites | sessions/stamp.ts:70 retain atomic session stamp |
| Cross-aggregate consistency | Bites | sessions/stamp.ts:70 board commit is one boundary, no separate history write |
| Repository | Bites | record/ref.ts:24 keep Git record port |
| Factories | Bites | tests/record-factories.ts:46 use questionDoc |
| Domain service | Bites | questions/plans.ts:43 use answer plan |
| Events | Inert | |
| Context and shared kernel | Bites | questions/question-doc.ts:74 use canonical decoder |
| Anti-corruption | Bites | question-request.ts:34 reject injected answers |
| Published language | Bites | board-decision.ts:100–105 retain prompt contract |
| Specification | Inert | |
| Pure assertions | Bites | record/view.ts:26 test exact version projection |

## Amendments

1. Keep the recon parser red. Prove selection with a replacement question on the same phase and wrong actor on the same host. Verify untouched history, card and source after drift. Hosted confirmation stays gated.
2. Add QuestionSelector and selectQuestion in registered-question.ts. Derive phase from the exact selected open document and reject malformed, competing or stale records. Bind answer and unpark by ID with optional full version. Keep phase compatibility. Reject direct ID gate routing, retain existing separate approval flow.
3. Reuse questionRows and record snapshots in question-list.ts. Bind active reader and refresh tip. Use question-request.ts for private routing only. Keep saved arguments and proposal fingerprint, pin the opening ID and paired validation.
4. Verify card source acknowledgement and exercise the existing managed card update with typed fixtures. Preserve offline semantics. No additional writer, dispatch, guard, ledger or approval changes.

## Defaults applied

Allow explicit ID for unpark as well as answer. The phase shorthand still resolves only one current question. Historical 555e3e5e supported ID for answer only.

## Forks for you

None. Shared restart support and combined acceptance stay with the serialized owner.
