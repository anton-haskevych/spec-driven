# Code Map — Safe to Close

Load-bearing files this spec depends on or introduces. Only list files a new agent
needs to know exist to navigate the code — not every file that's touched.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/publish/resolve-docs.ts` | Docs conflict → throwaway tree at origin tip → guarded lease push (`codeOnDefaultBranch` is blind to merges: project `gotcha-merge-commit-hides-files-from-log-name-only`) | 1 |
| `skills/spec/tools/publish/resolve-docs-sides.ts` | Branch vs main-checkout docs side and catch-up (takes main's resolved copies) | 1 |
| `skills/spec/tools/publish/resolve-docs-tree.ts` | Round state in the tree's git dir; tree removal; stale-tree reap | 1 |
| `skills/spec/tools/core/merge-tree.ts` | The one `git merge-tree` parser (publish, sync-main, board) | 1 |
| `skills/spec/tools/close/verdict.ts` | Pure facts → verdict (rule table, first match wins); `close/paths.ts` splits uncommitted paths; `close/sentence.ts` the four forms | 2 |
| `skills/spec/tools/close/gather.ts` | Reads every fact as a `Result` through `Git` + `GhClient`; fault-injection tested (project `principle-fault-inject-a-gatherer-that-can-say-safe`) | 2 |
| `skills/spec/tools/commands/close-check.ts` | Parse, scope (spec dir, lane entry from the record), `Also here:` line, print | 2 |
| `skills/spec/tools/core/preview-paths.ts` | `previewPaths` (moved from `publish/push.ts`) | 2 |
| `skills/spec/tools/core/json.ts` | `parseJson` (moved from `pr/gh-records.ts`; no re-export there). The frozen 2.51.0 fixtures name it through `manifest.json` `relocated` (project `gotcha-frozen-fixture-imports-change-only-relocated`) | 7 |
| `skills/spec/tools/doctor/ledger.ts` | `checkSupersededRows` (row vs `superseded-by:`, both ways) and `liveSuccessor`; the row flag is `IndexRow.superseded` in `core/ledger-index.ts` | 4 |
| `hooks/hooks.json` | The plugin's every-session hooks (recorder + Stop); pinned by `tests/plugin-hooks-wiring.test.ts`, which runs each command | 5 |
| `skills/spec/tools/hooks/spec-writes.ts` | PostToolUse recorder of spec-doc writes, every session; keyed on `gitRoot` (project `gotcha-find-project-dir-is-not-the-git-root`); owns the record file | 5 |
| `skills/spec/tools/hooks/unsaved-work.ts` | Stop hook on this session's unsaved spec docs: pure `unsavedResponse`, glue `unsavedWorkResponse` (fault-injection tested) | 5 |
| `skills/spec/tools/hooks/context-budget.ts` | 500K / 700K nudge inside `/spec` | 6 |
| `skills/spec/tools/core/session-state.ts` | Per-session tmp state file, atomic write | 6 |
| `skills/spec/tools/sessions/usage.ts` | Context tokens from a transcript tail (project `gotcha-transcript-usage-repeats-per-content-block`) | 6 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/workspaces/changes.ts` | `unsavedPaths` (literal paths, `--cc`) and the shared `hasRemote` guard, beside `treeWork` | project `gotcha-merge-commit-hides-files-from-log-name-only` |
| `skills/spec/tools/publish/snapshot.ts` | `pendingSpecDocs`: the one definition of "docs not on main" (minus files equal to main); `buildSnapshot` calls it | `decision-merged-pr-head-counts-as-on-remote` |
| `skills/spec/tools/publish/publish.ts`, `sync-main.ts` | The two refusal lines that name resolve-docs; origin-first-parent rule | `decision-docs-conflict-resolved-on-main` |
| `skills/spec/tools/workspaces/changes.ts` | `uncommittedPaths`, `commitsOnNoRemote` (typed, no-remote guard), `commitsNotOn`, `ownCommitPaths`; `treeWork` projects them | |
| `skills/spec/tools/pr/gh.ts` | `prLookup` (found / none / failed), `baseRefName` in `PR_FIELDS` | |
| `skills/spec/tools/publish/push.ts` | `codeOnDefaultBranch` reads `-z` and refuses on a failed log | |
| `skills/spec/tools/trees/lane-facts.ts` | Tree-scoped lane merged-back fact, on `ownCommitPaths` | |
| `skills/spec/tools/publish/merge-back.ts` | `pushLane` saves again after publish | |

## External references

- `~/.claude/hooks/REFERENCE.md` — hook events, payloads, output protocol
