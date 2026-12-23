---
needs: [5]
needs-merged: [5]
code: false
---

# Phase 5a — One real crew runs on the released hub

**Goal:** The released version of phase 5 carries one real crew in CRM and one in this repo from launch to close.

**Outcome:** you know the hub works for real crews, not only in tests. No code changes. Low risk.

## Implementation guidance

This was task 5.8. It needs the installed release, so it can't sit in the phase whose PR ships that release. Nothing waits for it.

Use crews that have real work anyway. Record the spec, phase, plugin version, and launch and close times as evidence. A bug found here becomes a new code phase.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
