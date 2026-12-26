# Phase 3 release council, 2026-12-26

Scope covers joined release evidence, publication and closure under concurrent writers.

- Systems architect traced the callers and dependency boundaries.
- Record compatibility engineer checked old senders, handoffs and recoverability.
- Release engineer challenged run evidence, scheduling and test quality.

Inputs were the source, technical.md, wave 2 and the adjacent preflight. All three reviews were read-only.

## Verdicts

| Question | Architecture | Record | Release |
|---|---|---|---|
| What proves live? | Separate coverage from PR selection | Recompute contributions | Verify each merge and all runs |
| What might strand work? | Status holds give-back | Old replay | Missing historical PRs |
| First integration risk | Last release and waiter | Legacy sender | Missing delivery and failed runs |

## Adopted

| Change | Evidence under skills/spec/tools |
|---|---|
| Keep discovery in writable sync. Include older merged PRs in a bounded lookup and preserve proof before group reuse. | Architecture and release, sync/pulls.ts:50 and plan/delivery-history.ts:80. Record, plan/record-seen-prs.ts:35. |
| Validate exact PR identity and timing and use a separate asynchronous Actions read. Retain unresolved runs across missing results. Guard repeated observers by round and lease. | Release, pr/gh.ts:59, sync/keep-current.ts:151 and sync/round.ts:36. |
| Protect tracked specs at merge and before marking. Keep handoffs and legacy layouts safe. Preserve ambiguous old edits and distinguish new commands. | Record and architecture, plan/ops/release.ts:37, plan/pr-sync.ts:128, record/next-group.ts:90, sync/send.ts:94. An older aggregate reader may still refuse a newer spec (plan/progress.ts:13). |
| Share closure across sync and finish. Recompute it even without a new mark. Keep author decisions and offline handoff independent. | All, close/open-point.ts:16, commands/finish.ts:85 and graph/nodes.ts:105. |
| Exercise fresh-plan races, a second gate after a failed first merge, recovery and a waiting dependent using actual settlement. | All, tests/fake-origin.ts:116 stubs settlement. |

## Not adopted

- Starting at closure or the full refresh would obscure the first missing decision. The phase explicitly starts with per-commit workflow recovery.
- A machine-wide writer bump would affect other specs. Use a per-spec layout and distinguish queued evidence by command.
