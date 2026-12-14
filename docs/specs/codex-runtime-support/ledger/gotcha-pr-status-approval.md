---
kind: gotcha
applies-to: [phase 2p]
created: 2026-12-12T17:39:00-08:00
---

# Preserve the approved status change through the final observation

The PR planner keeps unknown fields but may reorder keys. Comparing the proposed JSON with a new serialization of the original document rejects legitimate edits. First verify that only the state changes on the original linked document. Pin the planner's actual bytes for the commit.

Checking the queue before a remote ref read leaves a gap. The [registered request cases](../../../../skills/spec/tools/tests/pr-status-command.ts) introduce pending work during the last ref read and change review evidence after commit preparation. Check the exact observation, then the lease, checkout and local work before forwarding a push. A lost acknowledgement requires readback. Keep the original reply spent.
