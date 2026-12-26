---
cloud: false
---

# Phase 2 · Send or move one phase to the chosen cloud

**Goal:** Make the normal named launch and move honor the user's destination through final handoff.

**Outcome:** Ask either app to send one phase to its own cloud or the one you name. You can see the destination, answer questions and bring the work back without spending the other provider’s allowance.

**Files to touch:**

Relative to `skills/spec/tools/`.

- commands/crew/{launch-request,launch-worker,launch-in-cloud,worker-hosts,other-place,cloud-moves,cloud-objection,cloud-steps,cloud-ports,show-crew,give-up-worker,start-crew,crew-board,tick-crew,cloud-filling}.ts
- crew/{worker-ports,host-traits,worker-liveness,claimant,closed-work,cloud-standing,crew-store}.ts, crew/rules/{crews,slots,cloud-run,cloud-places,worker-life}.ts
- runtime/{worker-host,liveness}.ts, hub/{schema,change,open}.ts, board/{cloud-rows,render,person-work,render-person}.ts
- tests/{cloud-launch.git,cloud-commands,cloud-worker-claims,cloud-filling,hub-cloud-writer,host-decisions}.test.ts, ../oversee-crew.md and current crew references

## Implementation guidance

Implement [the request contract](../technical.md#request-contract) using the two hosts verified through phase 1a. Keep phase 1's shared admission operation. The destination is resolved once at request time, then carried to dispatch. Reproduce the original failure with a Codex overseer and a throwing Claude host before changing the caller. Use the same destination rule at the point a running local worker saves a move. A scheduled move can have a different provider from its crew. Preserve the existing claim and wait for the prior worker to release. Reject a conflicting active remote move before spending capacity.

Protect incompatible data with the hub's existing writer minimum. Exercise an old Claude worker, a missing hub row, a held move and a competing start. Limit status and branch evidence to what can be proved. A missing cloud host or setup, quota problem or lost reply must not cause the next coordinator pass to spend the other provider's allowance. Automatic Codex requests are visibly unsupported in this release.

Use [the existing fixtures](../research/2026-12-25-craft-cloud-hosts-and-tests.md). The one named real Git file is `tests/cloud-launch.git.test.ts` for actual claims, branch delivery, late pushes and cleanup. For the normal workflow use an isolated candidate and a disposable branch and plan, separate from active work. Through the actual crew command, show one named Codex worker, a question and confirmed answer, work carried once, a closed claim and no Claude invocation. Use the phase 1a trial evidence to prepare this check. Never reopen a finished trial or reuse its branch. The source checkout's network protections stay intact.

## Deliverables

The tasks are on the board: `phase tick cloud-worker-choice 2 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Follow the [routing research](../research/2026-12-25-wave-1-where-cloud-means-claude.md). Check the current opt-in crew guide location after workflow-context. Keep release notes clear about the temporary refill limit.
