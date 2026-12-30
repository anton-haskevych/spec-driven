---
kind: gotcha
applies-to: [phase 1]
created: 2026-12-29T20:00:43-08:00
---

# A look that began later voids what the earlier one found

`beginFolderScan` takes a lease of zero length, and `rememberFolders` writes nothing when a newer look began. The refusal is silent. With several crews only the last look is remembered.

Each row is already guarded by its own `checked_at`. The lease is needed only to remove folders that are gone.

The remembered path also fails as a whole when one folder times out. #191 fixed that for named looks only.

See the [review](../reviews/2026-12-29-saved-changes-and-starts.md).
