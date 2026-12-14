# Phase 2f private save · rank 2/36 · group P

One phase-exec wave. Independent read-only Codex explorers save_recon and proof_recon traced authority and fixtures respectively. Owner verified against e201b1e4 and clean ecca87a4 (second parent 609f138c), matching paused WORK.md:15 and inventory.json. References below start at skills/spec/tools.

## Seam

- tests/phase-note-recovery-git.ts:102–118 simulates offline delivery and writes the receipt itself. runtime/codex/native-joined-handoff.ts:100–115 uses recoverPhaseNote only with a queue. A feature retry is a separate operation.
- runtime/codex/paired-board-recovery.ts:40–75 pins the board and HEAD and reserves the exact paired-progress intent. record/replay.ts:19–39 retires the queue after a successful push. Capture the original attempt during reserve. Preserve payload order for the trailer at replay.ts:55–84.
- Historical phase-note.ts:61–147 binds held update, approval and save. Historical phase-note-receipt.ts:31–43 reads the actual attempted handoff and creates the exclusive proof. Historical paired-board-recovery.ts:41–50,72 uses async context. Current phase-note.ts:17–71 is stricter on progress. Current native-update.ts:160,201 and tick-recovery.ts:134 expect only the pickup note. A pending tick conflicts with the empty queue check at phase-note-receipt.ts:66.

## Reuse

Use the current entry proof (entry-recovery.ts:21–40), managedBoard (commands/managed-board.ts:61–110), managed-progress.ts:77–99,146–174,229–265 and trackedProgress. These own writer checks, claim, note edit, stamp and queue. Use registeredHandoffNote for plan and questions, originalJoinedPhase for the exact note delta, and createExclusive for the receipt. Retain clear refusal per shared-handoff-scope.ts:85–101. No publication or CLI imports from historical work.

## Testing estimate

Use tests/context-stored-runtime.git.test.ts:44–57 with one named async case and a phase-note helper. Start with a real managedBoard note through trackedProgress on a disposable bare origin. After verified landing and queue retirement expect one retained receipt, currently zero. Run bun test ./skills/spec/tools/tests/context-stored-runtime.git.test.ts -t '^saves a private phase note'. Then use the new private operation end to end and retrieve twice, counting sends. Mirror managed-progress-remote.ts:37–87 with claims-managed-fixture.ts:16–57, record-factories.ts:11–55,87–111 and Git-only runner. Estimate one fixture plus focused assertions.

Keep the 362-line registration file unchanged in size or untouched. native-update.ts is 220 lines, tick-recovery.ts 216 and existing fixture 208. Allowlist at tests/real-git-allowlist.test.ts:32–75 requires type-only Git helper imports. No tests run in recon. Never invoke default installed selection or roster. Writer-pair.ts:96–103 reaches writer-host.ts:59–63 and runtime/claude/installation.ts:53. Crew-registry-read.ts:122 reaches crew-registry-capacity.ts:48,98.
