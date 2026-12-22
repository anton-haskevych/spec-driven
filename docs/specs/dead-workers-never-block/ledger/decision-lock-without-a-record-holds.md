---
kind: decision
applies-to: [phase 3+]
created: 2026-12-21T23:44:13-08:00
---

# A lock without a record holds, because nothing can be proven about it

Tested with real processes (macOS, SIGTERM and SIGKILL): the parent is gone, its children live on with parent 1. An ordinary child keeps the group. Only when the parent led that group is its number the PID in the lock's name, and nothing on disk says so. A detached child has no link at all. The Mac had 438 processes with parent 1, so "no orphans" is never true. An unscoped `workspace.lock` names no PID, and no old lock names its computer.

So locks from older versions hold and say that nobody recorded who left them.
