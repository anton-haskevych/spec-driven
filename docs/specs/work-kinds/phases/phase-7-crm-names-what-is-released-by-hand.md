---
code: false
---

# Phase 7 — CRM names what it releases by hand

**Goal:** CRM's settings list what no workflow releases, so it is never called live too early.

**Outcome:** CRM's finished phases turn live by themselves, except the iPhone app and anything else you release by hand.

**Files to touch:**
- CRM: docs/specs/_playbook/settings.md → deploy.paths

## Implementation guidance

Setup, no code. Starts once PR B's release is installed. Look at which CRM parts have no workflow on main (the iPhone app, stacks deployed from a laptop) and list their paths. Nothing else is configured. Then open CRM's board once: the phases that waited only for a mark should have moved. If one is wrong, that is a bug in phase 3 and becomes a code phase.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
