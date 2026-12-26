# Phase 1 recovery council (2026-12-26)

Scope covers the clean replay of authoring rules and preservation of proof across files, the board and offline writers.

- Recovery engineer traced the queue and older senders for data loss.
- Graph engineer reviewed maintainability of prerequisite resolution across sources.
- Architecture reviewer traced both import paths, layer boundaries and behavioral coverage for approval moves.

Inputs were the kinds notes, recovery preflight, phase brief and pinned e836a937 sources. Read-only reviews.

## Verdicts

| Question | Recovery | Graph | Architecture |
|---|---|---|---|
| What owns the decision? | Fresh task and question | Current plan graph | Shared import comparison |
| What can the first test miss? | Older sender handles a move | Implicit wait becomes empty | A copied gate loses its effect |

## Adopted

| Change to check | Why |
|---|---|
| Keep phase 8 recovery and notices, exercise base and fixed senders separately. Verify moves and splits on a shared queue, and an intervening gate answer. | plan/record-writer.ts:42–48 uses old commands. record/next-group.ts:65–80 can send them through older logic. questions/gate.ts:20 leaves a prior answer in place while plan/ops/tick.ts:53 can accept another. |
| Exercise undeclared splits and mixed file and board waits. Use the same predecessor and current source as the reader. | phases/template.ts:70 writes an explicit empty list. plan/file-writer.ts:50–70 loads files even when phase-writer.ts:55 has joined facts. |
| Check the full approval set in both joins. Preserve design ordering when separating implementation and a pending approval. | plan/join-tasks.ts:74–77 checks matches only. plan/ops/edit-guards.ts:34–36 accepts a new part without a wait. plan/revision/approvals.ts:34–40 can enforce that wait in a revision. |

## Not adopted

Keep the established positional split interface for commands and revision drafts (plan/revision/changes.ts:24). Limit any identity check to queued replay where open positions can change. No changes to the board default or release policy. The release owner coordinates upgrades.
