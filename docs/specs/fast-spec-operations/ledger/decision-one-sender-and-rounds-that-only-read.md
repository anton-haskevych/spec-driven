---
kind: decision
applies-to: [phase 8+, load-bearing]
created: 2026-12-23T12:38:44-08:00
---

# One process per project sends, and rounds only read

A saved change waits in `unsent`. `sync/sender-main.ts` sends it: refresh, one push with one commit per change, ten seconds, look again. It ends when nothing is left. A round (`sync/round.ts`) never sends, because its 45 s lease covers three calls and a slow branch push would make everybody's board old.

- **The save looks for a sender in its own transaction** and the sender leaves in the transaction that finds nothing left (`record/sending-turn.ts`). "Look once more after leaving" misses a killed one.
- **Each change has a marker from the moment it is saved.** Its commit carries `Spec-Change: <marker>`, and whoever stores a newer board removes the changes it finds there. A board that is read as a whole searches the history for markers of waiting changes, because after damage the changes survive and the tip doesn't.
- **A push goes on top of the hub's stored tip,** read in one transaction with the changes.
- **The save writes `change-saved`, its landing `board-changed`** like everybody's (since phase 9). So whoever tells people something reads only what landed, and finds its author there.

Rejected: sending in every round, and a limit kept as a time in `synced`. All five council seats agreed on December 23.

Since phase 10 it also sends what is only in a folder (`sync/send-work.ts`). That work is state, not a queue: each pass compares the folder with the remote, so sending twice does no harm. Whatever the sender waits for must count towards its limit. When it first skipped the look at the remote without changes, an open claim attempt kept it alive for as long as the remote was away, and the simulator found it.
