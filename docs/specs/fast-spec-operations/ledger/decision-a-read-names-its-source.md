---
kind: decision
applies-to: [phase 7+]
created: 2026-12-23T06:44:56-08:00
---

# A read of the board says where it reads from

`ReadFrom` in `record/read.ts` has three values, and loaders never ask the remote by themselves.

- `hub`: what the last round read. `bringUpToDate` (`sync/bring-up-to-date.ts`) runs before it, from `dispatch.ts`, `commands/observe.ts` and each crew look. Commands that show or choose work use this.
- `origin`: asked now. For whatever releases, opens a PR, removes folders or tidies files: `readPlansNow`, `readRelease`, `trees/prune.ts`, `join --tidy`, `record export`, managed status.
- `clone`: what this clone last fetched. Hooks, the doctor, `--local`, and any command without a hub.

A new command that shows the board needs `board: always` in `COMMANDS`, or it shows old data without an error.
