---
---

# Phase 5 · Show workers and known file conflicts despite partial visibility

**Goal:** Display known work, conflicts and uncertainty without changing crew eligibility.

**Outcome:** The board shows who holds each phase, known conflicts and which activity it cannot confirm. Moderate effort. Missing observations could be mistaken for an idle worker.

**Files to touch** under `skills/spec/tools/` unless noted

- commands/display-board.ts, commands/crew/worker-hosts.ts, runtime/read-sessions.ts and the runtime/codex/ session reader
- commands/crew.ts, commands/page.ts, page/load.ts, page/serve.ts, page/cards.ts, page/render-now.ts and plan/revision/view.ts
- board/observed.ts, board/rank.ts, board/model.ts, board/session-docs.ts, board/observed-sessions.ts and board/render*.ts
- page/sessions.ts, page/model.ts, page/marks.ts, plan/revision/assignments.ts and skills/spec/list.md at the repository root
- tests/board-runtime-views.test.ts, tests/board-rank.test.ts, tests/page-model.test.ts, tests/runtime-session-readers.test.ts and tests/launch-worker.test.ts

## Implementation guidance

Start with [the limits on observation](../research/2026-12-25-wave-2-recovery.md#board-observations). Check a missing reader, partial results, a loaded thread, an empty list with a recent local Desktop registration, a remote document and an expired local one. Scope by project before filtering by owner. Stored evidence cannot choose an endpoint. Keep local-only reads independent of both hosts.

Use the busy, near and far fixtures to show overlap in ordinary lane text and filtered JSON. Exercise a stale title against a newer claim, an unclaimed review and matching IDs on two computers. Check app and phase on the page, person view and assignment summary. Test unknown status separately from file overlap. Compare preview and crew eligibility with identical inputs.

Inject the same observations at the crew board, page JSON and refresh callers. Check a recent unmatched registration against one exactly 24 hours old, and a current claim independently. Last reported activity alone cannot light a “now” indicator. Include a legacy Claude claim with a non-UUID `codex-` prefix and a real Codex token. Retain both underlying assignment versions when displaying a match once. Task 5.4 checks the published-status reader with fixtures on the branch. It needs no release.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Keep the host import boundary. Coordinate page changes with one-board. No cloud selection, new server or automatic action from display evidence.
