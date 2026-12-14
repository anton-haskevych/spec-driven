# Release recon · 2026-12-12

Rank 16, lane P, cc7dcffc. Independent read-only Codex explorers publication_recon and cleanup_recon. No tests. Paths relative to skills/spec/tools.

## Callers and reuse

- runtime/codex/coordination-request.ts:165–178 accepts one PhaseBinding or LaneReaders. phase-handoff.ts:25–54 binds the installed actor and original ready entry. phase-publication.ts:92–139 and phase-approval.ts:61–87 reconstruct the publication and approved retry. commands/phase-send.ts:44–54 confirms exact docs. The publication caller can send again on other branches of its logic.
- runtime/codex/lane-request.ts:93–143 derives the phase from a live reservation. lane-publication.ts:27–46,96–117 and publish/managed-lane-attempt.ts:32–57 reconstruct the decisions and tested destination. After release the original claim and registration disappear. Preserve their identity independently of a fresh target search.
- commands/close-check.ts:42–72 builds lane context. close/gather.ts:34–57 and close/verdict.ts:62–92 cover PR, remote, docs and board. publish/managed-handoff.ts:84 rejects a lane. commands/managed-handoff.ts:125–142 combines ordinary close and release. Reuse claims/managed-store.ts:109–195 and claims/release-recovery.ts:88–155 for lock, payload and exact mirror checks. commands/handoff-recovery.ts:44–68 accepts net session deletion, insufficient to identify this attempt.

## Test estimate

After real readback in tests/phase-publication-git.ts:148–183, ask for release via runCoordinationRequest. Expect a separate question with unchanged refs. The dispatcher currently refuses it. Run bun test skills/spec/tools/tests/record-tick.git.test.ts -t 'phase publication' with isolated Git. Use tests/publish-merge-back.git.test.ts:175–190 for the reviewed lane. Add synchronous recorded PR responses before the Git-only runner, release turn history, specific lost reply and late-change controls. Keep actual Git and registration effects. Extract separate cases and command policy. Avoid growing commands/managed-handoff.ts (376 lines), publish/managed-lane.ts (247) and phase-publication-git.ts (224). Lease callbacks mix reads and policy. Separate proof verification from mutation.
