# Design — one hub for all live work

## Purpose

The facts about who works on what live in many files, and the copies disagree. Work then stalls until someone notices. This spec gives those facts one home on each machine and one way to travel between machines.

## How it works

```text
 Claude sessions   Codex sessions   crew workers   (every project, every worktree)
        └───────────────┬───────────────┘
                        │ read and change
              ┌─────────▼──────────┐
              │        HUB         │  one SQLite file per machine
              │ state · events ·   │  a change saves its state, its event
              │ waiting to send    │  and what to send, all or nothing
              └───┬────────────┬───┘
     asks         │            │   one sync per project
  ┌───────────────▼──┐   ┌─────▼────────────────┐
  │ worker adapter   │   │ the project's Git    │
  │ Claude · Codex   │   │ remote               │
  └──────────────────┘   └─────┬────────────────┘
                               │
                        the other person's hub
```

- **State** says what is true now. **Events** say what changed, in order. Each session remembers the last event it was told, so it catches up after being busy or closed.
- **The adapter** is the only code that talks to Claude or Codex about workers.
- **The sync** is the only code that talks to the remote about live work.

## Daily workflows

| Workflow | What happens |
|---|---|
| **Taras stops, Anton continues** | Taras's commits are on the feature branch as he makes them. If he closes the laptop with edits, a saved copy is already on the remote. Anton says "continue the tags spec". His folder is brought up to date, and he sees who worked last and when, the note, open questions, and any saved edits with an offer to restore them. |
| **A crew runs** | The overseer is told within a second when a worker finishes, asks something or dies. The place is free at once and the next phase starts. |
| **A crew runs while Anton is away** | A question parks its own phase and what depends on it. Everything else goes on. |
| **Many specs at once** | A change touches only its own rows. No spec waits for another spec's save or launch. |
| **One spec needs another** | When the needed phase lands or its plan changes, sessions on the waiting spec are told at their next step. |
| **"What is happening?"** | The board answers from the hub in about a second, and says how old the remote part is. |
| **A new spec from a call** | The main folder is current. A local edit that equals main's version no longer blocks it. |
| **Everything closed at once** | The hub knows what was running. Each worker shows as ended, with its folder and phase, ready to resume. |
| **Closing a session** | One step hands off, updates status, checks that documents, journals and board agree, releases the claim and cleans up. It ends with one sentence. |

## What people see

| Situation | Text |
|---|---|
| Picking up someone's work | `Taras stopped here 6 h ago: phase 4, 5 of 8 tasks. Next: 4.6. Unsaved edits in 3 files were kept, say "restore them" to use them.` |
| A dependency landed | `people-search#2 landed. Your phase 7 waited for it. Merge main when you reach a clean point.` |
| Someone changed your plan | `Taras changed phase 5 of tags: task 5.3 reworded.` |
| The remote is unreachable, taking work | `Can't take tags 7: GitHub didn't answer. Nothing was taken. Try again in a moment.` |
| Main folder can't move | `Main is 12 commits behind. Your edit in SKILL.md is in the way. It was left alone.` |
| Safe to close | `Yes, you can close. Phase 4 is handed off, everything is on GitHub, and local leftovers are gone.` |
| Not yet | `Not yet: phase 4 has no hand-off note.` |
| An old session after an update | `This session runs an older plugin. Restart it to continue.` |
| Codex sandbox | `Codex can't write to ~/.spec-driven. Allow that folder in its permissions, then try again.` |

## Decisions

| Decision | Chosen | Strongest alternative | Why |
|---|---|---|---|
| Where the hub lives | One file per machine in `~/.spec-driven/`, each project's rows apart | One file per clone in the Git folder | Places are shared by all projects, and Anton asked for one central unit. The folder already exists |
| Store | SQLite through `bun:sqlite` | Keep JSON files with our own locks | Tested: 18 processes, no lost change. It replaces most of our lock and recovery code |
| State or events as the truth | State in tables, events only say what changed | Rebuild state from events | Simpler, and a new event kind can't break old readers |
| Waking a waiting process | Read the newest event number every 200 ms | File watches, a socket | Watches arrived seconds late or never. A socket needs a process to be running |
| Keeping it running | No permanent process is required. A waiting command or the existing coordinator does the sync, one at a time | A service per machine | Correct without it. A service means setup and version trouble. Beads removed theirs |
| Between machines | The board record and claim refs that exist today | A server, or a ref per machine | Works in any repository. One winner per claim is needed |
| How often to send | Claims at once. The rest grouped, at most every 10 seconds | After every change | GitHub recommends at most 6 pushes a minute |
| Old versions | Stop them with a clear message, move the data once, restart sessions | Run both side by side | Anton restarts everything anyway. Writing two places brings back the disagreement |
| Working offline | Not supported. Unsent changes wait and go out by themselves | Offline claims and queue | Claude and Codex don't work offline |
| Two people on one phase | One check on the remote when taking it | Conflict handling | It has not happened |
| Telling a working session | A hook at its next step, from its own place in the event list | A message into the chat | Messages between permission modes are held for approval |
| Telling an idle session | At its next prompt or when reopened. Only sessions that wait are woken | Wake every idle session | Waking costs tokens, and Codex hooks can't do it |
| Unsaved edits | Copy them to a private ref on the remote, leave branch and folder alone | Commit them to the branch | No half-done commits in the history, and no CI run |
| Testing the rules | `fast-check` with random events on plain functions | More scripted cases | Finds orders nobody thought of, in seconds |
| Unused code | Knip in `verify` | Bun's own rule | Bun's rule reports nothing without an old ESLint config |

## Edge cases

- **Hub missing or damaged:** the damaged file is set aside and a new hub is filled from the remote record, the claim refs and the hosts' worker lists. Changes not yet sent are the only thing that can be lost, so every save is flushed to disk.
- **A process dies in the middle of a change:** SQLite undoes it.
- **A process dies while syncing:** its turn expires and the next one continues. A push without an answer is checked on the remote before it is sent again.
- **A worker can't be reached:** its state is unknown and its place stays taken. Only proof of an end frees it.
- **A host gives no list:** nothing is judged dead from a failed read.
- **Someone's edits conflict with the saved copy when restoring:** the copy is put in a separate folder, never over their files.
- **The feature branch moved on both machines:** nothing is overwritten. The session says so and asks for a merge.
- **A helper agent sees the news first:** each session has its own place in the event list, and it moves only after the main session was told.
