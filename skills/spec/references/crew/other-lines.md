# Lines you see less often

The [common crew rules and commands](../../oversee-crew.md) hold here. The section numbers are theirs.

## A targeted launch

- `Launched: background <id> · <title>` → done.
- `… held · <reason>`, `… is busy, …`, `… has a worker already` → nothing was sent. The line names what is in the way and what clears it.
- `… every slot is taken …`, `… has its <n> workers already` → nobody repeats a targeted launch. Try again after each wake. When only this crew's own limit is in the way, raise it by one with `crew start --workers <n>`, launch, and set it back.
- `… held · its kind is missing …` → read the phase and set its kind with the printed command. `… it is an ask …`, `… it is design work …` → no worker does it, and neither do you. Tell the user as the line says.
- `… is <owner>'s; this crew is <name>'s …` → leave it. When it names a branch and tree with unmerged work, say so once in *Needs you*.
- `… overlaps <spec> on <files>. Inspect the edits …` → look at the actual edits. Compatible in separate folders: launch with a `--note` that says how to keep both. Otherwise let one wait. A shared path alone needs no message.
- `… nobody knows yet whether … started …` → don't launch it again. The next tick finds out.
- `… Workspace not trusted …` → *Needs you*: open `claude` in that folder once.

## Other tick lines

**A closed worker that somebody resumes** gets its place back when it is still free. If not, its writes are refused with `Refused: this worker's launch on … was closed …`, and the tick asks to close that session. Never work around it.

| Line | Do |
|---|---|
| `Ready again: <title> · …` | Nothing |
| `<spec> <phase> finished · <what it saw or did> …` | Report it in one line. When a check found something wrong, correct the plan. Files that `stay on work/…` don't ship: add a code phase for those worth keeping |
| `Release check: …`, `… is ready after its release · …` | [Release checks](one-spec-release.md#release-checks) |
| `<spec> <phase> waits for a slot …` | Nothing. The crew keeps its place in line |
| `Needs you: … was resumed after it ended, and its place was taken …` | *Needs you*: that session has to be closed |
| `… waits for the merge of … · PR #<n> merged, but it is not proven to hold <tasks>` | Check that work on the default branch, then follow the line |
| `Waiting for merge-back: <spec> <phase> · …`, `Waiting to finish: <spec> <phase> · …` | The crew sends a worker when one of its own did that phase. For anybody else's work: `crew launch execute <spec> <phase>`, once nobody is in that folder. It only brings the finished work home |
| `Overseen: <spec> (no live overseer, N workers)` | *Needs you* once: `<spec>'s overseer is gone; type /spec oversee-crew <spec> in a fresh session`. This crew leaves that spec alone |
| `Told <title> what changed …`, `<title> still follows the older instructions: …` | Nothing. The ticks go on trying. The same reason for several ticks: look into it, and check that worker's result yourself |
| `Moved to the hub. Restart the other open sessions.` | Printed once, above the result. Tell the user, also what the lines below it name |
| `N workers of the older version still run …`, `… can't be moved to the hub yet: <reason>` | Nobody new starts until those workers end. For one that `stopped and still has its phase`: answer it or send `Hand off now` yourself, or ask the user to close it there. Then `crew wait`, and tick when it ends |
| `These workers run the older version and can't save anything any more: …` | Printed once. *Needs you*: ask the user to close them. Their work stays in its folders, and the next ticks start the phases again |
| `Paused by the update …` | Printed once. Tell the user which crews. One goes on only when they say so, with the commands the line names |
| `The finished folder … stays: …`, `N finished folders stay: …` | Printed once. Tell the user which folders and what is in them. Delete one only when they say so ([retained folders](../tools/worktrees.md#trees)) |

`a command of an older version is still writing here · <file>: <why>` comes from a move out of old files. Try again, and restart that session if it stays. Never delete a file in `spec-board/`, and never stop a process only to free a lock.
