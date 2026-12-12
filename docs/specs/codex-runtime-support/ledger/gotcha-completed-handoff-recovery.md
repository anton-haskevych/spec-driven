---
kind: gotcha
applies-to: [phase 2f, phase 6]
created: 2026-12-12T03:46:00-08:00
---

# A released claim can still have handoff evidence

A clean checkout with no claims can retain the original approval, note, publication and release records. A package upgrade changes the installation identity. Verify each record against the published commits before archiving it. A completed handoff and an interrupted send need different recovery paths.

[2.86.0](../research/phase-2d/2026-12-12-release-2.86.0.md) verified recovery of one completed joined handoff. A separate [file round trip](../research/phase-2f/2026-12-12-file-pickup.md) left two linked transfers. The original receipt points to an earlier commit. The current branch tip alone cannot validate both transfers. Keep uncertain records intact.
