# Phase 7: recon (2026-12-30)

Two readers, nothing was run. Paths are under `skills/spec/tools/` unless they start with another folder.

## The seam

- **By itself:** `crew tick` → `initialPicks` (`commands/crew/cloud-moves.ts`) → `placing` with `whyHere` (`commands/crew/cloud-filling.ts:60`), which asks `whyNoWorker` for `{ cloud, itself }` → `againstFilling` (`commands/crew/crew-board.ts:234`) → `cloudPhaseObjection` (`crew/cloud-brief.ts:77`), `{ cloud, named }`.
- **Named:** `crew launch … --cloud` → `startCheck` (`{ cloud, named }`) → `cloudObjection` → the same `cloudPhaseObjection`.
- **Both:** `cloudSteps` (`commands/crew/cloud-steps.ts`): claim, publish (`prepareCloudBranch`), brief (`briefFor` → `cloudBrief`), cut. The branch is `work/<spec>/<phase>`, and the way home exists since phase 6.

## What opening the column alone would do wrong

1. **Setup begun in the cloud comes back here.** The picker counts going on as named (`crew/pick.ts:120`), `whyHere` always asks "by itself" and before it looks at the history. `technical.md` says that going on counts as named.
2. **The reason is false.** Every `named` answer says "it looks at what a release brings" (`ready/who-runs.ts:46`), and its command lacks `--cloud`.
3. **A check that waits for a release** may go by itself when only the cloud is asked: `answerFor` changes the `here` column alone.
4. **A shared branch that origin no longer has** stops the start (`crew/prepare-cloud-branch.ts:50`). Here the folder falls back to the default branch (`trees/place.ts`, `pinnedBase`).
5. **Facts that a local setup or check worker gets and the cloud text lacks:** somebody was here before (`wasBegunBefore`), needed code on another branch (`neededCodeNotes`), documents leave and other files stay.
6. **The rest of the text is for code too**, beside `cloud-worker.md`: the first line, "A commit finishes one", *Checks*, the merge checks, the merge of the shared branch, `principles.md`.

## Rules the short text has to match (`crew/rules/cloud-report.ts`)

One `Spec-Evidence: <id>` per commit and nothing else in it. The body is the evidence, the subject isn't. A question carries none. The newest one counts. "Done" needs a body and every open task named. `Spec-Task` is refused. Only the last commit's body and unticked evidence reach whoever goes on as a hand-off note, but all commits are on the phase's branch.

## Reuse

- `cloudLane(false, false, { work, hasShared })` (`tests/cloud-lane.ts`) launches through the real command and tick, and keeps the prompt. It reads the wrong branch for these phases (`:138`). `tests/cloud-evidence-home.ts` skips the launch today and can use it.
- `wasBegunBefore`, `neededCodeNotes` are there to call.

## Testing estimate

First test: `tests/who-runs.test.ts`, the table for the cloud: by itself code and check, named also setup, none with `cloud: false`, a release check only when named. `bun test ./skills/spec/tools/tests/who-runs.test.ts` fails with `["code"]`.

Tests that pin today's answers: `who-runs`, `crew-setup-and-check:84`, `cloud-filling:47`, the examples in `record-tick.git:220` (241 lines, cap 250), the order in `cloud-brief:65`. `scripts/phase-tests.ts:32` doesn't match the new files. `cloud-steps.ts` has 156 lines, no file nears the cap otherwise.
