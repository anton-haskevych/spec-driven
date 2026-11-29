---
---

# Phase 2 — Close check and the close sentence

**Goal:** `spec.ts close-check <spec>` gives this session's verdict, scoped to its spec and branch, and prints the one close sentence every work report ends with.

**Outcome:** Every session ends with "…all my work is on the remote. Yes, you can close." or the one thing still blocking, so Anton never has to ask · medium: one read-only command plus a line in each mode · risk: a false "safe" — the verdict reads git and GitHub after a fetch, never the agent's memory.

**Files to touch:**
- `skills/spec/tools/publish/close-check.ts` (new, pure), `commands/close-check.ts` (new, gathers), `spec.ts`
- `workspaces/changes.ts` (+ `localTreeFacts`, export `commitsOnNoRemote`), `publish/snapshot.ts` (+ `pendingSpecDocs`), `trees/lane-facts.ts` (reused as is)
- `skills/spec/SKILL.md` (*Reports*, *Send to origin*), `handoff.md` §3–§4, `review.md`, `update.md` §9, `babysit.md` final report
- tests: `publish-close-check.test.ts` (new, pure), `tree-work.git.test.ts` (argv), `commands-table.test.ts`, `skill-wiring.test.ts`

## Implementation guidance

technical.md → *`spec.ts close-check`*; design.md → *The close sentence*; ledger `decision-close-scoped-to-session`. Every fact must agree with the tool that clears it: docs not on main come from `pendingSpecDocs` (publish-docs' own base), not a two-dot diff; lanes from `laneTreeFacts`, not crew's `laneFacts`. No `mainAhead`: in a feature tree it blames another session's main.

Scope: only this spec's folder (and an `--also` backlog file) blocks on uncommitted docs. Other specs' docs and the main checkout's uncommitted code go on the `Also here:` line. Compute every fact, then rank: a merged PR at `headRefOid == HEAD` is safe even when the remote branch is gone; `prLookup: failed` blocks on its own.

No PR is safe until every code phase of the branch's PR group is ticked (`Unopened:`); close-check never runs `pr open`. In handoff, `session end` moves after close-check, so a refused send is still on the board. Crew workers keep their `Crew:` line unchanged (`findCrewLine`'s `next` regex would misread a verdict) and print no sentence.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Ledger `gotcha-pr-status-verdict-none-is-not-no-pr`: use `prView(<branch>)`, not `pr status`. `skill-wiring.test.ts` is over 250 lines: split it by topic in its own commit before adding pins.
