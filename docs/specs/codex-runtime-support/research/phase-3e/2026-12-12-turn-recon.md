# Phase 3e · assigned turn recon · 2026-12-12

Rank 10/36, group S, base 8e351969. One Explore Waves phase-exec wave. Independent Codex readers contracts and fixtures completed static work. I verified their findings against the following files under skills/spec/tools. No tests during recon.

## Seam

- runtime/codex/worker-start.ts:188–209 saves the same partial session before delegation and after a lost send reply. Only a qualified scoped execution sends the actual phase input at :205. Receipt and unscoped messages differ at :97–126. worker-start-native.ts:83–107 checks the sole turn and exact input after acknowledgement. No durable execution challenge is stored. crew-delivery-recovery.ts:29–44 covers a different receipt-only operation.
- worker-reconnect.ts:38–67,74–122 skips partial rows and recreates resume permission per read wrapper. worker-lifecycle.ts:81–101 expects an existing handle and forwards a restricted port. worker-restart.ts:29–39,103–149 requires an owned receipt. Leave caller assembly to the serialized owner.
- worker-observe.ts:56–74,93–111,125–151,193–205 already bounds pages and rejects duplicate IDs. Initial attention skips freshness. decode.ts:68–77 chooses approval for mixed flags. crew/worker-reconcile.ts:75–96 accepts attention even on a settled turn. Later turns must fence the original. The 3c status report is display only.
- tests/fixtures/codex-lifecycle/observed.json:133–178 shows request ID zero. Phase 1 lifecycle observations lines 32–34 show input only. Flags are insufficient authority to answer.

## Reuse

Use crew/worker-authority.ts:217–248 for fresh leased checks and scope digest, crew/reservations.ts:137–188 for exact-row recovery and observation, crew/worker-ownership.ts:79–102 for handles. reservations-document.ts:48–76 rejects collisions. Keep native evidence at the adapter. terminal-proof.ts:45–50 matches text plus skill with empty spans. Bun 1.4.4, existing AbortSignal, structuredClone, node:util and Result suffice. No network library or probes.

## Testing estimate

First reproduce a qualified scoped turn/start that reaches the recording port but loses its reply. Recreate the controller, present captured dispatch plus exact native input, expect a held wait for the original handle and one durable owned row. Current worker-reconnect.ts:100–103 returns unverified. Run bun test ./skills/spec/tools/tests/codex-worker-reconnect-loss.test.ts. Keep tests/codex-worker-reconnect.test.ts:66–83 green for missing proof.

Adapt tests/crew-world-schedule-fixture.ts:62–110 with a scoped generation per tests/codex-worker-admission.test.ts:15–38. Record actual qualification and send, add name and user item pages to tests/codex-worker-reconnect-fixture.ts:9–58. Use Git doubles and the isolated linked case tests/codex-worker-reconnect-git.ts:12–44 only. No unfiltered crew-tick.git.test.ts. Existing reconnect and observe tests are 224 and 232 lines, observe source 227, reconnect 162 with an oversized orchestration function, reconcile 99. Split private functions and use dedicated tests. No new I/O infrastructure required.
