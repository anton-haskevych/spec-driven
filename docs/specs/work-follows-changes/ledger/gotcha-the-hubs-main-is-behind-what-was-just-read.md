---
kind: gotcha
applies-to: [phase 6, 7, 8]
created: 2027-01-01T19:06:56-08:00
---

# The hub's main is usually behind what was just read from origin

Only rounds write `main_tip` (`sync/tips.ts`). Right after `pinDefault` the hub still has the older one, and a round that asked origin earlier can store an older commit after the read. So "the hub's tip differs from what I read" is no proof that main moved, and would refuse nearly every write after `spec-status`.

`watchMain` (`mainline/main-moved.ts`) takes the hub's tip right before the read and calls it a move only when the hub has a third one. Start it after slow work, just before main is read. `newestMain` answers the same question with Git, so it doesn't belong in a retry.

A writer decides itself what a move means. Upkeep refuses, because the next command starts it again. The card of a published spec starts over, because nobody else would.
