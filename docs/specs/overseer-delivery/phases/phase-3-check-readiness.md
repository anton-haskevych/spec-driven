# Phase 3 · Check whether the overseer can run the plan

**Goal:** Answer whether a real overseer can start and where its proposed plan would stall, using the actual launch rules.

**Outcome:** See what can start now and the first place the plan could get stuck before launching anyone. The agent explains the smallest useful correction.

**Files to touch:**
- `skills/spec/tools/commands/ready.ts`
- `skills/spec/tools/ready/{ready-set,build-order,refs,render}.ts`
- `skills/spec/tools/board/{lanes,rank}.ts`
- `skills/spec/tools/crew/{pick,spec-branch-start,managed-tick-picks}.ts`
- `skills/spec/tools/commands/crew/{tick,tick-ports}.ts`
- `skills/spec/tools/plan/docs/spec-branch-rules.ts`
- `skills/spec/tools/pr/groups.ts`
- `skills/spec/{create,review,update,oversee-crew}.md`

## Implementation guidance

Share the [readiness calculation](../technical.md#3-one-readiness-calculation) between ordinary selection and the agent's preview. Pass current observations as values. Reuse decision functions without calling mutating commands to find out what they would do.

Start from the calendar case. The board says inventory and hosting are ready, but an unrelated transfer still registers as a live edit. Report the actual zero picks and reason. With the transfer resolved, verify the first choices with one and two available workers. Then test a plan where a later step needs its own release before the release can open. Show the first impossible step even if earlier workers can start.

Use short, conditional instructions for decisions that need reasoning. For shared files, inspect what each edit changes. For circular waits, identify the smallest misplaced prerequisite. For a skipped task, explain who must act. Keep the first useful outcome in view. Never silently change ownership or declare a deployment complete to clear a wait.

Use the observational board reader in `board/load.ts` and pass observations to the Phase 1 selection decision. Avoid the live tick loader, which can sync PRs and consume `noticePlanChange`. Preserve the next real tick’s notice. Test Codex preview with the Claude invocation trap in place.

## Deliverables

The tasks are on the board: `phase tick overseer-delivery 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Compare predictions against ordinary selection on identical inputs. Check the preview leaves the repository, board, claims, branches, reservations and host sessions unchanged. Missing live evidence must remain visible. No automatic reorganization during a run.
