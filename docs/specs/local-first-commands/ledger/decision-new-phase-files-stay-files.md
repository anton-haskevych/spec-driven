---
kind: decision
applies-to: [phase 5, 6]
created: 2026-12-29T20:00:43-08:00
---

# The file of a new phase is not delivered before its board change

It starts as an empty template, so there is nothing to wait for. A revision does what `phase add` does: save the board change, write the file here, publish it like any document.

Rejected: delivering the file first. It needs two queues that wait for each other and makes the next revision refuse its own file.

A cloud start used to rely on the joint push. It gets the text from this computer or from the board (phase 5).

See the [review](../reviews/2026-12-29-saved-changes-and-starts.md).
