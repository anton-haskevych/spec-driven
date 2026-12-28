# Phase 2 preflight, 2026-12-27

## Findings that change the plan

- plan/file-obligations.ts:48–55,76–86 would reject stale ticks after simply filtering the merge. Reconcile completion and evidence consistently in validation. Preserve malformed checklist, gate, dependency and unmatched work refusals.
- mainline/committed-files.ts:33–49 and mainline/main-documents.ts:12–17 would enumerate unrelated plans for every cold baseline. Reuse the checked blob reader with a literal selection.
- tests/join-command.git.test.ts:31–32,156–168 injects only the synchronous runner. Keep its committed tick and HEAD fallback coverage. Observe both runners for dirty edits and repeat tidy.

## Design and house rules

commands/join.ts:83–101 owns the published target. Worktree discovery owns Git paths and comparison results. plan/join.ts:62–87 owns reconciliation, using plan/join-tasks.ts:51–84 for identity and compatibility. Allow no worktree I/O in those rules. Keep whole-project upkeep in plan/upkeep-holders.ts:12–23. tests/runtime-boundaries.test.ts:139–144 checks import direction. The direct caller test observes scope and both refs, which import checks cannot.

## Amendments

1. Share exact committed comparisons per operation. Read current edits separately per folder. Resolve moves across the committed and current locations. Refuse ambiguity or lost files before writes.
2. Use the same task comparison in merge and validation, including stale completion marks. Preserve crew's landed-head knowledge at commands/crew/spec-branch.ts:78.
3. Plan inside the fresh-tip callback in core/land-on-main.ts:50–59. Pass only candidate paths into local and remote checks. Extend the existing Git scenario without adding a repo build.

## Defaults applied

Use existing checked blob reads and isolated runners. Leave full-project upkeep unchanged.

## Forks for you

None.
