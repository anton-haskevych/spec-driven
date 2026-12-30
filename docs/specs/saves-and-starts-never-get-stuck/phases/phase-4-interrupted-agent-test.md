---
work: code
code: true
shape: harness-first
---

# Phase 4 — A test interrupts the agent at every step

**Goal:** Every command that saves documents is cut at every outside call, and an agent that only follows the last line still gets out.

**Outcome:** From now on a new command can't bring stuck saves back without a red check. No visible change yet. About 30 seconds more per pull request.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `tests/interrupted-saves.git.test.ts`, `tests/cutting-runner.ts` (new)
- `tests/real-git/allowlist.ts`
- `.github/workflows/plugin-metadata.yml`
- `scripts/phase-tests.ts` only if the unit test isn't picked up by itself

## Implementation guidance

[Technical §8](../technical.md#8-the-guard). Build the runner first, with a test of its own: it numbers outside calls and makes the n-th never arrive, arrive without an answer, or be turned down in GitHub's words. Then the agent: run, commit once, run again, then do only what the last line says, three times at most.

The rows that get stuck today are expected failures (`test.failing`), so that the table can land before the repairs. Phase 5 turns its own around, 6 and 7 theirs. The probes in `research/2026-12-30-probes/` are the starting point: `save-matrix` for branch saves, `lane-save`, `conflict-fix-matrix`, `main-queue-lost-race`, and `no-notes-hard-cases` for the random histories.

Build the repository once per file and reset it between cases, as the other real Git tests do.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `spec.ts` exits 0 when it refuses. The agent reads the last line, not the exit code.
- A teammate's line may be replaced when the agent had it in its folder and changed it on purpose. The first version of the model's check missed that and raised a false alarm.
- In zsh `$P:refs/heads/main` loses characters. Pass argument lists.
- Only this file runs in CI from the real Git tests. Keep it under a minute there.
