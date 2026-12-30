---
kind: gotcha
applies-to: [phase 7a+]
created: 2026-12-30T00:28:27-08:00
---

# SQLite's `total_changes()` doesn't go back when a transaction is undone, so nothing read inside a change may be kept

`readRows` (`crew/crew-store.ts`) keeps the crews' rows by `data_version` and `total_changes()`. Rows read inside a change that is undone would keep a count that still fits. So it keeps rows only while `query_only` is on, which `hub/change.ts` turns off.
