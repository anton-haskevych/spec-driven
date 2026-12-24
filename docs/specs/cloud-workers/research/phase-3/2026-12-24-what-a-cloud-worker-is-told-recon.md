# Phase 3 recon: what a cloud worker is told (2026-12-24)

*Source of record, do not edit. Written by the first cloud worker that builds a phase, on 2.105.0. Paths under `skills/spec/tools/`.*

## The seam

- **Today a brief is data and a pointer.** `crew/prepare-worker.ts:75` (`writeBrief`) reads plan, layout and ship mode, `crew/brief.ts:20` renders
  about 12 lines, and the rules stay in `execute.md` → *Crew worker*. That works because the plugin runs beside the worker: `spec.ts context`
  gives it the phase, tasks, lessons, notes and gates.
- **A cloud worker has none of that.** This machine has no `/spec` skill (nothing under `~/.claude/plugins`). Everything the execute pack holds
  (`context/packs.ts:98`) has to be in the brief, or a file of the checkout that the brief names.
- **The caller comes in phase 4**: `crew/actions/launch-cloud.ts` places the folder, cuts the branch and gives the text to `claude --cloud <brief>`
  as the whole first message. It has `PlanSource`, the tree, the branch and the overseer's notes.
- **The reader exists**: `crew/rules/cloud-report.ts`. What the brief asks for has to be exactly what `readReport` accepts.

## Reuse

| Part | Exists | Fits |
|---|---|---|
| Phase, tasks with ids | `context/phase-block.ts` with `worker = true` | as it is: prose uncut, `- [ ] 3.2 …` from the board |
| Lessons of the spec | `context/ledger-block.ts` | as it is. File names in it are relative to the spec's folder |
| Lessons of the project for this phase's files | `projectLessonsBlock` in `context/packs.ts:175` | private, and its hint names `lessons recall`, which is not there |
| Hand-off notes and answered questions | `workerNotes`, `wholeNotes` in `context/in-flight.ts` | as it is. A phase that moved to the cloud, or starts again, has its answer only here |
| Checks | `loadSettings(tree).gates`, `loadGates(tree)` | `gates --name` can't be run there, so the lines have to be written out. `publish/merge-back-render.ts:17` picks the two gates after a merge |

## What this worker met that the plan doesn't say

1. **The clone is shallow**: 50 commits deep, 175 in all. A merge with a branch whose fork point is older says "refusing to merge unrelated
   histories", and `origin/HEAD` is not set. `git fetch --unshallow origin` fixes it in seconds.
2. **The session comes with instructions of its own** that name another branch (`claude/…`) and other push rules. The brief has to say it wins.
3. **Reading and thinking push nothing.** After 45 minutes without a push the overseer nudges, and 30 later it closes the launch. Recon,
   preflight and council of one phase can take that long.
4. **"Names the file in the checkout" works only in this repo.** Another project's checkout has no `execute.md`.
5. **`crew.self-approve`**: `execute.md` §3 lets a crew worker pass a gate itself with `phase tick`. `readReport` accepts no approval from a commit.

## Testing estimate

First test, `tests/cloud-brief.test.ts`: a phase with a done approval, two open tasks and lessons for this and another phase renders a brief that names the
branch, both open ids, only the lessons that apply, and the lines of the per-commit gate. Fails because the module doesn't exist. `phaseState` in
`tests/factories.ts` and `tests/tree.ts` are enough, no Git. A second one feeds the brief's own example commit to `readReport`, so the two
can't drift apart. Prose of `execute.md`: only that the section is there and reaches the brief.

`context/packs.ts` has 192 lines, `crew/prepare-worker.ts` 104. No file comes near 250.
