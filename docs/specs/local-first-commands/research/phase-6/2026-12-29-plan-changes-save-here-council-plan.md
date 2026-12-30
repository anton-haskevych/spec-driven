# Phase 6: persona council on the plan (2026-12-29)

Scope: a plan change becomes a saved intent that is replayed on a board that moved on, with mixed versions on one hub. Council: Robert C. Martin (coherence across the use case, layers, clean architecture), Martin Kleppmann (order, repeats, old versions, maintainability), Kent Beck (tests, simplicity, words, smells), Eric Evans (rules of the plan, names).
Inputs: the recon and preflight notes beside this file. Opinions from reading, no tests were run.

## Verdicts

| Question | Martin | Kleppmann | Beck | Evans |
|---|---|---|---|---|
| One saved kind, replayed | fits | fits | fits | fits |
| Binding and applying in one function | split | in `addEdit`/`splitEdit` | preview owns it | split |
| Sender decides clashes, commit says so | keep | keep | keep | no view |
| First test | too weak | too weak | too weak | too weak |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| C6 becomes two functions: `bindStep` (strict, preview and direct path) and `applyStep` (forgiving, everybody). The preview shows what `applyStep` made | Martin, Evans. One function would have a hidden mode |
| D10: the marker of a revision is its request. No `once.request`, only the tip is checked | Martin. Two computers that apply the same preview then make one change, because the first landing removes the other row |
| D10: a landed revision is found by that marker alone, never by comparing phases | Kleppmann, Beck, Evans. `receipt.ts:50` would say "history unconfirmed" after any tick in between |
| A2: while a revision or a placed phase waits, **every** later change that names one of its specs is stored as `behindPlanChange`, ticks and questions too | All. 2.119.1 reads only `args.spec`, and would delete a question about a phase that isn't there yet |
| B5: the refusal "number taken" names the lost document. `nextGroup` then drops later waiting changes that touch it and keeps them whole. `addPlaced` and `splitPlaced` are kept when dropped | Kleppmann. My later `phase set 8` would hit the teammate's phase 8 |
| A3: a release that holds is no refusal. The plan answers with its changes and `hold`, people here see them, and the sender waits and holds their documents | Evans. A refusal would hide the revision here and free its numbers |
| D10: a spec whose part has nothing left is skipped | Beck, Evans. `record-ops.ts:33` would throw the other spec's part away |
| C7: retired phases drop out of a saved order | Evans |
| C7: `ifText` is checked at the preview and is not in the step. `review.md` says so | Evans. It would refuse what should count |
| C7: a step that was left out is told to its author: in the answer when saved, as news when sent | Evans |
| E12: the column holds the documents as the author saw them and their board (`made_on`), no markers. A clash is a field whose value is neither the old one nor the new one | Beck. Own waiting changes drop out by themselves. History is only read for the name |
| E13: `plan/replaced-rules.ts`, on top of `PhaseShape` | Martin. A second list of fields would drift |
| E14: one trailer `Spec-Told` with who is told what. It serves clashes and left-out steps | follows from the two above |
| `Saved.confirmed` becomes `saved`. A repeated command says "already saved here" or "already on the board" | Martin, Beck |
| D settling: only a revision that names every phase of the displaced one settles it | Evans |
| Names: `filePlans` for `outside`, `behindPlanChange`, `save-here.ts`, `saved-revision.ts` instead of `replay.ts` | `record/replay.ts` exists, and `outside` means incoming references in `decision.ts:65` |
| First test: a split by position with a tick on the first task, a teammate's new task that stays, then the same command again after landing | Martin, Beck, Kleppmann |
| Simulator: a revision that moves a task between the specs and adds a phase. Each text exists once over both specs after every step. Plus "number taken, then an edit of it" | Beck, Kleppmann |
| F16: a revision over two specs, then a question about its new phase | Martin, Kleppmann, Beck, Evans |

## Not adopted, and why

- **A `bind` port in `Planning`** (Martin). Two small things need it: the number, which the plan already knows after it ran, and the envelope, which is plain data about kinds. No new port.
- **"Saved here, not sent yet" as the answer** (Beck). `design.md` has the agreed words.
- **The envelope carries the words of tasks it names** (Evans). A task that `task add` gave a new number on the way is an old fault of that command and not of new phases. Goes to the ledger.
- **Raising `min_writer`** so that 2.119.1 can't replace silently. Nobody asked for it. When it sends a plain `phase set`, nobody is told of a clash.

No forks.
