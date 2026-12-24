---
kind: decision
applies-to: [phase 10a, 11, 12]
created: 2026-12-23T21:02:38-08:00
---

# A commit is a decision, an unsaved edit isn't

What leaves by itself is judged by whether somebody committed it. Unsaved edits are guessed about: a line like `password: abc`, a picture, `.env.test` and every journal stay here. In a commit only known formats of keys are held back, and the rest goes where the branch goes, a journal too.

Two of three council seats wanted to hold commits with a journal as well, because an agent's `git add -A` is no person's word. Every later commit and tick of that branch would wait then, and closing would be held up. CRM has 189 journals in Git by such commits. Instead nothing asks an agent to commit one any more, and `handoff.md` says to leave them out.

A new rule about unsaved edits belongs behind `isCommitted` in `sync/added-lines.ts`.
