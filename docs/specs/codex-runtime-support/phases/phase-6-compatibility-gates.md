---
needs: [3c]
pr: U
---

# Phase 6 — Enforce continuing workflow parity

**Goal:** Make newly added features and packaging drift visible in CI.

**Outcome:** Future plugin changes keep both tools usable. Release notes identify which environments actually passed.

**Files to touch:**

- `tools/tests/`, `.github/workflows/plugin-metadata.yml`, `scripts/version.py`, `README.md`, `workflow-parity.md`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Consolidate the real installed checks and deterministic tests shipped with each increment. Do not postpone basic acceptance here. Keep native cases explicitly pending when prerequisites are missing. A required feature cannot disappear by changing its label.

## Deliverables

- [ ] Compare live mode, alias, command, agent and hook inventories with the parity matrix. Fail on unassigned additions. Enforce version agreement, package contents and adapter import boundaries.
- [ ] Combine the feature suites and release evidence for both hosts. Include actual plugin hashes, runtime versions, supported configurations, native outcomes, recovery and cleanup. Exercise reinstalls, hook trust changes and fresh-session recovery.
- [ ] Document supported setup, upgrade and rollback limits. Close every current parity row including cross-runtime handoff and unattended work. Preserve all existing Claude behavior and report any unproved scenario.
