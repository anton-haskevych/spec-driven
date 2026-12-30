# Fast with six overseers

## The target

Six overseers work at once. Three have separate specs, two have closely related ones, one is unsure how its spec relates. Each runs one to three phases, on this Mac and in the cloud. All of them talk to each other. Everything stays fast and the Mac stays usable.

What stands in the way today: every crew searches every worktree for itself. One search costs about 100 CPU seconds with 70 worktrees. Six at once are about 600, a full minute of all ten cores (calculated, not run).

## Where one plan change spends its time

Measured on 2026-12-29 with 2.119.0, 70 worktrees and 551 specs. [Wave 0](research/2026-12-29-wave-0-where-the-time-goes.md) has the method.

| Boundary | Time | What removes it |
|---|---|---|
| Show the plan | ~35 s | Phase 1 |
| Preview: search every worktree | 29.4 s | Phase 1 |
| Preview: compare 65 branches with main | 1.1 s | Phase 1 |
| Preview: read claims from GitHub | 1.6 s | Phase 6 |
| Save: ask GitHub for the latest state, three times | 2.8 s | Phase 6 |
| Save: rebuild and check | ~2.5 s | Phases 3 and 6 |
| Save: build 23 temporary locks | 0.7 s | Phase 5a |
| Save: connect, then one Git LFS request per ref | 10 s, then stopped | Phase 5a |
| Show the plan again | ~35 s | Phase 1 |

The sum is about two minutes. The four steps were timed one by one. The split of "show" is assumed to be like the preview's.

**The same fault elsewhere:** `list` (13 to 34 s) makes up to 70 history checks one at a time and searches worktrees. `status` (1.3 to 2.5 s) reads all specs to show one. Most board commands wait for GitHub when the hub is over 15 seconds old.

## How it works

```text
 overseers · workers here · commands · hooks
                 │ read and save, no waiting
                 ▼
        hub (SQLite, one per Mac)
                 ▲
                 │ one search and one sync per project, for everybody
                 ▼
   worktrees            GitHub  ◄── cloud workers push their branch
```

- **Looking** (show, list, status, preview) answers from the hub.
- **Starting work** still checks the folders for that spec and those that share its files, once, with plain paths. All 70 took 1.5 s.
- **Changing a plan** saves in the hub and returns. The sender delivers it.
- **Something changed under you:** the change goes through and whoever works there is told. They decide what to do.
- **A start** sends the changes it depends on first, here and in the cloud. A cloud worker also gets the newest main.
- **After sleep or a restart** the next session or prompt wakes the sync and the sender.

### What people and agents read

| When | Words |
|---|---|
| A plan change was saved | `plan: saved. The board has it here, GitHub gets it in the background.` |
| A phase changed while somebody works on it | `spec-driven news: phase 3 of <spec> changed while you work on it: <what>. By <who>. Reread it and decide whether it changes your work.` |
| Your change replaced one you had not seen | `spec-driven news: your change to <what> in phase 3 of <spec> replaced <who>'s. Theirs was: <text>` |
| Somebody replaced yours | `spec-driven news: <who>'s change to <what> in phase 3 of <spec> replaced yours. Yours was: <text>` |
| A change has no place any more | The news there is today, with the change kept whole |
| GitHub can't be reached | `GitHub hasn't answered since <time>. This is the last known state. Your own changes are saved here and go out when it's back.` |

The age of the data is shown only in that last case.

## The six overseers

| Situation | What happens |
|---|---|
| Three separate specs | Each hears about its own work. One shared search serves all |
| Two related specs | When one waits for the other, today's news about needed work already tells it. For very close specs one overseer for both fits better, which is card c40 |
| The unsure one | Runs like the separate ones. Declaring a wait later is enough for the news to reach it |
| Talking to each other | Freely. Shared status means nobody has to ask, not that nobody may |
| More than six workers here | They wait for one of the six places, or run in the cloud when the user asked for the cloud |

This does not lower the load of the workers' own builds and tests.

## Decisions

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| Where fast answers come from | The hub that exists | A local server | Every session already shares the file. A server has to be kept alive. Anton first suggested one. Reopen it if a sync started on demand can't keep up |
| Who searches worktrees | One search per project, its result in the hub | Each process, as today | Cost stops growing with the number of crews |
| Trusting remembered folders | For looking only. Starting work checks again | Remembered facts everywhere | #191 chose fresh checks because old facts can hide a finished task or start a second worker |
| A folder nobody could read | Unknown for everybody, tried again once a minute. A crew that waits for it looks again by itself | Read by each crew each time | One slow folder cost every look 10 s, and a quiet crew never came back to it |
| Clashing edits | What arrives last counts, both are told | Refuse the second | No clash is known to have happened. Anton prefers telling to blocking |
| Locks during a plan change | None | Keep them in the background | Same reason. They also cost one LFS request each |
| Files of a new phase | Written here and published like any document, as `phase add` does | Delivered before the board change, or together as today | The file starts as an empty template, so nobody waits for anything. One delivery fewer, and the board push needs no hooks |
| Number of a new phase | Given when the change is saved, for a revision at its preview | Given again when it arrives | A number that changes on the way parts the phase from its text and its tasks |
| Several crews looking at once | They take turns per folder | One shared search they wait for | Remembered facts are enough for looking. Only a start needs fresh ones, for its spec and those that share its files |
| Folders whose turn has come, and for whoever only shows also those that changed | Read by a process behind a command, tick or page | Two per look, as before | They kept every core busy and doubled the time of whoever waited |
| Older plugin versions | They keep working and leave the new kind of change alone. An old crew starts nothing on that spec until a newer sender delivered it | Stop them until updated | Six crews run different versions for hours |
| Stopping the rot | Custom lint rule, default deny, list of exceptions that only shrinks | Bans per folder, as today. A longer built-in selector | Anton asked for it. Today's bans miss a renamed variable and most folders. A selector can't skip Git's own options, and each folder's override would have to repeat it |
| A revision as a saved change | One kind, all or nothing | A list of the kinds there are | Retiring, order and changes across specs have no kind, and a list can arrive in part |
| Unsent changes at a start | Sent first, later ones are news | Hold the phase, as today | Anton cut holding a phase until its plan change is sent |
| Fast tests | Keep the real SQLite file in a temp folder with syncing off | An in-memory database | The tests use it already and it is fast. The ports are what frees tests from Git |

## Out of scope

See the brief. Also faster code pushes, one overseer for several specs (c40) and the load of builds.
