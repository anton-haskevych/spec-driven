# Workers Never Wait On Prompts: Product Brief

## Who & what
Anton runs crews of background workers. When one stops to ask "may I run this command?", the overseer sends Anton to open that worker and press Enter. "I don't want to get blocked on that crap and being asked to run a command to hit enter." He wants this gone "for me, for my team, for my plugin and for my cloud environment setup of CRM Dance." (2026-12-24)

## Why
- Since November 20, overseers told him about it in about 27 messages, for about 21 stuck workers. Each worker stood still until he came.
- He always said yes: "I never rejected a thing once." The question protects nothing and costs hours when he is away.
- A fix from December 24 works, but only on his Mac.

## What we'll build
- A worker's command gets its answer at once, with nobody watching. Harmless ones simply run.
- A command that might delete something dangerous is turned down. The worker finds a safer way or leaves the files and says so.
- The overseer deals with a worker that is stuck anyway. It never sends a person to press Enter.
- Whoever installs the plugin has this, with nothing to set up: Anton, Taras, and CRM Dance's cloud machines.
- Anyone can look up what was allowed or turned down for them.

## The real change
A worker's request for permission is answered by a rule that comes with the plugin, not by a person who happens to be there.

## Where it touches (product level)
- Background workers and PR babysitters, on a person's computer and in Claude's cloud
- What the overseer says and does about a stuck worker
- CRM Dance's shared cloud setup, and Anton's own fix, which this replaces

## Out of scope
- Real decisions: design approvals, publishing, merging and questions a worker asks on purpose still reach a person
- Chats that a person runs with normal permission questions switched on
- Codex workers
