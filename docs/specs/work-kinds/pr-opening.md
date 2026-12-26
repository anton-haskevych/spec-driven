# PR Opening — Work Kinds

## Spec state

The release owner coordinates one release per PR.
- **R** (8) ships sender recovery first. Older offline senders with outstanding edits must update or drain their queues before A converts work.
- **A** (1, 2, 6): the kinds, on phases and cards, and the writing rules
- **B** (3): work marks itself live
- **C** (4, 5): picking and showing by kind

A and B can be built independently. Both extend the per-spec writer check in `record/layout.ts`. A uses per-spec writer layout 7. Rebase B onto A and allocate the next unused layout for release tracking. Verify that each release refuses only the transitions it cannot safely interpret. Keep A’s authoring edits and B’s release edits together in update.md. C starts after both merges.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] B only, before shipping the first version that writes live marks. The release owner coordinates phase 7’s existing CRM setup. Publish the manual path list on CRM main within CRM’s authorization, then check the published settings with B on a read-only copy. Keep the release pending if that setup is missing. Current readers ignore a paths-only setting with a warning. They do not start a deploy. Capture the settings revision for 7.1.
- [ ] B only. Replay the waiting cohort from wave 2 on a read-only copy, including a manual release. Account for changed or unavailable cases. Never write CRM marks in this check.

### B replay for the release owner

1. After CRM publishes its manual paths, pin the default branch and record revisions on a read-only copy. Load that revision with `documentsAt` and `publishedSettings`. Save the settings revision for 7.1. Missing paths or parse problems keep B pending.
2. Reconstruct the wave 2 waits from the snapshot. Wave 2 counted 65 unfinished phases waiting on deployment, including 19 missing only the mark. List producer, dependent, current coverage and any changed or unavailable cases. Capture matching PR identities, exact merge times, changed files, default branch ancestry and complete workflow pages using read access only.
3. Use B’s `tests/settle-live.test.ts` fixture with a disposable hub and `fakeRecord` seeded from that snapshot. Supply the captured reads to `settleLive`. All record writes go to the fake. Advance the PR round time and reload the fake tip between rounds to cover historical proofs and the ten-commit rotation. Compare marks, waits and closures with the snapshot. Report totals and unresolved reasons, including unavailable evidence.
4. Include a real match for a published manual path. As a separate fixture example, `infra/**` without a gate must hold a PR touching `infra/config` even after green runs or a confirmed empty list past ten minutes. The phase stays merged and its dependent waits until whole-phase confirmation in the fake. Never send replay results to CRM.
