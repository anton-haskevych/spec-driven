---
date: 2026-12-30
spec-phase-at-review: "1 — A place of its own (not started)"
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: ways-in-and-out
---

# Review — ways-in-and-out

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

## Summary

Verdict: fix, then proceed. The fixes are applied. All nine reviewers call the core right: the kind says who runs a phase, `code` says whether it ships, and work that doesn't ship gets a place outside the PR groups. What was missing were the ways in and out: the cloud was open one release before evidence could come home, finished work could stay on one computer unnoticed, and several readers would still have used the PR group.

Council: Linus Torvalds, flight-software engineer, DX engineer, founder who runs crews. All four reported. Specialists: all five reported, each "fix-then-proceed". Nobody is missing. The council's corrections were applied before the specialists started (plan v2).

Paths are under `skills/spec/tools/`. "Verified" means that the lead read the code named, unless it says "run". Nothing of the project was run in this review.

## Forks put to the user

None. No reviewer called the approach wrong, no finding moves work between specs, and the contradictions were about mechanisms.

## Resolved by the synthesizer

- **Evidence text goes in the commit's text, the note holds only the id** (flight software), not "one line, never wrapped" (DX). A rule about wrapping would have to be obeyed every time. This way there is nothing to wrap.
- **`Spec-Evidence` stays a note of its own.** With an id only, `Spec-Task` could carry it too. Three council seats and the author want them apart, and nothing breaks.
- **`specLayout` holds the places, `placeOf` reads them** (prior art). `principle-one-spec-layout` of `oversee-one-spec` says there is one answer to "which branch, which base". `ungrouped` is the precedent for a field beside `groups`.
- **Progress is read from the board's `doneAt`** (prior art), not from task ids saved at launch, which the council asked for and which had been applied. Ids miss a task that was reopened and finished again: it is in the saved list, so a try that did finish it counts as fruitless. The council's aim, exactly two tries, stays.
- **Needed code that is missing is named in the brief, not refused** (against flight software). A refusal would stop work that mostly looks at something outside the folder.
- **After-release work goes on by itself once named.** Naming covers the restarts, up to two tries. Otherwise a break would leave it lying there.
- **"A hand-off keeps its folder" is dropped.** Nothing records that folder. The phase goes on in its own place, and the hand-off note says what stayed.
- **The kind table moves from phase 1 to phase 2.** In phase 1 nothing uses it and `verify` refuses unused code.
- **The cloud's delivery moves from phase 2 to phase 6**, the only one that reaches `deliverPhase`.
- **A crew starts one more worker when documents didn't reach main**, instead of delivering by itself, because unsaved edits need somebody who reads them. The start for a missing merge-back exists.
- **`ready/who-runs.ts` holds the table and the reason.** `crew/` imports `ready/` already, so every caller can reach it.

## Findings

### Critical or high

1. **Release A would send checks to a cloud that can't report back.** consensus (principal engineer, integration architect) · high · verified. `whyHere` (`commands/crew/cloud-filling.ts:60`) and `cloudPhaseObjection` (`crew/cloud-brief.ts:78`) never ask the kind, and `placeFor` prefers the cloud. → The cloud stays closed until phase 7. New task in phase 2.
2. **Finished, but only on this computer.** unique insight (adversarial tester) · high · verified. `read-landed-work.ts:111` calls every phase without code shipped, `ended-work.ts:74` then says "all work on origin". A worker that dies between its last tick and `finish` leaves its findings behind, and dependents start. → New task in phase 2.
3. **A second check would land in the first one's folder.** consensus (Linus, flight software, DX) · high · verified. `board/tree-target.ts:27` and `trees/place.ts` collect every phase with the same `edges.pr`, and `findTree` falls back to their folders. → The place includes who shares it.
4. **Phase 3 read a fact that phase 6 saved.** consensus (Linus, DX) · high · verified. → `launch.work` is saved in phase 2.
5. **Wrapped evidence loses every note of its commit.** consensus (flight software, DX) · high · run by both in real Git. → Text in the commit, id in the note.
6. **The base for `needs-merged`.** unique insight (adversarial tester) · high · verified. `missingCode` refuses when the shared branch lacks the merge, and `bringForward` never moves an unpublished branch, so a second try is refused too. → Main is the base for these. A folder with nothing of its own moves to its base at each start.
7. **The hand-off folder has no source.** unique insight (integration architect) · high · verified. `joined-activity.ts:16` knows only commit evidence, `tick-ports.ts:19` skips phases without code. → Promise dropped.
8. **Phase 2 changed a function no local worker reaches.** unique insight (code quality) · high · verified. `deliverPhase` has one caller, `commands/crew/cloud-ports.ts:146`. A local worker ends in `finish` and the overseer hears `endLine`. → Two ends described, files listed.
9. **Phase 1 could not pass `verify`.** unique insight (code quality) · high · verified in `package.json` and `knip.jsonc`. → Table moved to phase 2.
10. **With a shared branch, delivery waits forever.** consensus (Linus, flight software, DX) · high · verified for the cloud (`plan/lane-delivery.ts:90`). → Phase 6 asks the place first.
11. **The restart promise had the weakest test.** consensus (Linus, flight software, founder) · high. → Agent test with an interrupted pretend change, 4.4. The outcome promises less.

### Medium

12. **"Two tries" were three.** consensus (Linus, flight software) · verified, run by one. `attempts.ts:10` compares the first try with nothing.
13. **A babysitter's claim blocks these phases.** consensus (principal engineer, adversarial tester, code quality) · verified. `start-check.ts:163` compares with `edges.pr ?? "default"`.
14. **"Only when named" had no owner.** consensus (principal engineer, adversarial tester, code quality) · verified. → In the one function, with the rule for restarts.
15. **The board's crew never hears of an after-release check.** consensus (adversarial tester, code quality) · verified. `tick-selection.ts:72` prints it only for a crew of one spec, and also while a worker has it.
16. **Leftovers would include other people's files.** consensus (integration architect, code quality) · verified. Cloud starts merge the shared branch and main in. → `ownCommitPaths`, which exists.
17. **Cleanup never removes these folders.** consensus (Linus, flight software) · verified (`trees/prune-rules.ts:50`).
18. **Two of them never run side by side in one spec with a shared branch.** consensus (Linus, flight software) · verified (`crew/pick.ts:153`).
19. **A check can look at code that isn't there.** unique insight (flight software) · verified. → The brief names it, with the functions prior art found (`phaseCommits`, `hasLanded`).
20. **A second answer beside `SpecLayout`.** unique insight (prior art) · verified.
21. **A corrected observation is ignored.** unique insight (adversarial tester) · verified (`cloud-report.ts:114`).
22. **Empty evidence passes.** consensus (Linus, flight software) · verified. The day alone satisfies `hasEvidence`.
23. **The "no kind" command fails for the board's crew.** unique insight (DX) · verified (`direct-crew.ts:23`).
24. **The release-check message contradicts two guides.** unique insight (DX) · verified.
25. **The table had a column for shipping.** consensus (Linus, flight software) · verified. `code` answers that.
26. **`doneTasks` at launch repeats what the board times.** unique insight (prior art) · verified (`plan/ops/tick.ts:121`).
27. **A check that finds something wrong looks like any other.** unique insight (founder). A finished check is right whatever it saw (`work-kinds`), but the line has to say it. → The finish line carries what was seen.

### Low, applied

28. The launch hint uses the rule of `crew launch` (prior art, verified in `launch-worker.ts:39`).
29. `<spec>#<phase>` can equal a PR group's key (Linus, flight software, verified).
30. A refusal is worded once, in a named file (DX, code quality).
31. `phaseWork` exists (DX, verified).
32. "Task phase" gets its replacement words (DX).
33. "your crew runs tags 9" reads as already running (DX).
34. `No progress` keeps its documented form (DX, verified).
35. The agent test takes the words from the code (DX).
36. The code worker's whole brief is compared before and after the split (DX).
37. `plan/tidy-holders.ts` has to see `work/` branches (DX, verified).
38. `plan-inspection.ts:105` needs no place (code quality, verified).
39. The text of evidence becomes one line (adversarial tester, inferred).
40. Phase 5's answer about the note belongs to phase 6 as well (integration architect).
41. Phase 7 uses phase 3's rules and now waits for its merge (integration architect).
42. The cloud's note before a change is pushed first (founder, flight software).

## Rejected or unverified

- **Hold what depends on a check with a bad answer** (founder). A check's answers all are results, and a later phase says what it builds for each. The worker that goes on reads the evidence.
- **Refuse evidence on code inside `recordTick`** (Linus). The crew compares the kind right before the tick, and an ordinary code tick may carry a note as evidence.
- **Hold the worker's text to `hasEvidence`** (Linus). It wants a date, link or path, and an honest "the price list shows March" has none. An empty text is refused.
- **Drop the scored messages, or cloud setup** (flight software, founder). Anton asked for the agent test, and the brief he confirmed has setup in the cloud when the overseer chooses it.
- **A hard stop for cloud setup with a later approval** (founder). Left out in `design.md`, no new reason. It goes there only when named.
- **Name the outside action in the start line** (founder). Approvals are where the plan asks first.
- **The place follows `code` for every kind** (principal engineer, low). A design draft in the project's files is often what the next code phase builds on, and on a branch of its own it would be stranded. The table says so now. Phases without a kind stay where they are until somebody sets it.
- **Hold a named after-release check whose tasks changed** (code quality). Its worker reads the live tasks.
- **Two tries that ended in good questions read as "no progress"** (adversarial tester, inferred). The answer starts it again with a note, which goes past the limit already.
- **Launch hint in a later release** (flight software). Two releases are what the spec promises.
- **Whether a list in evidence is read back as an open task** (adversarial tester): not traced. One line avoids it.
