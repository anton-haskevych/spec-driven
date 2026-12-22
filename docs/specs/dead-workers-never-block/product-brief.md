# Dead workers never block — Product Brief

## Who & what
Anton runs several crews at once. He wants them to keep moving for days without him or an overseer repairing leftover records.

## Why
A worker can finish or die and still be counted as working. Then its phase, its folder or another crew's work stays blocked, and nothing can clear it. One finished crew blocked a different crew eleven days later. One cleanup that was stopped halfway froze a whole spec. Earlier cases each got their own repair, and the next variation got stuck again.

## What we'll build
- One shared answer to "is this still running?" for workers, the phases they hold and the locks they leave behind.
- Anything confirmed dead stops blocking. If we can't tell, only the affected work waits, and it is checked again.
- Finished work is closed even when its paperwork is incomplete. Unfinished work becomes available again in the same folder, and the next worker is told about unsaved edits.
- A late or duplicate worker can't take over work that was already given to someone else.
- After two tries with no progress, the crew stops retrying and asks.
- Every refusal says what is blocking and what happens next.
- Crews that are already stuck recover through normal use, with no repair command.
- The old one-off repairs are removed once the new way handles the cases they were made for.

## The real change
"Is anyone still working?" and "was the work delivered?" become two separate questions. A missing answer to the second never holds up the first.

## Where it touches (product level)
- Starting, closing and restarting workers, in Claude Code and Codex
- Crew limits, and the messages overseers read
- Cleanup after a worker finishes

## Out of scope
- Replacing an overseer's conversation when it gets long (Overseer continuity)
- Cleanup deleting ignored files such as local settings (separate small fix)
- Preventing a repeated deployment or message to a customer
- Judging workers on another computer
