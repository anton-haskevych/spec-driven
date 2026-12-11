---
needs: [2c]
pr: N
---

# Phase 2d — Protect claims and worktrees across hosts

**Goal:** Give both hosts one safe way to reserve work, release it and check occupancy.

**Outcome:** Only one session can take a phase. A lost connection or an older session cannot silently free someone else’s work.

**Files to touch:**

- `tools/claims/`, `tools/commands/{claim,claim-push,trees}.ts`, `tools/trees/{find,place,prune}.ts`, `tools/workspaces/`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Use the existing Git common directory and atomic operations. Preserve raw unknown fields and reject unknown schemas. A marker cannot constrain an older writer. Let existing sessions finish or require fresh compatible sessions before enabling shared mutations. Keep the old path for Claude-only installations.

## Deliverables

- [ ] Migrate local and remote take, takeover, mirror and compare-release to qualified references with authoritative origin and holder evidence. Test competing machines, changed refs and displaced claims.
- [ ] Fence unsupported old writers at managed entry, resume, placement and cleanup. Prove restart and rollback behavior with historical readers and the current Claude release. Refuse activation if a supported path bypasses the check.
- [ ] Coordinate claim, placement, managed entry and prune. Under the lock, refresh claims, coverage and workspace state before each mutation. Preserve dirty, parked, remote and uncertain work, including automatic prune.
- [ ] Race both installed hosts for one phase and simulate resume between preview and removal. Require one winner, no wrong release and no lost tree. Leave end-to-end shared execution gated on 2f.
