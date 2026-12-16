---
---

# Phase 6a — Plan in the project checkout

**Outcome:** A Codex user can start `prep competition-directory-enrichment` in the original project, correct the brief, approve the design and see the resulting plan on that project's board. The same author stays through creation.

## Implementation guidance

Follow the [shared workflow](../design.md#how-work-moves) from the main skill and aliases. Reuse prep, creation, session registration, cards and plan application. Trace the current caller first. Replace the pilot-only route for ordinary work and remove the redundant rules and tests it displaces. Keep disposable Git restrictions in test setup. Use real project permissions. Preserve existing file specs and explicit settings.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
