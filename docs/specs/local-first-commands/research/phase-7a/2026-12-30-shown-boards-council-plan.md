# Phase 7a: council on shown boards (2026-12-30)

Scope: which folders a command that only shows something reads itself, and what the process behind it does. Risk: old answers, and two processes that write the same rows. Council: Martin Kleppmann (old answers, recovery, coherence of the whole use case, layers, maintainability), Brendan Gregg (where time goes, moved work, clean architecture), Michael Feathers (tests, seams, smells, clean code). They read the source before the plan. Opinions only.

## Verdicts

| Question | Kleppmann | Gregg | Feathers |
|---|---|---|---|
| Show from memory, read behind | yes | yes | yes |
| Plan item 2 as written | **breaks a rule:** a commit in the own folder disappears | the same | the same |
| `onlyShows` as the switch | acceptable, never for the own folder | no, a `readNow` value | acceptable, not as another boolean |
| Plan item 3 (`scanRemembered` behind) | overwrites newer facts, needs the right main | marks idle folders busy, starves others | the same, and eight at once share 15 s |
| `overlapsIn(nodes)` | yes | yes | yes |

## Adopted

| What changes in the plan | Why |
|---|---|
| **The own folder is read whole whenever its commit is new**, whoever has its turn | All three. The proposed test would have stayed green |
| **Item 3 is replaced.** The process behind first takes the look that every crew takes (`loadBoardInputs`, `readNow: "nothing"`), then reads those that waited longest | It answers four objections at once: it knows who is at work, so no idle folder is marked busy. It takes turns and saves nothing over newer facts. It uses a main this clone has. No folder goes before others in the turns, so nobody starves. It also finds folders where a session stopped, which item 3 could not |
| No new switch. `readNow: "own"` leaves what changed elsewhere to the process behind, unless it saves nothing (`--local`, what is published) and so has nobody behind it | Gregg, Feathers. Previews use `"nothing"` and stay as they are |
| `readWaitingFolders` looks again after it got a turn, and skips a folder somebody read since | Kleppmann. That was possible before too |
| Tests: a commit in the own folder while somebody else has its turn. A changed folder shows old facts, then new ones, and a crew after that asks for no status | All three |
| Measure eight at once, and count the work behind by itself | Gregg |
| `startJudge` in `crew/pick.ts` keeps one `overlapsIn` | Feathers |

## Not adopted, and why

- **Smaller batches behind, so the own folder stays in memory** (Gregg): with two folders in between, the own status still costs 0.46 s and 2.1 s of processor time instead of 0.63 s and 2.9 s, and a turn would come every 36 minutes instead of nine.
- **Renaming `readNow: "nothing"`** (Feathers): right, it reads what changed. It would touch ten callers and says nothing new to a user.
- **`waitsForFolder` as a third loop** (Feathers): only runs for folders that couldn't be read.

## Forks for you

None.
