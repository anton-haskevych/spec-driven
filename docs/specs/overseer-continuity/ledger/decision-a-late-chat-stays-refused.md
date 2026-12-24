---
kind: decision
applies-to: [phase 3+]
created: 2026-12-24T12:59:03+00:00
---

# A chat that came too late never runs that crew, also with `--replace`

It was started with `/spec oversee-crew`, which reads like a person's request to take over. So the chat would add `--replace` by itself and take the crew from an overseer that works. It is refused by its row, whichever crew it names and also when the crew is finished. Otherwise it would start one of its own.

Nothing is stuck by that: every other chat can take the crew over, and the refusal says so. A chat whose rotation is `done` is an ordinary one, and whoever directs the crew is never refused. All three reviewers of the plan found that this was missing.
