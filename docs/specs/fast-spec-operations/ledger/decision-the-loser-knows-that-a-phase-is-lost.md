---
kind: decision
applies-to: [phase 10, 11, load-bearing]
created: 2026-12-23T18:24:36-08:00
---

# Whether a session lost its phase is known by its own hub

A take-over names the session it replaced (`takenFrom`), and the first plan used that to stop the old session. It names one predecessor. When Anton hands off to his next session, or finishes and releases overnight, nothing on origin points to Taras any more, and his old session could tick and push again.

So the row of the folder a session works in (`phase_folders`) says that it had the phase. It is lost when the claim is somebody else's or gone. Releasing on this computer removes the row. The same holds for the news: when the claim came and went while the laptop slept, the board's commits say who went on.

Only the computer that wrote a copy deletes it, for the same reason: its own state must not depend on what others did.
