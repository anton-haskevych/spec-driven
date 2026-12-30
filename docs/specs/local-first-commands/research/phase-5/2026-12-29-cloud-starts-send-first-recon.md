# Recon: phase 5, all three tasks

Two explorers, one wave, checked against the code. Nothing was run. Paths are relative to `skills/spec/tools/`.

## Seam

**Unsent changes.** `unpublishedPlan` (`crew/worker-progress.ts:16`) → `publication` (`crew/publication.ts:25`). Asked by `publishedWork` (`commands/crew/tick-selection.ts:157`: tick, first look, second look, preview) and by `verifyStart` (`crew/verify-start.ts:84`: cloud publish, cloud cut, `claim take` of an assigned worker). `completion.ts:98` and `read-release-contents.ts:66` use it too and stay strict.

- Tick: `crewPass` → `choose` (`crew-board.ts:111`) → board read → `initialPicks`. Named launch: `launchNamed` → `firstLook`. Both then `secondLook`. A woken worker (`message-worker.ts:69`) goes straight to `secondLook`.
- `sendFirst` (`plan/send-first.ts:16`) → `letLeave` (`record/changes-here.ts:106`): starts the sender, polls up to 25 s, returns at once for denied, held or a silent remote. It applies its filter to live rows, so a matching change saved during the wait extends it.
- Unsent ids are `AUTOINCREMENT` (`hub/schema.ts:57`): a later change always has a higher id.
- `Worker.launch` (`LaunchFacts`, JSON in the hub) reaches cloud steps and, through `assignmentOf`, `claim take`. An unknown key is ignored by the reader here.

**What else sees a change.** `StartFacts.progress` hashes the published phase with its questions, so a change of this very phase that lands stops the start. That is wanted. `placeWorker` (`crew/prepare-worker.ts:53`) hashes the plan with unsent changes laid over it, and `verifyStart` compares that with the published one. An unsent change of this phase makes them differ without anything having landed.

A direct session's claim compares published with published (`claims/world.ts:127`) and is not held by unsent changes.

**Main.** `publishPhase` (`commands/crew/cloud-steps.ts:79`) gives main only with a shared branch or a merging producer. `prepareCloudBranch` pins every source in `refs`, and `changedRefs` compares them there and at the cut. `mergeSource` refuses any conflict. Whether main's code is needed is `missingCode` (`crew/required-code.ts:6`).

**Phase text.** Missing text refuses in `briefFor` (`cloud-steps.ts:145`, after the claim) and in `cloudPhaseObjection` (`crew/cloud-brief.ts:80`), which `blockedThere` asks before anything is taken. `plans.state(folder, read)` takes another reader. `cloud: false` stands only in the file.

## Reuse

`letLeave`, `affectsSpec` (`close/board.ts:39`, the predicate of the hold, counts cards), `LaunchFacts`, the replaceable reader of `plans.state`, `phases/template.ts`.

## Tests

First test: a change saved between the claim and the cut. `dependent-cloud.ts:46` has the runner wrapper, `saveUnsent` (`tests/unsent-fixture.ts`) saves in the same hub. Command `bun test ./skills/spec/tools/tests/cloud-launch.git.test.ts -t "saved"`. Expected failure: nothing sent, `unpublished board change`.

Then `assigned-claim.test.ts` (local claim, fast), `start-evidence.test.ts` (tick and named launch), `close-board.test.ts` (which rows count), `observation.test.ts:184` (preview, premise changes). Main: `cloud-launch.git.test.ts` conflict case (`:82`) and `:208` change their premise, `changeAtCut` gets a variant for main. Text: `:105` changes its premise. Real Git is needed for ancestry, the pushed base and the checkout. The file is on the allowlist.

## Obstacles

- `crew-board.ts` and `cloud-launch.git.test.ts` have 249 lines.
- `preview-crew` must not reach the sender (`observation.test.ts:24`), and it shares `tick-selection.ts`. So that file can't import the new step.
- `crewInHub` has no origin, so sending in a fast test needs `seams.recordPorts`.
