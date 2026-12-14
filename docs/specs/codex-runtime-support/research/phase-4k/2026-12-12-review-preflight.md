# 4k · Personal preflight

## Findings that change the plan

1. The phase list ends too early. planning-review-receiver.ts:26–37 rejects edits and review-checkpoint.ts:77 reopens a report-only commit. Bind the exact approved base and complete review delta on write and replay.
2. published-review.ts:23–31 and managed-claude-review.ts:69–77 explicitly withhold rights. A new explicit review request must specify its scope. Never upgrade a previous invitation.
3. review-witness.ts:10–30 hashes original decisions. review-recipient.ts:109–120 currently pops the extra reply. Keep the last real answer in the witness. Distinguish historical attempts on readback.
4. review-output.ts:26–58 requires another typed turn. Observe the actual final, without changing the active-turn check for unrelated pickups.

## Clean code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions, errors | Bites | Separate review edits, delivery and readback, return Result at I/O. |
| Comments, objects, boundaries | Bites | Keep immutable draft data. Explain old receipt limits at the reader. |
| Tests, simple design | Bites | Assert real docs bytes and turn count in shared-review-cases. |
| Classes | Inert | |

## Clean architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependencies, circles and boundaries | Bites | Share plain review data and fork rules across adapters. |
| Humble objects, policy | Bites | Native histories stay in adapters. Keep file origins behind Runner. |
| Cohesion, coupling, architecture | Bites | Reuse review-commit and reviewAttempt. Avoid a second state store. |
| Outer tests | Bites | Use the real receiver and external sockets. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Reviewer owns synthesis. Project owns scope. |
| OCP | Bites | Preserve findings-only reads beside new scoped drafts. |
| LSP | Inert | |
| ISP | Bites | Use exact correction fields only. |
| DIP | Bites | Reuse Runner and ProbeRpc. |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language and value objects | Bites | Record literal answers separately from human questions. |
| Invariants, aggregate | Bites | One child of the plan, one new review, explicit paths. |
| Repository, events, eventual consistency | Bites | Persist attempted delivery before transport and reconcile only its exact tip. |
| Factories, services, context | Bites | Keep joined plans under existing checks. Use the existing pilot factory. |
| Wire, translation and pure validation | Bites | Reject extra fields and check scoped changes before I/O. |

## Amendments

1. Extend the receiver and shared writer with exact spec-relative corrections. Validate against committed bytes and preserve earlier reviews, tasks and ownership.
2. Bind natural fork answers to original reports and stage. Require rethink coverage. Preserve author/reviewer separation and original invitation limits.
3. Use verified docs policy for a single send. Recheck both histories and match the complete projected diff. Keep output observation separate from transport.

## Defaults applied

Use the existing file-plan route and local bare destinations. Keep planning decisions outside J. Reuse prior proof for unchanged prerequisites.

## Forks for you

None.
