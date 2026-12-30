---
created: 2026-12-30T02:13:41-08:00
updated: 2026-12-30T02:24:31-08:00
status: draft
area: [tools, skills, tests]
domain: [spec-workflow, crew]
scope: [feature, bugfix]
related:
  - saves-and-starts-never-get-stuck: plans to change how a start checks its folder and how documents are published, which phases 1 and 2 also touch
  - work-kinds: made the kinds that decide here who runs a phase
  - oversee-crew-spec: its decision to skip phases without code ends here
  - cloud-workers: supplies the cloud worker's life that phase 6 extends
  - cloud-worker-choice: one path for both cloud providers
---

# Setup and Check Workers Spec

## Requested deliverables

- "smooth experience and overseer control rather than hacky session spawns": the overseer's crew runs setup and check phases like any other work.
- "these check phases to be runnable in cloud (if there are no limitations in cloud environment that would require local only)".
- Two releases: first this computer, then the cloud. The cloud part begins with one real look at a cloud machine.
- An agent test in release 1: fresh agents get the new messages, and a script scores whether they take the right next step.

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | What and why, confirmed by Anton |
| `design.md` | Decisions, flow, messages, edge cases |
| `technical.md` | Contracts, where code goes, what was measured |
| `progress.md` | Stub. The plan is on the board |
| `pr-opening.md` | PR split and checks |
| `code-map.md` | Load-bearing files |
| `phases/` | One file per phase |
| `ledger/INDEX.md` | Lessons, scan first |
| `research/` | Probes, council and recon of 2026-12-30 |

## Relationship to code

A design document, not a mirror. For how the plugin is built see the root `AGENTS.md`.
