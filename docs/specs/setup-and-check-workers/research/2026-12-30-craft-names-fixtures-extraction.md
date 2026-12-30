---
date: 2026-12-30
wave: 2
lens: craft
slug: names-fixtures-extraction
brief: product-brief.md
---

# Craft recon — names, fixtures, extraction

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Paths are under `skills/spec/tools/` unless they start with another folder.

## Placement

| New | Home and exemplar |
|---|---|
| Who runs a kind, where, and whether it ships | `core/work-kind.ts`, as a `Record<WorkKind, …>` like `crew/host-traits.ts:23`, so a new kind fails to compile |
| Phase to branch, folder, base and key | beside `pr/lane.ts` and `prTreeName` (`plan/docs/pr-doc.ts:56`). `prGroups` stays as it is |
| The evidence note | `crew/rules/cloud-report.ts` (`NAMES`, `NOTE_LINE`, `finishedTasks`, `doneAtTip`), `crew/read-cloud-branch.ts:6`, `cloud-worker.md` |
| Documents only | `shipAlone` in `crew/deliver-lane.ts`, other files from `pathsOutsideSpecDocs` (`publish/push.ts:52`) |
| The launch hint | `commands/launch.ts`, with `directs` from `crew/overseer/crews-of-chat.ts` |
| Counting tries | `crew/attempts.ts`, called in `crew/closed-work.ts` |
| Cloud text without code | a sibling of `cloud-worker.md`, loaded by `ownFile` (`crew/cloud-brief.ts`) and listed in `runtime/package/candidate.ts` |

House style: kebab-case files, named exports, `//` comments that say why, 7 to 180 lines. Rules stay pure through every import. Shared folders import neither `commands/` nor `hooks/`.

## Fixtures

- As they are: `phaseState`, `phaseDoc`, `specFixture`.
- `tests/lane-world.ts`: a `work` option that reaches `phaseState` and `phaseDoc`, no `pr` for these kinds, written evidence.
- `tests/cloud-lane.ts`: phase overrides, and the lane name and finishing note as parameters.
- `tests/simulator/plan.ts`: `work` is there. `queueOf` and `folderOf` need the own branch.
- New cases go into `attempts`, `cloud-report`, `cloud-brief`, `launch-command`, `pr-spec-layout`, `trees-naming`, `trees-placement-ports`, `trees-prune-rules`, `crew-tick-step`, `task-phases` and `tick` tests.
- Real Git: `REAL_GIT_CAP` is 69 and full. Extend `cloud-launch.git.test.ts` or `trees-place-joined.git.test.ts`.

## Extract

- The lookup replaces `edges.pr ?? DEFAULT_PR_GROUP` where these phases arrive: `board/tree-target.ts:25`, `trees/place.ts:99,148`, `crew/pick.ts:52,149`, `commands/crew/start-check.ts:97,164`, `crew/verify-start.ts:70`, `trees/prune-rules.ts:66`.
- Four refusals ask the kind: `commands/crew/start-check.ts:91`, `crew/pick.ts:121`, `crew/verify-start.ts:68`, `commands/crew/tick-selection.ts:219`.

**Don't extract:** `prGroups`, `specLayout`, `prGroupOf`, the display filters on `edges.pr`, the rules that a commit closes only code, `land-cloud.ts`.

## For create to decide

The branch name ("lane" already means a PR lane). The note's syntax, because `Spec-Task` splits at commas. Shared or copied cloud rules. The words that replace "task phase".
