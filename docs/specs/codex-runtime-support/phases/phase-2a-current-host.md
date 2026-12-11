---
needs: [2]
pr: F
---

# Phase 2a — Restore the installed Codex workflow

**Goal:** Revalidate the local pilot on the installed CLI and app-server.

**Outcome:** Finish a named chunk in Codex and resume it in a fresh session. Work stays local to an exclusive clone.

**Files to touch:**

- `tools/runtime/codex/{probe,entry,scan,decode,candidate}.ts`, `tools/codex.ts`, `tools/runtime/pilot-workspace.ts`, `native-entry.md`, `installed-local-cycle.md`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

The installed 2.70.4 probe rejected 0.177.1 before connecting. The [source verification](../research/phase-2a/2026-12-11-source-verification.md) records the changed candidate. The [two-session check](../research/phase-2a/2026-12-11-installed-local-cycle.md) passed for that revision. A successful list and one thread read only establish that those replies decoded. Keep evidence per capability. Leave distinct extension points for normal-checkout observation (2b) and isolated skill binding (4) so they can land independently. Use a genuine installed candidate, normal home and a separate Git common directory. A linked tree shares cleanup risk and a separate clone can still reach origin.

## Deliverables

- [x] Discover the loaded plugin root, content revision and configured source automatically. Confirm the requested spec, phase, initiating thread and canonical checkout without requiring shell setup.
- [x] Replace the literal 0.167.0 discovery gate with bounded checks of the actual endpoint, pagination, status, identity and parentage. Test compatible version changes, incomplete scans, unknown replies, unrelated roots, forks and valid recon children.
- [x] Enforce isolation before dispatch and on subsequent operations. Reject stored claims, linked or occupied checkouts and shared plan writes. Keep shared allocation, remote updates, publication, cleanup and worker control disabled even with a configured remote.
- [x] Exercise the packaged local loop with explicit recall, invalid-edit correction, update, local commit and a second real session that stops at Stage A and loads Stage B only after confirmation. Record exact assets and host versions.
