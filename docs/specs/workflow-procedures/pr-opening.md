# Opening PRs for workflow procedures

## Spec state

Five code phases. Prefer A, B, C, D, E, one ready PR and release per group on `feat/workflow-procedures-pr-<group>`. For a named crew select A through D to ship separately before the layout freezes. Leave E for the final PR. A combined final PR would strand the merge waits. Respect existing holds and release authority.

| Group | Required on main | Owns |
|---|---|---|
| A | Existing overview delivery | Shared delivery through a working independent review |
| B | A | Execute selection, assigned worker and nested code skills |
| C | B | Crew entry, succession, remote briefs and PR babysitting |
| D | A | Planning, creation and sending the review |
| E | C and D | Remaining destinations and transitions across the earlier routes |

D can start after A. Keep planning-specific edits and fixtures separate from B and C. A owns the shared entry contract, B owns phase selection, C owns crew and PR producers, D owns planning guides, E owns final routing changes. Refresh against main for shared release declarations, package assets and caller tests. Use the board for live state.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] Record the phase's paired entry results, any unavailable host evidence, the applicable stop case and the candidate revision as described in [the evidence plan](technical.md#how-to-prove-it). Reuse the checks run for this candidate.
