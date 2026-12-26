---
kind: decision
applies-to: [general, load-bearing]
created: 2026-12-25T21:26:32-08:00
---

# One cloud lifecycle, proven with Claude first

Anton requested “refactor the existing Claude integration first and then implement Codex against the same interface.” Phase 1 must stand on its own before phase 1a begins. Both ship with targeted choice in release A.

The review at `2764c935` found that `observedCloud` replaces methods supplied by the current Claude host. Implementing those methods again in Codex would hide code behind the same wrapper. Compose the branch observer once and supply native operations to it. Preserve `WorkerHost` for all crew callers.

In-memory probes reproduced an impossible acknowledgment clearing a question, a busy stop falling through to local handover, and an unreadable branch shown as working. These are shared behavior cases. The injected receipt probe also showed that the current start conversion drops identity received after issue. See [regression cases](../technical.md#regressions-to-reproduce).

Keep provider-specific operations behind that contract. Reject a provider-specific scheduler, answer queue or handoff path. No live trial was conducted during the review.
