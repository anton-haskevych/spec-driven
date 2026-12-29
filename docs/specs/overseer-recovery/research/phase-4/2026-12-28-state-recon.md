# Phase 4 project state recon

## Caller paths

Paths below start at skills/spec/tools.

- record/ref.ts:51–67 fetches the moving board before listing it. record/read.ts:44–58 checks the hub after that transfer. sync/fetch.ts:62–89 already lists refs together but requests an unchanged board even in another clone. A failed transfer loses worker observations. sync/round.ts:50–62 stores them and sync/cloud-tips.ts:30–35 borrows main_at even for unwatched branches.
- commands/crew/cloud-ports.ts:96–123 reads clone tasks but commands/phase/context.ts:22 writes against readPlansAt. crew/actions/carry-cloud.ts:113–137 and 169–180 can replay a task and use an overlay after deliver-cloud.ts:77 flushes just one worker. plan/release-request.ts:30–38 can lose a seal before plan/push-hold.ts:21.
- commands/plan.ts:35–55 already revises in place. plan/revision/preview.ts:154–158 only selects publication for file changes. publication.ts:13–76 binds a boolean to a mutable remote and assumes local HEAD is published. save.ts:71–84 compares that identity on replay. Phase 3 owns revision semantics and receipts.

## Reuse

Keep core/tracking-ref.ts:9–33, core/bring-commit.ts:5, record/confirmed.ts:51, plan/read-plans.ts:82–88, claims/managed-store.ts:56 and publish/commit-onto.ts:20. Use the joined path directly and keep the file migration and frozen checks.

## Test estimate

Start with bun test ./skills/spec/tools/tests/record-fetch-timeout.test.ts. A listing of an absent board should issue no fetch. Use a unique commit in tests/record-ref.git.test.ts:137 so the race hits an actual fetch. Test a peer advance, symbolic redirect and local movement independently. tests/fake-record.ts:125–130 mutates tracking on hub reads. Separate it and use tests/cloud-in-hub.ts:17 with production ports alongside tests/cloud-contract.test.ts:52 which uses simulator ports. Expect no repeated tick and no final credit for pending work. Cover a cold seal and a watched disappearance after a real tip. sync-round.test.ts is 302 lines, hub/schema.ts 247, record-ref.git.test.ts 241. Split fixture concerns before growth. Keep Git I/O outside decisions and test destination changes with isolated runners.
