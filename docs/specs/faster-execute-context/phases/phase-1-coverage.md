---
needs: []
pr: A
---

# Phase 1 — Show what the context pack actually contains

**Goal:** Make every required gap visible without increasing the existing output limits.

**Outcome:** The agent can tell what it received and what it still needs. Shortened guidance takes a little more space to label and can no longer silently hide a decision.

**Files to touch:**
- `skills/spec/tools/context/packs.ts`, `skills/spec/tools/context/references.ts`, `skills/spec/tools/context/text.ts`
- `skills/spec/tools/context/in-flight.ts`, `skills/spec/tools/context/ledger-scope.ts`, `skills/spec/tools/playbook/render.ts` where the renderer needs existing selection results
- `skills/spec/tools/tests/context-rendering.test.ts`, `skills/spec/tools/tests/context-command.test.ts`, `skills/spec/tools/tests/context-in-flight.test.ts`
- `skills/spec/tools/commands/context.ts`, `skills/spec/tools/core/ledger-index.ts`, `skills/spec/tools/tests/ledger-index.test.ts`
- `skills/spec/tools/context/code-map.ts`, `skills/spec/tools/plan/phase-notes.ts`, `skills/spec/tools/tests/plan-state-source.test.ts`

## Implementation guidance

Start with the [reproduced ledger error](../research/2026-12-11-wave-1-context.md). Base the [four states](../technical.md#1-report-coverage-at-the-point-of-rendering) on the actual render decisions. Use the existing typed factories and in-memory reader. Keep matching, clipping and handoff decisions in one place each.

Exercise [recovery](../technical.md#recovery-when-a-section-overflows) with a first row larger than the ledger budget, a Markdown-link decision next to a recognized row, both forms of supersession and a long playbook hiding another one. Use the joined state fixture pattern in `skills/spec/tools/tests/plan-state-source.test.ts`. Put live tasks beyond character 8,000, contradict them in the local file and include a queued change. Assert the recovery source or explicit stop, including when no prose is available.

Use a short joined phase with conflicting file and record gates and self-approval for just one kind. Omit a named playbook behind a crowded doctor summary. Include a secondary code-map path alongside a direct match. Check missing stable references individually. Keep existing parser callers and standalone reports working.

For oversized notes, try a queued replacement, a merged answer and a questions-only note. Contrast the effective note with the local file and tracking ref. Reuse the in-memory overlay fixtures. Combine near-limit sections and check that recovery remains visible or the consumer detects incomplete delivery. Keep the original heavy fixture and its size assertion.

## Deliverables

- [ ] A phase-only overflow fixture reports omitted priority rows accurately, retains the required source or bounded fallback, and excludes superseded entries. Test mixed tags and unparsed rows.
- [ ] Full, partial, linked and missing inputs are distinguishable with actionable locations. Cover exact limits, one character over, omitted playbooks, absent optional files and an oversized handoff.
- [ ] The existing heavy pack stays under its tested limit. Rendering needs no extra disk reads. Status, Stage A and ordinary chat gain no deep loading.
