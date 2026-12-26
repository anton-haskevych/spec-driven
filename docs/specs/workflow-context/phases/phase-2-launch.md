# Phase 2 — Give each launched session one clear job

**Goal:** Remove the conflicting first message and distinguish a launch from a completed job.

**Outcome:** Choosing review opens one independent panel lead who knows to bring in the council and all five specialists.

**Files to touch:**
- skills/spec/tools/launch/open-chat.ts and skills/spec/native-entry.md
- skills/spec/review.md and skills/spec/crew-brief.md
- skills/spec/tools/crew/start-request.ts and skills/spec/tools/runtime/codex/personas.ts
- skills/spec/tools/tests/{launch-command,worker-start-requests,codex-review}.test.ts

## Implementation guidance

Start with the captured first message through launchCommand. Suggested replacement: “Lead this review here. Run the persona council first, then delegate to all five specialists. Do not open another top-level review chat.” Retain separate blocks for user guidance and author context. Keep the sequence and verification details in the guide. Distinguish the author's duty to pass on the link and observe where supported from the lead's duty to finish. A transient interruption warrants inspecting the original chat. It cannot by itself authorize a duplicate.

Trace interactive launches, assigned workers, PR babysitters and overseer rotation through their actual callers. Preserve exact assignment headers, target, hold, package path, permissions and revision. Keep existing correct briefs. The successor consults the crew briefing before acting. The departing owner continues until transfer is confirmed.

Exercise the numbered choice in the disposable scenario in technical.md. Use limited slots and cover a missing report without inventing evidence. Separate first-message tests, observed behavior and publication results.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
