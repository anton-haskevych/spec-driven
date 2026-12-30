---
date: 2026-12-30
phase: 7a
chunk: shown-boards (7a.3)
---

# Recon: what `list`, `board ready` and `crew overseer` still cost in CRM

*Source of record. Paths relative to `skills/spec/tools/`. CRM main checkout, 87,240 tracked files, 72 folders, load 15 to 38. "Copy" is this branch on a frozen copy of the hub, "real" is 2.134.0 on the real hub, read-only.*

## Measured

| What | Wall | Processor time |
|---|---|---|
| `list`, copy, 15 runs in turns | 1057 ms | 1986 ms |
| the same without any `git status` (9 runs) | 1039 against 1141 ms | 1422 against 2181 ms |
| `board ready --for me --json`, copy | 1.15 to 1.59 s | 2.1 s |
| `crew overseer`, copy | 0.77 to 0.99 s | 1.2 s |
| `list`, real, 8 runs over 4 minutes | 1.16, 1.17, 1.28, 1.30, 1.93, 2.20, 2.84, 3.89 s | 2.4 to 6.9 s |

**The own folder's status is not what makes people wait.** It runs beside the command's own work and adds about 0.1 s. It is a third of the processor time.

What makes a run slow on the real hub:
- Another folder is read too, because a session stopped there or committed (2 of 8 runs): about 0.8 s more, and 2.0 to 2.6 s of processor time.
- The own folder is no longer in the kernel's memory (1 of 8 runs: 2.3 s).

Own work, switched off one by one (15 runs in turns, output identical):
- `pathUsage` counts the paths of all open specs again for every ready row: 934 instead of 1057 ms. **Real.**
- Asking Codex earlier: 1035. `Intl.DurationFormat` away: 1039. Both within the noise, dropped. A profile had put 65 ms on the second.

## One thread or all, for the own folder

| Other folders read in between | One thread | All threads |
|---|---|---|
| none | 0.33 s, 0.34 s of processor time | 0.19 s, 0.70 s |
| 2 | 0.80 s, 0.78 s | 0.46 s, 2.1 s |
| 4 | 1.0 s, 0.95 s | 0.56 s, 2.2 s |
| 8 | 3.1 s, 1.2 s | 0.63 s, 2.9 s |

A crew reads eight folders a minute, so the last row is common. One thread would halve the processor time and break "under a second".

## Can the own folder be remembered?

- An edit leaves no trace that is cheaper to find than the status itself. Only the files under `docs/specs` cost 0.26 s against 0.19 s for everything.
- Git's file monitor would know, but CRM has switched it off (`core.fsmonitor=false`), and it keeps a process per folder.
- So no. Its own edits have to count, and that is one status.

## Seam

- `rank.ts` `markSafe` → `inFlightOverlaps` per row → `pathUsage(open)` (`graph/overlap.ts:25`). `crew/pick.ts:108` does the same per candidate.
- `commands/display-board.ts` → `loadRuntimeBoardInputs` (`onlyShows` is true unless it reads origin) → `lookAtFolders` → `lookTogether` (`workspaces/shared-look.ts`) → `changedSince` picks the folders it reads at once.
- `scanRemembered.lookedAt` already answers with what was known before when a folder changed and this look doesn't read it.
- `readWaitingFolders` leaves out a folder whose commit is new (`toCheck` gives it no `files`). If a shown board stopped reading those, nobody would until a crew ticks. It has to read them, first of all, with their merge base.
- `onlyShows` is also set by `preview-crew.ts`, `observe-plans.ts` and `saved-work.ts`.

## Proposal

1. Overlaps of one set of specs count its paths once.
2. A board that is only shown reads its own folder and folders nobody ever read. The rest comes from memory, and the process behind it reads folders with a new commit first.
3. The own folder keeps its status with all threads.

First test: `tests/simulator/one-search.test.ts`, "a board that is only shown reads no folder that changed, and the look behind it does": commit in `/w/3`, show, no status. Look behind, `/w/3` is read first and its facts name the new commit. Today the show reads `/w/3`.
