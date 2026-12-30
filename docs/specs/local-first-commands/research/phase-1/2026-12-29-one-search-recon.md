---
date: 2026-12-29
phase: 1
chunk: one-search (tasks 1.1 to 1.7)
---

# Recon: one search for all crews

*Source of record. Paths relative to `skills/spec/tools/`. Two explorers and probes on real clones with a copy of the hub.*

## Seam
- **Looks.** `commands/crew/observe-board.ts:19` → `loadBoardInputs` (`board/load.ts:153`) → `lookAtFolders` (`board/folder-look.ts:66`) → `scanListedWorkspaces` (`workspaces/scan.ts:56`). `names` set, also `[]`, reads every folder and stores nothing. Others: `observePlans` (`plan show`, `plan revise` preview, readiness after apply, `ready --order`), `previewCrew`, `savedWork`, `displayBoard`, the page, `--local`.
- **Starts.** Only `secondLook` (`commands/crew/second-look.ts:26`) passes `after`. It is the last check for crew tick starts (here and cloud), `crew launch execute` and `crew message --resume`. `claims/world.ts:129` is the check for a claim on a plan in files and refuses on any incomplete folder. `trees place` reads plans in files in every folder itself.
- **Writes after a first look only:** release steps, crew finished, "plan read" note, `decline`. None reads `incomplete` or folders today.
- **`incomplete`** reaches only `workspaceProblem` (`crew/workspace-overlap.ts:18`), where a missing list means all is fine. The remembered path computes it and drops it (`folder-look.ts:84`).
- **`folders` table** (`hub/schema.ts:118`), written by `rememberFolders` (`hub/change.ts:170`), which refuses the whole write when a later look began.

## What contradicts the phase text
- **`gitAncestry` is no loop today.** The board of CRM asks it 0 times and the main documents ask once. The "70 one-by-one ancestry checks" of wave 0 are `mergeBaseOf`, once per folder when main moved. So 1.6 is about folders.
- **CRM: 71 folders, 47 of them have no commit beside main.** Only looks with `names` read those.
- **`--local` in CRM fails after 16 s** because one status took over 10 s. With remembered facts the same board takes 3 to 4 s, most of it 29 merge bases (4 to 6 s of process time) and 3 statuses.
- `--local` uses the clone's own `origin/main`, which can be older than the hub's. Main then goes backwards between two looks.
- With `now - at >= 60 s` each look reads two more waiting folders, so six crews read six times as many. A lease per folder alone does not fix that.

## Reuse
`takeLease`/`giveBack`/`processGone` (`hub/lease.ts`, `core/pid-file.ts`), `turnsNow`/`changedSince` (pure, `folder-rules.ts`), `specRoots` (`core/spec-folders.ts`), rows ordered by `checked_at`.

## Testing estimate
- First test: `tests/simulator/one-search.test.ts`. One observer per crew over the real board loader, a real hub file and a fake Git that counts. Behaviour: six crews make no more folder reads than one, and 300 folders make a settled look ask as often as 3. Today it fails: each crew look asks one status per folder. Command: `bun test ./skills/spec/tools/tests/simulator/one-search.test.ts`.
- No non-Git test runs the real `loadBoardInputs`. New small world from `gitStub` + `withCommits` (`tests/committed-tree.ts`) + `hubFolder`, seeded `synced`, `documents`, `main_documents`, `claims`. `deps.now` within 15 s of `tried_at` skips the sync round.
- Extend `board-folder-look.test.ts` (unknown folder, overlap, main moved), `folder-rules.test.ts`, `workspace-scope.test.ts` (start check). Real Git only for what `rev-list` and pathspecs answer: `workspaces-scan.git.test.ts` and `trees-prune.git.test.ts`.
- `scan.ts` (161 lines) and `folder-look.ts` (145) stay under 250 only if the history question gets a file of its own.
