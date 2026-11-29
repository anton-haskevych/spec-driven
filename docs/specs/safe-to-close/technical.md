# Safe to Close — Technical

Ground truth: `research/2026-11-28-wave-1-publish-local-work-budget.md`, `research/2026-11-28-wave-2-hooks-reconcile-conflicts.md`,
`research/2026-11-28-craft-safe-to-close.md`. `T/` = `skills/spec/tools/`.

## Commands

### `spec.ts close-check [--json]`

Read-only. Answers "what does this tree hold that is not on its way to main". Fetches origin once (5 s limit; offline →
reads local refs and says so).

Facts, each from an existing piece:

| Fact | Source |
|---|---|
| uncommitted paths, split spec docs / code | `git status --porcelain -z` (as `treeWork`, `T/workspaces/changes.ts:58–79`), `unsavedCodePaths` (`T/publish/push.ts:39–42`) |
| commits on HEAD no remote has | `rev-list --count HEAD --not --remotes` (`treeWork`) |
| branch pushed but no PR (not default branch, not a lane) | `ghClient().prView(<branch>)` (`T/pr/gh.ts:44`); ledger `gotcha-pr-status-verdict-none-is-not-no-pr` |
| PR state when there is one | same `prView`: open / merged (match `headRefOid`, ledger `gotcha-squash-merged-branch-is-not-an-ancestor`) |
| local default branch ahead of origin | `mainAhead` (`T/board/main-ahead.ts:19–24`) with the fetched base |
| spec docs committed here but not on origin/main (`docs: main`) | diff of `docs/specs/**` between HEAD and `origin/<default>`, deletions included |
| lane not merged back | lane facts (`T/crew/lane-close-out.ts:38`) |

Result (tagged union in `T/publish/close-check.ts`):

```ts
type CloseCheck =
  | { kind: "safe"; where: "main" }
  | { kind: "safe"; where: "branch"; branch: string; pr: number }
  | { kind: "blocked"; reason: CloseBlocker };   // the first blocker, in the order above
```

Output, one line: `Close: safe · docs on main · nothing local` | `Close: safe · on the remote in PR #1412
(feat/x-pr-a)` | `close-check: <blocker> — <next step>`. `--json` prints the union. Modes turn it into the sentence
(design.md → *The close sentence*). Refusal lines exit 0 like every command (ledger `gotcha-spec-ts-exits-0-on-refusal`).
Added to `LOCAL_REPORTS` (`T/runtime/workflow-capabilities.ts:10,35`) as read-only.

### `spec.ts merge-main [--push]`

Brings `origin/<default>` into this checkout so a refused send can go again.

- **Feature branch / lane-less tree:** `notReady` (uncommitted changes or a merge in progress → refuse), fetch, `git merge
  --no-edit origin/<default>`. Conflict → left in progress, `merge-main: conflicts in <paths> — resolve them (spec docs:
  keep both sides' lines), commit, then send again`. Clean → `Merged main: <n> commits`.
- **Main checkout:** never merges in the checkout. Adds a throwaway worktree at `<git-common-dir>/spec-driven/merge-main/`
  on a temp branch from local `<default>`, merges `origin/<default>` there, prints the worktree path and the conflicted
  paths. The session resolves and commits there; `merge-main --push` pushes that merge to `origin/<default>`, removes the
  worktree, and runs sync-main, which fast-forwards the checkout. Code commits on local main → refuse (as `push.ts:90–95`).
- **Lane:** refuse with the existing `laneRefusal`; lanes use `merge-back`.

Code: lift `mergeIn`, `conflictedPaths`, `notReady` from `T/publish/merge-back.ts:63–84` into `T/publish/merge-in.ts`
(neutral result type `MergeIn = { kind: "merged"; commits } | { kind: "conflict"; paths } | { kind: "refused"; reason }`);
merge-back's `mergeLane`/`pushLane` call it. One merge-tree parse in `T/publish/merge-tree.ts` returning
`{ tree } | { conflict: paths } | { failed }`, used by `publish.ts:20` and `sync-main.ts:56`; each keeps its wording.

## Prose

- **SKILL.md → *Send to origin*** (new section after *Tools* → Remote): the order (commit → `publish-docs` | `push` |
  `merge-back --push`), the retry (`diverged on main` / sync-main's "origin changed the same lines" → `merge-main`, resolve,
  commit, send again, up to 3 rounds), then `close-check` and the sentence. Replaces `handoff.md:157`, `review.md:347`
  (review keeps `⚠ Not on origin` at :351 for a final failure), `prep.md:308`, `execute.md:69`, and the "Sync first"
  paragraph in `prep.md:35`, `review.md:15`, `create.md:7`. `SKILL.md:108` (tool description) and `capabilities.md:19`
  (Codex pilot) stay.
- **SKILL.md → *Reports*:** the last line of every work report is the close sentence (handoff, review, prep, create,
  update's phase close, babysit's final report, idea with the board off).
- **handoff.md §2 *Reflect*:** a reconcile step before *Commit* (design.md → *Reconcile*). **§4:** the sentence replaces
  nothing; it is added as the last line after the mode's block. `session end` moves after close-check.
- **prep.md:** commit + send at 2.3 (brief stop) and Stage 6 (lock). **create.md *After writing*:** commit + send before
  *Next sessions*. **idea.md:33:** board off → commit + send the backlog file.
- **execute.md §8:** remove "You cannot measure your own token usage, so don't try" (:149); add "the context hook says
  context passed 500K tokens" as a stop signal. **SKILL.md:93** (compaction as the stop) keeps its line and adds the
  hook.
- **README.md:107:** plain sessions now get one hook, silent unless spec docs or commits are only local.

## Hooks

### `T/hooks/context-budget.ts` — `/spec` frontmatter, PostToolUse, matcher `*`

```yaml
PostToolUse:
  - matcher: "*"
    hooks:
      - type: command
        command: 'command -v bun >/dev/null && [ -n "$CLAUDE_PLUGIN_ROOT" ] && bun "$CLAUDE_PLUGIN_ROOT/skills/spec/tools/hooks/context-budget.ts" || true'
        timeout: 5
```

- Reads the last 256 KB of `payload.transcript_path`, drops the first (cut) line, takes the last assistant line's
  `message.usage`: `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`. Lines repeat per content block
  with one `message.id`: take the last, never sum. No usage found → silent.
- Skips subagents (`payload.agent_id` present).
- Memory: `tmpdir()/spec-driven-budget-<session>.json` `{ warned: boolean; insistedAt: number }` (calls counter), as
  `sessionPlanMemory` (`T/plan/plan-version.ts:34–47`), dir injectable.
- `WARN_AT = 500_000` once; `INSIST_AT = 700_000`, then every 10th tool call. Output
  `hookSpecificOutput.additionalContext` (PostToolUse).
- Pure `budgetResponse(usageTail, memory, calls)`; parser `lastContextTokens(tail)` in `T/sessions/usage.ts` beside
  `transcript.ts`. Fail open, `process.exit(0)` (as `lesson-recall.ts:55–66`).

### `T/hooks/unsaved-work.ts` — plugin `hooks/hooks.json`, Stop

```json
{ "description": "spec-driven: say when spec docs or commits are only on this machine",
  "hooks": { "Stop": [ { "hooks": [ { "type": "command", "timeout": 5,
    "command": "command -v bun >/dev/null && bun \"${CLAUDE_PLUGIN_ROOT}/skills/spec/tools/hooks/unsaved-work.ts\" || true" } ] } ] } }
```

- First check, before spawning git: `findProjectDir(payload.cwd)` (ledger `gotcha-hook-payload-cwd-follows-cd`) has a
  `docs/specs/` folder; otherwise exit 0. `stop_hook_active` true → exit 0.
- Then local refs only, no fetch, one tree (ledger `gotcha-clean-check-across-worktrees-stats-every-file`):
  `git status --porcelain -z -- docs/specs` (no glob pathspec) and `rev-list --count HEAD --not --remotes`.
- Speaks when either is non-zero, the newest changed file is older than 2 minutes, and the state (sorted paths + ahead
  count) differs from the last one it spoke for (`tmpdir()/spec-driven-unsaved-<session>.txt`). Output: Stop
  `decision: "block"` with `reason` = the design.md message, so the agent finishes the close step before it stops.
- Pure `unsavedResponse(facts, memory, now)`; facts gathered through an injected runner (tests use `gitStub`).

## File tree

```
hooks/hooks.json                                   new — plugin-level Stop hook
skills/spec/SKILL.md                               frontmatter: + context-budget; *Send to origin*; *Reports*
skills/spec/{handoff,review,prep,create,idea,execute,update,babysit}.md
skills/spec/tools/spec.ts                          + close-check, merge-main
skills/spec/tools/commands/close-check.ts          new
skills/spec/tools/commands/merge-main.ts           new
skills/spec/tools/publish/close-check.ts           new — facts → verdict → line
skills/spec/tools/publish/merge-in.ts              new — lifted from merge-back.ts
skills/spec/tools/publish/merge-tree.ts            new — one merge-tree parse
skills/spec/tools/publish/{merge-back,publish,sync-main}.ts   use the two above
skills/spec/tools/sessions/usage.ts                new — last context tokens from a transcript tail
skills/spec/tools/hooks/context-budget.ts          new
skills/spec/tools/hooks/unsaved-work.ts            new
skills/spec/tools/context/ledger-scope.ts          superseded filter reads `superseded-by:`
```

## Tests

- Real-git budget is full (75/75, `T/tests/real-git/allowlist.ts:81`): add cases to `publish-merge-back.git.test.ts`
  (merge-in, conflicts, main-checkout worktree) and `tree-work.git.test.ts` (close-check argv), or raise the cap with a
  reason. Pure verdict, renderers and both hooks are plain `*.test.ts` with `gitStub`/`strictRunner`, transcript string
  fixtures (extend `sessions-transcript.test.ts:7–11` builders with `message.id` + `message.usage`), injected memory dirs.
- `skill-wiring.test.ts` is at 278 lines: split it by topic before adding pins (frontmatter hook list :37–43 gains
  `context-budget.ts`; a new pin for `hooks/hooks.json`; *Send to origin* referenced by name from each mode).
- `commands-table.test.ts`: both commands listed, usage starts with the name.
- Execute pack stays under 30K chars (`context-command.test.ts:161`).
