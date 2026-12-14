---
needs: []
pr: O
---

# Phase 2v — Apply an explicit board plan change once

**Goal:** Honor a scoped join, plan edit or settled proposal through its authoritative route.

**Outcome:** The intended plan changes once without another mechanical approval and without a competing file plan. A safe local status request can show one named spec even when an unrelated plan is frozen.

**Files to touch:**

- `tools/runtime/codex/{coordination-request,board-invocation,board-invocation-question,plan-apply,join-maintenance}.ts`, `tools/runtime/claude/active-plan.ts` and shared plan writers.
- `tools/commands/{observe,observe-spec}.ts` and `tools/tests/context-stored-runtime.git.test.ts` for read-only status.

## Implementation guidance

Trace `runCoordinationRequest` through the actual join, edit and apply paths. Preserve actor, exact plan, version, ordered changes and current record. A preview is read-only. Coordinate plan application with 4l and board dispatch with 2u and 2w.

### Local status on an existing spec

At `8819ea94` the ordinary installed Codex plugin 2.89.0 refused `--observe status --local codex-runtime-support` with exit 1 and no status table. The error was “board snapshot unavailable for safe-to-close. Its file plan is frozen.” The package revision matched. This is a failed adoption attempt. Installed success remains unverified.

At that revision `tools/commands/observe.ts:61` calls `planProblem` for every spec before `observeSpec` resolves the name. For explicit local named status only, resolve a unique target and validate its authoritative plan and all data the response needs. Narrow the check only when the output can be produced independently of other plans. Preserve record-level errors, cache and pending warnings. Never substitute frozen file contents for an unavailable board plan.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group O acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] Reproduce the refusal through the real observation caller in an isolated project. With one readable file-backed target and an unrelated frozen plan, verify the requested local status table without writes, registration, fetch or fallback. Keep missing or ambiguous targets, a frozen target without its snapshot, and unavailable or unsupported required data blocked. Preserve full checks for context, list, board and non-local requests. Retain the ordinary installed repeat as a separate group O check.

- [x] Exercise an explicit edit, join and agreed batch with one scoped instruction each. Verify attributed readback and recovery of interrupted registration or stub work without a second send.
- [x] Preserve destructive unjoin decisions and scope changes. Hold stale versions, competing edits, conflicting records, unavailable sources and uncertain prior delivery. Never repair by guessing authority.
