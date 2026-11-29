---
---

# Phase 1 — Send to origin, and resolve a docs conflict

**Goal:** One SKILL.md rule says how every mode sends its work to origin, and a docs conflict with main is resolved onto main and sent again by the same session, without merging main's code anywhere.

**Outcome:** A session that hits a docs conflict with main resolves it before it stops, so finished work stops showing as open on the board · medium: one new command, prose in six files · risk: a bad resolution lands on main — spec docs only (guarded at push), keep-both-sides rule, at most 3 rounds.

**Files to touch:**
- `skills/spec/tools/publish/resolve-docs.ts` (new), `commands/resolve-docs.ts` (new), `spec.ts`
- `publish/publish.ts:24` and `publish/sync-main.ts:59` (refusal lines name the command), `publish/merge-back.ts` (`pushLane` saves again after publish; `conflictedPaths` out), `core/git-status.ts` (+ `conflictedPaths`), `publish/snapshot.ts` (the docs side), `workspaces/list.ts` (skip resolve-docs trees), `board/render.ts:120`
- `skills/spec/SKILL.md` (new *Send to origin*), `handoff.md:157`, `review.md:15,347`, `prep.md:35,308`, `create.md:7`, `execute.md:69`
- tests: real-git cases in a listed file fast-tests isn't moving to fakes (see technical.md → *Tests*), `push.git.test.ts:235`, `publish-merge-back.test.ts:44–46`, `publish-commands.git.test.ts:51` (refusal wording pins), `commands-table.test.ts`, `skill-wiring.test.ts`

## Implementation guidance

technical.md → *`spec.ts resolve-docs`* and *Prose*; ledger `decision-docs-conflict-resolved-on-main`. A `diverged on main` conflict is always spec docs only (the snapshot holds nothing else), so nothing here merges main into a branch.

Order: first probe one Edit inside `<git-common-dir>/spec-board/resolve-docs/<session>` (it sits inside `.git`; if the harness refuses it, use the trees root with a reserved name and say so in the ledger). Then the refusal-line wording plus `conflictedPaths` move, as one green commit. Then resolve-docs on a branch, then `--push` with its guards, then the main-checkout side.

The throwaway tree is cut at the fetched origin tip and the docs side is merged into it, so origin is the first parent (`sync-main.ts:14–16`). Before the lease push, check `git diff --name-only <tip> HEAD`: `codeOnDefaultBranch` can't see what a merge commit changed (project ledger `gotcha-merge-commit-hides-files-from-log-name-only`). Remove the tree and temp branch on every exit, refusals included. Ledger `gotcha-snapshot-on-branch-not-on-main-becomes-the-base`: land on main first, then merge the snapshot back into the branch.

Then write *Send to origin* once and point every mode at it by name; delete the "don't retry, force or work around it" copies. Review keeps `⚠ Not on origin` for a failure after 3 rounds. Leave babysit's *Conflict* as it is: a PR conflict is a different act (code, with gates).

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Real-git file budget is full (75/75): add cases to existing listed files. The first draft's merge-tree parse and `merge-in.ts` lift were dropped in review (not needed once no branch is merged into).
