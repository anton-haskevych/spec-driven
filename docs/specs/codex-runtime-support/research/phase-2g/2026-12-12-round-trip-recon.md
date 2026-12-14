# 2g round trip recon · 2026-12-12

Rank 20/36, O, INT1 5f8331b065f229b09581c75c26488b551f20a520. All 183 plan paths and digests matched. Phase 2e is complete. Two independent Codex phase-exec reports, authority and fixtures, were checked against source. One wave settled the scope. Paths below start at skills/spec/tools.

## Seam

- commands/managed-join.ts:50–85,123–196 supplies approval, writer pair, queue, lease and live references to commands/join.ts:56–79. Initial import uses plan/join-tasks.ts:19–45 and preserves checked evidence. runtime/codex/paired-plan.ts:81–133,180–199 fences the reviewed transition. The lower level request alone lacks the record pin.
- commands/managed-tidy.ts:108–157 checks registration and changed holders. runtime/codex/join-tree.ts:39–84,103–151 checks the published source, registration version and exact approved tick changes. A tick can advance the SHA without raising planVersion. runtime/codex/board-action.ts:58–96 edits a registered task through commands/managed-board.ts:61–122.
- commands/managed-export.ts:147–199,219–262 previews the current board, stages bannered files, removes only selected documents and ends the standalone stamp before banner removal. tests/paired-export-remote.ts:98–121 and tests/managed-export.test.ts:184–191 stop at a lost reply with no plan left to preview. plan/phase-writer.ts:58–65 and plan/read-plans.ts:41–55 correctly block file writes in this state.
- runtime/codex/unjoin-guard.ts:29–69 requires exact reconstruction. plan/ops/tick.ts:81–91 includes attribution that plan/export.ts:27–33 cannot represent. Test imported branch ticks separately from a lossless file-backed plan. Preserve that refusal.

## Reuse

Use the original ExportScope, previewExport, board writer, published snapshot guard, live record versions, workspace lease and claims/atomic-file.ts:31–47 compare-and-replace. Record writes already fence layout and lease at record/write.ts:28–53. No dispatch, general retry, legacy recordExport or new storage. See in-flight/phase-2e.md:22 and research/phase-6/2026-12-12-installed-workflows.md:97–99 for banner and two-commit precedent.

## Testing estimate

First reproduce the lost acknowledgement on a fresh file-only origin after the spec deletion. The existing retry refuses. Expect an authorized recovery to restore writable files with progress and cards intact. Start in tests/fixtures/join-round-trip.ts using tests/git-repo.ts:15–40,80–104 with Git-only sync/async runners, tests/join-fixtures.ts:6–30, tests/record-factories.ts:58 and synthetic pair as in tests/managed-join-remote.ts:26–58. Run bun ./skills/spec/tools/tests/fixtures/join-round-trip.ts in isolated environment. Add focused pure checks for stale or ambiguous evidence. No shared suite run. tests/join-command.git.test.ts:51–83 includes installed cases. tests/real-git-allowlist.test.ts:32–75 excludes fixtures. No linked PR numbers to invoke gh.

Managed join 196 lines, phase writer 100, record write 61. Leave the existing oversized execute and managed-export untouched. Extract policy from Git and disk effects. The 2e test factory is private. Do not reuse an installed harness.
