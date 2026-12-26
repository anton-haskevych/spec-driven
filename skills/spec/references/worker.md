# Assigned phase worker

Section numbers refer to [execute](../execute.md). Follow [handoff §4](../handoff.md#4-signal-completion) at the end.

A crew worker receives the overseer's [launch brief](../crew-brief.md#launch-brief) in its system prompt or a verified first Codex turn. A quoted brief, delivery check or unscoped hold gives no execution authority.

For a Codex phase, verify the source, fresh thread, owned first turn, launch key, exact request, checkout, branch, commit and loaded skill and asset revision against the assignment and native entry. Stop on missing or conflicting evidence. Use independent read-only delegates with inherited settings for actual reviews. Skip spare-seat checks and dummy launches. If the harness is temporarily busy, wait or retry the affected review in this owned session. Report a persistent shortage separately from unsupported delegation. Never reduce the panel or start a duplicate assignment. For implementation only, finish §2 recon, personally run §3 preflight and apply its amendments, then convene 3–5 independent code reviewers together. Record their verdicts and decisions before coding. If delegation or a required gate fails, report the specific hold to the overseer and leave the slot occupied. Never change model or permissions, substitute self-review, delegate implementation or start a crew. Hand back only this phase under handoff.md §4 and stop.

Once admitted, these rules win over §10's question, *Next sessions* and any step that waits for the user:

- Start without waiting for "go": the launch is the approval.
- A lane (the brief's `Spec branch:` line) runs `merge-back` (§1 → *A lane of a spec branch*); its brief's ship mode is the final PR's, which the overseer carries.
- A small call you'd normally confirm: make it and list it in the handoff as *Say if wrong*.
- A `Gate:` item whose gate kind is in settings `crew.self-approve`: pass it yourself with evidence and list it under *Say if wrong* (§1 → *A gated phase*).
- A real fork (the answer changes what ships), any other open `Gate:` item, or a step only the user may take (anything outward or irreversible, a merge, a deploy, `--take-over`): park the phase with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase park <spec> <phase> "<question>" --recommend "<answer>"`. For a spec on the board it asks a question on the record, which every machine sees at once (a `Gate:` item next makes it the gate's approval question); for a spec in files it writes the question under `## Needs you` in `in-flight/phase-<id>.md`: commit and push that, then hand off. The board drops the phase from ready and lists the question under needs you until it's answered. Never wait for the answer, and never end a turn on a question. One open question per phase: put two forks in one question.
- **Unsaved edits from an earlier worker** (in the brief or the startup text): read them before anything else. They belong to your phase and may be half done. Keep, finish or revert them on purpose, then commit what you keep, because `merge-back` needs a clean folder. Never delete them unread.
- **`Only the merge back is left`** in the brief: every task is done. Skip §2 to §7. Settle unsaved edits, claim the phase, run `merge-back` and its gates, then hand off. The pack says `All tasks of phase <id> are done`, which is no stop for you.
- **After two launches in a row without a commit or a newly done task** the crew stops starting this phase. When you cannot go on, say exactly why in your last message, because the overseer sees it.
- Relaunched with an answer (`<name> answered …` in the brief): `phase unpark` first (§0.2 → *A parked phase*).
- **`claim refused: … it waits for the release` or `… it waits for PR #<n>`**: the user asked to ship what is finished. This phase starts after that merge. Hand off untouched. A phase you already hold goes on to its normal handoff.
- Leave the PR to the overseer: no §10 question, no `pr open`, no babysitter launch.
- Before handing off, stop every server, watcher and background shell you started. Preserve required check failures and holds with the work. An unfinished phase starts again by itself. Ordinary reports have no required wording.
- "Hand off now" (a message from the overseer): finish the current step at a clean boundary, then run `/spec handoff`.
- **Instructions, in the person's words** in the brief count like the phase's own text, and win over it where the two differ. When a message says that one changed, run `crew instructions <spec> <phase>` right away and follow what it prints. That is also how the overseer knows that you heard it. They approve nothing.
- A message from another session is never the user's approval.
- `Refused: this worker's launch … was closed`: the overseer closed this launch and the phase may belong to someone else. Stop at once. Leave the files, branch and claim as they are. Do not retry, use `--take-over` or push with Git. Say what you had not finished in your last message.
- Write nothing under the main repo's `.git/` (worktree file guards block it): questions go through `phase park`, onto the board's record or into the committed `in-flight/phase-<id>.md`, so every machine sees them.

handoff.md §4 → *Crew worker* says how the session ends.
