---
created: 2026-12-21T23:25:41-08:00
wave: 0
lens: inherited
from: session of 2026-12-21 on slow Git tests
---

# Wave 0 — Where the time goes when the board loads

*Immutable research for [Fast Spec Operations](../product-brief.md). Measured before the brief was rewritten. Paths start at `skills/spec/tools/`. The Mac was busy (load 14 to over 100), so treat every time as rough.*

## Measured

One run or two per command, plugin 2.97.23, December 21.

| Command | Plugin repo | CRM |
| --- | --- | --- |
| `list` | 2.9–4.0 s, 103 Git processes | 14.5–16 s, 93–105 Git processes |
| `ready` | 0.09 s | 0.10 s |
| `status <spec>` | 0.16 s | 0.14 s |

`ready` and `status` were run without a valid spec name in CRM and exited early in at least some cases (0 or 4 Git calls). Do not use them as proof that `ready` is fast. In transcripts `ready` had a median of 6.5 s.

One 14.9 s CRM `list`, by overlapping activity: remote 4.2 s, worktree status checks 6.6 s (26 of them, up to 1.9 s each, over 30 worktrees), other Git calls 5.9 s, any Git at all 12.0 s. Removing the remote alone is not enough.

## How often agents wait

From Claude transcripts of the last 7 days: 97 sessions, 833 calls holding a single recognizable command. The time covers the whole shell call, so it includes anything else in it. Codex sessions are not counted.

| Command | Runs | Median | 90th percentile | Total |
| --- | ---: | ---: | ---: | ---: |
| `crew tick` | 128 | 15.8 s | 40.4 s | 46.9 min |
| `phase …` | 67 | 12.8 s | 56.8 s | 25.9 min |
| `crew launch` | 34 | 16.8 s | 59.5 s | 19.2 min |
| `plan show` | 31 | 19.6 s | 48.1 s | 13.9 min |
| `publish-docs` | 24 | 9.0 s | 19.9 s | 8.7 min |
| `merge-back` | 32 | 8.6 s | 27.9 s | 8.4 min |
| `push` | 39 | 7.6 s | 33.1 s | 8.4 min |
| `claim list` | 33 | 2.4 s | 16.8 s | 5.1 min |
| `launch execute` | 25 | 8.3 s | 32.1 s | 5.0 min |
| `board` | 16 | 9.4 s | 19.0 s | 4.6 min |
| `claim take` | 23 | 10.5 s | 19.6 s | 4.5 min |
| `ready` | 13 | 6.5 s | 23.9 s | 4.0 min |
| `trees place` | 17 | 8.5 s | 30.3 s | 3.8 min |

`list` was not among the top 32.

## The shared step

By import graph, `board/load.ts` and `board/inputs.ts` are reachable from 14 top-level command files: board, claim, crew, display-board, launch, list, managed-status, observe, observe-spec, page, plan, ready, resolve-docs and trees. `workspaces/scan.ts` is reachable from 18. Reachable does not prove that a given run calls it. That needs tracing.

Commands that send work (`phase`, `publish-docs`, `push`, `merge-back`, `claim take`) do not reach the board load, apart from `claim`. Their wait is the remote.

## Already shipped

2.97.24 starts Xcode's git directly and reads the shared Git folder from disk. Repeated runs of `list` showed no clear gain.

## Decided by Anton

- SQLite on the machine is the direction ("Seems really promising"), with sync through Git. Any server is out: the plugin must be "a plug-and-play tool for any repository", private company servers included.
- No prototypes and no big rewrite: "I want to be shipping incremental improvements".
- He expects local answers in milliseconds, with "automatic sync every now and then".

## Suggested, not confirmed

- Use the copy for reading first. It can be deleted and rebuilt, so it is a safe first use of SQLite.
- Keep it in the Git common directory, shared by every worktree of a clone.
- Refresh on change, with a timer as backup. macOS can drop file events, seen in tests this day.

## Left open

- Which callers of the board load need live data, and for which fields.
- What tells us that a worktree, claim, session or remote ref changed, and what each check costs.
- Who refreshes: each command, the existing on-demand coordinator (`crew/coordinator-process.ts`), or both.
- How two plugin versions share one copy.
- What existing caches (`spec-board/base`, the record mirror, `crew-rows-*`) already save, and whether they fold into this.
- What `crew tick`, `crew launch` and `plan show` spend outside the board load.
