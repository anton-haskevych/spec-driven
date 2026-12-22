---
kind: decision
applies-to: [general, load-bearing]
created: 2026-12-22T15:44:29-08:00
---

# Old versions are stopped and restarted, never bridged

A release that moves a store imports the old data once, makes older versions refuse to write, and says to restart open sessions. It never writes both places.

Anton, December 22: "old plugin versions are not an issue. I'll just restart them all". The switches that exist are `writer-floor.json` for local writers and the record `layout` for the board. Never leave an old store in place looking valid: older code reads a missing or stale store as "nothing there" and carries on.
