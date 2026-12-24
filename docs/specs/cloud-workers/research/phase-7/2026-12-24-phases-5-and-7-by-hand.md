---
date: 2026-12-24
phase: 7
slug: phases-5-and-7-by-hand
---

# Phases 5 and 7 were built in the cloud, started by hand

*Source of record, do not edit. December 24, 00:20 to 01:55, with the start code of the plugin and a brief in the form of `crew/cloud-brief.ts`.*

| | Phase 5 | Phase 7 |
|---|---|---|
| Start to done | 49 min | 25 min |
| Size | 93 files, +2,113 | 53 files, +869 |
| Questions asked, messages sent | none | none |
| On the Mac afterwards | `bun run verify` and 21 real Git tests green | the same with 7 real Git tests, also those that fail on a cloud machine |

**Why phase 7 was not sent with the command.** `crew launch --cloud` stops every session on the computer that runs an older plugin, in all projects,
until it restarts. Several crews of another project were at work. A start by hand puts no row into the hub, so it stops nobody. The hub's
`min_writer` was 2 before and after.

**The branch that the plain fetch didn't bring.** The worker of phase 7 reported it and didn't know why. The cause was on this side: the first push of its
branch failed, and the branch came to origin some seconds after the session had started. The brief fetches the branch by name now, which does no harm.
The command makes the branch before it starts the session.

**Not measured:** what a phase costs from the weekly limit.
