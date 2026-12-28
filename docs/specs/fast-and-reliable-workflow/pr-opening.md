# PR Opening — Fast and reliable parallel work

## Spec state

Four code releases. Start A and B together and ship each as soon as it passes, in either order. Both ship before C. C can start building against A's scoped proposal while B finishes. D uses C's destination coordination and ships last. Keep this order when handing PRs to the release owner. Reuse the passing gate for an unchanged candidate.

Group A targets 2.118.4. The pre-PR gate passed at `5dbfa2d` with 219 tests. All new Git cases passed. Two existing failures also reproduced on main, one checking the shape of a conflict result and one expecting a recovery tree to be removed. Check the published version before merging. For an approved release, verify Claude and Codex installation locally and use the signed Codex updater to preserve pinned sessions.

| Group | Branch | Result |
|---|---|---|
| A | `feat/fast-and-reliable-workflow-pr-a` | Publish one spec from mixed main |
| B | `feat/fast-and-reliable-workflow-pr-b` | Narrow join and cleanup reads |
| C | `feat/fast-and-reliable-workflow-pr-c` | Prevent competing local writes |
| D | `feat/fast-and-reliable-workflow-pr-d` | Recoverable asynchronous close |

Group B targets 2.118.3. Check the published version on main before merging to avoid a collision with A. Ship B locally as a ready PR, squash on green, and verify Claude and Codex installation from the signed release. Use the signed updater for Codex so open sessions keep their pinned versions.

## Pre-PR checks

- [x] gate: pre-pr
  B passed `bun run verify` at `b851df6` and five focused Git cases. Each other group runs its own gate before opening.
