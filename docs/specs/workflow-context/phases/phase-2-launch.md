# Phase 2 — Give each launched session one clear job

**Goal:** Remove the conflicting first message and distinguish a launch from a completed job.

**Outcome:** Choosing review opens one independent panel lead who knows to bring in the council and all five specialists.

**Files to touch:**
- skills/spec/tools/launch/open-chat.ts and skills/spec/native-entry.md
- skills/spec/{SKILL,create,review,crew-brief,oversee-crew}.md
- skills/spec/tools/crew/{brief,prepare-worker,start-request,message-text}.ts and skills/spec/tools/runtime/codex/personas.ts
- skills/spec/babysit.md and skills/spec/tools/tests/{launch-command,crew-brief,worker-start-requests,codex-first-message,codex-review}.test.ts

## Implementation guidance

Start with the captured first message through launchCommand. Suggested replacement: “Lead this review here. Run the persona council first, then delegate to all five specialists. Do not open another top-level review chat.” Retain separate blocks for user guidance and author context. Keep the sequence and verification details in the guide. Distinguish the author's duty to pass on the link and observe where supported from the lead's duty to finish. A transient interruption warrants inspecting the original chat. It cannot by itself authorize a duplicate.

Route create's review row, Next sessions and the author exception through the same sender rule. B owns those lines, A owns the Tools catalog and direct topic links. Keep both changes independently usable. On Codex test the normal choice with and without multi-line guidance. On Claude retain the slash command and report launch delivery only. Never add prose to a Claude successor prompt that could be recorded as a person's instruction.

Trace interactive launches, assigned workers, PR babysitters and overseer rotation through their actual callers. Preserve exact assignment headers, target, hold, package path, permissions and revision. Keep existing correct briefs. Contrast a successful rotation with one that fails while the original owner still directs the crew. Separately check explicit handoff leaves a paused crew without an owner. Follow the live briefing on arrival.

Pass each Codex `--prompt=<value>` and `--context=<value>` as one literal shell-safe argument. A leading dash can be parsed as an option when separate. Exercise bullets, apostrophes and literal `$HOME` through the documented sender and compare the received blocks. Keep the existing parser.

Use the existing phase versus PR-group distinction in the generated brief and native assigned entry. Only phase workers leave the PR to the overseer. Route babysitters to babysit rules, including checks before opening, the existing-PR exception, and stopping at green with the hold label. A sitter recovering an interrupted wait keeps the original claim, timeline and hold. After an explicit stop and release, follow babysit §4 for an authorized restart with a fresh clock. The hold still applies. Preserve historical first-turn verification and the position of the assignment line.

Exercise the numbered choice in the disposable scenario in technical.md. Use limited slots. Separately model a missing report. Credit actual reporting roles in the saved review and name gaps there, in the final reply and in any author follow-up. Retain findings and report board discrepancies without changing readiness. Separate first-message tests, observed behavior and publication results.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
