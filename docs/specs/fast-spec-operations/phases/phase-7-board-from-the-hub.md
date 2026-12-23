# Phase 7 — The board reads from the hub

**Goal:** The board, the ready list, plan views and crew decisions read the hub instead of rebuilding the picture.

**Outcome:** `crew tick`, `crew launch`, `plan show`, `ready` and `list` answer in about a second instead of 14 to 19 in CRM. Low risk: wrong data can be rebuilt.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `board/load.ts`, `board/inputs.ts`, `mainline/*`, `record/read.ts`, `record/mirror.ts`
- `workspaces/scan.ts`, `board/local-work.ts`
- `commands/{ready,plan,list,board,launch,claim,trees}.ts`

## Implementation guidance

Trace one CRM `crew tick` first and write down where its time goes. In one `list`, worktree status took 6.6 of 15 seconds and the remote 4.2, overlapping.

Keep per-folder facts (branch, commits ahead, edited files) in the hub. Refresh a folder when its session works, when its branch moves, or when someone looks at it and the fact is older than a minute. Never check all 30 folders for one question.

Spec documents of main are read once per main tip and kept. Claiming and launching still check the live state of the one thing they change.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- The board's own GitHub read (`syncPrDocs`) goes away here. PR state comes from the round (`technical.md` §3).
- `--json` of `board` is a contract for agents. Keep its shape.
- Name the tables for folder facts and for main's spec documents here. Both can be computed again, so losing them costs nothing.
- `record/overlay.ts` becomes `visibleDocuments(confirmed, unsent, planners)`, and a change whose push got no answer still shows. In this phase the unsent part is still read from `outbox/`, in phase 8 from the hub. One queue at any time, and a queued tick never looks undone.
- From phase 6: `main_folders` says what keeps a main folder behind. Nothing shows it to a person yet, so the board has to (text in `sync/rules.ts`). `branches` and `pulls` are filled too, `pulls` without merge data.
- A command brings the hub up to date with `current()` of `sync/keep-current.ts`. When ticks read the hub, `sampled` in the run file and the check in `crew/wait-shared.ts` can go.
- Measured in CRM on December 23: one `list` took 9.1 s. Remote 4.2 s one after the other, `status` and `diff` in 21 folders 2.4 s, a second `status` 1.4 s, main's documents 1.2 s, the record from Git 0.7 s against 4 ms from the hub. The design, the build order and the tests are in `research/phase-7/`, the council note wins over the preflight.
- Commands do ask for a round but never move the main folder. Only waiting sessions do.
- **Measure 7.6 on a copy of CRM, never in its real folder.** This branch's tools move the old crew files of whatever clone they run in, also `ready`, and `SPEC_HUB` redirects only the hub. The copy is a throwaway clone with its worktrees and `spec-board` (`cp -c`), `HOME` and `SPEC_HUB` in throwaway folders, `origin` a local bare repository.
