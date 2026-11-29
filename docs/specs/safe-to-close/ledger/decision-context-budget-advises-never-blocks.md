---
kind: decision
applies-to: [phase 6]
created: 2026-11-28T20:08:56-08:00
---

# The context budget hook advises; it never blocks a tool call

The phase 6 council (SpaceX lens) asked what happens when an agent at 700K ignores the hand-off line, and suggested a
`decision: block` past ~850K. Not built: Anton's decision (`decision-context-nudge-returns.md`) is warn at 500K,
insist from 700K, and blocking would turn a hint into enforcement. The hook fails open and only adds
`additionalContext`; repeats every 10th tool call say `(reminder N)`.

If sessions are seen ignoring it, the next step is Anton's call: a block past a hard ceiling, in the same hook.
