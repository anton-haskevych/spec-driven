---
kind: gotcha
applies-to: [general]
created: 2026-12-24T08:57:14+00:00
---

# A question saved here can get another id, or vanish, before it is on the board

An unsent change is planned again when it is sent. If another computer asked first, `q5` becomes `q6` and `q5` is a stranger's. If the board refuses it, it is dropped. So whoever keeps a pointer to a question
keeps who asked and when (`askedBy`, `askedAt`), and asks again when it is neither there nor waiting to be sent. `questionOnBoard` in `commands/crew/cloud-board.ts` does that.
