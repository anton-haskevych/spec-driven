# Board scheduling recon · rank 21 · 3j

Independent Codex explorers schedule_recon and decision_recon traced the private caller and W respectively. Both returned source evidence without running tests. Paths below start at skills/spec/tools.

## Seam

- codex.ts:15 and runtime/codex/entry.ts:64 reach joined-crew.ts:47 only via the private binding. Rejecting an unnamed request there masks named-only assumptions in joined-selection.ts:24, crew-registry-read.ts:94, crew-controller-record.ts:18, crew-worker-read.ts:34, crew-confirmation.ts:83, worker-lifecycle.ts:85 and world-schedule.ts:87.
- crew/managed-world.ts:117 and crew/scope.ts:18 filter joined specs. crew/managed-tick-picks.ts:57 propagates parks. crew/managed-tick.ts:91 reserves with refreshed evidence. commands/crew/tick.ts:103 separately reports scoped questions and schedules relaunches.
- crew/managed-check.ts:28 and crew/managed-worker-question.ts:60 bind source, phase and current document. crew/managed-decisions.ts:59 and crew/decision-notice.ts:15 already bind conditional effects to a run and spec. runtime/codex/worker-record-changes.ts:26 allows sibling registrations but rejects sibling questions.

## Reuse

Keep board run.md, WorkerRun.spec null, verified registration, delegated worker admissions, W and versioned answer plans. Keep an occupied turn held. A fresh pass after verified release can select an answered phase. Only an exact original dispatch can recover its worker.

## First behavioral test

Extend tests/crew-tick.git.test.ts:34 via tests/crew-joined-start-git.ts:83. Use the disposable bare origin, command socket, actual joined plan and two ordinary spec worktrees. With an unnamed request expect the first eligible branch in the scheduling question. Today the command refuses. Run bun test ./skills/spec/tools/tests/crew-tick.git.test.ts -t 'board crew command'. Add separate board fixture helpers because the start file has 245 lines. Restart currently hardcodes alpha. Replace only external boundaries. Add fast policy checks for stale questions, parked readiness, owner and pause. Verify competing restart and duplicate IDs by record path, reservation and actual start counts.
