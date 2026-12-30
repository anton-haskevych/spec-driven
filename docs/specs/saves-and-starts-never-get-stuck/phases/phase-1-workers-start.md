---
work: code
code: true
---

# Phase 1 — A worker that merged main starts

**Goal:** A worker's folder may have moved on since the crew prepared it.

**Outcome:** A worker that got the newest version first starts its phase instead of being sent home. No cost. Small risk: a folder that somebody else committed to is no longer noticed, which never happened.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `crew/{required-code,verify-start}.ts`
- `commands/crew/second-look.ts`
- `tests/{assigned-claim,start-evidence}.test.ts`

## Implementation guidance

`checkoutProblem` compares HEAD with the commit noted at launch. Take that comparison out and nothing else: the branch and the merges the phase waits for are checked right beside it and stay. Then follow the parameter outwards. `head` in the `Start` of `verify-start.ts` loses its only reader. `original` in `second-look.ts` also decides whether the folder is looked at at all, so its condition changes to "not claimed yet, or a required merge". `launch.head` on the worker stays, `crew/worker-ports.ts` counts a worker's own commits with it. See [technical §7](../technical.md#7-worker-start-crewrequired-codets).

The first case to write is the real one: a prepared folder, a merge of main, then the claim. The existing case "checkout" in `assigned-claim.test.ts` invents a commit that isn't in the folder. It asked for the refusal, so it goes. The second case is a new worker on the wrong branch with no required merge: the second look still stops it.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Six workers were sent home on 2026-12-29 and 30, all after the merge that their project's start gate asks for before the claim.
- The same function refuses when the phase itself changed between launch and claim (`verify-start.ts`, the hash in `crew/worker-progress.ts`). Nobody was hit, so it stays. If you see it happen, tell the spec.
