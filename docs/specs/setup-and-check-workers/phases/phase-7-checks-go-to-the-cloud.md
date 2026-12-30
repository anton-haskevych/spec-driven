---
work: code
code: true
---

# Phase 7 — Checks go to the cloud

**Goal:** send checks to the cloud by themselves, setup when named, with a text that fits.

**Outcome:** Checks run in the cloud when the crew uses it, so the Mac has less to do. Risk: low, `cloud: false` keeps one here.

**Files to touch:**
- skills/spec/cloud-worker.md, cloud-worker-code.md and cloud-worker-without-code.md (new)
- skills/spec/tools/ready/who-runs.ts
- skills/spec/tools/crew/cloud-brief.ts
- skills/spec/tools/commands/crew/{cloud-filling,cloud-objection}.ts
- skills/spec/tools/runtime/package/candidate.ts
- skills/spec/references/crew/cloud.md
- skills/spec/crew-brief.md

## Implementation guidance

A cloud worker is told to build, to write a failing test first and to have a diff reviewed. An agent that should only look would start building. Split the text as [technical.md](../technical.md#cloud-evidence) says, so that the shared rules exist once. The code worker's text must say the same as before.

Phase 2 closed the cloud to setup and checks in `ready/who-runs.ts`. Open it here, after the text fits.

Phase 5 looked at what a machine there can reach ([result](../ledger/domain-what-a-cloud-check-reaches.md)): no websites, `gh api` but not `gh pr`, and a browser for pages it serves itself. Write that into the short text. Where an author picks the kind, say that a check which needs a website gets `cloud: false`. The short text also has the two rules of phase 3: note before an outside change, look first after a break. There the note is a commit, pushed before the change.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

`cloud-brief.test.ts` and `record-tick.git.test.ts` pin sentences and examples of `cloud-worker.md`.
