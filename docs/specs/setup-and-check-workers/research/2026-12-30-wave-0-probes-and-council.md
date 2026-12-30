---
date: 2026-12-30
wave: 0
lens: implementation
slug: probes-and-council
brief: product-brief.md
---

# Recon Wave 0 — probes and council

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Read and run at `273c3e921` (2.136.0). Paths are under `skills/spec/tools/` unless they start with another folder. The probe copies are deleted.

## Verified in the code

- The refusal: `commands/crew/start-check.ts:91`. The same rule for automatic picks: `crew/pick.ts:120`. Also `!target?.code` in `crew/verify-start.ts:68` and `p.code` in `canContinue` (`commands/crew/tick-selection.ts:219`). `commands/crew/before-start.ts:40` shows only code as blocked.
- Texts that repeat it: `commands/crew/not-offered.ts:17`, `ready/release-graph.ts:39-40`, `oversee-crew.md:160` ("Launch code only"), `references/crew/one-spec.md:27`, `references/crew/one-spec-release.md:50`.
- Origin: `oversee-crew-spec/design.md:44,189` ("task phases are Anton's outward work"). `work-kinds` later split setup and check from ask.
- `prGroups` (`pr/groups.ts:18`) takes only code, so these phases have no lane. About 35 files read `groups` or `finalPr`.
- No `pr:` falls back to `default` (`trees/place.ts`), whose branch is `feat/<spec>`: the final PR's branch in spec-branch mode.
- A commit can't close such a task: `plan/ops/tick.ts:48`, `plan/record-tick.ts:38`. Evidence needs a date, link, path or code span (`core/checkbox.ts:4`).
- `spec.ts launch` for a Claude session only opens a terminal (`commands/launch.ts`, `openerFor`).
- Unfinished phases are offered again by themselves (`crew/closed-work.ts:77`). An attempt whose commits can't be read isn't counted (`crew/attempts.ts:8`).
- `references/worker.md:17` parks "anything outward or irreversible", which is most setup. `references/without-code.md` already describes a crew worker without code.
- The cloud brief says "Build phase" (`crew/cloud-brief.ts:50`), and `cloud-worker.md` asks for a first failing test.
- `crew/read-landed-work.ts:111` calls every phase without code shipped.
- `crew/completion.ts:75` already lets open setup without a gate outlast a delivery.

## Verified by running

Harness: `tests/cloud-lane.ts` (real Git, fake cloud) with phase 2 as check or setup and a code phase 3 that needs it.

| Variant | Result |
|---|---|
| Today | refused |
| Four refusals removed | `PR group C has no branch`, or `default` without `pr:` |
| Plus a lane for phases with `pr:` | starts, then `2.1 could not be ticked (Phase 2 is a task phase …)` |
| Plus commits close these tasks | finishes. But "a second sender keeps old proof …" and "a task that became a release check …" fail |
| Lanes counted as shipping by default | "open setup can outlast delivery …" and three more delivery tests fail |
| Lane by default, never ships, evidence text instead of a commit | finishes for check and setup, and phase 3 is ready |
| The same, merged into the shared branch | the release check answers `reconcile`: "nobody recorded who brought it in" |
| The same, only documents leave | the note is on main, the extra file stays on the lane |

- The last variant changed about 30 lines. Of 766 related tests 5 failed. One expects today's refusal. The others came from writing the lane into `edges.pr`, which the board, `phase set` and cycle checks read. So the lane needs a lookup of its own.
- `crew launch` without `--cloud` reached `claude --bg` for a setup phase in `tests/lane-world.ts`.
- In a real spec, script files that an uncontrolled session committed to the shared branch are "nobody recorded who brought it in" for `checkRelease`.

## Council

Four seats without our proposal: Linus Torvalds, a flight-software engineer, an agent-experience engineer, a founder who runs crews. All chose an ordinary worker with its own branch that never ships.

- Adopted: look first after a break, save the intent before an outside change, authorise what the phase names, count tries that can't be read, separate short cloud text, one table of kind × place in one rules file.
- `Spec-Evidence: <task id> <what was seen>` as the cloud note, apart from `Spec-Task` (two seats).
- Not adopted: setup never in the cloud (two seats). It may go when named, because Anton asked for the cloud wherever nothing prevents it.
- Not adopted: setup gates never pass by themselves. `crew.self-approve` stays the project's choice.
- Not adopted: the name "errands", and moving a design phase to crews.

## Still open

- Where a lane's folder and branch name come from, for the board, `trees place`, claims, pick keys and pruning alike.
- The base of a check that needs unmerged code.
- What becomes of the lane's branch and folder when the phase ends.
- The path of a cloud report without landing on a shared branch (`crew/actions/carry-cloud.ts`, `crew/rules/cloud-report.ts`).
- How `launch` knows that the asker is an overseer whose crew can run the phase.
- What older plugin versions do with such workers.
