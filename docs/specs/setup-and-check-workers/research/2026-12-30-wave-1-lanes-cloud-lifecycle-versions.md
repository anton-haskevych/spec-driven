---
date: 2026-12-30
wave: 1
lens: implementation
slug: lanes-cloud-lifecycle-versions
brief: product-brief.md
---

# Recon Wave 1 — lanes, cloud, worker life, versions

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Four explorers. Paths are under `skills/spec/tools/` unless they start with another folder. "Reported" was not opened by us.

## Verified

**Own lane**
- `treeName` (`trees/naming.ts:7`) takes a spec and a PR group. `SPEC_BRANCH` and `LANE` accept `-pr-[a-z0-9]+`, so `-pr-1a` parses and `-pr-9.10` or `-pr-2b-pre` do not. A name without `-pr-` reads as another spec.
- `missingCode` (`crew/required-code.ts:6`) looks only at producers with `merges`. Nothing refuses a folder that lacks the code of a plain `needs` phase.
- `finishedWork` (`trees/prune-rules.ts:66`) knows a branch only from `layout.groups` and `finalPr`. The background sweep passes over a branch no layout knows (`trees/prune.ts:73-77`), so its folder stays.
- `pendingSpecDocs` (`publish/snapshot.ts:97`) publishes every changed file under `docs/specs/`, of any type and any spec.
- `documentsOf` (`context/pick-up.ts:81`) returns nothing for an unclaimed phase without code.

**Cloud**
- Git is asked for four note names (`crew/read-cloud-branch.ts:6`). `unreadNotes` (`crew/rules/cloud-report.ts:158`) answers "nobody reads Spec-Evidence", and no later commit settles that.
- `LaunchFacts` (`crew/rules/crews.ts:51`) is saved with the worker, and no rule looks inside. Nothing records the work kind at launch.

**Worker's life**
- `measure` (`crew/worker-ports.ts:58`) leaves `ownCommits` out without a clone folder, a start commit or an end commit. `attemptsWithoutProgress` (`crew/attempts.ts:7`) then drops the attempt with its `doneTasks`. Any own commit counts as progress, a note too.
- `crewOn` (`crew/project-crews.ts:56`) finds the crew of a spec, and `strangerRefusal` (`crew/rules/takeover.ts:11`) says whether a session is its overseer.
- `SKILL.md` *Next sessions* and `references/tools/worktrees.md:22` tell sessions to run `launch execute`. Those are not overseers.

**Versions**
- A hub refuses writers below `min_writer`. `WRITER` is 8 (`hub/schema.ts`). Raising it stops every older session on the computer, in all projects.
- A new field on a queued board change makes an older version drop the change (`_ledger/principle-a-saved-change-that-says-more-is-a-new-kind.md`).

## Reported

- With board data `independent` (`crew/pick.ts:144`) never lets two phases of a spec run together when one has no branch. So these phases would also wait for that spec's code workers.
- A `pr:` group could be named like a phase id. A leftover `feat/<spec>-pr-*` without a group stops a spec branch from being cut (`crew/spec-branch-start.ts:34-39,67`).
- `deliverPhase` in spec-branch mode waits forever for a branch that is no lane (`plan/lane-delivery.ts:90`). In per-group mode it publishes documents and pushes the branch (`crew/deliver-lane.ts:53`).
- `docs: branch` also turns the board off, so the cloud path is not reachable there.
- `whyHere` (`commands/crew/cloud-filling.ts:60`) has the phase and its kind at hand.
- A start is blocked only by an open `Gate:` task that comes first. A later one holds by text alone (`crew/start-approval.ts`, `crew/rules/cloud-question.ts:18`).
- `finish` on such a branch adds "say where this work goes" and wants leftover files committed (`close/points.ts`).
- A restarted worker sees hand-off notes and unsaved edits, not the last words of the one before.
- `releaseFollowUps` speaks only to a crew of one spec.
- `cloud-worker.md` is wrong for this work in lines 3, 26-35, 50, 76-82, 109-111, 129, 144 and 146. Also `crew/cloud-brief.ts:50,64,139`.
- An older version sees these workers as ordinary ones. It refuses to start or continue them. Its cloud tick would land the whole branch and then fail to tick. It would call a finished one "all work on origin".

## Reuse

- `addTree(name, base)`, `findTree`, `treeHolder`, claims by phase id, `whyFolderStays`, `publishDocs`.
- `passGates` (`commands/crew/cloud-board.ts:46`) already ticks with written evidence.
- `phase note` and the pack's *Required handoffs* carry a saved intent to the next worker.
- `workers` rows and `LaunchFacts` can carry the kind without a new table.

## Tests

- Factories that can express these kinds already: `phaseState`, `phaseDoc`, `board-factories`, `crewWithCloudWorkers`. Not yet: `lane-world.ts`, `cloud-lane.ts`.
- The simulator has `work` on a phase, but no worker that gives evidence and no outside change to repeat.
- No scored agent test exists in this repo.
- Text limits: `workflow-parity.test.ts` stops a loaded guide at 28,000 characters, `execute-delivery.test.ts` keeps room for the pack. `without-code.md` (2,343) has room, `worker.md` little.

## Neighbors

- `saves-and-starts-never-get-stuck` — related. It plans to change `crew/required-code.ts:17` and `publish/`. Our base rule and our document delivery meet it there. No plan yet, so whoever comes second adapts.
- `work-kinds` — related, finished. It made the kinds this rests on, and `decision-no-watch-and-wait-phases` holds: a check is one look.
- `oversee-crew-spec` — related, finished. Its decision to skip task phases ends here.
- `cloud-workers`, `cloud-worker-choice` — related, finished. One lifecycle for both clouds.

## Still open

None that forces a guess. For create to decide: the branch name, where the lane lookup sits, the base of a check on unmerged code, which files leave, and how older versions are kept from carrying these cloud workers.
