# Phase 2 revision recon, 2026-12-17

Paths start at skills/spec/tools. Two read-only explorers traced readers and writers independently.

## Where the plan comes from

- commands/plan.ts:27 accepts creation alone. commands/ready.ts:39 and plan/read-plans.ts:41,65 already load and check the effective sources. plan/state-source.ts:29 silently falls back to files and questions/read.ts:5 skips invalid questions. Use the checks before trusting either. Include context/board-lines.ts:10 freshness, claims/read-documents.ts:8 and claims/remote.ts:40 ownership.
- phases/review-refs.ts:14 enumerates incoming edges. ready/ready-set.ts:39 owns implicit order. board/lanes.ts:53 sorts through board/rank.ts:10 before crew/pick.ts:38 consumes rows. pr/groups.ts:13 and board/joined-activity.ts:24 also consume phases. Empty tasks still leave work open.
- plan/ops/change.ts:35 assembles one change. plan/ops/move.ts:19 can search beyond the named source. plan/ops/tick.ts:35 updates only a phase. questions/gate.ts:7 keys approval by full target. plan/join-tasks.ts:21 assigns file tasks positional IDs.

## Reuse

Use plan/plan-intents.ts:42 decoders and pure edits. plan/join.ts:57 and plan/export.ts:18 adapt files. record/write.ts:28 retries against a new view. record/plan-writes.ts:61 needs unique paths. commands/managed-export.ts:87 compares file states. plan/record-plan.ts:35 can write guidance when queued, which is too early here.

## First test and gaps

Extend tests/read-plans.test.ts:20 fixtures with tests/record-factories.ts:11. Run bun test plan-revision.test. Expect plan show to return the live open gate and a neighboring consumer while hiding unselected task wording. Currently returns creation usage. Then race a tick with apply using tests/fake-ref.ts:64. Exercise a fresh read through ranking into the picker. Real Git matters for file publication recovery.

Keep I/O in commands. Avoid growing commands/claim.ts (245 lines), board/load.ts (243), commands/crew/tick.ts (240) and commands/managed-export.ts (239).
