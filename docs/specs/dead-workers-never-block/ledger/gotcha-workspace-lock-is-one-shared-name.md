---
kind: gotcha
applies-to: [phase 3]
created: 2026-12-21T19:22:45-08:00
---

# workspace.lock is one name for many locks

Every exclusive and crew lock uses this file name, and a nested crew lock reuses the outer nonce. Match a record by name, exact token and inode together. By name alone, a dead process's old record clears a live lock.
