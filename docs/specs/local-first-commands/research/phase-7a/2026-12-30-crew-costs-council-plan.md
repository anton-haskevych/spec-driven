# Phase 7a: persona council on the plan (2026-12-30)

Scope: remembered facts about processes and folders, in loops and commands that many crews run at once. Council: Brendan Gregg (where processor time goes, coherence of the whole use case, clean architecture), Martin Kleppmann (old answers, recovery, maintainability, layers), Michael Feathers (tests, seams, smells, clean code).
Inputs: the recon and preflight notes beside this file. Opinions only.

## Verdicts

| Question | Gregg | Kleppmann | Feathers |
|---|---|---|---|
| Remember a session as running in `checkSessionProcesses` | yes, prove it with two separate calls | yes, by pid and recorded start | yes, clock passed in |
| Ticks leave waiting folders to the look behind | yes, but it moves work | yes, with a turn per clone | yes, inject and count it |
| One thread for every status | time a cold one first | the same | yes |
| One `rev-list` | only for `list`, last | count only | in `history.ts` |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| **One thread stays only in the look behind** (item 3 dropped). `quiet` stays | Gregg, Kleppmann. Measured then: a folder nobody read lately takes 2.0 to 3.2 s with one thread and 0.5 s with all. One costs 1.0 s of processor time, all cost 2.3 s. The kernel remembers 263,000 files and a CRM folder has 84,000, so eight folders push each other out every time |
| A look that starts only for folders takes a turn per clone, not per project (`look-soon.ts`) | Kleppmann: `look-main.ts` reads one clone. Another one's unreadable folder would hold its phase as long as the first keeps winning |
| `sync/` starts the look. `boardObserver` only asks for it, also when the board can't be put together | All three |
| The process test makes two separate calls with one runner. Cases: other recorded start with the same pid, pid gone, a minute later, a new session beside a known one while `ps` fails | Feathers, Kleppmann, Gregg. A memory by pid alone would pass otherwise |
| The clock is passed in like the probe | Feathers |
| Counting for many heads lives in `workspaces/history.ts`. A failed question leaves every count unknown | Feathers |
| The simulator test injects `startLook`, runs `readWaitingFolders` there and counts it. Eight crews with ended workers too. The old code has to exceed the limit | All three |
| Item 6 has an end: `crew wait` and the coordinator under 1 s of processor time a minute per crew, then stop | Kleppmann |
| Say it in the report: starts still read every folder, and claims wait for GitHub until phase 7aa | Feathers |
| Say it in the ledger: edits of a session that came and went between two looks show when the folder's turn comes, about nine minutes with 72 folders. Starts read everything | Kleppmann |

## Not adopted, and why

- **Two memories because of two runners** (Feathers) is accepted as it is: two `ps` instead of thirteen.
- **One snapshot of all Claude files per coordinator round** (Gregg): only if the profile after item 1 still names it.
- **Reading only spec folders with `git status`** (own idea): 0.55 s instead of 1.0 s, and nothing in the main folder. It needs a second kind of remembered fact that older versions misread.

## Forks for you

None.
