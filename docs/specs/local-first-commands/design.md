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
| Save: build 23 temporary locks | 0.7 s | Phase 6 |
| Save: connect, then one Git LFS request per ref | 10 s, then stopped | Phase 6 |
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
- **Starting work** still checks the folders for that spec, once, with plain paths. All 70 took 1.5 s.
- **Changing a plan** saves in the hub and returns. The sender delivers it.
- **Something changed under you:** the change goes through and whoever works there is told. They decide what to do.
- **A cloud start** sends what that worker needs, waits for GitHub to have it, then starts.
- **After sleep or a restart** the next session or prompt wakes the sync and the sender.

### What people and agents read

| When | Words |
|---|---|
| A plan change was saved | `plan: saved. The board has it here, GitHub gets it in the background.` |
| A phase changed while somebody works on it | `spec-driven news: phase 3 of <spec> changed while you work on it: <what>. By <who>. Reread it and decide whether it changes your work.` |
| Two people changed the same thing | `spec-driven news: <who> changed <what> of phase 3 after you. Theirs counts now. Yours was: <text>` |
| A change has no place any more | The news there is today, with the change kept whole |
| GitHub can't be reached | `GitHub hasn't answered since <time>. This is the last known state.` |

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
| Clashing edits | The newest counts, the other is told | Refuse the second | No clash is known to have happened. Anton prefers telling to blocking |
| Locks during a plan change | None | Keep them in the background | Same reason. They also cost one LFS request each |
| Files of a new phase | Delivered before the board change | Together, as today | A worker never sees a phase without its text. The board push then needs no hooks |
| Older plugin versions | They keep working and leave the new kind of change alone | Stop them until updated | Six crews run different versions for hours |
| Stopping the rot | Custom lint rule, default deny, list of exceptions that only shrinks | Bans per folder, as today | Anton asked for it. Today's bans miss a renamed variable and most folders |
| Fast tests | Keep the real SQLite file in a temp folder with syncing off | An in-memory database | The tests use it already and it is fast. The ports are what frees tests from Git |

## Out of scope

See the brief. Also faster code pushes, one overseer for several specs (c40) and the load of builds.
