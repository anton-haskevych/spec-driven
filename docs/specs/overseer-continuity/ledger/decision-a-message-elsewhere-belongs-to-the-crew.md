---
kind: decision
applies-to: [phase 4, phase 5+]
created: 2026-12-24T05:28:47-08:00
---

# That a person wrote in an old chat is kept with the crew, not sent to a session

The first plan was an event with `to_session`. All four reviewers found a way to lose it: the crew moves on, a wait prints it and nobody reads that, or it arrives before the app has written the message down. A line in `run_notes.unsaid` belongs to the crew. Only a tick or a `crew note` takes it away.

The old chat may say "I passed your message on" in two cases: the overseer's session is there and its `crew wait` runs, or SendMessage worked. Never because the overseer looks busy.
