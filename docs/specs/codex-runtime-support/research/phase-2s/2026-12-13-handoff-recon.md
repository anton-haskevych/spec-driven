# Phase 2s · Scoped handoff recon

Independent read-only Codex explorers seams and proof inspected fc7a6615. Paths below are relative to skills/spec/tools. Both 22e7ec7b and 6e621674 handoff §§3–4 send according to docs policy and release without a second instruction. The later workflow adds explicit close verification and registration cleanup. Lane merge-back belongs to 2t.

## Seam

runtime/codex/coordination-request.ts:185–206 reaches managed-request.ts:124–142. The captured native call takes managed-invocation.ts:126–177 and native-handoff.ts:59–65 or native-joined-handoff.ts:166–177. An observed PhaseBinding takes phase-dispatch.ts:10–14 and phase-handoff.ts:37–46,90–106. Both paths interrupt settled decisions. The paired controller in runtime/claude/handoff-authority.ts:31–52 still needs independent evidence.

## Reuse

Use native-update.ts:34–79 and native-execute-entry.ts:41–46 for same-turn versus later-turn evidence. Keep the protected note receipt and queue checks in phase-note-receipt.ts:47–97 and phase-note-reconcile.ts:13–41. commands/phase-send.ts:44–79 distinguishes a complete rejection from an unanswered send. commands/handoff-release.ts:44–127 checks close and exact child, then mirror. Compare joined-work-release.ts:8–32 and the existing 3gc worker result, independently verified by worker-publication.ts:83–107.

## Testing estimate

Replace the manual file commit and routine answers at tests/managed-request-remote.ts:118–156. Run bun test ./skills/spec/tools/tests/claims-live.git.test.ts -t 'native pickup surface-execute' with isolated Git and controlled catalog, socket, process and PR boundaries. Expect closed from one handoff with note on the executing turn. The current file route blocks. Exercise the second binding in record-tick.git.test.ts:15–31 via shared-phase-fixture.ts:168–214 and publication-transport.ts:7–40. Preserve successor, queue, release and lease assertions at release-cases.ts:52–111. Avoid growth in coordination-request.ts (248 lines), native-pickup test (263) and phase-publication-git.ts (229). The duplicated handoff policy couples host capture and Git effects.
