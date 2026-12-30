---
work: code
code: true
shape: harness-first
---

# Phase 4 — A test interrupts the agent at every step

**Goal:** Every command that saves documents is cut at every outside call, and an agent that only follows the last line still gets out.

**Outcome:** From now on a new command can't bring stuck saves back without a red check. No visible change yet. About 30 seconds more per pull request.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `tests/interrupted-saves.git.test.ts`, `tests/interrupted-saves-table.ts`, `tests/cutting-runner.ts` and a unit test for new commands (new)
- `tests/real-git/allowlist.ts`
- `.github/workflows/plugin-metadata.yml`
- `scripts/phase-tests.ts` only if the unit test isn't picked up by itself

## Implementation guidance

[Technical §8](../technical.md#8-the-guard). Build the runner first, with a test of its own: it names outside calls and makes the chosen one never arrive, arrive without an answer, be turned down in GitHub's words, or kills the process there. Then the agent: run, commit once, run again, then do only what the last line says, three times at most.

The rows that get stuck today name their exact end, and the case checks it, so that the table can land before the repairs. `test.failing` would also be content with a broken harness. Phase 5 changes its own rows, 3, 6 and 7 theirs. Phase 2 changes what a refused push says, so bring in main once PR A is merged. Results carry no `next` command yet, so until phase 5 the agent's step stands in the row. The probes in `research/2026-12-30-probes/` are the starting point: `save-matrix` for branch saves, `lane-save`, `conflict-fix-matrix`, `main-queue-lost-race`, `no-notes-hard-cases` for the random histories, and `code-through-saves` for what happens to code. The first model never changed code on main, so it missed that the save it describes took code back.

Build the repository once per file and reset it between cases, as the other real Git tests do.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `spec.ts` exits 0 when it refuses. The agent reads the last line, not the exit code.
- A teammate's line may be replaced when the agent had it in its folder and changed it on purpose. The first version of the model's check missed that and raised a false alarm.
- In zsh `$P:refs/heads/main` loses characters. Pass argument lists.
- Only this file runs in CI from the real Git tests. Keep it to about a minute there, half for the table and half for the histories.
