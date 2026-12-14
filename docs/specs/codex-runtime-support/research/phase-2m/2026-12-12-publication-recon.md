# 2m publication recon · 2026-12-12

Two independent Codex explorers (caller and regressions), read-only against 18c07396. Paths relative to skills/spec/tools.

## Seam

- runtime/codex/coordination-request.ts:146 → managed-request.ts:124 → phase-dispatch.ts:14 only invokes handoff-conflict.ts:49. The bound request cannot save a note or send code. Installed paths use system readers. Their shared-handoff.ts:186 and commands/managed-handoff.ts:209 also close and release, outside this phase.
- runtime/codex/native-update.ts:31–64 binds cycle readers, original successful entry, completed ready turn and exact skill. managed-edit-checks.ts:41 allows published ancestors. shared-handoff-scope.ts:52–83 checks actor-attributed published prefixes, :159–216 validates a pre-send scope only.
- Historical 372a7ed5 tests/installed-joined-question.ts:18–66 and installed-joined-receiver.ts:59–70 preserve answer bytes, display and time and block open gates or empty answers. H already has mixed suffix, rejected push and lost reply tests at tests/installed-joined-receiver.ts:142–229 and installed-file-rejection.ts:43–91. Read only, no historical execution or import.

## Reuse

runtime/codex/phase-note.ts:69,167 and phase-note-receipt.ts:107 verify the exact saved actor, claim, prior phase, queue and intervening history. Use withManagedEdit and fileHandoffNote for files. Use commands/handoff-intent.ts:91, publish/managed-handoff.ts:127,175 and runtime/codex/pre-send-recovery.ts:55 for immutable evidence, scoped snapshots, leases and rejection. Keep release separate.

## Testing estimate

First Red in tests/record-tick.git.test.ts:13 via tests/shared-phase-fixture.ts:152. Confirm resume, commit work and request a joined note through runCoordinationRequest. Expect the separate save question where dispatch currently blocks. Run bun test skills/spec/tools/tests/record-tick.git.test.ts -t 'phase publication' with isolated Git and file-only protocol. Extend recording fixture for file main, controlled loss/refusal and fresh receiver. No installed harness. phase-note-recovery-git.ts already 242 lines. commands/managed-handoff.ts is 376 lines, coupled to close. Keep new work outside it.
