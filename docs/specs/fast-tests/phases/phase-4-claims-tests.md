---
needs: [3a]
pr: C
---

# Phase 4 — Claims and board decisions

**Goal:** Test remaining claim and board decisions at the smallest reliable boundary.

**Outcome:** Ordinary decisions avoid fresh board loads. Claims cannot be stolen, duplicated or released by the wrong actor.

**Files to touch:**
- `tests/{claim-command,claims-live,board-command}.git.test.ts` and their surviving fast siblings
- `tests/{claims-remote,push}.git.test.ts`, `tests/{fake-remote,command-deps,stub-runner}.ts`

## Implementation guidance

Start with what remains after 3g. Check claims-rules, claims-remote-take, claims-taken-over and board-claims for existing coverage. Use fakeRemote, seeded board state and strict checkout answers for decisions. Assert resulting refs and preserved state rather than the incidental command transcript.

## Deliverables

- [x] Remove duplicated decision cases and move remaining claim-command and board-command variants to typed inputs or contract-tested fakes.
- [x] Reconcile claims-live with 3g. Preserve the independent worktree, actual branch push, mirrored claims, ownership conflict and lost-reply behavior wherever uniquely proven.
- [x] Verify the wrong actor cannot release a claim and a failed take leaves refs and the local claim consistent. Reconcile inventory, checklist and timings.

## Delivery

[PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) · Board decisions use typed inputs. Real claims still cover a different actor, competing worktrees, remote publication and rollback. See [measurements](../research/2026-12-14-local-handoff.md) and [hosted results](../pr-opening.md#group-results).

## Phase-local notes

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
