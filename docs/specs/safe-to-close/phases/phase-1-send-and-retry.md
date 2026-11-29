---
needs: []
pr: A
---

# Phase 1 — Send to origin, and retry on a conflict

**Goal:** One SKILL.md rule says how every mode sends its work to origin, and a conflict with main is merged, resolved and sent again by the same session.

**Outcome:** A session that hits "diverged on main" fixes it before it stops, so finished work stops showing as open on the board · medium: one new command, prose in six files · risk: a bad conflict resolution lands on main — spec docs only, keep-both-sides rule, at most 3 rounds.

**Files to touch:**
- `skills/spec/tools/publish/merge-in.ts` (new, lifted from `merge-back.ts:63–84`), `publish/merge-tree.ts` (new), `publish/merge-back.ts`, `publish/publish.ts`, `publish/sync-main.ts`
- `skills/spec/tools/commands/merge-main.ts` (new), `skills/spec/tools/spec.ts`, `runtime/workflow-capabilities.ts`
- `skills/spec/SKILL.md` (new *Send to origin*), `handoff.md:157`, `review.md:15,347`, `prep.md:35,308`, `create.md:7`, `execute.md:69`
- tests: `publish-merge-back.git.test.ts`, `publish.git.test.ts`, `push.git.test.ts`, `publish-merge-back.test.ts`, `commands-table.test.ts`, `skill-wiring.test.ts`

## Implementation guidance

technical.md → *`spec.ts merge-main`* and *Prose*. Extract first, each its own green commit: the merge-tree parse (callers keep their wording; pins at `push.git.test.ts:235`, `publish-merge-back.test.ts:44–46`, `publish-commands.git.test.ts:51`), then `merge-in.ts` with merge-back calling it unchanged. Only then add `merge-main`.

The main checkout is never merged in place: build the throwaway worktree under `<git-common-dir>/spec-driven/merge-main/`, merge there, push from there, then `sync-main` fast-forwards the checkout. Ledger `gotcha-snapshot-on-branch-not-on-main-becomes-the-base`: publish first, then move the branch.

Then write *Send to origin* once and point every mode at it by name; delete the "don't retry, force or work around it" copies. Review keeps `⚠ Not on origin` for a failure after 3 rounds.

## Deliverables

- [ ] `publish/merge-tree.ts`: one parse (tree | conflict paths | failed), used by `publish.ts` and `sync-main.ts`; wording unchanged; tests
- [ ] `publish/merge-in.ts`: `mergeIn` / `conflictedPaths` / `notReady` lifted from merge-back behind `MergeIn`; merge-back calls it; existing tests green
- [ ] `spec.ts merge-main` on a feature branch: merge `origin/<default>`, leave conflicts with the path list; lane → `laneRefusal`; real-git cases in `publish-merge-back.git.test.ts`
- [ ] `spec.ts merge-main` in the main checkout: throwaway worktree, `--push` lands the merge and fast-forwards via sync-main; code on main refused; real-git cases
- [ ] SKILL.md *Send to origin* (order, retry up to 3 rounds, then close-check); handoff, review, prep, create, execute reference it; old refusal copies gone; wiring pins

## Phase-local notes

Real-git file budget is full (75/75): add cases to existing listed files. `merge-back.ts` and `sync-main.ts` each keep their own `count` helper (different failure modes).
