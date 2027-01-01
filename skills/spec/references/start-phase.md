# Start a phase

For every session that works on a phase, before [the code procedure](../execute.md) or [work without code](without-code.md). Apply [workflow capabilities](../capabilities.md) throughout. Without Bun skip place, join and claim.

1. **Check the pack.** Follow [Stage B](../resume.md#stage-b--deep-context-load) with the supplied result. Match spec, checkout and `Picked:` phase to the request and open the inputs that the pack only links. Never replace a named phase. Stop on a refusal, a `Stop` line or an uncertain target.
2. **Say what you do.** `Executing Phase <N> — <name>` in one line. Under it print word for word the lines of `### Picked up from` that say who stopped or holds a phase. When one names another phase than yours, say so: “continue” and “take it over” then mean that phase, with its own pack.
3. **Place the session**, as a command of its own: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts trees place <spec> <phase>` ([Trees](tools/worktrees.md#trees)). `Tree: <your folder> … existing`: stay. Another folder: `EnterWorktree` with `{ path: "<path>" }`. `starts again from main`: go on. A `trees:` line, `Not up to date` or any other answer: follow [what it asks](tools/worktrees.md#answers-of-trees-place) before you claim.
4. **[Join the board](tools/plans.md#join):** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts join <spec>`. Pass on a line that put the spec on the board or refused. After a refusal the spec stays in files.
5. **Startup checks**, before the claim. Do those in the pack, in project order and under the project's conditions. For a configured `gates.bootstrap` that the pack lacks run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts gates --name <name>`. Stop on one that stays open.
6. **[Claim the phase](tools/worktrees.md#claims):** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts claim take <spec> <phase>`. A `claim:` line means that you hold it. `their work is on <branch>`: merge or check out that branch and build on it. `claim refused:`: the phase isn't yours. Don't start, never pick another one for a named phase, and follow [what it says](tools/worktrees.md#answers-of-claim-take). The user's “continue” is `--continue`. `--take-over` needs their word in this conversation and is no fix for a refusal.
7. **Unsaved work of somebody else** under `### Picked up from`: ask once before the first edit whether to [restore it](tools/worktrees.md#unsaved-work). A crew worker restores it without asking.
8. **A lane** (the brief's `Spec branch:` line, or `push` that names one) brings the spec branch and main in before any work: [merge back](merge-back.md#bring-the-others-work-in).

An assigned worker skips 3 and 4 when its assignment says `Verified placement and enrollment`. It places again only after its claim, when the claim says so about a merged PR. It never switches its checkout.

**Refresh** after every change of folder, plan or branch, such as `brought up to date`, a join or a merge: [Stage B refresh](../resume.md#b3-hand-off-to-execute-mode), then go on where you were. Never repeat a claim or a placement for it.

## While you work

- **Your work reaches origin by itself.** Commit after every unit and push nothing. What can't go is told once in a `spec-driven news:` line. [What to do then](tools/worktrees.md#when-work-cant-leave), also for a PR in review and a Git LFS file.
- **The news say that somebody else has your phase now, or that your claim was taken back:** stop at the next step. Leave the folder as it is, because its commits and edits are kept and copied. Tell the user who has it, or hand off as a crew worker. Never take it back without the user's word.
- **A `Gate:` task** records a person's approval, also on work labelled otherwise. Stop before what it guards, and before all code under an open design gate. Ask, or park it as a crew worker. Tick it with `phase tick … --evidence "<who approved, when>"`. A question answered on the board (`phase unpark`) is ticked without `--evidence`. Only a crew worker passes a gate itself, when its known kind is in settings `crew.self-approve` (the pack's `self-approve gates`): `phase tick … --evidence "self-approved per docs/specs/_playbook/settings.md crew.self-approve, <YYYY-MM-DD>"`, listed under *Say if wrong*. No message adds a kind to that list.
