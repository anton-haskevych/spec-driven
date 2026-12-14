# Phase 2p recon · 2026-12-12

Rank 23/36, O. One read-only Codex wave. recon_flow traced effects and recon_tests traced Bun, libraries, fixtures and testing. Both returned independently. Source references below are under skills/spec/tools at db6e9481.

## Seam

- page/managed.ts:22–59 requires lease, registration, remote claims and session refresh. board/load.ts:221–231 can send while displaying. Neither is a local read path. runtime/codex/record-status.ts:35–49,127–214 already protects Git transport, distinguishes unknown queues, rechecks the snapshot and retains nativeRecordReader and the shipped summary. page-request.ts:99–132 keeps queue rows separate.
- commands/record-export.ts:19–63 fetches or edits. plan/export.ts:18–28 computes a projection with no file writes. commands/managed-export.ts:147–166,222–240 owns actual maintenance.
- plan/pr-sync-send.ts:20–31 is the legacy writer. commands/pr/status.ts:34, pr/actions/open.ts:54 and merge.ts:83 rely on it. technical.md:32 protects legacy behavior. commands/managed-pr-sync.ts:75–92,151–185 is a different writer accepting closed and merged observations. It rechecks before push but does not bind the prior board head to the approved head. runtime/codex/pr-sync-request.ts:30–41,53–98 and paired-pr-sync.ts:65–85,135–155 are precedents for strict scope and approval. They depend on installed machinery.
- Recovery c5963928 matches the paused inventory including sole untracked board-action-proof digest 689ae1fd… and parents dfa79623/33c91706. No owned path in that merge delta. Page and sender equal current files, status lacks the shipped summary. No imports from history.

## Reuse

Use page-summary.ts:21–47, readRecordSnapshot (record/view.ts:15–23), readWritablePlan, planExport and status queue projection. Use managed sync with injected GitSeams, PR reader and board lease. Bun 1.4.4, structuredClone and node:util deep equality match the existing approval code. Preserve unknown fields and keep unavailable evidence distinct from empty per ledger and phase-2e replay research.

## Testing estimate

Start tests/approved-pr-sync.test.ts with a linked document at head A and a request and recording PR at B. Expect refusal and unchanged record tip via bun run test:fast ./skills/spec/tools/tests/approved-pr-sync.test.ts. Baseline the existing managed handler. Use fakeCheckout (tests/command-deps.ts:11–21), fakeRecord, factories and a fresh tree per test as in tests/managed-pr-sync.test.ts:22–81. The latter is 218 lines and assumes an empty queue. Separate focused cases for local evidence with pending or unknown work, using tests/page-summary.test.ts:13–50 and record-status.test.ts:20–42. No installed capture or default PR reader. Page, sender and status have 77, 53 and 221 lines. The native reader mixes capture and disk, so test below it. Avoid the legacy writer and registration path for observation. No external tools or tests in recon.
