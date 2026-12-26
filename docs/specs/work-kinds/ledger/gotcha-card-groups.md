---
kind: gotcha
applies-to: [phase 5]
created: 2026-12-26T14:03:14+00:00
---

# Filter work names before building page groups

page/plan-rows.ts builds groups from tag definitions as well as cards.
Exclude reserved names from both sources and count remaining tags for the untagged group.
A card whose only tag says its kind still needs a row.
