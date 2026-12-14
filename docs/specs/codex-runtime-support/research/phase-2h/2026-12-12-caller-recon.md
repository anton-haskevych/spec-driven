# Phase 2h caller recon, December 12

Rank 21/36 · O · e9e2e62e. All 260 plan paths, 98 INT9 checks, 23 original receipts and 11 original files matched. The old tip 85bccf28 has one parent 281237fe already in H. Two independent read-only Codex explorers (caller, proofs) agreed on the gap. No tests during recon. Paths below start at skills/spec/tools.

## Seam and reuse

- runtime/codex/coordination-request.ts:86–89,146–170 reaches board-invocation.ts:156–199 and paired-plan.ts:138–199. Leave P's phase dispatch alone. The earlier board-action.ts:33–39 edit-only adapter is insufficient. Existing preview binds published files, unclaimed work and dependency checks via phase-structure-source.ts:79–135. Preserve them.
- field-command.ts:25, record-sync.ts:74, field-request.ts:67 and field-conflict.ts:140 drive original-editor recovery. field-request-preview.ts:36–56 binds raw bytes and prior value. Reuse the approved plan, actual writer, temporary registration cleanup and receipt checks. plan-apply.ts:141 calls its own guarded draft publication and stub writer.
- At the recovered tip board-decision.ts:210 and phase-structure.ts:213 need a leased caller. Their 249/242 lines leave little room. record/replay.ts:74 checks all attempts. phase-note-receipt.ts:115–135 requires a single original handoff attempt.

## Testing estimate

Register both standalone proofs in tests/record-plan-changes.git.test.ts:35 using fresh beforeAll repositories. Include the registered original-save control at tests/context-stored-runtime.git.test.ts:56 only. Start with a two-task approval through runCoordinationRequest. Assert one version and exact stamp, rejected stale reply and zero extra publication. The existing private PhaseBinding refuses board input. Without a safe host port the first run must stop before native discovery. Use installed-writer-fixture.ts:33 with synthetic observations and a recording Git runner as in shared-phase-fixture.ts:40–117. Run bun test on the named Git file with a specific scenario. No live trials.
