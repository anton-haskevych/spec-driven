---
needs: [2e, 2f, 3, 3a, 3b, 3c, 2g, 2h, 2i, 2j, 2k, 2l, 2m, 2n, 2o, 2p, 3d, 3e, 3f, 3g, 3h, 3i, 3j, 3k, 3l, 3m, 4a, 4b, 4e, 4f, 4g, 4h, 4i, 3n, 3o, 3ga, 3gb, 3gc, 4j, 2q, 2u, 4k, 3p, 2r, 2s, 2t, 4l, 2v, 2w]
pr: U
---

# Phase 6 — Enforce workflow parity in CI

**Goal:** Enforce workflow parity in CI.

**Outcome:** Release tooling identifies unsupported paths and workflow drift.

**Files to touch:**

- `tools/tests/workflow-parity.test.ts`, `.github/workflows/plugin-metadata.yml`, `README.md` and their focused tests.

## Implementation guidance

Use the existing inventory, package and import-boundary checks. Keep full installed scenarios in the release plan. Do not close this final phase with outstanding acceptance gaps. Reconcile delivery against actual public versions and ordinary clean-install results. Do not recertify unrelated unchanged behavior on every worker. Keep each unshipped workflow visible until it reaches the public plugin.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [ ] Enforce [confirmation parity](../workflow-parity.md#confirmation-parity) for all twelve CP1 outcomes. Compare actual prompts, actors and effects on both hosts. Fail on unnecessary interruptions, simulated approval, missing decisions or duplicate actions. Keep parity open while caller, installed, compatibility or public evidence is missing.
- [ ] Make missing modes, aliases, commands, roles, hooks, package contents and adapter boundary regressions fail the existing checks.
- [ ] Document verified versions, setup, recovery and rollback limits. Reconcile every inventory row against the required installed evidence.
