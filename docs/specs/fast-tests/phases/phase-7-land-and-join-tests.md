---
needs: [3a]
pr: C
---

# Phase 7 — Landing, joining and publication

**Goal:** Exercise surviving joins and land decisions without replaying unrelated publication.

**Outcome:** Only genuine Git effects require a repository. Incorrect attribution, lost writes and checkout damage remain detectable.

**Files to touch:**
- `tests/{join-command,join-tidy,focus-land,owner-command,deployed-land,ship-command,publish-commands,land-on-main}.git.test.ts` and fast siblings
- `tests/land-on-ref.test.ts`, `tests/command-deps.ts` and the relevant land contract

## Implementation guidance

Seed a joined record for join-tidy. Read board settings from the correct main snapshot. Use a fake landing only when it represents a separate main tree. Answer GitHub PR lookups with fixture data. Verify the actual caller before removing retry coverage already supplied by land-on-ref.

## Deliverables

- [x] Cover join decisions on fakes. Retain the from-tree HEAD, real changed-file detection and the two-process join race. Preserve interruption recovery and no duplicate publication.
- [x] Exercise focus, owner, deployed, ship and publish decisions with independent main and checkout content. Keep real publication where merging or pushing is the behavior.
- [x] Protect land push flags, the untouched checkout and unreachable origin. Map overlapping retry cases to their surviving tests. Update lock and timings.

## Delivery

[PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) · The deployment command now exercises real publication and idempotence. Join and retry controls caught the truncated join and shortened retry budget. See [measurements](../research/2026-12-14-local-handoff.md) and [hosted results](../pr-opening.md#group-results).

## Phase-local notes

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
