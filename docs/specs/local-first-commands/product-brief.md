# Local-First Commands — Product Brief

## Who & what
Anton runs many agents at once and wants every planning command to answer right away.
> "I would really love all that thing to take less than a second."

## Why
Changing one plan takes about two minutes, and listing the open work takes 13 to 34 seconds. The more work is open, the slower it gets. Earlier fixes sped up one command at a time, and the slowness came back in the next one.

## What we'll build
- Showing, listing, checking and changing plans answers in under a second, even on a busy Mac.
- Having 300 pieces of work open feels the same as having 10.
- Six overseers with one to three phases each, here and in the cloud, stay fast together. One more overseer adds almost no load.
- A change is saved on this Mac at once and reaches the team by itself, normally within two or three minutes.
- If a teammate changed the same thing first, the agent that made the change is told.
- Cloud workers get everything they need before they start. The overseer on this Mac follows them, answers them and collects their work, including after the Mac slept.
- A new slow command is stopped before it ships.

## The real change
Commands work from this Mac's own up-to-date copy. One background helper is the only thing that talks to the outside, and nothing else is allowed to.

## Where it touches (product level)
- Every planning command agents use, in Claude Code and Codex
- The overseer, workers on this Mac and workers in the cloud
- What teammates see, and how soon

## Out of scope
- Actions that must be certain before going on: taking a piece of work, starting a cloud worker, merging and releasing. They may take a few seconds.
- Sending code, which waits for a project's own checks
- A server that has to be kept running, or a full copy of GitHub
