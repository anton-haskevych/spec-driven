# PR Opening — Setup and Check Workers

## Spec state

Six code phases and one check. Two PRs, one release each.

| Group | Phases | Release |
|---|---|---|
| A | 1, 2, 3, 4 | Setup and checks on this computer |
| B | 6, 7 | The cloud |

B starts once A is on main. Phase 5 has no code and can run at any time. Bump the version in each PR.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] Group A: the agent test of phase 4, once: `bun scripts/agent-test.ts --model <the overseers' model>`. Again only when a message or a guide it follows changed
- [ ] Group B: `bun test ./skills/spec/tools/tests/cloud-launch.git.test.ts`, because the way home is Git
