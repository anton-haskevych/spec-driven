# Phase 7: persona council on the plan (2026-12-23)

Scope: derived data that many short processes read and decide from, plus the removal of two file caches. The risk is a decision from an old fact, and a queued change that shows twice or not at all. Council: Robert C. Martin (coherence across the use case, one owner per decision, layers), Martin Kleppmann (staleness and order), Linus Torvalds (what Git does and costs), Kent Beck as an overnight crew operator (tests, smaller parts, what a person sees). Standing questions: maintainability and layers Martin, smells Torvalds, clean code Beck.
Inputs: the recon and preflight notes beside this file. Opinions only. Torvalds measured in this repository (12 folders). Paths start at `skills/spec/tools/`.

## Verdicts

| Question | Martin | Kleppmann | Torvalds | Beck |
|---|---|---|---|---|
| Whole design | keep, three changes | keep, two decisions have no owner | build, change 3, 6, 7 | keep, reorder, two parts smaller |
| Second look before a start | must be newer than the first | must be newer than the first | – | – |
| `live` | the decision judges | a held lease isn't fresh | – | `record_at` alone |
| Main's documents as an object | yes, not as a union | – | yes | last, measure first |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| **The second look asks for data newer than the first look** (`commands/crew/second-look.ts:22`, `after`). `current()` waits for another holder of the lease, runs its own round when that one began too early, and answers whether it got there. If not, `start-check.ts:60` refuses. A park or a finish on another machine in between must stop the start | Martin, Kleppmann 1 and 2. Checked: `oneRound` returns silently on a held lease, `roundDue` knows `after` |
| **`live` comes from when the record was read, not from the round's problem.** That one includes GitHub's. The age is always printed, also in `Board: live` | Beck. A GitHub outage would hide handoffs and stop starts |
| **One place asks for a round, loaders only read.** One function in `sync/` with `{ every, after }`, called by `dispatch.ts`, by `commands/observe.ts` (it bypasses dispatch), by each board look of a tick or launch (`crewBoards`, `systemBoards`) and by the page. Under a writer lease it runs in `betweenWrites` | Martin. Replaces item 1's two triggers |
| **A command doesn't move the main folder.** Only waiting sessions do | Beck. A `list` must not change files |
| **All hub parts of one board are read in one `read()`** | Martin. An old plan beside newer claims shows a finished phase as open and free |
| **Queue first, then the hub.** When this clone's record tracking ref is ahead of the hub's tip, step the hub forward (`storeWrite`, no network) before reading | Kleppmann 3. A flush that landed while the hub write failed leaves the tick in neither place |
| **Attempts:** ask `includesAttempt` (`record/ref.ts:49`), which has an answer for unknown. Unknown shows the change. Fetch the hub's record tip when this clone lacks it | Torvalds 5, Kleppmann 4, Beck |
| **PR documents follow state.** After a round, compare all stored PRs with the confirmed documents and write what differs, as its own step under `legacyEffect`. Not "what this round saw change" | Kleppmann 5, Martin. A process that dies in between must lose nothing |
| **CI is saved as bookkeeping** without an event, and a PR's `seen_at` moves only when GitHub answered for it. "Asked" and "answered" are two times | Beck. Checked: `storePulls` skips a PR without news (`pr/seen-pulls.ts:48`), so red CI would show as green with a fresh age |
| **Move today's two `gh pr list` calls into the round**, side by side with Git's half. `observePrs` stays for PRs outside both lists. Dropped: the new GraphQL query and finding 4 | Beck. 1.1 s against 1.4 to 2.0 s, one mapper, nothing new to parse |
| **`SpecDocs { name, read, has }`, and `SpecFolder extends SpecDocs` with `dir`.** Readers take `SpecDocs`, writers `SpecFolder`. One adapter for the stored main tip, one for any other commit | Martin. A union would put a branch in every reader |
| `landOnMain`'s callbacks return repo-relative edits | Martin |
| **Main's documents:** `diff-tree -r -z --no-renames`, their own tip and a layout number, both compared when they are swapped. An old tip that is missing here means read everything | Torvalds 4, Martin. Plain `git diff` leaves the sources of renames behind |
| **Folder facts:** commits on no remote are counted each time, not stored (54 ms for 12 folders). Without the tips in `branches` that this clone has | Torvalds 1. A push moves neither head nor merge base |
| Folders whose session document reports work are always checked | Torvalds 2. `unsaved-work` is about quiet folders, which the activity rule would check last |
| One `status` with `--no-renames`, and every collapsed folder at or above a spec root is looked into | Torvalds 3 |
| Merge base: one process per folder. Exit 1 in a shallow clone is unknown. It is not stored | Torvalds |
| The oldest folder check is shown with its age | Beck. A hand edit can stay unseen for about ten looks |
| Board reads run through `localGitReaders`, so a partial clone can't fetch behind our back | Torvalds |
| `wait-shared.ts`: only the comparisons with the tick's time go. The comparison of content stays | Kleppmann 6 |
| **Order below.** Main's documents come last, after measuring reading and working out states apart | Beck, Martin. The table saves only the reading |

## Order, each commit works by itself

1. Round: both halves side by side, `git log` only for moved tips, PR lists with CI, honest times, `current()` that answers.
2. `visibleDocuments` over today's record read, attempts included (7.7).
3. Record, claims and main's tip from the hub, with the age. Takes away most of the 4.2 s (7.1).
4. PRs from the hub, PR documents after the round. The board writes nothing any more (7.1).
5. One `status` per folder, then the `folders` table (7.2).
6. Main's documents. Then both old folders and their code go (7.3, 7.5).
7. Measure in CRM once (7.6).

## Tests

The proposed first test passes when the loader tries the network every time, because `current()` swallows failures. So the runner records calls and the test expects none, with literal rows.

1. That test, with a queued tick whose push got no answer.
2. First look, another clone parks or finishes the phase, second look within 15 s refuses. Again with the lease held elsewhere.
3. Only CI changes: the row is new, no event.
4. GitHub down: the record is current, the PRs' age is old, starts go on.
5. An "add task" that landed without an answer shows once. A flush whose hub write failed still shows the tick.
6. Two clones: B runs the round, A has an unanswered tick and then pushes. A's board loads, shows the tick, and counts no unpushed commits.
7. One active folder: `status` runs for it, for folders that report work, and for the two checked longest ago.
8. A round stored "merged" and its process died. The next one writes the PR document.

## Not adopted, and why

- **Leave the tick's time in `wait-shared.ts`** (Beck). It protects against an older copy, and once both sides read the hub there is none. The phase asks for its removal.
- **Save an attempt for every send now** (Kleppmann 4). Right: nothing outside tests sets `boardSession`, so ordinary commands queue without one, and a lost answer to `task add` can add the task twice. That is so today, and phase 8 replaces the queue with one that keeps an attempt per change. Written into phase 8. Test 5 uses an entry that has an attempt.

## Forks for you

None.
