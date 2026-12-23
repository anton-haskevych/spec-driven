---
created: 2026-12-20T13:15:04-08:00
updated: 2026-12-22T19:25:33-08:00
status: draft
area: [tools, sub-commands]
domain: [spec-workflow]
scope: [feature, bugfix]
related:
  - fast-spec-operations: Starts after B ships and moves this crew code into the hub. B is built to fit it.
  - overseer-delivery: Reuse readiness decisions, protected replanning and assignment checks.
  - fast-reliable-crews: Extend verified close-out, controller transfer and ordinary scheduling.
  - safe-to-close: Keep publication and cleanup checks correct across branch changes.
  - oversee-one-spec: Preserve the named run and independent release groups.
  - live-board: Preserve prior merge evidence and phase history through record updates.
  - pr-babysit: Keep existing CI handling, review holds and merge authority.
---

# Ship completed phases

An overseer can release completed work on request without closing the spec. The [approved brief](product-brief.md) and [design](design.md) set the boundaries. The [technical contract](technical.md) defines which evidence permits each action.

## Execution order

**Ship prevention first.** Use group A independently. For a named run, declare A as ship-alone on the initial start and verify that choice before placing workers. The remaining group B integrates through the spec branch. One worker at a time is intentional here. The changes share the same scheduling, publication and merge paths.

| Order | Group | Owner and handoff |
|---|---|---|
| [1. Prevent release loops](phases/phase-1-prevent-release-loops.md) | A | The scheduling owner delivers a working correction path and both hosts' guidance. The overseer takes this PR first. |
| [2. Verify release contents](phases/phase-2-verify-release-contents.md) | B | After 1, the handoff owner proves what is on the candidate. Keep opening disabled. |
| [3. Remember releases](phases/phase-3-recover-after-merge.md) | B | After 2, the delivery owner reads PRs in one place and keeps each phase credited. |
| [3a. Continue after a merge](phases/phase-3a-continue-on-the-next-branch-after-a-merge.md) | B | After 3, the same owner restores the next branch, also with a lane left out. |
| [4. Hold other work](phases/phase-4-open-wait-resume.md) | B | After 3a, the publication owner makes the hold work at every start and push. Nothing can set it yet. |
| [4a. Open, wait and resume](phases/phase-4a-open-one-reviewed-pr-and-resume-after-merge.md) | B | After 4, the overseer workflow owner connects the request to the whole cycle. Ship B as one release. |

A is merged (PR #140, 2.98.0) and the park on phase 2 is answered. The release owner handles PRs, installation and verification after authorized release. Never turn the release itself into a task of the phase waiting to ship. Leave the crew's normal review policy intact. No implementation, deployment or external action is authorized by this plan alone.

## Working references

- [Progress](progress.md) points to the board for tasks, dependencies, ownership and completion.
- [Code map](code-map.md) and [ledger](ledger/INDEX.md) grow during execution.
- [Opening](research/2026-12-20-wave-1-opening.md), [phase evidence](research/2026-12-20-wave-2-phase-evidence.md), [waiting and recovery](research/2026-12-20-wave-3-wait-and-resume.md), [overseer startup](research/2026-12-20-wave-4-overseer-startup.md) and [test fixtures](research/2026-12-20-craft-delivery.md) record the baseline.
- Check the current [overseer procedure](../../../skills/spec/oversee-crew.md), [babysitter](../../../skills/spec/babysit.md), [native binding](../../../skills/spec/native-entry.md) and [project gates](../_playbook/gates.md) before execution. This is a plan. The installed package can differ from the working tree.
