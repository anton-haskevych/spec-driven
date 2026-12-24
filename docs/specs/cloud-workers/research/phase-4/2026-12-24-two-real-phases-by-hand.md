---
date: 2026-12-24
phase: 4
slug: two-real-phases-by-hand
---

# Phases 3 and 4 were built in the cloud, started by hand

*Source of record, do not edit. December 23, 23:31 to December 24, 00:21. Each one was a real session with a brief as `crew/cloud-brief.ts` writes it, or by hand
before that existed.*

| | Phase 3 | Phase 4 |
|---|---|---|
| Start to first push | 32 s | 33 s |
| Start to done | 12 min | 32 min |
| Size against the shared branch | 23 files, +649 | 91 files, +2,048 |
| Questions asked | none | none |
| Notes | all read without a problem by a person; every task named | the same |
| On the Mac afterwards | `bun run verify` green, 9.7 s | green; 12 of 13 real Git tests, and the 13th fails on main too |

**The start code of phase 4 on a Mac.** `systemTerminal` ran `claude --version` and a shell that checks for a terminal. Then `cloudHost(…).start` started phase
5 for real: `started` with its session id after 6.1 s, and the first push 22 s after the call.

**What went wrong was on this side.** A tick was lost once, because the lane was pushed by hand while the tick's own push was on its way. Waiting until
`record status` says that everything is sent avoids it.

**Not measured:** what a phase costs from the weekly limit. The cache in `~/.claude.json` was from the week before.
