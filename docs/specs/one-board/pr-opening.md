# PR Opening — One Board

## Spec state

5 code phases planned. Suggested PR split, one release each:
- **A** (3): plans are never lost, old specs move. Can go before `work-kinds`
- **B** (1, 2): on by default, a card for every spec
- **C** (4, 5): only cards, old ideas moved

Start 2 and 3 independently. Release A separately. Phase 1 connects 2 after 3 merges.
Phase 4 needs 2 complete and work-kinds phase 2 merged. Keep the latter's tag handling in
the capture guide. Phase 5 uses the same upkeep file as 1 and lands after it.
In a shared spec branch, B and C can ship in the final PR. Requiring a separate merge of 2
before 4 in that layout would make the final PR wait for itself. Preserve pipeline-review's
incoming wait on phase 4. Coordinate shared attention and page edits with work-kinds 4 and 5.

## Pre-PR checks

- [ ] gate: pre-pr
