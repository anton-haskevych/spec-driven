---
code: false
---

# Phase 6 — This repo can send its own phases to the cloud

**Goal:** the plugin's own repo is set up for cloud workers, with the released plugin.

**Outcome:** with the release installed, one word from you sends a phase of the plugin itself to the cloud.

**Files to touch:**
- docs/specs/_playbook/settings.md, and the setup file it names
- none else; results go to `research/phase-6/`

## Implementation guidance

Right after the release. This repo needs only Bun 1.5.0 and `bun install`, about two seconds (`research/phase-3/`). Install the release,
name the setup file in `cloud.ready`, and start an overseer on the release. The proof is its first start with the command. That start stops
every open session with an older plugin on the computer, so it waits until none of those is at work, or until Anton says go.

CRM's environment, tools and first cloud runs belong to the spec `team-cloud-setup` in the CRM repo.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
