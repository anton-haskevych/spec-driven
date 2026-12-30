# Merge back

A lane of a spec branch sends its work through `merge-back` only. It never creates or pushes another branch and never opens a PR, because the final PR carries the lane. Without a Git LFS file it never runs `spec.ts push` either.

## Only the merge back is left

Every task is done and only the commits are missing on the spec branch. Change no code beyond what a conflict or a gate of the merge needs.

1. Check that the pack says all tasks of your phase are done. An open task is new work: claim nothing, change nothing and report it.
2. Settle unsaved edits in the folder as your worker rules say.
3. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts claim take <spec> <phase>`. Stop on `claim refused:`.
4. Bring the others' work in, as below.
5. Hand off by [handoff §3](../handoff.md#3-commit) to §4. `finish` pushes the lane.

## Bring the others' work in

Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts merge-back <spec>`. `already holds`: go on. After `Merged …` refresh the pack, run each `Gate:` it prints that you may run, and commit the fixes. Resolve a conflict here so that both sides keep what they wanted, commit and run it again. Handoff does this once more at the end, and then `finish` runs `merge-back <spec> --push`.
