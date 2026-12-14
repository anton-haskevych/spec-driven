# Phase 4a · Recover local prep · 2026-12-12

Rank 27/36, I, 2d and 4d complete. Private source at 032416c5306d688ceab7b56c54ea761f914878d6. Both copies matched all 176 plan hashes. References below are relative to skills/spec/tools.

## Seam

One phase-exec wave. Codex authority traced decision and overlap checks. Codex fixtures traced test tooling and process boundaries. Both read only. I checked both reports against source. In particular tests/planning-entry-cases.ts:40 already returns nextCursor null, contrary to the fixture report.

- runtime/codex/author-review-cycle.ts:58–73 passes requireCapture. planning-entry-native.ts:16–76 binds the selected skill, active author and ordered turns. planning-entry.ts:62–73,99–126 recognizes promotion or seed, but cannot orient a fresh author to committed research alone. ../prep.md:39–44 assumes a brief and overlaps phases-only folders.
- runtime/planning.ts:35–52,64–90,114–165,202–239 owns both checkout checks, board and file precedence, prep ancestry and lens validity. planning-request.ts:70–97 already reports missing lenses. planning-entry-local.ts:57–90 preserves the original idea. planning-decisions.ts:26–67 and planning-commit.ts:53–70 require exact, separate evidence. Keep the same questions for author-review-plan.ts:28–47.
- Compared current default-plan-qa dfa796230b3c45931f2aca62d15592c39d857879 with pause inventory and WORK.md:16,33. Both full-index binary diffs and untracked file matched byte for byte, all eight working hashes matched. Baseline blobs agree. Staged 308c7c2e79fba36ad9c2f407d49b0e2b16039b30 contributes approval scenarios only. Later unstaged and untracked layer contributes missing brief recovery and refusal tests. No installed rehearsal.

## Reuse

Use planning-entry-local.ts:118–175 for clean state and conditional updates, planning-spin-off.ts:35–57,163–186 for the starting tree pattern and seed precedence, idea-request.ts:189–208 for capture. Use gitAt with injected runners, parseFrontmatter, planningStatus and prepLenses. Keep the existing quote including its internal spaces. No new permission, control file or publication route.

## Testing estimate

First red in tests/planning-prep-cases.ts via a fresh local Git pair and tests/planning-entry-cases.ts:13–75 typed RPC fixture with capture required. One committed implementation wave, no brief. Expect read-only prep listing its path, unchanged HEAD, no approval. Today it refuses. Use the same exported cases with a disposable local harness under .git, exact command after audit. tests/git-repo.ts:80–103 seeds via push, so use push-free fixture initialization here. tests/planning-fixture.ts:5–30 supplies waves and quote. tests/stub-runner.ts:43–54 and tests/planning-entry.test.ts support pure checks.

The entry mixes selection, mutation and authorization in 120 lines. Split before extending. The local helper is 176 lines, request 134, focused tests 185/202. pilot-workspace.git.test.ts:30–33,80–82 is already 446 lines. Move its planning rows to focused cases and shrink registration. No new Git file or guard change. Historical CLI and mixed review tests have side effects beyond this assignment.
