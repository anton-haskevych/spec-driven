# Fast, Reliable Spec Operations — Product Brief

## Who & what
Anton, his team and their agents want crews that keep moving on their own, answers that come at once, and a plugin that is quick and safe to improve.

## Why
Today the facts about who is working, what is taken and what is next are spread over many places. Those places disagree, so work stalls. On December 21 a finished worker was reported as still working, and its overseer sat waiting for over 20 minutes. Most recent releases repair stalls like this one by one. Each question also rebuilds the whole picture, which takes about 14 seconds in CRM.

## What we'll build
- One central record on each machine of workers, places, claims, plans and progress, for all projects. Every session, in every worktree, reads and updates that same record. No worktree keeps its own.
- What one session changes, the others on that machine see at once. Taras's machine gets it within seconds through the project's own Git remote, and his changes arrive the same way.
- One person can stop and another continue. Work reaches the remote feature branch as it is made, never main, along with progress, notes and open questions. Work left uncommitted is noticed before it is lost.
- When one spec changes something another spec depends on, the sessions working on that other spec are told, wherever they run.
- The local main folder follows the team's main by itself. If local edits are in the way, it keeps them and says so.
- Waits end the moment something happens. Time limits are only a backup.
- An open question stops only the work that depends on it. Unrelated specs never hold each other up.
- Closing a session is done for you: the spec is handed off, its status and documents agree, local leftovers are cleaned up, and you get one sentence saying it is safe or what is still open.
- When a worker finishes or dies, its place frees up and its overseer knows right away.
- One way to start, check and stop workers, the same for Claude and Codex.
- The rules are tried against thousands of random crashes, lost replies and races in seconds, before each release.

## The real change
From every command working out the truth again and guarding against the others, to one local truth that all of them share.

## What must stay true
- Two people or sessions never take the same work. Taking work still checks with the team first.
- It works in any repository, private company ones included, with no server and nothing to set up.
- It ships in small releases. Each is useful alone and removes the old code and tests it replaces.
- Moving to a new version is simple: old sessions are told to stop and get restarted. Unfinished work is never lost.
- No new commands or steps for Anton.
- The team is always online. Taking work needs the remote. A short connection drop loses nothing: changes wait in the record and send themselves.

## The code we leave behind
The clean architecture is part of the result, and each release has to deliver its share of it.

- Every fact has one home, and every question has one answer. "Is this worker running?" is decided in one place, for both hosts.
- A rule exists once. Claude and Codex differ only inside their adapters.
- Decisions are kept apart from files, Git and processes, so they are easy to read and quick to test.
- What a release replaces is deleted in that same release, with its tests. No second path stays behind "for now".
- Code that nothing runs is removed first, so nothing new is built around it.

## Out of scope
- Working offline.
- Replacing a tired overseer, and when a crew may merge its own PR. Other specs own those.
- A server, our own replacement for Claude Code or Codex, or one big rewrite.
- Moving code or spec documents out of Git, and CRM features.

## How we'd build it
This is the intended direction. Research checks it against the code before the spec is written. Nothing here is a measuring project.

- **The hub:** one SQLite file per machine, outside every worktree, with each project's data kept apart inside it. All commands go through it. Bun includes SQLite, so there is nothing to install. Its transactions replace our own locks, reservation files and most recovery code.
- **Between sessions:** every change is also an entry in one ordered list of events. A session reads the entries since it last looked, so nothing is missed when it was busy or closed.
- **Between machines:** one sync per project sends and fetches changes through the existing Git remote, soon after a change and on a short timer. Claims go to the remote at once. When both machines changed the same thing, the first to reach the remote wins and the other is told.
- **Main:** the same sync brings the local main folder forward when that is safe. It never merges into a branch someone is working on. It tells that session what arrived and which of its phases need it.
- **Claude and Codex:** one small adapter with five actions: start, list, message, stop, and tell me when something changes. Every other part asks it and nothing else.
- **The rules:** decisions such as "may this worker start?" become plain functions with no Git, files or processes in them. A simulator runs random events against them.

Releases, in order. Each deletes what it replaces.

1. **One answer to "is it running?"** All crew commands and waits use the adapter and wake on its events. Builds on `dead-workers-never-block`.
2. **The hub starts, with workers and places in it** and their rules in the simulator. This is where most stalls come from.
3. **The board reads from the hub**, and one sync per project keeps it and the local main folder current. `crew tick`, `crew launch`, `plan show`, `ready` and `list` get fast.
4. **Claims, plans, progress and notes save to the hub first**, then sync. Specs that depend on a change are told.
5. **Codex-only copies of shared features go away**, one feature per release.
