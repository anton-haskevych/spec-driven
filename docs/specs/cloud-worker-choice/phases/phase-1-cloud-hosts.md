# Phase 1 · Refactor Claude Cloud behind the shared worker interface

**Goal:** Make Claude Cloud the first working implementation of the common cloud behavior. Finish this phase before introducing Codex Cloud code, registration or a real trial.

**Outcome:** Claude workers keep the same workflow. The crew reports unreadable progress and unconfirmed stops honestly, and a bad acknowledgment cannot hide a question.

**Files to touch:**

Relative to `skills/spec/tools/`. Follow actual callers and keep edits to the portions that own these decisions.

- runtime/{worker-host,claude/cloud-host}.ts, crew/{cloud-observer,worker-ports,host-traits,cloud-brief,cloud-standing}.ts, ../cloud-worker.md
- crew/deps.ts, crew/actions/{launch,tell-instructions,deliver-cloud}.ts, crew/rules/{cloud-times,worker-life}.ts, crew/{message-text,watch-crew}.ts, commands/crew/{crew-workers,arriving-worker,cloud-ports,leave-cloud-worker,tick-crew}.ts and tests/cloud-worker-claims.test.ts. Reuse the save contract in core/run-action.ts.
- crew/rules/{cloud-report,cloud-step,writing-to-cloud}.ts, crew/actions/{carry-cloud,message,talk-to-cloud,leave-cloud,tick}.ts
- commands/crew/{worker-hosts,launch-worker,launch-in-cloud,known-limit,confirmed-by,show-crew,cloud-filling,message-worker,tell-workers,give-up-worker}.ts
- tests/{cloud-host,cloud-observer,cloud-report,cloud-commands,cloud-brief,cloud-filling}.test.ts, tests/crew-fake-deps.ts, tests/simulator/cloud-talk.test.ts

## Implementation guidance

Start after the board records `session-identity-and-handoffs#1` deployed. Its release owner verifies the installed Codex handoff, including safe note updates and repeat clears. A completed code task or merged PR alone can leave the failing plugin installed. Start the worker with the fixed release. No later identity phase is required.

Use [the shared contract](../technical.md#shared-behavior-before-codex) and [the review evidence](../ledger/decision-one-cloud-lifecycle.md). Start with the installed workflow's existing Claude behavior reproduced through the repository's real composition and injected provider I/O. Preserve the launch command, account home, session reference, message numbering, claim and branch ownership. Keep clients out of automated tests.

1. Make Claude exercise the full contract. Move native session conversion, launch and send formats, usage facts and provider instructions to the Claude side. The common observer supplies branch-based operations once. Delete methods made redundant by composition.
2. Fix the shared acknowledgment, busy, stop and status cases. Prove the [reported failures](../technical.md#regressions-to-reproduce) through their actual callers before and after each correction. Retain valid cumulative confirmations and late pushes.
3. Share the narrow admission and launch operation where it repeats. Keep eligibility, ownership checks, the older-writer check, claim cleanup and queue order intact. A concurrent refusal must issue nothing.
4. Hand phase 1a a working Claude path and reusable cases that exercise a composed host. Show that local Claude and Codex still behave as before. Do not change destination defaults here.

Extend the existing cases through the actual callers.

- Exercise missing sight and changing branch readings through `showCrew`. Skip the unused cloud liveness read in `seenNow` for this display or share that observation with the renderer. Keep later action reads fresh.
- Drive busy through `carryAll`. Allow one attempt per pass while another worker progresses. Check retry without a push, a false acknowledgment before delivery was possible, then a genuine confirmation. In the stop variant, acknowledge only the later stop and recover the undelivered answer at handover.
- Use two runs with question 1 in the same hub. Have the second settle the first's overdue stop and assert both records. Exercise turn continuation under pause, stop and release through the shared send rule.

## Deliverables

The tasks are on the board: `phase tick cloud-worker-choice 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

The earlier research placed a real trial first. The revised order moves that trial to phase 1a. Phase 1 requires no real cloud account. Use the existing simulator mutation check when changing its rules.
