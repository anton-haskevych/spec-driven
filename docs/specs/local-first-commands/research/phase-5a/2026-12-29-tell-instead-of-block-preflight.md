# Preflight: phase 5a, all four tasks

Paths are relative to `skills/spec/tools/`. Recon is beside this file.

## Findings that change the plan

1. **The refusal is not the only block.** With it gone, a live claim still makes the push fail, because `revisionClaims` expects an absent ref (`claims/revision-claim.ts:16`). 6.4 and 6.5 have to land together or in the order 6.4, 6.5.
2. **"Hand off assigned phases first" is in `references/crew/dead-ends.md:9`,** not in `one-spec.md`.
3. **A cloud worker is told by nobody.** Hooks don't run for it, and an overseer who made the change hears nothing about it (`sessions/news-rules.ts:79`). So the save has to say who works there and who can't hear it. That is cheap: `readAssignments` already knows worker or claim, local or cloud (`plan/revision/assignments.ts:71`).
4. **A new field of `PhaseHeard` read naively makes false news** for every listener once, and again whenever an older version rewrote the row (`sessions/listeners.ts:78` replaces all of it). `pr` is left out when there is none, so absence can't mean unknown for a single field.
5. **`needs` in a stored row mixes three waits** (`sessions/board-now.ts:59`). Its meaning has to stay, because older versions compare it.
6. **News keeps digests and `planChanges` prints what it is given.** Reasons are printed (`plan/plan-diff.ts:99`), so a digest there would be shown to people.

## The canon against this unit

- **Policy and detail.** `plan-diff.ts` owns what counts as a change, for previews and news. `news-rules.ts` owns whom it concerns. `board-now.ts` turns the board into what is stored. That split stays.
- **Special Case.** One optional object holds all new facts. Absent means "this row doesn't know", so there is one rule and not one per field.
- **SRP.** `readAssignments` answers two questions today, who to show and who to block. Only the first is left, so its `from` argument and the origin half go.
- **Dead code.** `claims/revision-claim.ts`, `claims` of `pushTogether`, `claimsIfConnected`. `publishedRevision` stays.
- **Size.** `news-rules.ts` has 217 lines of 250.

## Amended plan

Unit 1 (6.4). Delete `claims/revision-claim.ts` and the `claims` option. `publish(git, docs, board?)` needs documents. `saveBoard` pushes through `port.push` when there are none.

Unit 2 (6.5, 5a.1). No refusal in `preview.ts`, no `warnings` refusal in `verify`. `readAssignments` reads the hub only. After a confirmed save, lines before the result say who works on a changed phase: `Phase 2 of alpha is worked on by <holder>. They hear it with their next step.` For a cloud worker: `Phase 2 of alpha runs in the cloud and hears no news there. Pass it on: crew message <id> "<what changed>"`. The caller's own phase is left out. When it can't be read, one line says so and the change stays saved.

Unit 3 (6.5). `PhaseHeard.plan?: { title, outcome (digest), work, gate?, needs, needsMerged, needsDeployed, sameFilesAs, why }`. `PhaseShape` gets title, outcome, work, gate. Compared only when both sides have `plan`, else as today with the merged `needs`. Texts: `phase 3 is called "X" now`, `phase 3 has another outcome` with its words, `phase 3 is check work now`, `phase 3 waits for a design approval now`. A line about the session's own phase ends with `Reread it and decide whether it changes your work.`

Unit 4. Simulator: changes that retitle, give another outcome, another kind, a gate, another sort of wait, shared files and a reason. A fact for each in `what-concerns.ts`, a pattern in `news-lines.ts`. Break the rule once to see it notice.

Unit 5 (6.8). `oversee-crew.md`: status is on the board, write whenever it helps. `dead-ends.md`: drop the hand-off sentence. `one-spec.md`: when a changed phase runs in the cloud, pass it on.

## First test

`tests/plan-revision.test.ts`, "a late assignment blocks a reviewed edit": turn it round. Hold phase 2 in the hub after the preview, apply, expect the new title on the board and the holder named in the answer. Fails today with `Cannot change assigned work`. The claim refs of `revisionFixture` have to be the same before and after.

## Defaults applied

- Outcome stored as a digest, the other new facts as text, because they are short and are printed.
- Retirement keeps saying "removed". `plan show` has the reason.
- A claim taken after a change still refuses that start when its picked phase changed. It has done nothing yet and the crew picks again.

## Forks for you

None.
