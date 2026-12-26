---
kind: decision
applies-to: [phase 1, 3]
created: 2026-12-25T22:33:44-08:00
---

# Keep the original change after a conflict

A rejected note may be the only copy of a worker's handoff. In phase 1 keep the full change, reason and marker locally when it leaves replay. Phase 3 uses the same path for contradictory authorship. A notice can be shortened, consumed or withheld from the successor. Record status must still find the original.

Distinguish invalid evidence, a real predecessor wait and a final conflict before any sender callback. A marker or an exact historical comparison can prove prior delivery. Historical reconstruction cannot authorize an unproven edit. Confirm an intentional correction before marking the matching recovery resolved.

Count only changes that contributed to the local view when capturing a note predecessor. On send, count earlier changes accepted for this push alongside confirmed history. A rejected marker can otherwise hide a teammate's intervening write and clear, reviving a draft. The two cases in `tests/late-notes.test.ts` cover a damaged predecessor before and after saving the draft.

Historical proof needs the delivered task. Version 2.101 removed `unpushed` on send. Comparing against the local form or adding an inferred actor to an old session-only tick misses a real landing. The old-files test seeds the delivered document independently.

[Review findings 1, 2 and 6](../reviews/2026-12-25-handoff-recovery.md)
