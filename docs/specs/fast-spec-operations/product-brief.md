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
