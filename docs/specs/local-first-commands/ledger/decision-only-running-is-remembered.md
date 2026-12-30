---
kind: decision
applies-to: [phase 7a+]
created: 2026-12-30T00:28:27-08:00
---

# Of a session's process only "it runs" is remembered, for a minute and by its recorded start

`ps` takes 40 ms and a tick asked 13 times. `checkSessionProcesses` (`sessions/proc-starts.ts`) keeps what it saw running, for each runner it asked.

- "Ended" and "replaced" are always asked anew, because somebody closes, takes over or removes on that. A pid that is gone is noticed at once.
- By pid alone it would be dangerous: a new session with an old number would look ended while it works.
- Two runners in one command mean two `ps`. The file of a session that crashed is asked about every time.
