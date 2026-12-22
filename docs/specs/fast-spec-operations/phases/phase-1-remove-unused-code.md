# Phase 1 — Remove unused code and keep it out

**Goal:** Production code that nothing runs is gone, and `verify` fails when some appears.

**Outcome:** nothing you'd notice, but about a quarter of the plugin's code disappears and every later step gets smaller. Low risk: 45 days of sessions show nobody runs it.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `runtime/codex/`, `runtime/claude/`, `launch/`, `commands/managed-*`, `publish/managed-lane*`, `hooks/managed-feedback*`
- `knip.json`, `package.json`, `.github/workflows/plugin-metadata.yml` (repo root)
- `skills/spec/native-review.md`, `create.md`, `SKILL.md`, `native-entry.md`

## Implementation guidance

The branch `chore/remove-unused-code` already has Knip and a first `knip.json`. Continue there.

Work in two steps. First the 133 files `bunx knip --production --include files` lists. Nothing refers to them. Then move the types that live code borrows from 14 files (listed in wave 2, *Types to move first*) to where they are used, which frees about 100 more.

Go group by group from wave 2's table. For each group read the tests that import it. Delete a case when the code it runs is gone. Keep a case that protects live code. Never weaken an assertion to make a file compile. Then let Knip and `bun check` point at helpers and fixtures nothing uses.

Keep the 11 PR-hold files in wave 2's group C until `codex-runtime-support` phase 6 decides. Name them and that reason where Knip ignores them. `runtime/codex/record-status.ts` is live: `native-entry.md` tells Codex to run it.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Bun's import scan fails silently on some `.ts` files. Knip doesn't have that problem.
- The test debt lock is already over its limits on main. Remove entries with their sites, never raise a count.
- Each group is its own commit, so a mistake is easy to take back.
