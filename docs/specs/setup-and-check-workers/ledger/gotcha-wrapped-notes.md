---
kind: gotcha
applies-to: [phase 5, 6, 7]
created: 2026-12-30T02:37:57-08:00
---

# A wrapped note loses every note of its commit

Git reads the notes of a commit from its last paragraph. A line there that wraps without indentation makes Git read none of them, `Spec-State: done` included. An indented one is joined by Git, but `unreadNotes` compares single lines and reports it. Both were tried in real Git on 2026-12-30. So a note holds an id, and prose goes in the commit's text.
