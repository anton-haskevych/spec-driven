# PR Opening: Cloud Workers

## Spec state

Three groups ship alone: A = the crew's own rules (1), before anything that can start a cloud worker · C = a crew fills cloud workers by
itself (7, 7a) · D = two shared skills (8). Three lanes with a folder each go out together in the final PR: B (2, 4, 5) · E = what a cloud
worker is told (3) · F = its work reaches the board (4a). Together, because nobody should be able to start one that can't be stopped.

`crew start --spec cloud-workers --ship-alone A,C,D`. C has to be in that list: the trial needs the final PR merged, and C needs the
trial. Without it the crew stops at a dead end (checked with the start rules of 2.102.0).

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] PR C: the hub schema is higher than on `main`. This branch has 17 for `runs.cloud_workers`, `overseer-continuity` has 18 to 20. When that one is on `main` first, take 21 (`hub/schema.ts`), or a hub at 20 never gets the column and every
  crew command fails.
- [ ] PR A and the final PR: the existing launch, start, tick and brief tests pass without an edit
