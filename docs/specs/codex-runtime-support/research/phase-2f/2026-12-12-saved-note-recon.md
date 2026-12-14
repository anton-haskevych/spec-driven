# Recover a saved joined note · rank 2/36 · group P

One phase-exec wave. Independent Codex explorers note_recon (contracts) and test_recon (fixtures and runtime libraries) finished read-only. Owner checked both reports against 032416c5 and clean ecca87a4, including 609f138c and 8c39bde0. Paths below are relative to skills/spec/tools.

## Seam

- runtime/codex/native-joined-handoff.ts:35–44,99–113 already reads a registered board. It requires an exact outbox operation for reconciliation and rejects equal text without a pending attempt. The saved note can outlive that queue entry.
- Historical runtime/codex/phase-note-receipt.ts:31–71,74–122 binds an exclusive local receipt to generation, original entry and the stored handoff. Its progress walk checks single-parent attributed ticks. Historical phase-note.ts:78–87,119–133 requires both prior and live handoffs. Removing one prevents replacement. The paused WORK.md line 15 confirms no safe clear was completed.
- Historical native-joined-handoff.ts:103–119,145–188 also changes publication. Leave that part to 2m. Historical native-update.ts:58,178, paired-board-recovery.ts:41–50,72 and tick-recovery.ts:167 supply missing exports and post-save wiring. No second import or host trial.

## Reuse

- plan/joined-handoff-note.ts:7–15 already checks open questions and omitted records. Compare stored values, never the rendered answer appendix in plan/phase-notes.ts:30–45. plan/state-source.ts:49–57 bounds the spec layout.
- runtime/codex/shared-handoff-scope.ts:85–101 checks the parent delta and requires a previous note. record/replay.ts:46–84 validates the exact attempt trailer. runtime/managed-edit-checks.ts:27–38 checks registration ancestry and identity, without checking plan version. Use node:util deep equality, record views, typed factories and existing Git adapter.

## Testing estimate

First pin a stale writer plan stamp against a valid answered note in tests/phase-note-recovery.test.ts. Expect refusal where the existing stored lookup returns the note. Run bun test ./skills/spec/tools/tests/phase-note-recovery.test.ts. Then use one named case through the existing Git registration with a local record commit, real intent trailer and original receipt. Assert two reads yield the same note and leave answer, tasks, refs and receipt intact.

tests/real-git-allowlist.test.ts:32–75 disallows new Git suites or helper imports of git-repo. tests/context-stored-runtime.git.test.ts:44–55 already creates an isolated fixture but the file is 362 lines. Keep registration only there. Historical tests/phase-note-remote.ts:31–75,182–258 invokes installed paths and publication. Do not execute or import it. No probes or tests during recon.
