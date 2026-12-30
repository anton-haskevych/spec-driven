---
kind: decision
applies-to: [phase 6a+]
created: 2026-12-29T23:13:55-08:00
---

# Whoever waits for an answer reads no folder whose turn has come

`list`, `plan show` and previews pass `turnsLater`. The look behind them (`sync/look-main.ts`) reads up to eight waiting folders when it is
done with GitHub, one after the other and with one thread (`readWaitingFolders`). Crew ticks and the board page still take two per look.

- The 15 seconds between turns were a lease that ended with its process. For short commands that was never, so each read two folders again. This lease has no `processGone`.
- Since #213 a waiting folder also starts that look behind a command, at most once a minute (`folders` in `sync/look-soon.ts`). Before, it only started when nobody had asked GitHub in the last 15 seconds, so edits in other folders could stay invisible.
- The own folder in `list`, and folders with a new commit or a session that stopped, are still read at once.
- The process behind doesn't know who is at work. It keeps `busy` as it was, or the next look would read everything again.
- Previews ask the hub which branches origin has (`crew/listed-branches.ts`). A start still asks origin (`crew/origin-branches.ts`).
- Loading only the specs around the named one saves 40 to 100 ms of 700 to 900, and previews also judge specs that others work on. It was built, measured and taken out.
