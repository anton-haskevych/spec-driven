# Phase 5 — Supply the selected overview automatically

**Goal:** Deliver level 1 overviews from the selected package through the existing startup paths.

**Outcome:** Both apps show the right workflow essentials before background material without another user instruction.

**Files to touch:**
- skills/spec/SKILL.md and skills/spec/tools/{spec,codex}.ts
- skills/spec/tools/context/overview.ts (new) and skills/spec/tools/runtime/codex/{entry,personas}.ts
- skills/spec/tools/tests/{codex-entry,skill-hook-wiring,context-command,workflow-parity}.test.ts

## Implementation guidance

Keep dispatch and host access where they already live. Use the recognized mode, shared opening text and existing response. Preserve the distinction between initial skill loading and later raw tool use. In Claude keep the existing stdin quoting and no-Bun fallback. In Codex do not add a second context call for the overseer. Avoid a second checklist in persona bindings. Preserve the named persona paths and project override checks.

Test with real guides plus a small fixture containing decoy headings. Exercise direct and alias review, no pack, verbose taxonomy, a worker, a rotated overseer, an unresolved request, exact reports and a refusal. Use harmless isolated callers. Compare selected text, ordering and retained warnings. Repeat the normal numbered launch against this candidate to check end-to-end interaction with B. Keep unsupported host outcomes explicit.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
