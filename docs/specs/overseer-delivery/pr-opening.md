# Opening a PR

## Spec state

- PR #91 · `feat/overseer-delivery-pr-a` · Phase 1 merged as `49438a99` and installed as 2.93.6.
- B · `feat/overseer-delivery-pr-b` · Phases 2 and 3 keep their existing scope.
- C · [Phase 4 and subphases 4a–4f](phases/phase-4-parallel-worker-startup.md#group-c-implementation) cover reliable parallel startup, recovery and active crew monitoring. Phase 4 holds the December 17 approval. Keep all six implementation tasks in the existing group C lane.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] For A, repeat the original named flow on a disposable installed candidate with mixed history. Verify first assignment, pickup and claim, no duplicate send and no interference with Claude. Prove coverage of independent and earlier starts. Only if passive job storage is needed, compare each supported layout and lifecycle with the owning roster, including a wrong-home control.
- [ ] For A, exercise both host orders, a contested sixth slot, an uncertain send and a live or unreadable owner. Check the affected state stays intact on refusal.
- [ ] For B, confirm the bulk revision, fresh pickup, preserved approvals and readiness predictions on both hosts. Compare an interrupted revision with a clean one. Confirm existing plans without preferences keep their behavior.
- [ ] For C, exercise the ordinary installed paths on both hosts in disposable projects. Force both startup orders, two distinct claims, a stopped worker, interrupted recovery and a repeated tick. Compare ownership, capacity and unrelated work before and after.
- [ ] For C, compare polling alone with events enabled and dropped. Include an already blocked worker, a remote question, pending progress and an unreadable final phase. Verify identical decisions and compare startup work and idle calls against the [baseline](research/phase-4/2026-12-17-startup-and-feedback-recon.md).
- [ ] Record the exact checks run and any unresolved limitations on the relevant release.

**Live result for A, December 17.** The competition directory overseer started. Hosting claimed 8b. Calendar inventory 1a received its assignment but stopped before its claim. [Phase 4b](phases/phase-4b-recover-a-worker-stopped-before-claiming.md) owns recovery. Live acceptance for 1a remains open.

**Live follow-through for C.** Keep fixture results separate from release and installed acceptance. Once the fix is released, verify the active package and both original runs. Under the original CRM run's authority, confirm 1a can proceed once, preserve 8b and all unrelated assignments, and report the actual claim or the specific hold. If 1a has already progressed, verify that work and prevent a second send. Leave calendar publication and deployments to CRM.
