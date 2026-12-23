---
kind: decision
applies-to: [phase 2+, load-bearing]
created: 2026-12-22T19:02:57-08:00
---

# Build release B so the hub can take it over

`fast-spec-operations` starts after B ships. It moves crew files into one hub per machine, then sends board changes through one sync. Anton asked on December 22 that B fits that direction.

- **Shared release facts live on the board only:** request, hold, contents and proof. The request belongs to the spec, so any crew on it can carry on. Nothing new in the run file, and no new receipt, lock or queue in `spec-board/`. Its phases 5 and 8 delete those files.
- **Closing a worker never waits for release evidence.** Each push saves it as a normal queued change, so closing doesn't touch it. Missing evidence blocks the release, not the crew.
- **A hold counts only once the remote has it.** A queued change protects nobody.
- **Hold against claim:** each side writes first, then reads the other. No joint transaction, because claims stay one create-only push. Ask for every spec on the board: between the merge and the next branch it has no integration branch.
- **Lanes are never held.** Only pushes to the integration branch ask.
- **Decisions are plain functions** with facts, time and ids passed in. `livenessOf` alone says whether a worker runs.
- **`pr/observe.ts` reads PRs from GitHub and writes nothing.** Several numbers per call, runner passed in. The sync stores the answer in its own table.
- **Older versions are refused by the spec's layout, never bridged.** Anton restarts sessions.
