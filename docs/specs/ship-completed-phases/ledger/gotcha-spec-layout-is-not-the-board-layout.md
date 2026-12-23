---
kind: gotcha
applies-to: [phase 1, 3, 4]
created: 2026-12-22T18:03:48-08:00
---

# Raise one spec's layout without raising RECORD_LAYOUT

`RECORD_LAYOUT` stamps the whole board (`record/write.ts:61`) and every new spec. To keep older versions off one spec, set only that spec's `layout` above 4, through a separate constant. `REVISION_LAYOUT` is already 5 and means something else.

Four checks demand exactly 4 and must accept the new value: `crew/edit-scope.ts`, `context/plan-author.ts`, `runtime/codex/page-summary.ts` and `commands/spec-field-write.ts`. An older clone with a stale copy can still claim a phase, and its PR sync can refuse a batch that includes this spec. Its completion is refused.
