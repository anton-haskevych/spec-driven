---
kind: decision
applies-to: [phase 1, 4, 4a, 5, load-bearing]
created: 2026-12-23T18:31:09-08:00
---

# A cloud worker has the crew's one lifecycle, and only what we saved ends it

`Worker.state` decides for cloud workers too, and `Worker.message` holds their message. A second state beside it was tried on paper and
blocked a phase for good: the row was withdrawn, its own stage still said "starting", and nobody could release the claim or give it up.

- A row that left (`withdrawn`, `ended`, `released`) counts as ended, whatever Git shows. So a late push brings nobody back.
- A "done" in a commit starts the delivery and ends nothing. A tick frees what ended before it chooses, so the phase would be offered again.
- A closed launch's branch is never read again. That is why the overseer may close a silent one by itself, while a local worker stays the
  person's word: there two could write in one folder.
