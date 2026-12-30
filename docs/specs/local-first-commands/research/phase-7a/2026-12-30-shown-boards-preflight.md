# Preflight: shown boards (7a.3, 2026-12-30)

## Findings that change the plan

- **The task's premise is only half true.** "Mostly git status of its own folder" holds for processor time (a third) and not for waiting (0.1 s of 1.1 s). See the recon. The own folder keeps its read.
- **Leaving changed folders out of the look alone would lose them.** `readWaitingFolders` skips a folder whose commit is new (`workspaces/shared-look.ts`, `filter(({ files }) => files)`), because the old facts would be saved with new files. The process behind has to read it whole, with its merge base.
- **Its first turn matters.** With 72 folders a turn comes about every nine minutes. A folder with a new commit goes first. One where a session stopped keeps its place, because the process behind doesn't know who is at work.

## Canon against the change

- House idiom: who reads is decided in `lookTogether` by pure rules in `folder-rules.ts`. The new rule goes there and gets no clock and no Git.
- `onlyShows` already means "nobody acts on this" (`board/load.ts:49`). A second word for the same thing would be one too many. It has to reach `lookAtFolders`, because `readNow` says which folders are read whatever is remembered, and that is another question.
- `scanRemembered` with `read` set to one folder already does the whole read. A second way to put facts together would be a copy.
- Overlaps: `inFlightOverlaps(nodes, name, inFlight)` has seven callers that ask once and two that ask in a loop (`board/rank.ts:49`, `crew/pick.ts:108`). The two get a function that keeps what all questions share. A hidden memory by map identity would be wrong as soon as somebody changes the map.
- Guards: `one-search.test.ts` counts statuses and runs the real loader, so it sees both halves. No blindness found.

## Amended plan

1. `graph/overlap.ts`: `overlapsIn(nodes)` counts the paths once and answers per spec. `inFlightOverlaps` asks it once. `markSafe` and `pick` keep one for their loop.
2. `lookTogether` gets whether somebody only shows it. Then it reads, beside the own folder, only folders that nobody ever read. Crews and checks before a start stay as they are.
3. `readWaitingFolders` takes folders with a new commit first, whole, then those that waited longest. Eight together as before.
4. Test in `one-search.test.ts` as the recon says, and one where the crew's own look still reads the changed folder at once.
5. Measure `list`, `board ready` and `crew overseer` in turns on a copy, and with sessions that commit.

## Defaults applied

- What another folder committed or edited can be missing on a shown board until the process behind read it: one to two minutes for a commit, its turn for an edit without one. The footer already says how old the oldest read is.

## Forks for you

None. Showing answers that are minutes old was allowed for this task, and starts still read every folder.
