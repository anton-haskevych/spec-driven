---
date: 2026-11-28
wave: 1
lens: implementation
slug: publish-local-work-budget
brief: product-brief.md
---

# Recon Wave 1 — publish seam, local-only work, context budget

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Three read-only agents: the publish seam, local-only work detection, the context-budget hook. Paths are
relative to the repo root; tools live in `skills/spec/tools/`.

## Verified

### Where each mode sends work to origin
- **handoff.md**: doctor (117), `[handoff]` commit of `docs/specs/<spec>/` (125–138), then `publish-docs` (docs: main)
  or `push` (docs: branch) (145–146); lanes `merge-back` then `merge-back --push` (149–155). **Refusal rule, line 157:**
  "don't retry, force or work around it. `diverged on main` means main changed the same spec lines: the next session
  merges main, then publishes." Then `join --tidy` (159), `claim release` + `session end` (161), `trees prune --auto` (163).
  §4 *Signal completion* (165–197) prints `Handoff complete`, `Committed:`, `Remote:`, claim and prune lines, then
  branches (crew `Crew:` + `Handed off.`, babysit, PR question, *Next sessions*). No "you can close" sentence anywhere.
- **review.md**: `sync-main` at entry (15); one commit of the spec folder (333–338); always sends to origin (340–345);
  refusal "Don't retry, force or work around it" (347); report opens `⚠ Not on origin: …` (351).
- **prep.md**: `sync-main` at entry (35). Only *Spin-off* commits and publishes (308). Wave/craft snapshots (213, 272),
  brief and stub are **never committed or pushed**.
- **create.md**: no commit step (only `.gitattributes`, 375). Its files get committed by review's `git add` (review.md:333)
  only when review runs in the same checkout; in a worktree they stay uncommitted.
- **idea.md**: board off → `_backlog/<slug>.md`, "Don't commit unless the session is committing anyway" (33).
- **update.md §9 Close the phase** (177–178): runs handoff's *Reflect* + *Commit* (pushes / publishes), continues.
- **execute.md**: push decision once (65–69), `spec.ts push` only, a failed push "never stops the session" (69);
  board `phase tick` pushes the branch (139). Never publishes docs itself.
- **babysit.md**: code pushes via `push` (77, 83, 87); merge main resolving "spec docs: keep both sides' lines" (82);
  "No docs pushes while CI runs" (92–93).
- **oversee-crew.md**: never commits in a worker's tree (15).
- Main checkout: the board already shows "main has N commits not on origin" (list.md:17; `board/main-ahead.ts`).

### Tools
- `push` (`commands/push.ts:11–21` → `publish/push.ts:52–75`): pushes HEAD to its own name; on the default branch
  syncs first; refuses detached HEAD, code on main ("not pushing code to main; ask the user", push.ts:94), rejected/offline.
- `publish-docs` (`commands/publish-docs.ts:13–38`): refuses with `docs: branch`; sync → push branch → `publishDocs`.
  **The branch push happens before the docs publish**, so a refusal still prints `Remote:` for the branch (28).
- `publishDocs` (`publish/publish.ts:29–57`): pins origin/main, builds a spec-docs snapshot on a scratch index
  (`snapshot.ts:45–70`), `merge-tree --write-tree main snapshot`, commit-tree, push to main, merge the snapshot back (59–61).
  Two attempts on non-fast-forward (34, 52). `diverged on main in <files> — merge main first; nothing pushed`
  (publish.ts:23–24) = real 3-way conflict on those spec files; nothing reached main.
- `sync-main` (`publish/sync-main.ts:19–41`): off the default branch does nothing; fast-forward or a merge-tree merge over
  spec-doc commits; refuses "origin changed the same lines in <files>" (59), local edits in the way (66), code on main (33).
- `merge-back` (`publish/merge-back.ts`): `mergeLane` (26–38) checks `notReady` (74–79), fetches, real `git merge --no-edit`
  of `origin/feat/<spec>` then `origin/<main>` (63–72); a conflict is **left in progress** for the session with the paths
  (render.ts:13). `pushLane` (42–60) lease-pushes and publishes.
- `.gitattributes` union merge only for `INDEX.md` (`doctor/gitattributes.ts:5`); every other spec file conflicts normally.
- Tests: `tests/publish.git.test.ts`, `publish-commands.git.test.ts`, `push.git.test.ts`, `publish-merge-back.git.test.ts`,
  `publish-merge-back.test.ts`, `publish-render.test.ts`, `snapshot.git.test.ts`, `fake-remote.ts`.

### Local-only work
- `treeWork(git)` (`workspaces/changes.ts:58–79`): `{ ahead?, edited }` from one `git status` + `rev-list --count HEAD
  --not --remotes`. HEAD only, no fetch, counts any remote ref (a pushed branch with no PR reads clean).
- `mainAhead` (`board/main-ahead.ts:19–24`): local default branch ahead of origin; needs the fetched base sha.
- `unsavedCodePaths` (`publish/push.ts:39–42`), `codeOnDefaultBranch` (90–95), `hasUncommittedChanges`
  (`trees/uncommitted.ts:5–8`).
- Crew close-out is the closest verdict: `isDirty`, `isPushed` (fetch, HEAD == origin/<branch>), `hasHandoffSince`
  (`crew/close-out-run.ts:73–88`) → pure `closeOutVerdict(facts)` and `closeOutLine` "`Close-out: ok · … | missing …`"
  (`crew/close-out.ts:17–41`). Input is a crew `LaunchedEntry`; never checks for a PR.
- Session documents (`sessions/stamp.ts:30–63`) carry `ahead`/`edited`, only with `board.record: on`; board/page views
  (`board/unsaved-work.ts`, 3 h grace; `page/sessions.ts:26–43`).
- PR lookup: light `ghClient().prView(target)` (`pr/gh.ts:44`); merged-head match `trees/prune.ts:145–160`,
  `prune-rules.ts:46–57`. No command answers "what does this tree hold that is not on its way to main".

### Context budget
- Hook payloads carry `session_id` and `transcript_path`, never context size or model (`~/.claude/hooks/REFERENCE.md:13–48`).
  Injection: PreToolUse `hookSpecificOutput.additionalContext`; PostToolUse/UserPromptSubmit/Stop `decision`/`reason`
  + additionalContext; Stop fires every turn, check `stop_hook_active` (172–175).
- Context size = `input_tokens + cache_creation_input_tokens + cache_read_input_tokens` of the **last** assistant line
  (`message.usage`). One API message spans several JSONL lines with the same `message.id` and usage: take the last,
  never sum. Subagent transcripts are separate files. ~3.1 MB at 345K tokens, so read the file's tail only.
- Plugin hooks today: skill frontmatter only (`skills/spec/SKILL.md:6–21`): PreToolUse `lesson-recall.ts`,
  `plan-changed.ts`, PostToolUse `spec-file-check.ts`; command form `bun "$CLAUDE_PLUGIN_ROOT/skills/spec/tools/hooks/<x>.ts"
  || true`, timeout 10; wiring test `tests/skill-wiring.test.ts:36–50` pins the list. No `hooks/hooks.json`, no Stop hook.
  So **nothing in the plugin runs in a plain main-checkout session**.
- Shown-once memory pattern: `lesson-recall.ts:38–45` (tmpdir file per session), `plan/plan-version.ts:34–47`;
  rate limit model `plan-changed.ts:19–24`. Pure function + thin main, tests with temp dirs.
- Transcript reader exists: `sessions/transcript.ts:9–47` (`lastTurnText`, whole-file read, no usage).
- Stopping rule `execute.md:147–161`, line 149: "You cannot measure your own token usage, so don't try."
  `SKILL.md:93`: compaction is the stop signal. **`~/.claude/settings.json` has `autoCompactEnabled: false`**, so for
  Anton that signal never fires.

## Reuse
- `merge-back`'s `mergeIn` / `conflictedPaths` / `notReady` (merge-back.ts:63–84): merge main into the checkout and leave
  conflicts for the session. Private and lane-scoped today.
- `mergeTreeOutcome` (publish.ts:20) / `mergeCommit` (sync-main.ts:56): two copies of the merge-tree logic.
- Babysit's resolution rule "spec docs: keep both sides' lines" (babysit.md:82); execute/handoff lane rule "A conflict →
  resolve it here, commit, run it again" (execute.md:62, handoff.md:152).
- `treeWork`, `mainAhead`, `prView`, `closeOutVerdict` shape → a "what is not on its way to main" verdict.
- Hook scaffolding: plugin-root command, tmpdir session memory, pure-function tests, wiring test.

## Prior decision this brief reverses
- `docs/specs/spec-loop-automation/ledger/decision-no-context-nudge.md:9` — Anton (2026-09-30) dropped the
  once-per-session "context ≈ N tokens, hand off" hook: no `context-nudge.ts`, no transcript reading, no stopping-rule
  rewording; `nudge-at` setting removed (doctor flags `unknown key: nudge-at`, `tests/settings.test.ts:46,55`).
  Anton, 2026-11-28: "I ask agent to handoff at about 400K-700K context". The spec must record the reversal.

## Ledger lessons that apply
- `gotcha-snapshot-on-branch-not-on-main-becomes-the-base` — publish first, then move the branch.
- `gotcha-publish-docs-skips-deleted-files` — deletions never publish; "on main" can be false for them.
- `gotcha-spec-ts-exits-0-on-refusal` — read the last output line, never chain on `&&`.
- `gotcha-pr-status-verdict-none-is-not-no-pr` — test PR existence with `gh pr view <branch> --json state,isDraft`.
- `gotcha-squash-merged-branch-is-not-an-ancestor` — match `headRefOid`, not ancestry.
- `gotcha-hook-payload-cwd-follows-cd` — `findProjectDir(payload.cwd)`.
- `gotcha-session-runs-the-cached-plugin-not-the-branch` — a new hook fires only after release.
- `gotcha-execute-pack-headroom-is-thin` — new pack prose needs a budget.
- `gotcha-clean-check-across-worktrees-stats-every-file` — check one tree only (CRM `git status` across trees ≈ 9 s).
- `gotcha-code-under-test-that-spawns-git-needs-the-isolated-runner` — new git tests use `isolatedRunner`.

## Neighbors
- `spec-loop-automation` (active; only phase 10 CRM adoption open): built publish-docs/push/settings and decided
  no context nudge. Relation: **related** — this spec extends its publish tools and reverses its nudge decision.
- `self-driving-loop` (all phases done): handoff/Next-sessions flow. Relation: none needed.
- `live-board`, `oversee-one-spec`: session documents and crew close-out this spec reuses. Relation: none (reuse only).

## Still open
1. **Hook lifetime and events.** Does a skill-frontmatter hook stay registered for the rest of the session, and does
   frontmatter accept `Stop`/`UserPromptSubmit`? (REFERENCE.md:230 vs earlier docs read; never probed.) Does a plugin
   `hooks/hooks.json` hook run in every session, and how cheap must it be on Stop (fires every turn)?
2. **"Reconciled".** What handoff's *Reflect* writes today and what the doctor checks; what would make "the docs are
   reconciled" true rather than a claim.
3. **`docs: branch` projects.** What "on remote main" honestly means there (pushed branch headed to main via a PR).
4. **Main-checkout conflict path.** sync-main only refuses on "origin changed the same lines"; how the session resolves it.
