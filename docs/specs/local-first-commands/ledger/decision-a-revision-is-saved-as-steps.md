---
kind: decision
applies-to: [phase 6+]
created: 2026-12-29T21:50:10-08:00
---

# A revision is saved as steps, not as its draft

"The remaining tasks", "#2" of a split and the next free number mean something else on another board. The preview turns them into ids, and that is what is saved and approved.

- `bindSteps` is strict and only for the preview. `applySteps` is forgiving and for everybody. Don't merge them: one function would need a hidden mode.
- The request is the marker. Two computers that apply the same preview make one change, and asking again finds it. Never compare what landed with the preview: a tick in between makes them differ.
- Later changes are stored behind a waiting revision, ticks and questions too. 2.119.1 reads only `args.spec`, so it would delete a question about a new phase of an `also` spec.

See the [council](../research/phase-6/2026-12-29-plan-changes-save-here-council-plan.md).
