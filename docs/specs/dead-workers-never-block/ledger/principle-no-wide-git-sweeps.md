---
kind: principle
applies-to: [general, load-bearing]
created: 2026-12-21T22:01:49-08:00
---

# Run only the real-Git tests a phase names, never a wide sweep

`gates.md` keeps real-Git suites out of commits and handoffs. The handoff gate is `bun run verify` once, plus the replays the phase's tasks name, picked by file and test name.

Phase 1 also ran 29 `*.git.test.ts` files in one process. That took 80 minutes unfinished, then another 29 minutes split in four, and it delayed the commits and the handoff. `codex-packaged-entry.git.test.ts` alone allows up to 180 seconds for one test.

Commit before any run longer than a minute. Run separate files as 2 to 4 processes at once. When a test fails, rerun that test alone, then on main, before looking for a cause.
