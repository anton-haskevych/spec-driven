---
kind: gotcha
applies-to: [phase 2]
created: 2026-12-31T19:33:03-08:00
---

# After the shared PR's merge is recorded the layout shows no shared branch

`modeEndOps` (`plan/pr-sync.ts`) removes `specBranch` with the merge. From then until `crew continue` there is no `finalPr`, and every group's base is the default branch. A guard that only looks at `layout.finalPr` is off exactly when it is needed. `previousDelivery(...).gap` still knows. `findTree` can also hand out the shared folder because work was ticked there, so compare its branch with the layout's.
