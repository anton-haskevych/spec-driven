---
needs: [2e, 2f, 3, 3a, 3b, 3c, 2g, 2h, 2i, 2j, 2k, 2l, 2m, 2n, 2o, 2p, 3d, 3e, 3f, 3g, 3h, 3i, 3j, 3k, 3l, 3m, 4a, 4b, 4e, 4f, 4g, 4h, 4i, 3n, 3o, 3ga, 3gb, 3gc, 4j, 2q, 2u, 4k, 3p, 2r, 2s, 2t, 4l, 2v, 2w, 6b]
pr: U
---

# Phase 6 — Run and recover a crew through delivery

**Outcome:** One request runs an existing spec or a board-wide crew through handoff, refill and the permitted PR outcome. A restart resumes the same work once. The user can tell what shipped.

## Implementation guidance

Exercise the same dispatcher, writers and host adapters used in 6a and 6b. Reuse working automation from 2.90.0. Retire superseded pilot assembly, fixtures, duplicated prompts and tests as the real paths cover their behavior. Preserve useful fault injection and compatibility regressions. Recheck only affected boundaries at each change, then verify the complete installed loop.

## Deliverables

- [ ] Start with a real created and reviewed plan. Exercise one named run and board-wide operation, parallel and dependent lanes, capacity, a blocked lane, pause and restart. Verify exactly one replacement per vacancy, no repeated launch after a lost response and no abandoned workers.
- [ ] Run interactive and authorized unattended PR handling. Verify review holds, changes to the branch tip, deployment waits, recovery, merge-back and release of the correct work. Test upgrade, hook delivery, rollback and clean reinstall on the release candidate.
- [ ] Enforce [confirmation parity](../workflow-parity.md#confirmation-parity) for all twelve CP1 outcomes. Compare actual prompts, actors and effects on both hosts. Fail on unnecessary interruptions, simulated approval, missing decisions or duplicate actions. Keep parity open while caller, installed, compatibility or public evidence is missing.
- [ ] Make missing modes, aliases, commands, roles, hooks, package contents and adapter boundary regressions fail the existing checks.
- [ ] Document verified versions, setup, recovery and rollback limits. Reconcile every inventory row against the required installed evidence.
