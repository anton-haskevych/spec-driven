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

- **State** says what is true now. **Events** say what changed, in order. Each session remembers what it last heard about its spec and compares that with the state, so it catches up after being busy or closed. The events give the names.
- **The adapter** is the only code that talks to Claude or Codex about workers.
- **The sync** is the only code that talks to the remote about live work.

## Daily workflows

| Workflow | What happens |
|---|---|
| **Taras stops, Anton continues** | Taras's commits are on the feature branch as he makes them. His open edits are copied to the remote at the end of each turn, so at most the last few minutes stay on his laptop. Anton says "continue the tags spec". His folder is brought up to date, and he sees who worked last and when, the note, open questions, and any saved edits, with their time and an offer to restore them. Taras is told that Anton continued. |
| **A crew runs** | The overseer is told within a few seconds when a worker finishes, asks something or dies. The slot is free at once and the next phase starts. |
| **Anton moves a crew to the other app** | He says "take over". The crew continues there with its history, limits, holds and questions. The old overseer can start nothing more. |
| **A crew runs while Anton is away** | A question parks its own phase and what depends on it. Everything else goes on. |
| **Many specs at once** | A change touches only its own rows. No spec waits for another spec's save or launch. |
| **One spec needs another** | When the needed phase lands or its plan changes, sessions on the waiting spec are told at their next step. |
| **"What is happening?"** | The board answers from the hub in about a second, and says how old the remote part is. |
| **A new spec from a call** | The main folder is current. A local edit that equals main's version no longer blocks it. |
| **Everything closed at once** | The hub knows what was running. Each worker shows as ended, with its folder and phase, ready to resume. |
| **Closing a session** | One step hands off, updates status, checks that documents and board agree, releases the claim and cleans up. It ends with one sentence. |

## What people see

| Situation | Text |
|---|---|
| Picking up someone's work | `Taras stopped here 6h ago: phase 4, 5 of 8 tasks. Next: 4.6 the import test.` and `Taras's unsaved work on phase 4 from <folder> on tmac, as of 12-16 18:40 (6h ago): 3 edited files. Not in it: .env.local (looks like a secret by its name). Ask once whether to restore it, before the first edit: edits restore tags 4.` |
| Someone left the phase over an hour ago | `Taras still holds phase 4 on tmac, last sign 6h ago: 5 of 8 tasks. Next: 4.6 the import test. Say "continue" to go on where it stopped.` |
| Someone was there in the last hour | `Taras holds phase 4 on tmac and may still be working, last sign 12m ago: 5 of 8 tasks. Say "take it over" to take it anyway.` |
| A folder that stays behind | `Not up to date: 3 commits on origin/feat/tags are missing here, because it has unsaved edits. The folder was left alone.` |
| First copy of someone's edits | `Edits you didn't commit are copied to origin when a turn ends, so another person or computer can go on with them. Your folder and your branch stay as they are.` and `Not in the copy of your edits, and so only on this computer: .env.local (looks like a secret by its name).` |
| Your phase was continued | `Anton took phase 4 of tags at 09:10. The phase is theirs now. What is in your folder stays there.` |
| It was continued and given back while you were away | `Nobody holds phase 4 of tags any more. Anton worked on it meanwhile, and it is not finished. What is in your folder stays there. Take it again before you go on with it.` |
| A worker can't be reached | `Can't reach the worker on phase 4 since 14:10. Its slot stays taken until it answers or its end is proven.` |
| Saved, not sent | `Phase 4, task 4.6 is done. Saved here, not sent yet.` |
| A change was dropped | `Your rewording of task 5.3 was not kept: Taras closed that task at 10:20.` |
| A dependency landed | `People search phase 2 is on main. Your phase 7 waited for it.` |
| Someone changed your plan | `Taras changed phase 5 of tags: task 5.3 reworded.` |
| The remote is unreachable, taking work | `Can't start phase 7 of tags: GitHub didn't answer. Nothing was taken. Try again in a moment.` |
| It isn't clear whether it was taken | `Don't know yet whether phase 7 of tags is yours: GitHub stopped answering. It is checked again by itself.` |
| A phase with work left behind | `Phase 4 is stopped, with 3 edited files on this machine. Say "continue" to pick it up.` |
| A crew can't be taken over yet | `This crew belongs to a Codex session and phase 4 is still running. Pause it there, or wait for phase 4, then ask again.` |
| Main folder can't move | `Main is 12 commits behind. Your edit in SKILL.md is in the way. It was left alone.` |
| Safe to close | `Yes, you can close. Phase 4 is handed off with 5 of 8 tasks done, and this session's work is on the remote.` For a finished group also `This folder is removed after you close, unless something in it is nowhere else.` |
| Not yet | `Not yet: phase 4 has no hand-off note.` |
| An old session after an update | `This session runs an older plugin. Restart it to continue.` |
| Codex sandbox | `Can't write to ~/.spec-driven. In Codex, allow that folder in its permissions, then try again.` |

## Decisions

| Decision | Chosen | Strongest alternative | Why |
|---|---|---|---|
| Where the hub lives | One file per machine in `~/.spec-driven/`, each project's rows apart | One file per clone in the Git folder | Slots are shared by all projects, and Anton asked for one central unit. The folder already exists |
| Store | SQLite through `bun:sqlite` | Keep JSON files with our own locks | Tested: 18 processes, no lost change. It replaces most of our lock and recovery code |
| State or events as the truth | State in tables, events only say what changed. Remote state and unsent changes are kept apart, and what people see is computed from both | Rebuild state from events | Simpler, and a new event kind can't break old readers |
| Waking a waiting process | Read a stamp of the hub again and again, and compare what it stands for | File watches, a socket | Watches arrived seconds late or never. A socket needs a process to be running |
| Keeping it running | No permanent process is required. A waiting command or the existing coordinator does the sync, one at a time | A service per machine | Correct without it. A service means setup and version trouble. Beads removed theirs |
| Between machines | The board record and claim refs that exist today | A server, or a ref per machine | Works in any repository. One winner per claim is needed |
| How often to send | Claims at once. The rest grouped, at most every 10 seconds | After every change | GitHub recommends at most 6 pushes a minute |
| Which finished folder goes | One in which nothing is that isn't elsewhere or made again by a tool. The rest stays and is named once | Remove what Git calls clean | Git doesn't look at ignored files: a rehearsal lost `.env.local` and a database. 25 of 35 CRM folders go, and each of the others holds edits or files somebody made |
| Old versions | Stop them with a clear message, move the data once, restart sessions | Run both side by side | Anton restarts everything anyway. Writing two places brings back the disagreement |
| Working offline | Not supported. Unsent changes wait and go out by themselves | Offline claims and queue | Claude and Codex don't work offline |
| Two people on one phase | One check on the remote when taking it | Conflict handling | It has not happened |
| Telling a working session | A hook at its next step, which compares what the session last heard with the board | A message into the chat | Messages between permission modes are held for approval |
| Telling an idle session | At its next prompt or when reopened. Only sessions that wait are woken | Wake every idle session | Waking costs tokens, and Codex hooks can't do it |
| Unsaved edits | Copy them to a ref of their own on the remote, one per folder, in every repository. Only what origin has already counts as known. Leave branch and folder alone | Commit them to the branch. Or only in private repositories | No half-done commits in the history, and no CI run. Anton wants handover to work the same everywhere |
| When a copy goes | Once each of its files is committed in its folder, somebody discarded it, or its phase is done. Otherwise it is set aside and the session is told | Once the folder is clean | The folder can be another one at the same path, and that cost the only copy in a rehearsal |
| What nobody can check for keys | Stays on the computer and is named. Pictures and fonts pass when they are in a commit | Hold those as well | A screenshot can show a key, but somebody decided to commit it. Holding each logo would stop daily work |
| Taking over someone's phase | A person saying "continue" is enough, unless the other side showed life in the last hour | Always ask | Anton, December 22. A sleeping laptop can't be told from a busy one, so nothing takes it over by itself |
| Where events of the other machine come from | The record's own commits, one per change | Compare the documents before and after | A comparison can't say who did what |
| A damaged hub | A new numbered file beside it, the old one is left | Switch every open process over live | It has never happened, so the small version is enough |
| Testing the rules | `fast-check` with random events on plain functions | More scripted cases | Finds orders nobody thought of, in seconds |
| Unused code | Knip in `verify` | Bun's own rule | Bun's rule reports nothing without an old ESLint config |

## Edge cases

- **Hub missing or damaged:** a new hub is filled from the remote record, the claim refs and the hosts' worker lists. Crew runs, their questions and unsent changes exist nowhere else, so they are copied from the damaged file as far as it can be read. What is lost is named. A full disk or a refused permission never starts this.
- **A process dies in the middle of a change:** SQLite undoes it.
- **A process dies while syncing:** its turn expires and the next one continues. A push without an answer is checked on the remote before it is sent again.
- **A worker can't be reached:** its state is unknown and its slot stays taken. Only proof of an end frees it, or a person who says that it is over. People are told that it is held.
- **A host gives no list:** nothing is judged dead from a failed read.
- **Someone's edits conflict with the saved copy when restoring:** the copy is put in a separate folder, never over their files.
- **A commit that isn't on the remote holds a key:** nothing pushes it by itself. Its session is told which file, and the rest of the work is copied without that history.
- **Someone comes back to a phase that was continued:** their folder is left alone, their session can't tick or push the phase, and their edits go on being copied beside the other person's.
- **The feature branch moved on both machines:** nothing is overwritten. The session says so and asks for a merge.
- **A worker is messaged after it ended:** it takes its slot and folder again first. If they are taken, the message is refused.
- **A terminal is closed with work in it:** the phase stays taken and shows as stopped. No crew starts on it.
- **A finished folder holds a changed `.env.local`, a database or notes:** it stays, and the next session a person opens names it once.
- **A laptop was closed:** its sessions look neither ended nor alive from here. Their claims move only when a person continues the work.
- **A helper agent sees the news first:** what a session last heard is saved only after the main session was told.
