---
---

# Phase 5 · Show accurate local progress

**Goal**  Answer an ordinary local progress question without needing a service or misrepresenting a missing plan.

**Outcome:** Local progress is fast and accurate on both hosts while live and published reports retain their evidence requirements. Moderate risk for stale and frozen plans.

**Files to touch**  Start under `skills/spec/tools/` unless the path begins with `skills/`. `commands/{context,list,observe,observe-spec}.ts`, `context/{request,status-table,board-lines}.ts`, `board/load.ts`, `plan/read-plans.ts`, `runtime/codex/ordinary-context.ts`, `tests/{list-route.test,record-readers.git.test,managed-status.test,claude-published-status.test}.ts` and `skills/spec/{SKILL,native-entry,status,list}.md`.

## Implementation guidance

Start with [the offline comparison](../research/2026-12-20-wave-1-real-commands.md) and [contract 5](../technical.md#5-read-progress-without-misleading-fallbacks). Exercise the ordinary aliases and the structured observer separately. A local board, local table, implicit status and explicit published status are distinct requests. Test absent versus temporarily unreachable origin, a missing default ref and a frozen plan with no cache.

Exercise the packaged Claude `context -` stdin path with `status <name> [phase] --local` on a cache hit and a frozen miss. Keep the phase separate from the flag. Surface local unavailability on visible output even when stderr is suppressed. End the request there, including in the shared skill and status instructions. Never fall through to manual fetch or a live rerun.

Use the local Git policy from `runtime/codex/record-status.ts` on both hosts, including child object reads. A missing promised blob in a partial clone must stay local and produce a visible unavailable result. Check the transport boundary and the missing `origin/HEAD` path that could otherwise invoke `gh`. Exercise a cold derived cache and verify the next working session still sees an unseen plan change.

Use typed recording ports to assert no remote calls for local questions. Keep a regression with queued edits and a real frozen plan. Compare local hit, miss, ambiguity and an unrelated frozen spec. Preserve existing published rechecks, structured errors and the user's requested scope.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-commands 5 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Phase 4 updates native instructions. Refresh those sections first. Do not weaken paired checkout protections, silently broaden the data read, or make a project-wide list claim completeness from a single local target.

Use the [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep the timing evidence separate from the functional assertions.
