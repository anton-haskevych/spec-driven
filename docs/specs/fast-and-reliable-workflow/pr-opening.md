# PR Opening — Fast and reliable parallel work

## Spec state

Four code releases. A and B can start together. Ship each as soon as it passes. Prefer both before starting C. C consumes A's scoped proposal and D uses C's destination coordination. A slow B must not block an otherwise ready C.

| Group | Branch | Result |
|---|---|---|
| A | `feat/fast-and-reliable-workflow-pr-a` | Publish one spec from mixed main |
| B | `feat/fast-and-reliable-workflow-pr-b` | Narrow join and cleanup reads |
| C | `feat/fast-and-reliable-workflow-pr-c` | Prevent competing local writes |
| D | `feat/fast-and-reliable-workflow-pr-d` | Recoverable asynchronous close |

## Pre-PR checks

- [ ] gate: pre-pr
