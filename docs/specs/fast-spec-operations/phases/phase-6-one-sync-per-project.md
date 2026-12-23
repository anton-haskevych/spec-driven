# Phase 6 — One sync per project

**Goal:** One loop keeps the hub, the local main folder and the remote in step for each project.

**Outcome:** your main folder stays current by itself, and Taras's changes show up within seconds while anyone works. Low to medium risk: it never touches a branch someone works on.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `sync/keep-current.ts`, `sync/round.ts`, `sync/fetch.ts`, `sync/tips.ts`, `sync/main-folder.ts`, `sync/rules.ts` (new, `send.ts` comes in phase 8)
- `core/land-on-ref.ts`, `record/ref.ts`, `claims/origin-claims.ts`, `publish/sync-main.ts`
- `page/refresh.ts`, `crew/wait-board.ts`, `commands/crew/monitor-batch.ts`

## Implementation guidance

Follow `technical.md` §3. The board page's 5-second refresh and the coordinator's shared remote read are today's closest pieces. Take the good parts and delete both loops.

Start with fetch and apply, which are read-only toward the remote. Then the main folder. Sending comes in phase 8. Until then a command that writes the record itself also puts the confirmed result into the hub, so its own change shows at once. The same goes for taking, releasing and settling a claim, with its event. The claim files stay the authority until phase 8.

Events come from the record's own commits, one per change, not from comparing documents. That is how the text knows who did it.

The three guards in `technical.md` §3 belong to this phase. Test each with a round that slept: its lease expired, its record tip is old, and a claim was taken here after it fetched.

The main folder uses `syncMain` with the tip already fetched, extended by two cases. It moves only when no changed file has a local edit, or the edit equals main's version. On December 21 one identical file held CRM 451 commits behind. After a squash merge local main can hold commits that are already inside main: reset it only when the content matches (`workaround-squash-merge-leaves-local-main-diverged`).

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Today a merge or approval on github.com is noticed by the board load (`board/pr-record.ts`) and by the held-PR check in `crew wait` (`crew/wait-pr.ts`). Delete those reads only once the round's PR step wakes a crew waiting on a held PR.
- After a timed-out fetch, don't start a second network call in the same round.
- `publish-docs` pushes have no time limit today. Give every network call one.
- A person's changes carry their name into the event, so the text can say who.
- As built: the page's 60 s board load is the shared board load and keeps its own reads until phase 7. `pr wait` keeps its CI read, because no round asks about CI.
- For phase 7: `main_folders` says what keeps a main folder behind. Nothing shows it to a person yet, so the board has to. `branches` and `pulls` are filled too.
- `hub/schema.ts` is at 2. Phase 5 adds its tables with 3.
