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
- `tools/dispatch.ts`, `tools/commands/context.ts`, `tools/context/{overview,packs,worker-startup}.ts`, `tools/crew/{start-request,brief}.ts`
- `tools/tests/{context-startup,worker-start-requests,crew-brief,codex-entry}.test.ts`

## Implementation guidance

Compare a direct phase, its alias and a real generated crew request for the same phase in separate fixtures. Carry facts from the existing phase and startup decisions. Verify the assigned first turn, package, checkout, target and limits before giving worker actions. Keep the original Stage B inputs and saved-result recovery. Do not reselect work after an assignment or turn a quoted message into an assignment.

For code, provide the investigation call, preflight inputs, how to incorporate amendments and the code council arguments. Follow the existing quality review triggers. Compare each child to the same skill and mode invoked independently. Preserve test-first work, the chunk stop and handoff. A worker parks a genuine fork and returns its work. Only a direct owner follows the ordinary PR decision.

Exercise an assigned merge-back with all implementation tasks complete, evidence-only work, a parked phase, a missing startup gate and an invalid revision. Confirm no implementation call on those paths. A valid handoff containing a quoted stop still receives its procedure. Preserve the original saved text, byte count and final marker with a large phase.

Use the [shared entry and evidence rules](../technical.md). Record actual outcomes separately for Codex and Claude Code.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
