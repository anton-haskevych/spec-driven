# Phase 7: persona council on the speed cuts (2026-12-23)

Scope: how old a kept fact may get before somebody decides wrongly by it, and what Git costs. Council: Linus Torvalds (Git cost, smells), Martin Kleppmann (staleness, coherence, layers), Kent Beck as an overnight crew operator (tests, clean code, what a person sees). Inputs: `2026-12-23-cuts-recon.md` and `2026-12-23-cuts-preflight.md`. Opinions only. Paths start at `skills/spec/tools/`.

## Verdicts

| Question | Torvalds | Kleppmann | Beck |
|---|---|---|---|
| Whole design | right direction, not a second yet | sound, three rules to correct | build with four corrections |
| Folders per look beside the own one | one | three, oldest first | two |
| Placement from the hub's board | no board, no scan | no board | fits, but skip remote claims |
| `plan revise` | hub is fine if sorted | all from origin | preview hub, apply origin |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| **A folder's edit count replaces the document's only when it was read after the document was written** (`board/folder-look.ts:94`). The count of unpushed commits is always live | All three. Otherwise "5 edited files" turns into nothing |
| **A folder where work stopped since the last read is read at once.** One read per change. A document written since counts as work that stopped, unless its session is busy | Kleppmann 4. A tick in a file plan by an agent that then goes idle must show |
| **Everything else older than a minute takes turns, longest waiting first**, folders at work included. No classes. Two per look, measured with one and two | Kleppmann 5 for the order, Beck 3 and Torvalds 1 for the number |
| Unread at its commit: always read. Nobody can say who is at work: all are read, as today | Preflight 3 |
| **Placement loads main and the board from the hub, never the folders.** For a plan on the board `joinedActivity` says which folder. For a plan in files that one spec is read from disk in every folder, without Git (`trees/place-system.ts:86`) | Torvalds 2, Kleppmann 1 and 2. A remembered fact could miss a tick there, and then a second folder is made for the same phase. It also has no new refusal by a claim nobody can read |
| **`plan show` reads claims from the hub, all of `plan revise` from origin.** `from` is a required argument. Without a hub `plan show` asks origin | Kleppmann 6. `verify` compares the assignments of preview and apply exactly, and the hub sorts them differently (checked: by spec and phase, origin by ref name) |
| `existingSpecBranches` is put back as it was | Torvalds 4. `ls-remote` filters patterns on this side, so nothing is saved |
| The line under the board says "new edits in other folders", not "edits by hand" | Beck 6 |
| `always` becomes `own` and `evenWhenMerged` | Beck 7 |

## Tests

1. `folder-rules`: work stopped, unread and own at once. Two of many old ones, longest waiting first. Nothing within a minute.
2. `board-folder-look`: a folder with reported work isn't read again within a minute and its counts show, two minutes later it is read and the new count shows. A document newer than the read keeps its count. The own folder shows an edit seconds after a look.
3. Placement: a spec on the board starts no `status`. An uncommitted tick of a file plan in a folder with another branch name is found.
4. `plan show` asks no remote when the hub has the claims. `--apply` refuses when a claim appeared on origin only.

## Not adopted, and why

- **Tracking refs for the branch check in `plan show`** (Torvalds 4). Rounds and plain fetches never prune, so a merged and deleted branch would show as "already exists". It stays a live question, only for a spec on the board without a crew.
- **One folder per look right away** (Torvalds 1). Decided by the measurement.

## Forks for you

None.
