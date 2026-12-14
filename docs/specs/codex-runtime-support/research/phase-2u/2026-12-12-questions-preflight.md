# 2u · Personal preflight

## Findings that change the plan

1. question-selector.ts:13–16 verifies only scope on opening. Binding the full text and recommendation must precede removing the second turn.
2. tests/codex-board-decision.test.ts:149–177 changes even the recorded prompt. A readable replacement prompt alone loses the original proposal. Keep independent internal binding evidence including the exact selector, user, session and versions.
3. board-invocation.ts:70–88 only spends a saved proposal. An opening must acquire the original turn exactly once even across competing calls and a lost response. coordination-request.ts:207 currently treats all opening failures as blocked.
4. crew/managed-worker-question.ts:122 expects legacy gate evidence. Retain those records. Never treat a plain answer, a worker message or a native prompt as gate approval.

## Clean Code
| Rule | Verdict | Consequence |
|---|---|---|
| Names and functions | Bites | Separate open and reply in question-request.ts:140. |
| Comments | Inert | |
| Objects and data | Bites | Keep the plain receipt in paired-questions.ts:22. |
| Errors | Bites | Return reconciliation on an uncertain write at coordination-request.ts:207. |
| Boundaries | Bites | Preserve both history views at planning-decisions-native.ts:59. |
| Tests | Bites | Assert the remote ref and send count at question-coordination.ts:74. |
| Classes | Inert | |
| Simple design | Bites | Extend consumption at board-invocation.ts:79. |

## Clean Architecture
| Rule | Verdict | Consequence |
|---|---|---|
| Dependency and circles | Bites | Put reply interpretation in questions, outside runtime/codex/board-decision.ts:134. |
| Crossing and humble object | Bites | active-answer.ts:103 retains transcript I/O. |
| Policy versus detail | Bites | Keep phase rules in questions/plans.ts:61. |
| Cohesion and coupling | Bites | crew/managed-worker-question.ts:122 consumes shared policy only. |
| Screaming architecture | Inert | |
| Outer tests | Bites | Keep the registered dispatcher at question-coordination.ts:42. |

## SOLID
| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Separate asker and respondent evidence at paired-questions.ts:73. |
| OCP | Inert | |
| LSP | Inert | |
| ISP | Bites | No history connection needed to open at question-request.ts:156. |
| DIP | Bites | Retain board-host.ts:24 injected external boundaries. |

## DDD
| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Use the actual words at active-answer.ts:114. |
| Entity and value | Bites | registered-question.ts:53 scopes IDs per spec. |
| Invariants and aggregate | Bites | Preserve the conditional update at managed-questions.ts:145. |
| Repository and factories | Inert | |
| Domain services | Bites | Share answer policy with board-decision.ts:141. |
| Events | Inert | |
| Context and shared kernel | Bites | Worker identity at managed-worker-question.ts:120 is stricter than ordinary attribution. |
| Translation and wire | Bites | Preserve history evidence at planning-decisions-native.ts:59. |
| Specification | Inert | |
| Pure assertions | Bites | No writes on observation at question-coordination.ts:77. |

## Amendments

1. Bind full opening intent and spend once through the existing board proposal file. Verify readback before exposing a natural question. Bind replies to that question or to an explicit fresh answer/unpark selection after interruption. Never retry an uncertain send.
2. Keep a private scope digest on the existing receipt and require it independently of the rendered prompt. Revalidate the actor, registration, version and native history. Keep gates explicit and leave human-only decisions pending in the workflow tests.
3. Challenge exactQuestion first, then test refusal and recovery. The fast Git tripwire excludes *.git.test.ts (tests/real-git/tripwire.ts:5), so run affected file-origin cases separately. Preserve host holds and leave mixed-host acceptance pending.

## Defaults applied

Use an explicit recommendation delimiter so question text cannot silently become the suggested answer.

## Forks for you

None.
