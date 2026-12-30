# Shipping knowledge preservation

## Spec state

Phase 1 is retired and its PR #215 is closed without a merge. Four code phases are left, one small release per PR on `feat/spec-knowledge-preservation-pr-<group>`. B comes first. C, D and E wait for its merge and can then run side by side.

| PR | Needs on main | What it owns |
|---|---|---|
| B (#216) | Existing guides | Writing down the reasons, comparing the plan with the request, the fictional example |
| C | B | The integration architect's question |
| D | B | Reasons that go along with plan changes |
| E | B | The opening paragraph reaches the worker whole |

Cross-spec shared-file references document overlap. The ready calculation checks file conflicts within one plan only. This overseer checks the other crew's current branches before assigning shared edits and coordinates directly with its owner. Give one worker each overlapping section. If another worker is editing the same section, continue independent work and integrate that section after theirs lands. If already merged, start from the published version. Refresh package and release declarations and run the paired caller checks on the combined changes. No phase requires the whole sibling spec to finish.

## Pre-PR checks

- [ ] gate: pre-pr
