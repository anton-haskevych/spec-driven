---
needs: []
needs-merged: [7]
pr: K
why: {"7":"It moves the same callers behind the ports"}
work: code
code: true
---

# Phase 7a — Crew commands cost little, also with eight overseers

**Goal:** The commands crews run all day use little processor time, so eight overseers at once don't slow each other down.

**Outcome:** Crews start and continue work sooner on a busy Mac. Low risk: what the commands answer stays the same.

**Files to touch:** the measurements decide. Likely
- `skills/spec/tools/commands/{list,ready}.ts`
- `skills/spec/tools/commands/crew/`
- `skills/spec/tools/board/`
- `skills/spec/tools/workspaces/`

## Implementation guidance

Anton, 2026-12-29: "When those claims take a while and then they block resources on my computer and the work stalls, that's an issue. I would love my crew commands and operations to be faster because it would speed up the whole process of me and Taras just doing whatever development we are up to." The case he named: eight overseers at once, about six local and two in the cloud.

Measured on 2026-12-29 with 2.133.0 in the real CRM checkout (72 folders, 64 edited files, 10 cores, load 16 to 36):

| Command | Alone | Eight at once, each | Processor time each |
|---|---|---|---|
| `git ls-remote` (one trip to GitHub) | 1.0 s | 1.7 s | 0.2 s |
| `list` | 2.1 to 4.1 s | 11.2 s | 3.8 to 4.9 s |
| `board ready --for me --json` | 4.8 s | 7.9 s | 3.4 to 4.0 s |
| `plan show`, one spec | 0.7 to 0.8 s | not measured | 1.0 to 1.5 s |

- Processor time is the limit here, not GitHub. For `list` most of it is system time (3.3 s of 4.6 s), which points at Git processes reading folders. That is a guess, profile it.
- Phase 6a measured `list` at 0.92 s on a copy of the hub. The real checkout doesn't reach that. Find out what differs before you trust a copy again.
- From session logs of two days, all versions and loads mixed: `crew tick` median 9.5 s (p90 51 s, 44 runs), `claim take` 9.7 s (p90 20 s, 31), `crew launch` 14.5 s (5), `crew start` 11 s (7). Only a few runs are from newer versions, so measure again first.

Measure read-only commands in the real checkout. Commands that write run on a copy with a hub of its own. Compare medians of alternating runs, and give processor time next to wall time, because the Mac is rarely idle.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
