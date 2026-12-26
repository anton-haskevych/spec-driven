---
code: false
---

# Phase 7 — CRM names what it releases by hand

**Goal:** CRM's settings list what no workflow releases, so it is never called live too early.

**Outcome:** CRM's finished phases turn live by themselves, except the iPhone app and anything else you release by hand.

**Files to touch:**
- CRM: docs/specs/_playbook/settings.md → deploy.paths

## Implementation guidance

The PR B release owner stages this setup before shipping (see pr-opening.md). Identify the CRM paths released by hand, including the iPhone app and any stacks still deployed from a laptop. Check the workflows on main. Configure only those paths. Keep CRM details out of the plugin.

After installation, use the published revision as evidence for 7.1. Reconcile the exclusions against current workflows before the first writable refresh. Correct drift in CRM’s settings within the authorized setup, then read back the board. Record which waits cleared and which stayed merged, with the reason. A manual path must still wait. Report incorrect marks as a phase 3 defect.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
