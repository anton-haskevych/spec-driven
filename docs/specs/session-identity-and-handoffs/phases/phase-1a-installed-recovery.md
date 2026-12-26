---
code: false
cloud: false
---

# Phase 1a · Recover the original handoff

**Goal:** Recover the interrupted handoff through the ordinary installed path after the first release.

**Outcome:** The original worker can finish once with its work and prior approval intact. Small effort. A replay could duplicate a previously completed action.

**Files to touch**

- No product edits. The release owner records evidence on this task with the original worker.

## Implementation guidance

Start after PR A merges. Once the separately authorized release is installed, establish the selected package and revision in the actual Codex session. Exercise the ordinary installed workflow in a disposable joined project with a local origin, including successor readback and an empty clear. A branch-only test cannot establish installation.

Ask the original `workflow-context` phase 2 owner for current evidence. Check the claim, work, PR and babysitter before acting. If already complete, record the existing evidence without repeating anything. Otherwise only that owner continues its authorized clean-boundary clear, finish and outstanding approved handoff. Respect pending questions and any new note. Confirm work survived, the intended claim went back after delivery and the intended follow-up started once. Record the result without publishing private conversations.

If the owner is unavailable or the outcome uncertain, keep the incident open and report what remains. Do not take a claim, transfer approval, create a second PR or substitute a different worker.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

The crew skips this task. It has no PR. Once both the installed release and the original handoff recovery are verified and deployment is confirmed, the release owner [marks phase 1 deployed and checks the board](phase-1-handoff-notes.md#release-follow-through). If either check is unresolved, leave that marker unset. Phase 1a carries the evidence only.
