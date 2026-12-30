# Phase 6 preflight: plan changes save here first (2026-12-29)

House rules: `principles.md`, `AGENTS.md`. Inputs: the recon note beside this file. Paths are relative to `skills/spec/tools/`.

## Findings that change the plan

1. **A draft can't be replayed as it is.** Positions in `splitPhase` (`ops/split.ts:14`), "remaining" (`transfer.ts:50`) and new ids (`add.ts:51`, `new-tasks.ts:5`) mean something else on another board. The preview must turn the draft into steps that name their tasks, phases and files. Those steps are saved, not the draft.
2. **`seen` doesn't belong in the arguments of one kind** (`technical.md`, `RevisionIntent`). `phase set` and `phase task` clash the same way and can't get a field. A column on `unsent` serves all of them, and older versions ignore it.
3. **The replaced person can't work the clash out.** Only the sender knows what the author had seen, and only the pushed commit reaches both computers. So the sender decides right before the push, on the board it pushes onto, and says it in the commit. Both computers read it there. `technical.md` places it at the landing, where the other computer lacks `seen`.
4. **`behindRevision` needs no planner of its own.** When the envelope is taken off where rows are read (`unsentIn`), every reader sees the inner command with its name, limit and rules. A planner map entry would need each of those again.
5. **A release that starts meanwhile is no reason to drop a revision.** `Refusal.waits` says that already. `nextGroup` has to honor it.
6. **`phase split` has the fault of `phase add`.** Same fix, own kind.

## Clean Architecture and Clean Code against the unit

- Dependency rule: the planner (`replay.ts`) knows plans and the board view, no Git and no files. `save.ts` finds receipts and writes templates. `record/` stays unaware of plans: rows are plain data.
- One home for a fact: numbers live in the saved step, never in a list beside it. `added` in `technical.md` would be a second copy.
- SRP: `save.ts` has two actors now, plans in files and plans on the board. Board saving moves to its own file. The mixed and file path stays as it is.
- Open/closed: a kind that later edits must not overtake is marked in its row.

## Amendments: the plan

**A. Kinds** (`record/change-kinds.ts`)
1. Rows: `revise` (kept when dropped, up to 500 documents), `addPlaced`, `splitPlaced`. `namedSpecs(args)` answers with all specs, `also` included, and replaces `namedSpec` everywhere.
2. In the saving transaction a plan edit (add, split, move, set, task) of a spec with a waiting `revise` is stored as `behindRevision {spec, command, args}`. `unsentIn` and `displacedChanges` take the envelope off.
3. `nextGroup` holds by all specs of a change and lets `waits` wait.
4. `changeWords` reads lists of objects and leaves out the bookkeeping of a revision.

**B. Numbers**
5. `phase add` and `phase split` save the id and file they were given in the transaction. When one is taken later: refused, "phase 8 is another phase now".

**C. Steps** (`plan/revision/`)
6. `revise()` in `transfer.ts` takes steps and answers with bound ones: `{ change, phases?: {id,file}[], tasks?: string[] }`. `splitPhase` items and `moveRemainingTasks` become task ids. `tasks` are ids given to new tasks. On replay an id that is taken gives a new one, and later steps follow it.
7. On replay a step leaves out tasks that are done by then. A step without any left does nothing. A revision without any effect left is refused and kept, and says that its tasks were finished. A task that is gone, or a retired phase with a new open task, refuses with the number and name of the step.
8. `replay.ts`: `readRevision(args)` and `revisionPlan(intent): RecordPlan`. Waits come from the board, and from `outside` for plans in files.

**D. Saving**
9. The preview has `steps`, `outside` and `seen`. A new phase on a board plan needs no publication any more.
10. `save-on-board.ts`: destination and scope as today, look for the landed request in history, then save with `once: {request, tip}`. The transaction answers "waits already", "was displaced" or "the board moved, look again". Then write templates and say `plan: saved. The board has it here, GitHub gets it in the background.`
11. No comparison with the reviewed inputs. Previews of older versions are only looked up, and otherwise asked for again.

**E. Clash**
12. Column `seen` on `unsent`: board tip and markers of waiting changes. At save it is what the hub shows then, for a revision what its preview showed.
13. `sessions/clash-rules.ts`, pure: versions of a document with their authors, the new text, what was seen → what was replaced, field by field (title, outcome, gate, kind, PR, waits, words of a task, order).
14. `send.ts` asks it for each change and adds `Spec-Replaced: <json>` trailers. `storeStep` turns them into events for the author and the replaced session when they are here.

**F. Proof**
15. Simulator: revisions over both specs in `two-people`, with ticks, crash, lost answer, the same command again, two people. Break three rules on purpose and see it notice.
16. A script with a hub of its own, a local origin and 2.119.1 from the plugin cache.

First test: as in the recon note.

## Defaults applied

- Numbers are given at the preview for a revision, because people approve what they see there. Taken by the time of `--apply`: it says so at once.
- Someone who edits a phase in the known order hears "yours was replaced" too. It is true, and it says what changed.
- A task a teammate moved to another phase of the same spec is moved from there.
- A new revision by whoever read a displaced one of the same spec settles it.

## Forks for you

None.
