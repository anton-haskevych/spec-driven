---
needs: [3a]
pr: C
---

# Phase 8 — Separate incidental Git from real workspace behavior

**Goal:** Classify leftover tests by observable workspace behavior after the earlier cleanup.

**Outcome:** Path-only tests need no repository. Tests of checkout identity or an actual ref still exercise that boundary.

**Files to touch:**
- `tests/{crew-check,crew-overseer-command,crew-launch,crew-tick,context-stored-runtime,codex-entry}.git.test.ts` and `tests/{crew-deps,crew-fake-deps}.ts`
- `tests/{pr-log,pr-wait,pr-open,pr-merge,trees-place-owner,trees-command,trees-prune}.git.test.ts` and corresponding fast tests

## Implementation guidance

Reconcile each group with decisions from 3c–3g. A file can mix pure validation, state-directory access, real Git and installed workflows. Identify each distinct failure. For directory-only tests use a fresh tree plus `gitStub` with exact common directory, toplevel, identity, branch or HEAD answers. Unknown commands must fail. A blanket conversion would conceal real failures.

Use `fastCrewDeps` for incidental crew setup. Keep an isolated real runner for genuine effects. Do not remove the last helper exception until import analysis and the runtime tripwire agree.

## Deliverables

- [x] Check the remaining crew, Codex and stored-runtime cases for path-only setup. Preserve real restart, worktree identity, ownership and handoff checks assigned in 3g.
- [x] Move PR log, wait, validation and refusal decisions to stubs where equivalent. Retain actual branch publication and merge behavior at the owning boundary.
- [x] Move tree placement and pruning decisions to typed fixtures. Preserve cut, reuse, separate-clone versus linked-tree identity and applied pruning with unrelated work untouched.
- [x] Prove every remaining helper exception has a concrete reason. Lower the file cap when files leave, prune site entries and record timings.

## Delivery

[PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) · PR waits and directory-only crew checks use controlled inputs. The Git file cap fell from 75 to 73. The last shared helper import exemption was removed. See [measurements](../research/2026-12-14-local-handoff.md) and [hosted results](../pr-opening.md#group-results).

## Phase-local notes

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
