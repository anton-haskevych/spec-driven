# Phase 3f · Control recon · 2026-12-12

Rank 15/36, S. INT7 244cfaf5a, 3e accepted. Two independent Codex explorers (source_recon, fixture_recon), static reads only. Parent verified the following under skills/spec/tools. One wave settled scope and tooling.

## Seam

- runtime/codex/crew-worker.ts:69–80 records the start then returns workerTrial. worker-trial.ts:31–90 pins one connection's receipt and serializes follow-ups. worker-lifecycle.ts:76–121 checks source and controller. worker-restart.ts:31–80 binds one owned row, approval, peer, selection and file identity to the worker receipt. worker-dispatch.ts:110–138 distinguishes sent evidence from qualification. worker-reconnect.ts:152–196 uses that input for recovery only. Once owned, lines 125–147 and 239 follow without rechecking it.
- crew/worker-control.ts:55–84 writes pending intent before an effect. crew/reservations.ts:62–88,161–188 supplies a synchronous verifier over the lease and exact text, refreshes authority and double reads release. runtime/codex/worker-reconnect.ts:96–120 does a final asynchronous observation after refresh without a final saved-state check.
- worker-observe.ts:173–187,212–225 collapses terminals to presence. Assignment validation excludes settled evidence. worker-processes.ts:136–198 checks one marked command and a finite pinned lineage. worker-command-stream.ts:41–56 allows a null initial native ID. tests/fixtures/codex-lifecycle/observed.json:84–131 shows three survivors after interrupt, separate terminal acknowledgement, then absence. No native terminal termination here yet.

## Reuse

Keep crew/worker-reconcile.ts:60–101 authoritative. Interrupted work stays held. Only completed verified close-out plus exact archive acknowledgement and clean readback releases. Preserve worker-cleanup.ts:30–95 publication checks. Use existing bounded observation, qualified send, atomic intent and private process receipt. No OS signalling, command execution, broad scans or new scheduler. INT7 authority, recorded sends and transport in tests/crew-worker-dispatch.test.ts:26–97, recording processTree in tests/worker-process-fixture.ts:8–45, disposable children in tests/supervised-worker-fixture.ts:34–79.

## Testing estimate

Start with bun test ./skills/spec/tools/tests/owned-worker-control.test.ts. Use a scoped confirmed worker, replace .sent after the start, then request interrupt. Expect zero calls and a retained row. Current follow sends. Need a dedicated typed fixture combining capacityFixture, workerPassFixture, recordDelegation, original history, terminal list and recording controls. Test exact yielded control separately from child survival and completed archive. Existing tests/crew-worker-cleanup.test.ts (346 lines) exercises unscoped trials. Avoid shared registration. worker-reconnect.ts (246), worker-observe.ts (248) require moving cohesive logic or replacing existing branches. Keep effects injected, avoid a second decoder or receipt format. No live adapter or installed coverage.
