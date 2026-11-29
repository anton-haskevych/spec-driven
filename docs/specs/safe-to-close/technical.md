# Safe to Close — Technical

Ground truth: `research/2026-11-28-wave-1-publish-local-work-budget.md`, `research/2026-11-28-wave-2-hooks-reconcile-conflicts.md`,
`research/2026-11-28-craft-safe-to-close.md`, review `reviews/2026-11-28-session-scope-and-docs-only-merge.md`.
`T/` = `skills/spec/tools/`.

## Commands

### `spec.ts close-check <spec> [--json] [--also <path>]…`

Read-only. It answers "what has this session's spec, and this branch, got that is not on its way to main". It fetches
only `<default>` (5 s) and the current branch (best effort). A timeout on the default branch reads "origin slow", any
other failure "offline". A branch fetch that says "couldn't find remote ref" means the branch isn't on origin: its stale
local `origin/<branch>` is never trusted.

Every fact is a `Result`; a fact that can't be read blocks as "can't read …", never as safe. The verdict is a rule
table, first match wins, with no exceptions (council 2026-11-28, `research/phase-2/`).

| Fact | Source | Blocks when |
|---|---|---|
| uncommitted paths | one `git status --porcelain -z --untracked-files=normal`, no pathspec (`uncommittedPaths` in `T/workspaces/changes.ts`; `treeWork` uses it); split purely in `close/verdict.ts`: this spec's folder (a directory entry counts when it holds or lies under it) and each `--also` path / other specs' docs / code | this spec's: any; code on a feature branch: any |
| other specs' uncommitted docs; uncommitted code in the main checkout | same call | never: `Also here:` line |
| commits on no remote | `commitsNotOn(git, [origin/<default>, origin/<branch> if this run fetched it, headRefOid if merged])` | any; in the main checkout a code commit gives `codeOnDefaultBranch`'s wording |
| this branch's spec docs not yet on main (`docs: main`) | `pendingSpecDocs(git, main)` in `T/publish/snapshot.ts` (`snapshotBase` + `specDocChanges`, minus files whose content equals main; `buildSnapshot` calls it) | `publish` non-empty, off the default branch |
| PR for this branch (not default, not a lane) | `prLookup(gh, <branch>)` in `T/pr/gh.ts`: `found \| none \| failed`; `PrView.baseRefName` | `failed`; `closed`; merged with code after `headRefOid` (`ownCommitPaths`, beyond `headRefOid` and `origin/<default>`); base not the default branch; `none` when every code phase on the branch (`phasesOnBranch`) is ticked |
| lane merged back | `laneTreeFacts` (`T/trees/lane-facts.ts:11`) with prune's `laneBranches`: `inSpecBranch && onlySpecDocsBeyond`; then the spec branch's PR as above | not merged back |
| detached HEAD | `symbolic-ref` | refuse up front |

Code placement:
- `T/close/verdict.ts` is pure, importing only `core/`: `CloseFacts` (its own small `pr`, `lane`, `origin` types),
  `closeVerdict(facts)` and the rule table. `T/close/sentence.ts` holds the four forms and nothing else.
- `T/close/gather.ts` reads the facts through `Git` and `GhClient`; `T/commands/close-check.ts` parses and prints.

```ts
type CloseVerdict =
  | { kind: "main" }
  | { kind: "pr"; branch: string; pr: number }
  | { kind: "unopened"; branch: string; opensAfter: string[] }
  | { kind: "blocked"; blocker: CloseBlocker };
```

A lane that merged back reads its spec branch's PR: `pr` when `feat/<spec>` has one, else `unopened` with the final
PR's open phases. A merged PR with nothing after it is `main`.

Output:
- an optional `Also here: …` line;
- `Close: safe · …` | `close-check: <blocker> — <next step>`;
- **the close sentence as the last line** (design.md → *The close sentence*).

`--json` prints `{ verdict, sentence, alsoHere? }`. Refusal lines exit 0 like every command (ledger
`gotcha-spec-ts-exits-0-on-refusal`). No Codex pilot wiring.

### `spec.ts resolve-docs [--push]`

Lands a docs-only conflict on main. It is named by the `diverged on main` and sync-main `origin changed the same lines`
refusal lines (both end `— run spec.ts resolve-docs`).

- **Docs side:**
  - feature branch → the snapshot `buildSnapshot` makes;
  - main checkout → local `<default>`, refused when it holds code (`codeOnDefaultBranch`);
  - lane → `laneRefusal` (lanes use `merge-back`).

  Refuse a detached HEAD.
- **Tree:** `<trees root>/.resolve-docs-<session>` on branch `spec-driven/resolve-docs-<session>`, cut at the fetched
  `origin/<default>` tip. Not under `.git`: the probe found the harness refuses edits there (ledger
  `decision-resolve-docs-tree-under-trees-root`). `loadWorkspaces` drops trees on that branch prefix. The round state
  (`tip`, docs sha, `round`) is a file in the tree's own git dir, so it goes with the tree. A start with this session's
  tree already there reprints where it stands, never wipes it; other sessions' trees whose state is over 24 h old are
  removed.
- `git merge --no-edit <docs side>` there, so origin's tip is the first parent, as sync-main and publish keep it.
  - **Conflict** → `resolve-docs: conflicts in <absolute paths> (round n/3) — edit them there, not in this checkout
    (keep both sides' changes; for a single value take the newer), then git -C <tree> commit -a --no-edit, then
    spec.ts resolve-docs --push`.
  - **Clean** → straight to the push.
- `--push`:
  - an unfinished merge, uncommitted edits or leftover markers (`git diff --check <tip> HEAD`, marker lines only)
    keep the tree and say what to do; anything outside spec docs in `git diff --name-only <tip> HEAD` is refused and
    removes the tree;
  - then `leasePush` to `refs/heads/<default>` on the round's tip. A lost lease is the next round: reset the tree to the
    new tip and merge the previous resolution onto it (origin stays first parent), then report; no retry loop inside
    `--push`. Offline keeps the tree;
  - on success, removes the tree and the temp branch, then the checkout catches up: feature branch →
    `mergeSnapshotBack`, a docs-only commit taking main's resolved copies of the snapshot's files (`commitOnto`, then
    `--ff-only`), and `pushBranch(SAVE)`; main checkout → `syncMain`, a fast-forward;
  - prints `Resolved: docs on main (<sha>) · <checkout> caught up`.
- After round 3: `still conflicting after 3 rounds in <paths> — … stop and report Blocked:`.
- Code: `T/publish/resolve-docs.ts` (flow and the `Resolution` union), `resolve-docs-tree.ts` (round state, removal,
  stale trees), `resolve-docs-sides.ts` (branch and main-checkout docs sides, picked by the command),
  `resolve-docs-render.ts`; `T/commands/resolve-docs.ts` parses and dispatches. `T/core/merge-tree.ts` is the one
  merge-tree parser (publish, sync-main, the board's main-ahead row); `conflictedPaths` lives in `T/core/git-status.ts`.

### `merge-back --push` (change)

`pushLane` runs `pushBranch(SAVE)` again after `publish()`, so the lane's local snapshot merge reaches its own name, as
publish-docs does.

## Prose

- **SKILL.md → *Send to origin*** is a new section after *Tools* → Remote. It holds:
  - the commit (`git commit -- docs/specs/<name>/`);
  - the send (`publish-docs` | `push` | `merge-back --push`);
  - the retry rule: a refusal that names `resolve-docs` → run it, resolve, `--push`, up to 3 rounds;
  - then `close-check <spec>` and its sentence.

  It replaces `handoff.md:157`, `review.md:347` (review keeps `⚠ Not on origin` at :351 for a final failure),
  `prep.md:308`, `execute.md:69`, and the "Sync first" paragraph in `prep.md:35`, `review.md:15` and `create.md:7`.
  `SKILL.md:108` (tool description) stays.
- **SKILL.md → *Reports*:** every work report ends with close-check's sentence, right after the mode's block and before
  *Next sessions* or §10's question. This covers handoff, review, prep, create, update's phase close, babysit's final
  report, and idea with the board off. Crew workers keep `Crew:` and print no sentence.
- **handoff.md §2 *Reflect*:** a reconcile step before *Commit* (design.md → *Reconcile*). **§4:** close-check runs after
  the send; `session end` moves after it.
- **prep.md:** commit + send at 2.3 (brief stop) and at Stage 6 (lock), with the sentence only where the session stops.
  **create.md *After writing*:** commit + send, then the sentence before *Next sessions*. **idea.md:33:** board off →
  commit + send the backlog file.
- **execute.md §8:** remove "You cannot measure your own token usage, so don't try" (:149); add "the context hook says
  context passed 500K tokens" as a stop signal. **SKILL.md:93** (compaction as the stop) keeps its line and adds the
  hook.
- **README.md:107:** plain sessions now get two tiny hooks, silent unless they wrote spec docs that are only local.
- **board/render.ts:120** (`main-ahead` row) points at `spec.ts push` when the commits are spec docs and origin hasn't
  moved, and at `spec.ts resolve-docs` when sync-main refuses a conflict.

## Hooks

### `T/hooks/context-budget.ts` — `/spec` frontmatter, PostToolUse, matcher `*`

```yaml
PostToolUse:
  - matcher: "*"
    hooks:
      - type: command
        command: <same shape as the sibling frontmatter hooks, SKILL.md:11–20, including 2>&1>
        timeout: 5
```

- Reads `payload.transcript_path` from the end in growing chunks (256 KB → 1 MB → 4 MB) until a whole assistant line
  with `message.usage` appears. It drops the first (cut) line of each chunk and skips zero-usage synthetic lines.
- Tokens are `input_tokens + cache_creation_input_tokens + cache_read_input_tokens` of the last such line. Lines repeat
  per content block under one `message.id`: take the last one, never sum. No usage found → silent.
- Skips subagents (`payload.agent_id` present).
- Memory `BudgetState { warned: boolean; callsOver: number }` lives in `sessionStateFile("context-budget", session)`
  with `writeAtomically` (`T/core/session-state.ts`, extracted from `T/plan/plan-version.ts`; `lesson-recall.ts` moved
  onto it too). Back under 500K it resets, so a refill after `/compact` warns again.
- `WARN_AT = 500_000` fires once; `HANDOFF_AT = 700_000` fires on the first tool call past it, then every 10th
  (`(reminder N)`). Each line starts `CONTEXT_TAG` (`spec-driven context:`), tells the overseer to rotate and a session
  already handing off to carry on. Output goes in `hookSpecificOutput.additionalContext` (PostToolUse).
- `budgetResponse(tokens, state) → { output?; next? }` is pure; `contextBudgetResponse(payload, memoryFor, tokensOf)`
  is the glue. The parser `lastContextTokens(read)` lives in `T/sessions/usage.ts`, beside `transcript.ts`. Fail open
  with `process.exit(0)` (as `lesson-recall.ts`).

### `T/hooks/spec-writes.ts` — plugin `hooks/hooks.json`, PostToolUse `Write|Edit|MultiEdit|NotebookEdit`

- Takes `tool_input.file_path`. If it is under a spec root of `findProjectDir(payload.cwd)` (it must hold `docs/specs`
  or a nested root; `findProjectDir` falls back to `start`, so test for the root explicitly), it appends the
  repo-relative path to `sessionStateFile("written", session)`. No git, no output.

### `T/hooks/unsaved-work.ts` — plugin `hooks/hooks.json`, Stop

```json
{ "description": "spec-driven: say when spec docs this session wrote are only on this machine",
  "hooks": {
    "PostToolUse": [ { "matcher": "Write|Edit|MultiEdit|NotebookEdit", "hooks": [ { "type": "command", "timeout": 5,
      "command": "command -v bun >/dev/null && bun \"${CLAUDE_PLUGIN_ROOT}/skills/spec/tools/hooks/spec-writes.ts\" || true" } ] } ],
    "Stop": [ { "hooks": [ { "type": "command", "timeout": 5,
      "command": "command -v bun >/dev/null && bun \"${CLAUDE_PLUGIN_ROOT}/skills/spec/tools/hooks/unsaved-work.ts\" || true" } ] } ] } }
```

- `stop_hook_active` true → exit 0. If the written-paths file is missing or empty → exit 0 before any git call.
- Otherwise, one tree and local refs only:
  - `git status --porcelain -z -- <those paths>`;
  - `git log --format= --name-only -z HEAD --not --remotes -- <those paths>`, guarded by `commitsOnNoRemote`'s
    no-remote rule.
- Speaks when any of those paths is unsaved and the sorted set differs from the last set it spoke for. There is no age
  gate and no ahead count in the key. Output is Stop `decision: "block"` with `reason` = the design.md message,
  carrying absolute `${CLAUDE_PLUGIN_ROOT}` commands.
- `unsavedResponse(facts, memory)` is pure; the facts are gathered through an injected runner (tests use `gitStub`).

## File tree

```
hooks/hooks.json                                   new — plugin-level PostToolUse recorder + Stop hook
skills/spec/SKILL.md                               frontmatter: + context-budget; *Send to origin*; *Reports*
skills/spec/{handoff,review,prep,create,idea,execute,update,babysit}.md
skills/spec/tools/spec.ts                          + close-check, resolve-docs
skills/spec/tools/commands/close-check.ts          new — parse + print
skills/spec/tools/commands/resolve-docs.ts         new — parse + dispatch
skills/spec/tools/close/{verdict,sentence,gather}.ts  new — facts → verdict (pure), the four forms, gathering
skills/spec/tools/publish/resolve-docs.ts          new — throwaway tree, merge, guarded lease push
skills/spec/tools/publish/{publish,sync-main}.ts   refusal lines name resolve-docs
skills/spec/tools/publish/snapshot.ts              + pendingSpecDocs
skills/spec/tools/publish/merge-back.ts            pushLane saves again after publish; conflictedPaths moves to core
skills/spec/tools/core/git-status.ts               + conflictedPaths
skills/spec/tools/workspaces/changes.ts            + uncommittedPaths, commitsNotOn, ownCommitPaths; commitsOnNoRemote typed + exported
skills/spec/tools/workspaces/list.ts               skip resolve-docs trees
skills/spec/tools/board/render.ts                  main-ahead row points at the command that works
skills/spec/tools/core/session-state.ts            new — sessionStateFile + writeAtomically (from plan-version.ts)
skills/spec/tools/sessions/usage.ts                new — last context tokens from a transcript tail
skills/spec/tools/hooks/context-budget.ts          new
skills/spec/tools/hooks/spec-writes.ts             new
skills/spec/tools/hooks/unsaved-work.ts            new
skills/spec/tools/doctor/ledger.ts                 + checkSupersededRows, liveSuccessor: warn when an entry's superseded-by and its INDEX row disagree
skills/spec/tools/core/ledger-index.ts             IndexRow.superseded: the one row predicate (pack filter + doctor)
```

## Tests

- The real-git budget is full (75/75, `T/tests/real-git/allowlist.ts:81`). fast-tests (draft) is moving several of
  those files to fakes. Put resolve-docs cases in a listed file fast-tests isn't moving, or on its fake seams where it
  already has them. Raising the cap needs a reason in the allowlist.
- Pure verdict, renderer, both hooks and the recorder are plain `*.test.ts` with `gitStub`/`strictRunner`, transcript
  string fixtures and injected memory dirs. Extend the `sessions-transcript.test.ts:7–11` builders with `message.id` +
  `message.usage`, and add one fixture whose last line is over 256 KB.
- Must-have cases:
  - close-check: two specs' dirty docs in one tree (only this spec's block); mid-group branch with no PR (safe);
    squash-merged PR with the remote branch deleted (safe); `gh` failing (blocked).
  - resolve-docs: origin is the first parent; a code edit during resolution is refused at `--push`; a lost lease → next
    round.
- `skill-wiring.test.ts` is at 278 lines: split it by topic before adding pins. The frontmatter hook list at :37–43 gains
  `context-budget.ts`. New pins: `hooks/hooks.json` (both scripts exist, `${CLAUDE_PLUGIN_ROOT}`); *Send to origin*
  referenced by name from each mode.
- `commands-table.test.ts`: both commands listed, usage starts with the name.
- Execute pack stays under 30K chars (`context-command.test.ts:161`).
