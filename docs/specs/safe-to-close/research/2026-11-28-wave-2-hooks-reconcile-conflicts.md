---
date: 2026-11-28
wave: 2
lens: implementation
slug: hooks-reconcile-conflicts
brief: product-brief.md
---

# Recon Wave 2 — hook lifetime (probed), reconciled docs, docs: branch, main-checkout conflict

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

One read-only agent plus a live probe run in this session. Paths under `skills/spec/` unless they start with `docs/`.

## Verified

### Hook lifetime — probed with Claude Code 2.1.332
A throwaway plugin (`--plugin-dir`, model haiku) with a `hooks/hooks.json` (Stop, UserPromptSubmit) and a skill whose
frontmatter declared Stop, UserPromptSubmit and PostToolUse(Bash); each hook appended `{event, source, session}` to a log.
- **Plugin `hooks/hooks.json` hooks fire in every session**, before any skill loads: `UserPromptSubmit` and `Stop` on every turn.
- **Skill-frontmatter hooks register when the skill is invoked and stay for the rest of that process.** Turn 1 (skill
  invoked): skill `Stop` fired (`stop_hook_active: false`). Turn 2 in the same process (stream-json input, no re-invoke):
  skill `UserPromptSubmit`, `PostToolUse`, `Stop` all fired. Frontmatter accepts `Stop` and `UserPromptSubmit`.
- **Lost on `claude --resume`** (a new process): turn 2 via `--resume` fired only the plugin hooks. A resumed spec
  session has no skill hooks until `/spec` runs again.
- Settles wave 1's open question and the September collegium's unprobed "hook lifetime U"
  (`docs/specs/spec-loop-automation/reviews/2026-09-30-pre-execution-collegium.md:128`). README.md:107's premise
  ("registers only once `/spec` is invoked, so other sessions get no hooks") holds for frontmatter hooks; a plugin
  `hooks.json` hook breaks it by design and must stay silent unless something is unsafe.

### Reconciled — what exists
- `update.md` §2–§7 (13–146): divergence read of `technical.md`, plan via `spec.ts phase …`, learnings split into ledger
  (82–93), phase-local notes (95–100), handoff-held state (102–107), `code-map.md` rows (109–133).
- `handoff.md` §2 Reflect (28–110): nine prompts (36–44) → ledger (50–54) or the phase note (56–89). Line 42 names
  decisions "that didn't make it into `design.md` or `technical.md`" but sends them to the ledger; handoff never edits
  `design.md`, `technical.md` or phase prose.
- `review.md` §5 (289–326) is the only step that edits `design.md`/`technical.md`/phase prose/`code-map.md` directly and
  clears `stale:`.
- Doctor (`doctor/run.ts:36–48`, `commands/doctor.ts:47,55–57`) checks structure only: frontmatter, relations and cycles
  (`graph/checks.ts`), ledger frontmatter and INDEX rows (`ledger.ts`), tick consistency (`phases.ts`), edges, gates, task
  phases, schedule, playbooks, settings, `.gitattributes`, lessons, backlog, cards.
- **Not checked anywhere:** facts agreeing across files; `code-map.md` paths still existing; superseded entries — the pack
  filter drops a row only when its INDEX text says "superseded" (`context/ledger-scope.ts:18,32`), not by the entry's
  `superseded-by:` field; nobody sets `stale:` outside a review.
- A live contradiction in the docs today: `doctor/phases.ts:9–10` ("the marker handoff writes when it clears the file")
  vs `handoff.md:101` ("there is no marker to write").

### docs: branch
- Default `docs: "branch"` (`playbook/settings.ts:51`); **this repo is a `docs: branch` project** (settings.md has no
  `docs:`; `spec.ts settings` → "docs on branch"). CRM is `docs: main`.
- prep/review/create place no tree; `launch` opens them "here" (`commands/launch.ts:24–25`), normally the main checkout.
  Board rows can target an existing branch tree for a spec only on a branch (`board/lanes.ts:126–142`).
- From the main checkout `push` syncs, refuses only code paths (`push.ts:61–64`): spec-doc-only commits go straight to
  origin/main. From a worktree `push` reaches that branch only; `publish-docs` refuses in `docs: branch`.
- Docs that can stay off main: a review/prep in a feature tree before its PR exists or whose PR never opens (board shows
  "only on `<branch>`", list.md:17) — `treeWork` reads that branch as clean; prep's brief/stub/research and create's files
  are never committed.

### Main-checkout conflict
- `sync-main.ts:56–61` refuses "origin changed the same lines in …", checkout untouched; `syncBeforePush` makes `push` and
  `publish-docs` print "nothing pushed — sync-main refused" (`commands/sync-main.ts:15–17`).
- Documented recovery is a dead end: the board row says "push them (spec.ts push, in the main checkout)"
  (`board/render.ts:120`), which refuses the same way; the squash lesson's `git reset --keep origin/main` only applies
  when the local commits are already on main; handoff.md:157 / review.md:347 say don't retry.
- No tool merges origin/main into the main checkout leaving conflicts for the session; `merge-back`'s
  `mergeIn`/`conflictedPaths` does exactly that but is lane-private. Hand path (untested): merge origin/main, resolve,
  `spec.ts push` — after the merge sync-main sees nothing behind (`:31`) and `codeOnDefaultBranch` lists no files for a
  merge commit (`git log --name-only` without `-m`).
- A worktree `publish-docs` while local main is diverged is not blocked (`snapshot.ts:23–27` pins origin/main) and moves
  origin further ahead; worktrees are cut from origin (`trees/acquire.ts:15–16`) and never see the stranded commits.

## Reuse
- Review §5's "edit the spec files directly" as the model for a reconcile step outside review.
- `merge-back`'s `mergeIn` / `conflictedPaths` / `notReady` for a merge-main-and-resolve step on any branch and on main.
- Babysit's resolution rule "spec docs: keep both sides' lines" (`babysit.md:82`).
- Hook scaffolding from wave 1; the probe shows frontmatter `Stop`/`UserPromptSubmit`/`PostToolUse` all work.

## Lessons that apply (new this wave)
- `workaround-squash-merge-leaves-local-main-diverged` — conditional recovery only.
- `gotcha-publish-docs-skips-deleted-files` — retiring a stale doc must edit, not delete.
- `gotcha-execute-pack-predates-a-main-merge` — after merging main, re-read the docs before reconciling.

## Still open
None that forces a guess in `technical.md`. Decisions for create (recorded, not resolved here):
- What "reconciled" is: a prompted step (review §5-style edits of `design.md`/`technical.md`/phase prose for facts this
  session changed, retire superseded ledger rows) vs. a mechanical check — no cross-file content check exists or is cheap.
- Where the context-budget hook hangs: skill frontmatter (spec sessions only; lost on `--resume`) vs. plugin `hooks.json`
  (every session; must be silent below the threshold). And the main-checkout "unsafe" check: plugin `hooks.json` Stop,
  silent unless the checkout holds spec docs that no remote has.
- The honest close sentence in `docs: branch` projects: "on the remote, in PR #n" rather than "on main".
