# Preflight: phase 5, cloud starts send first

Paths are relative to `skills/spec/tools/`. Inputs: the phase, the recon beside this note, `principles.md`.

## Findings that change the plan

1. **"What was sent" needs no list.** Ids only grow (`hub/schema.ts:57`), so one number says it: the last change that was there when the start began. Rows above it don't count.
2. **The number must outlive the process.** A local worker claims in another process (`commands/take-claim.ts:103`). `LaunchFacts` already goes there, to publish and to the cut. Nothing new is stored.
3. **`verifyStart` compares two different plans for local workers** (recon, *What else sees a change*). Hash the published plan at placement.
4. **`aboutSpec` misses cards** (`plan/send-first.ts:12`), the hold counts them (`crew/publication.ts:29`). The new step uses `affectsSpec`. What can't be identified is sent too.
5. **A full crew would wait for nothing.** Workers tick all the time, and each overseer tick would then wait up to 25 s. Send only when the crew has room here or in the cloud, or somebody is on the way to the cloud.
6. **Merging main always also merges origin's lane** (`prepare-cloud-branch.ts:42` skips both today without sources). That is right: the lane is pushed without force right after.
7. **The refusal for missing text comes before the claim too** (`commands/crew/cloud-objection.ts:39`). Both places have to change, or a tick never sends the phase.
8. **`phase add` writes a template at once.** Published or here, it says nothing. An untouched template counts as no text, so a filled one elsewhere is found.

## Canon against the plan

- **Dependency direction.** The step that sends lives in `commands/crew/` and is called by `crew-board.ts`, `launch-worker.ts` and `message-worker.ts`. `verifyStart` and `selectWork` get a number and stay without network, so preview keeps its reach.
- **SRP.** `publication` still judges rows. Which rows count is decided by whoever asks: strict (completion, release), up to a number (a start), only stuck ones (preview).
- **Strict by default.** Without a number everything counts, as for workers an older version launched.
- **One brief.** The text is resolved in one place and handed to `plans.state` as a reader. `cloudBrief` doesn't learn where it came from.

## Guards

`cloud-launch.git.test.ts` runs in no routine gate, so `verify` can't see the merge or the brief. The phase names it. `observation.test.ts` does observe the sender's reach.

## Amended plan

1. `commands/crew/send-before-start.ts`: `sendBeforeStart(root, deps, spec?, phase?)` notes the last id, sends what affects the spec and the specs its waits name (all changes for the whole board's crew), waits with `sendFirst` for ids up to it, and answers with the number. An unreadable hub answers nothing, so the strict question gives the reason.
2. `unpublishedPlan(…, counted)` with `observed`, `upTo` and `onlyStuck`. `selectWork` and `verifyStart` pass it on.
3. `LaunchFacts.sentUpTo`, filled through `Told`, read by `secondLook`, the cloud steps and `assignmentOf`. `placeWorker` hashes the published plan.
4. Tick: send before the read when there is room. Launch: before the first look. Wake-up: before its look. Preview: only stuck ones count.
5. `prepareCloudBranch(git, branch, { shared, main }, claim, facts)`: main always, not in `refs`. A conflict with main is kept as `conflicts` when `missingCode` is content, else refused with today's words. `branchBlock` tells the worker the files and to merge main first.
6. `briefFor`: the first written text of the start commit, the lane's folder, the overseer's folder, origin's main. Else a text made from the board that says the guidance isn't written yet. `blockedThere` asks `briefFor` when the board's reading has no text.
7. `wordsOfStopped` moves out of `crew-board.ts` first, so it stays under 250 lines.

Tests as in the recon. Each new premise is an existing case turned around where there is one.

## Defaults applied

- A crew without room doesn't send.
- A change of this very phase that lands between pick and start still stops it, as the spec says.
- A producer finished by a tick saved after the sending can be picked and refused once. The next tick sends it.
- `aboutSpec` stays for export, prune and hand-offs.

## Forks for you

None.
