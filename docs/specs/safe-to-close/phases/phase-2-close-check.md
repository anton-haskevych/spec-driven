---
needs: [1]
pr: A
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

- [ ] Pure `closeCheck(facts)` in `publish/close-check.ts` (imports only core/): all facts first, then ranked; safe main, safe branch with PR, safe branch-unopened mid-group; merged headRefOid wins; closed PR, commits after a merge, gh failed, group ready with no PR block; renders the close sentence; tests
- [ ] `localTreeFacts` in `workspaces/changes.ts` (one status call, spec-doc/code split; `commitsOnNoRemote` exported; `treeWork` built from it) and `pendingSpecDocs` in `snapshot.ts` (`buildSnapshot` calls it); tests
- [ ] SKILL.md *Reports*: close-check's sentence right after the mode's block, before *Next sessions* / §10's question; crew workers keep `Crew:` with no sentence; wiring pin
- [ ] handoff §3–§4 (close-check after the send, `session end` after it), review, update §9 and babysit's final report end with the sentence; wiring pins
- [ ] `spec.ts close-check <spec> [--json] [--also <path>]` in `commands/close-check.ts`: fetches default + this branch only, `laneTreeFacts` for lanes, `Also here:` line for other specs' docs and main-checkout code, sentence as the last line; command-table and argv tests

## Phase-local notes

Ledger `gotcha-pr-status-verdict-none-is-not-no-pr`: use `prView(<branch>)`, not `pr status`. `skill-wiring.test.ts` is over 250 lines: split it by topic in its own commit before adding pins.
