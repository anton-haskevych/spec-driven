---
created: 2026-11-28T19:21:26-08:00
updated: 2026-11-28T19:55:54-08:00
status: draft
area: [sub-commands, hooks, tools]
domain: [spec-workflow]
scope: [improvement]
priority: p1
related:
  - spec-loop-automation: built publish-docs, push and settings, which this spec extends; its ledger decision-no-context-nudge is reversed here
  - fast-tests: moves the real-git test files this spec adds cases to onto fakes and cuts REAL_GIT_CAP
  - pr-babysit: owns pr/gh.ts; close-check adds prLookup (no PR vs gh failed) and baseRefName there
  - live-board: shares publish/push.ts, where close-check's phase fixed the code-on-main guard (-z, refuse on a failed log)
---

# Safe to Close Spec

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | Business intent from prep |
| `design.md` | The close sentence, the flows, decisions |
| `technical.md` | Commands, hooks, contracts, file tree |
| `progress.md` | Thin index of phases (checkboxes + pointers) |
| `pr-opening.md` | PR-readiness gate — spec state + pre-PR checks (not a phase) |
| `code-map.md` | Load-bearing files inventory |
| `phases/` | Per-phase detail — one entry per phase |
| `ledger/INDEX.md` | Forward-propagating learnings — scan here first |
| `in-flight/` | Ephemeral pending state, one file per phase (on-demand) |
| `reviews/` | Collegium review snapshots (on-demand) |
| `research/` | Prep recon waves (2 implementation, 1 craft) |

## Relationship to code

This spec is a *design document*, not a live mirror. For ground truth see `skills/spec/SKILL.md` (*Tools*, *Session
lifecycle*), `skills/spec/handoff.md`, `skills/spec/tools/publish/` and `skills/spec/tools/hooks/`.
