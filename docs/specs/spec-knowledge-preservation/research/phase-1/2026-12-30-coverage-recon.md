# Phase 1 recon: where a requested result can lose its task

One wave of two explorers plus a direct trace. Paths are relative to `skills/spec/tools/`. Main is `5b87755f2`. Nothing was run.

## The seam

A request such as `phase task alpha 2 --drop 2.1` goes `commands/phase/task.ts` → `plan/record-writer.ts:98` → `plan/record-plan.ts:30` (dry run) → `record/save-change.ts:73` (save, in the hub transaction) → later `record/next-group.ts:62,81` (send, on the board as it is then). Save and send both run `planChangePlan` (`plan/ops/change.ts:39`).

| Way in | Rule every version of it passes | Can lose the last label |
|---|---|---|
| Board `phase task` edit or drop | `planChangePlan`, at save and at send | yes |
| Board add, split, move, set | same | no, words and ids stay |
| `plan revise`, all on the board | `decideRevision` (`plan/revision/decision.ts:61`) at preview, save and send | yes, also across specs |
| `plan revise`, files or mixed | `decideRevision` through `prepareRevision`, checked again per tip in `save.ts:86` | yes |
| File `phase task` | `issuesIntroducedBy` (`phases/validate.ts:18`) | yes |
| `plan apply` | `commands/plan.ts:90`. A retry of a saved plan is recognised at `:97-100` | a declaration can start uncovered |
| Hand edit of Markdown | only the doctor afterwards | yes |
| tick, note, park, export, tidy, upgrade | no text change | no |

Facts that shape the work

- A send can skip a step whose task was finished meanwhile (`plan/revision/steps.ts:62`). A wording change that promised new coverage disappears while the rest lands.
- A refused `task` at send is only news, it is not kept (`record/change-kinds.ts:38`, `sync/send.ts:110`). The spec asks to keep it whole.
- Saved arguments are read strictly (`plan/plan-intents.ts:143`, `saved-revision.ts:37`). An older version moves a change with an unknown field to the displaced ones. `needsWriter` stops older versions first. `WRITER` is 8, no open branch uses 9.
- Fields that the `task` reader accepts are also accepted inside a draft of a revision (`plan/revision/changes.ts:13`).
- An all-board apply doesn't run `prepareRevision` again (`save.ts:64`), so a guide change after the preview goes unseen.
- Guides: `newestMain` gives the newest main known here without the network. No existing reader tells an old checkout from a deliberate removal. `editedHere` replaces whole files, so a declaration that main added is hidden when both sides edited the guide.
- `doctor/` never calls `planWriteProblem` (`plan/read-plans.ts:40`), which already names a banner without a record and a phase that can't be read. Without it coverage would report false gaps, because an unreadable phase is left out of the state.
- The hook after an edit blocks on errors only (`hooks/spec-file-check.ts:22`).
- `local-first-commands` and `overseer-recovery` already declare results. In the first one D1 and D4 have no task on purpose, and its prose mentions labels.

**Prototype `99c7ce661`:** the parser and the creation check can be reused. It compares formatted sentences, reads only the checkout's guide and has no check at send.

## Reuse

`linesOutsideFences`, `entryTasks`, `approvalTask`, `newestMain`, `committedText`, `recordPlanCommand`'s `saving`, `keep` in `Group.drop`, `planWriteProblem`.

## Testing estimate

- **First test:** `tests/plan-revision-saved.test.ts`. Two tasks carry `[D1]`. Drop one here, another computer drops the other, then send. Expect the board to keep the last one and the whole edit to be displaced. Command `bun test ./skills/spec/tools/tests/plan-revision-saved.test.ts -t "last task"`. It fails today because the drop lands.
- **Fixtures:** `offline()` gives save, landing from elsewhere, send. A guide on main that is newer than the checkout needs a small wrapper around the runner (`withCommits`).
- **Sizes:** `plan/plan-intents.ts` 239 and `hub/schema.ts` 252 lines. Keep additions there to single lines.
