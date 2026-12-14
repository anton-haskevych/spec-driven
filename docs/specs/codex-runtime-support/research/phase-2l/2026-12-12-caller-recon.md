# Phase 2l continuation · caller recon

Two independent read-only Codex explorers reviewed callers and tests. Verified on preserved 46d46c08 with the six ownership documents from e9e2e62e. All 260 plan files match. Prior sync notes and 45 evidence files verified. References below relative to skills/spec/tools.

## Seam and reuse

- runtime/codex/coordination-request.ts:146–151 → managed-request.ts:118–125 → phase-dispatch.ts:9–30 is the highest private supplied-observation caller. It currently rejects handoff. Keep unrelated actions blocked before discovery as tests/shared-phase-git.ts:55–64 requires. Unbound managed-invocation.ts:97–171 has separate native retry and publication decisions.
- phase-binding.ts:47–82 limits docs to main. phase-pickup.ts:82–108 assumes joined and registered, although managed-entry.ts:60–82 and runtime/managed-edit-checks.ts:27–40 already support skipped registration. Keep joined questions and native consent intact. Reuse the actual enterManaged and leased entryMarker path.
- native-execute-entry.ts:23–33 recovers the original operation with the published feature head. Use cycle-readers.ts:159–203 and sync-entry.ts:158–207 with the later local head and observed main. Verify actual caller, completed ready turn and reply. No other handoff effect. publish/managed-sync.ts:135–188 checks conflict scope and produces the reviewed commit.
- Held claims prevent fresh pickup in managed-target.ts:147–157. Published status explicitly excludes local work in commands/managed-status.ts:147. Existing local status follows runtime/codex/observe.ts:34–60 → commands/observe.ts:58–67 → observe-spec.ts:29–56. commands/resolve-docs.ts:61–70 reads the private ref without the old session. Keep reported paths scoped and independent of untrusted message text.

## Testing estimate

First Red in tests/record-tick.git.test.ts:12–20 through runCoordinationRequest, expecting a local resolution question after real execution, a local committed edit and a competing default commit. Use GIT_ALLOW_PROTOCOL=file bun test ./skills/spec/tools/tests/record-tick.git.test.ts -t 'handoff conflict'. Current dispatch blocks. Then exercise a separate reply and independent local status via runCodexObservation under a different ID. Reuse tests/shared-phase-fixture.ts:39–184 but seed its unrelated ledger on main, avoid its peer directory, support file plans and set the actual completed turn. Its recording runner, canned gh and installed-writer-fixture.ts:33–84 substitute only external observations. tests/sync-conflict.ts:89–127 manually supplies a marker and cannot establish caller coverage.

Allow several minutes for disposable Git cases. tests/real-git-allowlist.test.ts:32–84 guards transitive helper use. tests/codex-recovery-assets.test.ts:14–34 covers lazy assets. Keep tests/shared-phase-fixture.ts (184 lines) and runtime/codex/sync-entry.ts (208) under 250. No live probes or tests during recon.
