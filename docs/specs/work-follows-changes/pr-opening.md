# PR Opening — Work Follows Changes

## Spec state

Eleven code phases, five PRs, one release each. A (1, 2) ends the wasted starts and can ship alone. B (6, 3, 3a, 3b, 4, in this order) is the change itself. C (5, 7) uses it. D (6a) touches other files and can go at any time. E (8) is last, when everything follows the rules it enforces. The phases wait for each other’s code, not for its merge. Without a shared spec branch start B once A is on main, C once B is, and E once C and D are.

## Pre-PR checks

- [ ] gate: pre-pr
