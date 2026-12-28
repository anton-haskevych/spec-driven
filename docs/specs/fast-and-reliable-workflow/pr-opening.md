# PR Opening — Fast and reliable parallel work

## Spec state

Four code releases. Start A and B together and ship each as soon as it passes, in either order. Both ship before C. C can start building against A's scoped proposal while B finishes. D uses C's destination coordination and ships last. Keep this order when handing PRs to the release owner. Reuse the passing gate for an unchanged candidate.

| Group | Branch | Result |
|---|---|---|
| A | `feat/fast-and-reliable-workflow-pr-a` | Publish one spec from mixed main |
| B | `feat/fast-and-reliable-workflow-pr-b` | Narrow join and cleanup reads |
| C | `feat/fast-and-reliable-workflow-pr-c` | Prevent competing local writes |
| D | `feat/fast-and-reliable-workflow-pr-d` | Recoverable asynchronous close |

## Pre-PR checks

- [ ] gate: pre-pr
