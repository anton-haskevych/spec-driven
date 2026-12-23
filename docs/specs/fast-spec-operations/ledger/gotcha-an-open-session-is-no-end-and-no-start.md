---
kind: gotcha
applies-to: [phase 5, 8, 9, 11]
created: 2026-12-23T03:14:13-08:00
---

# A worker that released its claim still runs, and one that was just woken can look ended

- **Every hand-off releases the claim while the session still works.** Its row stays `started` until the host proves the end. Giving the place back at the release would lose its closing facts, and with them the retry limit, the merge-backs and whose edits lie in the folder.
- **`claimedAt` is what tells a hand-off from a person who is slow.** An idle Claude session without it counts as running for ever. So whoever takes a claim has to save it.
- **After `claude --bg --resume` the job file can still say "done" from the last time.** For two minutes after `sentAt` an end that is older than the message proves nothing (`crew/worker-liveness.ts`).
- **A row without `sentAt` was not just sent.** `momentsAgo(undefined)` says yes.
