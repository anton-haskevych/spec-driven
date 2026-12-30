---
work: code
code: true
---

# Phase 5 — Deliver the remaining procedures across mode changes

**Goal:** Finish coverage and keep read-only replies, unresolved requests and stops unchanged.

**Outcome:** A change of job in the same conversation brings the right instructions without repeating work or approvals.

**Files to touch** (relative to `skills/spec/`)

- `SKILL.md`, `native-entry.md`, `resume.md`, `update.md`, `handoff.md`, `card.md`, `status.md`, `list.md`
- `tools/context/{overview,request}.ts`, `tools/commands/context.ts`, `tools/runtime/{codex/entry,package/contents,package/candidate}.ts`
- `tools/tests/{context-command,codex-entry,codex-invocation,skill-hook-wiring,workflow-parity}.test.ts`

## Implementation guidance

Use the registered guide and alias set for coverage, including idea mapping to card. Preserve questions as reads, explicit capture as one write, and the existing boundaries on editing or promoting a card. Distinguish a finished status or list from an ordinary request that still needs guidance. Compare local and published reads, warnings, JSON, raw commands and refusals exactly.

Exercise context-only resume, confirmed execution with existing Stage B inputs, and a bare name that resolves to independent review. Cover a ready row selecting another mode. Validate the destination's own reviewers even if prep already had bindings. Preserve the original phase hint, spec, revision, hold and user decisions. When the destination is unknown, supply routing help only.

Verify that handoff reuses update and issues a single report. Follow prep into create and author into review as separate cases. Check the number of dispatches, registrations, claims, writes and launches at their actual callers. Include a missing guide and a long response in the packaged candidate. Remove obsolete duplicate instructions only after both entry paths have coverage.

Use the [shared entry and evidence rules](../technical.md). Record actual outcomes separately for Codex and Claude Code.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
