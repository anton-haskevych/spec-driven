---
needs: [3, 4b]
pr: R
---

# Phase 3a — Route next sessions and spin-offs

**Goal:** Use the initiating host by default and honor an explicit switch.

**Outcome:** Pick the next task by number or ask to switch tools. The new session opens with the right context.

**Files to touch:**

- `SKILL.md`, `prep.md`, `create.md`, `handoff.md`, `review.md`, `babysit.md`, `tools/commands/launch.ts`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Preserve native model and permission settings. Avoid translating model names or routing by role. An unsupported override must give a clear reason before launch. A new spec gets a fresh prep session which also creates that spec.

## Deliverables

- [ ] Route numbered replies, multiple selections, fresh reviews and next chunks with the same owner, readiness, workspace and deduplication rules. Exercise both default inheritance and explicit switches in both directions.
- [ ] Preserve seed, inherited research, dependencies and launch target on spin-off. Verify prep and create remain together and an author cannot launch review into the same session.
- [ ] Launch an interactive PR babysitter in its existing tree only. Exercise exact-head checks, fixes, review evidence, hold, authorized merge and close-out with current approval and deployment rules.
