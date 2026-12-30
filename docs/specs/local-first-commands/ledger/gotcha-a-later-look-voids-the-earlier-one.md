---
kind: gotcha
applies-to: [phase 1]
created: 2026-12-29T20:00:43-08:00
---

# A look that began later voids what the earlier one found

`beginFolderScan` takes a lease of zero length, and `rememberFolders` writes nothing when a newer look began. The refusal is silent. With several crews only the last look is remembered.

Each row is guarded by its own `checked_at` and by when the look began. Phase 1 removed the lease of the look. A row that comes back or goes wrongly costs one more read.

The remembered path also failed as a whole when one folder times out. #191 fixed that for named looks only.

See the [review](../reviews/2026-12-29-saved-changes-and-starts.md).
