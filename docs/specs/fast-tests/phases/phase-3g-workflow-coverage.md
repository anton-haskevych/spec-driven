---
needs: [3f]
pr: C
---

# Phase 3g — Split oversized integration suites by risk

**Goal:** Keep the minimum real journeys that protect distinct failure modes and test the remaining variants at their decision points.

**Outcome:** The four most expensive files no longer replay whole workflows for every input. Moving too low could miss broken wiring.

**Files to touch:**
- `tests/context-stored-runtime.git.test.ts`, `tests/crew-launch.git.test.ts`, `tests/claims-live.git.test.ts` and `tests/crew-tick.git.test.ts`
- `tests/native-pickup.ts`, `tests/installed-file-proof-cases.ts`, `tests/numbered-menu-cases.ts`, `tests/crew-packaged-cycle.ts` and `tests/crew-ordinary-git.ts`

## Implementation guidance

Start from the updated rankings. These four files used 60m 59s in PR #83. Distinguish approval, pickup, actor, stale-plan, directory and receipt decisions from the Git or process effects they govern. Use the 3e states and existing ports first. Preserve the November command-level lease race and both sides of uncertain publication. Keep caller tests that break when a decision is bypassed.

## Deliverables

- [x] Map each expensive family to a supported entry, intended outcome and cheapest adequate check. Reconcile 3c removals before rewriting.
- [x] Split stored-runtime handoff and claims pickup variants. Keep cross-host release, conflicting ownership and real unpublished versus already accepted recovery.
- [x] Move launch and tick permutations to decision tests. Protect ordinary two-row delivery, controller restart, no duplicate start, two verified completions and clean release before retiring trial-only replays.
- [x] Verify displaced owners, stale approvals and duplicate effects fail. Record the remaining real cases, measured costs and exact dependencies still forcing incidental Git. Assign those residuals to 3a and 4–8.

## Delivery

[PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) · The repeated predecessor setup was reduced. Real mixed-host and SDK receivers remain. Five fault journeys retained their actual reconciliation steps while removing 26 repeated refusal calls. See [measurements](../research/2026-12-14-local-handoff.md) and [hosted results](../pr-opening.md#group-results).

## Phase-local notes

No prerequisite on 3a. If a case still needs a missing adapter seam, preserve its protection and identify the specific blocked call for 3a.

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
