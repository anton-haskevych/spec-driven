# 3gb recon · 2026-12-12

Independent Codex explorers questions and scheduling, read only. One wave at 04a8cca4. Paths from skills/spec/tools.

## Callers

- runtime/codex/crew-entry.ts:23–38 reads live installations. The permitted boundary starts at crew-entry-control.ts:253–339. It pins a resume, omits observers at line 307 and checks for drift after scheduling. world-schedule.ts:84–96 → worker-schedule.ts:4–11 → crew/managed-tick.ts:184–194 starts eligible work even on attention. managed-check.ts:46–69 attaches questions to qualified observations. Status and wait stay queries.
- crew/managed-worker-question.ts:57–130 checks questions, versions, handle, session and registration. Its answer reader deliberately verifies the original actor. commands/managed-questions.ts:82–147 requires real user confirmation. Do not impersonate it. questions/plans.ts:86–96 supports conditional answers. record/write.ts:26–55 replans after competing commits.
- runtime/codex/worker-restart.ts:148–192 → worker-lifecycle.ts:106–125 → worker-decision.ts:6–42 lacks connection and material identity. worker-reconcile.ts:75–101 keeps ownership on attention. No installed forwarding.
- crew/managed-tick-picks.ts:66–130 protects gates, reservations and worktrees. crew/pick.ts:38–63 handles direct open lanes. plan/ops/split.ts:17–48 leaves downstream references on the original phase. commands/managed-plan-edit.ts:59–111 protects task questions, approvals and progress. managed-world.ts:64–74 checks marks and groups, omits edges.

## Reuse and test estimate

Use workerAuthority (crew/worker-authority.ts:217–245), workspace lease, atomic files and conditional answerPlan. Do not edit the hashed run file (runtime/codex/crew-registry-read.ts:105–121). Reuse tests/crew-entry-fixture.ts:9–65, crew-world-schedule-fixture.ts:35–110, fake-record.ts:20–64 and real restarted dispatch fixture. First test in tests/crew-decisions.test.ts via bun test ./skills/spec/tools/tests/crew-decisions.test.ts expects an overseer answer on the first authorized scheduling pass. Add registered writer, fake ref and injected clock. Prove independent completion and retained slot, then safe continuation. No live discovery. crew-entry-control.ts is 339 lines. Avoid extending 489-line crew-managed-world.test.ts or expanding 249-line crew-worker-dispatch.test.ts. tests/crew-tick.git.test.ts:26–37 also registers installed labs, so select only audited isolated cases.
