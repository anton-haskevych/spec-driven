# Session Identity and Handoffs

## Who and what
Anton and Taras want to pick up each other’s work in Claude Code or Codex, on either computer, without asking for a briefing or repeating a decision.

## Why
A Codex worker finished every task but could not hand off because the plugin rejected its own request to clear an empty note. On the board, one session the plugin could not see hid which other work shared files.

## What changes
- A worker can leave a note, update it or clear it when finished. A successor can do the same. Clearing twice is harmless, and a delayed change cannot erase a newer note.
- The next session sees where work stopped, what remains, pending questions and any saved edits. Work from another app or computer stays visible even when two sessions look alike.
- Closing stays quick. If a connection drops, saved work keeps its original author and reaches the team once, even when another session sends it. Conflicting accounts of who did the work are surfaced before anything is sent.
- The board shows each worker with the right phase and app. It distinguishes known file conflicts from missing information and says when it cannot tell who is still working.
- When an update requires a restart, only sessions that actually need one are named.

## What stays true
Who did the work, who holds it now and who approved it can be three different people or sessions. Every part of the plugin must preserve those distinctions.

“Continue” is enough to pick up a teammate’s quiet phase on another computer. Recent work on that phase within the last hour prompts a question. “Take it over” remains a deliberate override. A crew cannot make that choice for you.

## Where this matters
Daily handoffs, resuming work, checking the board, reviewing assignments and recovering after interruptions.

## Out of scope
Changing takeover rights, approval rules, crew scheduling or cloud provider selection. No new commands, setup or routine confirmations for the team.
