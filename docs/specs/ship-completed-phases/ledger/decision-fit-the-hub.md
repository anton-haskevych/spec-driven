---
kind: decision
applies-to: [phase 2+, load-bearing]
created: 2026-12-22T19:02:57-08:00
---

# Build release B so the hub can take it over

`fast-spec-operations` starts after B ships. It moves crew files into one hub per machine, then sends board changes through one sync. Anton asked on December 22 that B fits that direction.

- **Shared release facts live on the board only:** request, hold, contents and proof. Nothing new in the run file, and no new receipt, lock or queue in `spec-board/`. Its phases 5 and 8 delete those files.
- **Closing a worker never waits for release evidence.** Its slot frees at once. Missing evidence blocks the release, not the crew.
- **A hold counts only once the remote has it.** A queued change protects nobody.
- **Hold against claim:** each side writes first, then reads the other. No joint transaction, because claims stay one create-only push.
- **Decisions are plain functions** with facts, time and ids passed in. `livenessOf` alone says whether a worker runs.
- **One function observes a PR on GitHub.** The sync can call it later.
- **Older versions are refused by the spec's layout, never bridged.** Anton restarts sessions.
