---
kind: gotcha
applies-to: [general]
created: 2026-12-23T19:22:22-08:00
---

# A tick can decide on what GitHub said two minutes ago

A command takes GitHub's last answer when it is under 120 s old (`sync/bring-up-to-date.ts`). A PR that was opened, or held, since then is missing from the tick's last look, and `crew wait` compared only PRs from that look. So an overseer slept through a review. Clearing the time of the answer doesn't help, because no round is due then.

Now the look says whose PRs it waits for (`awaited`), and the wait ends when one turns up that it didn't know. Whoever compares with a last look has to ask both: did something known change, and is there something the look never knew.
