---
kind: gotcha
applies-to: [phase 7, 9, 10]
created: 2026-12-23T00:24:26-08:00
---

# Who stopped is in the record's commits, not in the session documents

`session end` deletes a session's document at hand-off, and `handoff.by` and `doneBy` are session ids. The person is only the author of the `record: tick` and `record: note` commits on that phase's document. A session document names no phase, and a branch holds several, so neither may name a person for a phase. `context/pick-up.ts` reads it that way.

Words go by the claim first. Held is never "stopped", however long it was quiet, and without the claims of other machines the text says "last worked". When sessions and events move into the hub, keep the person's name on the event.
