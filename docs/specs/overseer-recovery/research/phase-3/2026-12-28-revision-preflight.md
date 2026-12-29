# Phase 3 preflight

## Findings that change the plan

Paths under skills/spec/tools. record/next-group.ts:47 schedules queued changes. commands/plan.ts:46 drains them even for reads. A revision can check the local overlay against its pinned view (record/with-unsent.ts:10) without changing queue order. plan/wait-graph.ts:7 sees board-only consumers that loadNodes alone misses.

## Clean Code, architecture, SOLID and domain ownership

plan/revision/preview.ts:116 and save.ts:92 should call one decision on plain facts. Remove the import from view and move the English rendering to the display caller. Move preferredGroups and newTasks away from ready and mutation owners (revision/priority.ts:5, ops/add.ts:55) to avoid reverse dependencies. Keep atomic transfers per the house rule over eventual consistency. Preserve typed write outcomes at record/write.ts:36. tests/runtime-boundaries.test.ts:113 only watches named rules. Exercise actual decisions through the shared caller. The first replay must inspect evidence and IDs, since an acknowledged overwrite would also report success.

## Amendments

1. Compare changed subjects, questions, waits and relevant document inputs on the leased view. Reuse the plan edit and graph rules. Check pending effects there, including a held independent tick.
2. At publication create compatible transient claim refs atomically with the board and optional documents, conditional on absence. Only a completed push exposes the reservations. Reclaim exact markers conditionally after interruption. Recheck the phase in the existing post-take release read (plan/release-request.ts:52).
3. Include the original tip and proposal in stable identity. Reconcile before recomputing stale work. Use scoped versions for the original accepting commit and verify the paired file commit even after further changes. Keep older receipts readable.
4. Exercise both host paths and clarify linked review vs single edit instructions. Extend the fixture without weakening the existing conflicting move.

## Defaults applied

Use the existing claim format and scoped Git history.

## Forks for you

None.
