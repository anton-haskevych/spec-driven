# Reservation recovery recon · 3i

Two independent read-only Codex explorers traced callers and fixtures against 34e0251f. Paths below start at skills/spec/tools.

## Callers

- runtime/codex/joined-crew.ts:53–96 selects and dispatches through crew-worker.ts:65–80, worker-lifecycle.ts:49–60 and crew-entry-control.ts:43–109. joined-controller.ts:102 clips the cap at one. joined-selection.ts:75–93 picks the first row. crew-registry-read.ts:79–86 recognizes one registration. crew-registry-capacity.ts:117–140 allows multiple rows for status alone.
- crew/managed-tick.ts:93–121 uses managed-run-capacity.ts:17–45 and reservations.ts:66–123. The execute machine ceiling and per-run budgets already exist. commands/crew/launch-session.ts:51 skips babysitter admission. crew/background-admission.ts:114 and reservations-document.ts:36 assume execute receipts.
- runtime/codex/worker-dispatch.ts:19–34,147–191 and worker-restart.ts:32–42 bind evidence to one physical file. crew-confirmation.ts:104 reconstructs an empty prior set. joined-close.ts:31–46 protects against losing the last reservation. The distinct receipt trial in crew-delivery-recovery.ts:48,78 requires exactly one row.

## Testing estimate

Moderate for races with tests/crew-shared-admission.test.ts:99–122 and crew-managed-tick.test.ts:57–117. High for command recovery. crew-joined-start-git.ts:40–78,120–137 registers two disposable worktrees and one mutable socket through crew-tick.git.test.ts:27–35. Extend external recordings for two identities. Use the existing restart process in crew-joined-refill-git.ts:24–44. Assert exact attempts, persisted rows, checkout and send counts. Keep Git outside fast. No tests run during recon.
