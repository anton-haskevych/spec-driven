# Phase 1 — Remove unused code and keep it out

**Goal:** Production code that nothing runs is gone, and `verify` fails when some appears.

**Outcome:** nothing you'd notice, but about a quarter of the plugin's code disappears and every later step gets smaller. Low risk: 45 days of sessions show nobody runs it.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `runtime/codex/`, `runtime/claude/`, `launch/`, `commands/managed-*`, `publish/managed-lane*`, `hooks/managed-feedback*`
- `runtime/codex/candidate.ts`, `tests/codex-candidate.test.ts`, `tests/codex-recovery-assets.test.ts`
- `knip.jsonc`, `package.json`, `.github/workflows/plugin-metadata.yml` (repo root)
- `skills/spec/native-review.md`, `create.md`, `SKILL.md`, `native-entry.md`

## Implementation guidance

The recon, preflight and council notes in `research/phase-1/` hold the plan and its reasons. The council's *Adopted* table is binding, except its row about running every edited real Git file: that is a sweep, which `AGENTS.md` forbids. Run unit tests only.

**Done:** the retired crew scheduler under `tests/support`, the private request flows, and the unused PR-hold code (Anton, December 22). About 100 files stay only because live code borrows types from them.

**Next, in this order.** Moving the borrowed types first would be wasted work, because most borrowers go too.

1. **The pilot.** Remove `runCodexEntry`, `parseInvocation`, `parseIdeaInvocation` and the `--legacy-project` branch. Delete `LocalPilot` first and let `bun check` list the rest: the `workflow`, `context` and `runner` options of `dispatch.ts`, the branches in `commands/` and `context/`, `runtime/workflow-capabilities.ts`, `runtime/planning.ts` (keep `isPlanningMode`, `PlanningMode` and `prepLenses` in `context/planning.ts`). `codexIdentity`, `taxonomy`, a smaller `CodexEntryDeps` and `--observe` stay. One test keeps `--legacy-project` refused.
2. **The Codex hook.** The pilot was the only writer of its scope. Keep `recordEdits`, the Stop notice and `endScope`, drop everything behind `readScope`. `codex-hooks/hooks.json` loses `PreToolUse`, and `PostToolUse` matches `^apply_patch$`.
3. **Unused exports**, then the types that are still borrowed (homes are in the recon note), then the files that frees.
4. **The startup check.** A text scan of every packaged file's relative imports takes 14 ms. Each target must be in the package. A short list names only what nothing imports: entries, `coordinator-main.ts`, `record-status.ts`, hooks, instructions, manifests. One rule for all: a regular file, not empty, inside the package. A test compares the scan with Bun's build graph from every live entry, both ways.
5. **The gate.** `verify` runs Knip for files, exports and types (`ignoreExportsUsedInFile`, entry exports, stale config as errors) and `codex.ts --assets`. The manual CI audit runs Knip too. A test compares Knip's hook entries with the manifests and `SKILL.md`.
6. **Guidance and lock.** Remove the pilot from `native-entry`, `native-review`, `installed-local-cycle`, `capabilities`, `execute`, `handoff`, `update`, `resume`, `review`, `prep` and `SKILL.md`. Prune `test-debt.lock.json` with `pruneLock`, set `REAL_GIT_CAP` to the real count, and mark the retired parts in `codex-runtime-support`.

`runtime/codex/record-status.ts` is live: `native-entry.md` tells Codex to run it. Readers of receipt files that an older session may still write stay.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Bun's import scan fails silently on some `.ts` files. Knip doesn't have that problem.
- The test debt lock is already over its limits on main. Remove entries with their sites, never raise a count.
- Each group is its own commit, so a mistake is easy to take back.
