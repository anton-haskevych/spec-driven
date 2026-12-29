---
work: code
code: true
---

# Phase 1 — Deliver a complete independent review

**Goal:** Deliver the whole review procedure through the existing startup path, with a short sender path for the author.

**Outcome:** A direct review and one chosen after creation both get the council question, five reviewer assignments and completion rules.

**Files to touch** (relative to `skills/spec/`)

- `review.md`, `references/specialists.md`, `SKILL.md`, `native-entry.md`, `../persona-council/SKILL.md`
- `tools/context/{overview,request}.ts`, `tools/{spec,codex}.ts`, `tools/runtime/codex/{entry,personas}.ts`, `tools/launch/open-chat.ts`
- `tools/runtime/package/{contents,candidate}.ts` and the existing selection in `../../scripts/phase-tests.ts` if new assets require it
- `tools/tests/{codex-entry,codex-review,launch-command,skill-hook-wiring,codex-candidate,workflow-parity}.test.ts`

## Implementation guidance

Start with the [paired review](../technical.md#how-to-prove-it). The old result identifies the guide but omits the actual council question. Capture that difference through the entry before changing the renderer. Use the same Markdown for direct, alias and numbered launches. Keep the selected guide pointer and the role assignment in the first message. Preserve the existing author exception.

Supply review sections 0 through 8 with the required specialist material and actual invocation details. Check the base question against the canonical source and the panel order independently. Give the council its normal default mode with the original guidance. Preserve selected project personas, the five distinct prompts, scheduling, required inputs and output contract. A helper never inherits the lead's write access.

Keep other modes on existing delivery until their phases land. Verify a long real guide with a fenced example, a missing required asset, an empty context pack, a refusal and a completed report. Show that the exact question reaches the lead before any optional reference read and that no background content masquerades as instructions. Separate what each host delivered from what each actually completed.

Use the [shared entry and evidence rules](../technical.md). Record actual outcomes separately for Codex and Claude Code.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
