---
kind: gotcha
applies-to: [phase 7+]
created: 2026-12-23T06:24:44-08:00
---

# Some facts change without anything that would tell you

- **CI is never news** (`pr/pull-event-rules.ts`), and `storePulls` skips a PR without news while `markRead` still renews its time. A red run would show as green, freshly read. Save it as bookkeeping.
- **A push moves neither head nor merge base.** A stored count of commits that are on no remote stays wrong afterwards. Count it when asked, 54 ms for 12 folders. Rounds don't move the tracking refs of branches, so the hub's `branches` count too.
- **`problem` in `synced` includes GitHub's.** It doesn't say that the record is old. `record_at` does.
