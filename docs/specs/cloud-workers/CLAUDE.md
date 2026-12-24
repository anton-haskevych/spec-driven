---
created: 2026-12-23T17:40:20-08:00
updated: 2026-12-23T17:40:20-08:00
status: draft
area: [tools, sub-commands, tests]
domain: [spec-workflow, runtime-integration]
scope: [feature]
related:
  - fast-spec-operations: built the worker hosts, crew rules and hub this extends; its phases 9a to 11 edit the same crew files
  - oversee-one-spec: the one-spec crew a cloud worker joins
  - dead-workers-never-block: owns the rule for when a worker has ended
  - live-board: also lists record-tick.ts; phase 2 only lets a tick name its commit
  - oversee-crew-spec: wrote oversee-crew.md, which gains the cloud lines
---

# Cloud Workers Spec

The overseer on your computer starts workers in Claude's cloud, hears from them and answers them. Off unless asked for.

**Its other half** is `team-cloud-setup` in the CRM repo: the scripts that make a cloud machine ready, and its phase 3, the
first real phase run through the cloud by hand with this spec's brief and commit notes. Phase 3 here waits for that.

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | What Anton asked for, in his words |
| `design.md` | Decisions, flows, what people see, edge cases |
| `technical.md` | Commit notes, worker place, rules, tests |
| `progress.md` | Stub: the plan lives on the board's record |
| `pr-opening.md` | PR-readiness gate |
| `code-map.md` | Load-bearing files |
| `phases/` | Per-phase detail |
| `ledger/INDEX.md` | Learnings, scan first |
| `research/` | Findings from the CRM research and the council |
