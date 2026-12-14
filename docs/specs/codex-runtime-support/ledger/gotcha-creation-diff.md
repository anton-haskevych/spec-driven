---
kind: gotcha
applies-to: [phase 4f]
created: 2026-12-12T16:26:00-08:00
---

# The review invitation rebuilds the approved draft from changed paths

A project can use active for both prep and draft. If the guide is byte-identical to the prep stub, Git omits it from the diff. The author can approve a file set that the review invitation cannot reconstruct. Require a changed guide during creation and keep the sorted proposal identical at both boundaries. Check the actual packaged review question after the commit.
