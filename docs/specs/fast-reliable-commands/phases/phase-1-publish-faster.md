---
---

# Phase 1 · Publish plans faster

**Goal**  Remove a needless startup step from the normal save and show where a slow command spent its time.

**Outcome:** An authorized plan publication takes fewer steps, identifies pre-dispatch stalls and preserves fresh caller checks. Moderate effort with high impact on every planning session.

**Files to touch**  Start under `skills/spec/tools/` unless the path begins with `skills/`. `codex.ts`, `core/run.ts`, `runtime/codex/{ordinary-planning,probe,probe-rpc,scan,desktop-caller,verify-session,writer-instance}.ts` and `tests/{ordinary-planning,runtime-codex-probe.test,desktop-caller.test,run.test}.ts`.

## Implementation guidance

Start from the [original waterfall](../research/2026-12-20-wave-0-command-waterfall.md) and [contract 1](../technical.md#1-measure-the-whole-command-and-remove-avoidable-startup). Use the packaged author's document command. The plan on the board is already present. A lookup failure before dispatch must leave the remote and unrelated staged files unchanged. Capture process exit and stream drain separately using the [delayed-pipe replay](../research/2026-12-20-wave-2-safe-recovery.md).

Give discovery a bounded finish even if an inherited pipe never closes. In the delayed-pipe fixture let the harness release the descendant only after observing the result. Check both early exit and expiry. Close owned resources, distinguish incomplete output from a failed process, reject partial identity evidence and assert zero dispatch from it. Preserve complete output and unrelated runner behavior. The replay does not identify the original CLI's internal stall.

Prove the fast path with a changed CLI, symlink target, wrong home, package change, missing author, active competitor and a valid custom selector. A valid but different server version is supported. Keep full discovery evidence in installed approvals. If a platform cannot safely reuse a selection, keep its existing discovery. Demonstrate a real reduction in work and end-to-end wait on the supported path.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-commands 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Own connection and initialization timing. Phase 3 owns the worker request and its interpretation. Keep the current transport API compatible so neither requires the other's implementation. Do not change the Git write sequence here.

Use the [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep the timing evidence separate from the functional assertions.
