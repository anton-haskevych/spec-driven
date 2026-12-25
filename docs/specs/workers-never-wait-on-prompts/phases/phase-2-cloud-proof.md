---
code: false
cloud: false
---

# Phase 2 — Seen working after the release

**Goal:** the released plugin answers in a real cloud session, and Anton's own copy of the fix is gone.

**Outcome:** We have seen it work on CRM Dance's cloud machine, and only the plugin does this job. No risk.

## Implementation guidance

The cloud asks only after its own check blocked several commands, so a session may never ask by itself. When it can't be made to ask, run the plugin's hook command line on the cloud machine with a sample request and record that. Anton's copy: `~/.claude/hooks/permission-request/`, its entry in `~/.claude/settings.json` and its lines in `~/.claude/hooks/REFERENCE.md`. Remove them only after a worker on his Mac was answered by the released plugin.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
