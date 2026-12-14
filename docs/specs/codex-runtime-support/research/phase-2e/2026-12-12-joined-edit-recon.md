# Phase 2e joined edit recon, 2026-12-12

Rank 1/36, group O. The file plan matches all 176 paths and hashes at 032416c5. Phase 2d is complete. No stale flag, parked question or approval gate. One remaining deliverable. Two independent Codex explorers, entry_recon and tests_recon, inspected static source only. One wave resolved the entry and test questions. Paths below start at skills/spec/tools.

## Seam

1. Recovery c5963928 includes 33c91706 as its second parent. The paused inventory and WORK.md rows 13 and 28 match. The only untracked file, tests/fixtures/board-action-proof.ts, matches the paused copy at SHA256 689ae1fdc20a37cce2cc40ac56be2f872e42a47eef62a9b52a5fd6cef7f64fba. Its lines 14–40 seed a joined record. Lines 42–55 prepare an installed trial outside this assignment. The broad historical runtime/codex/board-action.ts:36–42,51–114 is absent here. Recover argv validation and the coordination edit only. No historical execution.
2. Current commands/managed-board.ts:61–112,120,145–146,186–215 is identical to recovery. Its lease, writer check, refreshed sessions, attribution, registration and end already work. commands/session.ts:62–81 pins the caller's document across retries. Keep these paths. Registration grants no claim.
3. runtime/codex/coordination-request.ts:39–58,92–103 parses edit and optional --from. Generic reply board is unscoped. board-invocation.ts:43–55,177–198 can discover live hosts and consume other requests. The source test must supply explicit approval. Never invoke that route.
4. commands/managed-plan-edit.ts:74–113 checks the pinned tip, task, layout and protections. commands/managed-plan.ts:38–99 and sessions/stamp.ts:30–65,72–90 verify the checkout, queue, writer and stamp on the same change. context/plan-author.ts:22–64,74–101 derives the editor from the three-path commit even after end. Read it via plan/read-plans.ts:116–119. The eight-character label alone cannot prove identity.

## Reuse

Use board-invocation-target.ts:53–65,84–95 for unique resolution. The factory at tests/record-factories.ts:11–25 repeats text across phases. Use it to challenge ambiguity. Follow the exact, unmodified approval scope in runtime/codex/paired-plan.ts:180–195. Its installed composition calls paired-board-writer.ts:28–39 and installed-selection.ts:69–83. writer-pair.ts:97–104 reaches writer-host.ts:60–62 and runtime/claude/installation.ts:53. crew-registry-read.ts:122 reaches crew-registry-capacity.ts:46–48,98. Neither path belongs in this source check.

Use the typed approach in tests/managed-board.test.ts:63–81 and tests/runtime-claim-factories.ts:4–12 for two Codex identities, both candidate records, controlled inspection and coverage. Keep writer-contract.ts:41–57,75–95 and writer-state.ts:62–83 intact. Use tests/git-repo.ts:7–19,80–103 with file transport and fresh cleanup. Avoid the gh fallback at core/run.ts:103–108.

## Testing estimate

First assertion in tests/board-action.test.ts via `bun test ./skills/spec/tools/tests/board-action.test.ts` expects the scoped edit routed to phase 1, task 1.1 with exact text. An initially refusing entry should return no target. A load failure would only establish missing setup. Negative cases must show no authorization or write.

The seed lacks a complete driver. Use tests/fixtures/board-action-proof.ts and an injected tests/board-action-remote.ts check like tests/managed-plan-remote.ts:17–55. One disposable Git scenario should cover both registrations, refusal, one approved update, stale replay and caller-only removal. Verify current readback, stable peer and independent main. tests/real-git-allowlist.test.ts:32–75 permits no extra collected Git file or value import of the repo helper outside its existing boundaries. Shared test registration is reserved.

No existing file needs growth. managed-board.ts has 215 lines, paired-plan.ts 204 and paired-session.ts 237. Separate pure routing from record I/O. The main risks are copying native approval policy, widening into 13 unrelated routes and confusing a current registration with proof of authorship.
