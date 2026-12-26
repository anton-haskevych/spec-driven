---
kind: gotcha
applies-to: [phase 3, 7]
created: 2026-12-26T13:25:00+00:00
---

# A rebased PR can change a manual path before its last commit

A first-parent diff of the merged SHA then misses that file. With path policy, replay the complete PR file list alongside the Git diff. Include the old name of a rename. Truncated lists defer release even after a green run.
