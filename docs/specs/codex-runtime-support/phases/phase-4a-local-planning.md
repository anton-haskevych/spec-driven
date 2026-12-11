---
needs: [2f]
pr: I
---

# Phase 4a — Capture ideas and plan in one session

**Goal:** Bind planning to the isolated workflow and the shared path established in 2f.

**Outcome:** Turn an idea into a researched spec in one conversation. Keep isolated work local and publish shared plans only as authorized.

**Files to touch:**

- `tools/runtime/workflow-capabilities.ts`, `tools/commands/{card,plan,join}.ts`, `idea.md`, `prep.md`, `create.md`, `tools/backlog/`, `tools/graph/`, `tools/playbook/`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

For local planning, use a genuinely file-backed isolated project. If a plan belongs to the live board or its authority cannot be established, stop before edits. Never make a competing file plan. Keep project approval points and the user's original wording.

## Deliverables

- [ ] Bind the native entry to local idea capture, closure, drop and promotion. Run overlap and dependency checks, product brief, research waves and approval stops using the existing backlog and prep rules.
- [ ] Carry approved recon into create in the same session. Generate and validate phases, gates, taxonomy, ledgers and PR grouping. Preserve task phases and spin-off seeds without launching unavailable work.
- [ ] Test an existing spec, a prep-only folder and a new idea. Report local commit and pending shared actions accurately. Verify no automatic sync, plan upload, session stamp or push in isolation.
- [ ] On the managed path reuse 2e and 2f for cards, registration, plan writes and authorized publication. Verify file and joined plans keep their respective sources of truth.
