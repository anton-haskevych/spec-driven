# PR Opening — Work Kinds

## Spec state

6 code phases and 1 without code planned. Suggested PR split, one release each:
- **A** (1, 2, 6): the kinds, on phases and cards, and the writing rules
- **B** (3): work marks itself live
- **C** (4, 5): picking and showing by kind

A and B can be built independently. Both extend the per-spec writer check in `record/layout.ts`. The second to land must take the next unused layout after rebasing on the first. Verify that each release refuses only the transitions it cannot safely interpret. Keep A’s authoring edits and B’s release edits together in update.md. C starts after both merges.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] B only, before shipping the first version that writes live marks. The release owner coordinates phase 7’s existing CRM setup. Publish the manual path list on CRM main within CRM’s authorization, then check the published settings with B on a read-only copy. Keep the release pending if that setup is missing. Current readers ignore a paths-only setting with a warning. They do not start a deploy. Capture the settings revision for 7.1.
- [ ] B only. Replay the waiting cohort from wave 2 on a read-only copy, including a manual release. Account for changed or unavailable cases. Never write CRM marks in this check.
