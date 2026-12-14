---
kind: decision
applies-to: [general]
created: 2026-12-12T11:50:00-08:00
---

# Prioritize the native Codex overseer for existing work

Anton asked for one worker per phase, a coordinating overseer that writes no implementation code, and a usable Codex crew before finishing planning and review. This supersedes the order of remaining work in [the adoption decision](decision-deliver-value-incrementally.md). Preserve its full parity and incremental delivery requirements and the [compatible writer policy](decision-compatible-writers.md).

Use `needs` for the completed foundations a worker requires to start independent work. Apply [the ranked checklist](../progress.md#assignment-priority) to eligible work at each assignment, restart and refill. Use it even when the ready set promotes partial work. Follow the checklist for priority and [integration order](../design.md#integration-order) for real composition. The [installed milestone](../pr-opening.md#codex-overseer-milestone) requires one joined spec and one recoverable Codex worker. Completion still requires every phase deliverable. Phase 6 explicitly waits for every open feature phase.

Anton clarified that the canonical crew workflow governs this port. Assign the [full phase outcome](../design.md#one-session-worker-contract) to one worker, including real callers, test registration, checks and permitted merge-back. Coordinate actual conflicts through scheduling. File lists guide recon. Earlier private file restrictions and the standing second integration pass are retired. A supported stop may require a fresh continuation of an unfinished phase. Preserve rank, approvals and all existing recovery work.

Check current ownership and run instructions before dispatch. Running Claude Code, including through tests, discovery or SDK calls, needs separate explicit authorization. Keep unavailable evidence pending and preserve the original work. The [public adoption decision](decision-public-adoption.md) governs delivery.

See the [council review](../research/phase-3c/2026-12-12-overseer-council-plan.md).
