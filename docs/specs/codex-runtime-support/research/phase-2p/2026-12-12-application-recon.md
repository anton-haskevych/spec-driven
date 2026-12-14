# Phase 2p application recon · rank 23 · O

At 99605d35 plus the reviewed c05490f5 parent, one independent read-only wave sufficed. sync_recon covered approval, read_recon covered inspection. The earlier observation notes remain accurate for the recovered unit.

## Seam

Under skills/spec/tools, runtime/codex/page-request.ts:64–69,99–145 renders plans and queued work without recorded PR or export evidence. The shipped separate path at record-status.ts:168–185,223–244 also supplies session-notice.ts:12–31. Keep it intact. board/load.ts:83–96,169–180 passes synchronization only on legacy load. commands/record-export.ts:19–62 may write or fall back to remote default lookup. Neither belongs in local inspection.

runtime/codex/pr-sync-request.ts:30–99,102–130 already binds checkout, question and reply but bypasses plan/pr-sync-send.ts:64–173. paired-pr-sync.ts:53–155 owns exact refs and paired approval. commands/managed-board.ts:61–88,115–119 owns the lease and registration. coordination-request.ts:77–114,156–185 lacks dispatch. Sequence that edit after 2n. No overlap needed in tests/board-command-fixture.ts.

## Reuse

Use page/managed.ts:86–100 and plan/export.ts:18–28 for recorded evidence. commands/managed-export.ts:60–86 protects file reads. Keep the rechecked snapshot in record-status.ts:128–185. Use the full recorded response with pr-sync-observation.ts:113–152 and the real managed handler. Preserve paired historical transitions per tests/paired-pr-sync-remote.ts:109–166. Bun 1.4.4 supports the existing structuredClone and node:util equality idiom.

## Testing estimate

Start with the missing detail in tests/local-page-evidence.test.ts via runPageRequest, then missing PR route in tests/coordination-request.test.ts. Focus with bun run test:fast and those paths. Register in tests/record-plan-changes.git.test.ts:126–137 using board-command-fixture.ts:22–106, fixture-only origin and pr-sync-observation-fixture.ts:7–28. Real request, reply, single status diff, no sends on changed evidence and preserved queue. Record all GitHub traffic via Runner. Native restart fixtures are prohibited. Separate acquisition and projection to avoid more I/O in record-status.ts (244 lines). No live trials.
