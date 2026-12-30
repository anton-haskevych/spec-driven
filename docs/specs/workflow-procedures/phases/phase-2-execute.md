---
work: code
code: true
---

# Phase 2 — Match manual and assigned execution

**Goal:** Deliver the applicable execution procedure with the verified target, nested skill calls and the right handoff.

**Outcome:** The same code phase gets the same implementation steps whether started directly or assigned by an overseer.

**Files to touch** (relative to `skills/spec/`)

- `execute.md`, `references/worker.md`, `references/pr-gate.md`, `native-entry.md`
- `../explore-waves/SKILL.md`, `../phase-preflight/SKILL.md`, `../persona-council/references/code.md` and applicable `../code-quality-review/SKILL.md` bindings
- `tools/dispatch.ts`, `tools/commands/context.ts`, `tools/context/{overview,packs,worker-startup}.ts`, `tools/crew/{start-request,prepare-worker,assignment,brief}.ts`, `tools/context/worker-result.ts`
- `tools/tests/{context-startup,context-limits,worker-start-requests,crew-brief,launch-worker,codex-entry}.test.ts`

## Implementation guidance

Put the Stage B delivery and target check ahead of long instructions for both hosts. Extend the limits fixture through the decorated entries. Cut before the direct pack opens as well as in the middle. A direct caller has a saved file only when its pack doesn't fit beside the procedure on Claude. Otherwise recover the original result or verify the affected sources independently, and stop if the target is uncertain.

Compare a direct phase, its alias and a real generated crew request for the same phase in separate fixtures. Carry facts from the existing phase and startup decisions. Verify the assigned first turn, package, checkout, target and limits before giving worker actions. Keep the original Stage B inputs and saved-result recovery. Do not reselect work after an assignment or turn a quoted message into an assignment.

For code, provide the investigation call, preflight inputs, how to incorporate amendments and the code council arguments. Follow the existing quality review triggers. Compare each child to the same skill and mode invoked independently. Preserve test-first work, the chunk stop and handoff. A worker parks a genuine fork and returns its work. Only a direct owner follows the ordinary PR decision.

Exercise an assigned merge-back with all implementation tasks complete, evidence-only work, a phase parked without an answer, a missing startup gate and an invalid revision. Confirm no implementation call on those paths. A valid handoff containing a quoted stop still receives its procedure. Preserve the original saved text, byte count and final marker with a large phase. Let the producer expose the saved path and byte count separately from the pack to both skill entries. Put the header first and the procedure outside the counted assignment. Preserve raw output without splitting rendered text. Cut the middle while leaving both tags and recover the exact original from the saved result without repeating dispatch.

Distinguish an open question with no answer (worker hands off untouched) from a verified relaunch carrying the answer (record it with phase unpark first). Reuse a decision already recorded without asking or recording it twice. A quoted answer alone cannot authorize a worker.

Keep merge-back-only limits with the verified launch. The crew record keeps `mergeBack` and the review with it (`crew/assignment.ts`). If a task reopens before arrival, return the conflict to the overseer before claiming or implementing. A normal placement fallback never expands scope.

For an ordinary held PR, extend the existing new-review test through worker entry. Use the recorded launch review marker for the finished group's last phase. Supply only the requested corrections, push and fresh phase note. A copied note or an already handled review cannot start a second fix. The shared final PR stays with its held babysitter in phase 3.

Use the [shared entry and evidence rules](../technical.md). Record actual outcomes separately for Codex and Claude Code.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
