# Phase 1 — Remove unused code and keep it out

**Goal:** Production code that nothing runs is gone, and `verify` fails when some appears.

**Outcome:** nothing you'd notice, but nearly half of the plugin's production code is gone (97,600 to 54,700 lines) and every later step gets smaller. Low risk: 45 days of sessions show nobody runs it.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `runtime/codex/`, `runtime/claude/`, `launch/`, `commands/managed-*`, `publish/managed-lane*`, `hooks/managed-feedback*`
- `runtime/codex/candidate.ts`, `tests/codex-candidate.test.ts`, `tests/codex-recovery-assets.test.ts`
- `knip.jsonc`, `package.json`, `.github/workflows/plugin-metadata.yml` (repo root)
- `docs/specs/codex-runtime-support/` (marks only)

## Implementation guidance

The recon, preflight and council notes in `research/phase-1/` hold the plan and its reasons. The council's *Adopted* table is binding, except its row about running every edited real Git file: that is a sweep, which `AGENTS.md` forbids. Run unit tests only.

**Done:** the retired crew scheduler under `tests/support`, the private request flows, the PR-hold code, the `--legacy-project` pilot with the Codex hook's edit checks, every export production never uses, and the borrowed types. Production went from 97,600 to 54,700 lines. The guidance in `skills/` describes only what runs.

- **Borrowed types.** Most served branches nobody called, so those branches went and few types moved. Five modules hold only types on purpose: `core/result`, `core/env`, `board/inputs`, `runtime/worker-readings`, `crew/worker-observation`.
- **Startup check.** `runtime/codex/package-imports.ts` scans the imports, `candidate.ts` lists only what no module imports.
- **Gate.** `verify` runs `bun run unused` (Knip) and `codex.ts --assets`. The manual CI audit runs Knip.
- **Lock.** `test-debt.lock.json` went from 1,744 to 376 entries. 64 sites that were never locked still fail the audit, most of them from `main`.

`runtime/codex/record-status.ts` is live: `native-entry.md` tells Codex to run it. Readers of receipt files that an older session may still write stay.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Bun's import scan fails silently on some `.ts` files. Knip doesn't have that problem.
- Each group is its own commit, so a mistake is easy to take back.
