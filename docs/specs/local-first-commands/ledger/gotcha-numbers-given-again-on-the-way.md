---
kind: gotcha
applies-to: [phase 6]
created: 2026-12-29T20:00:43-08:00
---

# A saved new phase gets its number again when it is sent

`addEdit` takes the next free number each time it runs: when saved, when shown and when sent. After a teammate's phase 8 landed, yours is 9 while its text and its tasks point at 8. This happens with `phase add` today.

Save the number. Don't add a field to the kinds there are: saved arguments must match exactly, so an older version would not read them.

See the [review](../reviews/2026-12-29-saved-changes-and-starts.md).
