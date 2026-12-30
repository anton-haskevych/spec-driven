# Saves and Starts Never Get Stuck — Product Brief

## Who & what
Anton runs up to ten agents at once. In one project they save plans and notes about 940 times a week. He wants a save or a start never to need him.
> "I want you to investigate that problem: what the issues are that fail these things, and whether that's a systematic, fundamental failure of the code design"

## Why
When a save is cut short and the agent writes one more note, every later save refuses for good. That caught seven chats in a week. Agents in a team can be told "published" when nothing arrived. Workers that first get the newest version, as his own rule asks, are sent home: six within a day.
In the case we traced to the end, everything had arrived. The tool was stuck on its own note of where it had been.

## What we'll build
- A save that was cut short is finished by the next one, whatever the agent did in between.
- "Saved" is said only when it arrived where everyone sees it.
- A worker that brought in the newest version starts.
- A save makes two trips to GitHub instead of eight, so agents wait less.
- When two people changed the same lines, both versions stay and the agent is told right away.
- No new command can bring this back. A test plays an agent that is interrupted everywhere and does only what it is told.

## The real change
Picking work up again starts from what is really there, not from a note about where we were.

## Where it touches (product level)
- Agents that save plans and notes, alone or in a team
- Agents that settle two versions of one document
- Workers at the moment they start
- What agents are told when something doesn't go through

## Out of scope
- Saves that nobody waits for. We look at the wait again when this is done.
- Moving documents off the agents' own branches
- Repair commands, nicer error messages and dashboards
- Sending code and opening pull requests
