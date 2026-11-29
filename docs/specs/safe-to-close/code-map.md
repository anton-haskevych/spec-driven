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
| `skills/spec/tools/close/verdict.ts` | Pure facts → verdict (rule table); `close/sentence.ts` the four forms; `close/gather.ts` reads git + gh | 2 |
| `skills/spec/tools/hooks/spec-writes.ts` | PostToolUse recorder of spec-doc writes, every session | 5 |
| `skills/spec/tools/hooks/unsaved-work.ts` | Stop hook on this session's unsaved spec docs | 5 |
| `skills/spec/tools/hooks/context-budget.ts` | 500K / 700K nudge inside `/spec` | 6 |
| `skills/spec/tools/core/session-state.ts` | Per-session tmp state file, atomic write | 6 |
| `skills/spec/tools/sessions/usage.ts` | Context tokens from a transcript tail (project `gotcha-transcript-usage-repeats-per-content-block`) | 6 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/publish/snapshot.ts` | `snapshotBase`/`specDocChanges`: the one definition of "docs not on main" | `decision-close-scoped-to-session` |
| `skills/spec/tools/publish/publish.ts`, `sync-main.ts` | The two refusal lines that name resolve-docs; origin-first-parent rule | `decision-docs-conflict-resolved-on-main` |
| `skills/spec/tools/workspaces/changes.ts` | `treeWork`, `commitsOnNoRemote` (no-remote guard) | |
| `skills/spec/tools/trees/lane-facts.ts` | Tree-scoped lane merged-back fact | |
| `skills/spec/tools/publish/merge-back.ts` | `pushLane` saves again after publish | |

## External references

- `~/.claude/hooks/REFERENCE.md` — hook events, payloads, output protocol
