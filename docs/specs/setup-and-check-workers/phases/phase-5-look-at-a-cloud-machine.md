---
work: check
code: false
---

# Phase 5 — What a cloud machine can reach

**Goal:** see once what a check can do on a real cloud machine.

**Outcome:** Nothing you'd notice. We learn what a check in the cloud can and can't look at.

**Files to touch:**
- docs/specs/setup-and-check-workers/research/ (one dated note)

## Implementation guidance

Everything so far ran against a fake cloud. Start one Claude Cloud session on this repository by hand, on a throwaway branch, and let it try what a check typically needs. One look, no series. Known already: `bun.sh` is blocked there (`docs/specs/_playbook/gates.md`).

What each answer changes in phase 7:
- **Public websites reachable?** Yes: checks go to the cloud by themselves. No: the text says so, and a check that needs a site says `cloud: false`.
- **`gh` signed in?** No: the text sends the worker to Git only.
- **Browser there?** No: the text says that a look at a page needs `cloud: false`.
- **A commit with text and a `Spec-Evidence: <id>` note arrives as written?** No: the reader of phase 6 and the example of phase 7 change. Add a task to 6, or to 7 when 6 is done.

Use no accounts and no secrets. The repository is public, so the note names none.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

