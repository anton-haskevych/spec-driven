# Phase 7: preflight and amended plan (2026-12-30)

## Findings that change the plan

1. Opening `WHO_RUNS` isn't enough: findings 1 to 4 of the recon note beside this file.
2. The phase asks to change `cloud-objection.ts`. It already asks `cloudPhaseObjection`, so it needs nothing.
3. "A test compares the whole brief before and after" (`technical.md`) records history once it is merged (AGENTS.md, test quality). The comparison is done once and its result noted. What stays is a test of what each kind is told and not told.
4. A check that merges main before "done" would end on another version than the one it looked at. `deliverPhase` needs no such merge. So work without code gets no merge step.
5. The guide sentences in `references/phases.md:17,55`, `references/crew/cloud.md:7,11,30` and `crew-brief.md:40` become false.

## Plan

1. **Who runs it** (`ready/who-runs.ts`): check `itself`, setup `named` in the cloud. Waiting for a release makes `itself` to `named` in both columns. A `named` answer gives its own reason: a release, or "setup goes to the cloud only when somebody names it". The next command has `--cloud` when the cloud was asked. "The cloud takes no … yet" goes.
2. **Going on** (`whyHere`): a phase in `closed.again` is asked as named. Then the history decides as for code: begun here stays here, begun in the cloud goes on there.
3. **The text.** `cloud-worker.md` keeps what holds for both, in words that fit both. `cloud-worker-code.md`: *Build*, the note that finishes a task, *Before you say "done"*. `cloud-worker-without-code.md`: what this machine reaches, look first, note and push before an outside change, evidence, what leaves, before "done". Lessons and corrected documents stay shared. `cloudBrief` picks the file by `isCode`, right after the shared rules, and leaves out `principles.md`, the merge of the shared branch and the checks for commits for work without code. It keeps the setup of the machine.
4. **Facts** (`briefFor`, `CloudAssignment`): `begunBefore` from `wasBegunBefore`, and the notes of `neededCodeNotes`.
5. **A shared branch that is gone** counts as absent for a phase with a place of its own (`prepareCloudBranch`).
6. **Package and selection:** both files in `REQUIRED` and in the pattern of `scripts/phase-tests.ts`.
7. **Guides:** which kinds go there. An author reads that a check which needs a website gets `cloud: false`.

First test: the table in `who-runs.test.ts`. Then `cloud-filling.test.ts` (check goes, setup stays with its reason, setup begun there goes on there), `cloud-brief.test.ts` per kind, the examples through Git in `record-tick.git.test.ts`, and `cloud-evidence-home.ts` through the real launch: setup named, check by the tick.

## Canon

`whoRuns` keeps the policy, `whyHere` only says how the start came about. The kind is chosen once, in `cloudBrief`. Files stay under the cap.

## Defaults applied

- The one comparison of the code text is a note, not a test.
- `Needs you: this crew has no workers here …` keeps its form and says "run" instead of "build".

## Forks

None.
