# Shipping knowledge preservation

## Spec state

Five code phases, one release per PR on `feat/spec-knowledge-preservation-pr-<group>`. Start A and B together after independent review. Prefer C, D and E in that order when slots are limited. For a named crew choose A through D to ship separately before layout freezes and keep E as the final group. A single combined release would strand the merge waits.

| PR | Needs on main | Owner and handoff |
|---|---|---|
| A | Existing plan writers | Structural checks and declaration format. Supply current reader and writer behavior to D. |
| B | Existing guides | Capture the reasoning and the fictional example. C, D and E use this entry format. |
| C | B | Existing integration architect checks the phase as a worker would. |
| D | A and B | Apply intent and reasoning together during revisions and handoff. |
| E | B | Use the same guidance in the actual local and remote worker inputs. |

The workflow-procedures crew owns procedure selection and packaging. A owns declaration rules in layout and B owns content in prep, create and templates. Compare both with its phase 4 and B's card guidance with its phase 5. C extends the panel shipped in its phase 1. D owns revision content in update and handoff alongside its phase 5. E owns facts in execution packs, remote briefs and resume alongside its phases 2, 3 and 5.

Cross-spec shared-file references document overlap. The ready calculation checks file conflicts within one plan only. This overseer checks the other crew's current branches before assigning shared edits and coordinates directly with its owner. Give one worker each overlapping section. If another worker is editing the same section, continue independent work and integrate that section after theirs lands. If already merged, start from the published version. Refresh package and release declarations and run the paired caller checks on the combined changes. No phase requires the whole sibling spec to finish.

## Pre-PR checks

- [ ] gate: pre-pr
