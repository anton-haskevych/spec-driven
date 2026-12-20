# Fast, reliable commands

## Who and what
Anton wants agents in Codex and Claude Code to keep working without asking him to repeat an instruction because a routine step took too long.

## Why
A ready plan sat unpublished because the agent timed out checking its own setup. On another occasion, a worker may already have received a request when the reply went missing. Sending it twice could start the same work twice.

## What will change
- Start with publishing a finished plan. Remove avoidable waits before publication and show that the whole request finishes faster, including when several crews are busy.
- Apply the same approach to checking a group of files, looking up progress and resuming a worker. Compare the usual time, the slowest cases and how often work stalls.
- When a delay interrupts work, identify which step took the time, what finished and what is still uncertain. Keep successful runs quiet and private details out of reports.
- If nothing started, recover and continue under the original instruction. If an action may have happened, check the result before trying again. Never publish twice or send a worker the same assignment twice.
- Keep independent work moving. If an answer is genuinely needed, explain the decision and what is safe to continue.

## What stays the same
Agents use the same commands, check who owns the work and respect pauses, review holds and approvals. No extra setup or routine confirmations for Anton.

## Out of scope
Deciding which crew gets the next worker slot, changing what can ship in a partial release or choosing a permanent background service in advance.
