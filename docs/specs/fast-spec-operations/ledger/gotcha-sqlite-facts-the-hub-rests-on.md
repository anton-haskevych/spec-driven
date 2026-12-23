---
kind: gotcha
applies-to: [phase 3+, load-bearing]
created: 2026-12-22T23:05:44-08:00
---

# SQLite facts the hub rests on, each one run

- **Never put a finished file at a name whose `-wal` is still there.** The old log is replayed into it: old rows came back and `quick_check` said ok. The hub creates files in place.
- **Switching a new file to WAL ignores the busy timeout.** Eight processes opening one new file failed at once. `useWal` in `hub/open.ts` retries.
- **A page can be damaged while the file opens fine.** So damage is handled around every operation (`onHub`), not only at open.
- **An unreadable newer schema also says `SQLITE_CORRUPT`.** A file with a higher `user_version` is never replaced.
- **`query_only` also refuses `BEGIN IMMEDIATE`,** and a full disk has already rolled back when the error arrives.
- **An async edit commits before it finished.** `change` refuses a promise. Today's crew operations are async, so phase 5 splits them: read, change, then talk to the host.
- **Killing processes proves nothing about power loss.** `synchronous = FULL` is set for that and only its value is tested.
