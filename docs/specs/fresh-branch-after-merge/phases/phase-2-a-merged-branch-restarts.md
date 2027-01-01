---
work: code
code: true
---

# Phase 2 — A merged branch restarts by itself

**Goal:** Placing a phase on a branch whose PR merged starts that branch again from main and keeps later commits.

**Outcome:** Agents start the next piece of a plan that already shipped, and nobody asks Anton for a branch. No cost. The risk is later work in an old folder. It comes along, or the folder stays untouched.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `trees/{place,place-system,freshness,render-placement}.ts`, new `trees/restart-merged.ts`
- `crew/join-release.ts` and `mergeSource` of `crew/prepare-cloud-branch.ts` to `core/`, `commands/crew/continue.ts` for its import, `core/fast-forward.ts` for a name, `publish/sync-main.ts` for its copies
- `dispatch.ts` passes whether an assigned worker has claimed. `context/pick-up.ts` reads a restarted branch's documents again
- `commands/crew/cloud-objection.ts`, `publish/branch-rules.ts` and `commands/claim-branch.ts` for their texts
- `skills/spec/references/tools/worktrees.md`, `skills/spec/references/start-phase.md`
- A fast test for the two moved commits, a fast one for a cloud start on a merged branch
- `tests/trees-placement-ports.test.ts`, `tests/own-place-readers.test.ts`, `tests/trees-command.git.test.ts`
- `tests/simulator/{two-people,folders}.ts`, `tests/simulator/two-people.test.ts`

## Implementation guidance

A session that is placed on a merged branch gets the same branch each time and stops to ask for another one. Build the restart from [technical §3](../technical.md#3-the-restart), and show what [design](../design.md#what-a-session-sees) shows. The name of the branch never changes, so the layout, the crew's checks and the board need nothing.

Losing a commit is the one mistake that can't be repaired here. So the real folder test comes first: a squash, a later edit of the same line on main, one commit after the merge, then placement. Both edits are there, and `git log` still has every commit. Then the clash, which leaves HEAD and the files as they were. Then an unsaved edit, and the branch gone on origin. Everything else belongs in the fast table of `trees-placement-ports.test.ts`: own claim, assigned and not claimed, assigned and claimed (restarts), starting worker, a folder on another branch than the layout's, a spec whose shared PR merged and whose crew hasn't continued, unreadable sessions, unsaved edits, a claim that arrives during the fetch, main without the merge, main that can't be fetched, a folder that can't take its own published commits, a branch that origin restarted already, and placing twice.

Two things may go to the network: main through `fetchPublished`, and the PR's head through the helper of `plan/merge-proof.ts` when the clone lacks it. The counts for `trees/` in `lint/exceptions.json` stay.

The simulator calls every push to a merged branch wrong (`simulator/folders.ts:57`). Change that to a branch that lacks the merge, add the restart as a step, and let a second PR follow. `workLeft` skips a branch that has a PR, so it would miss commits that stay behind after a restart. Break the rule once on purpose and see that it notices.

In `worktrees.md` the answer "that PR group is finished. Tell the user, commit nothing here and stop" goes. Say what the new lines mean and when placing again helps. The session settles a clash itself and asks only when two product decisions contradict each other.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `release-hold.git.test.ts:204` must stay true: between two releases of a crew only `crew continue` starts the next branch.
- `trees-command.git.test.ts:152` says that unpublished commits hold a folder still. That stays true for a branch that isn't merged.
- Real Git test of this phase: `trees-command.git.test.ts`. The allowlist is full, so no new file.
