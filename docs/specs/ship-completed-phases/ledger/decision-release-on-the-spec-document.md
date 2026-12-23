---
kind: decision
applies-to: [phase 2+, load-bearing]
created: 2026-12-22T19:15:53-08:00
---

# The release request is the hold, and it lives on the spec document

`release` on the spec document says who asked, what is sealed and which PR carries it. While it exists, the spec is held. No second flag.

- **Not on the default PR document.** A new PR number rebuilds that document, and continuation replaces and archives it.
- **Not tied to the integration branch.** Recording the merge removes `specBranch` in the same write (`plan/pr-sync.ts`). A claim taken between that and `crew continue` makes the continuation refuse.
- **It ends in the write that publishes the next branch**, or when nothing is left to continue, or on a cancellation.
- `delivery` keeps its meaning: what PR #n carried. The opener copies it from `release`.
