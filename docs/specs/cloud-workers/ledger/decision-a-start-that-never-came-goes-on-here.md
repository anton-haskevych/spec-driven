---
kind: decision
applies-to: [phase 5, 7]
created: 2026-12-24T08:12:00+00:00
---

# A cloud start that never came is closed, and the crew goes on with the phase on this computer

After 15 minutes without a first push the row is `withdrawn` and the claim goes back. The crew's next tick starts the phase here, like after
silence, and says so. It doesn't start it in the cloud again by itself: a session that can't push (no GitHub access, say) would cost a new one
every 15 minutes. If the first one runs after all, nobody reads its branch.

`technical.md` said that the overseer starts it again. The crew's own tick is faster than any overseer, so that would have needed a hold first.
