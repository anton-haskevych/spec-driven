# Phase 1 — Remove unused code and keep it out

**Goal:** Production code that nothing runs is gone, and `verify` fails when some appears.

**Outcome:** nothing you'd notice, but about a quarter of the plugin's code disappears and every later step gets smaller. Low risk: 45 days of sessions show nobody runs it.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `runtime/codex/`, `runtime/claude/`, `launch/`, `commands/managed-*`, `publish/managed-lane*`, `hooks/managed-feedback*`
- `runtime/codex/candidate.ts`, `tests/codex-candidate.test.ts`, `tests/codex-recovery-assets.test.ts`
- `knip.jsonc`, `package.json`, `.github/workflows/plugin-metadata.yml` (repo root)
- `docs/specs/codex-runtime-support/` (marks only)

## Implementation guidance

The recon, preflight and council notes in `research/phase-1/` hold the plan and its reasons. The council's *Adopted* table is binding, except its row about running every edited real Git file: that is a sweep, which `AGENTS.md` forbids. Run unit tests only.

**Done:** the retired crew scheduler under `tests/support`, the private request flows, the PR-hold code, the `--legacy-project` pilot with the Codex hook's edit checks, and every export production never uses. Production went from 97,600 to 55,600 lines. The guidance in `skills/` describes only what runs. `native-review.md` and `installed-local-cycle.md` are deleted.

**Next, in this order.**

1. **Borrowed types.** 41 files (about 540 lines) hold only types that live code imports. Move each type to the live file that owns it and delete the rest. `core/result`, `core/env`, `board/inputs`, `runtime/worker-readings` and `crew/worker-observation` are type modules on purpose and stay. `runtime-reach.ts` lists them, with their borrowers.
2. **The startup check.** A text scan of every packaged file's relative imports takes 14 ms. Each target must be in the package. A short list names only what nothing imports: entries, `coordinator-main.ts`, `record-status.ts`, hooks, instructions, manifests. One rule for all: a regular file, not empty, inside the package. A test compares the scan with Bun's build graph from every live entry, both ways.
3. **The gate.** `verify` runs Knip for files, exports, types and duplicates (`--production --include-entry-exports --treat-config-hints-as-errors`, about one second, clean today) and `codex.ts --assets`. The manual CI audit runs Knip too. A test compares Knip's hook entries with the manifests and `SKILL.md`.
4. **Lock and marks.** Prune `test-debt.lock.json` with `pruneLock`. `REAL_GIT_CAP` already matches. Mark the retired parts in `codex-runtime-support`, whose code map and technical notes still name the pilot.

`runtime/codex/record-status.ts` is live: `native-entry.md` tells Codex to run it. Readers of receipt files that an older session may still write stay.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Bun's import scan fails silently on some `.ts` files. Knip doesn't have that problem.
- The test debt lock is already over its limits on main. Remove entries with their sites, never raise a count.
- Each group is its own commit, so a mistake is easy to take back.
