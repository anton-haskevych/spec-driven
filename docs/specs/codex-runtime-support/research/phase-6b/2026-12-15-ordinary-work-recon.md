# Phase 6b · Ordinary review and continuation

Read-only exploration at `f70d87a3`. Two waves, two explorers per wave. Paths below are relative to `skills/spec/tools/` unless stated otherwise. No implementation or test runs.

## The seam

1. **Resume where work stopped.** `runtime/codex/ordinary-context.ts:35–49,75–108` selects a single source. When the checked-out default branch is behind and the spec changed, the cached tip excludes local edits. The warning says so. `context/packs.ts:80–94` renders the selected state's notes and next task. A note saved only in a different worktree is invisible in that pack. The risk is repeating work, not a deleted file.
2. **Protect an interrupted handoff.** `../handoff.md:157–180` separates send, close and release. `close/verdict.ts:61–85` already checks local work and publication. `claims/remote-take.ts:61–73` can report offline on read or delete. `commands/claim.ts:185–198` removes local ownership in that case and prints a local-only warning. A session that previously mirrored its claim can lose its local evidence while the remote outcome remains unknown.
3. **Review the actual tasks.** `../review.md:17–36,303–313` expects sync first and permits task corrections. `runtime/codex/ordinary-context.ts:75–101` resolves the local spec before that sync. An older reader without the plan can stop there. For joined plans `../SKILL.md:181–183` identifies the detailed task read. `runtime/codex/ordinary-work.ts:45–53` excludes that read for review even though edits are permitted. `commands/context.ts:145–148` gives review an orientation summary. Existing persona selection is in `runtime/codex/personas.ts:6–48`.
4. **Keep questions with the selected task.** Compare `runtime/codex/ordinary-work.ts:52–58,98–107` with `commands/question.ts:15–29`. Phase actions check the selected phase and conflicting local holder. The question route checks only the spec before reaching the same park and unpark operations. ID answers use `commands/question/answer.ts:15–26`.

## Reuse and limits

- `workspaces/changes.ts:25–51,58–89` can identify changed specs and tree-wide work. Tree-wide counts cannot establish which note or commit belongs to a phase. `context/board-lines.ts:10–17` already exposes freshness and queued changes for joined plans. Do not import every old copy or fetch during local resume.
- `plan/record-plan.ts:23–32` previews an intent and replans at the tip. `plan/ops/task.ts:11–20` detects a completed task and an identical edit. This alone does not compare with the wording the reviewer saw. Check for a competing edit before claiming safe correction.
- `tests/ordinary-planning.ts:104–139` supplies a published plan and a reader. `tests/ordinary-commands.ts:24–58` exercises public commands but reads the note in the same checkout under the same identity. `tests/packaged-entry-fixture.ts:36–71` varies identity but fixes the checkout. `tests/context-fixture.ts:18–21` has one open task. The existing test completes it before saving the note.

## First behavioral check

Extend the existing ordinary aliases case locally with a second unfinished item. Leave a note and progress in the working tree for that phase, interrupt publication and resume from main with another identity. Expect a specific indication of pending work and its location. After a verified send, expect the exact note and remaining item without replaying the finished task. First command to try from the repository root is `bun test skills/spec/tools/tests/codex-packaged-entry.git.test.ts -t 'ordinary aliases'`. No live Claude calls.

Keep the first failing assertion about what the next reader can see. Use real disposable Git for the two checkouts. Use the existing remote double for a lost reply. `tests/ordinary-commands.ts` has 59 lines, `commands/claim.ts` 224 and `tests/claim-command.git.test.ts` 240. Keep orchestration out of the last file. Avoid a new end-to-end harness.
