---
needs: [2c]
pr: N
---

# Phase 2d — Protect claims and worktrees across hosts

**Goal:** Give both hosts one safe way to reserve work, release it and check occupancy.

**Outcome:** Only one session can take a phase. A lost connection or a displaced session cannot silently free another owner’s work on a supported client.

**Files to touch:**

- `tools/claims/`, `tools/commands/{claim,claim-push,trees}.ts`, `tools/trees/{find,place,prune}.ts`, `tools/workspaces/`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Use the existing Git common directory and atomic operations. Preserve raw unknown fields and reject unknown schemas. Follow the [compatible writer decision](../ledger/decision-compatible-writers.md). Require compatible versions on both hosts and a one-time restart of older spec sessions. Obsolete clients are unsupported. Keep the old path for Claude-only installations.

## Deliverables

- [x] Migrate local and remote take, takeover, mirror and compare-release to qualified references with authoritative origin and holder evidence. Test competing machines, changed refs and displaced claims. — research/phase-2d/2026-12-11-release-2.83.0.md
- [x] Verify compatible installations and the one-time restart. Check current entry, resume, placement and cleanup. Refuse known incompatibility and unsafe rollback. Keep historical reader regressions without requiring obsolete clients to enforce new checks. — research/phase-2d/2026-12-12-release-2.86.0.md
- [x] Coordinate claim, placement, managed entry and prune. Under the lock, refresh claims, coverage and workspace state before each mutation. Preserve dirty, parked, remote and uncertain work, including automatic prune. — research/phase-2d/2026-12-11-release-2.83.0.md
- [x] Race both installed hosts for one phase and simulate resume between preview and removal. Require one winner, no wrong release and no lost tree. Leave end-to-end shared execution gated on 2f. — research/phase-2d/2026-12-11-installed-ownership.md
