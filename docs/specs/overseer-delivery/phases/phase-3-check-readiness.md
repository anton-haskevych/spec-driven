# Phase 3 · Check whether the overseer can run the plan

**Goal:** Answer whether a real overseer can start and where its proposed plan would stall, using the actual launch rules.

**Outcome:** The agent can explain the crew’s first choices, the first real obstacle and the smallest fix without starting work or maintaining a second scheduler.

**Files to touch:**
- `skills/spec/tools/commands/ready.ts`
- `skills/spec/tools/ready/{ready-set,build-order,refs,render}.ts`
- `skills/spec/tools/board/{lanes,rank}.ts`
- `skills/spec/tools/crew/{pick,spec-branch-start,ordinary-picks,ordinary-capacity}.ts`
- `skills/spec/tools/plan/revision/{priority,preview,view}.ts`
- `skills/spec/tools/commands/crew/{tick,tick-ports}.ts`
- `skills/spec/tools/plan/docs/spec-branch-rules.ts`
- `skills/spec/tools/pr/groups.ts`
- `skills/spec/{create,review,update,oversee-crew}.md`

## Implementation guidance

Share the [readiness calculation](../implementation-reference.md#3-one-readiness-calculation) between ordinary selection and the agent's preview. Pass current observations as values. Reuse decision functions without calling mutating commands to find out what they would do.

Start from the calendar case. The board says inventory and hosting are ready, but an unrelated transfer still registers as a live edit. Report the actual zero picks and reason. With the transfer resolved, verify the first choices with one and two available workers. Then test a plan where a later step needs its own release before the release can open. Show the first impossible step even if earlier workers can start.

Use short, conditional instructions for decisions that need reasoning. For shared files, inspect what each edit changes. For circular waits, identify the smallest misplaced prerequisite. For a skipped task, explain who must act. Keep the first useful outcome in view. Never silently change ownership or declare a deployment complete to clear a wait.

Use the observational board reader in `board/load.ts` and pass observations to the Phase 1 selection decision. Avoid the live tick loader, which can sync PRs and consume `noticePlanChange`. Preserve the next real tick’s notice. Test Codex preview with the Claude invocation trap in place.

## Deliverables

The tasks are on the board: `phase tick overseer-delivery 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Run in B alongside C as capacity permits. The board can list a phase as ready before a reservation closes. This spec is a real example. With C free, the first pick is 4a. With a second free worker and B clear, 3 can start too. A retained Phase 2 worker can still hold B after all its tasks are checked. Explain that hold without blocking C. When 4b and 4c are eligible, choose 4b. After 4b, prefer 4e over 4c. Exclude deferred 4f. Exercise this through the ordinary picker and include the same-phase continuation and retry decisions supplied by 4b. Preserve independent delivery of B by using the current decision boundary and checking integration again after C lands.

Keep readiness inside existing creation, review and revision workflows. Simplify by deleting duplicated selection logic and repeated explanation. A dependency diagram, a preference and a live admission decision answer different questions. Require no additional model command to reconcile them.

Compare predictions against ordinary selection on identical inputs. Check the preview leaves the repository, board, claims, branches, reservations and host sessions unchanged. Missing live evidence must remain visible. No automatic reorganization during a run.
