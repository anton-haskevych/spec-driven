# Fast, Reliable Spec Operations — Product Brief

## Who & what
Anton, his team and their agents want crews that keep moving on their own, answers that come at once, and a plugin that is quick and safe to improve.

## Why
Today the facts about who is working, what is taken and what is next are spread over many places. Those places disagree, so work stalls. On December 21 a finished worker was reported as still working, and its overseer sat waiting for over 20 minutes. Most recent releases repair stalls like this one by one. Each question also rebuilds the whole picture, which takes about 14 seconds in CRM.

## What we'll build
- One trusted record on each Mac of workers, places, claims, plans and progress. Every session reads and updates that same record.
- Local questions and updates finish at once. Sharing with the team happens in the background through the project's own Git remote.
- Waits end the moment something happens. Time limits are only a backup.
- When a worker finishes or dies, its place frees up and its overseer knows right away.
- One way to start, check and stop workers, the same for Claude and Codex.
- The rules are tried against thousands of random crashes, lost replies and races in seconds, before each release.

## The real change
From every command working out the truth again and guarding against the others, to one local truth that all of them share.

## What must stay true
- Two people or sessions never take the same work. Taking work still checks with the team first.
- It works in any repository, private company ones included, with no server and nothing to set up.
- It ships in small releases. Each is useful alone and removes the old code and tests it replaces.
- Older versions keep working beside newer ones, and unfinished work is never lost.
- No new commands or steps for Anton.

## Out of scope
- A server, our own replacement for Claude Code or Codex, or one big rewrite.
- Moving code or spec documents out of Git, and CRM features.

## How we'd build it
This is the intended direction. Research checks it against the code before the spec is written. Nothing here is a measuring project.

- **The record:** one SQLite file in the clone's shared Git folder, used by all its worktrees. Bun includes SQLite, so there is nothing to install. Its transactions replace our own locks, reservation files and most recovery code.
- **The team:** Git stays the way machines share. A background sync sends and fetches changes through the existing remote. Claims go to the remote at once.
- **Claude and Codex:** one small adapter with five actions: start, list, message, stop, and tell me when something changes. Every other part asks it and nothing else.
- **The rules:** decisions such as "may this worker start?" become plain functions with no Git, files or processes in them. A simulator runs random events against them.

Releases, in order. Each deletes what it replaces.

1. **One answer to "is it running?"** All crew commands and waits use the adapter and wake on its events. Builds on `dead-workers-never-block`.
2. **Workers and places move into the record**, with their rules in the simulator. This is where most stalls come from.
3. **The board reads from the record**, refreshed in the background. `crew tick`, `crew launch`, `plan show`, `ready` and `list` get fast.
4. **Claims, plans, progress and notes save locally first**, then sync.
5. **Codex-only copies of shared features go away**, one feature per release.
