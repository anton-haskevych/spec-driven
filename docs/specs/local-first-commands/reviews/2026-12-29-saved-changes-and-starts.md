---
date: 2026-12-29
spec-phase-at-review: 1 — One search for all crews (nothing started)
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: saved-changes-and-starts
---

# Review — saved-changes-and-starts

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

## Summary

**Verdict: fix, then proceed. The fixes are in the spec.** The approach is right: the hub as the read model, the existing sender, no server, certainty only where work starts. The weak spot was where phase 6's local saves meet the start of a worker and the replay of a change that arrives later.

**Council**, all four seats reported: Linus Torvalds, SpaceX flight software, the end user, a DX professional. **Specialists**, all five reported: principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer. All five said fix-then-proceed. The council read plan v1. The specialists read v2, with the council's corrections in it.

Paths are relative to `skills/spec/tools/`. "Verified" means that the lead opened the code. Nobody ran the full system.

## Guidance given to everyone

Anton's words, relayed by the authoring session and recorded in the spec's `CLAUDE.md`:
- "we shouldn't prohibit something like this one rule. [...] I didn't even ask for it" and "Just an additional rule for the sake of adding an additional rule."
- "I would much rather prefer to notify workers that something happened and see if he wants to take action on it (or a worker or overseer), rather than just blocking something."

No finding brought back one of the items he cut. Several removed blocks that were left.

## Forks put to the user

None. No finding changed the approach, the deliverables or another spec.

## Resolved by the synthesizer

- **What arrives last counts.** "The newest" had two readings. Arrival order needs no clock and refuses nobody. Both sides are told.
- **New phase files are not delivered before the board.** They start as empty templates, and `phase add` already works this way. DX and the end user liked the old order, but its reason (a worker never sees a phase without its text) doesn't hold for a template. A cloud start gets a way to go on without the file instead.
- **No shared search.** Crews take turns per folder. Remembered facts are enough for looking.
- **The start check keeps today's scope,** the spec and those that share its files, all read fresh. The integration architect would take the related ones from memory. Reading them costs no extra process, because one status per folder covers all paths.
- **A repeated request is found without a new table:** the waiting rows and the kept ones in the hub, and the receipts in the board's history, which `plan/revision/receipt.ts` reads today.
- **Edits saved behind a waiting revision** are wrapped and keep their own rules. Turning them into revisions would make them stricter.
- **A tick that lands first** takes its task out of the move. The rest of the revision goes in.
- **A lint rule of our own** instead of a longer selector. It has to skip Git's own options, and the overrides replace the built-in rule's whole list, so each would have to repeat it.
- **Phases split:** 4a (one row for each kind), 5a (tell instead of block), 6a (new plans). 5a brings most of the saving time back before the large phase.
- **Waits between phases follow the files:** 3 and 4 no longer wait for 1. 4 follows 3, 5 follows 4a.

## Findings

### Critical to the outcome

**R1 — An unsent change holds every start, not only cloud ones.** consensus · high · verified · SpaceX, DX, integration-architect, adversarial-tester, code-quality-reviewer
`unpublishedPlan` is asked when a crew picks, in the second look, at publish and again at cut (`commands/crew/tick-selection.ts`, `crew/verify-start.ts`, `commands/crew/cloud-steps.ts`), and local claims use it too (`commands/take-claim.ts`). After phase 6 each plan change would hold its own spec. That is the block Anton cut, in another place. Sending once isn't enough: a change saved between two of the questions refuses again, after the claim and the branches are on origin. → Send first, remember what this start depends on, let later changes be news. The readiness preview must not say "held" for a change that can simply be sent. Completion and release keep the strict question.

**R2 — Numbers of new phases change on the way.** consensus · high · verified · Linus, prior-art-reviewer
`addEdit` takes the next free number each time it runs (`plan/ops/add.ts`). After a teammate's phase 8 lands, ours becomes 9, its text stays under 8, and tasks moved to "8" land in the teammate's phase. `phase add` has the same fault today. → Save the numbers. A taken number means the change has no place any more.

**R3 — One tick would throw away a whole revision.** consensus · high · verified · principal-engineer, adversarial-tester
The council's correction saved the task ids of `moveRemainingTasks`. Both move paths throw on a finished task (`plan/revision/changes.ts`, `transfer.ts`), and a revision is all or nothing. → The saved ids are an upper bound. Finished ones stay where they are.

**R4 — A repeated command could apply twice.** consensus · high · verified · SpaceX, adversarial-tester
The marker is random per save, the waiting row is deleted when it lands, and `lastRevision` holds only the newest one. Revision A, then B, then A again adds A's tasks twice. → `request` in the intent, looked up in the hub and in the board's history at the same board commit.

**R5 — "Decide from the board alone" loses facts.** consensus · high · verified · Linus, SpaceX, DX, principal-engineer
`decideRevision` also takes `nodes` and waits built from files. Without them a retirement that another guide names passes. With the board's waits only, a wait on a plan in files is refused although the preview accepted it (`ready/work-waits.ts`). → References from guides are checked at the preview. The waits on file plans it resolved are saved with the change.

**R6 — Merging main into every lane adds two new refusals.** consensus · high · verified · SpaceX, lead
`changedRefs` refuses when a source moved between publish and cut, and `mergeSource` refuses a conflict. Both would hit starts that work today. → Main is not pinned. A conflict the start doesn't need solved is told to the worker.

**R7 — A cloud worker can't start on a phase whose file isn't on GitHub.** consensus · high · verified · adversarial-tester, integration-architect
`briefFor` refuses after the claim and the lane push (`commands/crew/cloud-steps.ts`). `phase add` can cause it today. → The brief is made from this computer's file, or from the board with a line that the guidance isn't written yet.

**R8 — Overlapping looks throw their results away.** unique-insight · high · verified · prior-art-reviewer
`rememberFolders` in `hub/change.ts` refuses the whole write when a newer look began. With six crews only the last one is remembered, so turns alone share nothing. → Rows are ordered by their own `checked_at` guard, which is there. The lease guards only the removal of folders that are gone.

**R9 — One slow folder fails the whole remembered look.** unique-insight · high · verified · lead
`scanListedWorkspaces` answers `ok: false` on a timeout unless the look is named. Moving crews there without a change brings back the fault of #191.

### Medium

**R10 — The six-crew test could fall silent.** unique-insight · verified · DX. `scripts/phase-tests.ts` runs an existing test only when it was edited or its direct import was. → It lives in the simulator, and the counted exceptions in a test that always runs. It enters with one observer per crew and lets main move.

**R11 — `--local` would still read every folder.** unique-insight · verified · principal-engineer. Without session data `changedSince` picks every folder that was read before (`workspaces/folder-rules.ts`). → Only turns when nobody can tell who is at work and the look is for showing.

**R12 — A new commit on main costs one Git call per folder.** unique-insight · verified · SpaceX. `mergeBaseOf` is only remembered for the same main.

**R13 — `context`, ticks and notes would still wait for GitHub.** unique-insight · verified · Linus. `context` is not in `onlyLooks`, and commands that save here have `board: always`. → One value per command: none, hub or fresh.

**R14 — The clash check reports your own edits and those you had seen.** consensus · verified · principal-engineer, prior-art-reviewer, adversarial-tester. A preview shows the board with this Mac's unsent changes, and `seen` was only a board commit. Hand-off notes solve this already with `{ tip, after }` (`plan/ops/note-baseline.ts`, `sync/note-stands.ts`).

**R15 — "Yours was: <text>" had no source.** consensus · verified · Linus, DX. News keeps digests, and the saved row is deleted when it lands. → The words come from the board's history while the landing is stored.

**R16 — What each kind needs is spread out, and the named table is the wrong one.** consensus · verified · Linus, DX, integration-architect, code-quality-reviewer. Six kinds are outside `PLAN_INTENTS`, and `record/unsent` may not import planners. A dropped revision would print `[object Object]`. → A data-only module in `record/`, as its own small phase.

**R17 — The new planner would close an import cycle.** unique-insight · verified · code-quality-reviewer. `plan/revision/changes.ts` imports `PLAN_INTENTS`. → A public `plan/revision/replay.ts`, registered in `plan/intents.ts`.

**R18 — An old sender can put an older revision over a newer edit.** consensus · verified · SpaceX, adversarial-tester. `dependency` is the old sender's own code. → The pattern of `commandForCard`. An edit saved by an old session stays under "what arrives last counts".

**R19 — An old crew holds a spec that has a waiting revision.** unique-insight · verified · integration-architect. `publication` calls an unknown kind blocked. It lasts until a newer sender delivers. → Shown in the test with 2.119.1, and said in the design.

**R20 — News misses what 5a makes possible.** consensus · verified · DX, code-quality-reviewer. `PhaseHeard` and `PhaseShape` know no title, kind, gate or outcome, and news mixes the sorts of wait.

**R21 — Parts of the old block stay.** consensus · verified · principal-engineer, code-quality-reviewer. Saving refuses on any warning about assignments and asks origin for them. `references/crew/one-spec.md` says "Hand off assigned phases first".

**R22 — Plans in files, and revisions that mix both, were not mentioned.** consensus · verified · Linus, SpaceX. They keep today's direct path.

**R23 — The next revision fails on a missing or existing phase file.** unique-insight · verified · principal-engineer. "Missing guidance" and "Competing guidance" in `plan/revision/files.ts`. → Board plans no longer go through it.

**R24 — The type split didn't stop a push.** consensus · verified · Linus, code-quality-reviewer. `Git.run` takes any words, and about 60 calls start with an option of Git's own. → Local verbs are listed, options are a separate argument, remote Git has named actions. The lint rule skips options like `gitCommand` does, or it misses the fetch in `commands/origin-status.ts`.

**R25 — A second always-run test copies `bunfig.toml`.** unique-insight · verified · code-quality-reviewer. `tests/contributor-hooks.test.ts`. `tsconfig.json` doesn't cover a `lint/` folder either.

**R26 — Narrow loading exists already.** consensus · verified · prior-art-reviewer, code-quality-reviewer. `nodesAround` in `plan/revision/view.ts`. → Move and narrow it, use it for `plan show` too.

**R27 — A tick can't send in the middle of picking.** unique-insight · verified · code-quality-reviewer. `selectWork` works on a board that was already read. → A step of its own before the read.

**R28 — The narrowed start check lost related specs.** consensus · verified · adversarial-tester, integration-architect. `scanNames` in `board/load.ts` adds specs that share files.

**R29 — Waits between phases named no shared file, and real overlaps had no wait.** unique-insight · verified · integration-architect.

**R30 — Outcomes promised more than their tasks.** unique-insight · the end user. Cards were promised and not planned, and "a slow command is stopped" covers only what the rule sees. Outcomes reworded. The brief keeps Anton's words.

### Low

- **R31** `askOriginOnce` exists: once per command, not per process. prior-art-reviewer · verified
- **R32** An unreadable mark needs its time, because an older version doesn't clear the column. code-quality-reviewer · verified
- **R33** Phase 1's goal still asked for the rejected shared search. principal-engineer, code-quality-reviewer · verified
- **R34** `session-identity-and-handoffs` owns the saved note's reader. integration-architect · declared as related
- **R35** Reasons for one kind per revision and for an own lint rule were not written down. prior-art-reviewer · added to the decisions
- **R36** `pr-opening.md` used letters where everything else uses phase numbers. the end user

## Rejected or unverified

- **Try the finished commands once and report the seconds** (the end user). Anton cut timing the commands around each phase. `AGENTS.md` already asks to see the original workflow succeed after a release. Not added.
- **A message when a saved change stays unsent** (the end user). The board line says how many changes are not sent, and `close-check` gives the reason. A new message has neither a request nor an incident behind it. Recorded only.
- **Save cards without GitHub** (the end user). The number has to be unique between two computers. It took 0.8 s. Stays on the list of exceptions with that reason.
- **Drop the ceiling of 500 operations** (the end user). It is today's limit for revisions and not new.
- **Drop the check through helpers once types exist** (Linus). A helper that takes remote Git is still reachable from a command. Anton asked for it (D8).
- **Derive the replaced text in the hub's own copy** (Linus). One landing can bring several commits, so the old row may not be the version that was replaced. The history has it.
- **Drop main from the lane if the test can't show old documents** (the end user). The code path is plain. The test shows it first, as the phase says.
- **A default-deny selector could replace the plugin** (prior-art-reviewer). Not run by anybody. See "Resolved".
- **Under a second at 300 worktrees for a start:** not claimed. A start reads one status per folder, 1.5 s for 70. The brief allows starts a few seconds.
