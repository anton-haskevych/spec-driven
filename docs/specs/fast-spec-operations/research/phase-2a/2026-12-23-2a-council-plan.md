# Phase 2a: persona council on the plan (2026-12-23)

Scope: moving a Git folder others may be using, plus a read that must state the truth about someone else's work. Council: Junio Hamano (what Git really does), Robert Martin with Torvalds' impatience (layers, smells, clean code, whole-design coherence), a flight-software engineer (failure modes, several workers at once, tests), the person who continues the work (words, mode files, maintainability of the flow). Inputs: the recon and preflight beside this file. Opinions only. The Git points marked ✔ were reproduced by the reviewer.

## Verdicts

| Question | Hamano | Martin | Flight | Person |
|---|---|---|---|---|
| Folder half | sound, add rechecks | right | right, wrong order | fits |
| Documents from the branch | keep, guard it | cut | cut | mark what is older |
| Who stopped | fits | too many sources | fits | wrong words by age alone |

## Adopted

| Change | Why |
|---|---|
| Fetch first, then read sessions, claims, branch and edits again, then move at once | A fetch takes up to 10 s (Hamano, Martin, Flight) |
| Never move a folder a worker's reservation names | A launched worker is invisible until its session or claim appears, and its commit is already saved (Flight) |
| Not moved either when sessions can't be read, or the folder is on no branch | `treeHolder` counts unreadable as free, and `found.branch ?? name.branch` hides a rebase (Hamano, Martin, Flight) |
| Every folder that stays behind says why, "you are working here" included | Silence is the bug (all) |
| `fastForward` adds `--no-squash --no-overwrite-ignore` and compares HEAD afterwards | ✔ exit 0 without a move, ✔ ignored files overwritten (Hamano) |
| Reuse `pinBranch`, which says `absent` and accepts a parallel pin of the same commit. No `core/origin-branch.ts` | ✔ a plain fetch leaves no tracking ref in a narrow clone, ✔ the second of two pins fails (Hamano, Martin, Flight) |
| One count of ahead and behind, an error is an error | ✔ `merge-base` 128 read as "diverged" (Hamano, Martin) |
| A folder made again says when it lacks published commits, for people too. `branch -f` is checked | `acquire.ts:47`, `:77` (Martin) |
| Documents: a file with unsaved edits or changed on both sides stays from this folder and is named. A failed merge or a branch gone from origin reads this folder | ✔ markers, ✔ deleted notes come back, hidden edits (Hamano, Flight) |
| The pack marks `design.md` and the like as older here | They are opened by path (Person) |
| No remote reads for assigned workers. Network reads release the writer lease | `context` holds it (Flight) |
| Claims that could not be read never blank the pack, one line says so | `context.ts:133` (Flight) |
| `remoteHeldClaims` itself says "not checked", no split | `held.ts:34` (Martin) |
| Words go by the claim first, then by age | Released ten minutes ago is stopped, held and quiet for two hours may not be (Person) |
| Person and time from that phase's own tick and note commits | A branch holds several phases, sessions name none (Martin, Person) |
| The mode files print the lines word for word and say what to do with each | `resume.md` A.2 to A.4 would drop them (Person) |

## Not adopted, and why

- **Cut the branch's documents** (Martin, Flight): task 2a.1 asks for exactly this, and before placement the pack comes from another folder. The guards above answer the reasons given.
- **Leave unsaved counts to the `Session:` line** (Martin): that line shows none, and what stayed on the other machine is what a person needs. Taken only from the session that did the last work.
- **Hide the `Session:` line of the same person** (Person): it also carries reviews and plan versions. Small gain, more rules.
- **Show unread claims on the board too** (Martin): outside this phase. The function returns it, so the board can.
