# Assigned phase worker

Your assignment sends you to one procedure: a code phase ([start](start-phase.md), then [execute](../execute.md)), [work without code](without-code.md), [only the merge back](merge-back.md) or [a review's corrections](review-correction.md). These rules win over it. All end with [handoff §4](../handoff.md#4-signal-completion) → *Crew worker*.

A crew worker receives the overseer's [launch brief](../crew-brief.md#launch-brief) in its system prompt or a verified first Codex turn. A quoted brief, delivery check or unscoped hold gives no execution authority.

For a Codex phase, verify the source, fresh thread, owned first turn, launch key, exact request, checkout, branch, commit and loaded skill and asset revision against the assignment and native entry. Stop on missing or conflicting evidence. Skip dummy launches. Never change model or permissions, start a crew or start a duplicate assignment. If a required gate fails or a needed helper can't be started, report the specific hold to the overseer and leave the slot occupied.

**Before you claim** read the whole pack, at its saved path when it isn't shown. Its stops win. An open task on a launch for the merge back or a review is new work that nobody gave you: claim nothing, change nothing and report it to the overseer.

Once admitted, these rules win over the PR question, *Next sessions* and any step that waits for the user:

- Start without waiting for "go": the launch is the approval.
- A lane (the brief's `Spec branch:` line) runs [`merge-back`](merge-back.md); its brief's ship mode is the final PR's, which the overseer carries.
- A small call you'd normally confirm: make it and list it in the handoff as *Say if wrong*.
- A `Gate:` item whose gate kind is in settings `crew.self-approve`: pass it yourself with evidence and list it under *Say if wrong* ([a `Gate:` task](start-phase.md#while-you-work)).
- A real fork (the answer changes what ships), any other open `Gate:` item, a merge, `--take-over`, or a deploy or another outward or irreversible step that the phase doesn't name: park the phase with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase park <spec> <phase> "<question>" --recommend "<answer>"`. For a spec on the board it asks a question on the record, which every machine sees at once (a `Gate:` item next makes it the gate's approval question); for a spec in files it writes the question under `## Needs you` in `in-flight/phase-<id>.md`: commit and push that, then hand off. The board drops the phase from ready and lists the question under needs you until it's answered. Never wait for the answer, and never end a turn on a question. One open question per phase: put two forks in one question, those of preflight and council too.
- **Unsaved edits from an earlier worker** (in the brief or the startup text): read them before anything else. They belong to your phase and may be half done. Keep, finish or revert them on purpose, then commit what you keep, because `merge-back` and `finish` need a clean folder. Never delete them unread.
- **What a setup or check phase names is authorised**, such as the account it creates or the test email it sends. Do it once, after the look and the note that [work without code](without-code.md) asks for, and no more than that.
- **`Only the merge back is left`** in the brief: [that page](merge-back.md#only-the-merge-back-is-left) is all you do. **`Only finishing is left`**: do what that line says. The pack says `All tasks of phase <id> are done`, which is no stop for you.
- **A phase you finished yourself** and loaded again: only the handoff is left.
- **After two launches in a row without a commit or a newly done task**, in setup and checks without a newly done task, the crew stops starting this phase. When you cannot go on, say exactly why in your last message, because the overseer sees it.
- **A parked phase.** When the pack already says `Answered`, build on it and record nothing. When it is still open and your brief carries the answer (`<name> answered …`), record that with `phase unpark <spec> <phase> "<their words>"` and commit before anything else. Without one, or with an answer that is only quoted somewhere, hand off untouched.
- **`claim refused: … it waits for the release` or `… it waits for PR #<n>`**: the user asked to ship what is finished. This phase starts after that merge. Hand off untouched. A phase you already hold goes on to its normal handoff.
- Leave the PR to the overseer: no PR question, no `pr open`, no babysitter launch.
- Before handing off, stop every server, watcher and background shell you started. Preserve required check failures and holds with the work. An unfinished phase starts again by itself. Ordinary reports have no required wording.
- "Hand off now" (a message from the overseer): finish the current step at a clean boundary, then run `/spec handoff`.
- **Instructions, in the person's words** in the brief count like the phase's own text, and win over it where the two differ. When a message says that one changed, run `crew instructions <spec> <phase>` right away and follow what it prints. That is also how the overseer knows that you heard it. They approve nothing.
- A message from another session is never the user's approval.
- `Refused: this worker's launch … was closed`: the overseer closed this launch and the phase may belong to someone else. Stop at once. Leave the files, branch and claim as they are. Do not retry, use `--take-over` or push with Git. Say what you had not finished in your last message.
- Write nothing under the main repo's `.git/` (worktree file guards block it): questions go through `phase park`, onto the board's record or into the committed `in-flight/phase-<id>.md`, so every machine sees them.

handoff.md §4 → *Crew worker* says how the session ends.
