---
date: 2026-12-29
phase: 1
chunk: one-search (tasks 1.1 to 1.7)
---

# Preflight: one search for all crews

*Immutable. Paths relative to `skills/spec/tools/`. Inputs: the phase entry, the recon note beside this file, `principles.md`, `AGENTS.md`.*

## Findings that change the plan
1. **1.6 aims at the wrong loop.** `gitAncestry` (`plan/git-ancestry.ts:4`) runs 0 to 1 times per board on two real clones. The loop is `mergeBaseOf` (`workspaces/folders.ts:43`), once per folder whenever main moved.
2. **A lease per folder is not enough for "six crews cost what one costs".** `turnsNow` (`workspaces/folder-rules.ts:31`) gives every look two waiting folders. Six crews one after another read six times as many. The turns themselves need one turn per clone and period.
3. **The own folder is read by every look** (`folder-rules.ts:29`). It is meant for a person who just edited. A crew's look edits nothing, so six crews would read the main folder six times.
4. **`incomplete` is dropped by the remembered path** (`board/folder-look.ts:84`) and a missing list means all is fine (`crew/workspace-overlap.ts:18`). Moving crews there without it would hide every unread folder.
5. **Folders without a commit of their own** (47 of 71 in CRM) are read only by looks with `names`. On the remembered path they would vanish from crew looks.
6. **Dropping the lease check from the rows opens a hole.** The row guard lets a different `head` through whatever its time (`hub/change.ts`, `head <> excluded.head OR …`), so an older look could put an old commit back. The row needs "not read since this look began".
7. **`--local` can use an older main than the hub**, so main also goes backwards. The single history question has to be right in both directions.
8. **`git rev-list <heads> --not main` with `--ignore-missing` would call a missing commit merged.** In `trees prune` that deletes a folder. Missing heads are filtered with `cat-file --batch-check` and count as not on main.
9. **A folder nobody read yet, while another look reads it**, has no facts at all. Calling it unknown can hold a start until something else changes, because a quiet crew doesn't tick again (`crew/coordinate-crews.ts:57`).

## Canon against this unit
- **SRP by actor (bites).** `names` answers "which specs" and "how fresh". Two callers change them for different reasons: scope belongs to the document load, freshness to whoever starts work.
- **Policy vs detail (bites).** Whose turn it is stays pure in `folder-rules.ts`. Leases and rows stay in `folder-store.ts`. History questions go to a file of their own.
- **House idiom.** Turns are leases with `processHolder` and `processGone` (`workspaces/main-folder-turn.ts`). A period without giving back is `sync/look-soon.ts`. Both are reused.
- **DDD: skipped**, no domain model here.

## Guard blindness
`workspace-scope.test.ts:41` replaces `observeBoard`, so it can't see what a crew's look costs. The simulator runs in every `verify`, so the counting test goes there. `gotcha`: one observer joins its own looks, so the test needs one per crew.

## The amended plan
1. **`BoardRequest.reads`** (`board/load.ts`): absent = a person looks (own folder at once), `"turns"` = a crew looks (nothing at once), `"start"` = the check before work starts. `names` only says which specs. `boardObserver` passes `"start"` when it gets `after`, otherwise `"turns"`. Everything but `"start"` uses remembered facts, `--local` too.
2. **`lookAtFolders`** returns `incomplete` always, filters specs to the named ones, and with `names` also covers folders without commits of their own.
3. **Who reads** (`folder-rules.ts`): `changedSince` with unknown activity takes only folders nobody read at their commit. A folder that could not be read is tried again after `LOOK_AGAIN_MS`. Waiting folders: two per clone in 15 s, whoever looks.
4. **Turns in the hub** (`folder-store.ts`, one new `bookkeeping.takeLeases` for many names in one transaction): a look takes the folders it would read, reads the rows again, and drops what somebody read meanwhile. It gives the turns back after writing. A dead process loses its turns.
5. **Somebody else is reading it:** use what is remembered, also from an older commit. With nothing remembered, wait for that reader at most as long as a look may take, then unknown.
6. **`folders.unread_at`, `unread_why`** (SCHEMA 29, no new WRITER): failed after the last good read = unknown. Facts from before stay and are still used, and the folder is in `incomplete`. A look that runs out of time before it tried a folder stores nothing for it.
7. **`rememberFolders`** writes rows whatever look began later, each guarded by time. The lease only guards the removal.
8. **History** (`workspaces/history.ts`): `movedBases` answers with one `git rev-list --parents <heads> <new main> --not <old main>` which remembered merge bases can have changed, plus one question when main went back. Only those are asked again. `headsOnMain` answers for `trees prune` with `cat-file --batch-check` and one `rev-list`.
9. **Start check:** one status per folder with plain paths `<root>/<spec>`, roots from every listed folder and from where main has the spec. The diff between two commits keeps its glob, because it only walks what differs. A folder it could not read is remembered as unread.
10. **`gitAncestry` stays.** Nothing is saved there.

First test: `tests/simulator/one-search.test.ts`, one crew against six over the real board loader. Red today because every crew look asks one status per folder.

## Defaults applied
- Period of the turns 15 s, the same as the refresh of the board.
- Wait for a first reader instead of holding a start.
- `reads` as the name, three cases.
- A folder unknown after a failure is tried once a minute.

## Forks for you
None.
